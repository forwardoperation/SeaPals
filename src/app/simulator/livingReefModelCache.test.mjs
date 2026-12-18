import assert from "node:assert/strict";
import test from "node:test";
import { createReefModelCache } from "./livingReefModelCache.mjs";

function deferred() {
  let resolve, reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

function controlledCache(options = {}) {
  const loads = new Map();
  const started = [];
  const released = [];
  const ready = [];
  const cache = createReefModelCache({
    load(key) {
      const operation = deferred();
      loads.set(key, operation);
      started.push(key);
      return operation.promise;
    },
    dispose(asset, key) { released.push({ asset, key }); },
    onReady(asset, key) { ready.push({ asset, key }); },
    ...options,
  });
  return { cache, loads, started, released, ready };
}

test("two loads run at once and loading or queued requests share one promise", async () => {
  const { cache, loads, started, ready } = controlledCache();
  const a = cache.request("a"), b = cache.request("b"), c = cache.request("c");
  assert.equal(cache.request("a"), a);
  assert.equal(cache.request("c"), c);
  assert.deepEqual(started, ["a", "b"]);
  const assetA = { id: "a" };
  loads.get("a").resolve(assetA);
  assert.equal(await a, assetA);
  assert.deepEqual(started, ["a", "b", "c"]);
  loads.get("b").resolve({ id: "b" });
  loads.get("c").resolve({ id: "c" });
  await Promise.all([b, c]);
  assert.equal(await cache.request("a"), assetA);
  assert.equal(cache.get("a"), assetA);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.size, 3);
  assert.equal(ready.length, 3);
  assert.equal(started.length, 3);
  cache.dispose();
});

test("pruning preserves every pinned asset and the two most recently used idle assets", async () => {
  const released = [];
  const cache = createReefModelCache({
    load: async (key) => ({ key }),
    dispose: (asset) => released.push(asset.key),
  });
  for (const key of ["pinned", "a", "b", "c", "d"]) await cache.request(key);
  cache.get("a");
  cache.has("b"); // Presence checks must not keep an otherwise idle model alive.
  cache.prune(new Set(["pinned"]));
  assert.deepEqual(released, ["b", "c"]);
  assert.equal(cache.size, 3);
  assert.equal(cache.has("pinned"), true);
  assert.equal(cache.has("d"), true);
  assert.equal(cache.has("a"), true);
  cache.prune(new Set());
  assert.deepEqual(released, ["b", "c", "pinned"]);
  cache.dispose();
  assert.equal(new Set(released).size, 5);
  assert.equal(released.length, 5);
});

test("pruning cancels obsolete queued work and discards a stale in-flight completion", async () => {
  const needed = new Set(["a", "b", "c"]);
  const { cache, loads, started, released, ready } = controlledCache({ needed: (key) => needed.has(key) });
  const a = cache.request("a"), b = cache.request("b"), c = cache.request("c");
  needed.delete("a");
  needed.delete("c");
  cache.prune(new Set(["b"]));
  assert.equal(await c, null);
  assert.deepEqual(started, ["a", "b"]);
  const stale = { id: "a" };
  loads.get("a").resolve(stale);
  loads.get("b").resolve({ id: "b" });
  assert.equal(await a, null);
  await b;
  assert.deepEqual(released, [{ asset: stale, key: "a" }]);
  assert.deepEqual(ready.map(({ key }) => key), ["b"]);
  assert.equal(cache.has("a"), false);
  needed.add("c");
  const retry = cache.request("c");
  loads.get("c").resolve({ id: "c" });
  assert.equal((await retry).id, "c");
  cache.dispose();
});

test("unmount releases cached assets, resolves queued work, and releases each late load once", async () => {
  const { cache, loads, started, released, ready } = controlledCache();
  const first = cache.request("cached");
  loads.get("cached").resolve({ id: "cached" });
  await first;
  const a = cache.request("a"), b = cache.request("b"), c = cache.request("queued");
  cache.dispose();
  cache.dispose();
  assert.equal(cache.size, 0);
  assert.equal(await c, null);
  assert.equal(await cache.request("after-unmount"), null);
  loads.get("a").resolve({ id: "a" });
  loads.get("b").resolve({ id: "b" });
  assert.deepEqual(await Promise.all([a, b]), [null, null]);
  assert.deepEqual(started, ["cached", "a", "b"]);
  assert.deepEqual(released.map(({ key }) => key), ["cached", "a", "b"]);
  assert.deepEqual(ready.map(({ key }) => key), ["cached"]);
});

test("a rejected load frees its slot and can be requested again", async () => {
  const { cache, loads, started } = controlledCache({ concurrency: 1 });
  const first = cache.request("retry"), next = cache.request("next");
  loads.get("retry").reject(new Error("decode failed"));
  assert.equal(await first, null);
  assert.deepEqual(started, ["retry", "next"]);
  const retry = cache.request("retry");
  loads.get("next").resolve({ id: "next" });
  await next;
  loads.get("retry").resolve({ id: "retry" });
  assert.equal((await retry).id, "retry");
  cache.dispose();
});

test("onReady exceptions release the asset and keep the queue progressing", async () => {
  const released = [], started = [];
  let rejectReady = true;
  const cache = createReefModelCache({
    concurrency: 1,
    load: async (key) => { started.push(key); return { key }; },
    onReady: (asset) => { if (asset.key === "a" && rejectReady) throw new Error("actor creation failed"); },
    dispose: (asset) => released.push(asset.key),
  });
  const a = cache.request("a"), b = cache.request("b");
  assert.equal(await a, null);
  assert.equal((await b).key, "b");
  assert.deepEqual(started, ["a", "b"]);
  assert.deepEqual(released, ["a"]);
  assert.equal(cache.has("a"), false);
  rejectReady = false;
  assert.equal((await cache.request("a")).key, "a");
  cache.dispose();
});

test("onReady may unmount synchronously without double disposal or starting queued loads", async () => {
  let cache;
  const released = [], started = [];
  cache = createReefModelCache({
    concurrency: 1,
    load: async (key) => { started.push(key); return { key }; },
    onReady: () => cache.dispose(),
    dispose: (asset) => released.push(asset.key),
  });
  const a = cache.request("a"), b = cache.request("b");
  assert.deepEqual(await Promise.all([a, b]), [null, null]);
  assert.deepEqual(started, ["a"]);
  assert.deepEqual(released, ["a"]);
});

test("onReady may prune its own unretained asset without returning a disposed model", async () => {
  let cache;
  const released = [];
  cache = createReefModelCache({
    idleLimit: 0,
    load: async (key) => ({ key }),
    onReady: () => cache.prune(new Set()),
    dispose: (asset) => released.push(asset.key),
  });
  assert.equal(await cache.request("a"), null);
  assert.deepEqual(released, ["a"]);
  assert.equal(cache.size, 0);
  cache.dispose();
  assert.deepEqual(released, ["a"]);
});

test("unmount removes cache access before cleanup and continues after a disposal error", async () => {
  let cache;
  const released = [], observed = [];
  cache = createReefModelCache({
    load: async (key) => ({ key }),
    dispose: (asset) => {
      released.push(asset.key);
      observed.push(cache.get(asset.key));
      if (asset.key === "a") throw new Error("cleanup failed");
    },
  });
  await cache.request("a");
  await cache.request("b");
  cache.dispose();
  assert.deepEqual(released, ["a", "b"]);
  assert.deepEqual(observed, [undefined, undefined]);
  assert.equal(cache.size, 0);
});

test("a sixty-creature match keeps six active models plus two idle models and releases each model once", async () => {
  const keys = Array.from({ length: 60 }, (_, index) => `creature-${index}`);
  const waiting = new Set(keys), active = new Set(), disposals = new Map();
  const snapshots = [], disposedWhileActive = [];
  let inFlight = 0, peakInFlight = 0, cache;
  cache = createReefModelCache({
    concurrency: 2,
    idleLimit: 2,
    needed: (key) => waiting.has(key) || active.has(key),
    async load(key) {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
      return { key };
    },
    onReady(asset, key) {
      waiting.delete(key);
      active.add(key);
      if (active.size > 6) active.delete(active.values().next().value);
      cache.prune(active);
      // Record observations here: the cache deliberately catches callback errors.
      snapshots.push({
        size: cache.size,
        activeCount: active.size,
        activeIntact: [...active].every((id) => cache.has(id) && !disposals.has(id)),
      });
    },
    dispose(asset) {
      if (active.has(asset.key)) disposedWhileActive.push(asset.key);
      disposals.set(asset.key, (disposals.get(asset.key) ?? 0) + 1);
    },
  });

  const results = await Promise.all(keys.map((key) => cache.request(key)));
  assert.equal(results.filter(Boolean).length, 60);
  assert.equal(snapshots.length, 60);
  assert.equal(peakInFlight, 2);
  assert.equal(inFlight, 0);
  assert.ok(snapshots.every(({ size, activeCount }) => size <= activeCount + 2 && size <= 8));
  assert.ok(snapshots.every(({ activeIntact }) => activeIntact));
  assert.deepEqual(disposedWhileActive, []);
  assert.equal(cache.size, 8);
  assert.equal(disposals.size, 52);

  active.clear();
  cache.prune(active);
  assert.equal(cache.size, 2);
  assert.equal(disposals.size, 58);
  cache.dispose();
  cache.dispose();
  assert.equal(cache.size, 0);
  assert.equal(disposals.size, 60);
  assert.ok([...disposals.values()].every((count) => count === 1));
  assert.deepEqual(disposedWhileActive, []);
});
