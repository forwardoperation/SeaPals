import { grantPack } from "./collection.mjs";

export const WIN_CREDITS = 20;
export const SHOP_ITEMS = [
  { id: "discovery-pack", label: "Discovery pack", price: 40 },
  { id: "french-angelfish", label: "French Angelfish", price: 20, cardId: "french-angelfish" },
  { id: "manta-ray", label: "Reef Manta Ray", price: 40, cardId: "manta-ray" },
  { id: "great-white", label: "Great White", price: 60, cardId: "great-white" },
];

// Match results already have unique IDs. Using the saved results and lesson
// completions as the source of earnings also credits players' existing saves.
export function getShopWallet(collection, matchSummary, completedLessonIds) {
  const challenges = [
    { id: "lesson", label: "Complete a guided lesson", current: Math.min(1, completedLessonIds.length), target: 1, reward: 30, route: "learn" },
    { id: "matches", label: "Finish three matches", current: Math.min(3, matchSummary.played), target: 3, reward: 60, route: "home" },
    { id: "ranked-wins", label: "Win three Ranked matches", current: Math.min(3, matchSummary.rankedWins), target: 3, reward: 100, route: "home" },
  ];
  const challengeCredits = challenges.reduce((sum, challenge) => sum + (challenge.current === challenge.target ? challenge.reward : 0), 0);
  const earned = matchSummary.wins * WIN_CREDITS + challengeCredits;
  const spent = Object.values(collection.receipts ?? {}).reduce((sum, receipt) => sum + receipt.price, 0);
  return { balance: earned - spent, earned, spent, challenges };
}

export function newShopPurchaseId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, "0")).join("");
}

export function purchaseShopItem(collection, matchSummary, completedLessonIds, itemId, purchaseId) {
  if (!/^[a-f0-9]{32}$/.test(purchaseId)) throw new Error("This purchase could not be identified.");
  const item = SHOP_ITEMS.find(({ id }) => id === itemId);
  if (!item) throw new Error("This item is unavailable.");
  const previous = collection.receipts?.[purchaseId];
  if (previous) {
    if (previous.itemId !== itemId) throw new Error("This purchase was already used for a different item.");
    return collection;
  }
  const { balance } = getShopWallet(collection, matchSummary, completedLessonIds);
  if (balance < item.price) throw new Error(`You need ${item.price - balance} more credits.`);

  let next = collection;
  if (item.cardId) {
    const quantity = (collection.cards[item.cardId] ?? 0) + 1;
    if (!Number.isSafeInteger(quantity)) throw new Error("Your collection is full.");
    next = { ...collection, cards: { ...collection.cards, [item.cardId]: quantity } };
  } else {
    next = grantPack(collection, `shop:${purchaseId}`, item.label);
  }
  // One collection write persists the content AND its cost. Record the price
  // charged so a later catalog change cannot reprice an earlier purchase.
  return { ...next, receipts: { ...collection.receipts, [purchaseId]: { itemId, price: item.price } } };
}
