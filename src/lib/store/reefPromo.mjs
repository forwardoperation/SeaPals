// Printed coupons group the 16 hexadecimal characters in fours.
export function normalizeReefPromoCode(value) {
  if (value == null || (typeof value === "string" && !value.trim())) return "";
  if (typeof value !== "string" || value.length > 64) return null;
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[0-9A-F]{16}$/.test(code) ? code : null;
}

export const REEF_PROMO_PACK_COUNT = 6;

export function reefPromoPackCount(purchasedProductIds) {
  return purchasedProductIds.includes("starter-kit") ? REEF_PROMO_PACK_COUNT : 0;
}
