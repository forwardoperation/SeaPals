// Bound decoded model residency separately from actors that share their assets.
// Call prune after updating actor ownership; retained keys must include every
// active actor, school, and temporary strike participant.
export function createReefModelCache({
  load,
  dispose = () => {},
  needed = () => true,
  onReady = () => {},
  concurrency = 2,
  idleLimit = 2,
}) {
  if (typeof load !== "function") throw new TypeError("A model loader is required");
  const parallelLimit = Number.isFinite(concurrency) ? Math.max(1, Math.floor(concurrency)) : 2;
  const spareLimit = Number.isFinite(idleLimit) ? Math.max(0, Math.floor(idleLimit)) : 2;
  const entries = new Map();
  const pending = new Map();
  const queue = [];
  let active = 0;
  let closed = false;

  function isNeeded(key) {
    try { return Boolean(needed(key)); } catch { return false; }
  }

  function release(entry, key) {
    if (entry.released) return;
    entry.released = true;
    // A cleanup failure must not strand other assets or queued requests.
    try { dispose(entry.asset, key); } catch { /* Continue releasing owned assets. */ }
  }

  function get(key) {
    const entry = entries.get(key);
    if (!entry) return undefined;
    entries.delete(key);
    entries.set(key, entry);
    return entry.asset;
  }

  function cancelQueued(job) {
    if (job.started || job.settled) return;
    job.settled = true;
    pending.delete(job.key);
    job.resolve(null);
  }

  async function run(job) {
    let result = null;
    let entry = null;
    try {
      const asset = await load(job.key);
      if (asset == null) return;
      entry = { asset, released: false };
      if (closed || !isNeeded(job.key)) {
        release(entry, job.key);
        return;
      }
      entries.set(job.key, entry);
      onReady(asset, job.key);
      // onReady may prune, dispose the cache, or change which models are needed.
      if (closed || !isNeeded(job.key)) {
        if (entries.get(job.key) === entry) entries.delete(job.key);
        release(entry, job.key);
      } else if (entries.get(job.key) === entry && !entry.released) {
        result = asset;
      }
    } catch {
      if (entry) {
        if (entries.get(job.key) === entry) entries.delete(job.key);
        release(entry, job.key);
      }
    } finally {
      pending.delete(job.key);
      job.settled = true;
      active -= 1;
      job.resolve(result);
      pump();
    }
  }

  function pump() {
    if (closed) return;
    while (active < parallelLimit && queue.length) {
      const job = queue.shift();
      if (job.settled) continue;
      if (!isNeeded(job.key)) { cancelQueued(job); continue; }
      job.started = true;
      active += 1;
      void run(job);
    }
  }

  return {
    get,
    has: (key) => entries.has(key),
    get size() { return entries.size; },
    request(key) {
      if (closed) return Promise.resolve(null);
      if (entries.has(key)) return Promise.resolve(get(key));
      if (pending.has(key)) return pending.get(key).promise;
      if (!isNeeded(key)) return Promise.resolve(null);
      const job = { key, started: false, settled: false };
      job.promise = new Promise((resolve) => { job.resolve = resolve; });
      pending.set(key, job);
      queue.push(job);
      pump();
      return job.promise;
    },
    prune(retained = new Set()) {
      if (closed) return;
      for (const job of queue) if (!isNeeded(job.key)) cancelQueued(job);
      let idle = 0;
      for (const key of entries.keys()) if (!retained.has(key)) idle += 1;
      for (const [key, entry] of entries) {
        if (idle <= spareLimit) break;
        if (retained.has(key)) continue;
        entries.delete(key);
        release(entry, key);
        idle -= 1;
      }
      pump();
    },
    dispose() {
      if (closed) return;
      closed = true;
      for (const job of queue) cancelQueued(job);
      queue.length = 0;
      const owned = [...entries];
      entries.clear();
      for (const [key, entry] of owned) release(entry, key);
    },
  };
}
