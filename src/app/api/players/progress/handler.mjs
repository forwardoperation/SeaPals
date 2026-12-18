import { isTrustedSameOriginMutation } from "../../../../lib/sameOriginMutation.mjs";
import { readCardStore } from "../../../../lib/playerCardStore.mjs";
import { readableByBeta10 } from "../../../../../apps/mobile/src/digitalShop.mjs";
import { normalizeProgress } from "../../../../../apps/mobile/src/accountProgress.mjs";

const MAX_BYTES = 2 * 1024 * 1024;
function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

async function readSave(request) {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw new RangeError();
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new RangeError(); }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { reader.releaseLock(); }
}

export function createProgressHandler({ authorize, createAdmin }) {
  return async function handle(request) {
    const write = request.method === "POST";
    if (write && !isTrustedSameOriginMutation(request)) return json({ error: "Open SeaRealm to sync your progress." }, 403);
    // Beta 9 cannot read nine-card packs. Beta 10 accepts those, but rejects
    // receipts at the new prices. Keep both working until a save needs an update.
    const format = request.headers.get("X-SeaRealm-Progress");
    let legacy = format !== "2" && format !== "3";
    const incompatible = collection => (legacy && collection?.starterId !== undefined) ||
      (format !== "3" && Object.values(collection?.receipts ?? {}).some(receipt => !readableByBeta10(receipt)));
    const updateRequired = () => json({ error: "Update SeaRealm to sync this collection." }, 426);
    let accountId;
    try {
      ({ id: accountId } = await authorize());
      if (write && request.headers.get("X-SeaRealm-Player") !== accountId) {
        return json({ error: "The active account changed.", accountId }, 409);
      }
      const admin = createAdmin();
      if (write) {
        let progress, revision;
        try {
          const body = await readSave(request);
          revision = body.revision;
          if (!Number.isSafeInteger(revision) || revision < 0) throw new Error();
          legacy = body.progress?.collection?.starterId === undefined;
          progress = normalizeProgress(body.progress);
          if (legacy) {
            // Unopened match rewards are derived from history on upgrade.
            delete progress.collection.starterId;
            for (const [key, pack] of Object.entries(progress.collection.packs)) {
              if (pack.cardIds?.length === 9) return updateRequired();
              if (key.startsWith("match:")) delete progress.collection.packs[key];
            }
          }
        } catch (error) {
          if (error instanceof RangeError) return json({ error: "Progress is too large to sync." }, 413);
          return json({ error: "This progress could not be read." }, 400);
        }
        if (revision > 0) {
          const current = await admin.from("player_game_progress").select("revision,progress").eq("user_id", accountId).maybeSingle();
          if (current.error) throw current.error;
          if (incompatible(current.data?.progress?.collection)) return updateRequired();
          if (!legacy && current.data?.revision === revision) {
            const prior = normalizeProgress(current.data.progress).collection;
            if (prior.starterId && prior.starterId !== progress.collection.starterId) {
              return json({ accountId, ...current.data }, 409);
            }
          }
        }
        const next = { revision: revision + 1, progress, updated_at: new Date().toISOString() };
        const table = admin.from("player_game_progress");
        const query = revision === 0
          ? table.insert({ ...next, user_id: accountId })
          : table.update(next).eq("user_id", accountId).eq("revision", revision);
        const { data, error } = await query.select("revision,progress").maybeSingle();
        if (error && !(revision === 0 && error.code === "23505")) throw error;
        if (data) return json({ accountId, ...data });
      }
      const { data, error } = await admin.from("player_game_progress").select("revision,progress").eq("user_id", accountId).maybeSingle();
      if (error) throw error;
      if (incompatible(data?.progress?.collection)) return updateRequired();
      let store;
      if (!write) {
        // A billing outage must never prevent sign-in or free play.
        try { store = await readCardStore(admin, accountId); } catch { /* keep the device cache */ }
      }
      return json({ accountId, revision: data?.revision ?? 0, progress: data?.progress ?? null, store }, write ? 409 : 200);
    } catch (error) {
      if (!accountId && [401, 403].includes(error?.status)) {
        // Only a signed-in adult finishing setup needs to see which email was verified.
        return json({ error: error.message, ...(error.status === 403 && { email: error.email }) }, error.status);
      }
      return json({ error: "Account saves are temporarily unavailable.", accountId }, 503);
    }
  };
}
