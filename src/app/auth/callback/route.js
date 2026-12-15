import { NextResponse } from "next/server";
import { sanitizeAuthReturnPath } from "@/lib/adventureAccount.mjs";
import {
  ADVENTURE_PENDING_AUTH_COOKIE_NAME, PLAYER_CODE_RETURN_MARKER,
  clearedPendingAdventureAuthCookieOptions, parsePendingAdventureAuthToken,
} from "@/lib/adventurePendingAuth.mjs";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function errorRedirect(request, code, next) {
  const target = new URL(next === "/app/account" || next === "/app/index.html" ? "/app/account" : "/adventure", request.url);
  target.searchParams.set("auth_error", code);
  const response = NextResponse.redirect(target);
  response.headers.set(
    "Cache-Control",
    "private, no-cache, no-store, must-revalidate, max-age=0",
  );
  return response;
}

export async function GET(request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const flow = request.cookies.get(ADVENTURE_PENDING_AUTH_COOKIE_NAME)?.value;
  const pending = parsePendingAdventureAuthToken(flow, {
    secret: process.env.ADVENTURE_AUTH_SIGNING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
  const next = sanitizeAuthReturnPath(
    requestUrl.searchParams.get("next"),
    flow === PLAYER_CODE_RETURN_MARKER ? "/app/index.html" : pending?.returnTo ?? "/adventure",
  );

  if (!code) return errorRedirect(request, "missing_code", next);

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return errorRedirect(request, "code_exchange_failed", next);
  } catch {
    return errorRedirect(request, "service_unavailable", next);
  }

  const response = NextResponse.redirect(new URL(next, requestUrl.origin));
  if (flow === PLAYER_CODE_RETURN_MARKER) {
    response.cookies.set(ADVENTURE_PENDING_AUTH_COOKIE_NAME, "", clearedPendingAdventureAuthCookieOptions());
  }
  response.headers.set(
    "Cache-Control",
    "private, no-cache, no-store, must-revalidate, max-age=0",
  );
  return response;
}
