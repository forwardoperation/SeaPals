import { test } from "node:test";
import assert from "node:assert/strict";
import { createCollection, readCollection } from "../src/collection.mjs";
import catalog from "../src/card-catalog.json" with { type: "json" };
import { CARD_IDS } from "../src/progression.mjs";
import { getShopWallet, purchaseShopItem, SHOP_BY_ID, SHOP_ITEMS, validReceipt } from "../src/digitalShop.mjs";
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

test("only the three featured cards cost 1,500 and fish stay within their cap", () => {
  const prices = type => SHOP_ITEMS.filter(card => card.type === type).map(card => card.price);
  assert.equal(Math.max(...prices("Coral")), 600);
  assert.equal(Math.max(...prices("Fish")), 1000);
  assert.equal(Math.min(...prices("Filter feeder")), 600);
  assert.deepEqual(SHOP_ITEMS.filter(card => card.price === 1500).map(card => card.id).sort(),
    ["blue-whale", "colossal-squid", "great-white"]);
  // Fish also occur in Predator, Apex and Filter feeder. Check all outliers.
  const nonFish = new Set(["bottlenose-dolphin", "spinner-dolphins", "sperm-whale", "killer-whale-oceanic",
    "pilot-whale-oceanic", "blue-whale", "humpback-whale", "giant-squid", "colossal-squid", "giant-phantom-jelly"]);
  for (const card of SHOP_ITEMS) {
    if (["Fish", "Apex", "Predator", "Filter feeder", "Baitball"].includes(card.type) &&
        card.id !== "great-white" && !nonFish.has(card.id)) assert.ok(card.price <= 1000, card.label);
  }
  for (const [id, cost] of Object.entries({ "ocean-sunfish": 600, "whale-shark": 800, "manta-ray": 1000,
    "brain-coral-stage-2": 600, "brain-coral-base": 20, "goliath-grouper": 1000, "giant-squid": 1200 })) {
    assert.equal(SHOP_BY_ID.get(id).price, cost, id);
  }
});

test("the credit and Apple catalogs contain exactly the collectible singles", () => {
  assert.equal(SHOP_ITEMS.length, 192);
  assert.equal(new Set(SHOP_ITEMS.map(item => item.productId)).size, 192);
  assert.deepEqual(new Set(SHOP_BY_ID.keys()), new Set(CARD_IDS));
  assert.ok(SHOP_ITEMS.every(item => item.type !== "Condition"));
  assert.ok(SHOP_ITEMS.every(item => item.cardId && item.productId.endsWith(".card." + item.cardId)));
  assert.deepEqual([...new Set(SHOP_ITEMS.map(x => x.price))].sort((a,b) => a-b), [20,90,360,600,800,1000,1200,1500]);
});

test("only actual historical prices remain valid on earlier receipts", () => {
  const old = { Common: 20, Uncommon: 90, Rare: 360, "Holo Rare": 1200 };
  for (const { id, rarity } of catalog) {
    assert.ok(validReceipt({ itemId: id, price: old[rarity] }), id);
    assert.ok(!validReceipt({ itemId: id, price: 1 }), id);
  }
  assert.ok(!validReceipt({ itemId: "great-white", price: 1000 }));
  assert.ok(!validReceipt({ itemId: "red-tide", price: 600 }));
  assert.ok(!validReceipt({ itemId: "unknown" }));
});

test("checkout charges today's credit price once and never sells random packs", () => {
  const summary = { wins: 0, played: 72 };
  const initial = createCollection();
  assert.equal(getShopWallet(initial, summary, []).balance, 1500);
  assert.throws(() => purchase(initial, { wins: 0, played: 57 }, "great-white", cardId), /300 more credits/);
  assert.throws(() => purchase(initial, summary, "discovery-pack", packId), /unavailable/);
  const bought = purchase(initial, summary, "great-white", cardId);
  assert.equal(bought.cards["great-white"], 1);
  assert.equal(bought.receipts[cardId].price, 1500);
  assert.deepEqual(initial.receipts, {});
  const restored = readCollection(JSON.stringify(bought));
  assert.equal(getShopWallet(restored, summary, []).balance, 0);
  assert.equal(purchase(restored, summary, "great-white", cardId), restored);
  assert.throws(() => purchase(restored, summary, "manta-ray", cardId), /different item/);
  assert.throws(() => purchase(restored, summary, "manta-ray", "c".repeat(32)), /1000 more credits/);
});

test("checkout will not charge for a fifth playable copy or any shared Condition", () => {
  const rich = { played: 90, wins: 0 };
  const player = createCollection([{ cardId: "great-white", quantity: 3 }, { cardId: "red-tide", quantity: 1 }]);
  assert.throws(() => purchaseShopItem(player, rich, [], "great-white", cardId, 1), /every copy/);
  for (const { id } of catalog.filter(card => card.type === "Condition")) {
    assert.throws(() => purchase(player, rich, id, cardId), /unavailable/);
  }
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
