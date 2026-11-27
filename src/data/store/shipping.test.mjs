import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultStoreShippingOptionId,
  STORE_MAX_SHIPPING_WEIGHT_OUNCES,
  storeShippingOptionDefinitions,
} from "./shipping.js";

test("Standard shipping is $10, Priority adds $10, and scheduled pickup is free", () => {
  assert.equal(defaultStoreShippingOptionId, "standard");
  assert.equal(STORE_MAX_SHIPPING_WEIGHT_OUNCES, 128);
  assert.deepEqual(
    storeShippingOptionDefinitions.map(({ id, fulfillmentMethod, amountCents }) => ({
      id,
      fulfillmentMethod,
      amountCents,
    })),
    [
      { id: "standard", fulfillmentMethod: "shipping", amountCents: 1000 },
      { id: "priority-upgrade", fulfillmentMethod: "shipping", amountCents: 2000 },
      { id: "pickup-elverson-pa", fulfillmentMethod: "pickup", amountCents: 0 },
    ]
  );
});
