import { conditionIds } from "./collectibleCards.mjs";
import { LEGACY_STARTER, STARTERS, deckGoal, neededForDecks } from "./progression.mjs";

export const COLLECTION_KEY = "searealm.collection.v1";
export const CARDS_PER_PACK = 9;

export function createCollection(starterCards = [], starterId = starterCards.length ? LEGACY_STARTER : null) {
  return {
    version: 1, starterId,
    cards: Object.fromEntries(starterCards.map(({ cardId, quantity }) => [cardId, quantity])),
    packs: {},
    receipts: {},
  };
}

export function chooseStarter(collection, id) {
  const choice = STARTERS.find(entry => entry.id === id);
  if (!choice || collection.starterId) throw new Error("Choose one starting deck.");
  return grantPack(createCollection(choice.deck.cards, id), "welcome", "Welcome to SeaRealm");
}

export function readCollection(raw, starterCards) {
  if (raw == null) return createCollection(starterCards);
  const value = JSON.parse(raw);
  // Every save predating starter selection received Coral Garden automatically.
  if (value && typeof value === "object" && value.starterId === undefined) value.starterId = LEGACY_STARTER;
  if (!value || (value.starterId !== null && !STARTERS.some(entry => entry.id === value.starterId)) || value.version !== 1 || !value.cards || !value.packs
      || typeof value.cards !== "object" || Array.isArray(value.cards)
      || typeof value.packs !== "object" || Array.isArray(value.packs)
      || Object.values(value.cards).some((n) => !Number.isSafeInteger(n) || n < 0)
      || Object.values(value.packs).some((pack) => !pack || typeof pack.label !== "string"
        || (pack.cardIds !== null && (!Array.isArray(pack.cardIds) || ![3, CARDS_PER_PACK].includes(pack.cardIds.length)
          || pack.cardIds.some((id) => typeof id !== "string"))))) {
    throw new Error("Your collection could not be read. Your saved data has been kept.");
  }
  // Collections saved before the digital shop have no purchases.
  if (value.receipts === undefined) return { ...value, receipts: {} };
  if (!value.receipts || typeof value.receipts !== "object" || Array.isArray(value.receipts)
      || Object.entries(value.receipts).some(([id, receipt]) => !/^[a-f0-9]{32}$/.test(id)
        || typeof receipt?.itemId !== "string" || !receipt.itemId
        || !Number.isSafeInteger(receipt.price) || receipt.price <= 0)) {
    throw new Error("Your shop purchases could not be read. Your saved data has been kept.");
  }
  return value;
}

// Free, device-local rewards only. This save is deliberately NOT a purchase
// entitlement and must never be imported as paid ownership by a future server.
export function grantPack(collection, rewardId, label) {
  if (!rewardId || typeof rewardId !== "string" || Object.hasOwn(collection.packs, rewardId)) return collection;
  return { ...collection, packs: { ...collection.packs, [rewardId]: { label, cardIds: null } } };
}

export function openPack(collection, rewardId, eligibleCardIds, random, owned = collection.cards, goalId) {
  const pack = collection.packs[rewardId];
  if (!pack) throw new Error("This pack has not been earned yet.");
  if (pack.cardIds) return collection;
  const remaining = [...new Set(eligibleCardIds)].filter(id => !conditionIds.has(id));
  if (remaining.length < CARDS_PER_PACK) throw new Error("This pack does not have enough cards.");
  const choose = (pool) => {
    const roll = random();
    if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new Error("The pack could not be opened. Please try again.");
    return pool[Math.floor(roll * pool.length)];
  };
  const cardIds = [];
  const unowned = remaining.filter((id) => !(owned[id] > 0));
  if (unowned.length) cardIds.push(choose(unowned));
  // Help one deck at a time. Spare slots can advance other templates.
  const goal = deckGoal(owned, goalId);
  const wanted = new Set(goal?.missing.map(entry => entry.cardId));
  const useful = remaining.filter(id => !cardIds.includes(id) && neededForDecks(id, owned));
  for (let slot = 0; slot < 4 && useful.length; slot++) {
    const focused = useful.filter(id => wanted.has(id));
    const id = choose(focused.length ? focused : useful);
    cardIds.push(id);
    useful.splice(useful.indexOf(id), 1);
  }
  while (cardIds.length < CARDS_PER_PACK) cardIds.push(choose(remaining.filter((id) => !cardIds.includes(id))));
  const cards = { ...collection.cards };
  for (const id of cardIds) {
    const count = (cards[id] ?? 0) + 1;
    if (!Number.isSafeInteger(count)) throw new Error("This collection is full.");
    cards[id] = count;
  }
  return { ...collection, cards, packs: { ...collection.packs, [rewardId]: { ...pack, cardIds } } };
}

export function deviceRandom() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
}
