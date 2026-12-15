import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { App } from "@capacitor/app";
import { MOBILE_STORAGE_KEY, parseStoredValues, createDurableStorage } from "./storage.mjs";
import { mergeCachedValues, mergeProgress, normalizeProgress, readProgress, sameProgress, storeProgress } from "./accountProgress.mjs";

// Build 1 stored its unscoped iOS save in Preferences, separate from Safari.
export function deviceSaves() {
  return Capacitor.isNativePlatform() ? {
    async getItem(key) { return (await Preferences.get({ key })).value; },
    setItem(key, value) { return Preferences.set({ key, value }); },
    removeItem(key) { return Preferences.remove({ key }); },
  } : window.localStorage;
}

export async function prepareDeviceStorage(storageKey = MOBILE_STORAGE_KEY) {
  const native = Capacitor.isNativePlatform();
  const raw = native
    ? (await Preferences.get({ key: storageKey })).value
    : window.localStorage.getItem(storageKey);
  let previousTabSnapshot = raw;
  const scoped = !native && storageKey !== MOBILE_STORAGE_KEY;
  function writeScoped(value) {
    const disk = window.localStorage.getItem(storageKey);
    if (!disk || disk === previousTabSnapshot) window.localStorage.setItem(storageKey, value);
    else {
      // Another tab may have saved while both were offline. Reconcile before
      // replacing its durable copy and incorporate any edits made while waiting for the lock.
      const local = parseStoredValues(value);
      const { values, merged } = mergeCachedValues(parseStoredValues(previousTabSnapshot), local, parseStoredValues(disk));
      window.localStorage.setItem(storageKey, JSON.stringify({ version: 1, values }));
      const submitted = readProgress({ getItem: key => local[key] ?? null });
      const now = readProgress(storage);
      const next = sameProgress(submitted, now) ? merged : mergeProgress(submitted, normalizeProgress(now), merged);
      if (!sameProgress(now, next)) {
        storeProgress(storage, next);
        storage.notifyAccountProgress?.();
      }
    }
    previousTabSnapshot = value;
  }
  const storage = createDurableStorage(parseStoredValues(raw), async value => {
    if (native) await Preferences.set({ key: storageKey, value });
    else if (scoped && navigator.locks?.request) await navigator.locks.request(storageKey, () => writeScoped(value));
    else if (scoped) writeScoped(value);
    else window.localStorage.setItem(storageKey, value);
  });
  const save = () => { void storage.flush().catch(() => {}); };
  document.addEventListener("visibilitychange", save);
  window.addEventListener("pagehide", save);
  const appListener = native ? await App.addListener("appStateChange", save) : null;
  storage.dispose = () => {
    document.removeEventListener("visibilitychange", save);
    window.removeEventListener("pagehide", save);
    void appListener?.remove();
  };
  return storage;
}
