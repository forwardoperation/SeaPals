import assert from "node:assert/strict";
import { test } from "node:test";
import { accounts, cardsById, friendFixture, names } from "./tests/fixture.mjs";

const hour = 3_600_000;
const queue = (deckId = "blue-water", ticketId = crypto.randomUUID()) => ({ action: "queue", deckId, ticketId });
const cancel = { action: "cancelQueue" };
const unranked = { rating: 1000, wins: 0, losses: 0, place: null, queued: false, matchId: null, expiresAt: null, queuedDeck: null };
const base = "https://match.example/api/players/matches";

async function fixture(t) {
  const { db, handler, friendship, progress } = await friendFixture();
  t.after(() => db.close());
  await db.exec("set role service_role");
  async function call(player, body, headers) {
    const read = typeof body === "string" || !body;
    const response = await handler(accounts[player])(new Request(base + (read && body ? "?id=" + body : ""), {
      method: read ? "GET" : "POST",
      headers: { Origin: "https://match.example", "X-SeaRealm-Player": accounts[player], ...headers },
      ...(!read && { body: JSON.stringify(body) }),
    }));
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    return { status: response.status, ...await response.json() };
  }
  async function playing(first = 0, second = 2, secondDeck = "blue-water") {
    const search = await call(first,queue(first === 0 ? "custom-reef" : "coral-garden"));
    assert.equal(search.ranked.queued,true);
    const joined = await call(second,queue(secondDeck));
    const id = joined.ranked.matchId;
    assert.ok(id);
    const { match } = await call(first,id);
    assert.equal(match.status,"playing");
    assert.equal(match.revision,1);
    assert.equal(match.turn,match.game.turn);
    assert.equal(match.rated,false);
    assert.ok(Math.abs(Date.parse(match.deadline) - Date.now() - 48 * hour) < 15_000);
    return { id, match, bySeat: match.seat === 0 ? [first,second] : [second,first] };
  }
  const expire = id => db.query("update player_matches set deadline=now()-interval '1 second' where id=$1", [id]);
  return { db, call, playing, expire, friendship, progress };
}

test("a seven-day search matches offline, locks the server deck and never leaks another player's name or deck", async t => {
  const { db, call, friendship, progress } = await fixture(t);
  const request = queue("custom-reef");
  assert.deepEqual((await call(0)).ranked, unranked);
  assert.equal((await call(0,request,{ Origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await call(0,request,{ "X-SeaRealm-Player": accounts[1] })).status, 409);
  assert.equal((await call(0,{action:"queue"})).status,400);
  assert.equal((await call(0,queue("blue-water","bad"))).status,400);
  assert.equal((await call(2,request)).status,409);
  const waiting = await call(0,{ ...request, rating:3000, opponent:accounts[1], deck:{name:"Forged"} });
  assert.equal(waiting.ranked.queued,true);
  assert.equal(waiting.ranked.queuedDeck,"My Coral Garden");
  assert.equal(waiting.ranked.rating,1000);
  assert.ok(Math.abs(Date.parse(waiting.ranked.expiresAt) - Date.now() - 168 * hour) < 15_000);
  assert.deepEqual((await call(0,request)).ranked,waiting.ranked);
  assert.deepEqual((await call(0,queue("coral-garden"))).ranked,waiting.ranked);
  assert.deepEqual((await call(0)).ranked,waiting.ranked);

  // Six days offline, the draft was deleted and the only available player is far away in Elo.
  progress.customDecks = [];
  await db.query("update player_ranked_tickets set queued_at=now()-interval '6 days',expires_at=now()+interval '1 day'");
  await db.query("update player_rankings set rating=1700 where user_id=$1",[accounts[0]]);
  const join = queue();
  const attempts = await Promise.all([call(2,join),call(2,join)]);
  const id = attempts[0].ranked.matchId;
  assert.ok(id);
  for (const response of attempts) {
    assert.equal(response.ranked.matchId,id);
    assert.equal(response.ranked.queued,false);
    assert.equal(response.ranked.expiresAt,null);
    assert.equal(response.matches.length,1);
    assert.equal(response.matches[0].status,"playing");
    assert.equal(response.matches[0].revision,1);
    assert.equal(response.matches[0].ownDeck,"Drop Off");
    for (const secret of [names[0],names[2],accounts[0],friendship,"My Coral Garden","custom-reef"]) {
      assert.ok(!JSON.stringify(response).includes(secret));
    }
  }
  const returned = await call(0);
  assert.equal((await call(0,request)).ranked.matchId,id);
  assert.equal((await call(0,queue("custom-reef"))).status,409);
  assert.equal(returned.ranked.matchId,null);
  assert.equal(returned.ranked.queued,false);
  assert.equal(returned.matches[0].ownDeck,"My Coral Garden");
  assert.equal(returned.matches[0].kind,"ranked");
  assert.equal(returned.matches[0].friendship,null);
  assert.equal(new Set(returned.matches[0].names).size,2);
  const board = (await call(0,id)).match;
  assert.equal(board.ownDeck,"My Coral Garden");
  assert.deepEqual(board.ready,[true,true]);
  assert.equal(board.turn,returned.matches[0].turn);
  assert.equal((await call(0,{action:"deck",deckId:"blue-water",id,revision:1})).status,409);
  assert.equal((await call(1,id)).status,404);
  assert.equal((await call(0,cancel)).matches[0].id,id);
  assert.equal((await db.query("select * from player_ranked_tickets where deck is not null")).rows.length,0);
});

test("cancellation, stale tickets, permission checks and rejoining are safe", async t => {
  const { db, call, friendship } = await fixture(t);
  const first = queue();
  await call(0,first);
  assert.deepEqual((await call(0,cancel)).ranked,unranked);
  assert.deepEqual((await call(0,cancel)).ranked,unranked);
  assert.deepEqual((await call(0,first)).ranked,unranked);
  await call(0,queue());
  await db.query("update player_ranked_tickets set expires_at=now()-interval '1 second' where user_id=$1", [accounts[0]]);
  assert.equal((await call(2,queue())).ranked.queued,true);
  assert.deepEqual((await call(0)).ranked,unranked);
  await call(2,cancel);
  const { id: friendId } = await call(0,{action:"invite",friendship});
  assert.equal((await call(0,queue())).ranked.queued,true);
  const paired = await call(1,queue());
  assert.ok(paired.ranked.matchId);
  assert.notEqual(paired.ranked.matchId,friendId);
  assert.equal(paired.matches.filter(row => row.kind === "friend").length,1);
  assert.equal((await call(0,{action:"invite",friendship})).id,friendId);
  await call(1,{action:"close",id:friendId,revision:0});
  const resumed = await call(0);
  assert.equal(resumed.matches[0].kind,"ranked");
  assert.equal(resumed.matches[0].status,"playing");
  const second = await call(0,{action:"invite",friendship});
  assert.ok(second.id);
  assert.notEqual(second.id,friendId);
  assert.notEqual(second.id,paired.ranked.matchId);
  assert.equal((await call(1,{action:"invite",friendship})).id,second.id);
  assert.equal((await call(1,second.id)).match.kind,"friend");
  assert.equal((await call(1,paired.ranked.matchId)).match.status,"playing");
  await db.query("delete from player_profiles where user_id=$1", [accounts[2]]);
  assert.equal((await call(2,queue())).status,409);
  for (const role of ["anon","authenticated"]) {
    await db.exec("reset role; set role " + role);
    await assert.rejects(db.query("select * from player_rankings"), /permission denied/);
    await assert.rejects(db.query("select * from player_ranked_tickets"), /permission denied/);
    await assert.rejects(db.query("select player_ranked($1,'queue')", [accounts[0]]), /permission denied/);
    await assert.rejects(db.query("select expire_ranked_match($1,$2)", [accounts[0],friendId]), /permission denied/);
  }
});

test("closest available human is paired first, up to three games and never two against the same person", async t => {
  const { db, call, expire } = await fixture(t);
  // Place two eligible opponents in the pool, one later but closer in skill.
  await call(1,queue());
  await db.query("update player_rankings set rating=700 where user_id=$1",[accounts[1]]);
  await db.query("insert into player_rankings(user_id,rating) values ($1,1010)",[accounts[2]]);
  await db.query(`insert into player_ranked_tickets(user_id,ticket_id,deck,queued_at,expires_at)
    select $1,gen_random_uuid(),deck,now(),expires_at from player_ranked_tickets where user_id=$2`,[accounts[2],accounts[1]]);
  const first = (await call(0,queue())).ranked.matchId;
  assert.ok(first);
  assert.equal((await call(2)).matches[0].id,first);
  assert.equal((await call(1)).ranked.queued,true);
  const second = (await call(0,queue())).ranked.matchId;
  assert.ok(second && second !== first);
  assert.equal((await call(1)).matches[0].id,second);
  assert.equal((await call(2,queue())).ranked.queued,true);
  assert.equal((await call(0,queue())).ranked.queued,true);
  assert.equal((await call(0)).matches.length,2);
  await call(2,cancel);
  const lastTicket = queue();
  const third = (await call(3,lastTicket)).ranked.matchId;
  const all = await call(0);
  assert.equal(all.matches.length,3);
  assert.deepEqual(new Set(all.matches.map(m => m.id)),new Set([first,second,third]));
  assert.equal(new Set(all.matches.flatMap(m => m.names)).size,6);
  assert.equal((await call(0,queue())).status,409);
  assert.equal((await call(3,lastTicket)).ranked.matchId,third);
  await expire(first);
  assert.equal((await call(0,queue())).ranked.queued,true);
  const fourth = (await call(4,queue())).ranked.matchId;
  const list = await call(0);
  assert.ok(list.matches.some(m => m.id === fourth));
  assert.equal(list.matches.filter(m => m.status === "playing").length,3);
  assert.equal(list.matches.find(m => m.id === first).status,"closed");
});

test("a crashed deal recovers once, keeps the pairing deadline, and closes unanswered games without a rating", async t => {
  const { db, call, playing, expire } = await fixture(t);
  // Stop immediately after PostgreSQL has paired the tickets, before the HTTP handler deals.
  await call(0,queue());
  const { rows:[{ result }] } = await db.query(`select player_ranked($1,'queue',deck,gen_random_uuid()) result
    from player_ranked_tickets where user_id=$2`, [accounts[2],accounts[0]]);
  const id = result.matchId;
  const { rows:[before] } = await db.query("update player_matches set deadline=now()+interval '7 hours' where id=$1 returning deadline",[id]);
  const recovered = await Promise.all([call(0),call(2,id)]);
  assert.equal(recovered[0].matches[0].revision,1);
  assert.equal(recovered[1].match.revision,1);
  assert.equal(recovered[1].match.deadline,before.deadline.toISOString());
  assert.equal(recovered[0].matches[0].turn,recovered[0].matches[0].seat);
  assert.equal(recovered[1].match.turn,recovered[1].match.seat);
  assert.notEqual(recovered[0].matches[0].turn,recovered[1].match.turn);
  await expire(id);
  const expired = (await call(0)).matches[0];
  assert.equal(expired.status,"closed");
  assert.equal(expired.timedOut,true);
  assert.equal(expired.ratingChange,null);
  assert.equal(expired.rated,false);
  assert.equal(expired.deadline,null);
  assert.equal(expired.turn,null);
  assert.equal(expired.winner,null);
  assert.deepEqual((await call(2)).ranked,unranked);

  const next = await playing();
  const actor = next.bySeat[next.match.turn];
  const active = (await call(actor,next.id)).match;
  const moved = await call(actor,{action:"move",id:next.id,revision:active.revision,move:active.game.actions[0].action});
  assert.equal(moved.match.rated,false);
  assert.equal(moved.match.turn,active.turn);
  assert.equal(moved.match.deadline,active.deadline);
  const passed = await call(actor,{action:"move",id:next.id,revision:moved.match.revision,move:{type:"finishSetup"}});
  assert.notEqual(passed.match.turn,active.turn);
  assert.equal(passed.match.rated,false);
  await expire(next.id);
  const unanswered = (await call(2,next.id)).match;
  assert.equal(unanswered.status,"closed");
  assert.equal(unanswered.timedOut,true);
  assert.equal(unanswered.game,null);
  assert.deepEqual((await call(0)).ranked,unranked);
  assert.equal((await call(2)).matches.filter(m => m.status === "closed").length,2);
});

async function openSetup({ db, call, playing }, host, guest) {
  // Both seats have a 1 RP and a 2 RP Coral. Shorten the shared deadline to
  // distinguish a fresh clock from two moves made a few milliseconds apart.
  const { id, match, bySeat } = await playing(host, guest, "coral-garden");
  await db.query(`update player_matches set deadline=now()+interval '6 hours',
    game=jsonb_set(game,'{conditions}','["coral-disease"]') where id=$1`,[id]);
  const read = async seat => (await call(bySeat[seat],id)).match;
  const first = match.game.first;
  const clock = async () => (await db.query("select active_seat from player_matches where id=$1",[id])).rows[0].active_seat;
  async function submit(state, move) {
    const result = await call(bySeat[state.seat],{action:"move",id,revision:state.revision,move,
      setupCount:state.game.players[state.seat].board.length});
    assert.equal(result.status,200,result.error);
    return result.match;
  }
  async function place(seat, cost) {
    const state = await read(seat);
    const option = state.game.actions.find(item => item.action.type === "play" && item.cost === cost);
    assert.ok(option,`Expected a legal ${cost} RP Foundation for seat ${seat}`);
    return submit(state,option.action);
  }
  const finish = async seat => submit(await read(seat), { type:"finishSetup" });
  return { id, first, bySeat, read, clock, place, finish };
}

test("both setup orders share one deadline, then the coin winner receives a full first turn", async t => {
  const env = await fixture(t);
  for (const [host, guest, winnerFinishesFirst] of [[1,2,true], [3,4,false]]) {
    const { id, first, bySeat, read, clock, place, finish } = await openSetup(env, host, guest);
    const early = winnerFinishesFirst ? first : 1-first;
    const late = 1-early;
    const { deadline } = await read(first);
    assert.equal(await clock(),first);
    for (const seat of [1-first, first]) {
      const initial = await read(seat);
      const summary = (await env.call(bySeat[seat])).matches.find(m => m.id === id);
      assert.equal(initial.turn,seat);
      assert.equal(summary.turn,seat);
      assert.equal(initial.game.turn,seat);
      assert.deepEqual(summary.setupDone,[false,false]);
      assert.equal(initial.deadline,deadline);
      const one = await place(seat,1);
      assert.equal(one.deadline,deadline);
      assert.equal(one.turn,seat);
      assert.equal(one.game.players[seat].rp,2);
      assert.equal(one.rated,false);
    }

    const waiting = await finish(early);
    assert.equal(waiting.turn,late);
    assert.equal(waiting.deadline,deadline);
    assert.equal(waiting.rated,true);
    assert.deepEqual(waiting.game.actions,[]);
    assert.equal(await clock(),late);
    for (const seat of [early,late]) {
      const summary = (await env.call(bySeat[seat])).matches.find(m => m.id === id);
      assert.equal(summary.turn,late);
      assert.deepEqual(summary.setupDone,[early === 0, early === 1]);
      assert.equal(summary.rated,true);
    }
    const two = await place(late,2);
    assert.equal(two.deadline,deadline);
    assert.equal(two.game.players[late].rp,0);
    assert.deepEqual(two.game.actions.map(({action})=>action),[{ type:"finishSetup" }]);
    assert.deepEqual(await read(late),two);
    const concealed = await read(early);
    assert.equal(concealed.game.phase,"Setup");
    assert.equal(concealed.game.players[late].board.length,0);
    assert.equal(concealed.game.players[late].handCount,8);
    assert.equal(concealed.deadline,deadline);
    const round = await finish(late);
    assert.equal(round.turn,first);
    assert.equal(await clock(),first);
    assert.equal(round.game.first,first);
    assert.equal(round.game.round,1);
    assert.equal(round.game.phase,"Choose");
    assert.equal(round.game.players[late].board.length,2);
    assert.equal(round.ratingChange,null);
    assert.ok(Math.abs(Date.parse(round.deadline)-Date.now()-48*hour)<15_000);
    const duplicate = await env.call(bySeat[late],{action:"move",id,revision:two.revision,move:{type:"finishSetup"},setupCount:2});
    assert.equal(duplicate.status,409);
    assert.deepEqual(await read(late),round);
  }
});

test("an expired shared setup has no loser unless both acted and exactly one finished", async t => {
  const env = await fixture(t);
  const stalled = await openSetup(env,1,2);
  await stalled.place(0,1);
  await stalled.place(1,1);
  await env.expire(stalled.id);
  const closed = await Promise.all([stalled.read(0),stalled.read(1)]);
  for (const [seat,state] of closed.entries()) {
    assert.equal(state.status,"closed");
    assert.equal(state.winner,null);
    assert.equal(state.timedOut,true);
    assert.equal(state.rated,false);
    assert.equal(state.ratingChange,null);
    assert.equal(state.turn,null);
    assert.equal(state.game,null);
    assert.deepEqual((await env.call(stalled.bySeat[seat])).ranked,unranked);
  }

  for (const [host,guest,finished] of [[1,2,0],[3,4,1]]) {
    const match = await openSetup(env,host,guest);
    const unfinished = 1-finished;
    await match.place(unfinished,1);
    await match.place(finished,1);
    await match.finish(finished);
    await env.expire(match.id);
    const loser = await match.read(unfinished);
    const winner = await match.read(finished);
    assert.equal(loser.status,"finished");
    assert.equal(loser.timedOut,true);
    assert.equal(loser.winner,finished);
    assert.equal(loser.ratingChange,-16);
    assert.equal(winner.ratingChange,16);
    assert.equal(winner.winner,finished);
    assert.equal(winner.rated,true);
    assert.equal(winner.game.players[unfinished].board.length,0);
  }
});

test("a ranked finish is atomic, private and rated once, including timeouts and normal moves", async t => {
  const { db, call, playing, expire } = await fixture(t);
  const { id, match } = await playing();
  const concede = { action: "concede", id, revision: match.revision, winner: match.seat, ratingChange: 123 };
  const attempts = await Promise.all([call(0,concede),call(0,concede)]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200,409]);
  assert.equal(attempts.find(r => r.status === 200).match.ratingChange, -16);
  const result = (await call(2,id)).match;
  assert.equal(result.status, "finished");
  assert.equal(result.ratingChange, 16);
  assert.equal(result.timedOut, false);
  assert.equal(result.rated, true);
  assert.equal((await db.query("select game->>'endReason' as reason from player_matches where id=$1",[id])).rows[0].reason,"concede");
  assert.equal(result.winner, result.seat);
  assert.equal(result.deckIds[match.seat], "ranked-opponent");
  for (const secret of [accounts[0],"custom-reef","My Coral Garden"]) assert.ok(!JSON.stringify(result).includes(secret));
  assert.deepEqual((await call(0)).ranked, { ...unranked, rating:984, losses:1, place:2 });
  assert.deepEqual((await call(2)).ranked, { ...unranked, rating:1016, wins:1, place:1 });

  // Arrange a forced discard where the seat owing an action differs from game.turn.
  const game2 = await playing();
  const { rows: [{ game }] } = await db.query("select game from player_matches where id=$1", [game2.id]);
  const condition = Object.values(cardsById).find(c => c.effects?.some(e => e.type === "setHandLimit"));
  const limit = condition.effects.find(e => e.type === "setHandLimit").amount;
  game.conditionId = condition.id;
  game.players[0].hand = Array(limit + 1).fill("blue-crab");
  game.players[1].hand = Array(limit + 2).fill("blue-crab");
  game.phase = "Build";
  await db.query("update player_matches set game=$1 where id=$2", [JSON.stringify(game),game2.id]);
  await db.query("update player_matches set deadline=now()+interval '5 seconds' where id=$1", [game2.id]);
  async function discard(seat) {
    const player = game2.bySeat[seat];
    const current = (await call(player,game2.id)).match;
    assert.equal(current.game.turn, seat);
    return (await call(player,{ action:"move", id:game2.id, revision:current.revision, move:current.game.actions[0].action })).match;
  }
  const switched = await discard(0);
  assert.equal(switched.game.turn,1);
  assert.ok(Date.parse(switched.deadline) > Date.now() + 48 * hour - 15_000);
  const sameTurn = await discard(1);
  assert.equal(sameTurn.deadline, switched.deadline);
  assert.equal(sameTurn.rated,true);
  await expire(game2.id);
  // Even before any poll settles the game, a late write cannot beat the clock.
  const late = await db.query("update player_matches set revision=revision+1 where id=$1 returning *", [game2.id]);
  assert.equal(late.rows.length,0);
  const timeout = (await call(game2.bySeat[1],game2.id)).match;
  assert.equal(timeout.timedOut, true);
  assert.equal(timeout.rated, true);
  assert.equal((await db.query("select game->>'endReason' as reason from player_matches where id=$1",[game2.id])).rows[0].reason,"timeout");
  assert.equal(timeout.winner, 0);
  assert.equal(timeout.game.winner, 0);
  assert.equal(timeout.game.phase, "Finished");
  assert.ok(timeout.ratingChange < 0);
  assert.equal((await call(game2.bySeat[0],game2.id)).match.ratingChange, -timeout.ratingChange);

  // Empty personal decks make the active player lose on their required draw.
  const game3 = await playing();
  const { rows: [saved] } = await db.query("select game from player_matches where id=$1", [game3.id]);
  Object.assign(saved.game, { phase:"Choose", draws:2 });
  Object.assign(saved.game.players[0], { foundation:[], pals:["blue-crab"] });
  await db.query("update player_matches set game=$1 where id=$2", [JSON.stringify(saved.game),game3.id]);
  const current = (await call(game3.bySeat[0],game3.id)).match;
  const finish = (await call(game3.bySeat[0],{ action:"move", id:game3.id, revision:current.revision, move:current.game.actions[0].action })).match;
  assert.equal(finish.status,"finished");
  assert.equal(finish.winner,1);
  assert.ok(finish.ratingChange < 0);
  const { rows: [totals] } = await db.query("select sum(rating)::int rating,sum(wins)::int wins,sum(losses)::int losses from player_rankings");
  assert.deepEqual(totals,{rating:2000,wins:3,losses:3});
});
