"use client";
import { useEffect, useRef, useState } from "react";
import { PromoPrintStatus } from "../orders/PromoPrintPanel";
import styles from "./Workshop.module.css";

export default function PromoAlerts({ count, busy, lastUpdated, onLoad, onReview }) {
  const [page, setPage] = useState(1), [snapshot, setSnapshot] = useState(null), [selectedId, setSelectedId] = useState("");
  const [readError, setReadError] = useState(""), [actionError, setActionError] = useState(""), [message, setMessage] = useState("");
  const [sending, setSending] = useState(false), [refresh, setRefresh] = useState(0);
  const read = useRef(null), writing = useRef(false), mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (writing.current) return;
    if (count === 0) {
      setSnapshot(null);
      setSelectedId("");
      setReadError("");
      setPage(1);
      return;
    }
    const controller = new AbortController();
    read.current = controller;
    async function load() {
      try {
        const data = await onLoad({ page, signal: controller.signal });
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setPage(data.page);
        setSelectedId(id => data.jobs.some(job => job.job_id === id) ? id : "");
        setReadError("");
      } catch (error) {
        if (!controller.signal.aborted && error.name !== "AbortError") setReadError(error.message || "Could not load promo alerts.");
      }
    }
    load();
    return () => controller.abort();
  }, [count, page, lastUpdated, onLoad, refresh]);

  const jobs = count !== 0 && snapshot?.page === page ? snapshot.jobs : [];
  const selected = jobs.find(job => job.job_id === selectedId);
  const locked = busy || sending;
  function navigate(next) {
    setSelectedId("");
    setActionError("");
    setMessage("");
    setPage(next);
  }
  async function review(action) {
    if (!selected || readError || busy || writing.current) return;
    writing.current = true;
    read.current?.abort();
    setSending(true);
    setActionError("");
    setMessage("");
    try {
      await onReview({ jobId: selected.job_id, kind: selected.job_kind, action, expectedUpdatedAt: selected.updated_at });
      if (mounted.current) {
        setMessage(action === "confirm" ? `${selected.order_number} marked printed.` : `${selected.order_number} queued again with its original codes.`);
        setSelectedId("");
      }
    } catch (error) {
      if (mounted.current && error.name !== "AbortError") setActionError(error.message || "Check the current promo print status.");
    } finally {
      writing.current = false;
      if (mounted.current) {
        setSending(false);
        setSnapshot(null);
        setRefresh(value => value + 1);
      }
    }
  }
  const total = count === 0 ? 0 : snapshot?.total ?? count;
  return <section className={styles.card} aria-label="Promo sheet alerts">
    <div className={styles.cardHeading}><h2>Promo sheet alerts</h2>{total != null && <span className={styles.count}>{total}</span>}</div>
    <div className={styles.detailBody}>
      {actionError && <p role="alert" className="text-amber-900">{actionError}</p>}
      {message && <p role="status">{message}</p>}
      {readError && <div role="alert" className="flex flex-wrap items-center gap-3 text-amber-900">
        <span>{readError}</span><button type="button" className={styles.secondary} disabled={locked} onClick={() => setRefresh(value => value + 1)}>Retry</button>
      </div>}
      {total === 0 ? <p>No promo sheets need attention.</p> : !jobs.length && !readError ? <p role="status">Loading promo alerts…</p> : null}
      {jobs.map(job => <button key={job.job_id} type="button" className={styles.alertCard} aria-pressed={job.job_id === selectedId}
        disabled={locked} onClick={() => { setSelectedId(job.job_id); setActionError(""); setMessage(""); }}>
        <span><strong>{job.order_number}</strong><small>{job.job_kind === "manual" ? "Manual promo sheet" : "Order promo sheets"} · Epson</small></span>
        <b>Review</b>
      </button>)}
      {selected && <div className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm [&_label]:min-h-12 [&_label]:items-center [&_input]:size-5">
        <h3 className="font-bold">{selected.order_number}</h3>
        <PromoPrintStatus key={selected.job_id + selected.updated_at} job={selected} busy={locked || !!readError}
          manualSheet={selected.job_kind === "manual"} onAction={review} />
      </div>}
    </div>
    {snapshot && count !== 0 && snapshot.total > snapshot.pageSize && <nav className={styles.pager} aria-label="Promo alert pages">
      <span>Page {snapshot.page} of {Math.ceil(snapshot.total / snapshot.pageSize)}</span>
      <div><button type="button" aria-label="Previous promo alerts" disabled={locked || page <= 1} onClick={() => navigate(page - 1)}>←</button>
        <button type="button" aria-label="Next promo alerts" disabled={locked || page >= Math.ceil(snapshot.total / snapshot.pageSize)} onClick={() => navigate(page + 1)}>→</button></div>
    </nav>}
  </section>;
}
