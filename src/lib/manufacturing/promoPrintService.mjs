import { assetKey, validateRelease } from "./integration.mjs";
import { PROMO_ARTWORK, PROMO_INSERT_VERSION } from "./promoArtwork.mjs";

const statusFields = "status,sheet_count,issue,updated_at,offer_version";

async function result(query) {
  const { data, error } = await query;
  if (error) {
    const conflict = error.code === "P0001";
    throw Object.assign(new Error(conflict ? error.message : "The promo print queue is unavailable."), {
      status: conflict ? 409 : 503,
    });
  }
  return data;
}

export function promoPrintService(db) {
  async function artwork(id) {
    const row = await result(db.from("manufacturing_releases").select("manifest_text").eq("id", id).single());
    const release = validateRelease(JSON.parse(row.manifest_text));
    if (release.promoInsertVersion !== PROMO_INSERT_VERSION) throw new Error("Publish the Epson promo artwork before printing.");
    const { releaseId, promoInsertVersion, printTemplates } = release;
    const ids = [PROMO_ARTWORK.id, printTemplates.fronts.background.assetId];
    return { releaseId, promoInsertVersion, printTemplates, assets: Object.fromEntries(ids.map(key => [key, release.assets[key]])) };
  }
  const update = (orderId, leaseToken, action, issue = null) => result(db.rpc("update_store_reef_promo_print", {
    p_order: orderId, p_token: leaseToken, p_action: action, p_issue: issue,
  }));
  return {
    async claim(leaseToken, allowTest) {
      const job = await result(db.rpc("claim_store_reef_promo_print", { p_token: leaseToken, p_allow_test: allowTest }));
      if (!job) return null;
      try {
        return {
          order_id: job.order_id, order_number: job.order_number, lease_token: leaseToken,
          sheets: job.sheets.map(({ productId, unitIndex, codes }) => ({ productId, unit: unitIndex, codes })),
          release: await artwork(job.release_id),
        };
      } catch (error) {
        await update(job.order_id, leaseToken, "block", "Could not load the pinned Epson promo artwork. Verify the release, then requeue the sheets.");
        throw error;
      }
    },
    update,
    async asset(orderId, leaseToken, id) {
      const row = await result(db.from("store_reef_promo_print_jobs").select("release_id").eq("order_id", orderId)
        .eq("lease_token", leaseToken).eq("status","preparing").gt("leased_until", new Date().toISOString()).maybeSingle());
      if (!row) return null;
      const release = await artwork(row.release_id);
      return Object.hasOwn(release.assets, id) ? assetKey(release.assets[id]) : null;
    },
    async status(orderId) {
      const job = await result(db.from("store_reef_promo_print_jobs").select(statusFields).eq("order_id", orderId).maybeSingle());
      if (!job) return null;
      const { offer_version, ...summary } = job;
      return offer_version === 1 ? { ...summary, retired: true } : summary;
    },
    review: (orderId, action, expectedUpdatedAt) => result(db.rpc("admin_store_reef_promo_print", {
      p_order: orderId, p_action: action, p_expected: expectedUpdatedAt,
    })),
  };
}
