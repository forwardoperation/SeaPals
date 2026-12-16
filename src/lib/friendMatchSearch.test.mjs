import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { prebuiltDecks } from "../data/decks/prebuiltDecks.js";
import { applyFriendAction, createFriendGame, projectFriendGame } from "./friendMatchGame.mjs";
import { queueCardEffects } from "./friendMatchEffects.mjs";

const { cardsById } = createJiti(import.meta.url, { fsCache: false })("../data/cards/index.js");
const project = (game, seat = 0) => projectFriendGame(game, seat, cardsById);
const apply = (game, command, seat = 0) => applyFriendAction(game, seat, command, cardsById, () => .55);
const select = (...cardIds) => ({ type: "effect", option: "select", cardIds });

function pendingSearch(source, overrides = {}) {
  const game = createFriendGame(prebuiltDecks.slice(0, 2), cardsById, () => .25);
  Object.assign(game, { round: 2, turn: 0, phase: "Build", setupDone: [true, true] });
  Object.assign(game.players[0], {
    hand: [], foundation: ["sardine-ball-base", "sardine-ball-stage1"],
    pals: ["blue-crab", "blue-tang", "arrow-crab", "blue-crab"], ...overrides,
  });
  queueCardEffects(game, cardsById[source]);
  return game;
}

test("Crab Trap offers each eligible copy privately and commits only a complete valid batch", () => {
  const game = pendingSearch("crab-trap");
  const before = structuredClone(game);
  const search = project(game).search;
  assert.deepEqual(search.cardIds, ["arrow-crab", "blue-crab", "blue-crab"]);
  assert.deepEqual([search.sourceCardId, search.effectType, search.min, search.max], ["crab-trap", "searchDeck", 0, 2]);
  assert.deepEqual(search.effect, { targetKind: "creature", targetCategories: ["invertebrate"] });
  assert.equal(search.revealToOpponent, true);
  assert.equal(search.shuffleAfterwards, true);
  assert.equal(project(game, 1).search, null);
  assert.equal(project(game, 1).actions.length, 0);
  assert.equal(JSON.stringify(project(game, 1)).includes("arrow-crab"), false);
  for (const bad of [
    select("blue-tang"), select("blue-crab", "blue-tang"), select("arrow-crab", "arrow-crab"),
    select("blue-crab", "blue-crab", "arrow-crab"), select("blue-crab", null), select("blue-crab", {}),
    { ...select("blue-crab"), cardIds: "blue-crab" }, { ...select("blue-crab"), cardId: "blue-crab" },
    { ...select("blue-crab"), cost: 0 }, { ...select("blue-crab"), type: "play" },
  ]) assert.throws(() => apply(game, bad));
  assert.throws(() => apply(game, select("blue-crab"), 1));
  assert.deepEqual(game, before);
  const result = apply(game, select("blue-crab", "blue-crab"));
  assert.deepEqual(result.players[0].hand, ["blue-crab", "blue-crab"]);
  assert.deepEqual(result.players[0].pals.toSorted(), ["arrow-crab", "blue-tang"]);
  assert.equal(result.pending.length, 0);
  assert.equal(project(result).search, null);
  assert.equal(project(result, 1).log.filter(line => line.includes("Selected Blue Crab")).length, 2);
  assert.throws(() => apply(result, select("blue-crab")));
  assert.deepEqual(apply(game, select("arrow-crab")).players[0].hand, ["arrow-crab"]);
  assert.equal(apply(game, select()).pending.length, 0);
});

test("a previously saved one-at-a-time search resumes at the remaining count", () => {
  const one = apply(pendingSearch("crab-trap"), { type: "effect", cardId: "blue-crab" });
  const restored = JSON.parse(JSON.stringify(one));
  assert.deepEqual(project(restored).search.cardIds, ["arrow-crab", "blue-crab"]);
  assert.equal(project(restored).search.max, 1);
  assert.throws(() => apply(restored, select("arrow-crab", "blue-crab")));
  assert.deepEqual(apply(restored, select("arrow-crab")).players[0].hand, ["blue-crab", "arrow-crab"]);
  assert.equal(apply(restored, { type: "effect", option: "finish" }).pending.length, 0);
});

test("mandatory searches cannot be skipped, and unshown results remain private", () => {
  const school = pendingSearch("sardine-ball-stage1");
  assert.equal(project(school).search.actionName, "Momentum");
  assert.equal(project(school).search.min, 1);
  assert.throws(() => apply(school, select()));
  assert.throws(() => apply(school, select("blue-tang")));
  assert.deepEqual(apply(school, select("sardine-ball-base")).players[0].hand, ["sardine-ball-base"]);
  const grunt = pendingSearch("bluestriped-grunt");
  assert.equal(project(grunt).search.actionName, "Call for Family");
  assert.equal(project(grunt).search.min, 0);
  assert.deepEqual(project(grunt).search.cardIds, ["blue-tang"]);
  const result = apply(grunt, select("blue-tang"));
  assert.deepEqual(result.players[0].hand, ["blue-tang"]);
  assert.equal(project(result, 1).log.some(line => line.includes("Blue Tang")), false);
  assert.equal(apply(grunt, select()).pending.length, 0);
});

test("Explorer offers only creatures in the chosen top five and shuffles only that window", () => {
  const start = pendingSearch("explorer-jordan", {
    pals: ["fishing", "recovery", "blue-tang", "ocean-jake", "blue-tang", "arrow-crab"],
  });
  assert.equal(project(start).search, null);
  assert.throws(() => apply(start, select("blue-tang")));
  const game = apply(start, { type: "effect", pile: "pals" });
  const search = project(game).search;
  assert.deepEqual([search.pile, search.actionName, search.min, search.max], ["pals", "Explore", 0, 1]);
  assert.deepEqual(search.cardIds, ["blue-tang", "blue-tang"]);
  assert.equal(project(game, 1).search, null);
  assert.throws(() => apply(game, select("fishing")));
  assert.throws(() => apply(game, select("arrow-crab")));
  assert.throws(() => apply(game, select("blue-tang", "blue-tang")));
  const result = apply(game, select("blue-tang"));
  assert.deepEqual(result.players[0].hand, ["blue-tang"]);
  assert.equal(result.players[0].pals.at(-1), "arrow-crab");
  assert.equal(result.players[0].pals.length, 5);
  assert.equal(apply(game, select()).players[0].pals.length, 6);
});

test("Restocking routes selections to the correct pile and Ocean Jake locks the recovered copy", () => {
  const restock = pendingSearch("restocking", { discard: ["sardine-ball-base", "blue-tang", "restocking"] });
  assert.equal(project(restock).search.destination, "deck");
  const returned = apply(restock, select("blue-tang", "sardine-ball-base")).players[0];
  assert.deepEqual(returned.discard, ["restocking"]);
  assert.equal(returned.foundation.filter(id => id === "sardine-ball-base").length, 2);
  assert.equal(returned.pals.filter(id => id === "blue-tang").length, 2);
  const jake = pendingSearch("ocean-jake", { lost: ["blue-tang", "ocean-jake"] });
  assert.deepEqual(project(jake).search.cardIds, ["blue-tang"]);
  assert.throws(() => apply(jake, select("ocean-jake")));
  const recovered = apply(jake, select("blue-tang")).players[0];
  assert.deepEqual(recovered.lost, ["ocean-jake"]);
  assert.deepEqual(recovered.hand, ["blue-tang"]);
  assert.deepEqual(recovered.lockedCards, ["blue-tang"]);
});

test("a batch command cannot replace a different pending card decision", () => {
  const game = pendingSearch("dr-evans", { hand: ["blue-crab"] });
  game.pending = [{ cardId: "arrow-crab", effect: { type: "discardThenSearchDeck", discard: { amount: 2 } } }];
  assert.equal(project(game).search, null);
  assert.throws(() => apply(game, select("blue-crab")));
  assert.deepEqual(game.players[0].hand, ["blue-crab"]);
});
