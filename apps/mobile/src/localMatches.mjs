export const LOCAL_MATCHES_KEY = "searealm.match-results.v1";

// Preserve historical CPU records for account sync and shop credits. Only
// the online match service can change a player's competitive standing.
const MODES = ["casual", "ranked", "build", "online"];
const OUTCOMES = ["win", "loss", "draw"];
const localMode = (mode) => mode === "ranked" ? "casual" : mode;

export function createLocalMatch({ kind, previous, playerDeckId }, requestedMode = "casual", requestedSnapshot = null) {
  let mode = "casual";
  let playerDeckSnapshot = requestedSnapshot;
  if (kind === "launch") {
    mode = requestedMode;
  } else if (kind === "rematch" && previous) {
    mode = previous.mode;
    playerDeckSnapshot = previous.playerDeckSnapshot;
  }
  if (!MODES.includes(mode)) throw new Error("Unknown match mode.");
  if ((playerDeckSnapshot || mode === "build" || playerDeckId.startsWith("custom-")) && playerDeckSnapshot?.id !== playerDeckId) {
    throw new Error("Select a valid deck for this match.");
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { id, mode: localMode(mode), playerDeckSnapshot: playerDeckSnapshot ?? null };
}

function isResult(value) {
  return value && typeof value.id === "string" && value.id.length > 0 && MODES.includes(value.mode)
    && OUTCOMES.includes(value.outcome) && typeof value.playerDeckId === "string"
    && typeof value.opponentDeckId === "string";
}

export function readLocalMatches(raw) {
  if (raw == null) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || !rows.every(isResult)
      || new Set(rows.map(({ id }) => id)).size !== rows.length) {
    throw new Error("Your saved match record could not be read.");
  }
  return rows;
}

export function recordLocalMatchResult(matches, result) {
  if (!isResult(result)) throw new Error("This match has no valid result.");
  if (matches.some(({ id }) => id === result.id)) return matches;
  const { id, mode, outcome, playerDeckId, opponentDeckId } = result;
  return [...matches, { id, mode: localMode(mode), outcome, playerDeckId, opponentDeckId }];
}

export function summarizeLocalMatches(matches) {
  let wins = 0, losses = 0;
  for (const { outcome } of matches) {
    if (outcome === "win") wins++;
    if (outcome === "loss") losses++;
  }
  return { played: matches.length, wins, losses, draws: matches.length - wins - losses };
}
