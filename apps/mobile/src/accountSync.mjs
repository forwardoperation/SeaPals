import { mergeCachedValues, mergeProgress, normalizeProgress, readProgress, sameProgress, storeProgress } from "./accountProgress.mjs";
import { MOBILE_STORAGE_KEY, parseStoredValues } from "./storage.mjs";

const ACTIVE = "searealm.signed-in-player.v1";
const ADOPTED = "searealm.guest-transfer.v1";
const CHECKPOINT = "searealm.cloud-checkpoint.v1";
const path = "/api/players/progress";

async function request(method, accountId, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(path, { method, credentials: "same-origin", cache: "no-store",
      headers: body ? { "Content-Type": "application/json", "X-SeaRealm-Player": accountId } : undefined,
      body: body ? JSON.stringify(body) : undefined, signal: controller.signal });
    return { status: response.status, ...(await response.json()) };
  } finally { clearTimeout(timeout); }
}

export function storageKeyForPlayer(accountId) {
  return accountId ? `${MOBILE_STORAGE_KEY}.player.${accountId}` : MOBILE_STORAGE_KEY;
}

export function adoptGuestSave(device, accountId) {
  if (!accountId || device.getItem(ADOPTED)) return;
  const destination = storageKeyForPlayer(accountId);
  const guest = device.getItem(MOBILE_STORAGE_KEY);
  const existing = device.getItem(destination);
  if (guest && guest !== existing) {
    if (!existing) device.setItem(destination, guest);
    else {
      // A previous import may have persisted the account copy just before a
      // full disk or tab closure interrupted cleanup. Recover both versions.
      const guestValues = parseStoredValues(guest);
      const accountValues = parseStoredValues(existing);
      const { values } = mergeCachedValues(null, guestValues, accountValues);
      device.setItem(destination, JSON.stringify({ version: 1, values }));
    }
  }
  // The account copy is durable before guest data is removed. Only the first
  // signed-in player on a device can adopt the legacy, unscoped save.
  device.setItem(ADOPTED, accountId);
  if (guest) device.removeItem(MOBILE_STORAGE_KEY);
}

export function createAccountSync({ storage, accountId, identityChanged, send, notifyStatus, initialResponse }) {
  let checkpoint = JSON.parse(storage.getItem(CHECKPOINT) ?? "null") ?? { revision: 0, progress: null };
  let previous = readProgress(storage);
  let stopped = false, pending = null, timer;
  const changeListeners = new Set();
  let receivedProgress = false;
  storage.subscribeAccountProgress = fn => {
    changeListeners.add(fn);
    if (receivedProgress) fn();
    return () => changeListeners.delete(fn);
  };
  storage.notifyAccountProgress = () => {
    receivedProgress = true;
    for (const listener of changeListeners) listener();
  };

  async function synchronize() {
    notifyStatus("syncing", "Syncing progress…");
    let remote = initialResponse ?? await send("GET", accountId);
    initialResponse = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (stopped) return;
      if ([401, 403].includes(remote.status) || (remote.accountId && remote.accountId !== accountId)) {
        identityChanged([401, 403].includes(remote.status));
        return;
      }
      if (![200, 409].includes(remote.status) || remote.accountId !== accountId) throw new Error("offline");
      const local = normalizeProgress(readProgress(storage));
      const merged = mergeProgress(checkpoint.progress, local, remote.progress);
      if (!sameProgress(merged, remote.progress)) {
        const result = await send("POST", accountId, { revision: remote.revision, progress: merged });
        if (stopped) return;
        if (result.status === 409 || [401, 403].includes(result.status)) { remote = result; continue; }
        if (result.status !== 200 || result.accountId !== accountId) throw new Error(result.status === 400 ? "invalid" : "offline");
        remote = result;
      }
      // Writes made during the network request remain pending for the next
      // revision. A response for an older local save never overwrites them.
      const saved = readProgress(storage);
      const now = normalizeProgress(saved);
      const next = sameProgress(now, local) ? remote.progress : mergeProgress(local, now, remote.progress);
      const rejected = Object.keys(now.collection.receipts).some(id => !Object.hasOwn(next.collection.receipts, id));
      checkpoint = { revision: remote.revision, progress: remote.progress };
      previous = next;
      if (!sameProgress(saved, next)) {
        storeProgress(storage, next);
        storage.notifyAccountProgress();
      }
      storage.setItem(CHECKPOINT, JSON.stringify(checkpoint));
      await storage.flush();
      if (stopped) return;
      if (!sameProgress(next, remote.progress)) schedule();
      notifyStatus("saved", rejected
        ? "Progress synced. A purchase from another device used the available credits first."
        : "Progress synced to your account.");
      return;
    }
    schedule();
  }
  function sync() {
    if (stopped || pending) return pending;
    pending = synchronize().catch(error => {
      if (!stopped) notifyStatus(error.message === "invalid" ? "error" : "offline",
        error.message === "invalid" ? "Your progress is saved here. Account sync needs another try." : "Saved on this device. Account sync will retry.");
    }).finally(() => { pending = null; });
    return pending;
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(sync, 650);
  }
  const unsubscribe = storage.subscribe(error => {
    if (stopped || error) return;
    const next = readProgress(storage);
    if (!sameProgress(next, previous)) { previous = next; schedule(); }
  });
  return { sync, stop() { stopped = true; clearTimeout(timer); unsubscribe(); } };
}

// The bundled native game remains usable without a web session. Its account
// action opens the hosted app, where Safari owns the verified account cookie.
export async function mountPlayerStorage({ prepareStorage, mount, send = request }) {
  if (!location.pathname.startsWith("/app/")) { mount(await prepareStorage(), "device"); return; }
  const device = window.localStorage;
  let accountId, storage, controller, switchSequence = 0;
  async function identify({ signedOut = false } = {}) {
    const sequence = ++switchSequence;
    let nextId = signedOut ? null : device.getItem(ACTIVE);
    let initialResponse;
    if (!signedOut) {
      try {
        const result = await send("GET");
        if (result.status === 200) initialResponse = result;
        if ([401, 403].includes(result.status)) nextId = null;
        else if (result.accountId) nextId = result.accountId;
      } catch { /* Keep the account's isolated, previously authenticated offline save. */ }
    }
    if (sequence !== switchSequence) return;
    if (storage && nextId === accountId) return;
    controller?.stop();
    if (storage) { await storage.flush(); storage.dispose?.(); }
    if (sequence !== switchSequence) return;
    if (nextId && navigator.locks?.request) {
      await navigator.locks.request("searealm-guest-adoption", () => adoptGuestSave(device, nextId));
    } else adoptGuestSave(device, nextId);
    if (sequence !== switchSequence) return;
    const nextStorage = await prepareStorage(storageKeyForPlayer(nextId));
    if (sequence !== switchSequence) { nextStorage.dispose?.(); return; }
    if (nextId && initialResponse?.progress) {
      const baseline = JSON.parse(nextStorage.getItem(CHECKPOINT) ?? "null")?.progress;
      const local = normalizeProgress(readProgress(nextStorage));
      const hydrated = mergeProgress(baseline, local, initialResponse.progress);
      storeProgress(nextStorage, hydrated);
      nextStorage.setItem(CHECKPOINT, JSON.stringify({ revision: initialResponse.revision, progress: initialResponse.progress }));
      await nextStorage.flush();
      if (sequence !== switchSequence) { nextStorage.dispose?.(); return; }
    }
    accountId = nextId;
    if (accountId) device.setItem(ACTIVE, accountId);
    else device.removeItem(ACTIVE);
    storage = nextStorage;
    storage.accountId = accountId;
    const listeners = new Set();
    let status = nextId ? { state: "syncing", message: "Syncing progress…" } : { state: "guest", message: "Progress is saved on this device." };
    storage.getSyncStatus = () => status;
    storage.subscribeSync = fn => { listeners.add(fn); return () => listeners.delete(fn); };
    controller = nextId ? createAccountSync({ storage, accountId, send, initialResponse,
      identityChanged: signedOut => void identify({ signedOut }), notifyStatus(state, message) {
      status = { state, message };
      for (const listener of listeners) listener(status);
    } }) : null;
    storage.syncNow = () => controller?.sync();
    mount(storage, nextId ?? "guest");
    void controller?.sync();
  }
  await identify();
  window.addEventListener("searealm-account-changed", () => void identify({ signedOut: true }));
  window.addEventListener("storage", event => {
    if (event.key === ACTIVE && event.newValue !== accountId) void identify({ signedOut: !event.newValue });
  });
  const refresh = () => { if (!document.hidden) { if (controller) void controller.sync(); else void identify(); } };
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  window.addEventListener("pageshow", refresh);
  window.setInterval(refresh, 45000);
}
