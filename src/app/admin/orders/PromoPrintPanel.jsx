"use client";

import { useEffect, useState } from "react";

const endpoint = "/api/admin/store/promo-prints";
const statusLabels = {
  queued: "Queued for printing",
  preparing: "Preparing sheets",
  submitting: "Sending sheets to the printer",
  submitted: "Submitted to the printer",
  needs_review: "Check physical output",
};
const buttonClass = "rounded-lg border border-cyan-700 px-3 py-2 text-sm font-bold text-cyan-900 disabled:opacity-50";

function displayIssue(value) {
  return String(value || "").replace(/\b[0-9a-f]{4}(?:[\s-]?[0-9a-f]{4}){3}\b/gi, "[code hidden]");
}

export function PromoPrintStatus({ job, busy, onAction, manualSheet = false }) {
  const [checked, setChecked] = useState(false);
  if (!job) return <p>No separate promo sheet job is recorded for this order.</p>;
  if (job.retired) return <>
    <p className="font-semibold text-slate-900">Retired promo offer · {job.sheet_count} {job.sheet_count === 1 ? "sheet" : "sheets"}</p>
    <p>Last recorded printer status was {String(job.status).replaceAll("_", " ")}. This print record is kept for order history.</p>
    {job.issue && <p className="text-amber-900">{displayIssue(job.issue)}</p>}
  </>;
  const review = job.status === "needs_review";
  return (
    <>
      <p aria-live="polite" className="font-semibold text-slate-900">
        {statusLabels[job.status] || "Print status unavailable"}
        {job.sheet_count > 0 && ` · ${job.sheet_count} ${job.sheet_count === 1 ? "sheet" : "sheets"}`}
      </p>
      {job.issue && <p className="text-amber-900">{displayIssue(job.issue)}</p>}
      {review && (
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={checked} disabled={busy}
            onChange={(event) => setChecked(event.target.checked)} />
          {manualSheet ? "I checked that this sheet printed and all six codes are legible." :
            "I checked the printer output. All sheets for this order are present and legible."}
        </label>
      )}
      {(review || job.status === "submitted") && (
        <>
          <div className="flex flex-wrap gap-2">
            {review && <button type="button" className={buttonClass} disabled={busy || !checked}
              onClick={() => onAction("confirm")}>{manualSheet ? "Confirm sheet printed" : "Confirm sheets printed"}</button>}
            <button type="button" className={buttonClass} disabled={busy}
              onClick={() => onAction("reprint")}>{manualSheet ? "Reprint this sheet" : "Reprint the same sheets"}</button>
          </div>
          <p className="text-xs text-slate-600">{manualSheet
            ? "A reprint uses the same six codes. Discard duplicate copies."
            : "Reprints reuse the original codes. Pack one set and discard any duplicate sheets."}</p>
        </>
      )}
    </>
  );
}

export default function PromoPrintPanel({ orderId, adminToken }) {
  const [job, setJob] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setJob(null);
    async function load() {
      try {
        const response = await fetch(`${endpoint}?orderId=${encodeURIComponent(orderId)}`, {
          headers: { "x-admin-token": adminToken }, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load the promo print job.");
        if (!controller.signal.aborted) setJob(data.job);
      } catch (failure) {
        if (!controller.signal.aborted) setError(displayIssue(failure.message));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [orderId, adminToken, refresh]);

  async function act(action) {
    if (loading || sending || !job?.updated_at) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "x-admin-token": adminToken, "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, action, expectedUpdatedAt: job.updated_at }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update the promo print job.");
      setJob(data.job);
    } catch (failure) {
      setError(displayIssue(failure.message));
      setRefresh((value) => value + 1);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-black text-slate-950">Promo code sheets</h4>
        <button type="button" className="text-sm font-bold text-cyan-800 underline disabled:opacity-50"
          disabled={loading || sending} onClick={() => { setError(""); setRefresh((value) => value + 1); }}>
          Refresh print status
        </button>
      </div>
      {error && <p role="alert" className="text-rose-800">{error}</p>}
      {loading ? <p role="status">Loading print status…</p> :
        (job || !error) && <PromoPrintStatus key={job?.updated_at || "empty"} job={job} busy={sending} onAction={act} />}
    </section>
  );
}
