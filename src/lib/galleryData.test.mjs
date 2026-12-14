import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createJiti } from "jiti";
import { buildGalleryData, getGalleryArtProgress } from "./galleryData.mjs";

const master = JSON.parse(readFileSync(new URL("../data/gallery-set-list.json", import.meta.url)));
const images = JSON.parse(readFileSync(new URL("../data/gallery-images.json", import.meta.url)));
const { allCards } = await createJiti(import.meta.url).import("../data/cards/index.js");
const gallery = buildGalleryData(master, images, allCards);
const cards = gallery.flatMap((set) => set.images);
const byId = new Map(cards.map((card) => [card.cardId, card]));

test("gallery follows all 228 master printings, combining finishes into 193 cards and stages", () => {
  assert.deepEqual(gallery.map((set) => [set.zone, set.images.length]), [
    ["reef", 87], ["ocean", 59], ["deep", 47],
  ]);
  assert.equal(cards.length, 193);
  assert.equal(byId.size, 193);
  assert.equal(cards.reduce((total, card) => total + card.printings.length, 0), 228);
  assert.equal(cards.filter((card) => !card.hasImage).length, 12);
  for (const set of gallery) {
    assert.deepEqual(
      new Set(set.groups.flatMap((group) => group.images.map((card) => card.cardId))),
      new Set(set.images.map((card) => card.cardId))
    );
  }
  assert.deepEqual(byId.get("great-white").printings, [
    { number: 2, rarity: "Holo Rare" }, { number: 17, rarity: "Rare" },
  ]);
});

test("retired placeholders and off-list previews cannot leak from the playable catalog", () => {
  for (const id of ["rock-arch", "drop-off", "ship-wreck", "marine-sanctuary",
    "boxfish", "twinspot-butterflyfish", "winter-flounder", "white-grunt",
    "clear-water", "whirlpool", "super-whirlpool", "coral-heal", "explorer-jordan"]) {
    assert.ok(!byId.has(id), id);
  }
  assert.equal(byId.get("longhorn-cowfish").name, "Longhorn Cowfish");
  assert.equal(byId.get("spotfin-butterflyfish").name, "Spotfin Butterflyfish");
  assert.equal(byId.get("manta-ray").name, "Reef Manta Ray");
  assert.equal(byId.get("manta-ray").card.name, "Reef Manta Ray");
  assert.equal(byId.get("ocean-jake").hasImage, true);
  assert.equal(byId.get("ocean-jake").prerelease, false);
  assert.match(byId.get("ocean-jake").src, /ocean-jake\.png\?v=[a-f0-9]{12}$/);
});

test("support and Bluefin Tuna rarities follow the revised Figma cards", () => {
  for (const [cardId, name] of [
    ["capt-dani", "Whale Watcher Dani"],
    ["deep-sea-fishing", "Deep Sea Fishing Rod"],
    ["robotic-survey", "Side-Scan Survey"],
    ["poison-heal", "Poison Heal"],
    ["fishing", "Fishing Rod"],
  ]) {
    assert.equal(byId.get(cardId).name, name);
    assert.equal(byId.get(cardId).card.name, name);
  }
  for (const [cardId, number, rarity] of [
    ["capt-dani", 54, "Rare"],
    ["spearfishing", 85, "Uncommon"],
    ["robotic-survey", 88, "Uncommon"],
    ["poison-heal", 90, "Uncommon"],
    ["bluefin-tuna", 14, "Rare"],
  ]) {
    assert.deepEqual(byId.get(cardId).printings, [{ number, rarity }]);
  }
  const manta = byId.get("oceanic-manta-ray");
  assert.equal(manta.card.schoolDensity, 170);
  assert.equal(manta.card.cost.rp, 8);
  assert.deepEqual(manta.printings, [
    { number: 2, rarity: "Holo Rare" }, { number: 8, rarity: "Rare" },
  ]);
});

test("master set placement and baitball stages override catalog classifications", () => {
  for (const id of ["sperm-whale", "pilot-whale-oceanic", "rov-lights"]) {
    assert.equal(byId.get(id).zone, "deep", id);
  }
  assert.equal(byId.get("cast-net").zone, "ocean");
  const baitballs = gallery.find((set) => set.zone === "ocean").groups.find((group) => group.slug === "ocean-baitballs");
  assert.equal(baitballs.images.length, 15);
  assert.equal(byId.get("sardine-ball-stage1").name, "Sardine School");
  assert.equal(byId.get("sardine-ball-stage1").stageLabel, "Stage 1");
});

test("Prerelease cards are excluded from completed counts but remain in set totals", () => {
  const progress = getGalleryArtProgress(gallery);
  assert.equal(cards.filter((card) => card.prerelease).length, 97);
  assert.equal(progress.totalCards, 193);
  assert.equal(progress.completedCards, 84);
  assert.equal(progress.overallPercent, 44);
  assert.deepEqual(progress.categoryStats.map((set) => [set.zone, set.complete]), [
    ["reef", 72], ["ocean", 9], ["deep", 3],
  ]);
  assert.equal(byId.get("nurse-shark").prerelease, true);
  for (const id of ["humpback-whale", "ocean-sunfish", "basking-shark", "oysters", "octopus", "giant-triton", "coral-gardener", "fishing", "robotic-survey", "spearfishing", "recovery"]) {
    assert.equal(byId.get(id).prerelease, false, id);
  }
  assert.equal(byId.get("colossal-squid").prerelease, false);
  assert.equal(byId.get("thresher-shark").prerelease, false);
  assert.equal(byId.get("open-ocean").prerelease, true);
  assert.equal(byId.get("abyss").prerelease, true);
  for (const id of ["restocking", "scientist-jes", "capt-dani", "dr-evans",
    "leather-starfish", "green-sea-turtle"]) {
    assert.equal(byId.get(id).hasImage, true, id);
    assert.equal(byId.get(id).prerelease, true, id);
  }
  assert.equal(byId.get("coral-reef").prerelease, false);
  assert.equal(byId.get("rov-lights").prerelease, false);
  const marked = gallery.map((set) => ({ ...set, images: set.images.map((card) => ({ ...card, prerelease: true })) }));
  assert.equal(getGalleryArtProgress(marked).completedCards, 0);
  assert.equal(getGalleryArtProgress(marked).totalCards, 193);
});

test("updated artwork changes the gallery URL without increasing image resolution", () => {
  const current = byId.get("great-white");
  assert.match(current.src, /great-white\.png\?v=[a-f0-9]{12}$/);
  const updated = { ...images, cards: images.cards.map((image) => image.cardId === "great-white" ? { ...image, contentHash: "0123456789ab" } : image) };
  const next = buildGalleryData(master, updated, allCards).flatMap((set) => set.images).find((card) => card.cardId === "great-white");
  assert.notEqual(next.src, current.src);
  assert.deepEqual([next.width, next.height], [375, 525]);
});
