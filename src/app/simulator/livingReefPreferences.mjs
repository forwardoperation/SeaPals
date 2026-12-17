export const REEF_VIEW_STORAGE_KEY = "searealm.reef-view.v1";
export const REEF_VIEWS = [
  { id: "top-down", label: "Top-down" },
  { id: "platform", label: "Reef platform" },
];

export function reefCameraViewForArena(view, arena = "reef") {
  return arena === "reef" && view === "platform" ? "platform" : "top-down";
}

export function readReefViewPreference(storage) {
  try { return reefCameraViewForArena(storage?.getItem(REEF_VIEW_STORAGE_KEY)); }
  catch { return "top-down"; }
}

export function writeReefViewPreference(storage, view) {
  if (!REEF_VIEWS.some(entry => entry.id === view)) return false;
  try {
    if (!storage?.setItem) return false;
    storage.setItem(REEF_VIEW_STORAGE_KEY, view);
    return true;
  } catch { return false; }
}
