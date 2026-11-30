import test from "node:test";
import assert from "node:assert/strict";
import { storeProductDefinitions } from "../../data/store/products.js";
import { quoteCart } from "./cart.mjs";
import { buildStoreOrderReservationArguments } from "./inventory.mjs";
import { createStripeCheckoutSession } from "./stripe.mjs";

const products = storeProductDefinitions.map((product) => ({
  ...product, available: true, priceCents: product.defaultPriceCents,
}));
const promoCode = "1a2b-3c4d 5e6f-7809";
const line = (productId, quantity = 1) => ({ productId, quantity });

test("one code adds six packs per Starter Kit order and leaves paid packs and total intact", () => {
  for (const cart of [
    [line("starter-kit")],
    [line("starter-kit", 2)],
    [line("reef-dive-pack"), line("coral-garden", 5), line("starter-kit", 2)],
  ]) {
    const paid = quoteCart(cart, products);
    const withGift = quoteCart(cart, products, { promoCode });
    const gift = withGift.items.at(-1);
    assert.equal(withGift.promoCode, "1A2B3C4D5E6F7809");
    assert.deepEqual(withGift.items.slice(0, -1), paid.items);
    assert.equal(gift.sku, "SP-PACK-REEF");
    assert.equal(gift.isPromoReward, true);
    assert.equal(gift.quantity, 6);
    assert.equal(gift.unitAmountCents, 0);
    assert.equal(withGift.totalCents, paid.totalCents);
    assert.equal(withGift.shippingWeightOunces, paid.shippingWeightOunces + 8 * 6);
    assert.equal(withGift.fulfillmentType, "mixed");
    assert.deepEqual(buildStoreOrderReservationArguments({ quote: withGift }).p_items,
      buildStoreOrderReservationArguments({ quote: paid }).p_items);
  }
});

test("ineligible carts, malformed codes, and unavailable gifts cannot start promo checkout", () => {
  for (const cart of [
    [line("reef-dive-pack")],
    [line("coral-garden", 2)],
    [line("coral-garden"), line("blue-water"), line("reef-dive-pack")],
  ]) {
    assert.throws(() => quoteCart(cart, products, { promoCode }), { code: "promo_ineligible" });
    assert.equal(quoteCart(cart, products).items.some((item) => item.isPromoReward), false);
  }
  const freeStarter = products.map((p) => p.id === "starter-kit" ? { ...p, priceCents: 0 } : p);
  assert.throws(() => quoteCart([line("starter-kit")], freeStarter, { promoCode }), { code: "promo_ineligible" });
  for (const invalid of ["not-a-code", "---", 12345, {}, ["1234567890123456"]]) {
    assert.throws(() => quoteCart([line("starter-kit")], products, { promoCode: invalid }),
      { code: "invalid_promo_code" });
  }
  assert.throws(() => quoteCart([line("starter-kit")], products.filter((p) => p.id !== "reef-dive-pack"), { promoCode }),
    { code: "promo_reward_unavailable" });
  const forgedReward = { ...line("reef-dive-pack"), isPromoReward: true, quantity: 2, unitAmountCents: 0 };
  const ordinary = quoteCart([forgedReward], products);
  assert.equal(ordinary.promoCode, null);
  assert.equal(ordinary.items[0].lineTotalCents, 2000);
});

test("hosted payment shows a separate zero-price line without transmitting the bearer code", async (t) => {
  let form;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    form = new URLSearchParams(options.body);
    return Response.json({ id: "cs_test_reef", url: "https://checkout.stripe.com/test" });
  });
  const oldKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_reef";
  t.after(() => {
    if (oldKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = oldKey;
  });
  const quote = quoteCart([line("starter-kit"), line("reef-dive-pack")], products, { promoCode });
  await createStripeCheckoutSession({
    order: { id: "00000000-0000-4000-8000-000000000001", orderNumber: "SP-TEST",
      inventoryReservationExpiresAt: new Date(Date.now() + 3600000).toISOString() },
    quote,
    configuration: { paymentMethodConfiguration: "pmc_test", allowPromotionCodes: false, allowedCountries: ["US"] },
    returnOrigin: "https://searealm.com",
  });
  assert.equal(form.get("line_items[1][price_data][unit_amount]"), "1000");
  assert.equal(form.get("line_items[2][price_data][unit_amount]"), "0");
  assert.equal(form.get("line_items[2][quantity]"), "6");
  assert.equal(form.get("metadata[reef_promo_packs]"), "6");
  assert.equal(form.get("metadata[fulfillment_type]"), "mixed");
  assert.equal(form.toString().includes(quote.promoCode), false);
});
