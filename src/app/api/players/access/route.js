import { cookies } from "next/headers";
import {
  ADVENTURE_PENDING_AUTH_COOKIE_NAME, PLAYER_CODE_RETURN_MARKER,
  pendingAdventureAuthCookieOptions, clearedPendingAdventureAuthCookieOptions,
} from "@/lib/adventurePendingAuth.mjs";
import { getAdventureAuthorizationUser, writeAdventureAuthorization } from "@/lib/adventureAuthorizationServer";
import { subscribeToNewsletter } from "@/lib/newsletter";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAccessHandler } from "./handler.mjs";

export const runtime = "nodejs";
const handle = createAccessHandler({
  createServerSupabaseClient, getAdventureAuthorizationUser, writeAdventureAuthorization, subscribeToNewsletter,
  async markCodeFlow(pending) {
    const jar = await cookies();
    if (pending) {
      jar.set(ADVENTURE_PENDING_AUTH_COOKIE_NAME, PLAYER_CODE_RETURN_MARKER, pendingAdventureAuthCookieOptions());
    } else if (jar.get(ADVENTURE_PENDING_AUTH_COOKIE_NAME)?.value === PLAYER_CODE_RETURN_MARKER) {
      jar.set(ADVENTURE_PENDING_AUTH_COOKIE_NAME, "", clearedPendingAdventureAuthCookieOptions());
    }
  },
});

export async function POST(request) {
  return handle(request);
}
