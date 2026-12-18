import { SHOP_ITEMS } from "../../apps/mobile/src/digitalShop.mjs";

export const BUNDLE_ID = "com.searealm.simulator";
const products = new Map(SHOP_ITEMS.map(item => [item.productId, item.id]));
export function storeConfig(env = process.env) {
  const environment = env.APPLE_CARD_ENVIRONMENT;
  const appId = Number(env.APPLE_CARD_APP_ID);
  if (!["Sandbox", "Production"].includes(environment) ||
    (environment === "Production" && (!Number.isSafeInteger(appId) || appId < 1))) return null;
  return { environment, appId: appId || undefined, enabled: env.APPLE_CARD_SALES === "true" };
}

export async function readCardStore(admin, accountId, config = storeConfig()) {
  if (!config) return { enabled: false, unlocked: [] };
  const { data, error } = await admin.from("player_card_entitlements").select("card_id")
    .eq("environment", config.environment).eq("user_id", accountId).eq("revoked", false);
  if (error) throw error;
  return { enabled: config.enabled, environment: config.environment, unlocked: [...new Set(data.map(row => row.card_id))].sort() };
}

// Called only after Apple's verifier authenticates the JWS. Never accept a
// client-supplied price, product mapping, owner, environment or grant count.
export async function recordCard(admin, transaction, config, actor) {
  const cardId = products.get(transaction.productId);
  const owner = transaction.appAccountToken?.toLowerCase();
  if (!cardId || transaction.bundleId !== BUNDLE_ID || transaction.environment !== config.environment ||
      transaction.type !== "Non-Consumable" || transaction.inAppOwnershipType !== "PURCHASED" ||
      transaction.quantity !== 1 || !/^[0-9]{1,32}$/.test(transaction.originalTransactionId ?? "") ||
      !Number.isSafeInteger(transaction.signedDate) || transaction.signedDate <= 0 ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(owner) || (actor && actor !== owner)) {
    throw Object.assign(new Error("Invalid card entitlement."), { status: 400 });
  }
  const { error } = await admin.rpc("record_player_card", {
    p_environment: config.environment, p_original_id: transaction.originalTransactionId, p_user_id: owner,
    p_card_id: cardId, p_signed_at: transaction.signedDate, p_revoked: transaction.revocationDate != null,
  });
  if (error) throw error;
  return cardId;
}
