import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { accounts, friendFixture } from "../matches/tests/fixture.mjs";
import { createRankingsHandler } from "./handler.mjs";

const base = "https://match.example/api/players/rankings";
const starters = [{ id: "coral-garden", name: "Coral Garden" }, { id: "blue-water", name: "Drop Off" }];
const migration = new URL("../../../../../supabase/players-rankings-report.sql", import.meta.url);
const privateData = /00000000-|private|@|Hidden|friendship|user_id|alias_slot|game_id|display_name|deck_id/i;

function request(player, url = base) {
  return new Request(url, { headers: player ? { "X-SeaRealm-Player": player } : {} });
}

async function database(t) {
  const fixture = await friendFixture();
  const { db } = fixture;
  t.after(() => db.close());
  const install = await readFile(migration,"utf8");
  await db.exec(install);
  async function report(actor, ids) {
    assert.deepEqual(ids,["coral-garden","blue-water"]);
    const { rows } = await db.query("select public.player_rankings_report($1,$2) as data",[actor,ids]);
    assert.doesNotMatch(JSON.stringify(rows),privateData);
    return rows[0].data;
  }
  async function get(index) {
    const actor = accounts[index];
    const handler = createRankingsHandler({ authorize: async () => ({ id: actor }), report, starters });
    // Caller-supplied identity and catalogue cannot change whose data is returned.
    const response = await handler(request(actor,base + "?actor=" + accounts[3] + "&deckId=private"));
    assert.equal(response.status,200);
    assert.equal(response.headers.get("cache-control"),"private, no-store");
    const data = await response.json();
    assert.doesNotMatch(JSON.stringify(data),privateData);
    return data;
  }
  return { ...fixture, get, install };
}

test("Ranked standings use stable unique marine aliases with shared places and no public database access", async t => {
  const { db, get, install } = await database(t);
  for (const role of ["anon","authenticated"]) {
    await db.exec("reset role; set role " + role);
    await assert.rejects(db.query("select player_rankings_report($1,$2)",[accounts[0],[]]),/permission denied/);
    await assert.rejects(db.query("select alias_slot from player_rankings"),/permission denied/);
  }
  await db.exec("reset role; set role service_role");
  const empty = await get(0);
  assert.deepEqual(empty.leaderboard,[]);
  const none = { wins:0,losses:0 };
  assert.deepEqual(empty.player,{
    ...none, alias:null, place:null, rating:1000, recent:[], currentStreak:{ result:null,count:0 }, bestWinStreak:0,
    outcomes:{ normal:none,concede:none,timeout:none }, decks:[],
  });
  await db.query(`insert into player_rankings(user_id,rating,wins,losses)
    values ($1,1010,2,1),($2,1070,3,1),($3,1070,5,4),($4,2000,0,0)`,accounts.slice(0,4));
  const { leaderboard, player } = await get(0);
  assert.deepEqual(leaderboard.map(row => row.place),[1,1,3]);
  assert.deepEqual(leaderboard.map(row => row.self),[false,false,true]);
  assert.equal(player.alias,leaderboard[2].alias);
  assert.equal((await get(3)).player.alias,null);
  assert.equal((await get(1)).leaderboard[2].self,false);
  await db.exec("reset role");
  await db.exec(install);
  await db.query("update player_rankings set rating=1090 where user_id=$1",[accounts[0]]);
  const reordered = await get(0);
  assert.equal(reordered.player.place,1);
  assert.equal(reordered.player.alias,player.alias);
  assert.deepEqual(reordered.leaderboard.map(row => row.place),[1,2,2]);

  // Exercise the full vocabulary, including the next set of unique names.
  await db.exec(`with users as (
      insert into auth.users(id) select gen_random_uuid() from generate_series(1,1025) returning id
    ), profiles as (
      insert into player_profiles(user_id,display_name) select id,'Hidden Name' from users returning user_id
    )
    insert into player_rankings(user_id,wins) select user_id,1 from profiles`);
  const large = await get(0);
  assert.equal(large.leaderboard.length,1028);
  assert.equal(new Set(large.leaderboard.map(row => row.alias)).size,large.leaderboard.length);
  assert.equal(large.player.alias,player.alias);
});

test("the actor's recent form, streaks, result types and decks come only from their rated seats", async t => {
  const { db, get } = await database(t);
  await db.exec("set role service_role");
  await db.query("insert into player_rankings(user_id,wins,losses) values ($1,7,5),($2,5,7)",accounts.slice(0,2));
  async function add(i, result, reason, deckId, { kind="ranked", status="finished", delta=0, pair=[0,1] } = {}) {
    const seat = i % 2;
    const winner = result === "W" ? seat : 1-seat;
    const decks = [{ id: "private-rival-id", name:"Hidden rival" },{ id:"private-rival-id", name:"Hidden rival" }];
    decks[seat] = { id:deckId, name:"private@example.invalid" };
    const game = { phase:"Finished", endReason:reason, log:["Hidden"] };
    await db.query(`insert into player_matches(host_id,guest_id,host_name,guest_name,kind,status,
      decks,game,winner,timed_out,rating_delta,updated_at) values
      ($1,$2,'Hidden Host','Hidden Guest',$3,$4,$5,$6,$7,$8,$9,to_timestamp($10))`,
    [accounts[pair[seat]], accounts[pair[1-seat]],kind,status,JSON.stringify(decks),JSON.stringify(game),
      status === "finished" ? winner : null,reason === "timeout",delta,1700000000+i]);
  }
  const games = [
    ["W","normal","blue-water"], ["W","concede","blue-water"], ["W","timeout","private-a"],
    ["W","normal","private-b"], ["W","normal","private-c"], ["L","normal","blue-water"],
    ["L","timeout","blue-water"], ["W","normal","coral-garden"], ["L","concede","private-b"],
    ["W","timeout","blue-water"], ["L","normal","blue-water"], ["L","normal","coral-garden"],
  ];
  for (const [i,args] of games.entries()) await add(i,...args);
  await add(12,"W","normal","blue-water",{kind:"friend"});
  await add(13,"W","timeout","blue-water",{status:"closed",delta:null});
  await add(14,"W","normal","blue-water",{delta:null});
  await add(15,"W","normal","blue-water",{pair:[2,3]});
  const { player, leaderboard } = await get(0);
  assert.deepEqual(player.recent,["L","L","W","L","W","L","L","W","W","W"]);
  assert.deepEqual(player.currentStreak,{ result:"L",count:2 });
  assert.equal(player.bestWinStreak,5);
  assert.deepEqual(player.outcomes,{
    normal:{wins:4,losses:3}, concede:{wins:1,losses:1}, timeout:{wins:2,losses:1},
  });
  assert.deepEqual(player.decks,[
    {id:"blue-water",name:"Drop Off",wins:2,losses:2},
    {id:"custom",name:"Custom decks",wins:2,losses:1},
    {id:"coral-garden",name:"Coral Garden",wins:1,losses:1},
  ]);
  assert.ok(leaderboard.every(row => !("recent" in row) && !("decks" in row)));
  const rival = (await get(1)).player;
  assert.deepEqual(rival.currentStreak,{result:"W",count:2});
  assert.deepEqual(rival.decks,[{id:"custom",name:"Custom decks",wins:4,losses:5}]);
});

test("the report settles the actor's overdue game once without claiming unrelated tickets", async t => {
  const { db, get, handler } = await database(t);
  await db.exec("set role service_role");
  async function play(index,body) {
    const response = await handler(accounts[index])(new Request("https://match.example/api/players/matches",{
      method:"POST",headers:{Origin:"https://match.example","X-SeaRealm-Player":accounts[index]},body:JSON.stringify(body),
    }));
    assert.equal(response.status,200);
    return response.json();
  }
  await play(0,{action:"queue",deckId:"blue-water"});
  const { ranked:{matchId:id} } = await play(2,{action:"queue",deckId:"coral-garden"});
  // A shared setup where neither player finishes is unrated. Advance this
  // match through both real confirmations before testing a rated timeout.
  for (const index of [0, 2]) {
    const response = await handler(accounts[index])(request(accounts[index], "https://match.example/api/players/matches?id=" + id));
    const { match } = await response.json();
    const move = match.game.actions.find(item => item.action.type === "play").action;
    const placed = await play(index, { action:"move", id, revision:match.revision, setupCount:0, move });
    const done = await play(index, { action:"move", id, revision:placed.match.revision, setupCount:1, move:{type:"finishSetup"} });
    assert.equal(done.match.game.round, index === 0 ? 0 : 1);
  }
  await play(0,{action:"queue",deckId:"blue-water"});
  await db.query(`update player_matches set deadline=now()-interval '1 second'
    where id=$1`,[id]);
  assert.equal((await get(1)).leaderboard.length,0);
  const self = await get(0);
  assert.equal(self.leaderboard.length,2);
  assert.equal(self.player.wins + self.player.losses,1);
  assert.equal(self.player.outcomes.timeout.wins + self.player.outcomes.timeout.losses,1);
  assert.deepEqual(self.player.decks,[]);
  assert.deepEqual(await get(0),self);
  assert.equal((await db.query("select * from player_ranked_tickets where deck is not null")).rows.length,1);
});

test("only the verified actor can open their record and failures return no private details", async () => {
  let used = false;
  const report = async () => { used = true; throw new Error("private@example.invalid"); };
  for (const status of [401,403]) {
    const handler = createRankingsHandler({ starters, report, authorize:async () => {
      throw Object.assign(new Error("private@example.invalid"), {status});
    } });
    const response = await handler(request(null));
    assert.equal(response.status,status);
    assert.doesNotMatch(await response.text(),privateData);
  }
  const handler = createRankingsHandler({ starters, report, authorize: async () => ({id:accounts[0]}) });
  assert.equal((await handler(request(accounts[1]))).status,409);
  assert.equal(used,false);
  const response = await handler(request(accounts[0]));
  assert.equal(response.status,503);
  assert.equal(used,true);
  assert.doesNotMatch(await response.text(),privateData);
});
