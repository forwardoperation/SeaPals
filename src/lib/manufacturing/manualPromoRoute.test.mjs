import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { authenticated, mutationOriginAllowed, PRIVATE_HEADERS, uuid } from "./integration.mjs";
import { PROMO_INSERT_VERSION } from "./promoArtwork.mjs";
import { promoPrintService } from "./promoPrintService.mjs";

// Run the Next route handlers with the real print service and a local RPC recorder.
const loadRoute = async path => (await readFile(new URL(path, import.meta.url), "utf8"))
  .replace(/^import [\s\S]*?;\r?\n/gm, "").replace(/^export /gm, "");
const manualRoute = await loadRoute("../../app/api/admin/store/manual-promo-sheets/route.js");
const agentRoute = await loadRoute("../../app/api/manufacturing/agent/route.js");
const token = "local-test-promo-token-at-least-24-characters";
const timestamp = "2026-11-26T14:00:00Z";
const requestId = randomUUID(), jobId = randomUUID();
const summary = { job_kind: "manual", job_id: jobId, request_id: requestId, status: "queued", sheet_count: 1,
  valid_from: null, livemode: false, updated_at: timestamp, created_at: timestamp, order_number: "PROMO-01020304", issue: null };

function harness(paymentMode = "test") {
  const calls = [], env = { STORE_ADMIN_TOKEN: token, MANUFACTURING_AGENT_TOKEN: token, STORE_PROMO_PRINTING_ENABLED: "true" };
  const data = { request_manual_reef_promo_print: summary, list_manual_reef_promo_prints: [summary],
    admin_store_reef_promo_print: summary, update_store_reef_promo_print: true, claim_store_reef_promo_print: null };
  const db = { rpc(name, args) { calls.push([name, args]); return { data: data[name] }; } };
  const dependencies = { authenticated, mutationOriginAllowed, uuid, process: { env }, PROMO_INSERT_VERSION,
    json: (value, status = 200) => Response.json(value, { headers: PRIVATE_HEADERS, status }), body: request => request.json(),
    getStoreConfiguration: () => ({ paymentMode }), promoService: () => promoPrintService(db) };
  const routes = source => new Function(...Object.keys(dependencies), `${source}; return {GET,POST};`)(...Object.values(dependencies));
  return { manual: routes(manualRoute), agent: routes(agentRoute), calls };
}

const request = (payload, headers = { "x-admin-token": token }) => new Request("https://store.example/api", {
  method: payload ? "POST" : "GET", ...(payload ? { body: JSON.stringify(payload) } : {}), headers,
});

test("manual sheet writes require authenticated same-origin staff, a retry UUID, and a configured server-side store mode", async () => {
  const payload = { action: "create", requestId, livemode: true };
  const h = harness();
  for (const headers of [{}, { "x-admin-token": token, origin: "https://elsewhere.test" }]) {
    assert.equal((await h.manual.POST(request(payload, headers))).status, 401);
    assert.equal((await h.manual.GET(request(null, headers))).status, 401);
  }
  assert.equal((await h.manual.POST(request({ ...payload, requestId: "bad" }))).status, 400);
  assert.deepEqual(h.calls, []);
  const missing = harness(null);
  assert.equal((await missing.manual.POST(request(payload))).status, 503);
  assert.deepEqual(missing.calls, []);
  for (const mode of ["live", "test"]) {
    const { manual, calls } = harness(mode);
    const response = await manual.POST(request(payload));
    assert.deepEqual(await response.json(), { job: summary });
    assert.deepEqual(calls, [["request_manual_reef_promo_print", { p_request_id: requestId, p_livemode: mode === "live" }]]);
    for (const [key, value] of Object.entries(PRIVATE_HEADERS)) assert.equal(response.headers.get(key), value);
  }
});

test("staff list and recovery are scoped to manual sheets and require the current status timestamp", async () => {
  const h = harness();
  const response = await h.manual.GET(request());
  assert.deepEqual(await response.json(), { jobs: [summary] });
  assert.deepEqual(h.calls.shift(), ["list_manual_reef_promo_prints", { p_limit: 50 }]);
  for (const action of ["confirm", "reprint"]) {
    assert.equal((await h.manual.POST(request({ action, jobId }))).status, 400);
    assert.equal((await h.manual.POST(request({ action, jobId, expectedUpdatedAt: timestamp }))).status, 200);
    assert.deepEqual(h.calls.shift(), ["admin_store_reef_promo_print", {
      p_order: jobId, p_action: action, p_expected: timestamp, p_kind: "manual",
    }]);
  }
  assert.deepEqual(h.calls, []);
});

test("only a capable authenticated printer helper gets a new lease; outstanding paid-order leases can still finish", async () => {
  const h = harness(), leaseToken = randomUUID(), headers = { authorization: `Bearer ${token}` };
  const post = (payload, auth = headers) => h.agent.POST(request({ leaseToken, ...payload }, auth));
  assert.equal((await post({ action: "promo_claim", promoInsertVersion: PROMO_INSERT_VERSION }, {})).status, 401);
  assert.deepEqual(await (await post({ action: "promo_claim" })).json(), { job: null, updateRequired: true });
  assert.deepEqual(h.calls, []);
  assert.deepEqual(await (await post({ action: "promo_claim", promoInsertVersion: PROMO_INSERT_VERSION })).json(), { job: null });
  assert.deepEqual(h.calls.shift(), ["claim_store_reef_promo_print", { p_token: leaseToken, p_allow_test: false }]);
  for (const id of [{ jobId }, { orderId: jobId }]) {
    assert.deepEqual(await (await post({ action: "promo_done", ...id })).json(), { ok: true });
    assert.deepEqual(h.calls.shift(), ["update_store_reef_promo_print", { p_order: jobId, p_token: leaseToken, p_action: "done", p_issue: "" }]);
  }
});
