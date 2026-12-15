import test from "node:test";
import assert from "node:assert/strict";
import { createDurableStorage, MOBILE_STORAGE_KEY } from "../src/storage.mjs";
import { mergeCachedValues, normalizeProgress, readProgress, mergeProgress, storeProgress } from "../src/accountProgress.mjs";
import { adoptGuestSave, storageKeyForPlayer, createAccountSync } from "../src/accountSync.mjs";
import { getShopWallet, purchaseShopItem } from "../src/digitalShop.mjs";
import { summarizeLocalMatches } from "../src/localMatches.mjs";
import { createProgressHandler } from "../../../src/app/api/players/progress/handler.mjs";

const storage = () => createDurableStorage({}, async () => {});
const fresh = () => normalizeProgress(readProgress(storage()));
const deck = (id, name) => ({ id, name, cards: [], custom: true });
const win = id => ({ id, mode: "casual", outcome: "win", playerDeckId: "coral-garden", opponentDeckId: "blue-water" });
function buy(progress, item, receipt) {
  progress.collection = purchaseShopItem(progress.collection, summarizeLocalMatches(progress.matches),
    progress.lessons.completedLessonIds, item, receipt);
}

test("independent devices keep both match histories; a shared reward or purchase is credited once", () => {
  const base = fresh();
  base.matches.push(win("first-win"));
  const first = structuredClone(base), second = structuredClone(base);
  first.matches.push(win("phone"));
  second.matches.push(win("tablet"));
  const a = ["french-angelfish", "manta-ray", "blue-crab"];
  const b = ["scientist-jes", "cleaner-shrimp", "arrow-crab"];
  first.collection.packs.welcome.cardIds = a;
  second.collection.packs.welcome.cardIds = b;
  for (const device of [first, second]) buy(device, "french-angelfish", "a".repeat(32));
  const result = mergeProgress(base, second, first);
  assert.deepEqual(result.matches.map(row => row.id), ["first-win", "phone", "tablet"]);
  assert.deepEqual(result.collection.packs.welcome.cardIds, a);
  assert.equal(result.collection.cards["french-angelfish"], base.collection.cards["french-angelfish"] + 2);
  assert.equal(result.collection.cards["scientist-jes"], base.collection.cards["scientist-jes"]);
  assert.deepEqual(mergeProgress(base, second, result), result);
});

test("two devices spending the same credits cannot overdraw the wallet or mint an extra card", () => {
  const base = fresh();
  base.matches.push(win("first"));
  const phone = structuredClone(base), tablet = structuredClone(base);
  buy(phone, "french-angelfish", "a".repeat(32));
  buy(tablet, "french-angelfish", "b".repeat(32));
  const result = mergeProgress(base, tablet, phone);
  assert.deepEqual(Object.keys(result.collection.receipts), ["a".repeat(32)]);
  assert.equal(result.collection.cards["french-angelfish"], base.collection.cards["french-angelfish"] + 1);
  assert.equal(getShopWallet(result.collection, summarizeLocalMatches(result.matches), []).balance, 0);
});

test("concurrent edits to a saved deck keep both versions and retry idempotently", () => {
  const base = fresh();
  base.customDecks = [deck("custom-alpha", "Reef")];
  const phone = structuredClone(base), tablet = structuredClone(base);
  phone.customDecks[0].name = "Reef One";
  tablet.customDecks[0].name = "Reef Two";
  tablet.customDecks.push(deck("custom-new", "Eel Garden"));
  const result = mergeProgress(base, tablet, phone);
  assert.deepEqual(result.customDecks.map(x => x.name), ["Reef One", "Reef Two (device copy)", "Eel Garden"]);
  assert.deepEqual(mergeProgress(base, tablet, result), result);
  assert.deepEqual(mergeProgress(base, base, phone).customDecks, phone.customDecks);
});

test("guest adoption cannot copy a signed-in save into a second player's storage", async () => {
  const data = storage();
  data.setItem(MOBILE_STORAGE_KEY, "guest records");
  await adoptGuestSave(data, "alice");
  assert.equal(data.getItem(MOBILE_STORAGE_KEY), null);
  assert.equal(data.getItem(storageKeyForPlayer("alice")), "guest records");
  await adoptGuestSave(data, "ben");
  assert.equal(data.getItem(storageKeyForPlayer("ben")), null);
});

test("first-account adoption recovers both versions after an interrupted transfer", async () => {
  const data = storage();
  const guest = fresh(), cached = fresh();
  guest.customDecks.push(deck("custom-pocket", "Pocket reef"));
  cached.customDecks.push(deck("custom-away", "Away"));
  guest.matches.push(win("one"));
  cached.matches.push(win("two"));
  function save(progress) {
    const values = {};
    storeProgress({ setItem(key, value) { values[key] = value; } }, progress);
    return JSON.stringify({ version: 1, values });
  }
  data.setItem(MOBILE_STORAGE_KEY, save(guest));
  data.setItem(storageKeyForPlayer("alice"), save(cached));
  await adoptGuestSave(data, "alice");
  const { values } = JSON.parse(data.getItem(storageKeyForPlayer("alice")));
  const restored = readProgress({ getItem: key => values[key] ?? null });
  assert.deepEqual(restored.customDecks.map(row => row.name), ["Away", "Pocket reef"]);
  assert.deepEqual(restored.matches.map(row => row.id), ["two", "one"]);
  assert.equal(data.getItem(MOBILE_STORAGE_KEY), null);
});

test("separate offline browser tabs preserve both saves and their disjoint settings", () => {
  const base = fresh();
  const values = progress => {
    const result = {};
    storeProgress({ setItem(key, value) { result[key] = value; } }, progress);
    return result;
  };
  const left = structuredClone(base), right = structuredClone(base);
  left.customDecks.push(deck("custom-left", "Left"));
  left.matches.push(win("left-win"));
  right.customDecks.push(deck("custom-right", "Right"));
  right.matches.push(win("right-win"));
  const { values: saved, merged } = mergeCachedValues(values(base),
    { ...values(left), "local-a": "A" }, { ...values(right), "local-b": "B" });
  assert.deepEqual(merged.matches.map(row => row.id), ["right-win", "left-win"]);
  assert.deepEqual(merged.customDecks.map(row => row.id), ["custom-right", "custom-left"]);
  assert.equal(saved["local-a"], "A");
  assert.equal(saved["local-b"], "B");
});

test("a revision race retries with both players' device edits and leaves an in-flight local result intact", async () => {
  const data = storage();
  const phone = fresh();
  phone.matches.push(win("phone"));
  storeProgress(data, phone);
  const cloud = fresh();
  cloud.customDecks.push(deck("custom-away", "Away"));
  let writes = 0;
  const service = createAccountSync({ storage: data, accountId: "alice", identityChanged: () => assert.fail(),
    notifyStatus() {}, async send(method, accountId, body) {
      assert.equal(accountId, "alice");
      if (method === "GET") return { status: 200, accountId, revision: 0, progress: null };
      if (++writes === 1) return { status: 409, accountId, revision: 1, progress: cloud };
      assert.equal(body.revision, 1);
      const newer = readProgress(data);
      newer.matches.push(win("second"));
      storeProgress(data, newer);
      return { status: 200, accountId, revision: 2, progress: body.progress };
    } });
  await service.sync();
  service.stop();
  assert.equal(writes, 2);
  const result = readProgress(data);
  assert.equal(result.customDecks[0].name, "Away");
  assert.deepEqual(result.matches.map(row => row.id), ["phone", "second"]);
});

test("a late React subscriber immediately sees the deck delivered during initial sync", async () => {
  const data = storage();
  const remote = fresh();
  remote.customDecks = [deck("custom-first", "First device")];
  const service = createAccountSync({ storage: data, accountId: "alice", identityChanged: () => assert.fail(),
    notifyStatus() {}, async send() { return { status: 200, accountId: "alice", revision: 2, progress: remote }; } });
  await service.sync();
  let name;
  const unsubscribe = data.subscribeAccountProgress(() => { name = readProgress(data).customDecks[0].name; });
  assert.equal(name, "First device");
  unsubscribe();
  service.stop();
});

test("an account switch or untrusted origin cannot write another player's progress", async () => {
  const handler = createProgressHandler({ authorize: async () => ({ id: "alice" }), createAdmin: () => assert.fail() });
  const send = (origin, player) => handler(new Request("https://searealm.com/api/players/progress", { method: "POST",
    headers: { origin, "X-SeaRealm-Player": player }, body: "{}" }));
  assert.equal((await send("https://example.org", "alice")).status, 403);
  assert.equal((await send("https://searealm.com", "bob")).status, 409);
});
