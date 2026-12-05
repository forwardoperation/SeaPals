import { createBuildDeckSnapshot } from "../../../simulator/standaloneDeck.mjs";
import { matchError } from "./handler.mjs";

export async function resolveFriendDeck(actor, id, db, starters, catalog) {
  const starter = starters.find(deck => deck.id === id);
  if (starter) return { id: starter.id, name: starter.name, cards: starter.cards };
  const progress = await db.progress(actor);
  const saved = progress?.customDecks?.find(deck => deck.id === id);
  if (!saved) throw matchError(409, "This deck has not synced to your account yet.");
  try {
    return createBuildDeckSnapshot({ id, name: saved.name, cards: Object.fromEntries(saved.cards.map(c => [c.cardId, c.quantity])) },
      progress.collection.cards, catalog);
  } catch { throw matchError(400, "Your deck needs 60 legal cards from your collection. Check it in Decks."); }
}
