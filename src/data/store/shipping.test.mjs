import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultStoreShippingOptionId,
  STORE_MAX_SHIPPING_WEIGHT_OUNCES,
  storeShippingOptionDefinitions,
} from "./shipping.js";

test("the store offers $10 Standard shipping and free scheduled pickup", () => {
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
      { id: "pickup-elverson-pa", fulfillmentMethod: "pickup", amountCents: 0 },
    ]
  );
});
