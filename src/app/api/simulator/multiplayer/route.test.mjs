import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { accounts, friendFixture } from "../../players/matches/tests/fixture.mjs";
import { createMultiplayerReport } from "./handler.mjs";

const decks = [{ id: "coral-garden", name: "Coral Garden" }, { id: "blue-water", name: "Drop Off" }];
const empty = { available: true, scope: "ranked", ready: false, minimumGames: 5, minimumPlayers: 3, overall: null, matchups: [], decks: [] };

test("only Ranked games contribute, with privacy thresholds for metrics, decks and matchups", async t => {
  const { db } = await friendFixture();
  t.after(() => db.close());
  const migration = await readFile(new URL("../../../../../supabase/players-match-stats.sql", import.meta.url), "utf8");
  await db.exec(migration);
  await db.exec(migration);
  for (const role of ["anon", "authenticated", "service_role"]) {
    const access = await db.query("select has_function_privilege($1::name, 'public.multiplayer_match_stats(text[])', 'execute') as allowed", [role]);
    assert.equal(access.rows[0].allowed, role === "service_role");
  }

  async function insert({
    pair = [0, 1], kind = "ranked", winner = 0, reason, legacy = false, first = 0,
    round = 1, deckIds = ["coral-garden", "private-id"], status = "finished", acted = [false, false],
  }) {
    const game = { first, round, phase: "Finished", winner, endReason: reason,
      log: ["Private move", ...(legacy ? ["Player 2 conceded."] : [])] };
    await db.query(`insert into public.player_matches
      (host_id,guest_id,host_name,guest_name,kind,game,decks,status,winner,timed_out,host_acted,guest_acted)
      values ($1,$2,'Hidden Host','Hidden Guest',$3,$4,$5,$6,$7,$8,$9,$10)`, [
      accounts[pair[0]], accounts[pair[1]], kind, JSON.stringify(game),
      JSON.stringify(deckIds.map(id => ({ id, name: "Private label" }))), status,
      status === "finished" ? winner : null, reason === "timeout", ...acted,
    ]);
  }

  const report = createMultiplayerReport({ decks, createAdmin: () => ({
    async rpc(fn, args) {
      assert.equal(fn, "multiplayer_match_stats");
      assert.deepEqual(args.p_starter_ids, ["coral-garden", "blue-water"]);
      const { rows } = await db.query("select public.multiplayer_match_stats($1) as data", [args.p_starter_ids]);
      assert.doesNotMatch(JSON.stringify(rows), /Hidden|Private|private-|00000000-/);
      return rows[0];
    },
  }) });
  async function get() {
    const response = await report();
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.doesNotMatch(JSON.stringify(result), /Hidden|Private|private-|00000000-/);
    return result;
  }

  assert.deepEqual(await get(), empty);
  for (let i = 0; i < 12; i++) {
    await insert({ kind: "friend", pair: [i % 3, (i + 1) % 3], round: 100 });
  }
  await insert({ kind: "friend", status: "closed", reason: "timeout" });
  assert.deepEqual(await get(), empty, "Casual matches cannot unlock Ranked statistics");
  for (let i = 0; i < 5; i++) await insert({ round: i + 1, winner: i % 2, legacy: i === 4 });
  await insert({ pair: [2, 0], status: "closed", reason: "timeout", kind: "ranked" });
  await insert({ pair: [1, 2], status: "playing" });
  await insert({ pair: [2, 0], status: "invited" });
  assert.deepEqual(await get(), empty, "two people replaying cannot unlock the report");
  await insert({ pair: [0, 2], kind: "ranked", reason: "timeout", winner: 1, round: 100 });
  let result = await get();
  assert.deepEqual(result.overall, { games: 6, normalWins: 4, concessions: 1, timeouts: 1,
    unansweredStarts: 1, averageRounds: null, roundGames: null, firstGames: null, firstWinRate: null, secondWinRate: null });
  assert.deepEqual(result.decks, []);
  assert.deepEqual(result.matchups, []);
  const pairs = [[1, 2], [2, 0], [1, 0], [2, 1]];
  for (const [i, pair] of pairs.entries()) {
    // Reverse both seats in the last game to exercise pair normalization.
    const reversed = i === 3;
    const deckIds = ["coral-garden", "private-" + i];
    await insert({ pair: reversed ? [...pair].reverse() : pair, first: reversed ? 0 : 1,
      winner: [1, 0, 0, 0][i], round: i + 6, reason: reversed ? "concede" : undefined,
      deckIds: reversed ? deckIds.reverse() : deckIds });
    if (i === 0) assert.deepEqual((await get()).matchups, [], "each side needs three pilots");
  }
  result = await get();
  assert.deepEqual(result.overall, { games: 10, normalWins: 7, concessions: 2, timeouts: 1,
    unansweredStarts: 1, averageRounds: 5, roundGames: 9, firstGames: 9, firstWinRate: 55.6, secondWinRate: 44.4 });
  const expectedMatchups = [{ deckId: "coral-garden", deckName: "Coral Garden", opponentDeckId: "custom",
    opponentDeckName: "Custom decks", games: 9, wins: 5, losses: 4, winRate: 55.6 }];
  assert.deepEqual(result.matchups, expectedMatchups);
  await insert({ pair: [2, 0], round: 10, deckIds: ["coral-garden", "coral-garden"] });
  result = await get();
  assert.equal(result.overall.games, 11);
  assert.equal(result.overall.averageRounds, 5.5);
  assert.equal(result.overall.firstWinRate, 60);
  assert.equal(result.overall.secondWinRate, 40);
  assert.deepEqual(result.matchups, expectedMatchups, "mirror matches have no head-to-head winner");
  await insert({ kind: "ranked", status: "closed", reason: "timeout", acted: [true, false] });
  await insert({ kind: "ranked", status: "closed", reason: "timeout", acted: [false, true] });
  await insert({ kind: "ranked", status: "closed", reason: "timeout", acted: [true, true] });
  await insert({ kind: "ranked", status: "closed" });
  await insert({ kind: "friend", status: "closed", reason: "timeout" });
  result.overall.unansweredStarts = 3;
  assert.deepEqual(await get(), result, "unanswered starts never affect completed outcomes or deck statistics");
  assert.deepEqual(result.decks, [
    { id: "coral-garden", name: "Coral Garden", games: 10, appearances: 11, wins: 6, losses: 5, winRate: 54.5 },
    { id: "custom", name: "Custom decks", games: 9, appearances: 9, wins: 4, losses: 5, winRate: 44.4 },
  ]);
  for (let i = 0; i < 6; i++) {
    await insert({ pair: [0, 1 + (i % 2)], kind: "ranked", deckIds: ["blue-water", "private-id"] });
  }
  result = await get();
  assert.equal(result.overall.firstGames, 16);
  assert.deepEqual(result.matchups, expectedMatchups);
  await insert({ kind: "friend", pair: [1, 2], reason: "concede", round: 100 });
  assert.deepEqual(await get(), result, "Casual matches also leave a published report unchanged");
  assert.ok(!result.decks.some(deck => deck.id === "blue-water"), "one pilot cannot unlock a deck row");
  assert.deepEqual(await get(), result, "reading the report never duplicates a game");
});

test("reject raw match rows, untrusted deck IDs and storage errors without disclosing details", async () => {
  const overall = { games: 6, normalWins: 4, concessions: 1, timeouts: 1, unansweredStarts: 0 };
  const base = { scope: "ranked", overall, decks: [], matchups: [] };
  const deck = { id: "coral-garden", games: 5, appearances: 5, wins: 3 };
  const pair = { deckId: deck.id, opponentDeckId: "custom", games: 5, wins: 3 };
  const pairDecks = [deck, { ...deck, id: "custom" }];
  for (const rpcResult of [
    { data: [{ id: "private-id", game: "private" }] },
    { data: { overall, modes: [], decks: [] } }, // stale report from before Ranked-only migration
    { data: { ...base, decks: [{ ...deck, id: "private-id" }] } },
    { data: { ...base, decks: pairDecks, matchups: [{ ...pair, games: 4 }] } },
    { data: { ...base, decks: pairDecks, matchups: [{ ...pair, opponentDeckId: "private-id" }] } },
    { data: { ...base, decks: pairDecks, matchups: [pair, { ...pair, deckId: "custom", opponentDeckId: deck.id }] } },
    { data: { ...base, overall: { ...overall, games: 1 } } },
    { error: { message: "private database error" } },
  ]) {
    const report = createMultiplayerReport({ decks, createAdmin: () => ({ rpc: async () => rpcResult }) });
    const response = await report();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.doesNotMatch(await response.text(), /private/);
  }
});
