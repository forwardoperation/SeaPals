"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import { isFlyerSheet } from "@/lib/manufacturing/sheetKinds.mjs";
import { OFFLINE_PREVIEW_TOKEN, PREVIEW_EXIT_KEY, STAFF_TOKEN_KEY, initialStationSession } from "@/lib/manufacturing/stationSession.mjs";
import FinishedInventory from "./FinishedInventory";
import JobFinishing from "./JobFinishing";
import JobPrintPages from "./JobPrintPages";
import StationTutorial from "./StationTutorial";
import { tourSample } from "./stationTourSample.mjs";
import { InkSummary, JobRecovery, PrintAlerts, PrinterStatus, printerNeedsAttention } from "./PrinterStation";
import PartialPrints from "./PartialPrints";
import { BuildMenu, Icon, JobQueue, jobName } from "./WorkshopMenu";
import styles from "./Workshop.module.css";
import ManualPromoSheets from "./ManualPromoSheets";
import PromoAlerts from "./PromoAlerts";
import { RECEIPT_RETRY_KEY, readReceiptRetry, receiptWasRejected } from "./receiving.mjs";
import { createRefreshGuard, formatManufacturingMessage, printFeedback } from "./printFeedback.mjs";
import { reprintReadiness, sheetDisplayLabel } from "./sheetRecovery.mjs";

const STOCK_RETRY_KEY = "seapals-manufacturing-stock-retry";
const manualPromoPath = "/api/admin/store/manual-promo-sheets";
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm [overflow-wrap:anywhere]";
const button =
  "rounded-xl bg-cyan-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-40";
const initialQueue = { page: 1, filter: "open", search: "" };

function sessionValue(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

export default function ManufacturingDashboard() {
  return <StationTutorial renderExample={renderTourExample}>
    {openTour => <LiveStation onStartTour={openTour} />}
  </StationTutorial>;
}

function renderTourExample(step) {
  const data = {
    ...tourSample, loggedIn: true, enabled: true, view: step.view, jobTab: step.tab ?? "print",
    queue: initialQueue, total: tourSample.rows.length, promoAlertCount: 0,
    detail: tourSample.detail,
  };
  return <StationView data={data} exampleStep={step.id} />;
}

function LiveStation({ onStartTour }) {
  const [token, setToken] = useState(""),
    [rows, setRows] = useState([]),
    [selected, setSelected] = useState(""),
    [detail, setDetail] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [enabled, setEnabled] = useState(false),
    [loggedIn, setLoggedIn] = useState(false),
    [reprint, setReprint] = useState(null),
    [reason, setReason] = useState("");
  const [view, setView] = useState("build"), [jobTab, setJobTab] = useState("print");
  const [quantities, setQuantities] = useState({});
  const [sentOrder, setSentOrder] = useState(null);
  const [queue, setQueue] = useState(initialQueue), [total, setTotal] = useState(0);
  const queueRef = useRef(initialQueue);
  const [alerts, setAlerts] = useState(null), [printers, setPrinters] = useState([]);
  const [promoAlertCount, setPromoAlertCount] = useState(null);
  const dialog = useRef(null), title = useRef(null);
  const loginControl = useRef(null);
  const [stock, setStock] = useState([]),
    [movements, setMovements] = useState([]),
    [barcodes, setBarcodes] = useState([]);
  const pendingReceipt = useRef(null);
  const [receiptRetry, setReceiptRetry] = useState(null);
  const [lastReceipt, setLastReceipt] = useState(null);
  const pendingStock = useRef(null);
  const [stockRetry, setStockRetry] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null),
    [refreshError, setRefreshError] = useState("");
  const reads = useRef(null);
  const offlinePreview = useRef(false);
  const [sessionReady, setSessionReady] = useState(false);
  const sessionWasOpen = useRef(false);
  if (!reads.current) reads.current = createRefreshGuard();
  const busyRef = useRef(false),
    tokenRef = useRef(""),
    selectedRef = useRef(""),
    authVersion = useRef(0),
    refreshRef = useRef(null);
  function setWorking(value) {
    busyRef.current = value;
    setBusy(value);
  }
  function invalidateSession() {
    sessionWasOpen.current = false;
    authVersion.current += 1;
    reads.current.invalidate();
    setWorking(false);
    setLoggedIn(false);
    setRows([]);
    setAlerts(null);
    setPromoAlertCount(null);
    setPrinters([]);
    setQueue(initialQueue);
    queueRef.current = initialQueue;
    setTotal(0);
    setStock([]);
    setMovements([]);
    setBarcodes([]);
    setQuantities({});
    setSentOrder(null);
    setDetail(null);
    setReprint(null);
    setLastUpdated(null);
    setRefreshError("");
  }
  function rejectCredential() {
    const message = offlinePreview.current
      ? "The offline preview could not open its demo session. Reopen the preview to reconnect."
      : sessionWasOpen.current
        ? "Your staff token is no longer accepted. Enter your current token to reopen the station."
        : "That staff token was not accepted. Enter your current staff token and try again.";
    if (!offlinePreview.current) {
      try {
        if (sessionStorage.getItem(STAFF_TOKEN_KEY) === tokenRef.current) sessionStorage.removeItem(STAFF_TOKEN_KEY);
      } catch {}
    }
    invalidateSession();
    tokenRef.current = "";
    setToken("");
    setError(message);
  }
  useEffect(() => {
    const session = initialStationSession(location.origin, sessionValue);
    offlinePreview.current = session.offline;
    tokenRef.current = session.credential;
    selectedRef.current = new URLSearchParams(location.search).get("order") ?? "";
    setSelected(selectedRef.current);
    if (selectedRef.current) setView("job");
    if (!session.offline) setToken(session.credential);
    setSessionReady(true);
    if (tokenRef.current) load(selectedRef.current);
    try {
      const pending = JSON.parse(sessionStorage.getItem(STOCK_RETRY_KEY));
      if (pending?.id && pending.payload) {
        pendingStock.current = pending;
        setStockRetry(pending);
        if (pending.payload.action === "build_and_send_stock" && Array.isArray(pending.payload.items)) {
          setQuantities(Object.fromEntries(pending.payload.items.map(item => [item.productId, item.quantity])));
        }
      }
    } catch {}
    const receipt = readReceiptRetry(sessionValue(RECEIPT_RETRY_KEY));
    if (receipt) {
      pendingReceipt.current = receipt;
      setReceiptRetry(receipt);
    }
  }, []);
  async function request(payload, id, { signal, credential = tokenRef.current, path = "/api/admin/manufacturing", isCurrent }) {
    const r = await fetch(
      `${path}${id ? `?orderId=${encodeURIComponent(id)}` : ""}`,
      {
        method: payload ? "POST" : "GET",
        headers: {
          "x-admin-token": credential,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        cache: "no-store",
        signal,
      },
    );
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      if (r.status === 401 && isCurrent() && !signal?.aborted) rejectCredential();
      const error = new Error(data?.error ?? "Request failed.");
      error.status = r.status;
      throw error;
    }
    return r.json();
  }
  async function load(id = selectedRef.current, { background = false, options = queueRef.current } = {}) {
    if (background && busyRef.current) return;
    const read = reads.current.begin({ replace: !background });
    if (!read) return;
    const credential = tokenRef.current;
    const version = authVersion.current;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      read.abort();
    }, 20000);
    if (!background) {
      setWorking(true);
      setError("");
      if (id !== selectedRef.current) {
        setDetail(null);
        setReprint(null);
      }
      selectedRef.current = id;
      setSelected(id);
      history.replaceState(null, "", id ? `?order=${encodeURIComponent(id)}` : location.pathname);
    }
    const isCurrent = () => read.isCurrent() && version === authVersion.current;
    try {
      const params = new URLSearchParams({ queuePage: options.page, queueFilter: options.filter, queueSearch: options.search });
      let detailFailure = null;
      const [list, nextDetail] = await Promise.all([
        request(null, null, { signal: read.signal, credential, isCurrent, path: "/api/admin/manufacturing?" + params }),
        id ? request(null, id, { signal: read.signal, credential, isCurrent }).catch(e => {
          if (e.status === 401 || e.name === "AbortError") throw e;
          detailFailure = e;
          return null;
        }) : null,
      ]);
      if (!isCurrent()) return;
      setRows(list.orders);
      const currentQueue = { ...options, page: list.page ?? options.page };
      queueRef.current = currentQueue;
      setQueue(currentQueue);
      setTotal(list.total ?? list.orders.length);
      setAlerts(list.alerts ?? null);
      setPromoAlertCount(list.promoAlertCount ?? null);
      setPrinters(list.printers ?? null);
      setStock(list.stock ?? []);
      setMovements(list.movements ?? []);
      setBarcodes(list.barcodes ?? []);
      setEnabled(list.enabled);
      if (!detailFailure || !background) setDetail(nextDetail);
      if (detailFailure && !background) setError("Could not open this job. Check the job number in the print queue or refresh to try again.");
      sessionWasOpen.current = true;
      setLoggedIn(true);
      setLastUpdated(new Date());
      setRefreshError(detailFailure && background ? "Job details could not refresh. Retrying automatically." : "");
      if (!offlinePreview.current) {
        try { sessionStorage.setItem(STAFF_TOKEN_KEY, credential); } catch {}
      }
    } catch (e) {
      if (!isCurrent() || (e.name === "AbortError" && !timedOut)) return;
      if (background) {
        setRefreshError("Live refresh could not connect. Showing the last update; retrying automatically.");
      } else setError(timedOut ? "The queue refresh timed out. Please try again." : e.message);
    } finally {
      clearTimeout(timeout);
      if (isCurrent() && !background) setWorking(false);
      // Also cancels the companion GET if either half of the refresh failed.
      if (read.isCurrent()) reads.current.invalidate();
    }
  }
  refreshRef.current = load;
  useEffect(() => {
    if (loggedIn) title.current?.focus();
  }, [view, selected, loggedIn]);
  useEffect(() => {
    if (!loggedIn && error) loginControl.current?.focus();
  }, [loggedIn, error]);
  useEffect(() => {
    if (reprint && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [reprint]);
  useEffect(() => {
    if (!loggedIn) return;
    let stopped = false;
    let running = false;
    let timer;
    async function tick() {
      clearTimeout(timer);
      if (stopped || running || document.visibilityState !== "visible") return;
      running = true;
      try {
        await refreshRef.current(undefined, { background: true });
      } finally {
        running = false;
        if (!stopped && document.visibilityState === "visible")
          timer = setTimeout(tick, 5000);
      }
    }
    function visibilityChanged() {
      clearTimeout(timer);
      if (document.visibilityState === "visible") tick();
      else if (!busyRef.current) reads.current.invalidate();
    }
    timer = setTimeout(tick, 5000);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
      reads.current.invalidate();
    };
  }, [loggedIn]);
  useEffect(() => () => {
    authVersion.current += 1;
    reads.current.invalidate();
  }, []);
  function beginMutation() {
    if (busyRef.current) return null;
    reads.current.invalidate();
    setWorking(true);
    setError("");
    const version = authVersion.current;
    return {
      credential: tokenRef.current,
      isCurrent: () => version === authVersion.current,
    };
  }
  async function update(type, fields = {}) {
    if (!detail?.state) return;
    if (type === "reprint") {
      const recovery = reprintReadiness(detail);
      if (recovery.blocked) {
        setError(recovery.message);
        return;
      }
    }
    const mutation = beginMutation();
    if (!mutation) return;
    try {
      await request({
        action: "event",
        orderId: selected,
        event: {
          id: crypto.randomUUID(),
          type,
          expectedRevision: detail.revision,
          ...fields,
        },
      }, null, mutation);
      if (!mutation.isCurrent()) return;
      setReprint(null);
      setReason("");
      await load(selected);
    } catch (e) {
      if (!mutation.isCurrent()) return false;
      setError(`${e.message} Refresh before trying again.`);
      setWorking(false);
    }
  }
  async function retry(id) {
    const mutation = beginMutation();
    if (!mutation) return;
    try {
      await request({ action: "retry", orderId: id }, null, mutation);
      if (!mutation.isCurrent()) return;
      setView("job");
      setJobTab("print");
      await load(id);
    } catch (e) {
      if (!mutation.isCurrent()) return false;
      setError(e.message);
      setWorking(false);
    }
  }
  async function sendToPrinters() {
    if (!detail || detail.print_requested_at) return;
    const mutation = beginMutation();
    if (!mutation) return;
    try {
      await request({ action: "send_to_printers", orderId: selected }, null, mutation);
      if (!mutation.isCurrent()) return;
      await load(selected);
    } catch (e) {
      if (!mutation.isCurrent()) return false;
      setError(
        `${e.message} Refresh to check the queue. Retrying Send to printers will not create another print request.`,
      );
      setWorking(false);
    }
  }
  async function stockOperation(payload) {
    if (busyRef.current) return false;
    const fingerprint = JSON.stringify(payload);
    if (
      pendingStock.current &&
      pendingStock.current.fingerprint !== fingerprint
    ) {
      setError(
        "A previous request is awaiting confirmation. Retry the saved request to check its outcome.",
      );
      return false;
    }
    const mutation = beginMutation();
    if (!mutation) return false;
    if (!pendingStock.current)
      pendingStock.current = { fingerprint, payload, id: crypto.randomUUID() };
    try {
      sessionStorage.setItem(STOCK_RETRY_KEY, JSON.stringify(pendingStock.current));
    } catch {
      setError("Enable session storage to save this stock request before submitting it.");
      pendingStock.current = stockRetry;
      setWorking(false);
      return false;
    }
    setStockRetry(pendingStock.current);
    try {
      const result = await request({ ...payload, id: pendingStock.current.id }, null, mutation);
      if (!mutation.isCurrent()) return false;
      sessionStorage.removeItem(STOCK_RETRY_KEY);
      pendingStock.current = null;
      setStockRetry(null);
      if (payload.action === "build_and_send_stock") {
        setSentOrder({ id: result.order_id, label: result.display_number || "Print order" });
        setQuantities({});
        setView("build");
        await load("");
        return true;
      }
      if (result.order_id) {
        setView("job");
        setJobTab("print");
      }
      await load(result.order_id ?? selected);
      return true;
    } catch (e) {
      if (!mutation.isCurrent()) return false;
      setError(
        `${e.message} Retry the saved request to check its outcome.`,
      );
      setWorking(false);
      return false;
    }
  }
  const privatePageRead = useCallback(async (query, { signal, binary = false } = {}) => {
    const version = authVersion.current;
    const response = await fetch(query, {
      headers: { "x-admin-token": tokenRef.current }, cache: "no-store", signal,
    });
    if (version !== authVersion.current) throw new DOMException("Session changed.", "AbortError");
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      if (version !== authVersion.current || signal?.aborted) throw new DOMException("Session changed.", "AbortError");
      const error = new Error(result?.error || "Could not load the saved print pages.");
      error.status = response.status;
      if (response.status === 401) rejectCredential();
      throw error;
    }
    const data = await (binary ? response.blob() : response.json());
    if (version !== authVersion.current || signal?.aborted) throw new DOMException("Session changed.", "AbortError");
    return data;
  }, []);
  const loadProductPages = useCallback((productId, { signal } = {}) =>
    privatePageRead("/api/admin/manufacturing?productId=" + encodeURIComponent(productId), { signal }), [privatePageRead]);
  const loadManualPromoSheets = useCallback(({ signal }) =>
    privatePageRead(manualPromoPath, { signal }), [privatePageRead]);
  const loadPromoAlerts = useCallback(({ page, signal }) =>
    privatePageRead("/api/admin/manufacturing/promo-alerts?page=" + page, { signal }), [privatePageRead]);
  async function reviewPromoAlert(payload) {
    const mutation = beginMutation();
    if (!mutation) throw new Error("Another workshop action is in progress.");
    try {
      const response = await request(payload, null, { ...mutation, path: "/api/admin/manufacturing/promo-alerts" });
      if (!mutation.isCurrent()) throw new DOMException("Session changed.", "AbortError");
      await load(selectedRef.current);
      return response;
    } finally {
      if (mutation.isCurrent()) setWorking(false);
    }
  }
  const updateManualPromoSheet = useCallback(async (payload) => {
    const mutation = beginMutation();
    if (!mutation) throw new Error("Another workshop action is in progress.");
    try {
      const { job } = await request(payload, null, { ...mutation, path: manualPromoPath });
      if (!mutation.isCurrent()) throw new DOMException("Session changed.", "AbortError");
      return job;
    } finally {
      if (mutation.isCurrent()) setWorking(false);
    }
  }, []);
  const loadPagePreview = useCallback(({ orderId, sheetId, side, assetId, signal }) => {
    const query = new URLSearchParams({ orderId, sheetId, side });
    if (assetId) query.set("assetId", assetId);
    return privatePageRead("/api/admin/manufacturing/preview?" + query, { signal, binary: !!assetId });
  }, [privatePageRead]);
  const reprintProductPages = useCallback(async ({ orderId, revision, productId, targets, reason, id }) => {
    const mutation = beginMutation();
    if (!mutation) throw new Error("Another workshop action is in progress.");
    try {
      const result = await request({ action: "event", orderId, event: {
        id, type: "reprint", expectedRevision: revision, productId, targets, reason,
      } }, null, mutation);
      if (!mutation.isCurrent()) throw new DOMException("Session changed.", "AbortError");
      await load(selectedRef.current);
      return result;
    } finally {
      if (mutation.isCurrent()) setWorking(false);
    }
  }, []);
  function openPrintJob(id) {
    setView("job");
    setJobTab("print");
    return load(id);
  }
  function navigate(next) {
    if (busyRef.current) return;
    setError("");
    setView(next);
    if (selectedRef.current) {
      reads.current.invalidate();
      selectedRef.current = "";
      setSelected("");
      setDetail(null);
      history.replaceState(null, "", location.pathname);
    }
  }
  async function setProductBarcode({ barcode, productId }) {
    const mutation = beginMutation();
    if (!mutation) return false;
    try {
      await request({ action: "set_product_barcode", barcode, productId }, null, mutation);
      if (!mutation.isCurrent()) return false;
      await load(selectedRef.current);
      return true;
    } catch (e) {
      if (!mutation.isCurrent()) return false;
      setError(e.message);
      setWorking(false);
      return false;
    }
  }
  async function receiveStock(payload) {
    if (pendingReceipt.current && JSON.stringify(pendingReceipt.current.payload) !== JSON.stringify(payload)) {
      setError("Resolve the saved receipt before receiving more products.");
      return false;
    }
    const mutation = beginMutation();
    if (!mutation) return false;
    const isFirstAttempt = !pendingReceipt.current;
    const saved = pendingReceipt.current ?? { id: crypto.randomUUID(), payload };
    try {
      // Persist before sending. If saving fails, no inventory request is made.
      sessionStorage.setItem(RECEIPT_RETRY_KEY, JSON.stringify(saved));
    } catch {
      setError("The browser could not save the receipt for safe retries. Enable session storage before receiving products.");
      setWorking(false);
      return false;
    }
    pendingReceipt.current = saved;
    setReceiptRetry(saved);
    try {
      await request({ ...saved.payload, id: saved.id }, null, mutation);
      if (!mutation.isCurrent()) return false;
      sessionStorage.removeItem(RECEIPT_RETRY_KEY);
      pendingReceipt.current = null;
      setReceiptRetry(null);
      setLastReceipt({ orderId: saved.payload.orderId, id: saved.id });
      setView("job");
      setJobTab("finish");
      await load(saved.payload.orderId);
      return true;
    } catch (e) {
      if (!mutation.isCurrent()) return false;
      if (receiptWasRejected(e, isFirstAttempt)) {
        try {
          sessionStorage.removeItem(RECEIPT_RETRY_KEY);
        } catch {
          setError(`${e.message} The browser could not clear the saved receipt. Keep retrying that saved receipt after restoring session storage.`);
          setWorking(false);
          return false;
        }
        pendingReceipt.current = null;
        setReceiptRetry(null);
        setError(`${e.message} The receipt was rejected; review the counts before trying again.`);
      } else {
        setError(`${e.message} The receipt may have succeeded. Retry the saved receipt to check its outcome without adding it twice.`);
      }
      setWorking(false);
      return false;
    }
  }
  function openStation() {
    if (offlinePreview.current) {
      try { sessionStorage.removeItem(PREVIEW_EXIT_KEY); } catch {}
      tokenRef.current = OFFLINE_PREVIEW_TOKEN;
    }
    load();
  }
  function signOut() {
    try {
      if (offlinePreview.current) sessionStorage.setItem(PREVIEW_EXIT_KEY, "1");
      else sessionStorage.removeItem(STAFF_TOKEN_KEY);
    } catch {}
    changeToken("");
    setReason("");
  }
  function changeToken(value) {
    invalidateSession();
    setError("");
    tokenRef.current = value;
    setToken(value);
  }
  function discardStockRetry() {
    pendingStock.current = null;
    sessionStorage.removeItem(STOCK_RETRY_KEY);
    setStockRetry(null);
  }
  function changeQueue(changes) {
    load("", { options: { ...queueRef.current, ...changes } });
  }
  if (!sessionReady) return <main className={styles.station}><p className={styles.content} role="status">Opening print station…</p></main>;
  const data = {
    token, rows, detail, error, busy, enabled, loggedIn, reprint, reason, view, jobTab,
    queue, total, alerts, printers, promoAlertCount, stock, movements, barcodes,
    receiptRetry, lastReceipt, stockRetry, lastUpdated, refreshError, sessionKey: authVersion.current,
    offline: offlinePreview.current, quantities, sentOrder,
  };
  const actions = {
    load, navigate, openPrintJob, retry, changeQueue, stockOperation, update, sendToPrinters,
    setQuantities, setJobTab, setReprint, setReason, receiveStock, setProductBarcode, loadProductPages,
    loadPagePreview, reprintProductPages, loadPromoAlerts, reviewPromoAlert,
    loadManualPromoSheets, updateManualPromoSheet, openStation, signOut, changeToken, discardStockRetry, onStartTour,
  };
  return <StationView data={data} actions={actions} dialog={dialog} title={title} loginControl={loginControl} />;
}

// Both the live station and the read-only tour examples use the same screen and controls.
function StationView({ data, actions = {}, dialog, title, loginControl, exampleStep }) {
  const {
    token, rows, detail, error, busy, enabled, loggedIn, reprint, reason, view, jobTab,
    queue, total, alerts, printers, promoAlertCount, stock, movements, barcodes,
    receiptRetry, lastReceipt, stockRetry, lastUpdated, refreshError, sessionKey, offline, quantities, sentOrder,
  } = data;
  const {
    load, navigate, openPrintJob, retry, changeQueue, stockOperation, update, sendToPrinters,
    setQuantities, setJobTab, setReprint, setReason, receiveStock, setProductBarcode, loadProductPages,
    loadPagePreview, reprintProductPages, loadPromoAlerts, reviewPromoAlert,
    loadManualPromoSheets, updateManualPromoSheet, openStation, signOut, changeToken, discardStockRetry, onStartTour,
  } = actions;
  const feedback = printFeedback(detail, enabled);
  const recovery = reprintReadiness(detail);
  const state = detail?.state,
    manifest = detail?.manifest,
    inventoryPlan =
      detail?.inventory_plan ??
      manifest?.inventoryPlan ??
      (detail?.job_kind === "stock"
        ? detail.stock_request?.map((item) => ({
            ...item,
            fromStock: 0,
            toMake: item.quantity,
          }))
        : null),
    sendUnavailable =
      detail?.phase === "blocked" ||
      detail?.phase === "complete" ||
      state?.hold ||
      state?.packed ||
      !!detail?.inventory_released_at ||
      !!detail?.inventory_consumed_at ||
      !!detail?.inventory_posted_at ||
      (detail?.job_kind !== "stock" &&
        (detail?.order.payment_status !== "paid" ||
          !["unfulfilled", "in_production", "packing"].includes(
            detail?.order.fulfillment_status,
          )));
  const viewNames = { queue: "Print jobs", job: detail?.order?.order_number || "Print job", build: "New print order", partial: "Partial prints", alerts: "Print alerts", inventory: "Finished inventory", promo: "Promo sheets", printers: "Printer status" };
  const activeMenu = view === "job" ? "queue" : view === "partial" ? "build" : view;
  const showPages = !!(manifest && state);
  const attentionCount = (alerts?.length ?? 0) + (promoAlertCount ?? 0) + (printers ?? []).filter(printerNeedsAttention).length;
  const retryingOrder = stockRetry?.payload.action === "build_and_send_stock";
  return <main className={styles.station} data-kiosk={loggedIn && view === "build"}>
    <header className={styles.mast}>
      <div className={styles.bar}>
        <div className={styles.brand}><img src="/images/brand/searealm-tcg-logo.png" alt="SeaRealm" /><span>Manufacturing</span></div>
        <div className={styles.mastActions}>
          {loggedIn && <button data-tour="alerts" className={styles.alertButton} data-urgent={attentionCount > 0} aria-pressed={view === "alerts"} disabled={busy} onClick={() => navigate("alerts")}>
            <Icon name="bell" size={18} /> Alerts {(attentionCount > 0 || (alerts !== null && printers !== null && promoAlertCount !== null)) && <b>{attentionCount}</b>}
          </button>}
          {loggedIn && <button className={styles.signOut} onClick={signOut} aria-label={offline ? "Exit preview" : "Sign out"}><Icon name="logout" size={18} /><span>{offline ? "Exit preview" : "Sign out"}</span></button>}
        </div>
      </div>
    </header>
    {loggedIn && <nav className={styles.nav} aria-label="Manufacturing menu"><div>
      {[["build", "plus", "New order"], ["queue", "stack", "Print jobs"], ["printers", "print", "Printers"], ["inventory", "box", "Inventory"], ["promo", "pages", "Promo sheets"]].map(([id, icon, label]) =>
        <button key={id} aria-current={activeMenu === id ? "page" : undefined} disabled={busy} onClick={() => navigate(id)}><Icon name={icon} size={18} />{label}</button>)}
      <button type="button" aria-label="Station tutorial" aria-haspopup="dialog" disabled={busy} onClick={onStartTour}><Icon name="book" size={18} />Tutorial</button>
      <a href="/admin/orders">Orders &amp; shipping <span aria-hidden="true">↗</span></a>
    </div></nav>}
    <div className={styles.content}>
      {!loggedIn ? <section className={styles.login}>
        <div className={styles.loginBody}>
          <span className={styles.loginIcon}><Icon name="print" size={30} /></span>
          <h1>{offline ? "Print station preview" : "Print station"}</h1>
          <p>{offline ? "Explore the station with sample jobs and printers." : "Sign in to manage workshop jobs and printers."}</p>
          <form onSubmit={e => { e.preventDefault(); openStation(); }}>
            {!offline && <label>Staff token<input ref={loginControl} type="password" autoComplete="off" value={token} onChange={e => changeToken(e.target.value)} /></label>}
            {error && <p role="alert" className={styles.error}>{formatManufacturingMessage(error)}</p>}
            <button ref={offline ? loginControl : undefined} className={styles.primary} disabled={busy || (!offline && !token)}>{busy ? "Opening queue…" : offline ? "Open preview" : "Open print station"} <Icon name="arrow" size={18} /></button>
          </form>
          <button type="button" className={styles.secondary} aria-haspopup="dialog" onClick={onStartTour}><Icon name="book" size={18} />Station tutorial</button>
          <a href="/admin/orders">Orders &amp; shipping ↗</a>
        </div>
        <div className={styles.loginArt}><img src="/images/store/product-photos/deck-collection-collage-v1.webp" alt="SeaRealm deck collection" /></div>
      </section> : <>
        {view !== "build" && <div className={styles.heading}>
          <div>
            {view === "job" && <button className={styles.back} disabled={busy} onClick={() => navigate("queue")}><Icon name="left" size={15} /> Print jobs</button>}
            {view === "partial" && <button className={styles.back} disabled={busy} onClick={() => navigate("build")}><Icon name="left" size={15} /> New print order</button>}
            <h1 tabIndex={-1} ref={title}>{viewNames[view]}</h1>
          </div>
          <div className={styles.headingActions}>
            <button className={styles.refresh} title="Refresh station" aria-label="Refresh station" disabled={busy} onClick={() => load()}><Icon name="refresh" size={18} /></button>
          </div>
        </div>}
        <div className={styles.statusLine}>
          <p data-stale={!!refreshError}><span />{exampleStep ? "Sample jobs and printers" : refreshError || (lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Loading station")}</p>
          {offline ? <p className={styles.paused}>Offline preview · Sample jobs</p> : !enabled && <p className={styles.paused}>Production printing paused</p>}
        </div>
        {error && <p role="alert" className={styles.error}>{formatManufacturingMessage(error)}</p>}
        {receiptRetry && <div className={styles.warning}>
          <strong>Stock receipt awaiting confirmation</strong>
          <p>Stock build {receiptRetry.payload.orderId} · {receiptRetry.payload.items.reduce((n, item) => n + item.quantity, 0)} products</p>
          <button className={styles.secondary} disabled={busy} onClick={() => receiveStock(receiptRetry.payload)}>Retry saved receipt</button>
        </div>}
        {stockRetry && !busy && <div className={styles.warning}>
          <strong>{retryingOrder ? "Print order awaiting confirmation" : "Stock action awaiting confirmation"}</strong><p>Retry the saved request to check whether it was applied.</p>
          <button className={styles.secondary} disabled={busy} onClick={() => stockOperation(stockRetry.payload)}>{retryingOrder ? "Retry saved print order" : "Retry saved stock action"}</button>{" "}
          <button className={styles.secondary} disabled={busy} onClick={discardStockRetry}>{retryingOrder ? "Discard after checking print jobs" : "Discard after checking stock history"}</button>
        </div>}
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{attentionCount ? `${attentionCount} print ${attentionCount === 1 ? "alert needs" : "alerts need"} attention.` : ""}</div>
        {view === "queue" && <div className={styles.columns}>
          <JobQueue {...queue} rows={rows} total={total} busy={busy} stock={stock} alerts={alerts} onOpen={openPrintJob} onAddOrder={retry}
            onChange={changeQueue} />
          <aside className={styles.printerRail}><PrinterStatus printers={printers} />
            {attentionCount > 0 && <button className={styles.alertCard} disabled={busy} onClick={() => attentionCount === 1 && alerts?.length === 1 ? openPrintJob(alerts[0].order_id) : navigate("alerts")}><Icon name="bell" /><span><strong>{attentionCount} {attentionCount === 1 ? "print alert" : "print alerts"}</strong><small>{attentionCount === 1 && alerts?.length === 1 ? `Review ${jobName(alerts[0])}` : "Review alerts"}</small></span><Icon name="right" size={16} /></button>}
          </aside>
        </div>}
        {view === "build" && <>
          {sentOrder && <div className={styles.sentNotice} role="status"><span><strong>{sentOrder.label}</strong> queued for printing.</span>
            <button disabled={busy} onClick={() => openPrintJob(sentOrder.id)}>View job <Icon name="right" size={16} /></button></div>}
          <BuildMenu key={exampleStep || "live"} stock={stock} busy={busy || !!stockRetry} onBuild={stockOperation}
            headingRef={title} quantities={quantities} onQuantitiesChange={setQuantities}
            printerSummary={<InkSummary printers={printers} busy={busy} onOpen={() => navigate("printers")} />}
            onPartialPrints={() => navigate("partial")} exampleQuantity={exampleStep === "send-order" ? 1 : 0} />
        </>}
        {view === "partial" && <PartialPrints stock={stock} busy={busy} tourStep={exampleStep} sessionKey={sessionKey}
          onLoadProductPages={loadProductPages} onLoadPagePreview={loadPagePreview} onReprintPages={reprintProductPages} />}
        {view === "printers" && <div className={styles.printerView}><PrinterStatus printers={printers} /></div>}
        {view === "alerts" && <div className={styles.columns}><div className={styles.jobContent}>
          <PrintAlerts alerts={alerts} busy={busy} onOpenJob={openPrintJob} />
          <PromoAlerts count={promoAlertCount} busy={busy} lastUpdated={lastUpdated} onLoad={loadPromoAlerts} onReview={reviewPromoAlert} />
        </div><PrinterStatus printers={printers} /></div>}
        {view === "inventory" && <FinishedInventory stock={stock} movements={movements} barcodes={barcodes} busy={busy} onOperation={stockOperation} onSetBarcode={setProductBarcode} onLoadProductPages={loadProductPages} onLoadPagePreview={loadPagePreview} onReprintPages={reprintProductPages} onOpenJob={openPrintJob} sessionKey={sessionKey} />}
        {view === "promo" && <ManualPromoSheets key={sessionKey} busy={busy} lastUpdated={lastUpdated} onLoad={loadManualPromoSheets} onUpdate={updateManualPromoSheet} />}
        {view === "job" && !detail && <p className={panel}>{busy ? "Loading print job…" : "Select a job from the print queue or refresh to try again."}</p>}
        {view === "job" && detail && <div className={styles.columns}>
          <div className={styles.jobContent}>
            <JobRecovery detail={detail} busy={busy} onEvent={update} onRetry={retry} onReprint={target => {
              setReprint({ ...target, id: crypto.randomUUID(), expectedRevision: detail.revision });
              setReason("Damaged or missing print");
            }} />
            <nav className={styles.jobTabs} aria-label="Job tasks">
              {[["print", "Overview"], ["pages", "Reprint pages"], ["finish", "Finish & pack"]].map(([id, label]) => <button key={id} data-tour={id === "pages" && showPages ? "reprint-tab" : undefined} type="button" aria-pressed={jobTab === id} disabled={busy} onClick={() => setJobTab(id)}>{label}</button>)}
            </nav>
            {jobTab === "pages" && <JobPrintPages key={exampleStep || detail.order_id} detail={detail} busy={busy} onReprintPages={reprintProductPages} exampleSide={exampleStep === "reprint-submit" ? "selected" : !!exampleStep} />}
            {jobTab === "finish" && <JobFinishing key={detail.order_id} {...{ detail, inventoryPlan, stock, barcodes, busy, receiptRetry, lastReceipt, receiveStock, setProductBarcode, update, panel, button }} />}
            {jobTab === "print" && <>
              <section className={styles.card}>
                <div className={styles.cardHeading}><h2>{detail.job_kind === "stock" ? "Stock print order" : "Customer order"}</h2>
                  <span className={styles.detailType}>{detail.job_kind === "stock" ? "Inventory" : detail.order.payment_status}</span></div>
                <div className={styles.detailBody}>
                  <ul className={styles.orderItems}>{detail.order.store_order_items.map((item, i) => <li key={i}><strong>{item.product_name}</strong><span>× {item.quantity}</span></li>)}</ul>
                  {detail.order.production_due_date && <p>Due {detail.order.production_due_date} · {detail.order.fulfillment_method}</p>}
                  {inventoryPlan && <p>{inventoryPlan.reduce((n, p) => n + p.fromStock, 0)} from finished stock · {inventoryPlan.reduce((n, p) => n + p.toMake, 0)} to make</p>}
                  <div className={styles.dispatch} role="status">
                    <div className={styles.dispatchTitle}><Icon name="print" /><strong>{detail.print_requested_at ? feedback.title : "Review and send"}</strong></div>
                    <p>{detail.print_requested_at ? feedback.description : sendUnavailable ? "Resolve the hold or check the job status before sending." : detail.job_kind === "stock" ? "Send the selected build to the workshop printers." : "Send the work ticket and any pages needed to fill the order."}</p>
                    {detail.print_requested_at && feedback.total > 0 && <div className={styles.progress}><progress value={feedback.sent} max={feedback.total}/><span>{feedback.sent} / {feedback.total} sides sent</span></div>}
                    {!detail.print_requested_at && <button data-tour="send" className={styles.primary} disabled={busy || sendUnavailable} onClick={sendToPrinters}><Icon name="print" size={18} />Send to printers</button>}
                    {detail.print_requested_at && showPages && <button className={styles.secondary} onClick={() => setJobTab("pages")}>Choose pages to reprint <Icon name="right" size={16} /></button>}
                  </div>
                  {state && !state.hold && detail.phase !== "complete" && <button className={styles.secondary} disabled={busy} onClick={() => update("hold")}>Hold manufacturing</button>}
                </div>
              </section>
              <details className={styles.history}><summary>Job details &amp; activity</summary>
                {manifest && <p>Artwork {manifest.artworkRelease} · Manifest {manifest.manifestHash.slice(0, 12)}</p>}
                {detail.print_requested_at && <p>Print requested {new Date(detail.print_requested_at).toLocaleString()}</p>}
                {!!detail.notifications?.length && <><h3>Buyer updates</h3><ul>{detail.notifications.map(n => <li key={n.milestone}>{n.milestone.replaceAll("_", " ")} · {n.status}{n.status === "review" && " · Check delivery history before resending"}</li>)}</ul></>}
                {!!state?.events.length && <><h3>Recent activity</h3><ol>{state.events.slice(-20).reverse().map(e => <li key={e.id}>{e.actor} · {e.type.replaceAll("_", " ")} {e.side ?? ""}{e.reason && ` · ${e.reason}`}</li>)}</ol></>}
              </details>
            </>}
          </div>
          <aside className={styles.printerRail}><PrinterStatus printers={printers} /></aside>
        </div>}
      </>}
    </div>
    {reprint && detail && <dialog ref={dialog} className={styles.dialog} aria-labelledby="reprint-title" onCancel={event => { if (busy) event.preventDefault(); else setReprint(null); }}>
      <form onSubmit={event => { event.preventDefault(); update("reprint", { ...reprint, reason }); }}>
        <h2 id="reprint-title">Reprint this {reprint.side === "ticket" ? "ticket" : "side"}?</h2>
        <p>{sheetDisplayLabel(manifest, reprint.sheetId)} · {reprint.side === "fronts" ? isFlyerSheet(manifest?.sheets.find(s => s.sheetId === reprint.sheetId)) ? "Epson flyer" : "Epson front" : reprint.side === "backs" ? "Canon back" : "Canon work ticket"}</p>
        <p>Check the paper and printer queue before requesting a replacement.</p>
        {recovery.message && <p role="status">{recovery.message}</p>}
        {error && <p role="alert" className={styles.error}>{formatManufacturingMessage(error)}</p>}
        <label>Reason<input autoFocus required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <div><button type="button" className={styles.secondary} disabled={busy} onClick={() => setReprint(null)}>Cancel</button>
          <button className={styles.primary} disabled={busy || recovery.blocked || !reason.trim()}>Authorize reprint</button></div>
      </form>
    </dialog>}
  </main>;
}
