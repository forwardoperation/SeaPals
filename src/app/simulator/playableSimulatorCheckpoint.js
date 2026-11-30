import { cardsById } from "@/data/cards";
import { getPlayableDeckById } from "@/data/decks/prebuiltDecks";
import { readSimulatorResumeCheckpoint } from "./simulatorResumeState.mjs";

export function getPlayableSimulatorCheckpoint(storage, { clearInvalid = false } = {}) {
  return readSimulatorResumeCheckpoint(storage, {
    clearInvalid,
    isKnownCardId: (id) => Boolean(cardsById[id]),
    isKnownDeckId: (id) => Boolean(getPlayableDeckById(id)),
  });
}
