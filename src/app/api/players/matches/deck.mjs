import { deckProgress, withCardUnlocks } from "../../../../../apps/mobile/src/progression.mjs";
import { createBuildDeckSnapshot } from "../../../simulator/standaloneDeck.mjs";
import { matchError } from "./handler.mjs";

export async function resolveFriendDeck(actor, id, db, starters, catalog) {
  const starter = starters.find(deck => deck.id === id);
  const progress = await db.progress(actor);
  if (!progress?.collection) throw matchError(409, "Sync your collection before choosing a deck.");
  const collection = withCardUnlocks(progress.collection, await db.unlocked?.(actor));
  if (starter) {
    if (!deckProgress(starter, collection.cards).ready) throw matchError(409, "Collect the missing cards in Decks before playing this deck.");
    return { id: starter.id, name: starter.name, cards: starter.cards };
  }
  const saved = progress?.customDecks?.find(deck => deck.id === id);
  if (!saved) throw matchError(409, "This deck has not synced to your account yet.");
  try {
    return createBuildDeckSnapshot({ id, name: saved.name, cards: Object.fromEntries(saved.cards.map(c => [c.cardId, c.quantity])) },
      collection.cards, catalog);
  } catch { throw matchError(400, "Your deck needs 60 legal cards from your collection. Check it in Decks."); }
}
