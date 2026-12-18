import { SHOP_BY_ID } from "./digitalShop.mjs";
import { playerRequest } from "./playerRequest.mjs";

export const STORE_CACHE = "searealm.verified-cards.v1";

export async function cardRequest(accountId, body, request = playerRequest) {
  const response = await request("/api/players/cards", {
    method: "POST", headers: { "Content-Type": "application/json", "X-SeaRealm-Player": accountId },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || result.accountId !== accountId) {
    if (response.status === 429) throw new Error("Please wait a minute before asking for another code.");
    if (body.action === "verify") throw new Error("Check the latest code in the adult’s email.");
    throw new Error("SeaRealm couldn’t confirm this request. Please try again.");
  }
  return result;
}

export function cacheUnlocks(storage, store) {
  if (!Array.isArray(store?.unlocked)) return;
  storage.setItem(STORE_CACHE, JSON.stringify([...new Set(store.unlocked.filter(id => SHOP_BY_ID.has(id)))]));
  // Require a live response before showing the adult gate. Never persist sales permission.
  storage.cardEnvironment = store.environment;
  storage.cardSales = store.enabled === true && ["Production", "Sandbox"].includes(store.environment);
}

export async function deliverCard(storage, native, transaction, request = cardRequest) {
  if (transaction.accountId !== storage.accountId) throw new Error("Sign in to the original SeaRealm account to restore this card.");
  const { cardId, store } = await request(storage.accountId, { action: "deliver", signedTransaction: transaction.signedTransaction });
  if (!store?.unlocked || !SHOP_BY_ID.has(cardId) || SHOP_BY_ID.get(cardId).productId !== transaction.productId) {
    throw new Error("SeaRealm couldn’t confirm this card. Restore purchases to try again.");
  }
  cacheUnlocks(storage, store);
  await storage.flush();
  await native.finish({ id: transaction.id });
  return store.unlocked.includes(cardId);
}
