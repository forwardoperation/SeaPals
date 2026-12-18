import { test } from "node:test";
import assert from "node:assert/strict";
import { prebuiltDecks } from "../../../src/data/decks/prebuiltDecks.js";
import { createCollection, chooseStarter, grantPack, openPack } from "../src/collection.mjs";
import { mergeProgress, normalizeProgress } from "../src/accountProgress.mjs";
import { CARD_IDS, CARD_SETS, STARTERS, deckGoal, deckProgress, collectionBadges, withCardUnlocks } from "../src/progression.mjs";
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
