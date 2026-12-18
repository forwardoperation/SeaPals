import { test } from "node:test";
import assert from "node:assert/strict";
import { createCollection, readCollection } from "../src/collection.mjs";
import { getShopWallet, purchaseShopItem, SHOP_ITEMS } from "../src/digitalShop.mjs";
import { recordLocalMatchResult, summarizeLocalMatches } from "../src/localMatches.mjs";

const packId = "a".repeat(32);
const cardId = "b".repeat(32);
const win = { id: "one", outcome: "win", mode: "casual", playerDeckId: "coral-garden", opponentDeckId: "blue-water" };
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
  assert.equal(getShopWallet(old, summary, []).balance, 120);
  matches = recordLocalMatchResult(matches, { ...win, id: "four" });
  matches = recordLocalMatchResult(matches, { ...win, id: "five" });
  assert.equal(getShopWallet(old, summarizeLocalMatches(matches), []).balance, 260);
});

test("all 206 cards are available as singles and no paid or credit product is random", () => {
  assert.equal(SHOP_ITEMS.length, 206);
  assert.equal(new Set(SHOP_ITEMS.map(item => item.productId)).size, 206);
  assert.ok(SHOP_ITEMS.every(item => item.cardId && item.productId.endsWith(".card." + item.cardId)));
  assert.deepEqual([...new Set(SHOP_ITEMS.map(x => x.price))].sort((a,b) => a-b), [20,90,360,1200]);
  const summary = { wins: 0, played: 57 };
  const initial = createCollection();
  assert.equal(getShopWallet(initial, summary, []).balance, 1200);
  assert.throws(() => purchase(initial, summary, "discovery-pack", packId), /unavailable/);
  const bought = purchase(initial, summary, "great-white", cardId);
  assert.equal(bought.cards["great-white"], 1);
  assert.deepEqual(initial.receipts, {});
  const restored = readCollection(JSON.stringify(bought));
  assert.equal(getShopWallet(restored, summary, []).balance, 0);
  assert.equal(purchase(restored, summary, "great-white", cardId), restored);
  assert.throws(() => purchase(restored, summary, "manta-ray", cardId), /different item/);
  assert.throws(() => purchase(restored, summary, "manta-ray", "c".repeat(32)), /1200 more credits/);
});

test("checkout will not charge for a fifth playable copy or duplicate shared Condition", () => {
  const rich = { played: 90, wins: 0 };
  const player = createCollection([{ cardId: "great-white", quantity: 3 }, { cardId: "red-tide", quantity: 1 }]);
  assert.throws(() => purchaseShopItem(player, rich, [], "great-white", cardId, 1), /every copy/);
  assert.throws(() => purchase(player, rich, "red-tide", cardId), /every copy/);
  const final = purchase(player, rich, "great-white", cardId);
  assert.equal(purchase(final, rich, "great-white", cardId), final);
  assert.throws(() => purchase(final, rich, "great-white", packId), /every copy/);
});

test("invalid receipts, unknown products and an empty wallet cannot modify inventory", () => {
  const collection = createCollection();
  const summary = summarizeLocalMatches([]);
  assert.throws(() => purchase(collection, summary, "fake", cardId), /unavailable/);
  assert.throws(() => purchase(collection, summary, "great-white", "__proto__"), /identified/);
  assert.throws(() => purchase(collection, summary, "discovery-pack", packId), /unavailable/);
  for (const receipts of [null, [], { [packId]: { itemId: "manta-ray", price: -10 } }, { retry: { itemId: "manta-ray", price: 10 } }]) {
    assert.throws(() => readCollection(JSON.stringify({ ...collection, receipts })), /purchases/);
  }
  assert.deepEqual(collection.cards, {});
  assert.deepEqual(collection.receipts, {});
});
