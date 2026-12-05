import { cardsById } from "@/data/cards";
import { getPlayableDeckById } from "@/data/decks/prebuiltDecks";
import { readSimulatorResumeCheckpoint } from "./simulatorResumeState.mjs";
import { resolveBuildDeckSnapshot } from "./standaloneDeck.mjs";

export function getPlayableSimulatorCheckpoint(storage, { clearInvalid = false } = {}) {
  return readSimulatorResumeCheckpoint(storage, {
    clearInvalid,
    isKnownCardId: (id) => Boolean(cardsById[id]),
    isKnownDeckId: (id, session) => {
      if (getPlayableDeckById(id)) return true;
      if (!id.startsWith("custom-") || typeof session?.id !== "string" || !session.id || !["ranked", "casual"].includes(session.mode)) return false;
      // The deck can be edited or removed after the board is saved. Admit its
      // original composition only when the complete snapshot still validates.
      return Boolean(resolveBuildDeckSnapshot(session.playerDeckSnapshot, id, cardsById));
    },
  });
}
