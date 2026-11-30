"use client";
import { useEffect, useRef, useState } from "react";
import { storeProductDefinitions } from "../../../data/store/products";
import { BOOSTER_PRODUCTS } from "../../../lib/manufacturing/recipes.mjs";
import { pageDisplayLabel, pageReprintBlockedReason, isReprintableSide } from "../../../lib/manufacturing/reprintPages.mjs";
import { printSidesForSheet } from "../../../lib/manufacturing/sheetKinds.mjs";
import { pageReprintSelectionError, pageReprintWasRejected, readPageReprintRetry } from "./productPages.mjs";
import { requiresWorkTicket } from "./printStatus.mjs";

const sheetsPerPage = 4;
const statusLabel = { queued: "Queued", submitting: "Sending", submitted: "Sent", confirmed: "Checked", needs_review: "Check print" };
const inputClass = "min-h-12 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800";
const outlineButton = `${inputClass} disabled:opacity-40`;
const solidButton = "min-h-12 rounded-xl bg-cyan-900 px-5 text-sm font-bold text-white disabled:opacity-40";
const keyFor = ({ sheetId, side }) => sheetId + ":" + side;
const productForSet = new Map(Object.entries(BOOSTER_PRODUCTS).map(([id, set]) => [set, id]));
const catalogNames = new Map(storeProductDefinitions.map(product => [product.id, product.name]));

function savedSheets(detail) {
  const manifest = detail.manifest;
  const orderNames = new Map((detail.order?.store_order_items ?? []).map(item => [item.product_id, item.product_name]));
  const sheets = manifest.sheets.map((sheet, index) => {
    const productId = sheet.productId ?? productForSet.get(sheet.set) ?? sheet.set;
    const product = orderNames.get(productId) || catalogNames.get(productId) || productId || "Saved item";
    return {
      sheetId: sheet.sheetId, number: index + 1, productId, product,
      title: sheet.packId ? product : pageDisplayLabel(sheet.fronts?.assetId, index + 1),
      subtitle: [sheet.packId ? null : product, sheet.unit ? `Copy ${sheet.unit}` : null].filter(Boolean).join(" · "),
      sides: printSidesForSheet(sheet), statuses: detail.state.sheets[sheet.sheetId] ?? {},
    };
  });
  if (requiresWorkTicket(detail) && detail.state.ticket) {
    sheets.push({ sheetId: "work-ticket", productId: "work-ticket", product: "Work ticket", title: "Work ticket", sides: ["ticket"], statuses: detail.state.ticket });
  }
  return sheets;
}

export default function JobPrintPages({ detail, busy, onReprintPages, exampleSide = false }) {
  const sheets = detail.manifest && detail.state ? savedSheets(detail) : [];
  const [product, setProduct] = useState(""), [pageIndex, setPageIndex] = useState(0);
  const [selection, setSelection] = useState(() => {
    const sheet = exampleSide === "selected" && sheets.find(item => item.sides.includes("backs") && isReprintableSide(item.statuses.backs));
    return { revision: detail.revision, keys: sheet ? [keyFor({ sheetId: sheet.sheetId, side: "backs" })] : [] };
  }), [reason, setReason] = useState("Damaged print");
  const [pending, setPending] = useState(null), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [restored, setRestored] = useState(Boolean(exampleSide)), [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const orderId = detail.order_id, storageKey = "seapals-manufacturing-job-pages:" + orderId;
  useEffect(() => {
    if (exampleSide) return;
    try {
      setPending(readPageReprintRetry(sessionStorage.getItem(storageKey), undefined, orderId));
    } catch {}
    setRestored(true);
  }, [orderId, storageKey, exampleSide]);

  const products = new Map(sheets.map(sheet => [sheet.productId, sheet.product]));
  const filtered = sheets.filter(sheet => !product || sheet.productId === product);
  const pageCount = Math.max(1, Math.ceil(filtered.length / sheetsPerPage));
  const current = Math.min(pageIndex, pageCount - 1), first = current * sheetsPerPage;
  const blocked = pageReprintBlockedReason(detail, detail.manifest, Date.now(), { jobSelection: true });
  const locked = !restored || busy || sending || !!pending;
  const stale = selection.keys.length > 0 && selection.revision !== detail.revision;
  const chosenSides = new Set(stale ? [] : selection.keys);
  const targets = sheets.flatMap(sheet => sheet.sides
    .filter(side => isReprintableSide(sheet.statuses[side]))
    .map(side => ({ sheetId: sheet.sheetId, side })))
    .filter(target => chosenSides.has(keyFor(target)));
  const selectionError = pageReprintSelectionError(targets);
  function toggle(target) {
    const key = keyFor(target);
    setSelection(previous => {
      const keys = previous.revision === detail.revision ? previous.keys : [];
      return { revision: detail.revision, keys: keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key] };
    });
    setMessage("");
    setError("");
  }
  async function submit() {
    if (exampleSide || inFlight.current || busy || !restored) return;
    if (!pending && (blocked || !targets.length || selectionError)) return;
    const request = pending ?? { id: crypto.randomUUID(), orderId, revision: detail.revision, reason, targets };
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(request));
    } catch {
      setError("Enable session storage to save and safely retry this print request.");
      return;
    }
    inFlight.current = true;
    setSending(true);
    setPending(request);
    setMessage("");
    setError("");
    try {
      await onReprintPages(request);
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setSelection({ revision: detail.revision, keys: [] });
      setMessage(`Queued ${request.targets.length} replacement ${request.targets.length === 1 ? "page" : "pages"}.`);
    } catch (e) {
      if (pageReprintWasRejected(e, !pending)) {
        try {
          sessionStorage.removeItem(storageKey);
          setPending(null);
        } catch {}
      }
      setError(e.message || "Could not confirm the print request.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }
  return <section aria-label="Reprint selected pages" className="min-w-0 space-y-3 text-slate-900">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h3 className="text-lg font-bold">Reprint pages</h3><p className="mt-1 text-sm text-slate-600">Select each side that needs a replacement.</p></div>
      {products.size > 1 && <label className="grid gap-1 text-xs font-bold text-slate-600">
        Item
        <select value={product} className={inputClass} onChange={e => { setProduct(e.target.value); setPageIndex(0); }}>
          <option value="">All items</option>
          {[...products].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
    </div>
    {blocked && <p className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">{blocked}</p>}
    {stale && !pending && <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">The job changed. Select the sides you still need.</p>}
    {error && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900">{message}</p>}
    {pending && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <span>{sending ? "Sending selected pages…" : `Check the saved request for ${pending.targets.length} replacement ${pending.targets.length === 1 ? "page" : "pages"} (${pending.reason}).`}</span>
      <button type="button" className={outlineButton} disabled={sending || busy} onClick={submit}>Retry saved request</button>
    </div>}
    {filtered.length > 0 && <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {filtered.slice(first, first + sheetsPerPage).map(sheet => <div key={sheet.sheetId} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="min-w-36 flex-1">
          {sheet.number && <span className="text-xs font-semibold text-slate-500">Sheet {sheet.number}</span>}
          <p className="text-sm font-bold">{sheet.title}</p>
          {sheet.subtitle && <p className="text-xs capitalize text-slate-600">{sheet.subtitle}</p>}
        </div>
        <div className="flex gap-2">{sheet.sides.map(side => {
          const target = { sheetId: sheet.sheetId, side }, chosen = chosenSides.has(keyFor(target));
          const label = side === "fronts" ? "Front" : side === "backs" ? "Back" : "Ticket";
          const printer = side === "fronts" ? "Epson" : "Canon";
          return <button type="button" key={side} data-tour={side === "backs" ? "page-side" : undefined} aria-pressed={chosen}
            aria-label={sheet.number ? `Sheet ${sheet.number} ${label.toLowerCase()}` : "Work ticket"}
            disabled={locked || !!blocked || !isReprintableSide(sheet.statuses[side])}
            onClick={() => toggle(target)}
            className={`min-h-12 min-w-24 rounded-xl border px-3 py-2 text-left disabled:opacity-50 ${chosen ? "border-cyan-900 bg-cyan-900 text-white" : "border-slate-300 bg-white text-slate-800"}`}>
            <span className="block text-sm font-bold">{chosen && "✓ "}{label}</span>
            <span className="block text-xs">{printer} · {statusLabel[sheet.statuses[side]] ?? "Unknown"}</span>
          </button>;
        })}</div>
      </div>)}
    </div>}
    {pageCount > 1 && <nav aria-label="Print sheet ranges" className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={outlineButton} disabled={current === 0} onClick={() => setPageIndex(current - 1)}>Previous</button>
      <select aria-label="Jump to sheets" className={inputClass} value={current} onChange={e => setPageIndex(Number(e.target.value))}>
        {Array.from({ length: pageCount }, (_, n) => <option key={n} value={n}>{n * sheetsPerPage + 1}–{Math.min((n + 1) * sheetsPerPage, filtered.length)} of {filtered.length}</option>)}
      </select>
      <button type="button" className={outlineButton} disabled={current + 1 >= pageCount} onClick={() => setPageIndex(current + 1)}>Next</button>
    </nav>}
    {!!sheets.length && !pending && <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-xs font-bold text-slate-600">Reason
        <select value={reason} disabled={locked} className={inputClass} onChange={e => setReason(e.target.value)}>
          {["Damaged print", "Missing page", "Incorrect alignment", "Poor print quality"].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <button type="button" className={solidButton} data-tour="reprint-submit" disabled={locked || !!blocked || !targets.length || !!selectionError} onClick={submit}>
        {targets.length ? `Reprint ${targets.length} ${targets.length === 1 ? "page" : "pages"}` : "Reprint selected pages"}
      </button>
      {chosenSides.size > 0 && <button type="button" className={outlineButton} disabled={locked} onClick={() => setSelection({ revision: detail.revision, keys: [] })}>Clear selection</button>}
    </div>}
    {selectionError && <p role="alert" className="text-sm text-amber-900">{selectionError}</p>}
    {!sheets.length && !blocked && <p className="text-sm text-slate-600">This job has no printable pages.</p>}
  </section>;
}
