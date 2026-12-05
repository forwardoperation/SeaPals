import { prebuiltDecks } from "../../../src/data/decks/prebuiltDecks.js";
import { parseSimulatorV2LessonProgress, SIMULATOR_V2_LESSON_PROGRESS_KEY, SIMULATOR_V2_LESSONS } from "../../../src/app/simulator/simulatorV2Lessons.mjs";
import { COLLECTION_KEY, createCollection, readCollection } from "./collection.mjs";
import { CUSTOM_DECKS_KEY, readCustomDecks } from "./customDecks.mjs";
import { SHOP_ITEMS, getShopWallet } from "./digitalShop.mjs";
import { LOCAL_MATCHES_KEY, readLocalMatches, summarizeLocalMatches } from "./localMatches.mjs";

const starter = prebuiltDecks.find(deck => deck.id === "coral-garden");
const packPool = new Set(prebuiltDecks.flatMap(deck => deck.cards.map(entry => entry.cardId)));
const items = new Map(SHOP_ITEMS.map(item => [item.id, item]));
const syncKeys = {
  collection: COLLECTION_KEY, matches: LOCAL_MATCHES_KEY,
  customDecks: CUSTOM_DECKS_KEY, lessons: SIMULATOR_V2_LESSON_PROGRESS_KEY,
};

export function readProgress(storage) {
  return {
    collection: readCollection(storage.getItem(COLLECTION_KEY), starter.cards),
    matches: readLocalMatches(storage.getItem(LOCAL_MATCHES_KEY)),
    customDecks: readCustomDecks(storage),
    lessons: parseSimulatorV2LessonProgress(storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY)),
  };
}

export function storeProgress(storage, progress) {
  for (const [field, key] of Object.entries(syncKeys)) storage.setItem(key, JSON.stringify(progress[field]));
}

export function mergeCachedValues(base, local, remote) {
  const asStorage = values => ({
    getItem: key => Object.hasOwn(values, key) ? values[key] : null,
    setItem: (key, value) => { values[key] = value; },
  });
  const values = { ...remote };
  for (const [key, val] of Object.entries(local)) {
    if (base ? base[key] !== val : !Object.hasOwn(remote, key)) values[key] = val;
  }
  for (const key of Object.keys(base ?? {})) if (!Object.hasOwn(local, key)) delete values[key];
  const read = input => normalizeProgress(readProgress(asStorage(input)));
  const merged = mergeProgress(base && read(base), read(local), read(remote));
  storeProgress(asStorage(values), merged);
  return { values, merged };
}

export function sameProgress(a, b) {
  // Postgres JSONB can return object keys in a different order.
  const stable = value => JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
  return stable(a) === stable(b);
}

export function normalizeProgress(value) {
  if (!value || !Array.isArray(value.matches) || !Array.isArray(value.customDecks)
    || !value.collection || !Array.isArray(value.lessons?.completedLessonIds)) throw new Error("Invalid progress.");
  const byKey = Object.fromEntries(Object.entries(syncKeys).map(([field, key]) => [key, JSON.stringify(value[field])]));
  const progress = readProgress({ getItem: key => byKey[key] ?? null });
  progress.matches = progress.matches.map(({ id, mode, outcome, playerDeckId, opponentDeckId }) => {
    if (![id, playerDeckId, opponentDeckId].every(key => /^[a-z0-9_-]{1,128}$/i.test(key))) throw new Error("Invalid match record.");
    return { id, mode, outcome, playerDeckId, opponentDeckId };
  });
  const { packs, receipts } = progress.collection;
  for (const receipt of Object.values(receipts)) {
    if (items.get(receipt.itemId)?.price !== receipt.price) throw new Error("Invalid shop receipt.");
  }
  const eligiblePacks = new Set(["welcome", ...progress.lessons.completedLessonIds.map(id => `lesson:${id}`),
    ...Object.entries(receipts).filter(([, receipt]) => !items.get(receipt.itemId).cardId).map(([id]) => `shop:${id}`)]);
  for (const [key, pack] of Object.entries(packs)) {
    if (!eligiblePacks.has(key) || pack.label.length > 160 ||
        (pack.cardIds && (new Set(pack.cardIds).size !== pack.cardIds.length || pack.cardIds.some(id => !packPool.has(id))))) {
      throw new Error("Invalid discovery pack.");
    }
  }
  // Ownership derives from the starter, unique pack draws and purchase receipts.
  // Nothing in this device-originated solo record is a paid entitlement.
  progress.collection = buildCollection(packs, receipts, progress.lessons);
  if (getShopWallet(progress.collection, summarizeLocalMatches(progress.matches), progress.lessons.completedLessonIds).balance < 0) {
    throw new Error("These purchases exceed the available credits.");
  }
  return progress;
}

function buildCollection(packs, receipts, lessons) {
  const result = createCollection(starter.cards);
  result.receipts = receipts;
  function addPack(key, label) {
    const cardIds = packs[key]?.cardIds ?? null;
    result.packs[key] = { label, cardIds };
    for (const id of cardIds ?? []) result.cards[id] = (result.cards[id] ?? 0) + 1;
  }
  addPack("welcome", "Welcome to SeaRealm");
  for (const lesson of SIMULATOR_V2_LESSONS) {
    if (lessons.completedLessonIds.includes(lesson.id)) addPack(`lesson:${lesson.id}`, lesson.title);
  }
  for (const [id, receipt] of Object.entries(receipts)) {
    const item = items.get(receipt.itemId);
    if (item.cardId) result.cards[item.cardId] = (result.cards[item.cardId] ?? 0) + 1;
    else addPack(`shop:${id}`, item.label);
  }
  return result;
}

function mergeDecks(baseDecks, localDecks, remoteDecks) {
  const decks = new Map(remoteDecks.map(deck => [deck.id, deck]));
  const base = new Map(baseDecks.map(deck => [deck.id, deck]));
  for (const deck of localDecks) {
    const remote = decks.get(deck.id);
    if (!remote || sameProgress(base.get(deck.id), remote)) decks.set(deck.id, deck);
    else if (!sameProgress(deck, remote) && !sameProgress(deck, base.get(deck.id))) {
      // Keep both edits, with a stable ID so a retry cannot make extra copies.
      const suffix = " (device copy)";
      const copy = { ...deck, name: deck.name.slice(0, 80 - suffix.length) + suffix };
      for (let i = 1; ; i++) {
        copy.id = `${deck.id.slice(0, 108)}-copy-${i}`;
        const existing = decks.get(copy.id);
        if (existing && !sameProgress(existing, copy)) continue;
        decks.set(copy.id, copy);
        break;
      }
    }
  }
  return [...decks.values()];
}

export function mergeProgress(base, local, remote) {
  if (!remote) return normalizeProgress(local);
  const matches = [...remote.matches];
  const seen = new Set(matches.map(match => match.id));
  for (const match of local.matches) if (!seen.has(match.id)) matches.push(match);
  const lessons = parseSimulatorV2LessonProgress({ version: 4, completedLessonIds:
    [...remote.lessons.completedLessonIds, ...local.lessons.completedLessonIds] });
  const receipts = { ...remote.collection.receipts };
  let remaining = getShopWallet(remote.collection, summarizeLocalMatches(matches), lessons.completedLessonIds).balance;
  for (const [id, receipt] of Object.entries(local.collection.receipts)) {
    if (Object.hasOwn(receipts, id) || receipt.price > remaining) continue;
    receipts[id] = receipt;
    remaining -= receipt.price;
  }
  const packs = { ...local.collection.packs };
  for (const [id, pack] of Object.entries(remote.collection.packs)) {
    if (pack.cardIds || !packs[id]) packs[id] = pack;
  }
  return { collection: buildCollection(packs, receipts, lessons), matches, lessons,
    customDecks: mergeDecks(base?.customDecks ?? [], local.customDecks, remote.customDecks) };
}
