import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlayerRequest } from "../src/playerRequest.mjs";

const matchPath = "/api/players/matches?id=61fd96f9-dc2f-43c0-a97f-58932c2c2b9a";

test("native requests use the SeaRealm cookie jar and fixed first-party destination", async () => {
  const calls = [];
  const request = createPlayerRequest({ nativeHttp: { async request(options) {
    calls.push(options);
    return { status: 200, url: options.url, data: { ok: true }, headers: { "set-cookie": "private" } };
  } }, fetchWeb: assert.fail });
  const result = await request("/api/players/access", {
    method: "POST", body: JSON.stringify({ action: "verify", code: "123456" }),
    headers: { Origin: "https://other.invalid", Cookie: "ignored", "X-SeaRealm-Player": "blue" },
  });
  assert.equal(result.ok, true);
  assert.equal(result.headers.has("set-cookie"), false);
  assert.deepEqual(await result.json(), { ok: true });
  const [post] = calls;
  assert.equal(post.url, "https://searealm.com/api/players/access");
  assert.equal(post.method, "POST");
  assert.equal(post.disableRedirects, true);
  assert.ok(post.connectTimeout > 0 && post.readTimeout > 0);
  assert.equal(post.headers.Origin, "https://searealm.com");
  assert.equal(post.headers.Cookie, undefined);
  assert.equal(post.headers["X-SeaRealm-Player"], "blue");
  assert.equal(post.headers["Content-Type"], "application/json");
  assert.deepEqual(post.data, { action: "verify", code: "123456" });
  await request("/api/players/progress");
  assert.equal(calls.pop().headers["X-SeaRealm-Progress"], "3");
  await request(matchPath);
  assert.equal(calls[1].method, "GET");
  assert.equal(calls[1].url, "https://searealm.com" + matchPath);
  assert.equal(calls[1].headers.Origin, undefined);
  for (const path of ["/api/players/rankings", "/api/simulator/multiplayer"]) {
    await request(path);
    assert.equal(calls.at(-1).url,"https://searealm.com" + path);
    await assert.rejects(request(path, { method: "POST" }), /Invalid player endpoint/);
    await assert.rejects(request(path + "?player=another"), /Invalid player endpoint/);
  }
});

test("unrecognized routes, malformed match queries and redirects are rejected", async () => {
  const request = createPlayerRequest({ nativeHttp: { request: assert.fail } });
  for (const path of ["//other.invalid/api/players/access", "https://searealm.com/api/players/access",
    "/api/players/../admin", "/api/players/me", "/api/players/profile?next=example",
    "/api/players/matches?id=invalid", matchPath + "&next=other", matchPath + "#extra"]) {
    await assert.rejects(request(path), /Invalid player endpoint/);
  }
  await assert.rejects(request("/api/players/access", { method: "DELETE" }), /Unsupported/);
  for (const reply of [{ status: 307 }, { status: 200, url: "https://other.invalid" }]) {
    const redirected = createPlayerRequest({ nativeHttp: { request: async () => reply } });
    await assert.rejects(redirected("/api/players/profile"), TypeError);
  }
});

test("web players keep same-origin fetch and only gameplay auth failures trigger a recheck", async () => {
  const expired = [];
  for (const status of [401, 403]) {
    const request = createPlayerRequest({
      nativeHttp: null, recheck: () => expired.push(status),
      fetchWeb: async (url, options) => {
        assert.ok(url.startsWith("/api/players/"));
        assert.equal(options.credentials, "same-origin");
        assert.equal(options.cache, "no-store");
        assert.equal(options.redirect, "error");
        return Response.json({}, { status });
      },
    });
    for (const route of ["access", "progress", "friends", "profile", "matches", "signout"]) {
      assert.equal((await request("/api/players/" + route)).status, status);
    }
  }
  assert.deepEqual(expired, [401, 401, 401, 401, 403, 403, 403, 403]);
});

test("aborting a native read discards a late unauthorized response", async () => {
  const controller = new AbortController();
  let finish, started = 0, rechecks = 0;
  const request = createPlayerRequest({
    nativeHttp: { request: () => new Promise(resolve => { started++; finish = resolve; }) },
    recheck: () => rechecks++,
  });
  const read = () => request(matchPath, { signal: controller.signal });
  const pending = read();
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await assert.rejects(read(), { name: "AbortError" });
  finish({ status: 401, data: {} });
  await Promise.resolve();
  assert.equal(started, 1);
  assert.equal(rechecks, 0);
});
