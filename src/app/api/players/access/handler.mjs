import { randomUUID } from "node:crypto";
import { createAdventureAuthIntent } from "../../../../lib/adventureAccount.mjs";
import { isTrustedSameOriginMutation } from "../../../../lib/sameOriginMutation.mjs";
import { CANONICAL_SITE_ORIGIN } from "../../../../lib/siteIdentity.mjs";

const MAX_BYTES = 2048;

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Cookie",
    ...headers,
  } });
}

async function readBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RangeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

function emailAddress(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(email) ? email : "";
}

function authFailure(error, action) {
  if (error?.status === 429 || ["over_email_send_rate_limit", "over_request_rate_limit"].includes(error?.code)) {
    return json({ error: "Too many attempts. Wait a minute before trying again." }, 429, { "Retry-After": "60" });
  }
  if (error?.status >= 400 && error.status < 500) {
    if (action === "verify") return json({ error: "That code is invalid or expired. Try the latest code or request another." }, 400);
    if (action === "send") return json({ error: "We couldn’t send a code. Check your email address and try again." }, 400);
  }
  return json({ error: "SeaRealm sign-in is temporarily unavailable. Please try again." }, 503);
}

export function createAccessHandler({
  createServerSupabaseClient, getAdventureAuthorizationUser, writeAdventureAuthorization, subscribeToNewsletter, markCodeFlow,
}) {
  return async function handle(request) {
    if (request.method !== "POST") return json({ error: "Use POST." }, 405, { Allow: "POST" });
    if (!isTrustedSameOriginMutation(request)) return json({ error: "Open SeaRealm to sign in." }, 403);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return json({ error: "A JSON request is required." }, 415);
    }
    let body;
    try {
      body = await readBody(request);
    } catch (error) {
      if (error instanceof RangeError) return json({ error: "The request is too large." }, 413);
      return json({ error: "The request could not be read." }, 400);
    }
    const action = body?.action;
    if (!["send", "verify", "approve", "cancel"].includes(action)) return json({ error: "Choose a sign-in action." }, 400);
    const email = emailAddress(body.email);
    if (action !== "cancel" && !email) return json({ error: "Enter a valid email address." }, 422);
    if ((action === "send" || action === "approve") && body.adultAttested !== true) {
      return json({ error: "An adult, parent or legal guardian must approve this account." }, 422);
    }
    if (action === "verify" && (typeof body.code !== "string" || !/^\d{6,10}$/.test(body.code))) {
      return json({ error: "Enter the 6–10 digit code from your email." }, 422);
    }
    if (action === "approve" && typeof body.marketingOptIn !== "boolean") {
      return json({ error: "Choose whether to receive SeaRealm email updates." }, 422);
    }

    try {
      const { auth } = await createServerSupabaseClient();
      if (action === "send") {
        const { error } = await auth.signInWithOtp({
          email, options: { shouldCreateUser: true, emailRedirectTo: `${CANONICAL_SITE_ORIGIN}/auth/callback` },
        });
        if (error) return authFailure(error, action);
        await markCodeFlow(true);
        return json({ ok: true });
      }
      if (action === "verify") {
        const { data, error } = await auth.verifyOtp({ email, token: body.code, type: "email" });
        if (error) return authFailure(error, action);
        const user = data?.session?.user;
        if (!data?.session?.access_token || !user?.id || user.role !== "authenticated" || emailAddress(user.email) !== email) {
          return json({ error: "Sign-in did not finish. Request another code." }, 401);
        }
        // Supabase stores the session in cookies. Approval is a separate, authenticated step.
        await markCodeFlow(false);
        return json({ ok: true });
      }

      const { data, error } = await auth.getClaims();
      if (error && error.name !== "AuthSessionMissingError" && ![401, 403].includes(error.status)) throw error;
      const claims = data?.claims;
      if (error || !claims?.sub || claims.role !== "authenticated") {
        return action === "cancel" ? json({ ok: true }) : json({ error: "Sign in again to finish account setup." }, 401);
      }
      const { user, authorization } = await getAdventureAuthorizationUser(claims.sub);
      if (user?.id !== claims.sub) throw new Error("Account unavailable");
      if (action === "cancel") {
        if (authorization) return json({ error: "Your account is already active. Sign out from Profile." }, 409);
        const { error: signOutError } = await auth.signOut({ scope: "local" });
        if (signOutError) throw signOutError;
        return json({ ok: true });
      }
      const verifiedEmail = emailAddress(user.email);
      if (!user.email_confirmed_at || verifiedEmail !== email) {
        return json({ error: "Your signed-in account changed. Check the email address and try again." }, 409);
      }
      // An earlier attempt or another tab may already have completed setup.
      if (authorization) return json({ ok: true, newsletterStatus: authorization.marketing.subscription_status });

      const intent = createAdventureAuthIntent({ marketingOptIn: body.marketingOptIn });
      let newsletterStatus = "not_requested";
      if (intent.marketingOptIn) {
        try {
          await subscribeToNewsletter({ consent: true, email: verifiedEmail, signal: AbortSignal.timeout(10_000) });
          newsletterStatus = "submitted";
        } catch {
          newsletterStatus = "failed";
        }
      }
      await writeAdventureAuthorization({ userId: claims.sub, user, intent, intentId: randomUUID(), newsletterStatus });
      return json({ ok: true, newsletterStatus });
    } catch (error) {
      return authFailure(error, action);
    }
  };
}
