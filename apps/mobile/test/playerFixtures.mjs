import { chooseStarter, createCollection } from "../src/collection.mjs";
import { CARD_IDS } from "../src/progression.mjs";
import { normalizeProgress } from "../src/accountProgress.mjs";

export function startedPlayer(starter = "coral-garden") {
  return normalizeProgress({ collection: chooseStarter(createCollection(), starter),
    matches: [], lessons: { completedLessonIds: [] }, customDecks: [] });
}

// A returning player who earned four copies of each card from distinct draws.
export function completePlayer() {
  const player = startedPlayer();
  for (let i = 0; i < CARD_IDS.length * 4; i += 9) {
    const id = "earned-" + i;
    player.matches.push({ id, mode: "casual", outcome: "loss", playerDeckId: "coral-garden", opponentDeckId: "blue-water" });
    player.collection.packs["match:" + id] = {
      label: "Match", cardIds: Array.from({ length: 9 }, (_, j) => CARD_IDS[(i+j) % CARD_IDS.length]),
    };
  }
  return normalizeProgress(player);
}
