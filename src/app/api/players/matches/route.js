import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { applyFriendAction, createFriendGame, projectFriendGame } from "@/lib/friendMatchGame.mjs";
import { cardsById } from "@/data/cards";
import { prebuiltDecks } from "@/data/decks/prebuiltDecks";
import { createMatchesHandler, matchError } from "./handler.mjs";
import { resolveFriendDeck } from "./deck.mjs";

export const runtime = "nodejs";
const summaryColumns = "id,host_id,guest_id,host_name,guest_name,status,revision,winner";
const columns = summaryColumns + ",decks,game";
function checked({ data, error }) {
  if (error) throw error;
  return data;
}

function store() {
  const db = createSupabaseAdmin();
  const membership = id => `host_id.eq.${id},guest_id.eq.${id}`;
  return {
    async invite(actor, id) {
      const result = await db.rpc("invite_player_match", { p_actor: actor, p_friendship: id });
      if (result.error?.message === "friend_required") throw matchError(403, "You can only challenge an accepted friend.");
      return checked(result);
    },
    async list(actor) {
      const byPlayer = () => db.from("player_matches").select(summaryColumns).or(membership(actor))
        .order("updated_at", { ascending: false });
      const [open, recent] = await Promise.all([
        byPlayer().in("status", ["invited","selecting","playing"]), byPlayer().eq("status", "finished").limit(5),
      ]);
      return [...checked(open), ...checked(recent)];
    },
    async read(actor, id) {
      return checked(await db.from("player_matches").select(columns).eq("id", id).or(membership(actor)).maybeSingle());
    },
    async save(actor, id, revision, patch) {
      return checked(await db.from("player_matches")
        .update({ ...patch, revision: revision + 1, updated_at: new Date().toISOString() })
        .eq("id", id).or(membership(actor)).eq("revision", revision).select(columns).maybeSingle());
    },
    async progress(actor) {
      return checked(await db.from("player_game_progress").select("progress").eq("user_id", actor).maybeSingle())?.progress;
    },
  };
}

const handle = createMatchesHandler({ authorize: getAuthorizedPlayerAccount, store,
  resolveDeck: (actor, id, db) => resolveFriendDeck(actor, id, db, prebuiltDecks, cardsById),
  createGame: decks => createFriendGame(decks, cardsById),
  applyAction: (game, seat, action) => applyFriendAction(game, seat, action, cardsById),
  projectGame: (game, seat) => projectFriendGame(game, seat, cardsById),
});
export async function GET(request) { return handle(request); }
export async function POST(request) { return handle(request); }
