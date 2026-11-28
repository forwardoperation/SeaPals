import { BOOSTER_PRODUCTS, FIXED_PRODUCTS, fixedSheetAssets, isFlyerAsset, flyerDisplayLabel } from "./recipes.mjs";
import { isFlyerSheet, printSidesForSheet } from "./sheetKinds.mjs";
import { isCutterLayout } from "./backdrops.mjs";

export const MAX_PAGE_REPRINT_TARGETS = 1000;
export const isReprintableSide = status => ["submitted", "confirmed", "needs_review"].includes(status);

export function hasProductPrintPages(id) {
  return typeof id === "string" && (Object.hasOwn(BOOSTER_PRODUCTS, id) ||
    (Object.hasOwn(FIXED_PRODUCTS, id) && fixedSheetAssets(id).length > 0));
}

// Decks record their SKU directly. Saved randomized packs record the set
// on the sheet or on its matching pack in older manifests.
export function sheetMatchesProduct(sheet, productId, manifest) {
  if (sheet.productId) return sheet.productId === productId;
  if (!sheet.packId || !Object.hasOwn(BOOSTER_PRODUCTS, productId)) return false;
  const set = sheet.set ?? manifest.packs?.find(pack => pack.packId === sheet.packId)?.set;
  return BOOSTER_PRODUCTS[productId] === (set === "oceanic" ? "ocean" : set);
}

export function savedProductRun(row, manifest, productId) {
  const pages = manifest.sheets.filter(sheet => sheetMatchesProduct(sheet, productId, manifest)).map((sheet, index) => ({
    sheetId: sheet.sheetId, unit: sheet.unit ?? (sheet.packId ? index + 1 : 1),
    label: sheet.packId ? `Pack ${index + 1}` : pageDisplayLabel(sheet.fronts.assetId, index + 1),
    ...(sheet.packId ? { kind: "pack" } : isFlyerSheet(sheet) ? { kind: "flyer" } : {}),
    sides: printSidesForSheet(sheet),
    frontsStatus: row.state?.sheets?.[sheet.sheetId]?.fronts ?? "unknown",
    backsStatus: row.state?.sheets?.[sheet.sheetId]?.backs ?? "unknown",
  }));
  if (!pages.length) return null;
  return {
    orderId: row.order_id, displayNumber: row.display_number || manifest.order.orderNumber,
    createdAt: row.created_at, phase: row.phase, revision: row.revision, releaseId: row.release_id,
    manifestHash: manifest.manifestHash, printRequestedAt: row.print_requested_at, leasedUntil: row.leased_until,
    hold: Boolean(row.state?.hold), received: Boolean(row.inventory_posted_at || Object.values(row.received_quantities ?? {}).some(q => Number(q) > 0)),
    reprintBlockedReason: pageReprintBlockedReason(row, manifest),
    hasArtworkPreview: isCutterLayout(manifest.layout.version), pages,
  };
}

export function validPageTarget(target, allowTicket = false) {
  if (typeof target?.sheetId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(target.sheetId)) return false;
  if (target.sheetId === "work-ticket") return allowTicket && target.side === "ticket";
  return target.side === "fronts" || target.side === "backs";
}

const pageDeckNames = {
  "coral-garden": "Coral Garden", "blue-water": "Drop Off", "conditions": "Conditions",
  "darkness-shroud": "Darkness Shroud", "open-ocean-hunt": "Open Ocean",
  "murky-water": "Murky Water", "stinging-fortress": "Stinging Fortress", "disruption": "Disruption",
};
export function pageDisplayLabel(assetId, fallback) {
  if (isFlyerAsset(assetId)) return flyerDisplayLabel(assetId);
  const match = /^sheet-(.+)-(\d+)$/.exec(assetId ?? "");
  return match && pageDeckNames[match[1]] ? `${pageDeckNames[match[1]]} · Page ${match[2]}` : `Page ${fallback}`;
}

export function pageReprintBlockedReason(row, manifest, now = Date.now(), { jobSelection = false } = {}) {
  if (!manifest || !row?.state) return "This job has not been prepared yet.";
  if (!["stock", "order"].includes(row.job_kind ?? "order")) return "This job cannot be reprinted here.";
  // Technicians may replace unfinished units on the original job up until its
  // final receipt. Product-history reprints retain their stricter stock guard.
  if (row.inventory_posted_at || (!jobSelection && Object.values(row.received_quantities ?? {}).some(q => Number(q) > 0))) return "This build has received stock. Adjust damaged stock and create a replacement build.";
  if (row.state.hold) return "Release the job hold before reprinting pages.";
  if (!row.print_requested_at) return "Send this job to printers before requesting reprints.";
  if (Date.parse(row.leased_until ?? "") > now) return "Wait for the print helper to finish this job before reprinting pages.";
  const statuses = Object.values(row.state.sheets ?? {}).flatMap(s => [s.fronts, s.backs]);
  if (manifest.jobKind !== "stock") statuses.push(row.state.ticket?.ticket);
  if (statuses.includes("submitting")) return "Review the interrupted print attempt before reprinting pages.";
  if (statuses.includes("queued")) return "Finish or resolve the current print queue before reprinting selected pages.";
  if (!["awaiting_operator", "complete"].includes(row.phase)) return "Finish or resolve this workshop job before reprinting selected pages.";
  return "";
}
