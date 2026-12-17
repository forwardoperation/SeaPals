import { readFile, stat, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import sharp from "sharp";
import { validateReefBundle } from "./reef-assets.mjs";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const dist = path.join(appRoot, "dist");
const config = JSON.parse(await readFile(path.join(appRoot, "capacitor.config.json"), "utf8"));
assert.equal(config.webDir, "dist");
assert.equal(config.ios?.contentInset, "never", "CSS owns the safe area. A second native inset can offset touches from their targets.");
assert.ok(!config.server?.url, "Release builds must bundle the game instead of loading a website.");
const html = await readFile(path.join(dist, "index.html"), "utf8");
assert.match(html, /<meta[^>]+name="viewport"[^>]+viewport-fit=cover/, "The game needs the full iOS viewport for safe-area layout.");
assert.ok(!/<(?:script|link)[^>]+(?:src|href)=["']https?:/i.test(html), "App boot must not need a CDN.");
assert.match(html, /connect-src 'self' blob: data:;/);
const manifest = JSON.parse(await readFile(path.join(dist, "offline-assets.json"), "utf8"));
const manifestPaths = new Set(manifest.map((asset) => asset.path));
let totalBytes = 0;
for (const asset of manifest) {
  const size = (await stat(path.join(dist, asset.path.slice(1)))).size;
  assert.equal(size, asset.bytes, `Wrong asset length: ${asset.path}`);
  totalBytes += size;
}
const jiti = createJiti(import.meta.url);
const { allCards, getCardImage } = await jiti.import("../../../src/data/cards/index.js");
const { prebuiltDecks } = await jiti.import("../../../src/data/decks/prebuiltDecks.js");
for (const { id } of prebuiltDecks) {
  const filename = `deck-boxes/${id}.webp`;
  assert.ok(manifestPaths.has(`/${filename}`), `Missing offline deck box for ${id}.`);
  const metadata = await sharp(path.join(dist, filename)).metadata();
  assert.ok(metadata.format === "webp" && metadata.hasAlpha && metadata.height <= 820,
    `Expected a compact, transparent deck box for ${id}.`);
}
for (const card of allCards) {
  const image = getCardImage(card).split("?")[0];
  assert.ok(manifestPaths.has(image), `Card art is missing from the offline bundle: ${card.id} (${image})`);
}
const reefModels = await validateReefBundle(dist, manifestPaths);
const builtAssets = await readdir(path.join(dist, "assets"));
assert.ok(builtAssets.some(name => /^ocean-still-.*\.webp$/.test(name)), "Missing ocean fallback frame.");
assert.ok(!Array.from(manifestPaths).some(name => /ocean-dive-floor|home-learn\.webp|aquarium-.*-v1\.webp|promo\/.*-scene\.webp/.test(name)), "Old menu artwork is still bundled.");
for (const orientation of ["portrait", "landscape"]) {
  const clip = builtAssets.find(name => name.startsWith(`ocean-sunset-${orientation}-`) && name.endsWith(".mp4"));
  assert.ok(clip, `Missing offline ocean footage for ${orientation}.`);
  const source = await stat(path.join(appRoot, "src", "media", `ocean-sunset-${orientation}.mp4`));
  const bundled = await stat(path.join(dist, "assets", clip));
  assert.ok(bundled.size === source.size && bundled.size > 0, `Incomplete ocean footage for ${orientation}.`);
  totalBytes += bundled.size;
}
for (const filename of builtAssets) {
  if (!filename.endsWith(".js")) continue;
  const code = await readFile(path.join(dist, "assets", filename), "utf8");
  assert.ok(!/googletagmanager\.com|google-analytics\.com|SUPABASE_SERVICE_ROLE_KEY/.test(code), `Website analytics or server secrets entered ${filename}`);
}
console.log(`Offline bundle verified: ${allCards.length} cards, ${prebuiltDecks.length} deck boxes, ${reefModels} self-contained reef models, ${manifest.length} art assets and 2 ocean clips, ${(totalBytes / 1024 / 1024).toFixed(1)} MiB of bundled media.`);
