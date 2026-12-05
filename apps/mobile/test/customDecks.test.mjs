import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createJiti } from "jiti";
import { buildEditorLibrary, customDeckSnapshot, deckCounts, filterEditorLibrary, readCustomDecks, saveCustomDeck, validateCustomDeck } from "../src/customDecks.mjs";

const jiti = createJiti(import.meta.url);
const { cardsById, allCards } = await jiti.import("../../../src/data/cards/index.js");
const { prebuiltDecks } = await jiti.import("../../../src/data/decks/prebuiltDecks.js");
const json = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const library = buildEditorLibrary(allCards, json("../../../src/data/gallery-set-list.json"), json("../../../src/data/gallery-images.json"));
const starter = prebuiltDecks.find((deck) => deck.id === "coral-garden");
const owned = deckCounts(starter.cards);
function memory() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("a deck's stable ID survives renames and each player's other saved lists survive edits", () => {
  const storage = memory();
  const deck = { id: "custom-reef", name: "First reef", cards: starter.cards };
  const draft = { id: "custom-draft", name: "New deck", cards: [] };
  saveCustomDeck(storage, deck);
  saveCustomDeck(storage, draft);
  saveCustomDeck(storage, { ...deck, name: "Shallows" });
  assert.deepEqual(readCustomDecks(storage).map(({id, name}) => [id, name]), [["custom-reef", "Shallows"], ["custom-draft", "New deck"]]);
  assert.equal(validateCustomDeck(draft, owned, cardsById).isValid, false);
  assert.equal(customDeckSnapshot(deck, owned, cardsById).id, deck.id);
  assert.throws(() => customDeckSnapshot(deck, { ...owned, "manta-ray": 0 }, cardsById), /owned/);
  const illegal = { ...deck, cards: [...deck.cards, {cardId: "algae-bloom", quantity: 1}] };
  assert.throws(() => customDeckSnapshot(illegal, { ...owned, "algae-bloom": 1 }, cardsById), /Condition/);
});

test("importing workshop drafts preserves later edits, distinct authorship and ownership", () => {
  const storage = memory();
  const legacy = { ...owned, "blue-tang": 1 };
  storage.setItem("searealm.workshop.v1.coral-garden", JSON.stringify({baseId: "coral-garden", cards: legacy}));
  storage.setItem("searealm.workshop.v1.blue-water", "{");
  const [imported] = readCustomDecks(storage, prebuiltDecks);
  assert.deepEqual(deckCounts(imported.cards), legacy);
  assert.equal(validateCustomDeck(imported, owned, cardsById).isValid, false);
  saveCustomDeck(storage, { ...imported, name: "Renamed", cards: starter.cards });
  const [restored] = readCustomDecks(storage, prebuiltDecks);
  assert.equal(restored.name, "Renamed");
  assert.deepEqual(restored.cards, starter.cards);
  assert.equal(owned["blue-tang"], undefined);
});

test("library filters overlap, select the matching printing and sort grouped set numbers numerically", () => {
  const rows = (filters) => filterEditorLibrary(library, owned, { scope: "all", ...filters });
  const manta = rows({ query: "reef manta", type: "Filter feeder", set: "Reef Set", rarity: "Rare" });
  assert.deepEqual(manta.map(({card, printing}) => [card.id, printing.number]), [["manta-ray",16]]);
  assert.equal(rows({ query: "reef manta", rarity: "Holo Rare" })[0].printing.number, 1);
  assert.equal(rows({ query: "reef manta", rarity: "Uncommon" }).length, 0);
  assert.equal(rows({ scope: "owned" }).length, Object.keys(owned).length);
  assert.equal(rows({ set: "Deep Set", sort: "rarity-asc" })[0].printing.rarity, "Common");
  assert.equal(rows({ set: "Deep Set", sort: "rarity-desc" })[0].printing.rarity, "Holo Rare");
  const numbers = rows({ set: "Reef Set", sort: "number" }).filter((row) => row.printing).map((row) => row.printing.number);
  assert.deepEqual(numbers, [...numbers].sort((a,b) => a-b));
  const names = rows({sort: "name-asc"}).map((row) => row.card.id);
  assert.deepEqual(rows({sort: "name-desc"}).map((row) => row.card.id), names.reverse());
  assert.ok(library.find((entry) => entry.card.id === "manta-ray").image.includes("manta-ray"));
  assert.equal(library.find((entry) => entry.card.id === "rock-arch").image, null);
});
