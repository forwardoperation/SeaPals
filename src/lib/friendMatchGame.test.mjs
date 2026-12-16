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
const finishSetup = { type:"finishSetup" };
test("a paid top-deck effect reveals the committed pile only to the player resolving it", () => {
  let game = createFriendGame([deck("coral-garden"), deck("blue-water")], cardsById, seeded(9));
  Object.assign(game, { turn: 0, round: 1, phase: "Build" });
  game.players[0].pals = ["recovery", "blue-tang", "sea-urchin", "fishing", "anemone", "dr-evans"];
  queueCardEffects(game, cardsById["explorer-jordan"]);
  assert.equal(view(game, 0).deckPeek, null);
  game = applyFriendAction(game, 0, { type: "effect", pile: "pals" }, cardsById);
  assert.deepEqual(view(game, 0).deckPeek, { pile: "pals", cardIds: game.players[0].pals.slice(0, 5) });
  assert.equal(view(game, 0).deckOrder, null);
  assert.throws(() => applyFriendAction(game, 0, { type:"effect", option:"reorder", cardIds:game.players[0].pals.slice(0,5) }, cardsById));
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

test("both coin outcomes give each player a private 3 RP setup and require an explicit finish", () => {
  const cards = ["staghorn-coral-base", "sardine-ball-base", "clubfinger-coral-base"];
  for (const first of [0,1]) {
    const second = 1 - first;
    let game = createFriendGame([deck("coral-garden"), deck("blue-water")], cardsById, () => first ? .75 : .25);
    assert.equal(game.first, first);
    game.conditions = ["undertow", "red-tide"];
    for (const player of game.players) player.hand = [...cards, "staghorn-coral-base",
      "sardine-ball-stage1", "blue-tang", "recovery", "blue-crab"];
    for (const seat of [first,second]) {
      const waiting = view(game,1-seat);
      assert.equal(waiting.first, first);
      assert.equal(waiting.turn, second);
      if (seat === first) assert.deepEqual(waiting.actions.map(item => item.action.cardId), cards);
      else assert.deepEqual(waiting.actions, []);
      assert.throws(() => applyFriendAction(game,seat,finishSetup,cardsById));
      assert.throws(() => applyFriendAction(game,seat,{type:"endTurn"},cardsById));
      assert.deepEqual(view(game,seat).actions.map(item => item.action.cardId), cards);
      for (const [index,cardId] of cards.entries()) {
        game = applyFriendAction(game,seat,{type:"play",cardId},cardsById);
        game = JSON.parse(JSON.stringify(game));
        assert.equal(game.phase, "Setup");
        assert.equal(game.round, 0);
        assert.equal(game.turn, seat);
        assert.equal(game.players[seat].rp, 2-index);
        assert.deepEqual(view(game,1-seat), waiting);
        assert.ok(view(game,seat).actions.some(({action}) => action.type === "finishSetup"));
        assert.throws(() => applyFriendAction(game,1-seat,finishSetup,cardsById));
      }
      assert.deepEqual(view(game,seat).actions.map(item => item.action), [finishSetup]);
      assert.throws(() => applyFriendAction(game,seat,{type:"play",cardId:"staghorn-coral-base"},cardsById));
      assert.throws(() => applyFriendAction(game,seat,{...finishSetup,first:seat},cardsById));
      game = applyFriendAction(game,seat,finishSetup,cardsById);
      assert.throws(() => applyFriendAction(game,seat,finishSetup,cardsById));
      if (seat === first) assert.equal(game.phase,"Setup");
    }
    assert.equal(game.turn,first);
    assert.equal(game.phase,"Choose");
    assert.equal(game.round,1);
    assert.equal(game.conditionId,"undertow");
    assert.equal(game.players[first].rp,4);
    assert.equal(game.players[second].rp,0);
    const boards = view(game,first).players.map(player => player.board);
    assert.deepEqual(boards.map(entries => entries.map(e => e.cardId)), [cards,cards]);
    assert.equal(new Set(boards.flat().map(e => e.id)).size,6);
    game = applyFriendAction(game,first,{type:"drawCards",foundation:1,pals:1},cardsById);
    game = applyFriendAction(game,first,{type:"endTurn"},cardsById);
    assert.equal(game.turn,second);
    assert.equal(game.round,1);
    assert.equal(game.players[first].rp,4);
    assert.equal(game.players[second].rp,4);
  }
});

test("both reefs can be built concurrently and either player can finish before the toss winner", () => {
  const play = { type:"play", cardId:"staghorn-coral-base" };
  for (const first of [0,1]) {
    const opening = createFriendGame([deck("coral-garden"),deck("blue-water")],cardsById,() => first ? .75 : .25);
    opening.conditions = ["undertow", "red-tide"];
    for (const player of opening.players) player.hand = Array(8).fill(play.cardId);
    assert.deepEqual(opening.setupDone, [false,false]);
    for (const seat of [0,1]) {
      const initial = view(opening,seat);
      assert.equal(initial.turn, seat);
      assert.deepEqual(initial.setupDone, [false,false]);
      assert.deepEqual(initial.actions.map(({action}) => action), [play]);
      initial.setupDone[seat] = true;
      assert.equal(opening.setupDone[seat],false);
    }

    // Both users can compose these moves from the same revision, including
    // a first placement by the player who lost the toss.
    const build = order => order.reduce((game, seat) => {
      const before = view(game,1-seat);
      const next = applyFriendAction(game,seat,play,cardsById);
      assert.deepEqual(view(next,1-seat), before);
      assert.equal(view(next,seat).turn, seat);
      assert.equal(next.turn,first);
      assert.equal(next.round,0);
      return next;
    }, opening);
    const shared = build([1-first,first,1-first,first]);
    assert.deepEqual(shared, build([first,first,1-first,1-first]));
    assert.equal(new Set(shared.players.flatMap(p => p.board.map(e => e.id))).size,4);
    for (const ready of [0,1]) {
      const remaining = 1-ready;
      let game = applyFriendAction(shared, ready, finishSetup, cardsById);
      assert.deepEqual(shared.setupDone,[false,false]);
      assert.equal(game.turn, remaining);
      assert.equal(game.phase,"Setup");
      for (const seat of [0,1]) {
        const projection = view(game,seat);
        assert.equal(projection.turn, remaining);
        assert.deepEqual(projection.setupDone,[ready === 0,ready === 1]);
        assert.deepEqual(projection.players[1-seat].board,[]);
        assert.equal(projection.players[1-seat].rp,3);
        assert.equal(projection.players[1-seat].handCount,8);
      }
      assert.deepEqual(view(game,ready).actions,[]);
      assert.throws(() => applyFriendAction(game,ready,play,cardsById));
      assert.throws(() => applyFriendAction(game,ready,finishSetup,cardsById));
      const lockedView = view(game,ready);
      game = applyFriendAction(JSON.parse(JSON.stringify(game)),remaining,play,cardsById);
      assert.deepEqual(view(game,ready),lockedView);
      game = applyFriendAction(game,remaining,finishSetup,cardsById);
      assert.equal(game.turn, first);
      assert.equal(game.round,1);
      assert.equal(game.phase,"Choose");
      assert.equal(game.conditionId,"undertow");
      assert.deepEqual(game.conditions,["red-tide"]);
      assert.deepEqual(game.setupDone,[true,true]);
      assert.equal(view(game,first).setupDone,undefined);
      assert.equal(game.log.filter(line => line.includes("collected")).length,1);
      assert.equal(view(game,first).players[1-first].board.length,first === ready ? 3 : 2);
      assert.deepEqual(view(game,1-first).actions,[]);
      for (const seat of [0,1]) assert.throws(() => applyFriendAction(game,seat,finishSetup,cardsById));
    }
  }
});

test("setup may finish with spare RP, including a save already passed to the second player", () => {
  let game = createFriendGame([deck("coral-garden"), deck("blue-water")], cardsById, () => .75);
  for (const player of game.players) player.hand = Array(8).fill("staghorn-coral-base");
  game.conditions = ["undertow", "red-tide"];
  const play = { type:"play", cardId:"staghorn-coral-base" };
  const one = applyFriendAction(game,1,play,cardsById);
  const two = applyFriendAction(one,1,play,cardsById);
  const passed = applyFriendAction(one,1,finishSetup,cardsById);
  const alternative = applyFriendAction(two,1,finishSetup,cardsById);
  assert.deepEqual(view(passed,0),view(alternative,0));
  assert.deepEqual(view(applyFriendAction(passed,0,play,cardsById),0),
    view(applyFriendAction(alternative,0,play,cardsById),0));
  // Old saves stored only the new turn and the first seat's Foundation.
  game = { ...one, turn:0 };
  delete game.setupDone;
  assert.deepEqual(view(game,0).setupDone,[false,true]);
  assert.deepEqual(view(game,1).actions,[]);
  assert.throws(() => applyFriendAction(game,1,play,cardsById));
  const legacyOpening = { ...game, turn:game.first };
  assert.deepEqual(view(legacyOpening,0).setupDone,[false,false]);
  assert.equal(view(legacyOpening,0).turn,0);
  assert.equal(view(legacyOpening,1).turn,1);
  game = applyFriendAction(game,0,play,cardsById);
  assert.deepEqual(game.setupDone,[false,true]);
  assert.equal(game.turn,0);
  assert.equal(game.phase,"Setup");
  game = applyFriendAction(game,0,finishSetup,cardsById);
  assert.equal(game.turn,1);
  assert.equal(game.round,1);
  assert.equal(game.players[1].rp,4);
  assert.equal(game.players[0].rp,2);
});

test("face-down setup keeps placement private, then credits income before an atomic draw split", () => {
  let game = createFriendGame([deck("coral-garden"),deck("blue-water")],cardsById,seeded(7));
  const first = game.first, second = 1-first;
  game.conditions = ["undertow","red-tide"];
  for (const player of game.players) player.hand[0] = "staghorn-coral-base";
  const play = { type:"play",cardId:"staghorn-coral-base" };
  const position = { x:-14.12512,y:102.75 };
  for (const bad of [null, {x:"1",y:2}, {x:Infinity,y:0}, {x:2,y:10001}, {x:0,y:0,note:"hidden"}]) {
    assert.throws(() => applyFriendAction(game,first,{...play,position:bad},cardsById));
  }
  assert.throws(() => applyFriendAction(game,first,{...play,position,cost:0},cardsById));
  game = applyFriendAction(game,first,{...play,position},cardsById);
  assert.equal(view(game,second).players[first].rp,3);
  assert.deepEqual(view(game,second).players[first].board,[]);
  assert.equal(view(game,second).players[first].usedDiscounts,undefined);
  assert.equal(view(game,second).turnIncome,undefined);
  assert.equal(view(game,second).turnOwner,undefined);
  game = applyFriendAction(game,first,finishSetup,cardsById);
  game = applyFriendAction(game,second,play,cardsById);
  game = applyFriendAction(game,second,finishSetup,cardsById);
  const turn = view(game,first);
  assert.equal(turn.first,first);
  assert.equal(turn.draws,2);
  assert.equal(turn.conditionCount,1);
  assert.equal(turn.players[first].rp,4);
  assert.equal(turn.turnOwner,first);
  assert.deepEqual(turn.turnIncome, {
    rpBefore:2, rpAfter:4, collectedRp:2, cappedRp:0,
    rpSources:[{ key:"round-supply", amount:1 }, { key:`foundation:${turn.players[first].board[0].id}`, amount:1 }],
  });
  assert.deepEqual(view(game,second).turnIncome,turn.turnIncome);
  assert.deepEqual(view(game,second).players[first].board[0].position,{x:-14.1251,y:102.75});
  assert.equal(turn.actions.filter(o => o.action.type === "drawCards").length,3);
  const before = game.players[first];
  const move = {type:"drawCards",foundation:1,pals:1};
  assert.throws(() => applyFriendAction(game,first,{...move,pals:2},cardsById));
  const restored = JSON.parse(JSON.stringify(game));
  const split = applyFriendAction(restored,first,move,cardsById);
  assert.equal(split.phase,"Build");
  assert.equal(split.draws,0);
  assert.equal(split.players[first].rp,4);
  assert.equal(view(split,second).turnIncome,undefined);
  assert.deepEqual(split.players[first].hand.slice(-2),[before.foundation[0],before.pals[0]]);
  assert.equal(view(split,second).players[first].hand,undefined);
  // Old saves in Choose had not yet collected. Each historical single draw
  // still works, and the second draw grants the missing income exactly once.
  delete restored.incomeCollected;
  delete restored.turnIncome;
  restored.players[first].rp = 2;
  let legacy = applyFriendAction(restored,first,{type:"draw",pile:"foundation"},cardsById);
  legacy = applyFriendAction(legacy,first,{type:"draw",pile:"pals"},cardsById);
  assert.deepEqual(legacy.players[first],split.players[first]);
});

function buildPosition() {
  const game = createFriendGame([deck("coral-garden"),deck("blue-water")],cardsById,seeded(9));
  Object.assign(game,{ first:0, turn:0, round:2, phase:"Build", serial:10 });
  Object.assign(game.players[0],{rp:8,hand:[]});
  return game;
}

test("both seats receive the same capped income after condition, penalty and stun effects", () => {
  const game = buildPosition();
  game.turn = 1;
  game.conditions = ["coral-disease"];
  Object.assign(game.players[0], { rp:7, board:[
    { id:"1", cardId:"brain-coral-base", health:10 },
    { id:"2", cardId:"mustard-hill-coral-base", health:30, penalty:1 },
    { id:"3", cardId:"mustard-hill-coral-base", health:30, stunned:true },
  ] });
  const next = applyFriendAction(game,1,{type:"endTurn"},cardsById);
  assert.equal(next.players[0].rp,8);
  for (const seat of [0,1]) {
    const projected = view(next,seat);
    assert.equal(projected.conditionId,"coral-disease");
    assert.deepEqual(projected.turnIncome, {
      rpBefore:7, rpAfter:8, collectedRp:1, cappedRp:1,
      rpSources:[{ key:"round-supply", amount:1 }, { key:"foundation:2", amount:1 }],
    });
  }
});

test("Algae Bloom can pass a discard decision to the other seat without passing the turn", () => {
  const game = buildPosition();
  game.turn = 1;
  game.conditions = ["algae-bloom"];
  const next = applyFriendAction(game,1,{type:"endTurn"},cardsById);
  const discard = view(next,1);
  assert.equal(discard.turn,1);
  assert.equal(discard.actions[0].action.type,"discardExcess");
  const after = applyFriendAction(next,1,discard.actions[0].action,cardsById);
  for (const seat of [0,1]) {
    assert.equal(view(next,seat).turnOwner,0);
    assert.equal(view(after,seat).turnOwner,0);
    assert.equal(view(after,seat).turn,0);
    assert.deepEqual(view(after,seat).turnIncome,discard.turnIncome);
  }
});

test("a turn without a draw exposes the income only until the first play", () => {
  const game = buildPosition();
  const catalog = { ...cardsById, skip: { effects:[{ type:"modifyTurnDraw", amount:-1 }] } };
  game.conditionId = "skip";
  game.players[1].hand = ["staghorn-coral-base"];
  const next = applyFriendAction(game,0,{type:"endTurn"},catalog);
  assert.equal(next.phase,"Build");
  assert.equal(projectFriendGame(next,0,catalog).turnIncome.collectedRp,1);
  const built = applyFriendAction(next,1,{type:"play",cardId:"staghorn-coral-base"},catalog);
  assert.equal(projectFriendGame(built,0,catalog).turnIncome,undefined);
});

function utilityPosition(cardId) {
  const game = buildPosition();
  const entry = (id, cardId) => ({ id, cardId, entered:1, under:[], health:cardsById[cardId].health });
  Object.assign(game.players[0], {
    hand:["blue-tang","sea-urchin"], board:[entry("1",cardId),entry("2","blue-tang")],
    foundation:["staghorn-coral-base","sardine-ball-base","sardine-ball-stage1"],
    pals:["bristlemouth","giant-tube-worm","deep-cucumber","giant-red-shrimp"],discard:["blue-tang"],
  });
  game.players[1].board = [entry("3","staghorn-coral-base"),entry("4","spanish-hogfish"),entry("5","emerald-crab")];
  return game;
}

test("printed utilities spend once, expose only server-approved choices and resume through a JSON save", () => {
  const printed = [
    "staghorn-coral-base","yellow-lipped-sea-krait","cleaner-wrasse","emerald-crab","blue-crab","arrow-crab",
    "cleaner-shrimp","crown-of-thorns","nudibranch","octopus","giant-clam","halfbeak","bonito-tuna",
    "lookdown","pompano","man-o-war","market-squid","silky-shark","bristlemouth","giant-phantom-jelly",
    "deep-cucumber","giant-red-shrimp","deep-sea-jelly","vampire-squid","giant-isopod",
  ];
  for (const cardId of printed) for (const [index] of cardsById[cardId].actions.entries()) {
    let game = utilityPosition(cardId);
    const offered = view(game,0).actions.find(o => o.action.type === "ability" && o.action.source === "1" && o.action.ability === index);
    assert.ok(offered,cardId);
    assert.deepEqual(offered.action,{ type:"ability", source:"1", ability:index });
    assert.equal(offered.sourceId,"1");
    assert.equal(offered.cardId,cardId);
    assert.throws(() => applyFriendAction(game,1,offered.action,cardsById));
    assert.throws(() => applyFriendAction(game,0,{...offered.action,cost:0},cardsById));
    game = applyFriendAction(game,0,offered.action,cardsById);
    assert.equal(game.players[0].rp,8-offered.cost);
    assert.throws(() => applyFriendAction(game,0,{type:"endTurn"},cardsById));
    assert.throws(() => applyFriendAction(game,0,offered.action,cardsById));
    for (let step=0; game.pending.length && step<10; step++) {
      game = JSON.parse(JSON.stringify(game));
      const active = view(game,0), hidden = view(game,1);
      assert.deepEqual(hidden.actions,[]);
      assert.equal(hidden.deckPeek,null);
      assert.equal(hidden.players[0].hand,undefined);
      assert.ok(active.actions.length && active.actions.every(o => o.action.type === "effect" && o.sourceId === "1"));
      assert.ok(!active.actions.some(o => o.action.option === "unavailable"),cardId);
      game = applyFriendAction(game,0,active.actions[0].action,cardsById,() => .25);
    }
    assert.equal(game.pending.length,0,cardId);
    assert.equal(game.phase,"Build");
    assert.throws(() => applyFriendAction(game,0,offered.action,cardsById));
  }
});

test("Crab Trap can be previewed privately, canceled for free and confirmed in one validated move", () => {
  const game = buildPosition();
  const move = { type:"play", cardId:"crab-trap" };
  Object.assign(game.players[0], {
    hand:["crab-trap","scientist-jes","coral-gardener","dr-evans","brain-coral-base"],
    foundation:["lettuce-coral-base"], pals:["blue-crab","blue-tang","arrow-crab","blue-crab","abyss"],
  });
  const before = structuredClone(game);
  const { actions, search } = view(game,0);
  const preview = id => actions.find(option => option.cardId === id)?.search;
  assert.equal(search, null);
  assert.deepEqual(preview("crab-trap").cardIds, ["arrow-crab","blue-crab","blue-crab"]);
  assert.equal(preview("crab-trap").max, 2);
  assert.equal(preview("crab-trap").min, 0);
  assert.deepEqual(preview("coral-gardener").cardIds, ["lettuce-coral-base"]);
  assert.equal(preview("scientist-jes"), undefined);
  assert.equal(view(game,1).search, null);
  assert.deepEqual(view(game,1).actions, []);
  assert.deepEqual(game,before);

  const select = { ...move, searchCardIds:["arrow-crab","blue-crab"] };
  for (const invalid of [
    { ...select, searchCardIds:["arrow-crab","arrow-crab"] },
    { ...select, searchCardIds:["blue-crab","blue-tang"] },
    { ...select, searchCardIds:["blue-crab","blue-crab","arrow-crab"] },
    { ...select, searchCardIds:"blue-crab" },
    { ...select, source:"forged" },
    { ...select, cardId:"scientist-jes", searchCardIds:["abyss"] },
    { ...select, cardId:"brain-coral-base" },
    { ...select, cardId:"dr-evans" },
    { ...select, cardId:"coral-gardener", searchCardIds:[] },
  ]) assert.throws(() => applyFriendAction(game,0,invalid,cardsById));
  assert.throws(() => applyFriendAction(game,1,select,cardsById));
  assert.deepEqual(game,before);
  const committed = applyFriendAction(game,0,select,cardsById,seeded(5));
  assert.deepEqual(committed.pending, []);
  assert.deepEqual(committed.players[0].discard, ["crab-trap"]);
  assert.deepEqual(committed.players[0].hand, [...before.players[0].hand.slice(1),"arrow-crab","blue-crab"]);
  assert.deepEqual(committed.players[0].pals.slice().sort(), ["abyss","blue-crab","blue-tang"]);
  assert.equal(view(committed,0).search, null);
  // Older clients may have already played the Support before opening the picker.
  const legacy = applyFriendAction(game,0,move,cardsById);
  assert.deepEqual(view(legacy,0).search, preview("crab-trap"));
  assert.equal(view(legacy,1).search, null);
  const resumed = applyFriendAction(legacy,0,{type:"effect",option:"select",cardIds:select.searchCardIds},cardsById,seeded(5));
  assert.deepEqual(resumed,committed);
});

test("search eligibility uses deck stages and activation cannot be forged when unavailable", () => {
  const start = utilityPosition("halfbeak");
  const ability = {type:"ability",source:"1",ability:0};
  const search = applyFriendAction(start,0,ability,cardsById);
  assert.deepEqual(view(search,0).actions.map(o => o.action.cardId),["sardine-ball-base"]);
  assert.throws(() => applyFriendAction(search,0,{type:"effect",cardId:"sardine-ball-stage1"},cardsById));
  const done = applyFriendAction(search,0,view(search,0).actions[0].action,cardsById);
  assert.equal(done.players[0].hand.at(-1),"sardine-ball-base");
  assert.ok(!JSON.stringify(view(done,1)).includes("sardine-ball-base"));
  start.players[0].rp = 0;
  assert.throws(() => applyFriendAction(start,0,ability,cardsById));
  start.players[0].rp = 8;
  start.players[0].board[0].stunned = true;
  assert.throws(() => applyFriendAction(start,0,ability,cardsById));
  start.players[0].board[0].stunned = false;
  start.players[0].foundation = ["sardine-ball-stage1"];
  assert.throws(() => applyFriendAction(start,0,ability,cardsById));
});

test("Mimic uses the octopus's RP and cooldown, never the donor's", () => {
  let game = utilityPosition("octopus");
  const mimic = {type:"ability",source:"1",ability:0};
  game = applyFriendAction(game,0,mimic,cardsById);
  const copy = view(game,0).actions.find(o => o.action.donor === "4:0");
  game = applyFriendAction(game,0,copy.action,cardsById);
  assert.deepEqual(view(game,0).actions.map(o => o.action.target),["5"]);
  game = applyFriendAction(game,0,view(game,0).actions[0].action,cardsById,() => .25);
  assert.equal(game.players[0].rp,5);
  assert.equal(game.players[1].rp,3);
  assert.equal(game.players[1].board[1].attackLockedUntil,undefined);
  game.round++;
  assert.throws(() => applyFriendAction(game,0,mimic,cardsById));
  game.round++;
  assert.ok(view(game,0).actions.some(o => o.action.type === "ability" && o.action.source === "1"));
});

test("turn-limited stun and defense buffs expire on their controller's proper boundary", () => {
  for (const [cardId,target,field] of [
    ["yellow-lipped-sea-krait","4","stunned"],["cleaner-wrasse","2","defenseAdvantage"],["cleaner-shrimp","2","defenseBonusDie"],
  ]) {
    let game = utilityPosition(cardId);
    game.conditions = ["clear-water"];
    game = applyFriendAction(game,0,{type:"ability",source:"1",ability:0},cardsById);
    game = applyFriendAction(game,0,{type:"effect",target},cardsById);
    const status = () => game.players.flatMap(p => p.board).find(e => e.id === target)[field];
    assert.ok(status());
    game = applyFriendAction(game,0,{type:"endTurn"},cardsById);
    assert.ok(status());
    game = applyFriendAction(game,1,{type:"draw",pile:"pals"},cardsById);
    assert.ok(status());
    game = applyFriendAction(game,1,{type:"endTurn"},cardsById);
    assert.ok(!status());
  }
});

test("setup counts as turn one for both players' Corals and Creature Schools, regardless of the toss", () => {
  for (const first of [0, 1]) {
    let game = createFriendGame([deck("coral-garden"), deck("blue-water")], cardsById, () => first ? .75 : .25);
    game.conditions = ["clear-water", "abundant-sunlight"];
    const bases = ["boulder-star-coral-base", "sardine-ball-base"];
    const stages = bases.map(id => cardsById[id].upgrade.nextCardId);
    for (const seat of [1-first, first]) {
      game.players[seat].hand = [...bases, ...stages];
      for (const cardId of bases) game = applyFriendAction(game, seat, { type:"play", cardId }, cardsById);
      game = applyFriendAction(game, seat, finishSetup, cardsById);
    }
    game = JSON.parse(JSON.stringify(game));
    for (const round of [1, 2]) for (const seat of [first, 1-first]) {
      assert.equal(game.turn, seat);
      assert.equal(game.round, round);
      game = applyFriendAction(game, seat, { type:"draw", pile:"pals" }, cardsById);
      const { players, actions } = view(game, seat);
      assert.ok(players[seat].rp >= 3, "both upgrades are affordable");
      for (const [i, cardId] of stages.entries()) {
        const target = players[seat].board[i];
        assert.equal(target.entered, 1);
        const move = { type:"play", cardId, host:target.id };
        const offered = actions.find(({ action }) => action.host === target.id && action.cardId === cardId);
        if (round === 1) {
          assert.equal(offered, undefined);
          assert.throws(() => applyFriendAction(game, seat, move, cardsById), /no longer available/);
        } else {
          assert.deepEqual(offered?.action, move);
          const upgraded = applyFriendAction(game, seat, move, cardsById);
          assert.equal(upgraded.players[seat].board[i].cardId, cardId);
          assert.equal(upgraded.players[seat].board[i].entered, 2);
          const paid = players[seat].rp - upgraded.players[seat].rp;
          assert.equal(paid, offered.cost);
          for (const viewer of [0,1]) assert.equal(view(upgraded, viewer).players[seat].board[i].upgradeCost, paid);
        }
      }
      game = applyFriendAction(game, seat, { type:"endTurn" }, cardsById);
    }
  }
});

test("upgrade age is per instance and a newly reached stage must wait another turn", () => {
  let game = buildPosition();
  const base = "brain-coral-base";
  const one = "brain-coral-stage-1";
  const two = "brain-coral-stage-2";
  game.players[0].hand = [base, one, two];
  game.players[0].board = [{id:"1", cardId:base, entered:0, under:[], health:cardsById[base].health}];
  game = applyFriendAction(game, 0, {type:"play", cardId:base}, cardsById);
  const newId = game.players[0].board[1].id;
  assert.deepEqual(view(game,0).actions.filter(a => a.cardId === one).map(a => a.action.host), ["1"]);
  assert.throws(() => applyFriendAction(game,0,{type:"play",cardId:one,host:newId},cardsById));
  game.players[0].rp = 8;
  game = applyFriendAction(game,0,{type:"play",cardId:one,host:"1"},cardsById);
  const second = {type:"play",cardId:two,host:"1"};
  assert.ok(game.players[0].rp >= cardsById[one].upgrade.cost.rp);
  assert.throws(() => applyFriendAction(game,0,second,cardsById));
  game.round++;
  game.players[0].board[0].stunned = true;
  assert.throws(() => applyFriendAction(game,0,second,cardsById));
  game.players[0].board[0].stunned = false;
  assert.equal(applyFriendAction(game,0,second,cardsById).players[0].board[0].cardId, two);
});

test("Build lets the player choose a compatible slot, preserves attached HP and remaps slots on upgrade", () => {
  let game = buildPosition();
  const player = game.players[0];
  player.board = [{id:"1",cardId:"boulder-star-coral-base",entered:1,under:[],health:10}];
  player.hand = ["sea-urchin","sea-urchin","sargeant-major","boulder-star-coral-stage-1"];
  const urchin = {type:"play",cardId:"sea-urchin",host:"1"};
  const offered = view(game,0).actions.filter(o => o.cardId === urchin.cardId);
  assert.deepEqual(offered.map(o => o.action.slot),[2,3]);
  assert.ok(offered.every(o => o.cost === 1));
  assert.throws(() => applyFriendAction(game,0,{...urchin,slot:0},cardsById));
  assert.throws(() => applyFriendAction(game,0,{...urchin,slot:2,position:{x:1,y:2}},cardsById));
  for (const slot of [3,2]) {
    game = applyFriendAction(game,0,{...urchin,slot},cardsById);
    assert.equal(game.players[0].board[0].health,30);
    assert.equal(game.players[0].board[0].maxHealth,40);
  }
  game = applyFriendAction(game,0,{type:"play",cardId:"sargeant-major",host:"1",slot:1},cardsById);
  game = applyFriendAction(game,0,{type:"play",cardId:"boulder-star-coral-stage-1",host:"1"},cardsById);
  const [coral,right,left,fish] = view(game,1).players[0].board;
  assert.equal(coral.health,60);
  assert.equal(coral.maxHealth,70);
  assert.equal(coral.entered,2);
  assert.deepEqual([left.slot,right.slot],[3,4]);
  assert.equal(fish.slot,6);
  assert.equal(fish.slotDescriptor.slotClass,"fish");
  assert.ok(!Object.hasOwn(coral,"under"));
});

test("direct Build attacks respect target tags and cooldown, then permit another placement and End turn", () => {
  let game = buildPosition();
  game.players[0].hand = ["frigate-tuna"];
  game.players[0].board = [
    {id:"1",cardId:"spanish-hogfish",entered:1,under:[]},
    {id:"2",cardId:"leather-starfish",entered:1,under:[]},
    {id:"3",cardId:"white-grunt",entered:1,under:[],health:30},
  ];
  game.players[1].board = [{id:"4",cardId:"blue-crab",entered:1,under:[]},{id:"5",cardId:"sea-urchin",entered:1,under:[]}];
  const attacks = view(game,0).actions.filter(o => o.action.type === "attack");
  assert.deepEqual(attacks.filter(o => o.sourceId === "2").map(o => o.action.target),["5"]);
  const bite = attacks.find(o => o.sourceId === "1" && o.action.target === "4");
  assert.equal(bite.cost,1);
  const rolls = [0,.99];
  game = applyFriendAction(game,0,bite.action,cardsById,() => rolls.shift());
  assert.equal(game.phase,"Build");
  assert.equal(game.players[0].rp,7);
  assert.equal(game.lastRoll.attackerInstanceId,"1");
  assert.equal(game.lastRoll.targetInstanceId,"4");
  assert.equal(game.lastRoll.attackNatural,1);
  assert.equal(game.lastRoll.defenseNatural,4);
  assert.equal(game.lastRoll.attackDice,"D6");
  assert.equal(game.lastRoll.defenseDice,"D4");
  assert.equal(game.lastRoll.sequence,1);
  assert.equal(game.lastRoll.successful,false);
  assert.equal(view(game,0).players[0].board[0].attackLockedUntil,3);
  assert.throws(() => applyFriendAction(game,0,bite.action,cardsById));
  const position = {x:11,y:39};
  game = applyFriendAction(game,0,{type:"play",cardId:"frigate-tuna",position},cardsById);
  const tuna = view(game,1).players[0].board.at(-1);
  assert.deepEqual(tuna.position,position);
  assert.equal(tuna.density,20);
  const next = applyFriendAction(game,0,{type:"endTurn"},cardsById);
  assert.equal(next.turn,1);
  assert.equal(next.phase,"Choose");
  game.round = 3;
  assert.throws(() => applyFriendAction(game,0,bite.action,cardsById));
  game.round = 4;
  assert.ok(view(game,0).actions.some(o => o.sourceId === "1"));
  const legacy = applyFriendAction(game,0,{type:"beginAttack"},cardsById);
  assert.equal(legacy.phase,"Attack");
  assert.ok(view(legacy,0).actions.some(o => o.sourceId === "1"));
});

test("new Foundations house displaced creatures and resolve attached income before the next draw", () => {
  let game = buildPosition();
  game.players[0].board = [{id:"1",cardId:"giant-tube-worm",entered:1,under:[]}];
  game.players[0].hand = ["deep_sea_vent"];
  game = applyFriendAction(game,0,{type:"play",cardId:"deep_sea_vent"},cardsById);
  assert.equal(game.players[0].board[0].host,game.players[0].board[1].id);
  game.turn = 1;
  game.conditions = ["clear-water"];
  game.players[0].rp = 0;
  game = applyFriendAction(game,1,{type:"endTurn"},cardsById);
  assert.equal(game.players[0].rp,3);
  assert.equal(game.phase,"Choose");
  assert.deepEqual(view(game,1).turnIncome.rpSources, [
    { key:"round-supply", amount:1 },
    { key:`foundation:${game.players[0].board[1].id}`, amount:2 },
  ]);
});

test("a school hit is successful only when HP was lost, even when the school survives", () => {
  let game = buildPosition();
  game.players[0].board = ["1","2"].map(id => ({id,cardId:"frigate-tuna",entered:1,under:[]}));
  game.players[1].board = [{id:"3",cardId:"sardine-ball-base",entered:1,under:[],health:60}];
  const attack = {type:"attack",source:"1",target:"3",ability:0};
  game = applyFriendAction(game,0,attack,cardsById,() => 0);
  assert.equal(game.lastRoll.attackNatural,1);
  assert.equal(game.lastRoll.attackTotal,0);
  assert.equal(game.lastRoll.successful,false);
  assert.equal(game.players[1].board[0].health,60);
  game = applyFriendAction(game,0,{...attack,source:"2"},cardsById,() => .99);
  assert.equal(game.lastRoll.sequence,2);
  assert.equal(game.lastRoll.successful,true);
  assert.equal(game.lastRoll.defenseDice,null);
  assert.equal(game.lastRoll.defenseNatural,null);
  assert.equal(game.players[1].board[0].health,30);
});

test("Blue Crab recycles once per turn and Cookie Cutter transfers RP before supply income", () => {
  let game = buildPosition();
  const entry = (id,cardId) => ({ id,cardId,entered:1,under:[] });
  game.players[0].board = [entry("1","frigate-tuna"),entry("2","frigate-tuna"),entry("3","greenland-shark")];
  game.players[1].board = [entry("4","blue-tang"),entry("5","blue-tang"),entry("6","blue-crab"),
    entry("7","cookie-cutter-shark"),entry("8","cookie-cutter-shark")];
  game.players[1].rp = 0;
  for (const [source,target] of [["1","4"],["2","5"]]) {
    const rolls = [.99,0];
    game = applyFriendAction(game,0,{type:"attack",source,target,ability:0},cardsById,() => rolls.shift());
    assert.equal(game.lastRoll.successful,true);
    assert.equal(game.players[1].rp,1);
  }
  const before = game.players[0].rp;
  game = applyFriendAction(game,0,{type:"endTurn"},cardsById);
  assert.equal(game.players[0].rp,before-1);
  assert.equal(game.players[1].rp,3);
  assert.deepEqual(view(game,0).turnIncome, {
    rpBefore:2, rpAfter:3, collectedRp:1, cappedRp:0, rpSources:[{ key:"round-supply", amount:1 }],
  });
});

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
    const reply = view(game, other).actions[0]?.action;
    assert.equal(reply?.type, "play", decks[other].name);
    game = applyFriendAction(game, first, opening, cardsById, random);
    const hidden = view(game, other);
    assert.deepEqual(hidden.players[first].board, []);
    assert.equal(hidden.players[first].handCount, 8);
    assert.equal(hidden.players[first].rp, 3);
    assert.ok(!hidden.log.some(message => message.includes(cardsById[opening.cardId].name)));
    assert.equal(view(game, first).players[first].board[0].cardId, opening.cardId);
    game = applyFriendAction(game, first, finishSetup, cardsById, random);
    assert.deepEqual(view(game,other).actions[0]?.action,reply);
    game = applyFriendAction(game, other, reply, cardsById, random);
    game = applyFriendAction(game, other, finishSetup, cardsById, random);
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

test("Robotic Survey commits one exact top-card permutation and preserves a partially ordered legacy save", () => {
  let game = buildPosition();
  const visible = ["blue-crab","sea-urchin","blue-crab","recovery","fishing"];
  game.players[0].hand = ["robotic-survey"];
  game.players[0].pals = [...visible, "anemone"];
  const cardIds = ["recovery","blue-crab","sea-urchin","fishing","blue-crab"];
  const order = {type:"effect",option:"reorder",cardIds};
  game = applyFriendAction(game,0,{type:"play",cardId:"robotic-survey"},cardsById);
  assert.equal(view(game,0).deckOrder,null);
  assert.throws(() => applyFriendAction(game,0,order,cardsById));
  game = applyFriendAction(game,0,{type:"effect",pile:"pals"},cardsById);
  const before = structuredClone(game);
  assert.deepEqual(view(game,0).deckOrder,{sourceCardId:"robotic-survey", actionName:"Survey",pile:"pals",cardIds:visible});
  assert.equal(view(game,1).deckOrder,null);
  assert.throws(() => applyFriendAction(game,1,order,cardsById));
  for (const invalid of [
    {...order,pile:"pals"}, {...order,cardIds:null}, {...order,cardIds:cardIds.slice(1)},
    {...order,cardIds:[...cardIds,"blue-crab"]}, {...order,cardIds:[...cardIds.slice(0,-1),"anemone"]},
    {...order,cardIds:[...cardIds.slice(0,-1),"recovery"]}, {...order,cardIds:cardIds.map(id => id==="fishing" ? null : id)},
  ]) assert.throws(() => applyFriendAction(game,0,invalid,cardsById));
  assert.deepEqual(game,before);

  const blocked = structuredClone(game);
  blocked.conditionId = "algae-bloom";
  blocked.players[1].hand = Array(8).fill("blue-tang");
  assert.equal(view(blocked,0).deckOrder,null);
  assert.equal(view(blocked,0).deckPeek,null);
  assert.throws(() => applyFriendAction(blocked,0,order,cardsById));

  const done = applyFriendAction(game,0,order,cardsById);
  assert.deepEqual(done.players[0].pals,[...cardIds,"anemone"]);
  assert.deepEqual(done.players[0].foundation,game.players[0].foundation);
  assert.equal(view(done,0).deckOrder,null);
  assert.equal(done.pending.length,0);
  assert.throws(() => applyFriendAction(done,0,order,cardsById));
  let legacy = applyFriendAction(game,0,{type:"effect",cardId:cardIds[0]},cardsById);
  legacy = JSON.parse(JSON.stringify(legacy));
  assert.equal(view(legacy,0).deckOrder,null);
  assert.throws(() => applyFriendAction(legacy,0,order,cardsById));
  for (const cardId of cardIds.slice(1)) legacy = applyFriendAction(legacy,0,{type:"effect",cardId},cardsById);
  assert.deepEqual(done,legacy);
});

test("Smooth Operator reorders a short Foundation pile once without charging for each pick", () => {
  let game = utilityPosition("silky-shark");
  const initialRp = game.players[0].rp;
  const visible = game.players[0].foundation.slice();
  game = applyFriendAction(game,0,{type:"ability",source:"1",ability:0},cardsById);
  game = applyFriendAction(game,0,{type:"effect",pile:"foundation"},cardsById);
  assert.deepEqual(view(game,0).deckOrder,{
    sourceCardId:"silky-shark",actionName:"Smooth Operator",pile:"foundation",cardIds:visible,
  });
  const cardIds = [...visible].reverse();
  const result = applyFriendAction(game,0,{type:"effect",option:"reorder",cardIds},cardsById);
  assert.deepEqual(result.players[0].foundation,cardIds);
  assert.equal(result.players[0].rp,initialRp-2);
  assert.equal(result.pending.length,0);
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
  assert.equal(evaded.lastRoll.successful,false);
  assert.equal(evaded.lastRoll.defenseTotal, null);
  assert.equal(evaded.players[1].board.length, 1);

  const first = rollAgainstDefender(attackPosition("chimera", "coelacanth"), [0.99, 0.01]);
  assert.equal(view(first, 1).lastRoll.outcome, "Ancient Resilience");
  assert.equal(first.lastRoll.sequence,1);
  assert.equal(first.lastRoll.successful,false);
  assert.equal(first.players[1].board.length, 1);
  const restored = JSON.parse(JSON.stringify(first));
  restored.players[0].board.push({ id: "3", cardId: "chimera", entered: 3, under: [] });
  queueCardEffects(restored, cardsById.chimera, "3");
  const second = rollAgainstDefender(restored, [0.99, 0.01]);
  assert.equal(view(second, 1).lastRoll.outcome, "Destroyed");
  assert.equal(second.lastRoll.sequence,2);
  assert.equal(second.lastRoll.successful,true);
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
    actions.find(action => ["finishSetup", "draw", "beginAttack", "endTurn"].includes(action.type));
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
