import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createProgressHandler } from "./handler.mjs";
import { startedPlayer } from "../../../../../apps/mobile/test/playerFixtures.mjs";
import { readProgress } from "../../../../../apps/mobile/src/accountProgress.mjs";

test("approved accounts read only their row and concurrent saves compare the stored revision", async () => {
  const db = await PGlite.create();
  const alice = "ac11c001-d4e9-448f-8928-8955fd878011";
  const ben = "be11c002-fd08-4e04-821d-692d46362f30";
  let id = alice;
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)");
    await db.exec(await readFile(new URL("../../../../../supabase/player-game-progress.sql", import.meta.url), "utf8"));
    await db.query("insert into auth.users values ($1), ($2)", [alice, ben]);
    function from(tableName) {
      assert.equal(tableName, "player_game_progress");
      let insert, update;
      const filters = {};
      return {
        select() { return this; }, eq(col, val) { filters[col] = val; return this; },
        insert(val) { insert = val; return this; }, update(val) { update = val; return this; },
        async maybeSingle() {
          try {
            let result;
            if (insert) result = await db.query("insert into public.player_game_progress (user_id,revision,progress) values ($1,$2,$3) returning revision::int,progress", [insert.user_id, insert.revision, JSON.stringify(insert.progress)]);
            else if (update) result = await db.query("update public.player_game_progress set revision=$3,progress=$4 where user_id=$1 and revision=$2 returning revision::int,progress", [filters.user_id, filters.revision, update.revision, JSON.stringify(update.progress)]);
            else result = await db.query("select revision::int,progress from public.player_game_progress where user_id=$1", [filters.user_id]);
            return { data: result.rows[0] ?? null };
          } catch (error) { return { error }; }
        },
      };
    }
    const handler = createProgressHandler({ authorize: async () => ({ id }), createAdmin: () => ({ from }) });
    const endpoint = "https://searealm.com/api/players/progress";
    const read = (format = "2") => handler(new Request(endpoint, { headers: { "X-SeaRealm-Progress": format } }));
    const write = (revision, progress, format = "2") => handler(new Request(endpoint, { method: "POST",
      headers: { Origin: "https://searealm.com", "X-SeaRealm-Player": id, "X-SeaRealm-Progress": format }, body: JSON.stringify({ revision, progress }) }));
    const saved = readProgress({ getItem: () => null });
    assert.equal((await (await read()).json()).progress, null);
    assert.equal((await write(0, saved)).status, 200);
    const stale = await write(0, saved);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).revision, 1);
    assert.equal((await write(1, saved)).status, 200);
    assert.equal((await write(1, saved)).status, 409);
    // A synced first choice is immutable, even for a client with a current revision.
    assert.equal((await write(2, startedPlayer("open-ocean-hunt"))).status, 200);
    assert.equal((await write(3, startedPlayer("coral-garden"))).status, 409);
    assert.equal((await write(3, saved)).status, 409);
    assert.equal((await (await read()).json()).progress.collection.starterId, "open-ocean-hunt");
    id = ben;
    assert.deepEqual(await (await read()).json(), { accountId: ben, revision: 0, progress: null, store: { enabled: false, unlocked: [] } });
    const old = startedPlayer("coral-garden");
    delete old.collection.starterId;
    old.matches.push({ id: "older", mode: "casual", outcome: "win", playerDeckId: "coral-garden", opponentDeckId: "blue-water" });
    const legacy = await (await write(0, old)).json();
    assert.equal(legacy.progress.collection.starterId, undefined);
    assert.equal(legacy.progress.collection.packs["match:older"], undefined);
    assert.equal((await handler(new Request(endpoint))).status, 200);
    const upgraded = startedPlayer("coral-garden");
    upgraded.matches = old.matches;
    const migrated = await (await write(1, upgraded)).json();
    assert.equal(migrated.progress.collection.packs["match:older"].cardIds, null);
    assert.equal((await handler(new Request(endpoint))).status, 426);
    assert.equal((await write(2, old)).status, 426);
    assert.equal((await write(0, old)).status, 426);
    assert.equal((await (await read()).json()).revision, 2);
    // Beta 10 can read these old records until the first repriced purchase.
    const newer = structuredClone(migrated.progress);
    newer.matches.push(...Array.from({ length: 71 }, (_, i) => ({ ...old.matches[0], id: "round-" + i })));
    newer.collection.receipts["a".repeat(32)] = { itemId: "great-white", price: 1500 };
    assert.equal((await write(2, newer, "3")).status, 200);
    assert.equal((await read()).status, 426);
    assert.equal((await write(3, upgraded)).status, 426);
    assert.equal((await write(0, upgraded)).status, 426);
    const current = await (await read("3")).json();
    assert.equal(current.revision, 3);
    assert.equal(current.progress.collection.cards["great-white"], 1);
    assert.deepEqual(current.progress.collection.receipts, newer.collection.receipts);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select * from public.player_game_progress"), /permission denied/);
  } finally { await db.close(); }
});
