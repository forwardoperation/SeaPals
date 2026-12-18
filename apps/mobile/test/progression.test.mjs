import { test } from "node:test";
import assert from "node:assert/strict";
import { prebuiltDecks } from "../../../src/data/decks/prebuiltDecks.js";
import { createCollection, chooseStarter, grantPack, openPack } from "../src/collection.mjs";
import { mergeProgress, normalizeProgress } from "../src/accountProgress.mjs";
import { CARD_IDS, CARD_SETS, STARTERS, deckGoal, deckProgress, collectionBadges, withCardUnlocks } from "../src/progression.mjs";
import { conditionIds, visiblePackCards } from "../src/collectibleCards.mjs";
import { startedPlayer, completePlayer } from "./playerFixtures.mjs";
import { resolveFriendDeck } from "../../../src/app/api/players/matches/deck.mjs";

test("new players start empty, can choose exactly one deck, and keep the first synced choice", () => {
  const empty = normalizeProgress({ ...startedPlayer(), collection: createCollection() });
  assert.deepEqual(empty.collection.cards, {});
  assert.deepEqual(empty.collection.packs, {});
  assert.equal(STARTERS.length, 3);
  for (const { id } of STARTERS) {
    const { collection } = startedPlayer(id);
    assert.equal(Object.values(collection.cards).reduce((a,b) => a+b), 60);
    assert.deepEqual(prebuiltDecks.filter(d => deckProgress(d, collection.cards).ready).map(d => d.id), [id]);
    assert.throws(() => chooseStarter(collection, id));
    assert.equal(mergeProgress(null, empty, startedPlayer(id)).collection.starterId, id);
  }
  assert.throws(() => chooseStarter(empty.collection, "disruption"));
  assert.deepEqual(mergeProgress(empty, startedPlayer("open-ocean-hunt"), startedPlayer("darkness-shroud")), startedPlayer("darkness-shroud"));
});

test("free packs advance the selected deck, then move to another unfinished one", () => {
  for (const { id } of STARTERS) {
    let collection = chooseStarter(createCollection(), id);
    const target = prebuiltDecks.find(deck => !STARTERS.some(choice => choice.id === deck.id));
    assert.equal(deckGoal(collection.cards, target.id).deck.id, target.id);
    let count = 0;
    while (!deckProgress(target, collection.cards).ready) {
      const key = "match:" + count++;
      assert.ok(count <= 18, "four focused draws per pack can finish a 60-card recipe");
      const before = deckProgress(target, collection.cards);
      const missing = before.missing.map(entry => entry.cardId);
      collection = openPack(grantPack(collection, key, "Match"), key, CARD_IDS, () => .37, collection.cards, target.id);
      const drawn = collection.packs[key].cardIds;
      assert.equal(new Set(drawn).size, 9);
      assert.ok(drawn.filter(cardId => missing.includes(cardId)).length >= Math.min(missing.length, 4));
    }
    assert.notEqual(deckGoal(collection.cards, target.id)?.deck.id, target.id);
    assert.equal(deckGoal(completePlayer().collection.cards, target.id), null);
  }
});

test("the Card Dex, new draws and every completion target exclude Conditions", () => {
  assert.equal(CARD_IDS.length, 192);
  assert.equal(conditionIds.size, 14);
  assert.deepEqual(new Set(CARD_SETS.flatMap(set => [...set.ids])), new Set(CARD_IDS));
  for (const id of conditionIds) assert.ok(!CARD_IDS.includes(id));
  const cards = [...conditionIds, ...CARD_IDS.slice(0, 9)];
  const player = startedPlayer();
  const draw = openPack(player.collection, "welcome", cards, () => 0);
  assert.deepEqual(new Set(draw.packs.welcome.cardIds), new Set(CARD_IDS.slice(0, 9)));
  const full = createCollection(CARD_IDS.map(cardId => ({ cardId, quantity: 1 })));
  const badges = collectionBadges(full, [], { played: 0 });
  assert.equal(badges.find(b => b.name === "Reef Set").target, 86);
  assert.equal(badges.find(b => b.name === "Completionist").target, 192);
  assert.ok(badges.find(b => b.name === "Completionist").earned);
});

test("existing pack draws and Condition receipts sync at the original cost without adding collection goals", () => {
  const player = startedPlayer();
  player.matches.push({ id: "old", mode: "casual", outcome: "loss", playerDeckId:"coral-garden", opponentDeckId:"blue-water" });
  player.collection.receipts["a".repeat(32)] = { itemId: "red-tide", price: 20 };
  player.collection.packs.welcome.cardIds = ["algae-bloom", ...CARD_IDS.slice(0, 8)];
  const saved = normalizeProgress(player);
  assert.deepEqual(normalizeProgress(saved), saved);
  assert.deepEqual(saved.collection.packs.welcome.cardIds, player.collection.packs.welcome.cardIds);
  assert.deepEqual(visiblePackCards(saved.collection.packs.welcome), CARD_IDS.slice(0, 8));
  assert.deepEqual(saved.collection.receipts, player.collection.receipts);
  const unique = CARD_IDS.filter(id => saved.collection.cards[id] > 0).length;
  assert.equal(collectionBadges(saved.collection, [], { played: 1 }).find(b => b.name === "Completionist").current, unique);
});

test("individual set badges count distinct cards independently of the entire Card Dex", () => {
  const groups = CARD_SETS.filter(group => group.named);
  assert.equal(groups.length, 3);
  for (const { name, ids } of groups) {
    const collection = createCollection([...ids].map(cardId => ({ cardId, quantity: 4 })));
    const badges = collectionBadges(collection, [], { played: 0 });
    assert.equal(badges.filter(badge => groups.some(g => g.name === badge.name) && badge.earned).length, 1);
    assert.ok(badges.find(badge => badge.name === name).earned);
    assert.equal(badges.find(badge => badge.name === "Completionist").earned, false);
  }
});

test("templates need exact quantities, allow shared copies, and count independently from unique cards", async () => {
  const player = completePlayer();
  const badges = () => collectionBadges(player.collection, [], { played: 10 });
  assert.ok(badges().filter(b => ["Completionist", "Deck Master"].includes(b.name)).every(b => b.earned));
  const deck = prebuiltDecks[1];
  const entry = deck.cards.find(c => c.quantity === 4);
  player.collection.cards[entry.cardId] = 3;
  assert.equal(deckProgress(deck, player.collection.cards).filled, 59);
  assert.equal(badges().find(b => b.name === "Deck Master").earned, false);
  assert.equal(badges().find(b => b.name === "Completionist").earned, true);
  const db = { progress: () => player };
  await assert.rejects(() => resolveFriendDeck("me", deck.id, db, prebuiltDecks, {}), /missing cards/);
  db.unlocked = () => [entry.cardId];
  assert.equal((await resolveFriendDeck("me", deck.id, db, prebuiltDecks, {})).id, deck.id);
  assert.equal(withCardUnlocks(player.collection, [entry.cardId,entry.cardId]).cards[entry.cardId], 4);
  assert.equal(player.collection.cards[entry.cardId], 3);
});

test("legacy Coral Garden, three-card packs, and old shop prices survive a sync", () => {
  const old = startedPlayer();
  delete old.collection.starterId;
  old.matches = Array.from({ length: 4 }, (_, i) => ({ id: String(i), mode:"casual", outcome:"win", playerDeckId:"coral-garden", opponentDeckId:"blue-water" }));
  old.collection.packs.welcome.cardIds = CARD_IDS.slice(0, 3);
  old.collection.receipts["a".repeat(32)] = { itemId: "discovery-pack", price: 40 };
  old.collection.receipts["b".repeat(32)] = { itemId: "great-white", price: 60 };
  const saved = normalizeProgress(old);
  assert.equal(saved.collection.starterId, "coral-garden");
  assert.equal(saved.collection.cards["great-white"], 1);
  assert.equal(saved.collection.packs.welcome.cardIds.length, 3);
  assert.equal(saved.collection.packs["shop:" + "a".repeat(32)].cardIds, null);
  assert.deepEqual(normalizeProgress(saved), saved);
});

test("every finished match has one durable nine-card reward and invented packs are rejected", () => {
  const player = startedPlayer();
  player.matches.push({ id: "fish", mode: "online", outcome: "loss", playerDeckId:"coral-garden", opponentDeckId:"blue-water" });
  const saved = normalizeProgress(player);
  saved.collection = openPack(saved.collection, "match:fish", CARD_IDS, () => .42);
  assert.equal(new Set(saved.collection.packs["match:fish"].cardIds).size, 9);
  assert.deepEqual(normalizeProgress(saved), saved);
  assert.deepEqual(mergeProgress(null,saved,saved), saved);
  saved.collection.packs["match:fake"] = saved.collection.packs["match:fish"];
  assert.throws(() => normalizeProgress(saved), /Invalid Dive Pack/);
});
