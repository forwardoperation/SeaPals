import assert from "node:assert/strict";
import test from "node:test";
import {
  paidSessionShippingChargeRows,
  shippingChargeRows,
} from "./shippingChargeRows.mjs";

const priorityRows = [
  ["Standard shipping & handling", 1000],
  ["Priority shipping upgrade", 1000],
];

const paidPrioritySession = {
  status: "complete",
  payment_status: "paid",
  currency: "usd",
  total_details: { amount_shipping: 1000 },
  metadata: {
    fulfillment_method: "shipping",
    fulfillment_option_id: "priority-upgrade",
    shipping_upgrade_cents: "1000",
  },
};

test("only new Priority orders have itemized shipping charges", () => {
  assert.deepEqual(shippingChargeRows("priority-upgrade", 2000, "Shipping"), priorityRows);
  const unchangedCharges = [
    ["standard", 2000],
    ["priority", 1500],
    ["priority", 3500],
    ["priority-upgrade", 1900],
  ];
  for (const [id, cents] of unchangedCharges) {
    assert.deepEqual(shippingChargeRows(id, cents, "Shipping"), [["Shipping", cents]]);
  }
});

test("customer confirmation itemizes a completed paid Priority checkout", () => {
  assert.deepEqual(paidSessionShippingChargeRows(paidPrioritySession), priorityRows);
});

test("customer confirmation suppresses incomplete or legacy charge breakdowns", () => {
  const metadata = paidPrioritySession.metadata;
  for (const session of [
    null,
    { ...paidPrioritySession, payment_status: "unpaid" },
    { ...paidPrioritySession, status: "open" },
    { ...paidPrioritySession, total_details: {} },
    { ...paidPrioritySession, total_details: { amount_shipping: 2000 } },
    { ...paidPrioritySession, metadata: { ...metadata, shipping_upgrade_cents: undefined } },
    { ...paidPrioritySession, metadata: { ...metadata, shipping_upgrade_cents: "500" } },
    { ...paidPrioritySession, metadata: { ...metadata, fulfillment_option_id: "priority" } },
    { ...paidPrioritySession, metadata: { ...metadata, fulfillment_method: "pickup" } },
  ]) {
    assert.deepEqual(paidSessionShippingChargeRows(session), []);
  }
});
