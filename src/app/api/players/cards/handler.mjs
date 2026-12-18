import { isTrustedSameOriginMutation } from "../../../../lib/sameOriginMutation.mjs";
import { readCardStore, recordCard, storeConfig } from "../../../../lib/playerCardStore.mjs";
import { cardVerifier, readAppleBody } from "../../../../lib/appleCardVerification.mjs";

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

export function createCardsHandler({ authorize, createAdmin, createGate, config = storeConfig, verifier = cardVerifier }) {
  return async function handle(request) {
    if (request.method !== "POST" || !isTrustedSameOriginMutation(request)) return json({}, 403);
    const settings = config();
    if (!settings) return json({}, 503);
    try {
      const { id, email } = await authorize();
      if (request.headers.get("X-SeaRealm-Player") !== id) return json({}, 409);
      const body = await readAppleBody(request);
      if (body?.action === "send" || body?.action === "verify") {
        // Only the adult address already verified for this account can open the store.
        if (!settings.enabled || !email) return json({}, 403);
        const { auth } = createGate();
        if (body.action === "send") {
          const { error } = await auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
          return error ? json({}, error.status === 429 ? 429 : 503) : json({ accountId: id });
        }
        if (!/^\d{6,10}$/.test(body.code ?? "")) return json({}, 400);
        const { data, error } = await auth.verifyOtp({ email, token: body.code, type: "email" });
        if (error || data?.user?.id !== id) return json({}, 400);
        await auth.signOut({ scope: "local" });
        return json({ accountId: id, approved: true });
      }
      if (body?.action !== "deliver" || typeof body.signedTransaction !== "string") return json({}, 400);
      const transaction = await verifier(settings).verifyAndDecodeTransaction(body.signedTransaction);
      const admin = createAdmin();
      const cardId = await recordCard(admin, transaction, settings, id);
      return json({ accountId: id, cardId, store: await readCardStore(admin, id, settings) });
    } catch (error) {
      return json({}, [400, 401, 403].includes(error?.status) ? error.status : 503);
    }
  };
}
