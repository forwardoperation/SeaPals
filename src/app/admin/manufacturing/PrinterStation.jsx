"use client";

import { useState } from "react";
import { printSidesForSheet } from "@/lib/manufacturing/sheetKinds.mjs";
import { requiresWorkTicket } from "./printStatus.mjs";
import { formatManufacturingMessage } from "./printFeedback.mjs";
import { reprintReadiness, sheetDisplayLabel } from "./sheetRecovery.mjs";
import { Icon, jobName } from "./WorkshopMenu";
import styles from "./Workshop.module.css";

const roleLabels = { fronts: "Fronts & flyers", backs: "Backs", ticket: "Work tickets" };
const printerStates = { ready: "Ready", busy: "Working", attention: "Needs attention", unavailable: "Unavailable" };
const alertLabels = { blocked: "Job paused", review: "Check printed output", interrupted: "Interrupted attempt" };
const gaugeColors = { cyan: "#087ea5", magenta: "#a73b84", yellow: "#c39a0f", black: "#394247", gray: "#798087", grey: "#798087" };

function isFresh(printer) {
  const age = Date.now() - Date.parse(printer.observedAt);
  return Number.isFinite(age) && age < 180000;
}
export function printerNeedsAttention(printer) {
  return isFresh(printer) && (["attention", "unavailable"].includes(printer.status) || ["low", "empty"].includes(printer.inkStatus));
}
function supplyColor(name) {
  return Object.entries(gaugeColors).find(([color]) => name.toLowerCase().includes(color))?.[1] || "#318375";
}

export function InkSummary({ printers, busy, onOpen }) {
  return <section className={styles.inkSummary} aria-label="Printer supplies">
    <button type="button" onClick={onOpen} disabled={busy}><Icon name="print" size={18} /><strong>Ink &amp; toner</strong><Icon name="right" size={16} /></button>
    {printers?.length ? printers.map(printer => {
      const supplies = (printer.supplies || []).filter(supply => Number.isFinite(supply.percent));
      return <div className={styles.inkPrinter} key={printer.printerName}>
        <p><strong>{printer.printerName}</strong>{!isFresh(printer) && <small>Last known</small>}</p>
        {supplies.length > 0 && <ul>{supplies.map((supply, index) =>
          <li key={supply.name + index}><i aria-hidden="true" style={{ background: supplyColor(supply.name) }} />{supply.name} {supply.percent}%</li>)}</ul>}
        {["low", "empty"].includes(printer.inkStatus) ? <small>{printer.inkStatus === "empty" ? "Supply empty" : "Supply running low"}</small> : !supplies.length && <small>Level unavailable</small>}
      </div>;
    }) : <p>{printers === null ? "Printer reports unavailable" : "Awaiting printer report"}</p>}
  </section>;
}

export function PrinterStatus({ printers }) {
  return <section className={styles.card} aria-label="Printer and ink status">
    <div className={styles.cardHeading}><h2>Printer status</h2><Icon name="print" size={20} /></div>
    {printers === null ? <div className={styles.printer}><strong>Printer reports unavailable</strong><p>Refresh to check the connection to the station.</p></div> :
      printers.length === 0 && <div className={styles.printer}><strong>Awaiting printer report</strong><p>Ink and toner readings will appear when the workshop helper reports them.</p></div>}
    {printers?.map(printer => {
      const fresh = isFresh(printer);
      const supplies = (printer.supplies || []).filter(supply => Number.isFinite(supply.percent));
      const stateLabel = printer.status === "ready" && printer.inkStatus === "empty" ? "Supply empty" : printerStates[printer.status] || "Unknown";
      return <article key={printer.printerName} className={styles.printer}>
        <strong>{printer.printerName}</strong>
        <div className={styles.printerSub}><span>{printer.roles?.map(role => roleLabels[role]).filter(Boolean).join(" · ")}</span>
          <span className={styles.pill} data-tone={!fresh || printerNeedsAttention(printer) ? "warning" : printer.status === "ready" ? "ready" : "working"}>{fresh ? stateLabel : "Last known"}</span></div>
        {printer.issue && <p className={styles.printerIssue}>{printer.issue}</p>}
        <h3>Ink &amp; toner</h3>
        {supplies.map((supply, index) => <div className={styles.supply} data-tour="ink" key={supply.name + index}>
          <div><span>{supply.name}</span><strong>{supply.percent}%</strong></div>
          <meter aria-label={supply.name} min="0" max="100" value={supply.percent} style={{ "--supply-color": supplyColor(supply.name) }} />
        </div>)}
        {["low", "empty"].includes(printer.inkStatus) ? <p className={styles.printerIssue}>{printer.inkStatus === "empty" ? "Supply empty" : "Supply running low"}</p> : !supplies.length && <p>Level not reported by this printer.</p>}
        <small>{fresh ? "Reported" : "Stale reading"} {new Date(printer.observedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
      </article>;
    })}
  </section>;
}

export function PrintAlerts({ alerts, busy, onOpenJob }) {
  const [page, setPage] = useState(1);
  const count = alerts?.length ?? 0, pages = Math.max(1, Math.ceil(count / 5)), current = Math.min(page, pages);
  return <section className={styles.card} aria-label="Job alerts">
    <div className={styles.cardHeading}><h2>Job alerts</h2>{alerts && <span className={styles.count}>{count}</span>}</div>
    {alerts === null ? <p className={styles.printer}>Job alerts are unavailable. Refresh to check again.</p> : !count ?
      <p className={styles.printer}>No workshop jobs need print recovery.</p> :
      alerts.slice((current - 1) * 5, current * 5).map(alert => <button className={styles.alertRow} data-tour="alert-job" key={alert.order_id} disabled={busy} onClick={() => onOpenJob(alert.order_id)}>
        <Icon name="bell" /><span><strong>{jobName(alert)}</strong><small>{alertLabels[alert.kind] || "Needs attention"}</small>
          {alert.issue && <small>{formatManufacturingMessage(alert.issue)}</small>}</span><Icon name="right" size={16} />
      </button>)}
    {pages > 1 && <div className={styles.pager}><span>Alert page {current} of {pages}</span><div>
      <button aria-label="Previous alert page" disabled={current <= 1} onClick={() => setPage(current - 1)}><Icon name="left" /></button>
      <button aria-label="Next alert page" disabled={current >= pages} onClick={() => setPage(current + 1)}><Icon name="right" /></button></div></div>}
  </section>;
}

export function JobRecovery({ detail, busy, onEvent, onRetry, onReprint }) {
  const [targetKey, setTargetKey] = useState("");
  const { state, manifest } = detail;
  const { active } = reprintReadiness(detail);
  const targets = (manifest?.sheets ?? []).flatMap(sheet => printSidesForSheet(sheet).map(side => ({
    sheetId: sheet.sheetId, side, label: sheetDisplayLabel(manifest, sheet.sheetId) + (side === "fronts" ? " · Epson front" : " · Canon back"), status: state?.sheets?.[sheet.sheetId]?.[side],
  })));
  if (state?.ticket && requiresWorkTicket(detail)) targets.push({ sheetId: "work-ticket", side: "ticket", label: "Canon work ticket", status: state.ticket.ticket });
  const unresolved = targets.filter(target => target.status === "needs_review" || (!active && target.status === "submitting"));
  const target = unresolved.find(t => t.sheetId + ":" + t.side === targetKey) || unresolved[0];
  if (!target && !state?.hold && detail.phase !== "blocked") return null;
  const fields = target && { sheetId: target.sheetId, side: target.side };
  return <section className={styles.recovery} aria-label="Print recovery">
    <h2><Icon name="bell" size={20} />{target ? "Check the printed page" : "Job paused"}</h2>
    {detail.issue && <p>{formatManufacturingMessage(detail.issue)}</p>}
    {state?.hold ? <><p>Resolve the manufacturing hold, then release the job to continue.</p>
      <button className={styles.secondary} disabled={busy || active} onClick={() => onEvent("release_hold")}>Release manufacturing hold</button></> : target ? <>
      {unresolved.length > 1 ? <label>Affected page<select value={target.sheetId + ":" + target.side} onChange={event => setTargetKey(event.target.value)}>
        {unresolved.map(t => <option key={t.sheetId + ":" + t.side} value={t.sheetId + ":" + t.side}>{t.label}</option>)}</select></label> : <strong>{target.label}</strong>}
      <p>Clear the printer issue and check the paper and Windows print queue before continuing.</p>
      {active && <p>Waiting for the current print attempt to finish.</p>}
      {target.status === "submitting" ? <button className={styles.secondary} disabled={busy || active} onClick={() => onEvent("submission_uncertain", fields)}>Review interrupted attempt</button> :
        <div><button className={styles.primary} data-tour="continue" disabled={busy || active} onClick={() => onEvent("confirm_printed", fields)}>Page printed · Continue</button>
          <button className={styles.secondary} disabled={busy || active || (target.side !== "ticket" && !!detail.inventory_posted_at)} onClick={() => onReprint(fields)}>Reprint this {target.side === "ticket" ? "ticket" : "side"}</button></div>}
    </> : <><p>After fixing the issue, continue with the saved job.</p>
      <button className={styles.primary} disabled={busy || active} onClick={() => onRetry(detail.order_id)}>Continue print job <Icon name="arrow" size={16}/></button></>}
  </section>;
}
