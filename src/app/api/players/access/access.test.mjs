import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createAdventureAuthorizationRecord } from "../../../../lib/adventureAuthorization.mjs";
import { createAccessHandler } from "./handler.mjs";

const origin = "https://searealm.com";
const endpoint = origin + "/api/players/access";
const email = "adult@example.com";
const user = { id: "player-1", role: "authenticated", email, email_confirmed_at: "2026-01-01T00:00:00Z" };
const send = { action: "send", email, adultAttested: true };
const verify = { action: "verify", email, code: "00123456" };
const approve = { action: "approve", email, adultAttested: true, marketingOptIn: true };
const cancel = { action: "cancel" };

function fixture() {
  let authorization = null;
  const auth = {
    signInWithOtp: mock.fn(async () => ({ error: null })),
    verifyOtp: mock.fn(async () => ({ data: { session: { access_token: "private", user } } })),
    getClaims: mock.fn(async () => ({ data: { claims: { sub: user.id, role: user.role } } })),
    signOut: mock.fn(async () => ({ error: null })),
  };
  const createClient = mock.fn(async () => ({ auth }));
  const getAccount = mock.fn(async () => ({ user, authorization }));
  const write = mock.fn(async args => { authorization = createAdventureAuthorizationRecord(args); });
  const subscribe = mock.fn(async () => ({ accepted: true }));
  const markCodeFlow = mock.fn();
  const handle = createAccessHandler({
    createServerSupabaseClient: createClient, getAdventureAuthorizationUser: getAccount, markCodeFlow,
    writeAdventureAuthorization: write, subscribeToNewsletter: subscribe,
  });
  async function post(body, headers = {}) {
    const response = await handle(new Request(endpoint, {
      method: "POST", headers: { origin, "content-type": "application/json; charset=utf-8", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }));
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    return response;
  }
  return { post, handle, auth, createClient, getAccount, write, subscribe, markCodeFlow };
}

test("rejects foreign origins, malformed or oversized input and invalid approval before contacting Supabase", async () => {
  const { post, handle, createClient } = fixture();
  assert.equal((await handle(new Request(endpoint))).status, 405);
  assert.equal((await post(send, { origin: "https://other.example" })).status, 403);
  assert.equal((await post(send, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await post(send, { "content-type": "text/plain" })).status, 415);
  assert.equal((await post(send, { "content-length": "4096" })).status, 413);
  assert.equal((await post({ ...send, extra: "x".repeat(2048) })).status, 413);
  for (const body of ["{", null, { action: "unknown" }]) assert.equal((await post(body)).status, 400);
  for (const body of [
    { ...send, email: "invalid" }, { ...send, adultAttested: "true" }, { ...approve, adultAttested: false },
    { ...approve, marketingOptIn: undefined }, { ...approve, marketingOptIn: "false" },
    ...[123456, "01234", "12345678901", "12345a"].map(code => ({ ...verify, code })),
  ]) assert.equal((await post(body)).status, 422);
  assert.equal(createClient.mock.callCount(), 0);
});

test("sends to the adult email and verifies numeric codes without returning tokens or granting approval", async () => {
  const { post, auth, getAccount, write, subscribe, markCodeFlow } = fixture();
  assert.deepEqual(await (await post({ ...send, email: " AdUlt@example.com ", redirectTo: "https://other.example" })).json(), { ok: true });
  assert.deepEqual(auth.signInWithOtp.mock.calls[0].arguments, [{
    email, options: { shouldCreateUser: true, emailRedirectTo: origin + "/auth/callback" },
  }]);
  for (const code of ["001234", verify.code, "1234567890"]) {
    const response = await post({ ...verify, code });
    assert.deepEqual(await response.json(), { ok: true });
    assert.deepEqual(auth.verifyOtp.mock.calls.at(-1).arguments, [{ email, token: code, type: "email" }]);
  }
  assert.deepEqual(markCodeFlow.mock.calls.map(call => call.arguments[0]), [true, false, false, false]);
  for (const fn of [getAccount, write, subscribe]) assert.equal(fn.mock.callCount(), 0);
});

test("handles throttling, bad codes, missing sessions and outages without disclosing provider details", async () => {
  const { post, auth, write, subscribe } = fixture();
  const message = "private error for " + email;
  auth.signInWithOtp.mock.mockImplementation(async () => ({ error: { status: 429, message } }));
  const limited = await post(send);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.doesNotMatch(await limited.text(), /private|example/);
  auth.verifyOtp.mock.mockImplementation(async () => ({ error: { status: 403, message } }));
  const expired = await post(verify);
  assert.equal(expired.status, 400);
  assert.doesNotMatch(await expired.text(), /private|example/);
  auth.verifyOtp.mock.mockImplementation(async () => ({ data: { session: null } }));
  assert.equal((await post(verify)).status, 401);
  auth.verifyOtp.mock.mockImplementation(async () => { throw new Error(message); });
  const outage = await post(verify);
  assert.equal(outage.status, 503);
  assert.doesNotMatch(await outage.text(), /private|example/);
  assert.equal(write.mock.callCount(), 0);
  assert.equal(subscribe.mock.callCount(), 0);
});

test("approves only the current authenticated account with a matching, verified adult email", async () => {
  const { post, auth, getAccount, write, subscribe } = fixture();
  assert.equal((await post({ ...approve, email: "other@example.com" })).status, 409);
  assert.deepEqual(getAccount.mock.calls[0].arguments, [user.id]);
  getAccount.mock.mockImplementation(async () => ({ user: { ...user, email_confirmed_at: null } }));
  assert.equal((await post(approve)).status, 409);
  auth.getClaims.mock.mockImplementation(async () => ({ data: { claims: { sub: user.id, role: "anon" } } }));
  assert.equal((await post(approve)).status, 401);
  auth.getClaims.mock.mockImplementation(async () => ({ error: { name: "AuthSessionMissingError" } }));
  assert.equal((await post(approve)).status, 401);
  assert.equal((await post(cancel)).status, 200);
  assert.equal(getAccount.mock.callCount(), 2);
  assert.equal(write.mock.callCount(), 0);
  assert.equal(subscribe.mock.callCount(), 0);
});

test("records first approval and a pending Kit confirmation only once using the server account", async () => {
  const { post, write, subscribe, auth } = fixture();
  for (const marketingOptIn of [true, true, false]) {
    const response = await post({ ...approve, marketingOptIn, userId: "client-supplied" });
    assert.deepEqual(await response.json(), { ok: true, newsletterStatus: "submitted" });
  }
  assert.equal(write.mock.callCount(), 1);
  const [record] = write.mock.calls[0].arguments;
  assert.equal(record.userId, user.id);
  assert.equal(record.intent.adultAttested, true);
  assert.equal(record.intent.marketingOptIn, true);
  assert.match(record.intentId, /^[a-f\d-]{36}$/);
  assert.equal(subscribe.mock.callCount(), 1);
  const [submission] = subscribe.mock.calls[0].arguments;
  assert.equal(submission.email, user.email);
  assert.equal(submission.consent, true);
  assert.ok(submission.signal instanceof AbortSignal);
  assert.equal((await post(cancel)).status, 409);
  assert.equal(auth.signOut.mock.callCount(), 0);
});

test("declining and returning to setup never send a Kit request or change a prior choice", async () => {
  const { post, subscribe, write } = fixture();
  for (const marketingOptIn of [false, true]) {
    assert.deepEqual(await (await post({ ...approve, marketingOptIn })).json(), { ok: true, newsletterStatus: "not_requested" });
  }
  assert.equal(subscribe.mock.callCount(), 0);
  assert.equal(write.mock.callCount(), 1);
  assert.equal(write.mock.calls[0].arguments[0].intent.marketingOptIn, false);
});

test("a Kit outage leaves approval available but a failed account write does not report success", async () => {
  const { post, subscribe, write } = fixture();
  subscribe.mock.mockImplementation(async () => { throw new Error("Kit unavailable"); });
  assert.deepEqual(await (await post(approve)).json(), { ok: true, newsletterStatus: "failed" });
  assert.equal(write.mock.calls[0].arguments[0].newsletterStatus, "failed");
  const failing = fixture();
  failing.write.mock.mockImplementation(async () => { throw new Error("private"); });
  const response = await failing.post({ ...approve, marketingOptIn: false });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /private/);
});

test("cancel signs a pending account out locally without approving it", async () => {
  const { post, auth, write, subscribe } = fixture();
  assert.deepEqual(await (await post(cancel)).json(), { ok: true });
  assert.deepEqual(auth.signOut.mock.calls[0].arguments, [{ scope: "local" }]);
  assert.equal(write.mock.callCount(), 0);
  assert.equal(subscribe.mock.callCount(), 0);
});
