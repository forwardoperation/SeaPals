// A copied code can contain typographic dashes or spaces from a phone keyboard.
// Other punctuation stays invalid so we never silently choose a different code.
export function normalizeFriendCode(input) {
  if (typeof input !== "string" || input.length > 64) return "";
  const code = input.normalize("NFKC").replace(/[\s\p{Dash_Punctuation}\u2212]/gu, "").toUpperCase();
  return /^[A-F0-9]{12}$/.test(code) ? code : "";
}
