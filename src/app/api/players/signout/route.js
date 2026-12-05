import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { isTrustedSameOriginMutation } from "@/lib/sameOriginMutation.mjs";

export async function POST(request) {
  const json = (body, status) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!isTrustedSameOriginMutation(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const { id, supabase } = await getAuthorizedPlayerAccount();
    if (request.headers.get("X-SeaRealm-Player") !== id) return json({ error: "Your signed-in account has changed. Reopen Profile." }, 409);
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
    return json({ ok: true }, 200);
  } catch (error) {
    if (error.status === 401) return json({ ok: true }, 200);
    return json({ error: "Sign-out did not finish. Try again." }, 503);
  }
}
