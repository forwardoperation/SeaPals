import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { PGlite } from "@electric-sql/pglite";
import { parseQueueQuery, QUEUE_PAGE_SIZE, readQueuePage } from "./queue.mjs";

function queueClient(respond) {
  const requests = [];
  const db = createClient("https://queue.example.invalid", "test-only", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, options) => {
      const request = { url: new URL(url), headers: new Headers(options.headers) };
      requests.push(request);
      return respond(request);
    } },
  });
  return { db, requests };
}
const result = (rows = [], count = 0) => Response.json(rows, { headers: { "content-range": `*/${count}` } });

test("queue navigation accepts known filters, bounded decimal pages and a printable job search", () => {
  assert.deepEqual(parseQueueQuery(new URLSearchParams()), { page: 1, filter: "open", search: "" });
  assert.deepEqual(parseQueueQuery(new URLSearchParams({ queuePage: "25", queueFilter: "ready", queueSearch: " SP-23 " })),
    { page: 25, filter: "ready", search: "SP-23" });
  for (const invalid of [{ queuePage: "0" }, { queuePage: "3.2" }, { queuePage: "1e2" }, { queuePage: "1000001" },
    { queueSearch: "SP\u0000job" }, { queueSearch: "x".repeat(101) }, { queueFilter: "unknown" }])
    assert.throws(() => parseQueueQuery(new URLSearchParams(invalid)), error => error.status === 400);
});

test("deep pages use stable server-side ordering and exact counts with optional customer and item embeds", async () => {
  const rows = [{ order_id: "older-stock", store_orders: null }], total = 657;
  const { db, requests } = queueClient(() => result(rows, total));
  const listing = await readQueuePage(db, { page: 23, search: "", filter: "all" });
  assert.deepEqual(listing, { orders: rows, total, page: 23 });
  const [{ url, headers }] = requests;
  assert.equal(url.pathname, "/rest/v1/manufacturing_orders");
  assert.equal(headers.get("prefer"), "count=exact");
  assert.equal(url.searchParams.get("offset"), String(22 * QUEUE_PAGE_SIZE));
  assert.equal(url.searchParams.get("limit"), String(QUEUE_PAGE_SIZE));
  assert.equal(url.searchParams.get("order"), "created_at.desc,order_id.desc");
  const select = url.searchParams.get("select");
  assert.match(select, /store_orders!customer_order_id\(.*store_order_items!order_id\(product_name,quantity\)\)/);
  assert.doesNotMatch(select, /!inner|manifest_text|customer_email|lease_token/);
});

test("open retains blocked jobs and packed but unreceived stock, while ready excludes dispatched or released work", async () => {
  const { db, requests } = queueClient(() => result());
  for (const filter of ["open", "ready", "complete", "all"])
    await readQueuePage(db, { page: 1, search: "", filter });
  const [open, ready, complete, all] = requests.map(request => request.url.searchParams);
  assert.equal(open.get("inventory_posted_at"), "is.null");
  assert.equal(open.get("or"), "(phase.neq.complete,job_kind.eq.stock)");
  assert.equal(ready.get("phase"), "eq.queued");
  for (const column of ["print_requested_at", "inventory_posted_at", "inventory_consumed_at", "inventory_released_at"])
    assert.equal(ready.get(column), "is.null");
  assert.equal(complete.get("or"), "(inventory_posted_at.not.is.null,and(phase.eq.complete,job_kind.neq.stock))");
  assert.equal(all.has("or") || all.has("phase") || all.has("inventory_posted_at"), false);
});

test("punctuation and wildcard characters in a job search stay literal through the SDK and PostgreSQL", async () => {
  const { db, requests } = queueClient(() => result());
  const search = "A_*%.(x),\\?&";
  await readQueuePage(db, { page: 1, filter: "all", search });
  const term = requests[0].url.searchParams.get("display_number");
  assert.ok(term.startsWith("imatch."));
  const pg = new PGlite();
  try {
    const { rows } = await pg.query("select $1::text ~* $2::text as matches, $3::text ~* $2::text as unrelated",
      ["stock-" + search.toLowerCase() + "-02", term.slice("imatch.".length), "STOCK-Anormal.abcdefgh"]);
    assert.deepEqual(rows[0], { matches: true, unrelated: false });
  } finally { await pg.close(); }
});

test("a queue that shrinks returns to the first page with the same filter and search", async () => {
  for (const gone of [() => result(), () => Response.json({ code: "PGRST103", message: "Range not satisfiable" }, { status: 416 })]) {
    const rows = [{ order_id: "remaining" }];
    const { db, requests } = queueClient(({ url }) => url.searchParams.get("offset") === "0" ? result(rows, 1) : gone());
    assert.deepEqual(await readQueuePage(db, { page: 4, filter: "ready", search: "SP" }), { orders: rows, total: 1, page: 1 });
    assert.equal(requests.length, 2);
    for (const { url } of requests) {
      assert.equal(url.searchParams.get("phase"), "eq.queued");
      assert.equal(url.searchParams.get("display_number"), "imatch.***=SP");
    }
  }
});
