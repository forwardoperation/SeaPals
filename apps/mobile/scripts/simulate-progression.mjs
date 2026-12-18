// Compare the three starters with the same repeatable sequence each run.
// Open the welcome pack, then one per match. No lessons, spending or manual goals.
import { prebuiltDecks } from "../../../src/data/decks/prebuiltDecks.js";
import { CARD_IDS, STARTERS, deckProgress } from "../src/progression.mjs";
import { createCollection, chooseStarter, grantPack, openPack } from "../src/collection.mjs";

let seed = 20261218;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}

function play(starter) {
  let collection = chooseStarter(createCollection(), starter);
  let second, dex, all;
  for (let games = 0; games < 200; games++) {
    const key = games ? "match:" + games : "welcome";
    collection = openPack(grantPack(collection, key, "Match"), key, CARD_IDS, random);
    const ready = prebuiltDecks.filter(deck => deckProgress(deck, collection.cards).ready).length;
    if (ready >= 2) second ??= games;
    if (Object.keys(collection.cards).length === CARD_IDS.length) dex ??= games;
    if (ready === prebuiltDecks.length) all ??= games;
    if (all !== undefined && dex !== undefined) return { second, all, dex };
  }
  throw new Error("Collection did not finish within 200 matches for " + starter);
}

console.log("Free matches to each goal, 100 runs per starter. Columns show the 10th, 50th and 90th percentiles.");
console.table(STARTERS.map(({ id, deck }) => {
  const runs = Array.from({ length: 100 }, () => play(id));
  function percentiles(key) {
    const counts = runs.map(run => run[key]).sort((a, b) => a - b);
    return [10, 50, 90].map(p => counts[p - 1]).join(" / ");
  }
  return { Starter: deck.name, "Second deck": percentiles("second"), "Deck Master": percentiles("all"), Completionist: percentiles("dex") };
}));
