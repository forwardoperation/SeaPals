import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isTrustedSameOriginMutation } from "@/lib/sameOriginMutation.mjs";

const columns = "display_name,friend_code";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function profileResponse(request, update) {
  if (update && !isTrustedSameOriginMutation(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const { id, email } = await getAuthorizedPlayerAccount();
    const table = createSupabaseAdmin().from("player_profiles");
    let query;
    if (update) {
      if (request.headers.get("X-SeaRealm-Player") !== id) return json({ error: "Your signed-in account has changed. Reopen Profile." }, 409);
      const body = await request.json().catch(() => null);
      const displayName = typeof body?.displayName === "string" ? body.displayName.trim() : "";
      if (!displayName || [...displayName].length > 32 || /\p{Cc}/u.test(displayName)) {
        return json({ error: "Use 1–32 characters for your player name." }, 400);
      }
      query = table.upsert({ user_id: id, display_name: displayName }, { onConflict: "user_id", defaultToNull: false }).select(columns).single();
    } else {
      query = table.select(columns).eq("user_id", id).maybeSingle();
    }
    const { data, error } = await query;
    if (error) throw error;
    return json({ account: { id, email }, profile: data ? { displayName: data.display_name, friendCode: data.friend_code } : null });
  } catch (error) {
    if (error.status === 401 || error.status === 403) return json({ error: error.message }, error.status);
    return json({ error: "Your online profile is temporarily unavailable." }, 503);
  }
}

export function GET(request) { return profileResponse(request, false); }
export function POST(request) { return profileResponse(request, true); }
