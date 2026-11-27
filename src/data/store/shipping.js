export const STORE_STANDARD_SHIPPING_CENTS = 1000;
export const STORE_PRIORITY_UPGRADE_CENTS = 1000;
export const STORE_MAX_SHIPPING_WEIGHT_OUNCES = 128;

export const storeShippingOptionDefinitions = Object.freeze([
  Object.freeze({
    id: "standard",
    displayName: "Standard Shipping & Handling",
    shortName: "Standard",
    description:
      "Economy carrier service after production; estimated 2–7 business days in transit.",
    fulfillmentMethod: "shipping",
    amountCents: STORE_STANDARD_SHIPPING_CENTS,
    deliveryEstimateMinDays: 2,
    deliveryEstimateMaxDays: 7,
  }),
  Object.freeze({
    id: "priority-upgrade",
    displayName: "USPS Priority Mail",
    shortName: "Priority",
    description: "Estimated 2–3 business days in transit after dispatch.",
    fulfillmentMethod: "shipping",
    amountCents: STORE_STANDARD_SHIPPING_CENTS + STORE_PRIORITY_UPGRADE_CENTS,
    deliveryEstimateMinDays: 2,
    deliveryEstimateMaxDays: 3,
  }),
  Object.freeze({
    id: "pickup-elverson-pa",
    displayName: "Scheduled pickup — Elverson, PA",
    shortName: "Scheduled pickup",
    description:
      "Free scheduled pickup. We will email after your order is built to arrange a pickup time.",
    fulfillmentMethod: "pickup",
    pickupLocation: "Elverson, PA",
    amountCents: 0,
    deliveryEstimateMinDays: null,
    deliveryEstimateMaxDays: null,
  }),
]);

export const defaultStoreShippingOptionId = "standard";
