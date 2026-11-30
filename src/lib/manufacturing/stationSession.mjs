// Public fixture identity, accepted only by the standalone offline workshop server.
export const OFFLINE_PREVIEW_TOKEN = "local-preview";
export const OFFLINE_PREVIEW_PORT = 3128;
export const OFFLINE_PREVIEW_ORIGIN = `http://127.0.0.1:${OFFLINE_PREVIEW_PORT}`;
export const STAFF_TOKEN_KEY = "seapals-store-admin-token";
export const PREVIEW_EXIT_KEY = "seapals-offline-station-closed";

export function initialStationSession(origin, readSessionValue) {
  if (origin === OFFLINE_PREVIEW_ORIGIN || origin === `http://localhost:${OFFLINE_PREVIEW_PORT}`) {
    return { offline: true, credential: readSessionValue(PREVIEW_EXIT_KEY) ? "" : OFFLINE_PREVIEW_TOKEN };
  }
  return { offline: false, credential: readSessionValue(STAFF_TOKEN_KEY) ?? "" };
}
