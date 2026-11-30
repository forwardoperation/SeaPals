import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const schema = await readFile(new URL("../../../supabase/store-orders.sql", import.meta.url), "utf8");
const migration = await readFile(new URL("../../../supabase/store-preorders.sql", import.meta.url), "utf8");
const binderMigration = await readFile(new URL("../../../supabase/store-binders.sql", import.meta.url), "utf8");
const shippingMigration = await readFile(new URL("../../../supabase/store-flat-shipping.sql", import.meta.url), "utf8");

const catalog = {
  starter: ["starter-kit", "SP-KIT-STARTER", 4400],
  deck: ["coral-garden", "SP-DECK-CORAL-GARDEN", 2200],
  pack: ["deep-dive-pack", "SP-PACK-DEEP", 1000],
  reef: ["reef-dive-pack", "SP-PACK-REEF", 1000],
  dice: ["accessory-set", "SP-ACC-SET", 1200],
  binder: ["card-binder", "SP-MERCH-CARD-BINDER", 4000],
};
function item(key, quantity = 1) {
  const [product_id, sku, unit_amount_cents] = catalog[key];
  return {
    product_id, sku, unit_amount_cents, quantity,
    product_category: ["starter", "deck"].includes(key) ? "expansion-decks" : "dive-packs",
    product_name: product_id,
    deck_id: null,
    line_total_cents: unit_amount_cents * quantity,
  };
}

async function fixture({ legacy = false, manufacturing = false } = {}) {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  // PGlite provides gen_random_uuid in core, but cannot load Supabase's extension.
  await db.exec(schema.replace("create extension if not exists pgcrypto;", ""));
  await db.query("insert into store_inventory(sku,on_hand_quantity,reserved_quantity) select x,10,0 from unnest($1::text[]) as x", [Object.values(catalog).filter(([id]) => id !== "card-binder").map(([, sku]) => sku)]);
  if (manufacturing) {
    for (const file of ["manufacturing.sql", "manufacturing-inventory.sql", "manufacturing-dispatch.sql"]) {
      await db.exec(await readFile(new URL(`../../../supabase/${file}`, import.meta.url), "utf8"));
    }
  }
  if (!legacy) await db.exec(migration);
  const rpc = async (name, args) => {
    const entries = Object.entries(args);
    assert.match(name, /^[a-z_][a-z_0-9]*$/);
    const result = await db.query(`select * from ${name}(${entries.map(([key], i) => `${key} => $${i + 1}`).join(",")})`, entries.map(([, value]) => value));
    return result.rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key,
      value instanceof Date ? (key.endsWith("_date") || key.endsWith("_by") ? value.toISOString().slice(0, 10) : value.toISOString()) : value,
    ])));
  };
  const reserve = async (items, options = {}) => {
    const id = options.id ?? randomUUID();
    const subtotal = items.reduce((sum, row) => sum + row.line_total_cents, 0);
    const binder = items.some((row) => row.product_id === "card-binder");
    const shippingCents = options.pickup ? 0 : 1000;
    const args = {
      p_order_id: id, p_checkout_request_id: options.requestId ?? randomUUID(),
      p_order_number: `SP-${id}`, p_currency: "usd", p_payment_livemode: true,
      p_subtotal_cents: subtotal, p_production_option_id: options.expedited ? "expedited-production" : "standard-production",
      p_production_option_name: options.expedited ? "Expedited production" : "Standard production",
      p_production_max_business_days: options.expedited ? 1 : binder ? 25 : 5,
      p_production_cents: options.expedited ? 1000 : 0,
      p_fulfillment_method: options.pickup ? "pickup" : "shipping", p_fulfillment_option_id: options.pickup ? "pickup-elverson-pa" : "standard",
      p_fulfillment_option_name: options.pickup ? "Scheduled pickup" : "Standard Shipping & Handling", p_pickup_location: options.pickup ? "Elverson, PA" : null,
      p_shipping_cents: shippingCents, p_total_cents: subtotal + shippingCents + (options.expedited ? 1000 : 0),
      p_inventory_reserved_until: new Date(Date.now() + 3600000).toISOString(), p_items: JSON.stringify(items),
      ...options.args,
    };
    let name = options.legacy ? "reserve_store_order_inventory" : "reserve_store_order_with_preorders";
    if (Object.hasOwn(options, "promo")) {
      name = "reserve_store_order_with_promo_v2";
      args.p_promo_code = options.promo;
    }
    const [row] = await rpc(name, args);
    return { ...row, args };
  };
  const order = async (id) => (await db.query("select * from store_orders where id=$1", [id])).rows[0];
  const stock = async (key) => (await db.query("select * from store_inventory where sku=$1", [catalog[key][1]])).rows[0];
  const pay = async (row, paidAt = "2026-10-16T14:00:00Z", eventId = `evt_${randomUUID().replaceAll("-", "")}`) => {
    const session = `cs_test_${row.id.replaceAll("-", "")}`;
    await rpc("attach_store_checkout_session", { p_order_id: row.id, p_checkout_session_id: session, p_checkout_url: `https://checkout.stripe.com/c/pay/${session}` });
    return rpc("process_store_payment_event", {
      p_provider_event_id: eventId, p_event_type: "checkout.session.completed", p_event_created_at: paidAt,
      p_order_id: row.id, p_checkout_session_id: session, p_payment_intent_id: `pi_${row.id.replaceAll("-", "")}`,
      p_charge_id: `ch_${row.id.replaceAll("-", "")}`, p_payment_status: "paid", p_customer_email: "test@example.invalid",
      p_customer_name: "SQL Test", p_shipping_address: JSON.stringify({ country: "US" }), p_currency: "usd",
      p_subtotal_cents: row.args.p_subtotal_cents, p_production_option_id: row.args.p_production_option_id,
      p_production_option_name: row.args.p_production_option_name, p_production_max_business_days: row.args.p_production_max_business_days,
      p_production_cents: row.args.p_production_cents, p_shipping_cents: row.args.p_shipping_cents, p_tax_cents: 0, p_total_cents: row.args.p_total_cents,
      p_receipt_url: null, p_receipt_number: null, p_payment_livemode: row.args.p_payment_livemode,
    });
  };
  return { db, rpc, reserve, order, stock, pay };
}

test("printed promos follow shipped orders, terminal payment events and real Reef stock", async () => {
  const f = await fixture({ manufacturing: true });
  const migration = await readFile(new URL("../../../supabase/store-reef-promos.sql", import.meta.url), "utf8");
  const issue = async (id) => (await f.rpc("issue_store_promo_codes", { p_order: id }))[0].issue_store_promo_codes;
  try {
    // Upgrade the pre-promo binder RPC shape used by existing deployments.
    const beforePromo = binderMigration.replace(/  if p_items #>> '\{0,reef_promo_reserved\}'[\s\S]*?  end if;\r?\n/, "");
    assert.notEqual(beforePromo, binderMigration);
    await f.db.exec(beforePromo);
    const previous = await f.reserve([item("deck")]);
    await f.db.exec(migration);
    await f.db.exec(migration);
    const oldRetry = await f.reserve([item("deck")], { requestId: previous.args.p_checkout_request_id, promo: null });
    assert.equal(oldRetry.id, previous.id);
    await assert.rejects(f.reserve([item("deck")], { requestId: previous.args.p_checkout_request_id, promo: "0123456789ABCDEF" }), /store_checkout_request_conflict/);
    assert.equal((await f.rpc("check_store_inventory_contract_v8", {}))[0].check_store_inventory_contract_v8, true);
    const source = await f.reserve([item("starter", 2), item("deck")]);
    await f.pay(source);
    const sheets = await issue(source.id);
    assert.deepEqual(sheets.map(({ productId, unitIndex, codes }) => [productId, unitIndex, codes.length]), [
      ["starter-kit", 1, 6], ["starter-kit", 2, 6],
    ]);
    assert.deepEqual(await issue(source.id), sheets);
    const codes = sheets.flatMap((sheet) => sheet.codes);
    assert.equal(new Set(codes).size, 12);
    assert.ok(codes.every((code) => /^(?:[0-9A-F]{4}-){3}[0-9A-F]{4}$/.test(code)));
    await assert.rejects(f.reserve([item("starter")], { promo: codes[0] }), /store_promo_unavailable/);
    await f.db.query("update store_orders set fulfillment_status='shipped' where id=$1", [source.id]);
    assert.deepEqual(await issue(source.id), sheets);
    await assert.rejects(f.reserve([item("reef")], { promo: codes[0] }), /store_promo_ineligible/);
    await assert.rejects(f.reserve([item("deck")], { promo: codes[0] }), /store_promo_ineligible/);
    await assert.rejects(f.reserve([item("starter")], { promo: codes[0], args: { p_payment_livemode: false } }), /store_promo_unavailable/);

    const cart = [item("starter"), item("deck"), item("reef", 2)];
    const first = await f.reserve(cart, { promo: codes[0].toLowerCase().replaceAll("-", " ") });
    assert.equal(first.fulfillment_type, "mixed");
    assert.equal((await f.stock("reef")).reserved_quantity, 8);
    assert.deepEqual((await f.db.query("select quantity,unit_amount_cents from store_order_items where order_id=$1 and product_id='reef-dive-pack' order by is_promo_reward", [first.id])).rows, [
      { quantity: 2, unit_amount_cents: 1000 }, { quantity: 6, unit_amount_cents: 0 },
    ]);
    const retry = await f.reserve(cart, { requestId: first.args.p_checkout_request_id, promo: codes[0] });
    assert.equal(retry.id, first.id);
    assert.equal(retry.created, false);
    assert.equal((await f.stock("reef")).reserved_quantity, 8);
    await assert.rejects(f.reserve(cart, { requestId: first.args.p_checkout_request_id, promo: null }), /store_checkout_request_conflict/);
    await assert.rejects(f.reserve(cart, { requestId: first.args.p_checkout_request_id, promo: codes[1] }), /store_checkout_request_conflict/);
    await assert.rejects(f.reserve(cart, { requestId: first.args.p_checkout_request_id }), /store_checkout_request_conflict/);
    await assert.rejects(f.reserve(cart, { requestId: first.args.p_checkout_request_id, legacy: true }), /store_checkout_request_conflict/);
    await assert.rejects(f.reserve(cart, { promo: codes[0] }), /store_promo_unavailable/);
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: first.id, p_reason: "Checkout session expired" });
    assert.equal((await f.stock("reef")).reserved_quantity, 0);

    const second = await f.reserve([item("starter", 2)], { promo: codes[0] });
    assert.equal(second.fulfillment_type, "mixed");
    assert.equal((await f.stock("reef")).reserved_quantity, 6);
    await f.pay(second);
    assert.equal((await f.stock("reef")).on_hand_quantity, 4);
    assert.equal((await f.stock("reef")).reserved_quantity, 0);
    await assert.rejects(f.reserve([item("starter")], { promo: codes[0] }), /store_promo_unavailable/);
    const [redemption] = (await f.db.query("select state from store_reef_promo_redemptions where order_id=$1", [second.id])).rows;
    assert.equal(redemption.state, "redeemed");
    const [job] = (await f.db.query("select inventory_plan from manufacturing_orders where order_id=$1", [second.id])).rows;
    assert.equal(job.inventory_plan.find((row) => row.productId === "reef-dive-pack").quantity, 6);

    await f.db.query("update store_inventory set on_hand_quantity=1 where sku='SP-PACK-REEF'");
    await assert.rejects(f.reserve([item("starter")], { promo: codes[1] }), /store_inventory_unavailable/);
    assert.equal((await f.stock("starter")).reserved_quantity, 0);
    const [holds] = (await f.db.query("select count(*)::integer as count from store_reef_promo_redemptions where code=$1", [codes[1].replaceAll("-", "")])).rows;
    assert.equal(holds.count, 0);
    await f.db.query("update store_orders set dispute_id='dp_promo',dispute_updated_at=now(),dispute_status='under_review' where id=$1", [source.id]);
    await assert.rejects(f.reserve([item("starter")], { promo: codes[1] }), /store_promo_unavailable/);
    await f.db.query("update store_orders set dispute_status='won' where id=$1", [source.id]);
    await f.db.query("update store_orders set reef_promo_valid_from=now()-interval '30 days' where id=$1", [source.id]);
    await assert.rejects(f.reserve([item("starter")], { promo: codes[1] }), /store_promo_unavailable/);
    await f.db.exec("set role anon");
    await assert.rejects(issue(source.id), /permission denied/);
    await assert.rejects(f.db.query("select code from store_reef_promo_codes"), /permission denied/);
  } finally { await f.db.close(); }
});

test("a paid purchase independently queues promo sheets with stable codes and safe printer recovery", async () => {
  const f = await fixture({ manufacturing: true });
  const call = async (name, args) => (await f.rpc(name, args))[0][name];
  const claim = (token, allowTest = false) => call("claim_store_reef_promo_print", { p_token: token, p_allow_test: allowTest });
  const change = (order, token, action) => call("update_store_reef_promo_print", {
    p_order: order, p_token: token, p_action: action, p_issue: null,
  });
  const state = async (order) => (await f.db.query(
    "select status, sheet_count, updated_at::text as revision from store_reef_promo_print_jobs where order_id=$1", [order]
  )).rows[0];
  const act = async (order, action) => call("admin_store_reef_promo_print", {
    p_order: order, p_action: action, p_expected: (await state(order)).revision,
  });
  try {
    for (const name of ["store-reef-promos.sql", "store-reef-promo-prints.sql"]) {
      await f.db.exec(await readFile(new URL(`../../../supabase/${name}`, import.meta.url), "utf8"));
    }
    assert.equal(await call("check_store_reef_promo_contract_v3", {}), true);
    assert.equal(await call("check_store_reef_promo_contract_v2", {}), true); // Existing readiness clients.
    await f.db.exec("alter table store_reef_promo_print_jobs disable trigger activate_manual_reef_promo_print");
    assert.equal(await call("check_store_reef_promo_contract_v3", {}), false);
    await f.db.exec("alter table store_reef_promo_print_jobs enable trigger activate_manual_reef_promo_print");
    const packOrder = await f.reserve([item("reef")]);
    await f.pay(packOrder);
    const deckOrder = await f.reserve([item("deck")]);
    await f.pay(deckOrder);
    assert.equal(await state(deckOrder.id), undefined);
    assert.deepEqual(await call("issue_store_promo_codes", { p_order: deckOrder.id }), []);
    const stockJob = randomUUID();
    await f.rpc("manufacturing_create_stock_job", { p_id: stockJob, p_items: JSON.stringify([{ productId: "starter-kit", quantity: 2 }]) });
    assert.equal(await state(packOrder.id), undefined);
    assert.equal(await state(stockJob), undefined);

    const source = await f.reserve([item("starter", 2), item("deck")]);
    assert.equal(await state(source.id), undefined);
    await f.pay(source);
    assert.equal((await state(source.id)).status, "queued");
    assert.equal((await state(source.id)).sheet_count, 2);
    assert.equal((await f.db.query("select count(*)::integer as n from store_reef_promo_codes where source_order_id=$1", [source.id])).rows[0].n, 12);
    assert.equal((await f.db.query("select print_requested_at from manufacturing_orders where order_id=$1", [source.id])).rows[0].print_requested_at, null);
    await f.rpc("manufacturing_publish", { p_id: "legacy-art", p_manifest: '{"promoInsertVersion":"reef-dive-promo-v2"}' });
    assert.equal(await claim(randomUUID()), null);
    await f.rpc("manufacturing_publish", { p_id: "promo-art", p_manifest: '{"promoInsertVersion":"reef-dive-promo-v3"}' });
    const firstToken = randomUUID();
    const first = await claim(firstToken);
    assert.equal(first.order_id, source.id);
    assert.equal(first.release_id, "promo-art");
    assert.equal(first.lease_token, firstToken);
    assert.deepEqual(first.sheets.map((sheet) => sheet.codes.length), [6, 6]);
    assert.equal(await claim(randomUUID()), null);
    assert.equal(await change(source.id, firstToken, "start"), true);
    await f.db.query("update store_reef_promo_print_jobs set leased_until=now()-interval '1 minute' where order_id=$1", [source.id]);
    assert.equal(await claim(randomUUID()), null);
    assert.equal((await state(source.id)).status, "needs_review");
    await act(source.id, "confirm");
    assert.equal((await state(source.id)).status, "submitted");
    await act(source.id, "reprint");
    const secondToken = randomUUID();
    const retry = await claim(secondToken);
    assert.deepEqual(retry.sheets, first.sheets);
    assert.equal(await change(source.id, secondToken, "heartbeat"), true);
    assert.equal(await change(source.id, secondToken, "start"), true);
    assert.equal(await change(source.id, secondToken, "done"), true);
    assert.equal((await state(source.id)).status, "submitted");

    const testOrder = await f.reserve([item("starter")], { pickup: true, args: { p_payment_livemode: false } });
    await f.pay(testOrder);
    assert.equal(await claim(randomUUID()), null);
    const testJob = await claim(randomUUID(), true);
    assert.equal(testJob.order_id, testOrder.id);
    await f.db.query("update store_orders set fulfillment_status='ready_for_pickup' where id=$1", [testOrder.id]);
    const activation = (await f.order(testOrder.id)).reef_promo_valid_from;
    assert.ok(activation);
    await f.db.query("update store_orders set fulfillment_status='picked_up' where id=$1", [testOrder.id]);
    assert.equal((await f.order(testOrder.id)).reef_promo_valid_from.getTime(), activation.getTime());
    const testCode = testJob.sheets[0].codes[0];
    await assert.rejects(f.reserve([item("starter")], { promo: testCode }), /store_promo_unavailable/);
    const races = await Promise.allSettled([1, 2].map(() =>
      f.reserve([item("starter")], { promo: testCode, args: { p_payment_livemode: false } })
    ));
    assert.equal(races.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.match(races.find((attempt) => attempt.status === "rejected").reason.message, /store_promo_unavailable/);

    await f.db.exec("set role authenticated");
    await assert.rejects(claim(randomUUID()), /permission denied/);
    await assert.rejects(f.db.query("select * from store_reef_promo_print_jobs"), /permission denied/);
  } finally { await f.db.close(); }
});

test("manual sheets create no orders, activate on submission or confirmation, and reprint the same codes", async () => {
  const f = await fixture({ manufacturing: true });
  const call = async (name, args) => (await f.rpc(name, args))[0][name];
  const request = (id, live) => call("request_manual_reef_promo_print", { p_request_id: id, p_livemode: live });
  const list = () => call("list_manual_reef_promo_prints", { p_limit: 10 });
  const claim = (allowTest) => call("claim_store_reef_promo_print", { p_token: randomUUID(), p_allow_test: allowTest });
  const update = (job, action) => call("update_store_reef_promo_print", {
    p_order: job.job_id, p_token: job.lease_token, p_action: action, p_issue: null,
  });
  const review = async (id, action, kind = "manual") => call("admin_store_reef_promo_print", {
    p_order: id, p_expected: (await list()).find((job) => job.job_id === id).updated_at, p_action: action, p_kind: kind,
  });
  try {
    for (const name of ["store-reef-promos.sql", "store-reef-promo-prints.sql"]) {
      await f.db.exec(await readFile(new URL(`../../../supabase/${name}`, import.meta.url), "utf8"));
    }
    // Force the first two distinct UUIDs to share their printed reference.
    await f.db.exec(`create sequence manual_reference_test;
      alter table store_reef_promo_manual_batches alter column id set default
      (case nextval('manual_reference_test') when 1 then 'abcdef12-0000-4000-8000-000000000001'::uuid
       when 2 then 'abcdef12-0000-4000-8000-000000000002'::uuid else gen_random_uuid() end);`);
    const testJob = await request(randomUUID(), false);
    const id = randomUUID();
    const [live, duplicate] = await Promise.all([request(id, true), request(id, true)]);
    assert.deepEqual(duplicate, live);
    assert.deepEqual(await request(id, false), live);
    assert.notEqual(live.job_id, testJob.job_id);
    assert.equal(testJob.order_number, "PROMO-ABCDEF12");
    assert.notEqual(live.order_number, testJob.order_number);
    assert.equal(live.request_id, id);
    assert.equal(live.sheet_count, 1);
    assert.equal(live.status, "queued");
    assert.equal(live.job_kind, "manual");
    assert.match(live.order_number, /^PROMO-[0-9A-F]{8}$/);
    assert.equal(live.valid_from, null);
    assert.equal(live.livemode, true);
    assert.equal(Object.hasOwn(live, "codes"), false);
    assert.deepEqual((await list()).map((job) => job.job_id), [live.job_id, testJob.job_id]);
    assert.deepEqual((await f.db.query("select (select count(*)::int from store_orders) orders, (select count(*)::int from manufacturing_orders) workshop, (select count(*)::int from store_reef_promo_codes where manual_batch_id is not null) codes")).rows, [
      { orders: 0, workshop: 0, codes: 12 },
    ]);
    await f.rpc("manufacturing_publish", { p_id: "promo-v2", p_manifest: '{"promoInsertVersion":"reef-dive-promo-v2"}' });
    assert.equal(await claim(true), null);
    await f.rpc("manufacturing_publish", { p_id: "promo-v3", p_manifest: '{"promoInsertVersion":"reef-dive-promo-v3"}' });
    const first = await claim(false);
    assert.equal(first.job_id, live.job_id);
    assert.equal(first.order_id, null);
    assert.equal(first.job_kind, "manual");
    assert.equal(first.release_id, "promo-v3");
    assert.equal(first.order_number, live.order_number);
    const [sheet] = first.sheets;
    assert.equal(sheet.productId, "starter-kit");
    assert.equal(sheet.unitIndex, 1);
    assert.equal(new Set(sheet.codes).size, 6);
    assert.equal(await claim(false), null);
    await update(first, "start");
    await update(first, "heartbeat");
    await assert.rejects(f.reserve([item("starter")], { promo: sheet.codes[0] }), /store_promo_unavailable/);
    await update(first, "done");
    await update(first, "done");
    const activation = (await list()).find((job) => job.job_id === live.job_id).valid_from;
    assert.ok(activation);
    await assert.rejects(review(live.job_id, "reprint", "order"), /Reload the order/);
    await review(live.job_id, "reprint");
    const reprint = await claim(false);
    assert.deepEqual(reprint.sheets, first.sheets);
    await update(reprint, "start");
    await update(reprint, "done");
    assert.equal((await list()).find((job) => job.job_id === live.job_id).valid_from, activation);
    await assert.rejects(f.reserve([item("deck")], { promo: sheet.codes[0] }), /store_promo_ineligible/);
    const reserved = await f.reserve([item("starter")], { promo: sheet.codes[0] });
    assert.equal((await f.stock("reef")).reserved_quantity, 6);
    await assert.rejects(f.reserve([item("starter")], { promo: sheet.codes[0] }), /store_promo_unavailable/);
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: reserved.id, p_reason: "Checkout session expired" });

    const testPrint = await claim(true);
    assert.equal(testPrint.job_id, testJob.job_id);
    await update(testPrint, "start");
    await update(testPrint, "block");
    const testCode = testPrint.sheets[0].codes[0];
    const testCart = { promo: testCode, args: { p_payment_livemode: false } };
    await assert.rejects(f.reserve([item("starter")], testCart), /store_promo_unavailable/);
    const confirmed = await review(testJob.job_id, "confirm");
    assert.ok(confirmed.valid_from);
    await assert.rejects(f.reserve([item("starter")], { promo: testCode }), /store_promo_unavailable/);
    await f.pay(await f.reserve([item("starter")], testCart));
    assert.equal((await f.stock("reef")).on_hand_quantity, 4);
    await f.db.query("update store_reef_promo_manual_batches set valid_from=now()-interval '30 days' where id=$1", [live.job_id]);
    await assert.rejects(f.reserve([item("starter")], { promo: sheet.codes[1] }), /store_promo_unavailable/);
    await f.db.exec("set role authenticated");
    await assert.rejects(request(randomUUID(), true), /permission denied/);
    await assert.rejects(list(), /permission denied/);
    await assert.rejects(f.db.query("select * from store_reef_promo_manual_batches"), /permission denied/);
    await assert.rejects(f.db.query("select read_store_reef_promo_sheets(null, $1)", [live.job_id]), /permission denied/);
  } finally { await f.db.close(); }
});

test("SQL outsourced binders accept orders without a stock cap and keep a five-calendar-week deadline", async () => {
  const f = await fixture();
  try {
    assert.equal(await f.stock("binder"), undefined);
    // More than the usual ten-unit ATP capacity, without any binder stock row.
    const first = await f.reserve([item("binder", 8)]);
    const second = await f.reserve([item("binder", 8)], { pickup: true });
    const third = await f.reserve([item("binder", 8)]);
    assert.equal(first.fulfillment_type, "regular");
    assert.equal(first.expedited_capacity_state, "not_applicable");
    await f.pay(first, "2026-11-14T15:00:00Z"); // Saturday, exactly five weeks to Dec 19.
    await f.pay(second, "2026-11-14T15:00:00Z");
    assert.equal((await f.order(first.id)).inventory_state, "committed");
    assert.equal((await f.order(second.id)).shipping_cents, 0);
    assert.equal(await f.stock("binder"), undefined);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-11-20T15:00:00Z" }), []);
    const reminders = await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-18T14:00:00Z" });
    assert.equal(reminders.length, 2);
    assert.ok(reminders.every((row) => row.due_date === "2026-12-19"));
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: third.id, p_reason: "Checkout session creation failed" });
    assert.equal((await f.order(third.id)).inventory_state, "released");
    assert.equal((await f.stock("pack")).on_hand_quantity, 10);
    assert.equal((await f.stock("pack")).reserved_quantity, 0);
  } finally { await f.db.close(); }
});

test("SQL rejects binder rush service, mixed orders, wrong shipping and a false five-day promise", async () => {
  const f = await fixture();
  try {
    await assert.rejects(f.reserve([item("binder")], { expedited: true }), /store_binder_fulfillment_invalid/);
    await assert.rejects(f.reserve([item("binder"), item("pack")]), /store_binder_fulfillment_invalid/);
    await assert.rejects(f.reserve([item("binder")], { args: { p_production_max_business_days: 5 } }), /store_binder_fulfillment_invalid/);
    await assert.rejects(f.reserve([item("binder")], { args: { p_fulfillment_option_id: "priority" } }), /store_binder_fulfillment_invalid/);
    await assert.rejects(f.reserve([item("binder")], { args: { p_shipping_cents: 2000, p_total_cents: 6000 } }), /store_binder_fulfillment_invalid/);
    await assert.rejects(f.reserve([item("pack")], { args: { p_production_max_business_days: 25 } }), /Invalid store order production option/);
    await assert.rejects(f.reserve([{ ...item("pack"), sku: "SP-MERCH-CARD-BINDER" }]), /store_binder_fulfillment_invalid/);
  } finally { await f.db.close(); }
});

test("flat shipping migration accepts new binder quotes and preserves outstanding checkouts", async () => {
  const f = await fixture();
  try {
    // Start with the reservation rule installed by the original binder rollout.
    await f.db.exec(binderMigration.replace("p_shipping_cents in (999, 1000)", "p_shipping_cents = 999"));
    const legacy = await f.reserve([item("binder")], { args: { p_shipping_cents: 999, p_total_cents: 4999 } });
    await assert.rejects(f.reserve([item("binder")]), /store_binder_fulfillment_invalid/);
    await f.db.exec(shippingMigration);
    await f.db.exec(shippingMigration);
    const current = await f.reserve([item("binder", 2)]);
    await f.pay(legacy);
    await f.pay(current);
    assert.equal((await f.order(legacy.id)).shipping_cents, 999);
    assert.equal((await f.order(current.id)).shipping_cents, 1000);
  } finally { await f.db.close(); }
});

test("SQL preorders persist item policy and mixed-cart holiday scheduling without replenishing ATP", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.rpc("check_store_inventory_contract_v8", {}))[0].check_store_inventory_contract_v8, true);
    const r = await f.reserve([item("starter"), item("pack")]);
    assert.equal(r.fulfillment_type, "mixed");
    assert.equal(r.preorder_campaign_id, "christmas-2026");
    assert.equal(r.preorder_delivery_by, "2026-12-24");
    assert.equal(r.preorder_fulfillment_date, "2026-12-11");
    assert.equal(r.preorder_delivery_guaranteed, null);
    assert.equal((await f.stock("starter")).reserved_quantity, 1);
    assert.equal((await f.stock("pack")).reserved_quantity, 1);
    const items = (await f.db.query("select product_id,fulfillment_type,preorder_campaign_id from store_order_items where order_id=$1 order by product_id", [r.id])).rows;
    assert.deepEqual(items, [
      { product_id: "deep-dive-pack", fulfillment_type: "regular", preorder_campaign_id: null },
      { product_id: "starter-kit", fulfillment_type: "preorder", preorder_campaign_id: "christmas-2026" },
    ]);
    await f.pay(r);
    assert.equal((await f.order(r.id)).preorder_delivery_guaranteed, true);
    assert.equal((await f.stock("starter")).on_hand_quantity, 9);
    assert.equal((await f.stock("starter")).reserved_quantity, 0);
    assert.equal((await f.stock("pack")).on_hand_quantity, 9);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-10-22T14:00:00Z" }), []);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T13:59:00Z" }), []);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T14:00:00Z" }), [{ order_id: r.id, due_date: "2026-12-11" }]);
    await f.db.exec(migration);
    assert.equal((await f.stock("starter")).on_hand_quantity, 9);
    assert.equal((await f.order(r.id)).preorder_delivery_guaranteed, true);
  } finally { await f.db.close(); }
});

test("SQL reservation retries, conflicting policy, capacity exhaustion, and release remain atomic", async () => {
  const f = await fixture();
  try {
    const first = await f.reserve([item("deck", 8)]);
    const [retry] = await f.rpc("reserve_store_order_with_preorders", first.args);
    assert.equal(retry.id, first.id);
    assert.equal(retry.created, false);
    assert.equal((await f.stock("deck")).reserved_quantity, 8);
    await assert.rejects(f.rpc("reserve_store_order_with_preorders", { ...first.args, p_shipping_cents: 1100, p_total_cents: first.args.p_total_cents + 100 }), /store_checkout_request_conflict/);
    const results = await Promise.allSettled([f.reserve([item("deck", 2)]), f.reserve([item("deck", 2)])]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.match(results.find((r) => r.status === "rejected").reason.message, /store_inventory_unavailable/);
    assert.equal((await f.stock("deck")).reserved_quantity, 10);
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: first.id, p_reason: "Checkout session creation failed" });
    assert.equal((await f.stock("deck")).reserved_quantity, 2);
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: first.id, p_reason: "Checkout session creation failed" });
    assert.equal((await f.stock("deck")).reserved_quantity, 2);
    await assert.rejects(f.rpc("reserve_store_order_with_preorders", first.args), /store_checkout_request_closed/);
    await assert.rejects(f.reserve([{ ...item("starter"), fulfillment_type: "regular" }]), /Invalid store preorder item policy/);
    await assert.rejects(f.reserve([{ ...item("starter"), preorder_fulfillment_date: "2026-10-23" }]), /Invalid store preorder item policy/);
    await assert.rejects(f.reserve([{ ...item("starter"), preorder_cutoff_at: "2026-12-12T05:00:00Z" }]), /Invalid store preorder item policy/);
    await assert.rejects(f.reserve([{ ...item("starter"), preorder_delivery_by: "2026-12-25" }]), /Invalid store preorder item policy/);
    await assert.rejects(f.reserve([item("starter")], { expedited: true }), /store_preorder_expedited_unavailable/);
    assert.equal((await f.stock("starter")).reserved_quantity, 0);
  } finally { await f.db.close(); }
});

test("SQL only grants Christmas delivery for payment before cutoff; regular packs keep the weekday schedule", async () => {
  const f = await fixture();
  try {
    const early = await f.reserve([item("deck")]);
    const late = await f.reserve([item("starter")]);
    const regular = await f.reserve([item("pack"), item("dice")]);
    await f.pay(early, "2026-12-11T04:59:59Z");
    await f.pay(late, "2026-12-11T05:00:00Z");
    await f.pay(regular, "2026-10-16T14:00:00Z");
    assert.equal((await f.order(early.id)).preorder_delivery_guaranteed, true);
    assert.equal((await f.order(late.id)).preorder_delivery_guaranteed, false);
    assert.equal((await f.order(regular.id)).fulfillment_type, "regular");
    assert.equal((await f.order(regular.id)).preorder_delivery_guaranteed, null);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-10-22T14:00:00Z" }), [{ order_id: regular.id, due_date: "2026-10-23" }]);
    await f.db.query("update store_order_notifications set sent_at=now() where order_id=$1", [regular.id]);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-11T14:00:00Z" }), [{ order_id: early.id, due_date: "2026-12-11" }]);
    await assert.rejects(f.db.query("update store_orders set preorder_delivery_by='2026-12-23' where id=$1", [early.id]), /preorder snapshots are immutable/);
    await assert.rejects(f.db.query("update store_orders set preorder_delivery_guaranteed=false where id=$1", [early.id]), /delivery promise is immutable/);
  } finally { await f.db.close(); }
});

test("SQL full preorder refunds cancel fulfillment and retain paid ATP; duplicate events do not change quantities", async () => {
  const f = await fixture();
  try {
    const r = await f.reserve([item("starter"), item("pack")]);
    await f.pay(r);
    const refund = {
      p_provider_event_id: "evt_refund_preorder", p_event_type: "refund.created", p_event_created_at: "2026-10-17T14:00:00Z",
      p_order_id: r.id, p_refund_id: "re_preorder", p_refund_status: "succeeded", p_refund_pending_reason: null,
      p_refund_failure_reason: null, p_amount_cents: r.args.p_total_cents, p_currency: "usd", p_refund_created_at: "2026-10-17T14:00:00Z",
      p_payment_intent_id: `pi_${r.id.replaceAll("-", "")}`, p_charge_id: `ch_${r.id.replaceAll("-", "")}`, p_payment_livemode: true,
    };
    await f.rpc("process_store_refund_event", refund);
    await f.rpc("process_store_refund_event", refund);
    const order = await f.order(r.id);
    assert.equal(order.payment_status, "refunded");
    assert.equal(order.fulfillment_status, "cancelled");
    assert.equal(order.inventory_state, "committed");
    assert.equal(order.preorder_delivery_guaranteed, true);
    assert.equal((await f.stock("starter")).on_hand_quantity, 9);
    assert.equal((await f.stock("starter")).reserved_quantity, 0);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T14:00:00Z" }), []);
  } finally { await f.db.close(); }
});

test("SQL migration upgrades explicit legacy preorder markers and preserves ordinary historical orders", async () => {
  const f = await fixture({ legacy: true });
  try {
    const ordinary = await f.reserve([item("starter")], { legacy: true });
    const marked = await f.reserve([{ ...item("deck"), product_name: "Coral Garden Deck (pre-order)" }, item("pack")], { legacy: true });
    await f.pay(marked);
    await f.db.query("insert into store_order_notifications(order_id,notification_type) values($1,'merchant_fulfillment_due')", [marked.id]);
    await f.db.exec(migration);
    await f.db.exec(migration);
    assert.equal((await f.order(ordinary.id)).fulfillment_type, "regular");
    assert.equal((await f.order(marked.id)).fulfillment_type, "mixed");
    assert.equal((await f.order(marked.id)).preorder_delivery_guaranteed, true);
    assert.equal((await f.stock("deck")).on_hand_quantity, 9);
    assert.equal((await f.stock("starter")).reserved_quantity, 1);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-10-22T14:00:00Z" }), []);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T13:59:00Z" }), []);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T14:00:00Z" }), [{ order_id: marked.id, due_date: "2026-12-11" }]);
    // The live old backend can finish/retry during the migration/deploy gap.
    const [retry] = await f.rpc("reserve_store_order_inventory", ordinary.args);
    assert.equal(retry.id, ordinary.id);
    assert.equal((await f.order(ordinary.id)).fulfillment_type, "regular");
    const oldAppNewOrder = await f.reserve([item("starter"), item("dice")], { legacy: true });
    assert.equal((await f.order(oldAppNewOrder.id)).fulfillment_type, "mixed");
    assert.equal((await f.db.query("select fulfillment_type from store_order_items where order_id=$1 and product_id='starter-kit'", [oldAppNewOrder.id])).rows[0].fulfillment_type, "preorder");
    const oldRegular = await f.reserve([item("pack")], { legacy: true });
    assert.equal((await f.order(oldRegular.id)).fulfillment_type, "regular");
    await assert.rejects(f.reserve([item("starter")], { legacy: true, expedited: true }), /store_preorder_expedited_unavailable/);
  } finally { await f.db.close(); }
});

test("SQL expired preorder reservations need verification, remain bounded and release once", async () => {
  const f = await fixture();
  try {
    const r = await f.reserve([item("starter"), item("pack")]);
    await f.db.query("update store_orders set inventory_reserved_until=now()-interval '1 minute' where id=$1", [r.id]);
    assert.deepEqual(await f.rpc("list_overdue_store_inventory_reservations", { p_limit: 10 }), [{ order_id: r.id }]);
    assert.equal((await f.stock("starter")).reserved_quantity, 1);
    const [claim] = await f.rpc("claim_overdue_store_inventory_reservation", { p_order_id: r.id, p_claim_token: randomUUID(), p_lease_seconds: 180 });
    assert.equal(claim.claim_status, "claimed");
    assert.equal((await f.stock("starter")).reserved_quantity, 1);
    await assert.rejects(f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: r.id, p_reason: "Clock expired" }), /verified terminal reason/);
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: r.id, p_reason: "Stripe-confirmed terminal unpaid" });
    await f.rpc("fail_store_order_checkout_and_release_inventory", { p_order_id: r.id, p_reason: "Stripe-confirmed terminal unpaid" });
    assert.equal((await f.stock("starter")).on_hand_quantity, 10);
    assert.equal((await f.stock("starter")).reserved_quantity, 0);
    assert.equal((await f.stock("pack")).reserved_quantity, 0);
    assert.equal((await f.order(r.id)).inventory_state, "released");
    assert.equal((await f.order(r.id)).preorder_delivery_guaranteed, null);
    await f.db.exec("set role anon");
    await assert.rejects(f.rpc("reserve_store_order_with_preorders", r.args), /permission denied/);
    await f.db.exec("reset role");
    await f.db.exec("set role service_role");
    const [ready] = await f.rpc("check_store_inventory_contract_v8", {});
    assert.equal(ready.check_store_inventory_contract_v8, true);
    await f.reserve([item("pack")]);
    await f.db.exec("reset role");
  } finally { await f.db.close(); }
});

test("SQL retargets completed legacy reminders once while preserving purchase and real holiday notifications", async () => {
  const f = await fixture({ legacy: true });
  try {
    const sent = await f.reserve([{ ...item("starter"), product_name: "Starter Kit (pre-order)" }], { legacy: true });
    const pending = await f.reserve([{ ...item("deck"), product_name: "Deck (pre-order)" }], { legacy: true });
    const holiday = await f.reserve([{ ...item("deck"), product_name: "Deck (pre-order)" }], { legacy: true });
    const regular = await f.reserve([item("pack")], { legacy: true });
    for (const row of [sent, pending, holiday, regular]) await f.pay(row);
    await f.db.query("insert into store_order_notifications(order_id,notification_type,sent_at,provider_message_id) values ($1,'merchant_fulfillment_due','2026-10-22T14:00:00Z',null), ($2,'merchant_fulfillment_due',null,null), ($3,'merchant_fulfillment_due','2026-12-10T14:00:00Z','holiday_email'), ($4,'merchant_fulfillment_due','2026-10-22T14:00:00Z','regular_email')", [sent.id, pending.id, holiday.id, regular.id]);
    await f.db.query("update store_order_notifications set sent_at='2026-10-16T14:01:00Z',provider_message_id='purchase_email' where order_id=$1 and notification_type='merchant_purchase'", [sent.id]);
    await f.db.exec(migration);
    await f.db.exec(migration);
    const notifications = (await f.db.query("select order_id,notification_type,sent_at,provider_message_id,last_error_code from store_order_notifications")).rows;
    const row = (id, type = "merchant_fulfillment_due") => notifications.find((n) => n.order_id === id && n.notification_type === type);
    assert.equal(row(sent.id).sent_at, null);
    assert.equal(row(sent.id).last_error_code, "preorder_schedule_reset");
    assert.equal(row(sent.id, "merchant_purchase").provider_message_id, "purchase_email");
    assert.ok(row(sent.id, "merchant_purchase").sent_at);
    assert.equal(row(holiday.id).provider_message_id, "holiday_email");
    assert.ok(row(holiday.id).sent_at);
    assert.equal(row(regular.id).provider_message_id, "regular_email");
    assert.ok(row(regular.id).sent_at);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-10-22T14:00:00Z" }), []);
    const queued = await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T14:00:00Z" });
    assert.deepEqual(queued.map((n) => n.order_id).sort(), [sent.id, pending.id].sort());
    assert.ok(queued.every((n) => n.due_date === "2026-12-11"));
    await f.db.query("update store_order_notifications set sent_at='2026-12-10T14:01:00Z',provider_message_id='new_holiday_email' where order_id=any($1::uuid[]) and notification_type='merchant_fulfillment_due'", [[sent.id, pending.id]]);
    await f.db.exec(migration);
    assert.deepEqual(await f.rpc("prepare_store_fulfillment_due_notifications", { p_limit: 25, p_now: "2026-12-10T14:02:00Z" }), []);
  } finally { await f.db.close(); }
});

test("SQL preorders preserve physical stock reservations and the explicit manufacturing dispatch gate", async () => {
  const f = await fixture({ manufacturing: true });
  try {
    await f.db.exec("update manufacturing_stock set on_hand=3 where product_id='starter-kit'");
    const r = await f.reserve([item("starter")]);
    await f.pay(r);
    const [job] = (await f.db.query("select * from manufacturing_orders where order_id=$1", [r.id])).rows;
    assert.equal(job.phase, "queued");
    assert.equal(job.print_requested_at, null);
    assert.equal((await f.rpc("manufacturing_claim", { p_token: randomUUID(), p_allow_test: false }))[0].manufacturing_claim, null);
    const [stock] = (await f.db.query("select on_hand,reserved from manufacturing_stock where product_id='starter-kit'")).rows;
    assert.equal(stock.on_hand, 3);
    assert.equal(stock.reserved, 1);
    assert.equal((await f.order(r.id)).preorder_delivery_guaranteed, true);
    assert.equal((await f.stock("starter")).on_hand_quantity, 9);
    await f.rpc("process_store_refund_event", {
      p_provider_event_id: "evt_refund_stock_preorder", p_event_type: "refund.created", p_event_created_at: "2026-10-17T14:00:00Z",
      p_order_id: r.id, p_refund_id: "re_stock_preorder", p_refund_status: "succeeded", p_refund_pending_reason: null,
      p_refund_failure_reason: null, p_amount_cents: r.args.p_total_cents, p_currency: "usd", p_refund_created_at: "2026-10-17T14:00:00Z",
      p_payment_intent_id: `pi_${r.id.replaceAll("-", "")}`, p_charge_id: `ch_${r.id.replaceAll("-", "")}`, p_payment_livemode: true,
    });
    const [released] = (await f.db.query("select on_hand,reserved from manufacturing_stock where product_id='starter-kit'")).rows;
    assert.equal(released.on_hand, 3);
    assert.equal(released.reserved, 0);
    assert.equal((await f.stock("starter")).on_hand_quantity, 9);
  } finally { await f.db.close(); }
});

test("SQL binder migration is repeatable and outsourced orders bypass local printers", async () => {
  const f = await fixture({ manufacturing: true });
  try {
    await f.db.exec(binderMigration);
    const r = await f.reserve([item("binder")], { pickup: true });
    await f.pay(r, "2026-11-14T15:00:00Z");
    await f.db.exec(binderMigration);
    assert.equal((await f.order(r.id)).payment_status, "paid");
    assert.equal((await f.db.query("select * from manufacturing_orders where order_id=$1", [r.id])).rows.length, 0);
    assert.equal((await f.db.query("select manufacturing_eligible(o) as eligible from store_orders o where id=$1", [r.id])).rows[0].eligible, false);
    await f.db.query("update store_orders set fulfillment_status='ready_for_pickup' where id=$1", [r.id]);
    assert.equal((await f.order(r.id)).fulfillment_status, "ready_for_pickup");
    assert.equal((await f.db.query("select * from manufacturing_notifications where order_id=$1", [r.id])).rows.length, 0);
  } finally { await f.db.close(); }
});
