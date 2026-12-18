import { readCardStore } from "@/lib/playerCardStore.mjs";
import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { applyFriendAction, createFriendGame, projectFriendGame } from "@/lib/friendMatchGame.mjs";
import { cardsById } from "@/data/cards";
import { prebuiltDecks } from "@/data/decks/prebuiltDecks";
import { createMatchesHandler, matchError } from "./handler.mjs";
import { resolveFriendDeck } from "./deck.mjs";

export const runtime = "nodejs";
const summaryColumns = "id,host_id,guest_id,host_name,guest_name,status,revision,winner,kind,friendship_id,deadline,timed_out,rating_delta,active_seat,host_acted,guest_acted";
const columns = summaryColumns + ",decks,game";
function checked({ data, error }) {
  if (error) throw error;
  return data;
}

function store() {
  const db = createSupabaseAdmin();
  const membership = id => `host_id.eq.${id},guest_id.eq.${id}`;
  return {
    async ranked(actor, action, deck, ticketId) {
      const result = await db.rpc("player_ranked", { p_actor: actor, p_action: action, p_deck: deck ?? null, p_ticket: ticketId ?? null });
      if (result.error?.message === "profile_required") throw matchError(409, "Choose a player name in Profile before joining Ranked.");
      if (result.error?.message === "ranked_full") throw matchError(409, "You already have three Ranked matches. Finish one before searching again.");
      return checked(result);
    },
    async expire(actor, id) {
      checked(await db.rpc("expire_ranked_match", { p_actor: actor, p_id: id }));
    },
    async invite(actor, id) {
      const result = await db.rpc("invite_player_match", { p_actor: actor, p_friendship: id });
      if (result.error?.message === "friend_required") throw matchError(403, "You can only challenge an accepted friend.");
      return checked(result);
    },
    async list(actor) {
      const byPlayer = () => db.from("player_matches")
        .select(summaryColumns + ",host_deck:decks->0->>name,guest_deck:decks->1->>name"
          + ",phase:game->>phase,setup_done:game->setupDone,first_seat:game->first,game_turn:game->turn").or(membership(actor))
        .order("updated_at", { ascending: false });
      const [open, ranked, friends] = await Promise.all([
        byPlayer().in("status", ["invited","selecting","playing"]),
        byPlayer().eq("kind", "ranked").in("status", ["finished","closed"]).limit(5),
        byPlayer().eq("kind", "friend").eq("status", "finished").limit(5),
      ]);
      return [...checked(open), ...checked(ranked), ...checked(friends)];
    },
    async read(actor, id) {
      return checked(await db.from("player_matches").select(columns).eq("id", id).or(membership(actor)).maybeSingle());
    },
    async save(actor, id, revision, patch) {
      return checked(await db.from("player_matches")
        .update({ ...patch, revision: revision + 1, updated_at: new Date().toISOString() })
        .eq("id", id).or(membership(actor)).eq("revision", revision).select(columns).maybeSingle());
    },
    async unlocked(actor) { return (await readCardStore(db, actor)).unlocked; },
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
