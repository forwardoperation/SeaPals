import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { prebuiltDecks } from "../data/decks/prebuiltDecks.js";
import { applyFriendAction, createFriendGame, projectFriendGame } from "./friendMatchGame.mjs";
import { queueCardEffects } from "./friendMatchEffects.mjs";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { cardsById } = jiti("../data/cards/index.js");
const deck = id => prebuiltDecks.find(candidate => candidate.id === id);
const view = (game, seat) => projectFriendGame(game, seat, cardsById);
test("a paid top-deck effect reveals the committed pile only to the player resolving it", () => {
  let game = createFriendGame([deck("coral-garden"), deck("blue-water")], cardsById, seeded(9));
  Object.assign(game, { turn: 0, round: 1, phase: "Build" });
  game.players[0].pals = ["recovery", "blue-tang", "sea-urchin", "fishing", "anemone", "dr-evans"];
  queueCardEffects(game, cardsById["explorer-jordan"]);
  assert.equal(view(game, 0).deckPeek, null);
  game = applyFriendAction(game, 0, { type: "effect", pile: "pals" }, cardsById);
  assert.deepEqual(view(game, 0).deckPeek, { pile: "pals", cardIds: game.players[0].pals.slice(0, 5) });
  assert.equal(view(game, 1).deckPeek, null);
  assert.deepEqual(view(game, 1).actions, []);
  game = applyFriendAction(game, 0, { type: "effect", cardId: "blue-tang" }, cardsById);
  assert.equal(view(game, 0).deckPeek, null);
  assert.equal(view(game, 1).deckPeek, null);
  assert.ok(view(game, 1).log.at(-1).includes("Blue Tang"));
});
function seeded(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

test("all published starter decks can open a private match with a legal face-down setup", () => {
  for (const [index, template] of prebuiltDecks.entries()) {
    const random = seeded(index + 1);
    const decks = [template, prebuiltDecks[(index + 1) % prebuiltDecks.length]];
    let game = createFriendGame(decks, cardsById, random);
    for (const seat of [0, 1]) {
      const owner = view(game, seat), own = owner.players[seat], opponent = owner.players[1-seat];
      assert.equal(own.hand.length, 8, decks[seat].name);
      assert.equal(own.hand.length + own.foundationCount + own.palsCount, 60);
      assert.deepEqual(own.hand, game.players[seat].hand);
      assert.equal(opponent.handCount, 8);
      assert.ok(!Object.hasOwn(opponent, "hand"));
      for (const player of owner.players) {
        assert.ok(!Object.hasOwn(player, "foundation"));
        assert.ok(!Object.hasOwn(player, "pals"));
      }
      assert.ok(!Object.hasOwn(owner, "conditions"));
    }
    const first = game.turn, other = 1 - first;
    const opening = view(game, first).actions[0]?.action;
    assert.equal(opening?.type, "play", decks[first].name);
    assert.throws(() => applyFriendAction(game, other, opening, cardsById, random));
    game = applyFriendAction(game, first, opening, cardsById, random);
    const hidden = view(game, other);
    assert.deepEqual(hidden.players[first].board, []);
    assert.equal(hidden.players[first].handCount, 8);
    assert.equal(hidden.players[first].rp, 3);
    assert.ok(!hidden.log.some(message => message.includes(cardsById[opening.cardId].name)));
    assert.equal(view(game, first).players[first].board[0].cardId, opening.cardId);
    const reply = hidden.actions[0]?.action;
    assert.equal(reply?.type, "play", decks[other].name);
    game = applyFriendAction(game, other, reply, cardsById, random);
    assert.equal(game.round, 1);
    for (const seat of [0, 1]) {
      const publicBoard = view(game, seat).players.map(player => player.board[0].cardId);
      assert.equal(publicBoard[first], opening.cardId);
      assert.equal(publicBoard[other], reply.cardId);
    }
  }
});

test("an attack resolves once with the defender away and both players recover the same public result", () => {
  const game = createFriendGame([deck("coral-garden"), deck("coral-garden")], cardsById, seeded(72));
  const attacker = 0, defender = 1;
  Object.assign(game, { turn: attacker, round: 3, phase: "Attack", serial: 3 });
  game.players[attacker].rp = 2;
  game.players[attacker].board = [{ id: "1", cardId: "spanish-hogfish", entered: 2, under: [] }];
  game.players[defender].board = [
    { id: "2", cardId: "cleaner-shrimp", entered: 2, under: [] },
    { id: "3", cardId: "french-angelfish", entered: 2, under: [] },
  ];
  const moves = view(game, attacker).actions.filter(option => option.action.type === "attack");
  assert.deepEqual(moves.map(option => option.action.target), ["2"]);
  const move = moves[0].action;
  assert.throws(() => applyFriendAction(game, attacker, { ...move, target: "3" }, cardsById));
  assert.throws(() => applyFriendAction(game, defender, move, cardsById));
  const rolls = [.99, .01];
  const resolved = applyFriendAction(game, attacker, move, cardsById, () => rolls.shift() ?? .01);
  assert.equal(resolved.players[attacker].rp, 1);
  assert.deepEqual(resolved.players[defender].board.map(card => card.cardId), ["french-angelfish"]);
  assert.ok(resolved.players[defender].discard.includes("cleaner-shrimp"));
  assert.throws(() => applyFriendAction(resolved, attacker, move, cardsById));
  const returning = JSON.parse(JSON.stringify(resolved));
  const active = view(resolved, attacker), reconnected = view(returning, defender);
  assert.deepEqual(active.lastRoll, reconnected.lastRoll);
  assert.deepEqual(active.log, reconnected.log);
  assert.equal(active.lastRoll.attackerId, "spanish-hogfish");
  assert.equal(active.lastRoll.targetId, "cleaner-shrimp");
  assert.deepEqual(reconnected.players[attacker].board, active.players[attacker].board);
  assert.deepEqual(reconnected.players[defender].hand, game.players[defender].hand);
  assert.ok(!Object.hasOwn(reconnected.players[attacker], "hand"));
  assert.deepEqual(reconnected.actions, []);
});

test("Robotic Survey's private peek and pending reorder are visible only to the player using it", () => {
  const random = seeded(389);
  let game = createFriendGame([deck("darkness-shroud"), deck("blue-water")], cardsById, random);
  Object.assign(game, { turn: 0, phase: "Build", round: 3 });
  game.players[0].hand.push("robotic-survey");
  game.players[0].rp = 8;
  const use = view(game, 0).actions.find(({ action }) => action.type === "play" && action.cardId === "robotic-survey");
  assert.ok(use);
  game = applyFriendAction(game, 0, use.action, cardsById, random);
  const look = view(game, 0).actions.find(({ action }) => action.type === "effect" && action.pile === "pals");
  game = applyFriendAction(game, 0, look.action, cardsById, random);
  const offered = view(game, 0).actions;
  assert.deepEqual(new Set(offered.map(({ action }) => action.cardId)), new Set(game.players[0].pals.slice(0, 5)));
  const other = view(game, 1);
  assert.deepEqual(other.actions, []);
  assert.ok(!Object.hasOwn(other, "pending"));
  const reordered = applyFriendAction(game, 0, offered[0].action, cardsById, random);
  assert.deepEqual(view(reordered, 1), other);
  const fromDisk = JSON.parse(JSON.stringify(reordered));
  assert.deepEqual(view(fromDisk, 0).actions, view(reordered, 0).actions);
});

test("the absent defender's printed evasion and survival abilities resolve with the attack", () => {
  function attackPosition(attacker, defender) {
    const game = createFriendGame([deck("coral-garden"), deck("blue-water")], cardsById, seeded(8));
    Object.assign(game, { turn: 0, round: 3, phase: "Build", serial: 2 });
    game.players[0].board = [{ id: "1", cardId: attacker, entered: 3, under: [] }];
    game.players[1].board = [{ id: "2", cardId: defender, entered: 2, under: [] }];
    queueCardEffects(game, cardsById[attacker], "1");
    return game;
  }
  function rollAgainstDefender(game, values) {
    const move = view(game, 0).actions.find(item => item.action.target === "2").action;
    return applyFriendAction(game, 0, move, cardsById, () => {
      assert.ok(values.length, "Unexpected additional roll");
      return values.shift();
    });
  }
  const evaded = rollAgainstDefender(attackPosition("black-swallower", "bluefin-tuna"), [0.8]);
  assert.equal(view(evaded, 1).lastRoll.outcome, "Agility · tails, attack avoided");
  assert.equal(evaded.lastRoll.defenseTotal, null);
  assert.equal(evaded.players[1].board.length, 1);

  const first = rollAgainstDefender(attackPosition("chimera", "coelacanth"), [0.99, 0.01]);
  assert.equal(view(first, 1).lastRoll.outcome, "Ancient Resilience");
  assert.equal(first.players[1].board.length, 1);
  const restored = JSON.parse(JSON.stringify(first));
  restored.players[0].board.push({ id: "3", cardId: "chimera", entered: 3, under: [] });
  queueCardEffects(restored, cardsById.chimera, "3");
  const second = rollAgainstDefender(restored, [0.99, 0.01]);
  assert.equal(view(second, 1).lastRoll.outcome, "Destroyed");
  assert.equal(second.players[1].board.length, 0);
});

function selectMove(current) {
  const actions = current.actions.map(option => option.action);
  const mandatory = actions.find(action => ["discardExcess", "effect"].includes(action.type));
  if (mandatory) return mandatory;
  const draw = actions.find(action => action.type === "draw" &&
    action.pile === (current.round % 3 === 0 ? "foundation" : "pals"));
  if (draw) return draw;
  const plays = actions.filter(action => action.type === "play");
  if (plays.length) {
    plays.sort((a, b) => (cardsById[b.cardId].victoryPoints ?? 0) - (cardsById[a.cardId].victoryPoints ?? 0));
    return plays[0];
  }
  return actions.find(action => action.type === "attack") ??
    actions.find(action => ["draw", "beginAttack", "endTurn"].includes(action.type));
}

test("a match can reach a winner through only moves offered to its players using real deck lists", () => {
  let victoriesOnPoints = 0;
  for (const [left, right, seed] of [
    ["coral-garden", "blue-water", 44], ["darkness-shroud", "open-ocean-hunt", 103],
  ]) {
    const random = seeded(seed);
    let game = createFriendGame([deck(left), deck(right)], cardsById, random);
    for (let count = 0; game.winner == null && count < 1200; count++) {
      const active = view(game, view(game, 0).turn);
      const move = selectMove(active);
      assert.ok(move, `No legal continuation at round ${game.round} ${game.phase} in ${left} vs. ${right}`);
      game = applyFriendAction(game, active.turn, move, cardsById, random);
    }
    assert.ok(game.winner === 0 || game.winner === 1, `${left} vs. ${right} did not finish within 1200 moves`);
    assert.ok(game.round > 1);
    if (view(game, game.winner).players[game.winner].vp >= game.target) victoriesOnPoints++;
    for (const seat of [0, 1]) {
      assert.equal(view(game, seat).phase, "Finished");
      assert.equal(view(game, seat).winner, game.winner);
      assert.deepEqual(view(game, seat).actions, []);
    }
  }
  assert.ok(victoriesOnPoints > 0, "At least one played game should reach the printed 30 VP victory target.");
});
