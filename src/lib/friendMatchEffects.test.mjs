import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { canPlayFriendSupport, effectChoices, queueCardEffects, resolveCardEffect } from "./friendMatchEffects.mjs";

const { supportCards } = createJiti(import.meta.url, { fsCache: false })("../data/cards/support.js");
const fixtureCards = [
  { id: "abyss", name: "Abyss", kind: "habitat" },
  { id: "coral", name: "Coral", kind: "coral", health: 40 },
  { id: "school", name: "School", kind: "creature", category: "fish", tags: ["creature-school"], health: 30 },
  { id: "crab", name: "Crab", kind: "creature", category: "invertebrate" },
  { id: "clam", name: "Clam", kind: "creature", category: "invertebrate" },
  { id: "eel", name: "Eel", kind: "creature", category: "fish" },
  { id: "squid", name: "Squid", kind: "creature", onPlay: [
    "Ensnare: Flip a coin. If heads the defending creature gets -3 defense on your next attack. You may perform this once per attack.",
    "Grab from the Deep: Two D10 attacks targeting all creature classes.",
  ] },
];
const catalog = Object.fromEntries([...supportCards, ...fixtureCards].map(c => [c.id, c]));
function game() {
  const player = () => ({ hand: [], foundation: [], pals: [], discard: [], lost: [], board: [], rp: 0 });
  return { players: [player(), player()], turn: 0, round: 1, pending: [], log: [], winner: null };
}
const helpers = {
  shuffle: cards => [...cards].reverse(),
  random: () => .3,
  note: (g, text) => g.log.push(text),
  cap: () => 10,
  removeBoard: (p, id, cards, zone = "discard") => p[zone].push(p.board.splice(p.board.findIndex(e => e.id === id), 1)[0].cardId),
};
function resolve(g, fields, h = helpers) {
  resolveCardEffect(g, 0, { type: "effect", ...fields }, catalog, h);
}
function choices(g, h = helpers) { return effectChoices(g, 0, catalog, h).map(option => option.action); }

test("Scientist Jes commits to one mode before exposing search results, and keeps the draw private", () => {
  const g = game();
  const p = g.players[0];
  p.pals = ["abyss", "crab"];
  p.foundation = ["school", "coral"];
  queueCardEffects(g, catalog["scientist-jes"]);
  assert.deepEqual(choices(g).map(a => a.option), ["search", "draw"]);
  assert.deepEqual(effectChoices(g, 1, catalog), []);
  assert.throws(() => resolve(g, { cardId: "abyss" }), /no longer available/);
  const search = structuredClone(g);
  resolve(search, { option: "search" });
  assert.deepEqual(choices(search).map(a => a.cardId), ["abyss"]);
  resolve(search, { cardId: "abyss" });
  assert.deepEqual(search.players[0].hand, ["abyss"]);
  assert.doesNotMatch(search.log.join(" "), /Abyss/);
  resolve(g, { option: "draw" });
  resolve(g, { foundation: 1 });
  assert.deepEqual(p.hand, ["school", "abyss"]);
  assert.deepEqual(g.pending, []);
  assert.doesNotMatch(g.log.join(" "), /school|abyss/i);
});

test("Dr. Evans discards the hand before drawing and loses on an incomplete required draw", () => {
  const g = game();
  const p = g.players[0];
  p.hand = ["crab", "clam"];
  p.pals = ["eel"];
  queueCardEffects(g, catalog["dr-evans"]);
  resolve(g, { option: "apply" });
  assert.deepEqual(p.discard, ["crab", "clam"]);
  assert.deepEqual(p.hand, []);
  resolve(g, { foundation: 0 });
  assert.equal(g.winner, 1);
  assert.equal(g.phase, "Finished");
  assert.deepEqual(p.hand, ["eel"]);
});

test("Crab Trap reveals each chosen card, supports resuming a search, and shuffles on early finish", () => {
  let g = game();
  g.players[0].pals = ["crab", "eel", "clam", "crab"];
  queueCardEffects(g, catalog["crab-trap"]);
  assert.deepEqual(choices(g).map(a => a.cardId ?? a.option), ["clam", "crab", "finish"]);
  resolve(g, { cardId: "crab" });
  g = JSON.parse(JSON.stringify(g));
  assert.equal(g.pending[0].remaining, 1);
  assert.match(g.log.join(" "), /Selected Crab/);
  assert.throws(() => resolve(g, { cardId: "eel" }), /no longer available/);
  resolve(g, { option: "finish" });
  assert.deepEqual(g.players[0].pals, ["crab", "clam", "eel"]);
  assert.deepEqual(g.players[0].hand, ["crab"]);
});

test("Robotic Survey privately reorders the top five one physical card at a time", () => {
  const g = game();
  const p = g.players[0];
  p.pals = ["crab", "eel", "crab", "abyss", "clam", "recovery"];
  queueCardEffects(g, catalog["robotic-survey"]);
  assert.deepEqual(choices(g), [{ type: "effect", pile: "pals" }]);
  resolve(g, { pile: "pals" });
  assert.deepEqual(effectChoices(g, 1, catalog), []);
  assert.throws(() => resolve(g, { cardId: "recovery" }), /no longer available/);
  for (const cardId of ["crab", "crab", "clam", "abyss", "eel"]) resolve(g, { cardId });
  assert.deepEqual(p.pals, ["crab", "crab", "clam", "abyss", "eel", "recovery"]);
  assert.doesNotMatch(g.log.join(" "), /abyss|crab/i);
});

test("Explorer Jordan reveals a creature from the inspected five and shuffles just their remainder", () => {
  const g = game();
  const p = g.players[0];
  p.pals = ["crab", "abyss", "recovery", "eel", "clam", "fishing"];
  queueCardEffects(g, catalog["explorer-jordan"]);
  resolve(g, { pile: "pals" });
  assert.deepEqual(choices(g).map(a => a.cardId ?? a.option), ["clam", "crab", "eel", "finish"]);
  resolve(g, { cardId: "eel" });
  assert.deepEqual(p.hand, ["eel"]);
  assert.deepEqual(p.pals, ["clam", "recovery", "abyss", "crab", "fishing"]);
  assert.match(g.log.join(" "), /Revealed Eel/);
});

test("Restocking routes the cards into their personal decks and Ocean Jake excludes itself", () => {
  const g = game();
  const p = g.players[0];
  p.discard = ["school", "crab"];
  queueCardEffects(g, catalog.restocking);
  resolve(g, { cardId: "school" });
  resolve(g, { cardId: "crab" });
  assert.deepEqual(p.foundation, ["school"]);
  assert.deepEqual(p.pals, ["crab"]);
  assert.equal(canPlayFriendSupport(g, 0, catalog["ocean-jake"], catalog), false);
  p.lost = ["eel", "ocean-jake"];
  queueCardEffects(g, catalog["ocean-jake"]);
  assert.deepEqual(choices(g).map(a => a.cardId), ["eel"]);
  resolve(g, { cardId: "eel" });
  assert.deepEqual(p.lost, ["ocean-jake"]);
  assert.deepEqual(p.hand, ["eel"]);
  assert.deepEqual(p.lockedCards, ["eel"]);
});

test("Coral Heal and Cement offer only eligible friendly corals and update the chosen instance", () => {
  const g = game();
  const p = g.players[0];
  p.board = [{ id: "1", cardId: "coral", health: 33, stunned: true, penalty: 2, stunnedUntil: 2 },
    { id: "2", cardId: "coral", health: 40 }, { id: "3", cardId: "school", health: 1 }];
  for (const cardId of ["coral-heal", "coral-cement"]) {
    assert.equal(canPlayFriendSupport(g, 0, catalog[cardId], catalog), true);
    queueCardEffects(g, catalog[cardId]);
    assert.deepEqual(choices(g).map(a => a.target), ["1"]);
    resolve(g, { target: "1" });
    assert.equal(canPlayFriendSupport(g, 0, catalog[cardId], catalog), false);
  }
  assert.deepEqual(p.board[0], { id: "1", cardId: "coral", health: 40, stunned: false, penalty: 0 });
});

test("Ensnare rolls independently on each on-play attack and requires only the attacker", () => {
  const g = game();
  g.players[0].board = [{ id: "1", cardId: "squid" }];
  g.players[1].board = [{ id: "2", cardId: "eel" }, { id: "3", cardId: "eel" }];
  const strikes = [];
  const flips = [.1, .8];
  const h = { ...helpers, random: () => flips.shift(), attackChoices: () => ["2", "3"].map(target => ({ target, label: "Eel" })),
    attack: (_g, _seat, source, target, effect) => strikes.push([source, target, effect.defenseModifier]) };
  queueCardEffects(g, catalog.squid, "1");
  assert.equal(g.pending.length, 1);
  assert.equal(g.pending[0].remaining, 2);
  for (const target of ["2", "3"]) {
    assert.deepEqual(effectChoices(g, 1, catalog, h), []);
    assert.throws(() => resolve(g, { target: "1" }, h), /no longer available/);
    if (target === "3") assert.throws(() => resolve(g, { target: "2", ensnare: true }, h), /no longer available/);
    resolve(g, { target, ensnare: true }, h);
  }
  assert.deepEqual(strikes, [["1", "2", -3], ["1", "3", 0]]);
  assert.deepEqual(g.pending, []);
});
