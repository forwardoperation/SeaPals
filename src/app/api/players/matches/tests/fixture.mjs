import { readFile } from "node:fs/promises";
import { createJiti } from "jiti";
import { PGlite } from "@electric-sql/pglite";
import { createMatchesHandler, matchError } from "../handler.mjs";
import { resolveFriendDeck } from "../deck.mjs";
import { applyFriendAction, createFriendGame, projectFriendGame } from "../../../../../lib/friendMatchGame.mjs";

const jiti = createJiti(import.meta.url, { fsCache: false });
export const { cardsById } = jiti("../../../../../data/cards/index.js");
const { prebuiltDecks } = jiti("../../../../../data/decks/prebuiltDecks.js");
export const accounts = ["00000000-0000-4000-b000-000000000001", "00000000-0000-4000-b000-000000000002", "00000000-0000-4000-b000-000000000003"];
export const names = ["Reef", "Lagoon", "Pelagic"];

export async function friendFixture() {
  const db = await PGlite.create();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)");
  for (const filename of ["players-social.sql", "players-matches.sql"]) {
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
    progress: actor => actor === accounts[0] ? progress : undefined,
    invite: async (actor, id) => {
      try { return (await query("select invite_player_match($1,$2) as id", [actor,id]))[0].id; }
      catch (error) { if (error.message === "friend_required") throw matchError(403,"Accepted friends only."); throw error; }
    },
    read: async (actor, id) => (await query("select * from player_matches where id=$1 and $2 in (host_id,guest_id)",[id,actor]))[0],
    list: actor => query("select * from player_matches where $1 in (host_id,guest_id)", [actor]),
    save: async (actor, id, revision, patch) => {
      const fields = Object.keys(patch);
      if (!fields.every(field => ["decks","game","winner","status"].includes(field))) throw new Error("Unexpected database column.");
      const set = fields.map((field, i) => `${field}=$${i+4}`);
      const values = fields.map(field => ["decks","game"].includes(field) ? JSON.stringify(patch[field]) : patch[field]);
      return (await query(`update player_matches set revision=revision+1,${set.join(",")} where id=$1 and $2 in (host_id,guest_id) and revision=$3 returning *`,[id,actor,revision,...values]))[0];
    },
  };
  const handler = actor => createMatchesHandler({ authorize: async () => ({ id:actor }), store: () => store,
    resolveDeck: (actor,id,db) => resolveFriendDeck(actor,id,db,prebuiltDecks,cardsById),
    createGame: decks => createFriendGame(decks,cardsById,() => .42),
    applyAction: (game,seat,action) => applyFriendAction(game,seat,action,cardsById),
    projectGame: (game,seat) => projectFriendGame(game,seat,cardsById),
  });
  return { db, friendship: friend.id, handler, progress };
}
