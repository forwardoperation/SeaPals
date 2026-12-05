import { test } from "node:test";
import assert from "node:assert/strict";
import { createCollection, readCollection, openPack } from "../src/collection.mjs";
import { getShopWallet, purchaseShopItem } from "../src/digitalShop.mjs";
import { recordLocalMatchResult, summarizeLocalMatches } from "../src/localMatches.mjs";

const packId = "a".repeat(32);
const cardId = "b".repeat(32);
const win = { id: "one", outcome: "win", mode: "ranked", playerDeckId: "coral-garden", opponentDeckId: "blue-water" };
const purchase = (collection, summary, item, receiptId) => purchaseShopItem(collection, summary, [], item, receiptId);

test("existing wins and completed challenges are credited once when reopening an older collection", () => {
  const old = readCollection(JSON.stringify({ version: 1, cards: { coral: 2 }, packs: {} }));
  assert.deepEqual(old.receipts, {});
  let matches = recordLocalMatchResult([], win);
  matches = recordLocalMatchResult(matches, win);
  let summary = summarizeLocalMatches(matches);
  assert.equal(getShopWallet(old, summary, []).balance, 20);
  assert.equal(getShopWallet(old, summary, ["first-reef", "first-reef"]).balance, 50);
  matches = recordLocalMatchResult(matches, { ...win, id: "two", outcome: "loss" });
  matches = recordLocalMatchResult(matches, { ...win, id: "three", outcome: "draw" });
  summary = summarizeLocalMatches(matches);
  assert.equal(getShopWallet(old, summary, []).balance, 80);
  matches = recordLocalMatchResult(matches, { ...win, id: "four" });
  matches = recordLocalMatchResult(matches, { ...win, id: "five" });
  assert.equal(getShopWallet(old, summarizeLocalMatches(matches), []).balance, 220);
});

test("pack and singles charge atomically, restore their original prices and retry without charging again", () => {
  const summary = { wins: 2, rankedWins: 0, played: 3 };
  const initial = createCollection([{ cardId: "great-white", quantity: 1 }]);
  assert.equal(getShopWallet(initial, summary, []).balance, 100);
  const boughtPack = purchase(initial, summary, "discovery-pack", packId);
  assert.equal(getShopWallet(boughtPack, summary, []).balance, 60);
  assert.deepEqual(initial.receipts, {});
  assert.deepEqual(initial.packs, {});
  assert.equal(boughtPack.packs[`shop:${packId}`].cardIds, null);
  const boughtCard = purchase(boughtPack, summary, "great-white", cardId);
  assert.equal(boughtCard.cards["great-white"], 2);
  const restored = readCollection(JSON.stringify(boughtCard));
  assert.equal(getShopWallet(restored, summary, []).balance, 0);
  assert.equal(purchase(restored, summary, "great-white", cardId), restored);
  assert.equal(purchase(restored, summary, "discovery-pack", packId), restored);
  assert.throws(() => purchase(restored, summary, "manta-ray", cardId), /different item/);
  assert.throws(() => purchase(restored, summary, "manta-ray", "c".repeat(32)), /40 more credits/);
  const opened = openPack(restored, `shop:${packId}`, ["a","b","c"], () => 0);
  assert.deepEqual(opened.packs[`shop:${packId}`].cardIds, ["a","b","c"]);
  assert.equal(getShopWallet(opened, summary, []).balance, 0);
  const historical = { ...restored, receipts: { [packId]: { itemId: "retired-pack", price: 15 } } };
  assert.equal(getShopWallet(readCollection(JSON.stringify(historical)), summary, []).spent, 15);
});

test("invalid receipts, unknown products and an empty wallet cannot modify inventory", () => {
  const collection = createCollection();
  const summary = summarizeLocalMatches([]);
  assert.throws(() => purchase(collection, summary, "fake", cardId), /unavailable/);
  assert.throws(() => purchase(collection, summary, "great-white", "__proto__"), /identified/);
  assert.throws(() => purchase(collection, summary, "discovery-pack", packId), /40 more credits/);
  for (const receipts of [null, [], { [packId]: { itemId: "manta-ray", price: -10 } }, { retry: { itemId: "manta-ray", price: 10 } }]) {
    assert.throws(() => readCollection(JSON.stringify({ ...collection, receipts })), /purchases/);
  }
  assert.deepEqual(collection.cards, {});
  assert.deepEqual(collection.receipts, {});
});
