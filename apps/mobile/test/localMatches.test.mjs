import assert from "node:assert/strict";
import test from "node:test";
import { createLocalMatch, readLocalMatches, recordLocalMatchResult, summarizeLocalMatches } from "../src/localMatches.mjs";
import { createBuildDeckSnapshot, resolveBuildDeckSnapshot } from "../../../src/app/simulator/standaloneDeck.mjs";
import { getMatchRewards } from "../src/digitalShop.mjs";

const decks = { playerDeckId: "starter", opponentDeckId: "other" };
const cohort = Array.from({ length: 15 }, (_, i) => ({ id: `card-${i}`, kind: "coral", stage: 0, vp: 1 }));
const catalog = Object.fromEntries(cohort.map((card) => [card.id, card]));
const owned = Object.fromEntries(cohort.map(({ id }) => [id, 4]));

test("old CPU ladder results retain credits and challenge rewards without reporting competitive points", () => {
  const legacy = ["win", "win", "win", "loss", "loss"].map((outcome, index) => ({
    id: String(index), mode: index === 4 ? "casual" : "ranked", outcome, ...decks,
  }));
  const matches = readLocalMatches(JSON.stringify(legacy));
  assert.deepEqual(matches, legacy);
  assert.equal(getMatchRewards(matches, "missing"), null);
  const third = getMatchRewards(matches, "2");
  assert.equal(third.credits, 180);
  assert.deepEqual(third.challenges.map(({id}) => id), ["matches", "wins"]);
  assert.equal(third.rank, null);
  assert.deepEqual(getMatchRewards(matches, "3"), { credits: 20, challenges: [], rank: null, pack: true });
  assert.deepEqual(getMatchRewards(matches, "4"), { credits: 20, challenges: [], rank: null, pack: true });
  assert.deepEqual(getMatchRewards(recordLocalMatchResult(matches, matches[2]), "2"), third);
});

test("resumed CPU ladder games count once as casual without tracking rank", () => {
  let matches = readLocalMatches(null);
  function finish(id, mode, outcome) {
    matches = recordLocalMatchResult(matches, { id, mode, outcome, ...decks });
  }
  finish("first", "ranked", "loss");
  for (const id of ["second", "third", "fourth"]) finish(id, "ranked", "win");
  finish("practice", "casual", "win");
  finish("constructed", "build", "win");
  const saved = readLocalMatches(JSON.stringify(matches));
  assert.equal(recordLocalMatchResult(saved, { id: "fourth", mode: "ranked", outcome: "win", ...decks }), saved);
  assert.deepEqual(saved.map(({ mode }) => mode), ["casual", "casual", "casual", "casual", "casual", "build"]);
  assert.deepEqual(summarizeLocalMatches(saved), { played: 6, wins: 5, losses: 1, draws: 0 });
  assert.equal(getMatchRewards(saved, "fourth").rank, null);
});

test("a new rematch keeps the checkpoint's mode and manifest, while custom settings always start casual", () => {
  const snapshot = createBuildDeckSnapshot({ id: "starter", name: "Reef trial", cards: owned }, owned, catalog);
  const built = createLocalMatch({ kind: "launch", ...decks }, "build", snapshot);
  const rematch = createLocalMatch({ kind: "rematch", previous: built, ...decks }, "ranked");
  assert.equal(rematch.mode, "build");
  assert.equal(rematch.playerDeckSnapshot, snapshot);
  assert.notEqual(rematch.id, built.id);
  const casual = createLocalMatch({ kind: "custom", previous: rematch, ...decks }, "ranked");
  assert.equal(casual.mode, "casual");
  assert.equal(casual.playerDeckSnapshot, null);
  assert.throws(() => createLocalMatch({ kind: "launch", ...decks }, "build"), /valid deck/);
});

test("build snapshots verify ownership and legality at launch and immutable composition on restore", () => {
  const cards = { ...owned };
  const snapshot = createBuildDeckSnapshot({ id: "starter", name: "Test", cards }, owned, catalog);
  cards["card-0"]--;
  assert.equal(resolveBuildDeckSnapshot(JSON.parse(JSON.stringify(snapshot)), "starter", catalog).cards[0].quantity, 4);
  assert.throws(() => resolveBuildDeckSnapshot(snapshot, "other", catalog), /does not match/);
  assert.throws(() => resolveBuildDeckSnapshot({ ...snapshot, fingerprint: "deck-v1-0000000000000000" }, "starter", catalog), /fingerprint/);
  assert.throws(() => createBuildDeckSnapshot({ id: "starter", name: "Test", cards }, owned, catalog), /60 cards/);
  assert.throws(() => createBuildDeckSnapshot({ id: "starter", name: "Test", cards: owned }, cards, catalog), /only 3 are owned/);
});

test("CPU games with custom decks always launch and rematch casually, even from a legacy ranked checkpoint", () => {
  const custom = { playerDeckId: "custom-reef", opponentDeckId: "blue-water" };
  const snapshot = createBuildDeckSnapshot({ id: custom.playerDeckId, name: "My reef", cards: owned }, owned, catalog);
  for (const mode of ["ranked", "casual"]) {
    const match = createLocalMatch({ kind: "launch", ...custom }, mode, snapshot);
    assert.equal(match.mode, "casual");
    const rematch = createLocalMatch({ kind: "rematch", ...custom, previous: { ...match, mode } }, "casual");
    assert.equal(match.playerDeckSnapshot, snapshot);
    assert.equal(rematch.playerDeckSnapshot, snapshot);
    assert.equal(rematch.mode, "casual");
    assert.notEqual(rematch.id, match.id);
  }
  assert.equal(createLocalMatch({ kind: "custom", ...custom }, "ranked", snapshot).mode, "casual");
  assert.throws(() => createLocalMatch({ kind: "launch", ...custom }, "ranked"), /valid deck/);
  assert.throws(() => createLocalMatch({ kind: "launch", ...decks }, "casual", snapshot), /valid deck/);
});
