import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { storeProductDefinitions } from "../../src/data/store/products.js";
import { resolvePrintTemplates } from "../../src/lib/manufacturing/printPlan.mjs";
import { PROMO_ARTWORK, PROMO_INSERT_VERSION, validPromoAsset } from "../../src/lib/manufacturing/promoArtwork.mjs";
import { validateBackgroundAsset } from "../../src/lib/manufacturing/backdrops.mjs";
import { assetKey, uuid } from "../../src/lib/manufacturing/integration.mjs";
import { verifiedPng } from "./render.mjs";

const POINT = 72 / 300, LETTER = [612, 792];
const ink = rgb(0.06, 0.19, 0.25);
const products = new Map(storeProductDefinitions.map(product => [product.id, product]));
function codeCount(product) {
  if (product?.category === "starter-kits") return 6;
  return product?.category === "expansion-decks" ? 3 : 0;
}

export function validatePromoPrintJob(job) {
  if (!uuid(job?.order_id) || !uuid(job.lease_token) || !/^[A-Za-z0-9_-]{1,80}$/.test(job.order_number ?? ""))
    throw new Error("Invalid paid-order promo print identity.");
  if (job.release?.promoInsertVersion !== PROMO_INSERT_VERSION)
    throw new Error("Promo inserts require their pinned artwork release.");
  const { layout } = resolvePrintTemplates(job.release.printTemplates);
  if (layout.nodeId !== "4311:139557" || layout.positions.some(position => position.rotation))
    throw new Error("Promo inserts require the upright Epson die-cut front template.");
  const promo = job.release.assets?.[PROMO_ARTWORK.id];
  if (!validPromoAsset(promo) || promo.path !== assetKey(promo))
    throw new Error("The native Figma promo card is missing from the saved release.");
  validateBackgroundAsset(job.release.assets[layout.background.assetId], "fronts", layout.version);
  if (!Array.isArray(job.sheets) || !job.sheets.length || job.sheets.length > 100)
    throw new Error("The order has no valid promo sheet list.");
  const units = new Set(), codes = new Set();
  for (const sheet of job.sheets) {
    const count = codeCount(products.get(sheet?.productId));
    const key = `${sheet?.productId}-${sheet?.unit}`;
    if (!count || !Number.isSafeInteger(sheet.unit) || sheet.unit < 1 || units.has(key) ||
        !Array.isArray(sheet.codes) || sheet.codes.length !== count)
      throw new Error("The promo sheet does not match its purchased unit.");
    units.add(key);
    for (const code of sheet.codes) {
      if (typeof code !== "string" || !/^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/.test(code) || codes.has(code))
        throw new Error("The promo sheet requires distinct printable codes.");
      codes.add(code);
    }
  }
  return { layout, assetIds: [layout.background.assetId, PROMO_ARTWORK.id] };
}

function imageBox(position) {
  return { x: position.x * POINT, y: LETTER[1] - (position.y + position.height) * POINT,
    width: position.width * POINT, height: position.height * POINT };
}

export async function renderPromoOrder({ job, assetFiles, outputDir }) {
  const { layout, assetIds } = validatePromoPrintJob(job);
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  const images = await Promise.all(assetIds.map(async id =>
    doc.embedPng(await verifiedPng(assetFiles[id], job.release.assets[id]))));
  const [background, artwork] = images;
  const font = await doc.embedFont(StandardFonts.CourierBold);
  const box = PROMO_ARTWORK.codeBox;
  for (const [index, sheet] of job.sheets.entries()) {
    const page = doc.addPage(LETTER);
    page.drawImage(background, imageBox(layout.background));
    for (const [slot, code] of sheet.codes.entries()) {
      const position = layout.positions[slot];
      page.drawImage(artwork, imageBox(position));
      const scaleX = position.width / PROMO_ARTWORK.width, scaleY = position.height / PROMO_ARTWORK.height;
      const centerX = (position.x + (box.x + box.width / 2) * scaleX) * POINT;
      const centerY = LETTER[1] - (position.y + (box.y + box.height / 2) * scaleY) * POINT;
      const size = Math.min(50 * scaleY * POINT, (box.width - 40) * scaleX * POINT / font.widthOfTextAtSize(code, 1));
      page.drawText(code, { x: centerX - font.widthOfTextAtSize(code, size) / 2,
        y: centerY - size * 0.30, font, size, color: ink });
    }
    // The bottom-left slot is always empty, even on a six-code starter sheet.
    const label = imageBox(layout.positions[6]);
    const left = label.x + 8, top = label.y + label.height - 14;
    page.drawRectangle({ x: label.x, y: top - 34, width: label.width, height: 48, color: rgb(1, 1, 1) });
    const orderText = `Order ${job.order_number}`;
    const orderSize = Math.min(11, (label.width - 16) / font.widthOfTextAtSize(orderText, 1));
    page.drawText(orderText, { x: left, y: top, size: orderSize, font, color: ink });
    page.drawText(`${products.get(sheet.productId).shortName} / Copy ${sheet.unit}`,
      { x: left, y: top - 13, size: 8, font, color: ink });
    page.drawText(`${sheet.codes.length} codes / Sheet ${index + 1} of ${job.sheets.length}`,
      { x: left, y: top - 25, size: 8, font, color: ink });
  }
  await mkdir(outputDir, { recursive: true });
  const file = path.join(outputDir, "reef-dive-promo.pdf");
  await writeFile(file, await doc.save(), { mode: 0o600, flush: true });
  return { file, side: "fronts", kind: "promo-insert", sheetId: `${job.order_id}-promo` };
}
