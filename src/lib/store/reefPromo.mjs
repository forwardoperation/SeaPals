// Printed coupons group the 16 hexadecimal characters in fours.
export function normalizeReefPromoCode(value) {
  if (value == null || (typeof value === "string" && !value.trim())) return "";
  if (typeof value !== "string" || value.length > 64) return null;
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[0-9A-F]{16}$/.test(code) ? code : null;
}

export function reefPromoPackCount(products) {
  if (products.some((product) => product.category === "starter-kits")) return 4;
  if (products.some((product) => product.category === "expansion-decks")) return 2;
  return 0;
}
