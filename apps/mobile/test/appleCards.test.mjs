import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { cardVerifier } from "../../../src/lib/appleCardVerification.mjs";
import { BUNDLE_ID, recordCard, storeConfig } from "../../../src/lib/playerCardStore.mjs";
import { createCardsHandler } from "../../../src/app/api/players/cards/handler.mjs";
import { createDurableStorage } from "../src/storage.mjs";
import { deliverCard, STORE_CACHE } from "../src/cardStore.mjs";
import { readProgress, normalizeProgress } from "../src/accountProgress.mjs";

const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const sandbox = { environment: "Sandbox", enabled: true };
const signed = { originalTransactionId: "9999", productId: BUNDLE_ID + ".card.great-white", bundleId: BUNDLE_ID,
  appAccountToken: id, environment: "Sandbox", signedDate: 100, type: "Non-Consumable", quantity: 1, inAppOwnershipType: "PURCHASED" };

test("Apple config fails closed and the pinned verifier rejects unsigned client data", async () => {
  assert.equal(storeConfig({}), null);
  assert.equal(storeConfig({ APPLE_CARD_ENVIRONMENT: "Production", APPLE_CARD_SALES: "true" }), null);
  assert.equal(storeConfig({ APPLE_CARD_ENVIRONMENT: "Sandbox" }).enabled, false);
  assert.equal(storeConfig({ APPLE_CARD_ENVIRONMENT: "Xcode", APPLE_CARD_SALES: "true" }), null);
  await assert.rejects(cardVerifier(sandbox).verifyAndDecodeTransaction(JSON.stringify(signed)));
});

test("a transaction can only grant the signed single copy to the matching player", async () => {
  const rows = [];
  const admin = { rpc: (name, row) => { assert.equal(name, "record_player_card"); rows.push(row); return {}; } };
  for (const patch of [{ appAccountToken: other }, { appAccountToken: undefined }, { quantity: 9 },
    { type: "Consumable" }, { environment: "Production" }, { bundleId: "other" }, { inAppOwnershipType: "FAMILY_SHARED" },
    { productId: BUNDLE_ID + ".card.discovery-pack" }, { productId: BUNDLE_ID + ".credits" }]) {
    await assert.rejects(recordCard(admin, { ...signed, ...patch }, sandbox, id));
  }
  assert.equal(rows.length, 0);
  assert.equal(await recordCard(admin, signed, sandbox, id), "great-white");
  assert.equal(rows[0].p_card_id, "great-white");
  assert.equal(rows[0].p_revoked, false);
  await recordCard(admin, { ...signed, revocationDate: 101 }, sandbox);
  assert.equal(rows[1].p_revoked, true);
});

test("the database keeps one grant, binds its owner, and ignores stale purchases after refunds", async t => {
  const db = await PGlite.create();
  t.after(() => db.close());
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)");
  await db.query("insert into auth.users(id) values ($1),($2)", [id, other]);
  const sql = await readFile(new URL("../../../supabase/player-card-entitlements.sql", import.meta.url), "utf8");
  await db.exec(sql);
  await db.exec(sql);
  const grant = (time, revoked, account = id) => db.query("select record_player_card('Sandbox','9999',$1,'great-white',$2,$3)", [account,time,revoked]);
  await db.exec("set role authenticated");
  await assert.rejects(grant(100, false), /permission denied/);
  await db.exec("set role service_role");
  await grant(100, false);
  await grant(100, false);
  await assert.rejects(grant(110, false, other), /transaction_owner_mismatch/);
  await grant(140, true);
  await grant(120, false);
  const read = async () => (await db.query("select revoked from player_card_entitlements")).rows;
  assert.deepEqual(await read(), [{ revoked:true }]);
  await grant(180, false);
  assert.deepEqual(await read(), [{ revoked:false }]);
});

test("the adult check always uses the account email and rejects another account or origin", async () => {
  const messages = [];
  const email = "adult@example.invalid";
  const handle = createCardsHandler({ authorize: () => ({ id, email }), config: () => sandbox,
    createGate: () => ({ auth: {
      signInWithOtp: args => { messages.push(args); return {}; },
      verifyOtp: ({ token }) => ({ data: { user: { id: token === "123456" ? id : other } } }),
      signOut: () => {},
    } }),
  });
  const send = (body, actor = id, origin = "https://searealm.com") =>
    handle(new Request("https://searealm.com/api/players/cards", { method: "POST", body: JSON.stringify(body),
      headers: { origin, "X-SeaRealm-Player": actor, "Content-Type": "application/json" } }));
  assert.equal((await send({ action: "send" },other)).status, 409);
  assert.equal((await send({ action: "send" },id,"https://elsewhere.invalid")).status, 403);
  assert.equal((await send({ action: "send", email: "other@example.invalid" })).status, 200);
  assert.deepEqual(messages, [{ email, options: { shouldCreateUser:false } }]);
  assert.equal((await send({ action: "verify", code: "111111" })).status, 400);
  assert.equal((await (await send({ action: "verify", code: "123456" })).json()).approved, true);
  assert.equal((await send({ action: "deliver", cardId: "great-white" })).status, 400);
});

test("StoreKit finishes only after verified delivery and durable caching, never via editable game progress", async () => {
  const events = [];
  const storage = createDurableStorage({}, async () => { events.push("saved"); });
  storage.accountId = id;
  const native = { finish: async () => { events.push("finished"); } };
  const tx = { id: "9999", productId: signed.productId, accountId: id, signedTransaction: "signed" };
  const verify = async () => {
    events.push("verified");
    return { cardId: "great-white", store: { enabled: true, unlocked: ["great-white"] } };
  };
  await assert.rejects(deliverCard(storage,native,tx,async () => { throw new Error("offline"); }));
  await assert.rejects(deliverCard(storage,native,{ ...tx, accountId: other },verify));
  assert.deepEqual(events, []);
  await deliverCard(storage,native,tx,verify);
  assert.deepEqual(events, ["verified", "saved", "finished"]);
  assert.deepEqual(JSON.parse(storage.getItem(STORE_CACHE)), ["great-white"]);
  const progress = readProgress(storage);
  progress.collection.cards["great-white"] = 99;
  progress.collection.unlocked = ["great-white"];
  assert.deepEqual(normalizeProgress(progress).collection.cards, {});
});
