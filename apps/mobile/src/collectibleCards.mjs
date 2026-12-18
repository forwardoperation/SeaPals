import catalog from "./card-catalog.json" with { type: "json" };

// Shared Conditions stay in the match engine and in previously opened pack records.
export const conditionIds = new Set(catalog.filter(card => card.type === "Condition").map(card => card.id));
export const collectibleCards = catalog.filter(card => !conditionIds.has(card.id));

export function visiblePackCards(pack) {
  return pack.cardIds.filter(id => !conditionIds.has(id));
}
