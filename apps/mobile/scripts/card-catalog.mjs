// The server and Node save parser cannot import the bundler-only card index.
import { createJiti } from "jiti";
import { readFileSync, writeFileSync } from "node:fs";
import { buildEditorLibrary } from "../src/customDecks.mjs";
import { RARITY_ORDER } from "../../../src/lib/setListData.mjs";

const load = createJiti(import.meta.url, { fsCache: false });
const { allCards } = load("../../../src/data/cards/index.js");
const cards = buildEditorLibrary(allCards, load("../../../src/data/gallery-set-list.json"), load("../../../src/data/gallery-images.json"));
const variant = { "fairy-parrotfish": "Fairy Parrotfish", "spectacled-parrotfish": "Spectacled Parrotfish", "bluefin-tuna-juvenile": "Bluefin Tuna · Juvenile" };
const rows = cards.map(({ card, title, type, printings, set }) => {
  const rarity = RARITY_ORDER.findLast(r => printings.some(p => p.rarity === r)) ?? "Common";
  return { id: card.id, title: variant[card.id] ?? title, type, rarity, set };
});
const file = new URL("../src/card-catalog.json", import.meta.url);
const json = "[\n" + rows.map(row => "  " + JSON.stringify(row)).join(",\n") + "\n]\n";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== json) throw Error("Run node apps/mobile/scripts/card-catalog.mjs to update the shop.");
} else writeFileSync(file, json);
