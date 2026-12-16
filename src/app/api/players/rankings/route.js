import { prebuiltDecks } from "@/data/decks/prebuiltDecks";
import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { createRankingsHandler } from "./handler.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = createRankingsHandler({
  authorize: getAuthorizedPlayerAccount,
  starters: prebuiltDecks,
  async report(actor, starterIds) {
    const { data, error } = await createSupabaseAdmin().rpc("player_rankings_report", {
      p_actor: actor, p_starter_ids: starterIds,
    });
    if (error) throw error;
    return data;
  },
});

export async function GET(request) {
  return handle(request);
}
