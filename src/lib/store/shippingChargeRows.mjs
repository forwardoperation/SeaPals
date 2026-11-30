import {
  STORE_PRIORITY_UPGRADE_CENTS,
  STORE_STANDARD_SHIPPING_CENTS,
} from "../../data/store/shipping.js";

// Earlier Priority orders used weight-based pricing under a different option ID.
export function shippingChargeRows(optionId, shippingCents, fallbackLabel) {
  if (
    optionId !== "priority-upgrade" ||
    shippingCents !== STORE_STANDARD_SHIPPING_CENTS + STORE_PRIORITY_UPGRADE_CENTS
  ) {
    return fallbackLabel ? [[fallbackLabel, shippingCents]] : [];
  }

  return [
    ["Standard shipping & handling", STORE_STANDARD_SHIPPING_CENTS],
    ["Priority shipping upgrade", STORE_PRIORITY_UPGRADE_CENTS],
  ];
}

export function paidSessionShippingChargeRows(session) {
  const metadata = session?.metadata;
  const baseShippingCents = session?.total_details?.amount_shipping;
  if (
    session?.status !== "complete" ||
    session?.payment_status !== "paid" ||
    metadata?.fulfillment_method !== "shipping" ||
    metadata?.shipping_upgrade_cents !== String(STORE_PRIORITY_UPGRADE_CENTS) ||
    baseShippingCents !== STORE_STANDARD_SHIPPING_CENTS
  ) {
    return [];
  }

  return shippingChargeRows(
    metadata.fulfillment_option_id,
    baseShippingCents + Number(metadata.shipping_upgrade_cents)
  );
}
