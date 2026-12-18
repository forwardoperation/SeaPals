import { prebuiltDecks } from "../../../src/data/decks/prebuiltDecks.js";
import { collectibleCards as catalog } from "./collectibleCards.mjs";

export const STARTERS = [
  { id: "coral-garden", style: "Grow a reef", hint: "Build up your coral and let Cleaner Shrimp help your fish." },
  { id: "open-ocean-hunt", style: "Lead a school", hint: "Gather sardines and herring to call in a Killer Whale." },
  { id: "darkness-shroud", style: "Explore the deep", hint: "Team up deep-sea creatures and surprise your rival with Giant Squid." },
].map(choice => ({ ...choice, deck: prebuiltDecks.find(d => d.id === choice.id) }));

export const LEGACY_STARTER = "coral-garden";
export const CARD_IDS = catalog.map(card => card.id);
export const CARD_SETS = [...new Set(catalog.map(card => card.set))].map(set => ({
  name: set || "Other cards",
  route: "collection/" + (set ? set.toLowerCase().replace(/\s+/g, "-") : "other"),
  named: Boolean(set),
  ids: new Set(catalog.filter(card => card.set === set).map(card => card.id)),
})).sort((a, b) => Number(b.named) - Number(a.named));
const needed = new Map();
for (const { cards } of prebuiltDecks) for (const { cardId, quantity } of cards) {
  needed.set(cardId, Math.max(needed.get(cardId) ?? 0, quantity));
}

// A copy can be used in several decks. Count up to the required number in each.
export function deckProgress(deck, owned) {
  let filled = 0, size = 0;
  const missing = [];
  for (const { cardId, quantity } of deck.cards) {
    const have = Math.min(owned[cardId] ?? 0, quantity);
    size += quantity;
    filled += have;
    if (have < quantity) missing.push({ cardId, have, quantity, need: quantity - have });
  }
  return { filled, size, missing, ready: filled === size };
}

// A chosen goal lasts until that deck is ready. Then help finish the closest one.
export function deckGoal(owned, preferredId) {
  let closest = null;
  for (const deck of prebuiltDecks) {
    const progress = deckProgress(deck, owned);
    if (progress.ready) continue;
    if (deck.id === preferredId) return { deck, ...progress };
    if (!closest || progress.size - progress.filled < closest.size - closest.filled) closest = { deck, ...progress };
  }
  return closest;
}

export function neededForDecks(id, owned) {
  return (owned[id] ?? 0) < (needed.get(id) ?? 0);
}

export function collectionBadges(collection, lessons, matches) {
  const unique = CARD_IDS.filter(id => collection.cards[id] > 0).length;
  const ready = prebuiltDecks.filter(deck => deckProgress(deck, collection.cards).ready).length;
  const packs = Object.values(collection.packs).filter(pack => pack.cardIds).length;
  return [
    ["First Dive", "Open your first pack", "pack", packs, 1, "collect"],
    ["Reef Student", "Finish a guided lesson", "learn", lessons.length, 1, "learn"],
    ["Explorer", "Finish five matches", "compass", matches.played, 5, "casual"],
    ["School Leader", "Collect 100 different cards", "fish", unique, 100, "collection"],
    ...CARD_SETS.filter(group => group.named).map(({ name, ids, route }) => [
      name, "Collect every card in this set", "collection",
      [...ids].filter(id => collection.cards[id] > 0).length, ids.size, route,
    ]),
    ["Deck Master", "Assemble all seven decks", "decks", ready, prebuiltDecks.length, "decks"],
    ["Completionist", "Collect every card in the Card Dex", "trophy", unique, CARD_IDS.length, "collection"],
  ].map(([name, goal, icon, count, target, route]) =>
    ({ name, goal, icon, current: Math.min(count, target), target, route, earned: count >= target }));
}

// Verified cards are an overlay. Never copy them into the editable reward ledger.
export function withCardUnlocks(collection, unlocked) {
  if (!unlocked?.length) return collection;
  const cards = { ...collection.cards };
  for (const id of new Set(unlocked)) if (CARD_IDS.includes(id)) cards[id] = (cards[id] ?? 0) + 1;
  return { ...collection, cards };
}
