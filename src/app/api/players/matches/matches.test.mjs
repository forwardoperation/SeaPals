import assert from "node:assert/strict";
import { test } from "node:test";
import { accounts, friendFixture } from "./tests/fixture.mjs";

test("accepted friends select their own decks, take turns and recover the same private state", async () => {
  const {db, friendship, handler} = await friendFixture();
  const base = "https://match.example/api/players/matches";
  async function call(seat, body, id, extraHeaders) {
    const response = await handler(accounts[seat])(new Request(base + (id ? "?id=" + id : ""), {
      method: body ? "POST" : "GET", headers:{ Origin:"https://match.example", "X-SeaRealm-Player":accounts[seat], ...extraHeaders },
      ...(body && {body:JSON.stringify(body)}),
    }));
    return { status:response.status, ...await response.json() };
  }
  try {
    const invite = { action:"invite", friendship };
    assert.equal((await call(2,invite)).status,403);
    assert.equal((await call(0,invite,null,{Origin:"https://elsewhere.example"})).status,403);
    const {id} = await call(0,invite);
    assert.equal((await call(0,invite)).id,id);
    assert.equal((await call(1)).matches[0].id,id);
    assert.equal((await call(2,null,id)).status,404);
    assert.equal((await call(0,{action:"accept",id,revision:0})).status,409);
    assert.equal((await call(1,{action:"accept",id,revision:0})).match.status,"selecting");
    assert.equal((await call(1,{action:"deck",id,revision:1,deckId:"custom-reef"})).status,409);
    const locked = await call(0,{action:"deck",id,revision:1,deckId:"custom-reef"});
    assert.equal(locked.match.ownDeck,"My Coral Garden");
    const peer = (await call(1,null,id)).match;
    assert.equal(peer.ownDeck,null);
    assert.equal(peer.game,null);
    assert.ok(!JSON.stringify(peer).includes("My Coral Garden"));
    const start = await call(1,{action:"deck",id,revision:1,deckId:"blue-water"});
    assert.equal(start.match.status,"playing");
    assert.equal((await call(0,{action:"deck",id,revision:1,deckId:"custom-reef"})).match.revision,start.match.revision);
    const turn = start.match.game.turn;
    const active = (await call(turn,null,id)).match;
    const waiting = (await call(1-turn,null,id)).match;
    assert.equal(active.game.players[turn].hand.length,8);
    assert.ok(!waiting.game.players[turn].hand);
    assert.ok(!Object.hasOwn(active.game.players[turn],"foundation"));
    const move = {action:"move",id,revision:active.revision,move:active.game.actions[0].action};
    assert.equal((await call(1-turn,move)).status,400);
    const raced = await Promise.all([call(turn,move),call(turn,move)]);
    assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
    const resumed = (await call(turn,null,id)).match;
    assert.equal(resumed.revision,active.revision+1);
    assert.deepEqual(resumed,raced.find(r=>r.status===200).match);
    // A fixed combat position lets us exercise a real attack without involving
    // the opposing client between the roll and the resulting persisted board.
    const {rows:[position]} = await db.query("select game from player_matches where id=$1",[id]);
    const game = position.game;
    Object.assign(game,{turn,round:2,phase:"Attack",serial:2});
    game.players[turn].rp = 3;
    game.players[turn].board = [{id:"1",cardId:"spanish-hogfish",under:[],entered:1}];
    game.players[1-turn].board = [{id:"2",cardId:"blue-crab",under:[],entered:1}];
    await db.query("update player_matches set game=$1,revision=revision+1 where id=$2",[JSON.stringify(game),id]);
    const attacking = (await call(turn,null,id)).match;
    const attack = attacking.game.actions.find(item => item.sourceId === "1" && item.action.type === "attack");
    assert.ok(attack);
    const roll = {action:"move",id,revision:attacking.revision,move:attack.action};
    const resolved = (await call(turn,roll)).match;
    const {lastRoll} = resolved.game;
    assert.equal(lastRoll.targetId,"blue-crab");
    assert.equal(lastRoll.attackerId,"spanish-hogfish");
    assert.ok(Number.isFinite(lastRoll.attackTotal) && Number.isFinite(lastRoll.defenseTotal));
    assert.equal((await call(turn,roll)).status,409);
    const restored = (await call(1-turn,null,id)).match;
    assert.deepEqual(restored.game.lastRoll,lastRoll);
    assert.deepEqual(restored.game.players[1-turn].board,resolved.game.players[1-turn].board);
    assert.equal(restored.game.players[1-turn].board.length,lastRoll.outcome === "Destroyed" ? 0 : 1);
    const end = (await call(turn,{action:"concede",id,revision:resolved.revision})).match;
    assert.equal(end.winner,1-turn);
    const finished = (await call(1-turn,null,id)).match;
    assert.equal(finished.status,"finished");
    assert.deepEqual(finished.game.lastRoll,lastRoll);
    assert.deepEqual(finished.deckIds,["custom-reef","blue-water"]);
    assert.equal(finished.ownDeckSnapshot.id,finished.deckIds[1-turn]);
    assert.notEqual((await call(0,invite)).id,id);
    for (const role of ["anon","authenticated"]) {
      await db.exec("reset role; set role "+role);
      await assert.rejects(db.query("select game from player_matches"), /permission denied/);
      await assert.rejects(db.query("select invite_player_match($1,$2)",[accounts[0],friendship]), /permission denied/);
    }
  } finally { await db.close(); }
});
