"use client";

import { useEffect, useRef, useState } from "react";
import { PromoPrintStatus } from "../orders/PromoPrintPanel";

const retryKey = "searealm-manual-promo-sheet-request";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function savedRequestId() {
  try {
    const id = sessionStorage.getItem(retryKey);
    return uuidPattern.test(id) ? id : null;
  } catch { return null; }
}

function formatDate(value) {
  return new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export default function ManualPromoSheets({ busy, lastUpdated, onLoad, onUpdate }) {
  const [jobs, setJobs] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [pendingId, setPendingId] = useState(null);
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [sending, setSending] = useState(false);
  const pending = useRef(null);
  const read = useRef(null);
  const writing = useRef(false);
  const mounted = useRef(false);

  function resolveRequest(job) {
    if (!pending.current || job.request_id !== pending.current) return;
    try {
      if (sessionStorage.getItem(retryKey) === pending.current) sessionStorage.removeItem(retryKey);
    } catch { /* The request can still be recovered from the print history. */ }
    pending.current = null;
    setPendingId(null);
    setSelectedId(job.job_id);
    setActionError("");
  }

  useEffect(() => {
    mounted.current = true;
    pending.current = savedRequestId();
    setPendingId(pending.current);
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (writing.current) return;
    const controller = new AbortController();
    read.current = controller;
    async function load() {
      try {
        const { jobs: recent } = await onLoad({ signal: controller.signal });
        if (controller.signal.aborted) return;
        setJobs(recent);
        setReadError("");
        const recovered = pending.current && recent.find((job) => job.request_id === pending.current);
        if (recovered) resolveRequest(recovered);
      } catch (error) {
        if (!controller.signal.aborted && error.name !== "AbortError") setReadError(error.message);
      }
    }
    load();
    return () => controller.abort();
  }, [lastUpdated, refresh, onLoad]);

  const selected = jobs?.find((job) => job.job_id === selectedId) ?? jobs?.[0];
  async function act(action) {
    if (busy || writing.current || (action !== "create" && !selected)) return;
    writing.current = true;
    read.current?.abort();
    setSending(true);
    setActionError("");
    try {
      let payload;
      if (action === "create") {
        pending.current ??= savedRequestId() ?? crypto.randomUUID();
        setPendingId(pending.current);
        try { sessionStorage.setItem(retryKey, pending.current); }
        catch { /* Keep the same request in memory when storage is unavailable. */ }
        payload = { action, requestId: pending.current };
      } else {
        payload = { action, jobId: selected.job_id, expectedUpdatedAt: selected.updated_at };
      }
      const job = await onUpdate(payload);
      if (!mounted.current) return;
      resolveRequest(job);
      setSelectedId(job.job_id);
      setJobs((previous) => [job, ...(previous ?? []).filter((item) => item.job_id !== job.job_id)]);
    } catch (error) {
      if (mounted.current && error.name !== "AbortError") setActionError(error.message || "Could not update the sheet.");
    } finally {
      writing.current = false;
      if (mounted.current) {
        setSending(false);
        setRefresh((value) => value + 1);
      }
    }
  }

  return (
    <section className="mb-5 min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700 shadow-sm"
      aria-labelledby="manual-promo-title">
      <h2 id="manual-promo-title" className="text-lg font-black text-slate-950">Starter Kit promo sheets</h2>
      <p>Print one Epson sheet with six new, single-use codes. Each code adds six free Reef Dive Packs to a Starter Kit order.</p>
      <button type="button" disabled={busy || sending} onClick={() => act("create")}
        className="rounded-xl bg-cyan-900 px-4 py-3 font-bold text-white disabled:opacity-40">
        {pendingId ? "Retry same sheet request" : "Print a new six-code sheet"}
      </button>
      {actionError && <p role="alert" className="text-rose-800">{actionError}</p>}
      {readError && <p role="alert" className="text-rose-800">{readError}</p>}
      {jobs === null && !readError && <p role="status">Loading recent sheets…</p>}
      {jobs?.length === 0 && <p>No manual sheets have been requested yet.</p>}
      {selected && (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <label className="block font-bold text-slate-900">
            Recent manual sheets
            <select value={selected.job_id} disabled={busy || sending}
              onChange={(event) => { setSelectedId(event.target.value); setActionError(""); }}
              className="mt-1 block w-full max-w-xl rounded-lg border border-slate-300 bg-white p-2 text-sm">
              {jobs.map((job) => <option key={job.job_id} value={job.job_id}>
                {job.order_number} · {formatDate(job.created_at)} · {job.livemode ? "Live" : "Test"}
              </option>)}
            </select>
          </label>
          <PromoPrintStatus key={selected.job_id + selected.updated_at} job={selected}
            busy={busy || sending} manualSheet onAction={act} />
          <p>{selected.valid_from
            ? `Codes are valid for 30 days from ${formatDate(selected.valid_from)}.`
            : "The 30-day window starts when the printer accepts the sheet or staff confirms it printed."}</p>
        </div>
      )}
    </section>
  );
}
