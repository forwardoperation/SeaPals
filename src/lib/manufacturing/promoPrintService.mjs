import { assetKey, validateRelease } from "./integration.mjs";
import { PROMO_ARTWORK, supportsPromoPrintVersion } from "./promoArtwork.mjs";

const statusFields = "status,sheet_count,issue,updated_at,offer_version";
const alertPageSize = 4;

function checked(response) {
  const { error } = response;
  if (error) {
    const conflict = error.code === "P0001";
    throw Object.assign(new Error(conflict ? error.message : "The promo print queue is unavailable."), {
      status: conflict ? 409 : 503,
    });
  }
  return response;
}
const result = async query => checked(await query).data;

// Agent errors may contain private paths, command output or a printed code.
// Return only actionable categories from them at the shared technician station.
function promoIssue(issue) {
  const text = String(issue ?? "");
  if (/jam/i.test(text)) return "Clear the paper jam and check which sheets reached the output tray.";
  if (/out of paper|paper empty|paper out/i.test(text)) return "Load paper in the Epson and check its print queue.";
  if (/ink|toner/i.test(text)) return "Check the Epson ink supply and its print queue.";
  if (/offline|not reachable|not connected/i.test(text)) return "Reconnect the Epson and check its print queue.";
  if (/artwork|release|checksum/i.test(text)) return "Check the saved promo artwork release before reprinting.";
  return "Check the Epson output tray and print queue before continuing.";
}

export function promoPrintService(db) {
  async function artwork(id, kind) {
    const row = await result(db.from("manufacturing_releases").select("manifest_text").eq("id", id).single());
    const release = validateRelease(JSON.parse(row.manifest_text));
    if (!supportsPromoPrintVersion(release.promoInsertVersion, kind)) throw new Error("Publish the Epson promo artwork before printing.");
    const { releaseId, promoInsertVersion, printTemplates } = release;
    const ids = [PROMO_ARTWORK.id, printTemplates.fronts.background.assetId];
    return { releaseId, promoInsertVersion, printTemplates, assets: Object.fromEntries(ids.map(key => [key, release.assets[key]])) };
  }
  const update = (jobId, leaseToken, action, issue = null) => result(db.rpc("update_store_reef_promo_print", {
    p_order: jobId, p_token: leaseToken, p_action: action, p_issue: issue,
  }));
  const reviewRows = (fields, options) => db.from("store_reef_promo_print_jobs")
    .select(fields, options).eq("status", "needs_review").eq("offer_version", 2);
  const review = (jobId, action, expectedUpdatedAt, kind = "order") => result(db.rpc("admin_store_reef_promo_print", {
    p_order: jobId, p_action: action, p_expected: expectedUpdatedAt, ...(kind === "manual" ? { p_kind: kind } : {}),
  }));
  async function alerts(page) {
    const offset = (page - 1) * alertPageSize;
    const response = await reviewRows("job_id,job_kind,status,sheet_count,issue,updated_at,store_orders!order_id(order_number)", { count: "exact" })
      .order("updated_at").order("job_id").range(offset, offset + alertPageSize - 1);
    if (page > 1 && (response.error?.code === "PGRST103" || (!response.error && !response.data.length))) return alerts(1);
    const { data, count } = checked(response);
    const jobs = data.map(row => ({
      job_id: row.job_id, job_kind: row.job_kind, status: row.status, sheet_count: row.sheet_count,
      issue: promoIssue(row.issue), updated_at: row.updated_at, order_number: row.job_kind === "manual"
        ? "PROMO-" + row.job_id.slice(0, 8).toUpperCase() : row.store_orders?.order_number || "Customer order",
    }));
    return { jobs, total: count, page, pageSize: alertPageSize };
  }
  return {
    alerts,
    alertCount: async () => checked(await reviewRows("job_id", { head: true, count: "exact" })).count,
    async reviewAlert(jobId, action, expectedUpdatedAt, kind) {
      const current = await result(reviewRows("job_id").eq("job_id", jobId)
        .eq("job_kind", kind).eq("updated_at", expectedUpdatedAt).maybeSingle());
      if (!current) throw Object.assign(new Error("This promo alert changed. Check its current printer status."), { status: 409 });
      // The RPC checks the original timestamp under its row lock.
      return review(jobId, action, expectedUpdatedAt, kind);
    },
    async claim(leaseToken, allowTest) {
      const job = await result(db.rpc("claim_store_reef_promo_print", { p_token: leaseToken, p_allow_test: allowTest }));
      if (!job) return null;
      const jobId = job.job_id ?? job.order_id, kind = job.job_kind ?? "order";
      try {
        return {
          job_id: jobId, job_kind: kind,
          order_id: job.order_id, order_number: job.order_number, lease_token: leaseToken,
          sheets: job.sheets.map(({ productId, unitIndex, codes }) => ({ productId, unit: unitIndex, codes })),
          release: await artwork(job.release_id, kind),
        };
      } catch (error) {
        await update(jobId, leaseToken, "block", "Could not load the pinned Epson promo artwork. Verify the release, then requeue the sheets.");
        throw error;
      }
    },
    update,
    async asset(jobId, leaseToken, id) {
      const row = await result(db.from("store_reef_promo_print_jobs").select("release_id,order_id").eq("job_id", jobId)
        .eq("lease_token", leaseToken).eq("status","preparing").gt("leased_until", new Date().toISOString()).maybeSingle());
      if (!row) return null;
      const release = await artwork(row.release_id, row.order_id ? "order" : "manual");
      return Object.hasOwn(release.assets, id) ? assetKey(release.assets[id]) : null;
    },
    async status(orderId) {
      const job = await result(db.from("store_reef_promo_print_jobs").select(statusFields).eq("order_id", orderId).maybeSingle());
      if (!job) return null;
      const { offer_version, ...summary } = job;
      return offer_version === 1 ? { ...summary, retired: true } : summary;
    },
    createManual: (requestId, livemode) => result(db.rpc("request_manual_reef_promo_print", {
      p_request_id: requestId, p_livemode: livemode,
    })),
    listManual: () => result(db.rpc("list_manual_reef_promo_prints", { p_limit: 50 })),
    review,
  };
}
