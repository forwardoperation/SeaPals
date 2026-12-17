import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createJiti } from "jiti";
import sharp from "sharp";
import { reefAssetFiles, reefContentTypes } from "./reef-assets.mjs";

async function filesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(filename) : [filename];
  }));
  return nested.flat();
}

export function mobileAssets(repositoryRoot) {
  const publicRoot = path.join(repositoryRoot, "public");
  const load = createJiti(import.meta.url);
  const { prebuiltDecks } = load(path.join(repositoryRoot, "src/data/decks/prebuiltDecks.js"));
  const { storeProductDefinitions } = load(path.join(repositoryRoot, "src/data/store/products.js"));
  const deckBoxes = new Map(prebuiltDecks.map(({ id }) => {
    const product = storeProductDefinitions.find((entry) => entry.deckId === id);
    if (!product?.image) throw new Error(`Missing deck box artwork for ${id}.`);
    return [`deck-boxes/${id}.webp`, path.join(publicRoot, product.image.slice(1))];
  }));

  function renderDeckBox(filename) {
    return sharp(filename).trim({ threshold: 1 })
      .resize({ height: 820, withoutEnlargement: true })
      .webp({ quality: 88, alphaQuality: 100, smartSubsample: true }).toBuffer();
  }

  let assetFiles;
  async function assets() {
    if (assetFiles) return assetFiles;
    const selected = new Set();
    for (const folder of ["images/cards", "images/icons"]) {
      for (const file of await filesIn(path.join(publicRoot, folder))) {
        if (/\.(?:png|webp|jpe?g|svg)$/i.test(file)) selected.add(file);
      }
    }
    // Native builds embed the authored models and Unreal-baked environment.
    // Hosted /app builds keep using the website's root /models/reef directory.
    for (const file of await reefAssetFiles(publicRoot)) selected.add(file);
    const sourceRoots = ["src/app/simulator", "src/components/rules", "apps/mobile/src"];
    for (const root of sourceRoots) {
      for (const file of await filesIn(path.join(repositoryRoot, root))) {
        if (!/\.(?:jsx?|mjs|css)$/.test(file) || file.includes(".test.")) continue;
        const source = await readFile(file, "utf8");
        for (const match of source.matchAll(/["'`(](\/images\/[^"'`\r\n)]+\.(?:png|webp|jpe?g|svg))["'`)]/g)) {
          if (match[1].includes("${")) continue;
          const filename = path.join(publicRoot, match[1].slice(1));
          await stat(filename); // Fail on missing teaching portraits or app art.
          selected.add(filename);
        }
      }
    }
    assetFiles = [...selected].sort();
    return assetFiles;
  }
  let hostedBase;
  return {
    name: "searealm-offline-assets",
    configResolved(config) {
      hostedBase = config.command === "build" && config.base !== "/" ? config.base : null;
    },
    transformIndexHtml() {
      if (!hostedBase) return;
      return [
        { tag: "link", attrs: { rel: "manifest", href: `${hostedBase}manifest.webmanifest` } },
        { tag: "link", attrs: { rel: "apple-touch-icon", sizes: "180x180", href: `${hostedBase}icons/apple-touch-icon.png` } },
        { tag: "meta", attrs: { name: "mobile-web-app-capable", content: "yes" } },
        { tag: "meta", attrs: { name: "apple-mobile-web-app-capable", content: "yes" } },
        { tag: "meta", attrs: { name: "apple-mobile-web-app-title", content: "SeaRealm" } },
      ];
    },
    async generateBundle() {
      if (hostedBase) {
        const artwork = path.join(repositoryRoot, "apps/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png");
        const icons = [];
        for (const size of [180, 192, 512]) {
          const fileName = size === 180 ? "icons/apple-touch-icon.png" : `icons/icon-${size}.png`;
          this.emitFile({ type: "asset", fileName, source: await sharp(artwork).resize(size, size).png().toBuffer() });
          icons.push({ src: fileName, sizes: `${size}x${size}`, type: "image/png" });
        }
        this.emitFile({
          type: "asset",
          fileName: "manifest.webmanifest",
          source: JSON.stringify({
            id: hostedBase, start_url: hostedBase, scope: hostedBase,
            name: "SeaRealm Trading Card Game", short_name: "SeaRealm", display: "standalone",
            background_color: "#061b2b", theme_color: "#061b2b", icons,
          }),
        });
      }
      this.emitFile({
        type: "asset",
        fileName: "licenses/Barlow-Condensed.txt",
        source: await readFile(path.join(repositoryRoot, "apps/mobile/node_modules/@fontsource/barlow-condensed/LICENSE")),
      });
      const manifest = [];
      const emit = (fileName, source) => {
        this.emitFile({ type: "asset", fileName, source });
        manifest.push({ path: `/${fileName}`, bytes: source.length });
      };
      if (!hostedBase) {
        // Hosted builds use the website's existing /images directory.
        for (const filename of await assets()) {
          emit(path.relative(publicRoot, filename).split(path.sep).join("/"), await readFile(filename));
        }
      }
      for (const [fileName, original] of deckBoxes) {
        emit(fileName, await renderDeckBox(original));
      }
      if (!hostedBase) {
        this.emitFile({ type: "asset", fileName: "offline-assets.json", source: JSON.stringify(manifest) });
      }
    },
    handleHotUpdate({ file }) {
      // A scene can start referencing an existing public image while Vite is running.
      if (/\.(?:jsx?|mjs|css)$/.test(file) || file.startsWith(path.join(publicRoot, "models/reef") + path.sep)) assetFiles = undefined;
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/images/") && !req.url?.startsWith("/deck-boxes/") && !req.url?.startsWith("/models/reef/")) return next();
        try {
          const relative = decodeURIComponent(req.url.split("?")[0]).slice(1);
          const deckBox = deckBoxes.get(relative);
          if (deckBox) {
            res.setHeader("Content-Type", "image/webp");
            res.end(await renderDeckBox(deckBox));
            return;
          }
          const filename = path.resolve(publicRoot, relative);
          if (!(await assets()).includes(filename)) return next();
          const types = { ...reefContentTypes, ".svg": "image/svg+xml" };
          res.setHeader("Content-Type", types[path.extname(filename).toLowerCase()] ?? "application/octet-stream");
          res.end(await readFile(filename));
        } catch (error) { next(error); }
      });
    },
  };
}
