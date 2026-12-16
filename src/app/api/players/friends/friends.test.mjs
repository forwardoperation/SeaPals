import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createFriendsHandler } from "./handler.mjs";

const origin = "https://searealm.example";
const url = origin + "/api/players/friends";
const alice = "4f19ecb5-42ab-4240-99dc-2baeba534a65";
const ben = "e583ef18-2df0-4883-ae65-ae762a1adf15";
const chris = "e604e59f-94ac-4680-9cdf-bc3af14f6fd2";
let db;
let benCode;

before(async () => {
  db = await PGlite.create();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
  `);
  const schema = await readFile(new URL("../../../../../supabase/players-social.sql", import.meta.url), "utf8");
  await db.exec(schema);
  for (const [id, name] of [[alice, "Alice"], [ben, "Ben"], [chris, "Chris"]]) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    const { rows } = await db.query("insert into public.player_profiles(user_id,display_name) values ($1,$2) returning friend_code", [id, name]);
    assert.match(rows[0].friend_code, /^[0-9A-F]{12}$/);
    if (id === ben) benCode = rows[0].friend_code;
  }
  await db.exec("set role service_role");
});
after(async () => { await db?.close(); });

async function call(userId, body, headers = {}, authStatus) {
  const handle = createFriendsHandler({
    authorize: async () => {
      if (authStatus) throw Object.assign(new Error(), { status: authStatus });
      return { id: userId };
    },
    createAdmin: () => ({
      async rpc(name, { p_actor, p_action, p_target }) {
        assert.equal(name, "player_friends");
        try {
          const { rows } = await db.query("select public.player_friends($1, $2, $3) as result", [p_actor, p_action, p_target]);
          return { data: rows[0].result };
        } catch (error) { return { error }; }
      },
    }),
  });
  const response = await handle(new Request(url, {
    method: body ? "POST" : "GET",
    headers: { Origin: origin, "X-SeaRealm-Player": userId, "Content-Type": "application/json", ...headers },
    ...(body && { body: JSON.stringify(body) }),
  }));
  return { status: response.status, ...await response.json() };
}

test("verified players can request, accept, rename and remove friends across accounts", async () => {
  assert.deepEqual(await call(alice), { status: 200, friends: [] });
  const input = { action: "request", code: benCode.toLowerCase().match(/.{4}/g).join("-") };
  const sent = await call(alice, input);
  assert.equal(sent.friends.length, 1);
  const id = sent.friends[0].id;
  assert.deepEqual(sent.friends[0], { id, name: "Ben", status: "sent" });
  assert.deepEqual(await call(alice, input), sent);
  assert.deepEqual(await call(alice, { ...input, code: input.code.replaceAll("-", "‑") }), sent);
  assert.equal((await call(alice, { ...input, code: input.code.replaceAll("-", "!") })).status, 400);
  assert.deepEqual((await call(ben)).friends, [{ id, name: "Alice", status: "received" }]);
  assert.deepEqual((await call(chris)).friends, []);
  await call(alice, { action: "accept", id });
  await call(chris, { action: "decline", id });
  assert.equal((await call(ben)).friends[0].status, "received");
  assert.equal((await call(ben, { action: "accept", id })).friends[0].status, "friend");
  await db.query("update public.player_profiles set display_name = $1 where user_id = $2", ["Blue Reef", ben]);
  assert.deepEqual((await call(alice)).friends, [{ id, name: "Blue Reef", status: "friend" }]);
  await call(alice, { action: "cancel", id });
  await call(chris, { action: "remove", id });
  assert.equal((await call(alice)).friends.length, 1);
  assert.deepEqual((await call(alice, { action: "remove", id })).friends, []);
  assert.deepEqual((await call(ben)).friends, []);
  const next = (await call(alice, input)).friends[0];
  assert.notEqual(next.id, id);
  await call(ben, { action: "accept", id });
  assert.equal((await call(ben)).friends[0].status, "received");
  await call(alice, { action: "cancel", id: next.id });
  const third = (await call(alice, input)).friends[0].id;
  assert.deepEqual((await call(ben, { action: "decline", id: third })).friends, []);
});

test("friend actions require the current authorized account, same origin and a real peer", async () => {
  const body = { action: "request", code: benCode };
  assert.equal((await call(alice, body, { Origin: "https://other.example" })).status, 403);
  assert.equal((await call(ben, body, { "X-SeaRealm-Player": alice })).status, 409);
  assert.equal((await call(alice, null, {}, 401)).status, 401);
  assert.equal((await call(alice, body, {}, 403)).status, 403);
  assert.equal((await call(ben, body)).status, 400);
  assert.equal((await call(alice, { action: "request", code: "bad" })).status, 400);
  assert.equal((await call(alice, { action: "request", code: "000000000000" })).status, 404);
});

test("crossed requests require acceptance and deleting an account removes its connections", async () => {
  const { rows } = await db.query("select friend_code from public.player_profiles where user_id = $1", [chris]);
  const sent = await call(chris, { action: "request", code: benCode });
  const received = await call(ben, { action: "request", code: rows[0].friend_code });
  assert.deepEqual(received.friends, [{ id: sent.friends[0].id, name: "Chris", status: "received" }]);
  await call(ben, { action: "accept", id: sent.friends[0].id });
  await db.exec("reset role");
  await db.query("delete from auth.users where id = $1", [chris]);
  await db.exec("set role service_role");
  assert.deepEqual((await call(ben)).friends, []);
});

test("client roles have no direct directory or friendship access", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role; set role " + role);
    for (const table of ["player_profiles", "player_friendships"]) {
      await assert.rejects(db.query("select * from public." + table), /permission denied/);
    }
    await assert.rejects(db.query("select public.player_friends($1,'list')", [alice]), /permission denied/);
  }
  await db.exec("reset role; set role service_role");
});
