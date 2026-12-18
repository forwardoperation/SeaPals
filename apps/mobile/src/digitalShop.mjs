import { ADVENTURE_DECK_RULES } from "../../../src/app/adventure/adventureDecks.mjs";
import catalog from "./card-catalog.json" with { type: "json" };
import { collectibleCards } from "./collectibleCards.mjs";
import { summarizeLocalMatches } from "./localMatches.mjs";

// Target pace is one finished game per ten minutes. No idle timer or win requirement.
export const MATCH_CREDITS = 20;
export const PRICE_TIERS = {
  Common: { price: 20, suggestedCents: 29 },
  Uncommon: { price: 90, suggestedCents: 149 },
  Rare: { price: 360, suggestedCents: 499 },
  "Holo Rare": { price: 1200, suggestedCents: 999 },
};

// Great White is the one fish with an explicit price above the normal cap.
const featured = new Set(["colossal-squid", "blue-whale", "great-white"]);
const filterFeederPrices = { Common: 600, Uncommon: 600, Rare: 800, "Holo Rare": 1000 };
// The printed type can be Apex or Predator even when the creature is a fish.
const otherHoloFish = new Set([
  "tiger-shark", "hammerhead", "bull-shark", "shortfin-mako-shark", "greenland-shark",
  "goliath-grouper", "goblin-shark",
]);

function creditPrice(id, type, rarity) {
  if (featured.has(id)) return 1500;
  if (type === "Filter feeder") return filterFeederPrices[rarity];
  const base = PRICE_TIERS[rarity].price;
  if (type === "Coral") return Math.min(base, 600);
  if (type === "Fish" || otherHoloFish.has(id)) return Math.min(base, 1000);
  return base;
}

export const SHOP_ITEMS = collectibleCards.map(({ id, title, type, rarity, set }) => ({
  id, cardId: id, label: title, type, rarity, set,
  price: creditPrice(id, type, rarity), suggestedCents: PRICE_TIERS[rarity].suggestedCents,
  productId: "com.searealm.simulator.card." + id,
})).sort((a, b) => a.label.localeCompare(b.label, "en"));
export const SHOP_BY_ID = new Map(SHOP_ITEMS.map(item => [item.id, item]));
export function hasEnoughCopies(item, cards) {
  return (cards[item.cardId] ?? 0) >= ADVENTURE_DECK_RULES.maxCopiesPerCard;
}

// Only restore old charges at the price actually paid, including retired Conditions.
const beta10Prices = new Map(catalog.map(({ id, rarity }) => [id, PRICE_TIERS[rarity].price]));
const oldPrices = new Map([["discovery-pack", 40], ["french-angelfish", 20], ["manta-ray", 40], ["great-white", 60]]);
export function readableByBeta10({ itemId, price }) {
  return Number.isSafeInteger(price) && (beta10Prices.get(itemId) === price || oldPrices.get(itemId) === price);
}

export function validReceipt(receipt) {
  return readableByBeta10(receipt) || (Number.isSafeInteger(receipt.price) && SHOP_BY_ID.get(receipt.itemId)?.price === receipt.price);
}

// Match results already have unique IDs. Using the saved results and lesson
// completions as the source of earnings also credits players' existing saves.
export function getShopWallet(collection, matchSummary, completedLessonIds) {
  const challenges = [
    { id: "lesson", label: "Complete a guided lesson", current: Math.min(1, completedLessonIds.length), target: 1, reward: 30, route: "learn" },
    { id: "matches", label: "Finish three matches", current: Math.min(3, matchSummary.played), target: 3, reward: 60, route: "home" },
    { id: "wins", label: "Win three matches", current: Math.min(3, matchSummary.wins), target: 3, reward: 100, route: "home" },
  ];
  const challengeCredits = challenges.reduce((sum, challenge) => sum + (challenge.current === challenge.target ? challenge.reward : 0), 0);
  const earned = matchSummary.played * MATCH_CREDITS + challengeCredits;
  const spent = Object.values(collection.receipts ?? {}).reduce((sum, receipt) => sum + receipt.price, 0);
  return { balance: earned - spent, earned, spent, challenges };
}

// Compare the ledger immediately before and after this particular match.
// Reopening an older result still shows its original rewards.
export function getMatchRewards(matches, id) {
  const index = matches.findIndex((match) => match.id === id);
  if (index < 0) return null;
  const before = summarizeLocalMatches(matches.slice(0, index));
  const after = summarizeLocalMatches(matches.slice(0, index + 1));
  const previous = getShopWallet({}, before, []);
  const current = getShopWallet({}, after, []);
  const challenges = current.challenges.filter((challenge, i) =>
    challenge.current === challenge.target && previous.challenges[i].current < challenge.target);
  return {
    credits: current.earned - previous.earned,
    challenges,
    rank: null, pack: true,
  };
}

export function newShopPurchaseId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, "0")).join("");
}

export function purchaseShopItem(collection, matchSummary, completedLessonIds, itemId, purchaseId, verifiedCopies = 0) {
  if (!/^[a-f0-9]{32}$/.test(purchaseId)) throw new Error("This purchase could not be identified.");
  const item = SHOP_BY_ID.get(itemId);
  if (!item) throw new Error("This item is unavailable.");
  const previous = collection.receipts?.[purchaseId];
  if (previous) {
    if (previous.itemId !== itemId) throw new Error("This purchase was already used for a different item.");
    return collection;
  }
  if (hasEnoughCopies(item, { [item.cardId]: (collection.cards[item.cardId] ?? 0) + verifiedCopies })) {
    throw new Error("You already have every copy you can use.");
  }
  const { balance } = getShopWallet(collection, matchSummary, completedLessonIds);
  if (balance < item.price) throw new Error(`You need ${item.price - balance} more credits.`);

  const quantity = (collection.cards[item.cardId] ?? 0) + 1;
  if (!Number.isSafeInteger(quantity)) throw new Error("Your collection is full.");
  const next = { ...collection, cards: { ...collection.cards, [item.cardId]: quantity } };
  // One collection write persists the content AND its cost. Record the price
  // charged so a later catalog change cannot reprice an earlier purchase.
  return { ...next, receipts: { ...collection.receipts, [purchaseId]: { itemId, price: item.price } } };
}
