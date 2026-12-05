import { ADVENTURE_DECK_RULES, normalizeAdventureDeckName, validateAdventureDeck } from "../../../src/app/adventure/adventureDecks.mjs";
import { createBuildDeckSnapshot } from "../../../src/app/simulator/standaloneDeck.mjs";
import { RARITY_ORDER } from "../../../src/lib/setListData.mjs";
import { getGalleryImageSrc } from "../../../src/lib/cardImages.mjs";

export const CUSTOM_DECKS_KEY = "searealm.custom-decks.v1";
const typeLabels = {
  apex: "Apex", baitball: "Baitball", condition: "Condition", coral: "Coral", fish: "Fish",
  "filter-feeder": "Filter feeder", habitat: "Habitat", invertebrate: "Invertebrate", predator: "Predator", support: "Support",
};
const byName = (a, b) => a.title.localeCompare(b.title, "en", { numeric: true }) || a.card.id.localeCompare(b.card.id);

export function deckCounts(entries) {
  return Object.fromEntries(entries.map(({ cardId, quantity }) => [cardId, quantity]));
}

function positiveOwnedCounts(owned) {
  return Object.fromEntries(Object.entries(owned).filter(([, quantity]) => quantity > 0));
}

export function validateCustomDeck(deck, ownedCounts, cardCatalog) {
  return validateAdventureDeck({ cards: deckCounts(deck.cards) }, positiveOwnedCounts(ownedCounts), cardCatalog);
}

export function customDeckSnapshot(deck, ownedCounts, cardCatalog, simulatorDeckId = deck.id) {
  return createBuildDeckSnapshot({ id: simulatorDeckId, name: deck.name, cards: deckCounts(deck.cards) }, positiveOwnedCounts(ownedCounts), cardCatalog);
}

function normalizeSavedDeck(deck) {
  if (!deck || !/^custom-[a-z0-9-]+$/.test(deck.id) || !Array.isArray(deck.cards)) {
    throw new Error("This custom deck could not be read.");
  }
  const seen = new Set();
  for (const { cardId, quantity } of deck.cards) {
    if (typeof cardId !== "string" || !/^[a-z0-9_-]+$/.test(cardId) || seen.has(cardId)
        || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > ADVENTURE_DECK_RULES.maxCopiesPerCard) {
      throw new Error("This custom deck contains an invalid card entry.");
    }
    seen.add(cardId);
  }
  return { id: deck.id, name: normalizeAdventureDeckName(deck.name), cards: deck.cards, custom: true };
}

export function readCustomDecks(storage, templates = []) {
  const raw = storage.getItem(CUSTOM_DECKS_KEY);
  const decks = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(decks) || new Set(decks.map((deck) => deck.id)).size !== decks.length) {
    throw new Error("Your saved custom decks could not be read.");
  }
  const saved = decks.map(normalizeSavedDeck);
  if (templates.length && !storage.getItem("searealm.workshop-import.v1")) {
    for (const template of templates) {
      const legacy = storage.getItem(`searealm.workshop.v1.${template.id}`);
      const id = `custom-workshop-${template.id}`;
      if (!legacy || saved.some((deck) => deck.id === id)) continue;
      try {
        const draft = JSON.parse(legacy);
        if (draft?.baseId !== template.id || !draft.cards || typeof draft.cards !== "object" || Array.isArray(draft.cards)) continue;
        const cards = Object.entries(draft.cards).map(([cardId, quantity]) => ({ cardId, quantity }));
        saved.push(normalizeSavedDeck({ id, name: `${template.name} · Workshop`, cards }));
      } catch { /* Preserve unreadable legacy data in its original key. */ }
    }
    if (saved.length !== decks.length) storage.setItem(CUSTOM_DECKS_KEY, JSON.stringify(saved));
    storage.setItem("searealm.workshop-import.v1", "1");
  }
  return saved;
}

export function saveCustomDeck(storage, deck) {
  const saved = normalizeSavedDeck(deck);
  const decks = readCustomDecks(storage);
  const index = decks.findIndex(({id}) => id === saved.id);
  if (index < 0) decks.push(saved);
  else decks[index] = saved;
  storage.setItem(CUSTOM_DECKS_KEY, JSON.stringify(decks));
  return saved;
}

export function buildEditorLibrary(cards, setList, manifest) {
  const prints = new Map(setList.sets.flatMap((set) => set.cards.map((entry) => [entry.cardId, { entry, set }])));
  const artById = new Map(manifest.cards.map((art) => [art.cardId, art]));
  const artByPath = new Map(manifest.cards.filter((art) => art.src).map((art) => [art.src, art]));
  return cards.map((card) => {
    // Old saves can refer to a gameplay alias that uses another card's Figma export.
    const art = artById.get(card.id) ?? artByPath.get(card.image?.split("?")[0]);
    const printed = prints.get(card.id) ?? prints.get(art?.cardId);
    const set = printed?.set ?? setList.sets.find((entry) => entry.zone === art?.zone);
    const type = typeLabels[printed?.entry.category ?? card.subtype] ?? typeLabels[card.category] ?? card.kind;
    const stage = printed?.entry.stageLabel;
    const title = stage ? `${card.name} · ${stage}` : card.name;
    return {
      card, title, type, set: set?.title ?? "", setIndex: set ? setList.sets.indexOf(set) : setList.sets.length,
      printings: printed?.entry.printings ?? [], totalPrintings: set?.totalPrintings,
      image: art?.nodeId ? getGalleryImageSrc(art) : null,
    };
  });
}

export function filterEditorLibrary(library, owned, filters) {
  const { scope = "owned", type = "", set = "", rarity = "", sort = "name-asc", query = "" } = filters;
  const term = query.trim().toLocaleLowerCase();
  const rows = [];
  for (const item of library) {
    if (scope === "owned" && !owned[item.card.id]) continue;
    if (type && type !== item.type && !(type === "Creature" && item.card.kind === "creature")) continue;
    if (set && set !== item.set) continue;
    const matches = item.printings.filter((print) => !rarity || rarity === print.rarity);
    if (rarity && !matches.length) continue;
    if (term && !item.title.toLocaleLowerCase().includes(term)) continue;
    // Inventory is keyed by playable card, even when the set has multiple printings.
    // Show the printing that matched the filter and use its printed metadata for sorting.
    const ordered = matches.sort((a, b) => {
      const diff = RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity);
      if (sort === "rarity-asc" && diff) return diff;
      if (sort === "rarity-desc" && diff) return -diff;
      return a.number - b.number;
    });
    rows.push({ ...item, printing: ordered[0] });
  }
  return rows.sort((a, b) => {
    if (sort === "name-asc") return byName(a, b);
    if (sort === "name-desc") return -byName(a, b);
    if (!a.printing || !b.printing) return Number(Boolean(b.printing)) - Number(Boolean(a.printing)) || byName(a, b);
    if (sort === "number") return a.setIndex - b.setIndex || a.printing.number - b.printing.number || byName(a, b);
    const diff = RARITY_ORDER.indexOf(a.printing.rarity) - RARITY_ORDER.indexOf(b.printing.rarity);
    return (sort === "rarity-desc" ? -diff : diff) || byName(a, b);
  });
}
