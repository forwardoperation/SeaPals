import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { CANONICAL_SITE_ORIGIN } from "../../../src/lib/siteIdentity.mjs";

export const PROGRESS_VERSION = "3";
const PLAYER_PATH = /^\/api\/players\/(?:access|cards|progress|profile|friends|signout|rankings|matches(?:\?id=[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12})?)$/;
const RANKED_REPORT = "/api/simulator/multiplayer";
const TIMEOUT_MS = 15000;

async function nativeRequest(http, path, options) {
  const { signal, body } = options;
  const method = options.method?.toUpperCase() ?? "GET";
  if (method !== "GET" && method !== "POST") throw new TypeError("Unsupported player request.");
  const headers = { Accept: "application/json", "Cache-Control": "no-store" };
  const player = new Headers(options.headers).get("X-SeaRealm-Player");
  if (player) headers["X-SeaRealm-Player"] = player;
  if (path === "/api/players/progress") headers["X-SeaRealm-Progress"] = PROGRESS_VERSION;
  if (method === "POST") {
    headers.Origin = CANONICAL_SITE_ORIGIN;
    headers["Content-Type"] = "application/json";
  }

  // URLSession keeps the first-party session cookies. Never copy credentials
  // into the game save or forward arbitrary headers or redirects to a new host.
  const url = CANONICAL_SITE_ORIGIN + path;
  const request = {
    url, method, headers, disableRedirects: true, responseType: "json",
    connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS,
    ...(method === "POST" && body != null && { data: JSON.parse(body) }),
  };
  // CapacitorHttp cannot cancel an in-flight URLSession task. Stop waiting and
  // ignore late results when the player changes screens or signs out.
  let abort;
  const interrupted = new Promise((_, reject) => {
    abort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", abort, { once: true });
  });
  try {
    const reply = await Promise.race([http.request(request), interrupted]);
    if ((reply.url && reply.url !== url) || (reply.status >= 300 && reply.status < 400)) {
      throw new TypeError("Unexpected player service redirect.");
    }
    const data = typeof reply.data === "string" ? reply.data : JSON.stringify(reply.data);
    return new Response(reply.status === 204 ? null : data, {
      status: reply.status, headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new TypeError("Could not reach SeaRealm.", { cause: error });
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

export function createPlayerRequest({
  nativeHttp = Capacitor.isNativePlatform() ? CapacitorHttp : null,
  fetchWeb = fetch,
  recheck = () => window.dispatchEvent(new Event("searealm-recheck-account")),
} = {}) {
  return async function playerRequest(path, options = {}) {
    const report = path === RANKED_REPORT || path === "/api/players/rankings";
    if (typeof path !== "string" || (!PLAYER_PATH.test(path) && path !== RANKED_REPORT)
      || (report && (options.method ?? "GET").toUpperCase() !== "GET")) throw new TypeError("Invalid player endpoint.");
    options.signal?.throwIfAborted();
    const response = nativeHttp
      ? await nativeRequest(nativeHttp, path, options)
      : await fetchWeb(path, { ...options, credentials: "same-origin", cache: "no-store", redirect: "error" });
    options.signal?.throwIfAborted();
    // Access and progress drive the account gate directly. Rechecking either
    // from here would loop while signed out or waiting for family approval.
    if ((response.status === 401 || response.status === 403)
      && path !== "/api/players/progress" && path !== "/api/players/access") recheck();
    return response;
  };
}

export const playerRequest = createPlayerRequest();
