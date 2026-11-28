import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  applyUnfinishedArtworkPolicy,
  buildSourceMap,
  parseProducts,
  selectProductArtwork,
  validateFlyerSource,
  figmaImageRoutes,
} from "../../../scripts/manufacturing/sync-figma.mjs";
import { conditionOutputMapping } from "./sourceGeometry.mjs";
import { PROMO_ARTWORK, PROMO_INSERT_VERSION, validatePromoFrame } from "./promoArtwork.mjs";
import { promoPrintService } from "./promoPrintService.mjs";
import { validatePromoPrintJob } from "../../../scripts/manufacturing/promo-print.mjs";
import { contentHash, generateBooster } from "./boosters.mjs";
import { requireOrderArtwork, validateRelease } from "./integration.mjs";
import { PRINT_BACKGROUNDS } from "./backdrops.mjs";
import { BOOSTER_PRODUCTS, FIXED_PRODUCTS, fixedSheetAssets, FLYER_RECIPE_VERSION, FLYER_SOURCES, productPrintAssets } from "./recipes.mjs";

const read = async (relative) => JSON.parse(await readFile(new URL(relative, import.meta.url), "utf8"));
const [setList, gallery, holos, policy] = await Promise.all([
  read("../../data/gallery-set-list.json"), read("../../data/gallery-images.json"),
  read("../../../scripts/manufacturing/figma-holo-sources.json"),
  read("../../../scripts/manufacturing/figma-unfinished-printings.json"),
]);
const conditionGeometry = await read("./test-fixtures/conditions-source-geometry-2026-10-29.json");
const mappedConditionGeometry = await read("./test-fixtures/conditions-source-geometry-2026-11-05.json");
function nativeConditionMetadata(item) {
  const mapping = item.outputProfile ? conditionOutputMapping(item.id) : null;
  const doc = (mapping ? mappedConditionGeometry : conditionGeometry).documents[item.nodeId];
  const findGrid = node => node.name === "card_backs" ? node : node.children?.map(findGrid).find(Boolean);
  const grid = findGrid(doc), origin = doc.absoluteBoundingBox, bounds = grid.absoluteBoundingBox;
  const sourcePositions = grid.children.map(c => ({ x: c.absoluteBoundingBox.x - origin.x, y: c.absoluteBoundingBox.y - origin.y, width: c.absoluteBoundingBox.width, height: c.absoluteBoundingBox.height }));
  const sourceBounds = { x: bounds.x - origin.x, y: bounds.y - origin.y, width: bounds.width, height: bounds.height };
  const padding = { x: Math.round(sourceBounds.x), y: Math.round(sourceBounds.y) }, cropTranslation = { x: padding.x - sourceBounds.x, y: padding.y - sourceBounds.y };
  return { outputPositions: mapping?.outputPositions ?? sourcePositions, positions: sourcePositions.map(p => ({ ...p, x: p.x + cropTranslation.x, y: p.y + cropTranslation.y })),
    sourceGeometry: { mode: mapping ? "mapped-grid-letter" : "isolated-grid-letter", exportNodeId: item.exportNodeId, sourceBounds, padding, cropTranslation, sourcePositions,
      ...(mapping ? { outputProfile: item.outputProfile, outputReferenceBounds: mapping.outputReferenceBounds } : {}) } };
}
const source = applyUnfinishedArtworkPolicy(buildSourceMap(setList, gallery, holos), policy);
const ids = (items) => items.map((item) => item.id).sort();
function releaseFor(selected) {
  return {
    releaseId: `test-${contentHash(selected).slice(0, 8)}`, figmaVersion: "test-version",
    catalog: selected.catalog, printTemplates: selected.templates,
    exportScope: selected.exportScope,
    ...(selected.flyerVersion ? { flyerVersion: selected.flyerVersion } : {}),
    ...(selected.promoInsertVersion ? { promoInsertVersion: selected.promoInsertVersion } : {}),
    assets: Object.fromEntries(selected.sources.filter((item) => item.nodeId).map((item) => {
      const background = Object.values(PRINT_BACKGROUNDS).find((value) => value.assetId === item.id);
      const hash = contentHash(item.id);
      return [item.id, {
        nodeId: item.nodeId, sha256: hash, path: `manufacturing/sha256/${hash}.png`,
        ...(item.kind === "flyer" ? { kind: "flyer" } : {}),
        width: background?.assetWidth ?? background?.width ?? (item.kind === "card" ? 750 : 2550),
        height: background?.assetHeight ?? background?.height ?? (item.kind === "card" ? 1050 : 3300),
        ...(item.kind === "promo" ? { width: item.width, height: item.height, kind: item.kind } : {}),
        ...(item.kind === "sheet" ? { positions: Array.from({ length: ["sheet-murky-water-7", "sheet-stinging-fortress-7", "sheet-disruption-7"].includes(item.id) ? 8 : 9 }, (_, index) => ({ x: 167 + index % 3 * 720, y: 106 + Math.floor(index / 3) * 1008, width: 720, height: 1008 })) } : {}),
        ...(item.preserveSourcePositions || item.outputProfile ? nativeConditionMetadata(item) : {}),
      }];
    })),
  };
}

test("omitting products preserves the full export and its existing cache hash", () => {
  assert.equal(parseProducts([]), null);
  assert.equal(selectProductArtwork(source), source);
  assert.equal(source.sources.length, 273);
  assert.equal(source.exportScope, undefined);
});

test("Reef export includes all 95 eligible printings and two shared template assets without shrinking the catalog", () => {
  const before = structuredClone(source);
  const selected = selectProductArtwork(source, ["reef-dive-pack"]);
  const reef = source.catalog.filter((card) => card.set === "reef");
  assert.equal(selected.sources.length, 97);
  assert.deepEqual(ids(selected.sources), [
    ...reef.map((card) => card.printingId), "standard-back-sheet",
    "print-template-front-background",
  ].sort());
  assert.deepEqual(selected.catalog, source.catalog);
  assert.equal(selected.catalog.length, 217);
  assert.deepEqual(selected.excludedUnfinished, source.excludedUnfinished);
  assert.deepEqual(selected.templates, source.templates);
  assert.deepEqual(selected.exportScope, { products: ["reef-dive-pack"] });
  assert.deepEqual(source, before, "Selecting a product must not mutate the full source map");
  assert.deepEqual(Object.fromEntries(["Common", "Uncommon", "Rare", "Holo Rare"].map((rarity) =>
    [rarity, reef.filter((card) => card.rarity === rarity).length])),
  { Common: 32, Uncommon: 30, Rare: 18, "Holo Rare": 15 });
  assert.notEqual(contentHash(selected), contentHash(source));
});

test("Reef release validates and supports both rare outcomes while other product artwork remains blocked", () => {
  const selected = selectProductArtwork(source, ["reef-dive-pack"]);
  const release = validateRelease(releaseFor(selected));
  requireOrderArtwork([{ productId: "reef-dive-pack", quantity: 1 }], release);
  for (const roll of [0, 9999]) {
    let first = true;
    const pack = generateBooster({ catalog: release.catalog, set: "reef", randomIndex: () => {
      if (first) { first = false; return roll; }
      return 0;
    } });
    assert.equal(pack.cards.length, 9);
    assert.equal(pack.cards[8].rarity, roll === 0 ? "Holo Rare" : "Rare");
    assert.ok(pack.cards.every((card) => release.assets[card.printingId]));
  }
  for (const productId of ["deep-dive-pack", "oceanic-dive-pack", "coral-garden", "starter-kit"]) {
    assert.throws(() => requireOrderArtwork([{ productId, quantity: 1 }], release), productId.endsWith("-dive-pack") ? /No booster draw was created/ : /No print sheets were prepared/);
  }
});

test("a missing selected card stays in the complete pool and blocks preparation", () => {
  const broken = structuredClone(source);
  broken.sources.find((item) => item.id === "reef-002").nodeId = null;
  const selected = selectProductArtwork(broken, ["reef-dive-pack"]);
  assert.ok(selected.catalog.some((card) => card.printingId === "reef-002"));
  assert.ok(selected.missing.some((item) => item.id === "reef-002"));
  const release = releaseFor(selected);
  assert.throws(() => requireOrderArtwork([{ productId: "reef-dive-pack", quantity: 1 }], release), /reef-002.*No booster draw was created/);
  delete release.assets["reef-015"];
  assert.throws(() => requireOrderArtwork([{ productId: "reef-dive-pack", quantity: 1 }], release), /reef-015/);
});

test("missing artwork outside the requested products does not block exporting Reef or remove other catalog entries", () => {
  const broken = structuredClone(source);
  broken.sources.find((item) => item.id === "deep-001").nodeId = null;
  broken.missing = [{ id: "deep-001" }];
  const selected = selectProductArtwork(broken, ["reef-dive-pack"]);
  assert.deepEqual(selected.missing, []);
  assert.deepEqual(selected.catalog, source.catalog);
  assert.ok(selected.catalog.some((card) => card.printingId === "deep-001"));
});

test("comma-separated selections are deterministic and share common back/background assets", () => {
  const products = parseProducts(["--products", "reef-dive-pack, deep-dive-pack"]);
  assert.deepEqual(products, ["deep-dive-pack", "reef-dive-pack"]);
  const selected = selectProductArtwork(source, products);
  const reversed = selectProductArtwork(source, [...products].reverse());
  assert.equal(contentHash(selected), contentHash(reversed));
  assert.notEqual(contentHash(selected), contentHash(selectProductArtwork(source, ["reef-dive-pack"])));
  assert.equal(selected.sources.length, source.catalog.filter((card) => card.set !== "ocean").length + 2);
  assert.equal(new Set(ids(selected.sources)).size, selected.sources.length);
});

test("fixed products select their complete sheets and shared assets", () => {
  const selected = selectProductArtwork(source, ["coral-garden"]);
  assert.equal(selected.sources.length, 9);
  assert.equal(selected.sources.filter((item) => item.kind === "sheet").length, 7);
  assert.ok(selected.sources.every((item) => item.kind !== "card"));
  assert.deepEqual(selected.catalog, source.catalog);
});

test("invalid products fail before a sync and missing source entries never produce a partial selected pool", () => {
  for (const args of [
    ["--products"], ["--products", "--publish"], ["--products", ""],
    ["--products", "reef-dive-pack,"], ["--products", "reef"],
    ["--products", "reef-dive-pack,reef-dive-pack"],
    ["--products", "reef-dive-pack", "--products", "deep-dive-pack"],
  ]) assert.throws(() => parseProducts(args), /--products/);
  assert.throws(() => selectProductArtwork(source, []), /--products/);
  assert.throws(() => selectProductArtwork(source, ["dice-pack"]), /no printable artwork/);
  const missing = { ...source, sources: source.sources.filter((item) => item.id !== "reef-002") };
  assert.throws(() => selectProductArtwork(missing, ["reef-dive-pack"]), /missing required artwork source entries/);
});

test("the recurring refresh retains all 15 products and every deck and Conditions sheet", async () => {
  const script = await readFile(new URL("../../../scripts/manufacturing/run-sync.ps1", import.meta.url), "utf8");
  const match = script.match(/'--products', '([^']+)'/);
  assert.ok(match, "The scheduled helper must specify its complete published scope");
  const products = parseProducts(["--products", match[1]]);
  assert.deepEqual(products, [...Object.keys(FIXED_PRODUCTS), ...Object.keys(BOOSTER_PRODUCTS)].sort());
  assert.equal(products.length, 15);
  const selected = selectProductArtwork(source, products);
  assert.equal(selected.sources.length, 273);
  assert.equal(selected.sources.filter(item => item.kind === "sheet").length, 51);
  assert.deepEqual(ids(selected.sources), ids(source.sources));
  const release = validateRelease(releaseFor(selected));
  for (const productId of products) requireOrderArtwork([{ productId, quantity: 1 }], release);
  assert.equal(fixedSheetAssets("starter-kit").length, 16);
  for (const productId of ["starter-kit", "conditions-deck", "accessory-set"]) {
    const incomplete = structuredClone(release); delete incomplete.assets["sheet-conditions-2"];
    assert.throws(() => requireOrderArtwork([{ productId, quantity: 1 }], incomplete), /sheet-conditions-2/);
  }
});

test("Starter Kit exports include both native flyers while other products retain their scope", () => {
  const selected = selectProductArtwork(source, ["starter-kit"]);
  assert.equal(selected.flyerVersion, FLYER_RECIPE_VERSION);
  assert.equal(selected.sources.length, 21, "16 card sheets, two flyers, one promo card and two shared templates");
  assert.deepEqual(selected.sources.filter(item => item.kind === "flyer"), FLYER_SOURCES);
  assert.equal(productPrintAssets("starter-kit", selected.flyerVersion).length, 18);
  assert.equal(selectProductArtwork(source, ["conditions-deck"]).flyerVersion, undefined);
  const release = releaseFor(selected);
  validateRelease(release);
  for (const flyer of FLYER_SOURCES) {
    const missing = structuredClone(release); delete missing.assets[flyer.id];
    assert.throws(() => validateRelease(missing), /requires both complete flyers/);
    assert.throws(() => requireOrderArtwork([{ productId: "starter-kit", quantity: 1 }], missing), /Artwork is incomplete/);
    const malformed = structuredClone(release); malformed.assets[flyer.id].width = 2549;
    assert.throws(() => validateRelease(malformed), /Incorrect native Letter flyer/);
  }
  const legacy = structuredClone(release); delete legacy.flyerVersion;
  for (const flyer of FLYER_SOURCES) delete legacy.assets[flyer.id];
  validateRelease(legacy);
  requireOrderArtwork([{ productId: "starter-kit", quantity: 1 }], legacy);
});

test("flyer sync exports exact full-frame Letter bounds without card-grid normalization", () => {
  const routes = figmaImageRoutes("file", FLYER_SOURCES, "version");
  assert.equal(routes.length, 1);
  const url = new URL(routes[0], "https://api.figma.com/v1/");
  assert.equal(url.searchParams.get("use_absolute_bounds"), "true");
  assert.equal(url.searchParams.get("scale"), "1");
  for (const source of FLYER_SOURCES) {
    const node = { id: source.nodeId, type: "FRAME", clipsContent: true, absoluteBoundingBox: { width: 2550, height: 3300 } };
    validateFlyerSource(node, source);
    assert.throws(() => validateFlyerSource({ ...node, clipsContent: false }, source), /complete native Letter flyer/);
    assert.throws(() => validateFlyerSource({ ...node, absoluteBoundingBox: { width: 720, height: 1008 } }, source), /complete native Letter flyer/);
  }
});

test("qualifying product releases pin the native promo and its measured code field", () => {
  const a = PROMO_ARTWORK;
  const starter = selectProductArtwork(source, ["starter-kit"]);
  assert.equal(starter.promoInsertVersion, PROMO_INSERT_VERSION);
  const release = releaseFor(starter);
  validateRelease(release);
  validateRelease({ ...release, promoInsertVersion: "reef-dive-promo-v1" });
  validateRelease({ ...release, promoInsertVersion: "reef-dive-promo-v2" });
  release.assets[a.id].width += 1;
  assert.throws(() => validateRelease(release), /promo release/);
  for (const id of ["reef-dive-pack", "conditions-deck", "accessory-set", "coral-garden", "blue-water"]) {
    const selected = selectProductArtwork(source, [id]);
    assert.equal(selected.promoInsertVersion, undefined);
    assert.ok(!selected.sources.some(item => item.id === a.id));
  }
  const node = { id:a.nodeId, type:"FRAME", clipsContent:true, absoluteBoundingBox:{ x:100, y:200, width:a.width, height:a.height },
    children:[{ id:a.codeBoxNodeId, type:"RECTANGLE", absoluteBoundingBox:{ x:180, y:475, width:579, height:153 } },
      { id: a.headline.nodeId, type: "TEXT", characters: a.headline.text },
      { id: a.terms.nodeId, type: "TEXT", characters: a.terms.text.replace(" One code", "\nOne code") }] };
  validatePromoFrame(node);
  const oldHeadline = structuredClone(node);
  oldHeadline.children[1].characters = "6 FREE REEF DIVE PACKS!";
  assert.throws(() => validatePromoFrame(oldHeadline), /current six-pack Starter Kit offer/);
  const stale = structuredClone(node);
  stale.children[2].characters = "1 Starter Kit = 4 Free Reef Dive Packs; 1 Expansion Deck = 2 Free Reef Dive Packs";
  assert.throws(() => validatePromoFrame(stale), /current six-pack Starter Kit offer/);
  node.children[0].absoluteBoundingBox.y += 25;
  assert.throws(() => validatePromoFrame(node), /code field/);
  assert.match(figmaImageRoutes("file", [a], "version")[0], /use_absolute_bounds=true/);
});

test("the paid-order claim converts the SQL sheet into an Epson job with only its two private assets", async () => {
  const release = releaseFor(selectProductArtwork(source, ["starter-kit"]));
  const orderId = "00000000-0000-4000-8000-000000000001";
  const token = "00000000-0000-4000-8000-000000000002";
  const jobRow = { order_id: orderId, order_number: "SP-PROOF", release_id: release.releaseId,
    sheets: [{ unitIndex: 1, productId: "starter-kit", codes: Array.from({ length: 6 }, (_, index) => `0000-0000-0000-000${index + 1}`) }] };
  const db = {
    rpc(name, args) {
      assert.equal(name, "claim_store_reef_promo_print");
      assert.deepEqual(args, { p_token: token, p_allow_test: false });
      return { data: jobRow };
    },
    from(table) { assert.equal(table, "manufacturing_releases"); return this; },
    select() { return this; },
    eq(field, id) { assert.equal(field, "id"); assert.equal(id, release.releaseId); return this; },
    single() { return { data: { manifest_text: JSON.stringify(release) } }; },
  };
  const job = await promoPrintService(db).claim(token, false);
  const { assetIds } = validatePromoPrintJob(job);
  assert.deepEqual(Object.keys(job.release.assets).sort(), assetIds.sort());
  assert.equal(job.sheets[0].unit, 1);
  assert.equal(job.sheets[0].codes.length, 6);
});

test("operator print history distinguishes retired offers while preserving current job fields", async () => {
  const summary = { status: "queued", issue: null, sheet_count: 1, updated_at: "2026-11-28T14:05:00Z" };
  for (const offer_version of [1, 2]) {
    const db = { from() { return this; }, eq() { return this; },
      select(fields) { assert.ok(fields.includes("offer_version")); return this; },
      maybeSingle() { return { data: { ...summary, offer_version } }; } };
    assert.deepEqual(await promoPrintService(db).status("test-order"),
      offer_version === 1 ? { ...summary, retired: true } : summary);
  }
});
