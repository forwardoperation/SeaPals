"use client";

import { useEffect, useRef, useState } from "react";
import { printSidesForSheet } from "../../../lib/manufacturing/sheetKinds.mjs";
import { isReprintableSide } from "../../../lib/manufacturing/reprintPages.mjs";
import PagePreview from "./PagePreview";
import { pageReprintBlockedReason, pageReprintRetryKey, pageReprintSelectionError, pageReprintWasRejected, readPageReprintRetry } from "./productPages.mjs";
import styles from "./PartialPrints.module.css";

const PAGE_SIZE = 6;
const sameTarget = (a, b) => a.sheetId === b.sheetId && a.side === b.side;
const targetKey = ({ sheetId, side }) => `${sheetId}:${side}`;
const statusLabel = { submitted: "Sent", confirmed: "Checked", needs_review: "Needs review", queued: "Queued", submitting: "Sending" };

function runLabel(job) {
  const date = new Date(job.createdAt);
  const when = Number.isFinite(date.getTime()) ? date.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  return [job.displayNumber || "Saved run", when].filter(Boolean).join(" · ");
}

export default function ProductPrintPages({ productId, productName, busy, sessionKey, onLoadProductPages, onLoadPagePreview, onReprintPages, onOpenJob, tourStep }) {
  const [snapshot, setSnapshot] = useState(null), [loading, setLoading] = useState(true);
  const [orderId, setOrderId] = useState(""), [selected, setSelected] = useState([]);
  const [preview, setPreview] = useState(null), [pageIndex, setPageIndex] = useState(0);
  const [error, setError] = useState(""), [success, setSuccess] = useState("");
  const [reason, setReason] = useState("Replace damaged or missing pages"), [pending, setPending] = useState(null), [submitting, setSubmitting] = useState(false);
  const callbacks = useRef({});
  callbacks.current = { onLoadProductPages, onReprintPages };
  const controller = useRef(null), source = useRef(""), mounted = useRef(false), sending = useRef(false), pendingRef = useRef(null);
  const storageKey = pageReprintRetryKey(productId);

  function setRun(job) {
    source.current = job?.orderId ?? "";
    setOrderId(source.current);
    setPageIndex(0);
    const first = job?.pages[0];
    setPreview(first ? { sheetId: first.sheetId, side: "fronts" } : null);
    setSelected(tourStep === "partial-send" && first ? [{ sheetId: first.sheetId, side: "fronts" }] : []);
  }

  async function refresh(preferredId = source.current) {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    try {
      const data = await callbacks.current.onLoadProductPages(productId, { signal: abort.signal });
      if (abort.signal.aborted) return;
      setSnapshot(data);
      const job = data.jobs.find(entry => entry.orderId === preferredId) ?? (data.jobs.length === 1 ? data.jobs[0] : null);
      if (source.current !== (job?.orderId ?? "") || !snapshot) setRun(job);
      else {
        const available = new Map(job?.pages.map(sheet => [sheet.sheetId, sheet]));
        setSelected(previous => previous.filter(({ sheetId, side }) => isReprintableSide(available.get(sheetId)?.[`${side}Status`])));
      }
    } catch (e) {
      if (!abort.signal.aborted) setError(e.message || "Could not load saved pages.");
    } finally {
      if (!abort.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    let saved = null;
    if (!tourStep) {
      try { saved = readPageReprintRetry(sessionStorage.getItem(storageKey), productId); } catch {}
    }
    pendingRef.current = saved;
    setPending(saved);
    setRun(null);
    setSnapshot(null);
    setError(""); setSuccess("");
    refresh(saved?.orderId ?? "");
    return () => { mounted.current = false; controller.current?.abort(); };
  }, [productId, sessionKey, tourStep]);

  const jobs = snapshot?.jobs ?? [], job = jobs.find(entry => entry.orderId === orderId), sheets = job?.pages ?? [];
  const blocker = job ? pageReprintBlockedReason(job) : "";
  const selectionError = pageReprintSelectionError(selected);
  const disabled = busy || submitting || !!pending || loading;
  const selectedKeys = new Set(selected.map(targetKey));
  const visibleSheets = sheets.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  const pageCount = Math.ceil(sheets.length / PAGE_SIZE);
  const activeSheet = sheets.find(sheet => sheet.sheetId === preview?.sheetId);
  const multipleCopies = new Set(sheets.map(sheet => sheet.unit)).size > 1;
  function sheetName(sheet) {
    return multipleCopies && sheet.kind !== "pack" ? `Copy ${sheet.unit} · ${sheet.label}` : sheet.label;
  }
  function toggle(sheet, side) {
    const target = { sheetId: sheet.sheetId, side };
    setPreview(target); setSuccess("");
    setSelected(previous => previous.some(item => sameTarget(item, target)) ?
      previous.filter(item => !sameTarget(item, target)) : [...previous, target]);
  }
  function selectSide(side) {
    const add = sheets.filter(sheet => printSidesForSheet(sheet).includes(side) && isReprintableSide(sheet[`${side}Status`]))
      .map(sheet => ({ sheetId: sheet.sheetId, side }));
    setSelected(previous => [...previous.filter(target => target.side !== side), ...add]);
    setSuccess("");
  }
  async function submit() {
    if (tourStep || sending.current || busy) return;
    const firstAttempt = !pendingRef.current;
    if (firstAttempt && (!job || loading || blocker || selectionError || !selected.length || !reason.trim())) return;
    const saved = pendingRef.current ?? { id: crypto.randomUUID(), orderId: job.orderId, revision: job.revision, productId, targets: selected, reason: reason.trim() };
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      setError("Enable session storage so this print request can be retried safely."); return;
    }
    sending.current = true;
    pendingRef.current = saved;
    setPending(saved); setSubmitting(true); setError(""); setSuccess("");
    try {
      await callbacks.current.onReprintPages(saved);
      sessionStorage.removeItem(storageKey);
      pendingRef.current = null;
      if (!mounted.current) return;
      setPending(null); setSelected([]);
      setSuccess(`${saved.targets.length} ${saved.targets.length === 1 ? "side" : "sides"} sent to the print queue.`);
      await refresh(saved.orderId);
    } catch (e) {
      if (pageReprintWasRejected(e, firstAttempt)) {
        try { sessionStorage.removeItem(storageKey); pendingRef.current = null; if (mounted.current) setPending(null); } catch {}
      }
      if (!mounted.current) return;
      setError(e.message || "The reprint request did not return a response.");
      if (!pendingRef.current) await refresh(saved.orderId);
    } finally {
      sending.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  return <section className={styles.pages} aria-label={`${productName} print pages`}>
    <div className={styles.line}>
      <h3>Saved print runs</h3>
      <button type="button" className={styles.small} disabled={busy || loading || submitting} onClick={() => { setError(""); refresh(); }}>Refresh</button>
    </div>
    {error && <p className={styles.warning} role="alert">{error}</p>}
    {success && <p className={styles.success} role="status">{success}</p>}
    {pending && <div role="status" className={styles.warning}>
      <strong>{submitting ? "Sending selected sides…" : "Check your previous reprint"}</strong>
      {!submitting && <><p>The printer may already have received this request. Retry to check the same {pending.targets.length === 1 ? "side" : "sides"}.</p>
        <button type="button" className={styles.small} disabled={busy} onClick={submit}>Retry same request</button></>}
    </div>}
    {loading && !snapshot ? <p role="status">Loading saved print runs…</p> :
      !snapshot ? <p>Refresh to try loading the saved runs again.</p> :
      !jobs.length ? <div className={styles.empty}><strong>No saved pages for this item</strong>
        <p>This item wasn’t found in the last {snapshot.historyLimit ?? 100} prepared runs. To print it for the first time, add it to a new print order.</p></div> :
        <>
          <label className={styles.field}>Print run
            <select value={orderId} disabled={disabled} onChange={event => { setRun(jobs.find(entry => entry.orderId === event.target.value)); setSuccess(""); setError(""); }}>
              {!orderId && <option value="">Choose the original run…</option>}
              {jobs.map(entry => <option key={entry.orderId} value={entry.orderId}>{runLabel(entry)}</option>)}
            </select>
          </label>
          {!job ? <p className={styles.hint}>Choose the run that produced the sheet you’re replacing.</p> : <>
            {onOpenJob && <button type="button" className={styles.small} disabled={busy} onClick={() => onOpenJob(orderId)}>Open workshop run ↗</button>}
            {blocker && <p role="status" className={styles.warning}>{blocker}</p>}
            <div className={styles.workArea}>
              <div>
                <h3>Select sides to reprint</h3>
                <p className={styles.hint}>Tap each front or back you need.</p>
                <div className={styles.sheetGrid}>
                  {visibleSheets.map((sheet, index) => <div className={styles.sheet} key={sheet.sheetId}>
                    <button type="button" className={styles.peek} aria-label={`Preview ${sheetName(sheet)}`} onClick={() => setPreview({ sheetId: sheet.sheetId, side: "fronts" })}>
                      <span className={styles.paper} aria-hidden="true">{pageIndex * PAGE_SIZE + index + 1}</span>
                      <span>{sheetName(sheet)}</span>
                    </button>
                    <div className={styles.sideRow}>
                      {printSidesForSheet(sheet).map(side => {
                        const label = side === "fronts" ? "Front" : "Back";
                        const picked = selectedKeys.has(targetKey({ sheetId: sheet.sheetId, side }));
                        return <button type="button" key={side} data-tour={index === 0 && side === "fronts" ? "partial-side" : undefined}
                          aria-label={`${sheetName(sheet)}, ${label}, ${statusLabel[sheet[`${side}Status`]] ?? "Unavailable"}`}
                          aria-pressed={picked} className={styles.side} disabled={disabled || !!blocker || !isReprintableSide(sheet[`${side}Status`])}
                          onClick={() => toggle(sheet, side)}><span aria-hidden="true">{picked ? "✓" : "+"}</span> {label}</button>;
                      })}
                    </div>
                  </div>)}
                </div>
                {pageCount > 1 && <div className={styles.pager}>
                  <button type="button" className={styles.small} disabled={pageIndex === 0} onClick={() => setPageIndex(i => i - 1)}>Previous</button>
                  <span>{pageIndex + 1} / {pageCount}</span>
                  <button type="button" className={styles.small} disabled={pageIndex + 1 >= pageCount} onClick={() => setPageIndex(i => i + 1)}>Next</button>
                </div>}
              </div>
              {activeSheet && <aside className={styles.preview}>
                <h4>{sheetName(activeSheet)}</h4>
                <div className={styles.previewSides}>{printSidesForSheet(activeSheet).map(side => <button type="button" key={side} aria-pressed={preview.side === side}
                  onClick={() => setPreview({ sheetId: activeSheet.sheetId, side })}>{side === "fronts" ? "Epson front" : "Canon back"}</button>)}</div>
                {job.hasArtworkPreview === false ? <p className={styles.hint}>This older layout has no artwork preview. Use the saved page number to select a side.</p> :
                  <PagePreview key={`${orderId}:${preview.sheetId}:${preview.side}:${sessionKey}`} orderId={orderId} sheetId={preview.sheetId} side={preview.side} onLoadPagePreview={onLoadPagePreview} />}
              </aside>}
            </div>
            <details className={styles.options}><summary>More reprint options</summary>
              <div className={styles.line}>
                {["fronts", "backs"].map(side => <button type="button" key={side} className={styles.small} disabled={disabled || !!blocker} onClick={() => selectSide(side)}>Select all {side}</button>)}
                <button type="button" className={styles.small} disabled={disabled || !selected.length} onClick={() => setSelected([])}>Clear selection</button>
              </div>
              <label className={styles.field}>Reason for reprint
                <input value={reason} disabled={disabled} maxLength={500} onChange={event => setReason(event.target.value)} />
              </label>
            </details>
            {selectionError && <p className={styles.warning} role="alert">{selectionError}</p>}
            <div className={styles.sendBar}><span aria-live="polite"><strong>{selected.length}</strong> {selected.length === 1 ? "side" : "sides"} selected</span>
              <button type="button" data-tour="partial-send" className={styles.send} disabled={disabled || !!blocker || !selected.length || !!selectionError || !reason.trim()} onClick={submit}>Send to printers <span aria-hidden="true">→</span></button>
            </div>
          </>}
        </>}
  </section>;
}
