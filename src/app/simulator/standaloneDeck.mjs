import { fingerprintDeckCards, validateAdventureDeck } from "../adventure/adventureDecks.mjs";
import { resolveStoryPlayerDeckSnapshot } from "./storyDeckRuntime.mjs";

function validateCards(cards, ownedCards, cardCatalog) {
  const result = validateAdventureDeck({ cards }, ownedCards, cardCatalog);
  if (!result.isValid) throw new Error(result.errors.join(" "));
}

export function createBuildDeckSnapshot({ id, name, cards }, ownedCards, cardCatalog) {
  validateCards(cards, ownedCards, cardCatalog);
  return resolveStoryPlayerDeckSnapshot({
    id, name, fingerprint: fingerprintDeckCards(cards),
    cards: Object.entries(cards).map(([cardId, quantity]) => ({ cardId, quantity })),
  }, cardCatalog, id);
}

// Resume and rematch use the exact deck admitted at match start, even if the
// player has since edited their draft or changed their selected starter.
export function resolveBuildDeckSnapshot(value, expectedDeckId, cardCatalog) {
  const snapshot = resolveStoryPlayerDeckSnapshot(value, cardCatalog, expectedDeckId);
  const cards = Object.fromEntries(snapshot.cards.map(({ cardId, quantity }) => [cardId, quantity]));
  validateCards(cards, cards, cardCatalog);
  return snapshot;
}
