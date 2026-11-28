import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { authenticated, mutationOriginAllowed, uuid, PRIVATE_HEADERS } from "./integration.mjs";
import { promoPrintService } from "./promoPrintService.mjs";

const code = "0123-4567-89AB-CDEF", timestamp = "2026-11-01T10:00:00Z", id = randomUUID();
const source = (await readFile(new URL("../../app/api/admin/manufacturing/promo-alerts/route.js", import.meta.url), "utf8"))
  .replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "");
const token = "test-station-promo-admin-token";
function harness(rows) {
  const calls = [];
  const db = createClient("https://promo.example.invalid", "test", {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: async (input, options) => {
      const url = new URL(input);
      calls.push({ url, method: options.method, payload: options.body && JSON.parse(options.body) });
      if (options.method === "HEAD") return new Response(null, { headers: { "content-range": "*/2" } });
      if (options.method === "POST") return Response.json({ status: "queued", updated_at: timestamp, codes: [code] });
      return Response.json(rows, { headers: { "content-range": `*/${rows.length}` } });
    } },
  });
  const service = promoPrintService(db);
  const deps = { authenticated, mutationOriginAllowed, uuid, promoService: () => service, body: request => request.json(),
    json: (value, status = 200) => Response.json(value, { status, headers: PRIVATE_HEADERS }), process: { env: { STORE_ADMIN_TOKEN: token } } };
  const handlers = new Function(...Object.keys(deps), source + "; return { GET, POST };")(...Object.values(deps));
  return { calls, service, ...handlers };
}
function request(payload, headers = { "x-admin-token": token }) {
  return new Request("https://workshop.example/api?page=1", { headers, method: payload ? "POST" : "GET",
    ...(payload ? { body: JSON.stringify(payload) } : {}) });
}

test("the station polls only an active-offer review count, and reads bounded manual and order summaries without code values", async () => {
  const common = { status: "needs_review", sheet_count: 1, issue: "Paper jam " + code, updated_at: timestamp, codes: [code] };
  const h = harness([{ ...common, job_kind: "manual", job_id: id, store_orders: null },
    { ...common, job_kind: "order", job_id: randomUUID(), store_orders: { order_number: "SP-123" } }]);
  assert.equal(await h.service.alertCount(), 2);
  const response = await h.GET(request());
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const result = await response.json();
  assert.equal(result.jobs[0].order_number, "PROMO-" + id.slice(0, 8).toUpperCase());
  assert.equal(result.jobs[1].order_number, "SP-123");
  assert.match(result.jobs[1].issue, /paper jam/);
  assert.doesNotMatch(JSON.stringify(result), /0123|lease_token|codes/);
  assert.equal(h.calls[0].method, "HEAD");
  assert.equal(h.calls[0].url.searchParams.get("select"), "job_id");
  for (const { url } of h.calls) {
    assert.equal(url.searchParams.get("offer_version"), "eq.2");
    assert.equal(url.searchParams.get("status"), "eq.needs_review");
    assert.doesNotMatch(url.searchParams.get("select"), /code|token|email/);
  }
  assert.equal(h.calls[1].url.searchParams.get("limit"), String(result.pageSize));
});

test("promo alert review requires authorized current same-origin actions and the correct job kind and timestamp", async () => {
  const payload = { jobId: id, kind: "manual", action: "reprint", expectedUpdatedAt: timestamp };
  const h = harness([{ job_id: id }]);
  assert.equal((await h.GET(request(null, {}))).status, 401);
  assert.equal((await h.POST(request(payload, { "x-admin-token": token, origin: "https://other.example" }))).status, 401);
  for (const invalid of [{ kind: "print" }, { action: "create" }, { expectedUpdatedAt: "bad" }, { jobId: "invalid" }])
    assert.equal((await h.POST(request({ ...payload, ...invalid }))).status, 400);
  assert.deepEqual(h.calls, []);
  for (const [kind, action] of [["manual", "reprint"], ["order", "confirm"]]) {
    const response = await h.POST(request({ ...payload, kind, action }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { job: { status: "queued", updated_at: timestamp } });
    const [lookup, commit] = h.calls.splice(0);
    assert.equal(lookup.url.searchParams.get("job_kind"), "eq." + kind);
    assert.equal(lookup.url.searchParams.get("updated_at"), "eq." + timestamp);
    assert.equal(lookup.url.searchParams.get("status"), "eq.needs_review");
    assert.deepEqual(commit.payload, { p_order: id, p_expected: timestamp, p_action: action, ...(kind === "manual" ? { p_kind: kind } : {}) });
  }
  const stale = harness([]);
  assert.equal((await stale.POST(request(payload))).status, 409);
  assert.equal(stale.calls.length, 1);
});
