import { readFile } from "node:fs/promises";
import { createJiti } from "jiti";
import { PGlite } from "@electric-sql/pglite";
import { createMatchesHandler, matchError } from "../handler.mjs";
import { resolveFriendDeck } from "../deck.mjs";
import { applyFriendAction, createFriendGame, projectFriendGame } from "../../../../../lib/friendMatchGame.mjs";

const jiti = createJiti(import.meta.url, { fsCache: false });
export const { cardsById } = jiti("../../../../../data/cards/index.js");
const { prebuiltDecks } = jiti("../../../../../data/decks/prebuiltDecks.js");
export const names = ["Reef", "Lagoon", "Pelagic", "Shoal", "Atoll", "Estuary"];
export const accounts = names.map((_, i) => "00000000-0000-4000-b000-00000000000" + (i + 1));

export async function friendFixture({ createGame = decks => createFriendGame(decks, cardsById, () => .42) } = {}) {
  const db = await PGlite.create();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)");
  for (const filename of ["players-social.sql", "players-matches.sql", "players-ranked.sql"]) {
    await db.exec(await readFile(new URL("../../../../../../supabase/" + filename, import.meta.url), "utf8"));
  }
  for (const [i,id] of accounts.entries()) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query("insert into player_profiles(user_id,display_name) values ($1,$2)", [id, names[i]]);
  }
  const { rows: [friend] } = await db.query("insert into player_friendships(sender_id,recipient_id,accepted) values ($1,$2,true) returning id", accounts.slice(0,2));
  const starter = prebuiltDecks.find(deck => deck.id === "coral-garden");
  const saved = { id: "custom-reef", name: "My Coral Garden", cards: starter.cards, custom:true };
  const progress = { collection: { version: 1, cards: Object.fromEntries(saved.cards.map(card => [card.cardId,card.quantity])), packs:{}, receipts:{} },
    matches:[], lessons:{completedLessonIds:[]}, customDecks:[saved] };
  const query = async (sql, params) => (await db.query(sql, params)).rows;
  const store = {
    ranked: async (actor, action, deck, ticketId) => {
      try { return (await query("select player_ranked($1,$2,$3,$4) as result", [actor,action,deck ? JSON.stringify(deck) : null,ticketId ?? null]))[0].result; }
      catch (error) {
        if (error.message === "profile_required") throw matchError(409,"Choose a player name in Profile before joining Ranked.");
        if (error.message === "ranked_full") throw matchError(409,"You already have three Ranked matches. Finish one before searching again.");
        throw error;
      }
    },
    expire: (actor, id) => query("select expire_ranked_match($1,$2)", [actor,id]),
    progress: actor => actor === accounts[0] ? progress : undefined,
    invite: async (actor, id) => {
      try { return (await query("select invite_player_match($1,$2) as id", [actor,id]))[0].id; }
      catch (error) { if (error.message === "friend_required") throw matchError(403,"Accepted friends only."); throw error; }
    },
    read: async (actor, id) => (await query("select * from player_matches where id=$1 and $2 in (host_id,guest_id)",[id,actor]))[0],
    list: actor => query(`select id,host_id,guest_id,host_name,guest_name,status,revision,winner,kind,friendship_id,
        deadline,timed_out,rating_delta,active_seat,host_acted,guest_acted,
        game->>'phase' as phase,game->'setupDone' as setup_done,game->'first' as first_seat,game->'turn' as game_turn,
        decks->0->>'name' as host_deck,decks->1->>'name' as guest_deck from (
      (select * from player_matches where $1 in (host_id,guest_id)
        and status in ('invited','selecting','playing') order by updated_at desc)
      union all (select * from player_matches where $1 in (host_id,guest_id)
        and kind = 'ranked' and status in ('finished','closed') order by updated_at desc limit 5)
      union all (select * from player_matches where $1 in (host_id,guest_id)
        and kind = 'friend' and status = 'finished' order by updated_at desc limit 5)) as recent`, [actor]),
    save: async (actor, id, revision, patch) => {
      const fields = Object.keys(patch);
      if (!fields.every(field => ["decks","game","winner","status","active_seat","host_acted","guest_acted"].includes(field))) throw new Error("Unexpected database column.");
      const set = fields.map((field, i) => `${field}=$${i+4}`);
      const values = fields.map(field => ["decks","game"].includes(field) ? JSON.stringify(patch[field]) : patch[field]);
      return (await query(`update player_matches set revision=revision+1,updated_at=now(),${set.join(",")} where id=$1 and $2 in (host_id,guest_id) and revision=$3 returning *`,[id,actor,revision,...values]))[0];
    },
  };
  const handler = actor => createMatchesHandler({ authorize: async () => ({ id:actor }), store: () => store,
    resolveDeck: (actor,id,db) => resolveFriendDeck(actor,id,db,prebuiltDecks,cardsById),
    createGame,
    applyAction: (game,seat,action) => applyFriendAction(game,seat,action,cardsById),
    projectGame: (game,seat) => projectFriendGame(game,seat,cardsById),
  });
  return { db, friendship: friend.id, handler, progress };
}
