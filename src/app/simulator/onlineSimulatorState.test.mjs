import test from "node:test";
import assert from "node:assert/strict";
import { applyFriendAction, createFriendGame, projectFriendGame } from "../../lib/friendMatchGame.mjs";
import { applyOnlineLayout, onlineInspectionId, onlineInstance, onlineSearchContext, onlineSimulatorState, onlineTurnPresentation, onlineUpgrades, pendingOnlineAttack } from "./onlineSimulatorState.mjs";
import { createCompactTurnStages } from "./compactTurnSequence.mjs";
import { getEcosystemSchoolDensityCommitted } from "./schoolDensityRules.mjs";

const cards = {
  base: { id: "base", name: "Coral", kind: "coral", health: 50, stage: 0, cost: { rp: 1 },
    slots: [{ slotClass: "fish", count: 2 }, { slotClass: "invertebrate" }] },
  school: { id: "school", name: "School", kind: "creature", tags: ["creature-school"], stage: 0, health: 30, slots: [] },
  anemone: { id: "anemone", kind: "creature", category: "invertebrate", zone: "reef" },
  fish: { id: "fish", name: "Fish", kind: "creature", category: "fish", zone: "reef", schoolDensityRequirement: 3 },
  ocean: { id: "ocean", name: "Ray", kind: "creature", zone: "ocean" },
  habitat: { id: "habitat", kind: "habitat", health: 40 },
  current: { id: "current", kind: "condition", name: "Current" },
};

function player(board = []) {
  return { board, handCount: 2, rp: 6, vp: 13, rpCap: 9, foundationCount: 4, palsCount: 7, discard: ["fish"], lost: ["ocean"] };
}

function view(seat = 0, board = []) {
  const game = { round: 4, first: 1, turn: 0, phase: "Build", target: 30, conditionId: "current",
    log: ["First", "Second"], persistent: ["current"], conditionCount: 5,
    players: [player(board), player()], actions: [], winner: null };
  game.players[seat].hand = ["fish", "fish"];
  return { seat, game, status: "playing" };
}

test("online openings replay only unseen V2 stages, including when the same condition returns", () => {
  const match = view(1);
  const income = { rpBefore: 3, rpAfter: 6, collectedRp: 3, cappedRp: 0, rpSources: [{ key: "round-supply", amount: 3 }] };
  Object.assign(match.game, { turnOwner: 1, turnIncome: income, phase: "Choose" });
  const stages = opening => createCompactTurnStages(opening).map(stage => stage.kind);
  const opening = onlineTurnPresentation(match, cards, null);
  assert.equal(opening.turnLabel, "Your Turn");
  assert.equal(opening.roundNumber, 4);
  assert.equal(opening.condition, cards.current);
  assert.equal(opening.rpAfter, 6);
  assert.deepEqual(stages(opening), ["turn", "condition", "rp"]);
  const seen = { owner: "player", round: 4 };
  // Seat zero has a forced discard. Returning control is still the same turn.
  assert.equal(onlineTurnPresentation(match, cards, seen), null);
  match.game.turn = 1;
  assert.equal(onlineTurnPresentation(match, cards, seen), null);
  match.game.turnOwner = match.game.turn = 0;
  const handoff = onlineTurnPresentation(match, cards, seen);
  assert.equal(handoff.turnLabel, "Opponent's Turn");
  assert.deepEqual(stages(handoff), ["turn", "rp"]);
  match.game.round++;
  delete match.game.turnIncome;
  assert.deepEqual(stages(onlineTurnPresentation(match, cards, seen)), ["turn", "condition"]);
  match.status = "finished";
  assert.equal(onlineTurnPresentation(match, cards, seen), null);
  match.status = "playing";
  match.game.phase = "Setup";
  assert.equal(onlineTurnPresentation(match, cards, null), null);
});

test("a layout survives a revision without overriding changed cards or inherited slots", () => {
  const match = view(0, [{ id: "1", cardId: "base" }]);
  const first = onlineSimulatorState(match, cards);
  const slot = first.playerCorals[0].slots[0].id;
  const layout = { "1": { cardId: "base", x: 23, y: 40, positions: { [slot]: { top: "25%", left: "50%" } } } };
  match.game.players[0].board.push({ id: "2", host: "1", slot: 0, cardId: "fish" });
  const refreshed = onlineSimulatorState(match, cards);
  const [coral] = applyOnlineLayout(refreshed, layout).playerCorals;
  assert.equal(coral.x, 23);
  assert.equal(coral.slots[0].position.top, "25%");
  assert.equal(coral.slots[0].cardInstanceId, "2");
  assert.equal(refreshed.playerCorals[0].slots[0].position, null);
  layout["1"].cardId = "other";
  assert.equal(applyOnlineLayout(refreshed, layout).playerCorals[0], refreshed.playerCorals[0]);
});

test("upgrades retain placement and animate only a real stage change for each viewer", () => {
  const catalog = {
    ...cards,
    base: { ...cards.base, upgrade: { canUpgrade: true, nextCardId: "grown" } },
    grown: { ...cards.base, id: "grown", stage: 1, name: "Grown" },
  };
  for (const seat of [0, 1]) {
    const match = view(seat, [{ id: "1", cardId: "base", entered: 0 }]);
    const before = onlineSimulatorState(match, catalog);
    const owner = seat ? "opponent" : "player";
    const coral = seat ? before.opponent.corals[0] : before.playerCorals[0];
    assert.equal(coral.stageEnteredTurn, 1);
    const slot = coral.slots[0].id;
    const layout = { "1": { cardId: "base", x: 21, y: 37, positions: { [slot]: { top: "12%" } } } };
    match.game.players[0].board[0] = { id: "1", cardId: "grown", entered: 4, upgradeCost: 2 };
    match.game.players[0].vp++;
    const after = applyOnlineLayout(onlineSimulatorState(match, catalog), layout, catalog);
    if (!seat) {
      assert.equal(after.playerCorals[0].x, 21);
      assert.equal(after.playerCorals[0].slots[0].position.top, "12%");
    }
    const events = onlineUpgrades(before, after, catalog);
    assert.equal(events.length, 1);
    assert.equal(events[0].owner, owner);
    assert.equal(events[0].cost, 2);
    assert.equal(events[0].after.vp - events[0].before.vp, 1);
    assert.deepEqual(onlineUpgrades(after, after, catalog), []);
    assert.deepEqual(onlineUpgrades(null, after, catalog), []);
    match.game.players[0].board[0].id = "2";
    assert.deepEqual(onlineUpgrades(before, onlineSimulatorState(match, catalog), catalog), []);
  }
});

test("the V2 picker groups legal copies but keeps Explorer's top cards in deck order", () => {
  const search = { cardIds: ["fish", "fish", "anemone"], sourceCardId: "trap", max: 2, min: 0, effectType: "searchDeck" };
  const play = { type: "play", cardId: "trap" };
  const picker = onlineSearchContext(search, { ...cards, trap: { kind: "support" } }, play);
  assert.deepEqual(picker.candidates, ["fish", "anemone"]);
  assert.equal(picker.onlineSearch.cardIds.length, 3);
  assert.equal(picker.maxSelect, 2);
  assert.deepEqual(picker.play, play);
  const explorer = onlineSearchContext({ ...search, effectType: "chooseFromTopDeck" }, cards);
  assert.equal(explorer.event, "choose-explorer-card");
  assert.deepEqual(explorer.candidates, search.cardIds);
  assert.equal(explorer.play, null);
});

test("resumed On Play attacks mark each legal target once and preserve optional choices", () => {
  const match = view(0, [{ id: "1", cardId: "ocean" }]);
  match.game.players[1].board = [{ id: "2", cardId: "base" }, { id: "3", cardId: "fish", host: "2", slot: 1 }];
  const state = onlineSimulatorState(match, cards);
  const target = { sourceId: "1", attackDice: "D6", action: { type: "effect", target: "3" } };
  const actions = [{ ...target, action: { ...target.action, ensnare: true } }, target];
  const attack = pendingOnlineAttack(state, actions);
  assert.equal(attack.onPlay, true);
  assert.equal(attack.attackOverride.attackDice, "D6");
  assert.equal(attack.targets.length, 1);
  assert.equal(attack.targets[0].instanceId, "3");
  assert.equal(attack.targets[0].slotId, state.opponent.corals[0].slots[1].id);
  assert.deepEqual(attack.targets[0].alternatives, actions);
  assert.equal(pendingOnlineAttack(state, []), null);
  assert.equal(pendingOnlineAttack(state, [{ ...target, attackDice: null }]), null);
});

test("a real online deal conceals the other player's first placement and both draw piles", () => {
  const deck = { cards: ["base", "fish", "ocean"].map(cardId => ({ cardId, quantity: 4 })) };
  const game = createFriendGame([deck, deck], cards, () => 0.25);
  const opening = projectFriendGame(game, 0, cards);
  const position = { x: 39.5, y: 61 };
  const next = applyFriendAction(game, 0, { ...opening.actions[0].action, position }, cards);
  const mine = onlineSimulatorState({ seat: 0, game: projectFriendGame(next, 0, cards) }, cards);
  const theirs = onlineSimulatorState({ seat: 1, game: projectFriendGame(next, 1, cards) }, cards);
  assert.equal(mine.gamePhase, "setup");
  assert.equal(mine.isPlayerTurn, true);
  assert.equal(theirs.isPlayerTurn, true);
  assert.equal(theirs.gamePhase, "setup");
  assert.equal(mine.startingPlayer, "player");
  const finished = applyFriendAction(next, 0, { type: "finishSetup" }, cards);
  const waiting = onlineSimulatorState({ seat: 0, game: projectFriendGame(finished, 0, cards) }, cards);
  const active = onlineSimulatorState({ seat: 1, game: projectFriendGame(finished, 1, cards) }, cards);
  assert.equal(waiting.isPlayerTurn, false);
  assert.equal(active.isPlayerTurn, true);
  assert.equal(active.gamePhase, "setup");
  assert.deepEqual(active.opponent.corals, []);
  assert.equal(theirs.startingPlayer, "opponent");
  assert.deepEqual(mine.hand, next.players[0].hand);
  assert.equal(mine.playerCorals[0].x, position.x);
  assert.equal(mine.playerCorals[0].y, position.y);
  assert.equal(theirs.opponent.rp, 3);
  assert.equal(theirs.opponent.vp, 0);
  assert.deepEqual(theirs.opponent.corals, []);
  assert.deepEqual(theirs.opponent.hand, Array(8).fill(null));
  assert.deepEqual(mine.palsDeck, Array(4).fill(null));
  assert.deepEqual(mine.conditionDeck, [null]);
  assert.equal(onlineSimulatorState({ status: "invited" }, cards), null);
});

test("the seat view retains public counters, open water, habitat damage, schools and hosted density", () => {
  const match = view(0, [
    { id: "9", cardId: "fish", host: "4", density: 0 },
    { id: "3", cardId: "fish", host: "1", slot: 1, density: 2 },
    { id: "4", cardId: "anemone", host: "1", slot: 2, density: 1 },
    { id: "1", cardId: "base", health: 33, maxHealth: 65, stunned: true, entered: 2, penalty: 1, position: { x: 0, y: 23 } },
    { id: "2", cardId: "school", health: 17 },
    { id: "5", cardId: "ocean", density: 2, position: { x: -10, y: 110 } },
    { id: "6", cardId: "habitat", health: 9, position: { x: 23, y: 76 } },
    { id: "7", cardId: "fish", density: 1 },
    { id: "8", cardId: "fish", host: "1", slot: 3, density: 1, slotDescriptor: { slotClass: "fish", zone: "reef" } },
  ]);
  Object.assign(match.game.players[0], { usedDiscounts: { current: 1 }, aideUsed: true });
  const before = structuredClone(match);
  const state = onlineSimulatorState(match, cards);
  const coral = state.playerCorals[0];
  assert.deepEqual(state.playerCorals.map(card => card.id), ["1", "2"]);
  assert.deepEqual([coral.health, coral.maxHealth, coral.x, coral.y], [33, 65, 0, 23]);
  assert.equal(coral.statuses[0].type, "stunned");
  assert.equal(coral.rpPenaltyNextTurn, 1);
  assert.deepEqual(coral.slots.map(slot => slot.cardInstanceId), [null, "3", "4", "8"]);
  assert.equal(coral.slots[1].id, "1-0-1");
  assert.equal(coral.slots[3].slotClass, "fish");
  assert.deepEqual(coral.slots[2].hostedCardIds, ["fish"]);
  assert.deepEqual(coral.slots[2].hostedCardInstanceIds, ["9"]);
  assert.deepEqual(state.playerReefCreatureInstances[0].position, { x: -10, y: 110 });
  assert.equal(state.playerOrphanCreatureInstances[0].instanceId, "7");
  assert.equal(state.playerHabitatInstances[0].currentHealth, 9);
  assert.deepEqual(state.playerHabitatInstances[0].position, { x: 23, y: 76 });
  assert.equal(getEcosystemSchoolDensityCommitted({
    foundations: state.playerCorals, reefCreatureInstances: state.playerReefCreatureInstances,
    orphanCreatureInstances: state.playerOrphanCreatureInstances,
    commitmentsByInstanceId: state.schoolDensityCommitmentsByInstanceId,
  }, cards), 7);
  assert.deepEqual([state.rp, state.rpCap, state.vp, state.victoryTarget], [6, 9, 13, 30]);
  assert.deepEqual([state.activeConditionId, state.persistentConditionIds], ["current", ["current"]]);
  assert.deepEqual(state.conditionDensityUses, { current: 1 });
  assert.equal(state.aideUsed, true);
  assert.deepEqual(state.discardPile, ["fish"]);
  assert.deepEqual(state.lostZone, ["ocean"]);
  assert.deepEqual(state.log, ["Second", "First"]);
  assert.deepEqual(match, before);
});

test("attack targets and inspections round-trip stable IDs for duplicates on either seat", () => {
  const board = [
    { id: "1", cardId: "base" }, { id: "2", cardId: "anemone", host: "1", slot: 2 },
    { id: "3", cardId: "fish", host: "2" }, { id: "4", cardId: "fish", host: "1", slot: 0 },
    { id: "5", cardId: "ocean" }, { id: "6", cardId: "habitat" }, { id: "7", cardId: "anemone" },
    { id: "8", cardId: "fish", host: "7" }, { id: "9", cardId: "school" },
  ];
  for (const seat of [0, 1]) {
    const owner = seat === 0 ? "player" : "opponent";
    const state = onlineSimulatorState(view(seat, board), cards);
    for (const entry of board) {
      const ref = onlineInstance(state, owner, entry.id);
      assert.equal(ref.cardId, entry.cardId);
      assert.equal(onlineInspectionId(state, { owner, ...ref }), entry.id);
    }
    assert.equal(onlineInspectionId(state, { owner, coralId: "1", foundation: true }), "1");
    assert.equal(onlineInspectionId(state, { owner, coralId: "1", slotId: "1-1-0:hosted:0" }), "3");
    assert.equal(onlineInspectionId(state, { owner, habitatInstanceId: "6", foundation: true }), "6");
    assert.equal(onlineInspectionId(state, { owner, slotId: "opponent-reef-5" }), "5");
    assert.equal(onlineInspectionId(state, { owner, slotId: "opponent-orphan-hosted:7:0" }), "8");
    assert.equal(onlineInspectionId(state, { owner, slotId: "reef-5", cardId: "fish" }), null);
    assert.equal(onlineInspectionId(state, { owner, cardId: "fish" }), null);
    assert.equal(onlineInstance(state, owner, "gone"), null);
  }
});

test("only the local effective turn gets draw controls and hidden IDs cannot leak through counts", () => {
  const match = view(1);
  const game = match.game;
  Object.assign(game, { phase: "Choose", turn: 1, draws: 2, actions: [{ action: { type: "draw", pile: "pals" } }] });
  Object.assign(game.players[0], { hand: ["secret-id"], foundation: ["secret-id"], pals: ["secret-id"] });
  const drawn = onlineSimulatorState(match, cards);
  assert.equal(drawn.gamePhase, "draw");
  assert.deepEqual(drawn.turnDrawSelection, { requested: 2, target: 2, shortfall: 0, foundation: 0, pals: 0 });
  assert.equal(JSON.stringify(drawn).includes("secret-id"), false);
  game.turn = 0;
  const waiting = onlineSimulatorState(match, cards);
  assert.equal(waiting.gamePhase, "opponent");
  assert.equal(waiting.turnDrawSelection, null);
  assert.equal(onlineSimulatorState({ ...match, status: "finished" }, cards).gamePhase, "finished");
});
