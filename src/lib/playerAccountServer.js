import "server-only";
import { getAdventureAuthorizationUser } from "@/lib/adventureAuthorizationServer";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function accountError(status, message, email) {
  return Object.assign(new Error(message), { status, email });
}

export async function getAuthorizedPlayerAccount() {
  let supabase, claims;
  try {
    supabase = await createServerSupabaseClient();
    const result = await supabase.auth.getClaims();
    if (result.error && result.error.name !== "AuthSessionMissingError" && result.error.status !== 401 && result.error.status !== 403) throw result.error;
    claims = result.data?.claims;
  } catch {
    throw accountError(503, "SeaRealm sign-in is temporarily unavailable.");
  }
  if (!claims?.sub || claims.role !== "authenticated") throw accountError(401, "Sign in to your SeaRealm account.");
  let record;
  try {
    record = await getAdventureAuthorizationUser(claims.sub);
  } catch {
    throw accountError(503, "SeaRealm could not check account approval.");
  }
  const email = record.user.email;
  if (!record.authorization) throw accountError(403, "Finish account approval to open your player profile.", email);
  return { id: claims.sub, email, supabase };
}
