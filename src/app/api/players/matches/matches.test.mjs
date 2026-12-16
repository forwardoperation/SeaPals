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
    const turn = start.match.game.first;
    const active = (await call(turn,null,id)).match;
    const waiting = (await call(1-turn,null,id)).match;
    assert.equal(active.game.first,turn);
    assert.equal(waiting.game.first,turn);
    assert.equal(active.game.players[turn].hand.length,8);
    assert.ok(!waiting.game.players[turn].hand);
    assert.ok(!Object.hasOwn(active.game.players[turn],"foundation"));
    const finish = revision => ({action:"move",id,revision,move:{type:"finishSetup"}});
    assert.equal((await call(turn,finish(active.revision))).status,400);
    assert.equal(active.game.turn, turn);
    assert.equal(waiting.game.turn, 1 - turn);
    assert.ok(waiting.game.actions.some(item => item.action.type === "play"));
    const move = {action:"move",id,revision:active.revision,setupCount:0,move:active.game.actions[0].action};
    assert.equal((await call(1-turn,{...move,move:{type:"play",cardId:"invalid"}})).status,400);
    const raced = await Promise.all([call(turn,move),call(turn,move)]);
    assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
    const resumed = (await call(turn,null,id)).match;
    assert.equal(resumed.revision,active.revision+1);
    assert.deepEqual(resumed,raced.find(r=>r.status===200).match);
    assert.equal((await call(turn,move)).status,409);
    assert.equal(resumed.game.turn,turn);
    assert.equal(resumed.game.phase,"Setup");
    assert.ok(resumed.game.actions.some(({action}) => action.type === "finishSetup"));
    assert.deepEqual((await call(1-turn,null,id)).match.game.players[turn],waiting.game.players[turn]);
    assert.equal((await call(1-turn,finish(resumed.revision))).status,400);
    const done = finish(resumed.revision);
    const doubleTap = await Promise.all([call(turn,done),call(turn,done)]);
    assert.deepEqual(doubleTap.map(r=>r.status).sort(),[200,409]);
    const next = (await call(1-turn,null,id)).match;
    assert.equal(next.revision,resumed.revision+1);
    assert.equal(next.game.first,turn);
    assert.equal(next.game.turn,1-turn);
    assert.equal(next.game.phase,"Setup");
    assert.deepEqual(next.game.players[turn],waiting.game.players[turn]);
    assert.deepEqual((await call(turn,null,id)).match.game.actions,[]);
    assert.equal((await call(turn,{...done,setupCount:1})).status,409);
    const placed = (await call(1-turn,{action:"move",id,revision:next.revision,
      move:next.game.actions.find(({action}) => action.type === "play").action})).match;
    assert.equal(placed.game.phase,"Setup");
    assert.equal(placed.game.turn,1-turn);
    assert.equal(placed.game.round,0);
    const firstRound = (await call(1-turn,finish(placed.revision))).match;
    assert.equal(firstRound.game.round,1);
    assert.equal(firstRound.game.first,turn);
    assert.equal(firstRound.game.players[turn].board.length,1);
    assert.equal(firstRound.game.players[1-turn].board.length,1);
    assert.equal((await call(1-turn,finish(placed.revision))).status,409);
    assert.deepEqual((await call(1-turn,null,id)).match,firstRound);
    // A fixed combat position lets us exercise a real attack without involving
    // the opposing client between the roll and the resulting persisted board.
    const {rows:[position]} = await db.query("select game from player_matches where id=$1",[id]);
    const game = position.game;
    Object.assign(game,{turn,round:2,phase:"Attack",serial:2,conditionId:null,persistent:[]});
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
    assert.equal(finished.kind,"friend");
    assert.equal(finished.friendship,friendship);
    assert.equal(finished.deadline,null);
    assert.equal(finished.ratingChange,null);
    assert.deepEqual((await call(0)).ranked,{rating:1000,wins:0,losses:0,queued:false,matchId:null,place:null,expiresAt:null,queuedDeck:null});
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

test("independent setup saves simultaneous placements and finishes, while rejecting same-seat replays", async () => {
  const { db, friendship, handler } = await friendFixture();
  const base = "https://match.example/api/players/matches";
  async function request(seat, body, query = "") {
    const response = await handler(accounts[seat])(new Request(base + query, {
      method: body ? "POST" : "GET", headers: { Origin:"https://match.example", "X-SeaRealm-Player":accounts[seat] },
      ...(body && { body: JSON.stringify(body) }),
    }));
    return { status:response.status, ...await response.json() };
  }
  try {
    const { id } = await request(0, { action:"invite", friendship });
    await request(1, { id, action:"accept", revision:0 });
    await request(0, { id, action:"deck", revision:1, deckId:"coral-garden" });
    await request(1, { id, action:"deck", revision:1, deckId:"blue-water" });
    const read = async seat => (await request(seat, null, "?id=" + id)).match;
    const seats = [0, 1];
    const deals = await Promise.all(seats.map(read));
    const revision = deals[0].revision;
    const places = deals.map(({ game, seat }) => {
      assert.equal(game.turn, seat);
      assert.deepEqual(game.setupDone, [false, false]);
      return { id, action:"move", revision, setupCount:0,
        move:game.actions.find(item => item.action.type === "play").action };
    });
    const saved = await Promise.all(seats.map(seat => request(seat, places[seat])));
    assert.deepEqual(saved.map(r => r.status), [200, 200]);
    assert.deepEqual(saved.map(r => r.match.revision).sort((a,b) => a-b), [revision+1, revision+2]);
    for (const seat of seats) {
      const { game } = await read(seat);
      assert.equal(game.turn, seat);
      assert.equal(game.players[seat].board[0].cardId, places[seat].move.cardId);
      assert.deepEqual(game.players[1-seat], deals[seat].game.players[1-seat]);
      assert.equal((await request(seat, places[seat])).status, 409);
      assert.equal((await request(seat, { ...places[seat], revision:revision+2 })).status, 409);
      const lobby = await request(seat);
      assert.equal(lobby.matches[0].turn, seat);
      assert.deepEqual(lobby.matches[0].setupDone, [false, false]);
    }
    const finish = { id, action:"move", revision:revision+2, setupCount:1, move:{ type:"finishSetup" } };
    const finished = await Promise.all(seats.map(seat => request(seat, finish)));
    assert.deepEqual(finished.map(r => r.status), [200, 200]);
    assert.equal(finished.filter(r => r.match.game.phase === "Setup").length, 1);
    const round = await read(0);
    assert.equal(round.revision, revision+4);
    assert.equal(round.game.round, 1);
    assert.equal(round.game.turn, deals[0].game.first);
    assert.deepEqual(round.game.players.map(p => p.board.length), [1, 1]);
    for (const seat of seats) {
      assert.equal((await request(seat, finish)).status, 409);
      assert.equal((await request(seat, { ...places[seat], revision:round.revision, setupCount:1 })).status, 409);
    }
    assert.deepEqual(await read(0), round);
  } finally { await db.close(); }
});
