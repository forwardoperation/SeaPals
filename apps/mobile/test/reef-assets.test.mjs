import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { mobileAssets } from "../scripts/mobile-assets.mjs";
import { reefAssetFiles, reefManifestPaths, validateOfflineGlb, validateReefBundle } from "../scripts/reef-assets.mjs";

function glb(model, binary = null) {
  const json = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, ...model }));
  const jsonLength = Math.ceil(json.length / 4) * 4, binLength = binary ? Math.ceil(binary.length / 4) * 4 : 0;
  const bytes = Buffer.alloc(20 + jsonLength + (binary ? 8 + binLength : 0));
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(jsonLength, 12); bytes.writeUInt32LE(0x4e4f534a, 16);
  bytes.fill(32, 20, 20 + jsonLength); json.copy(bytes, 20);
  if (binary) { bytes.writeUInt32LE(binLength, 20 + jsonLength); bytes.writeUInt32LE(0x004e4942, 24 + jsonLength); binary.copy(bytes, 28 + jsonLength); }
  return bytes;
}

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "searealm-reef-assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const write = async (name, data) => { const file = path.join(root, name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, data); };
  const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: "#4bbdaa" } }).png().toBuffer();
  for (const dir of ["src/app/simulator", "src/components/rules", "apps/mobile/src"]) await mkdir(path.join(root, dir), { recursive: true });
  await write("src/data/decks/prebuiltDecks.js", 'export const prebuiltDecks = [{id:"test-deck"}];');
  await write("src/data/store/products.js", 'export const storeProductDefinitions = [{deckId:"test-deck",image:"/images/cards/card.png"}];');
  await write("public/images/cards/card.png", png);
  await write("public/images/icons/eye.png", png);
  await write("apps/mobile/node_modules/@fontsource/barlow-condensed/LICENSE", "Fixture font license");
  await write("apps/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", png);
  const manifest = { version: 1, models: [{ key: "whale", url: "/models/reef/whale.glb" }], environment: { baked: { portrait: { url: "/models/reef/portrait.webp" } } } };
  await write("public/models/reef/manifest.json", JSON.stringify(manifest));
  await write("public/models/reef/whale.glb", glb({ nodes: [], scenes: [{ nodes: [] }], scene: 0 }));
  await write("public/models/reef/portrait.webp", await sharp(png).webp().toBuffer());
  await write("public/models/reef/source.blend", "Excluded authoring file");
  return { root, manifest };
}

test("native bundle includes local reef dependencies while preserving cards, deck boxes and font license", async t => {
  const { root } = await fixture(t), emitted = new Map();
  const plugin = mobileAssets(root);
  plugin.configResolved({ command: "build", base: "/" });
  await plugin.generateBundle.call({ emitFile: asset => emitted.set(asset.fileName, asset.source) });
  for (const name of ["models/reef/manifest.json", "models/reef/whale.glb", "models/reef/portrait.webp", "images/cards/card.png", "deck-boxes/test-deck.webp", "licenses/Barlow-Condensed.txt"]) assert.ok(emitted.has(name), name);
  assert.equal(emitted.has("models/reef/source.blend"), false);
  const manifest = JSON.parse(emitted.get("offline-assets.json"));
  for (const item of manifest) assert.equal(item.bytes, emitted.get(item.path.slice(1)).length);
  assert.equal(manifest.filter(item => item.path.startsWith("/models/reef/")).length, 3);
});

test("hosted /app builds keep root reef assets external to /app and retain deck boxes, icons and scoped PWA metadata", async t => {
  const { root } = await fixture(t), emitted = new Map();
  const plugin = mobileAssets(root);
  plugin.configResolved({ command: "build", base: "/app/" });
  await plugin.generateBundle.call({ emitFile: asset => emitted.set(asset.fileName, asset.source) });
  assert.ok(![...emitted.keys()].some(name => name.startsWith("models/reef/") || name.startsWith("images/")));
  assert.ok(emitted.has("deck-boxes/test-deck.webp"));
  assert.ok(emitted.has("licenses/Barlow-Condensed.txt"));
  assert.ok(emitted.has("icons/apple-touch-icon.png"));
  assert.equal(emitted.has("offline-assets.json"), false);
  const pwa = JSON.parse(emitted.get("manifest.webmanifest"));
  assert.equal(pwa.start_url, "/app/"); assert.equal(pwa.scope, "/app/");
  assert.ok(plugin.transformIndexHtml().some(tag => tag.attrs.href === "/app/manifest.webmanifest"));
});

test("development serves only selected reef files with model MIME types", async t => {
  const { root } = await fixture(t), plugin = mobileAssets(root);
  let handler;
  plugin.configureServer({ middlewares: { use: next => { handler = next; } } });
  async function request(url) {
    const result = { headers: {} };
    await handler({ url }, { setHeader: (name, value) => { result.headers[name] = value; }, end: body => { result.body = body; } }, error => { assert.ifError(error); result.next = true; });
    return result;
  }
  assert.equal((await request("/models/reef/whale.glb")).headers["Content-Type"], "model/gltf-binary");
  assert.equal((await request("/models/reef/manifest.json")).headers["Content-Type"], "application/json");
  assert.equal((await request("/models/reef/source.blend")).next, true);
  assert.equal((await request("/models/reef/../../secret.json")).next, true);
});

test("reef manifest rejects remote, encoded and escaping dependencies, including baked video URLs", () => {
  const wrap = url => ({ version: 1, models: [], environment: { baked: { portrait: { videoUrl: url } } } });
  for (const bad of ["https://example.invalid/a.mp4", "/models/reef/../a.mp4", "/models/reef/%2e%2e/a.mp4", "/models/reef//a.mp4", "/models/reef/a.mp4?token=secret", "/images/a.webp"]) assert.throws(() => reefManifestPaths(wrap(bad)), /local files/);
  assert.ok(reefManifestPaths(wrap("/models/reef/portrait.mp4")).has("/models/reef/portrait.mp4"));
});

test("GLB validation rejects truncated data, external resources, missing buffers and decoder dependencies", () => {
  const embedded = glb({ buffers: [{ byteLength: 4 }], bufferViews: [{ buffer: 0, byteLength: 4 }], images: [{ bufferView: 0, mimeType: "image/png" }] }, Buffer.from([1, 2, 3, 4]));
  assert.equal(validateOfflineGlb(embedded).buffers[0].byteLength, 4);
  assert.throws(() => validateOfflineGlb(embedded.subarray(0, embedded.length - 1)), /Truncated GLB/);
  const invalidChunk = Buffer.from(embedded); invalidChunk.writeUInt32LE(embedded.length * 2, 12);
  assert.throws(() => validateOfflineGlb(invalidChunk), /chunk length/);
  assert.throws(() => validateOfflineGlb(glb({ buffers: [{ byteLength: 4 }] })), /Incomplete embedded/);
  assert.throws(() => validateOfflineGlb(glb({ buffers: [{ byteLength: 1, uri: "https://example.invalid/model.bin" }] })), /external buffer/);
  assert.throws(() => validateOfflineGlb(glb({ images: [{ uri: "image.png" }] })), /external image/);
  assert.throws(() => validateOfflineGlb(glb({ extensionsRequired: ["EXT_meshopt_compression"] })), /Decode model compression/);
  assert.throws(() => validateOfflineGlb(glb({ buffers: [{ byteLength: 4 }], bufferViews: [{ buffer: 0, byteOffset: 3, byteLength: 2 }] }, Buffer.from([1, 2, 3, 4]))), /exceeds/);
});

test("bundle verification requires every declared model and baked environment dependency", async t => {
  const { root } = await fixture(t), publicRoot = path.join(root, "public");
  const paths = new Set((await reefAssetFiles(publicRoot)).map(file => "/" + path.relative(publicRoot, file).split(path.sep).join("/")));
  assert.equal(await validateReefBundle(publicRoot, paths), 1);
  paths.delete("/models/reef/portrait.webp");
  await assert.rejects(validateReefBundle(publicRoot, paths), /Missing offline reef dependency/);
});

test("embedded texture loading permits only local blob/data requests in addition to same-origin services", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const directive = html.match(/connect-src\s+([^;]+)/)?.[1].trim().split(/\s+/);
  assert.deepEqual(directive, ["'self'", "blob:", "data:"]);
});
