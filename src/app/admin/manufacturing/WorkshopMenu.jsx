"use client";

import { useEffect, useRef, useState } from "react";
import { storeProductDefinitions } from "@/data/store/products";
import { QUEUE_PAGE_SIZE } from "@/lib/manufacturing/queue.mjs";
import styles from "./Workshop.module.css";
import orderStyles from "./PrintOrder.module.css";

const icons = {
  book: "M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1z M12 6v14",
  close: "m6 6 12 12 M18 6 6 18",
  print: "M6 9V3h12v6 M6 17H3V9h18v8h-3 M6 14h12v7H6z M17 11.5h1",
  stack: "m3 7 9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4",
  box: "m3 7 9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4 M12 11v11 M7.5 5l9 4",
  pages: "M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6",
  bell: "M18 9a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9 M10 21h4",
  search: "M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  right: "m9 5 7 7-7 7", left: "m15 5-7 7 7 7", plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14", check: "m4 12 5 5L20 6",
  refresh: "M20 4v6h-6 M20 10a8 8 0 1 0-1.5 7.5",
  logout: "M10 3H4v18h6 M9 12h12 M17 8l4 4-4 4", arrow: "M4 12h16 M14 6l6 6-6 6",
};
export function Icon({ name, size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}

export function jobName(row) {
  return row.display_number || row.store_orders?.order_number || row.order_id;
}

function queueStatus(row, alert) {
  if (alert || row.phase === "blocked") return ["Needs attention", "warning"];
  if (row.inventory_posted_at) return ["Received", "done"];
  if (row.phase === "complete") return row.job_kind === "stock" ? ["Awaiting receipt", "waiting"] : ["Complete", "done"];
  if (row.phase === "queued") return row.print_requested_at ? ["In print queue", "working"] : ["Not sent", "ready"];
  if (row.phase === "active") return ["In progress", "working"];
  if (row.phase === "awaiting_operator") return ["Operator check", "waiting"];
  return [row.phase?.replaceAll("_", " ") || "Pending", "waiting"];
}

function itemSummary(row, stockNames) {
  const items = row.job_kind === "stock" ? row.stock_request : row.store_orders?.store_order_items;
  if (!items?.length) return row.job_kind === "stock" ? "Stock build" : "Customer order";
  const first = items[0];
  return `${first.quantity} × ${first.product_name || stockNames.get(first.productId) || first.productId}${items.length > 1 ? " · +" + (items.length - 1) + " more" : ""}`;
}

export function JobQueue({ rows, page, total, filter, search, onChange, onOpen, alerts, busy, stock, onAddOrder }) {
  const [draftSearch, setDraftSearch] = useState(search);
  const [manualId, setManualId] = useState("");
  const stockNames = new Map(stock.map(item => [item.product_id, item.product_name]));
  const pageCount = Math.max(1, Math.ceil(total / QUEUE_PAGE_SIZE));
  return <section className={styles.card} aria-label="Workshop queue">
    <div className={styles.queueTools}>
      <div className={styles.filters} aria-label="Filter jobs">
        {Object.entries({ open: "Open jobs", complete: "Complete", all: "All jobs" }).map(([value, label]) =>
          <button key={value} type="button" aria-pressed={filter === value} disabled={busy} onClick={() => onChange({ filter: value, page: 1 })}>{label}</button>)}
      </div>
      <form className={styles.search} role="search" onSubmit={event => { event.preventDefault(); onChange({ search: draftSearch.trim(), page: 1 }); }}>
        <Icon name="search" size={18} />
        <input type="search" value={draftSearch} onChange={event => setDraftSearch(event.target.value)} placeholder="Find a job by number" aria-label="Job number" maxLength={100} />
        {(draftSearch || search) && <button type="button" disabled={busy} onClick={() => { setDraftSearch(""); onChange({ search: "", page: 1 }); }}>Clear</button>}
        <button type="submit" disabled={busy}>Find</button>
      </form>
    </div>
    <div className={styles.queueRange}><div className={styles.pager}>
      <span>{total ? `${(page - 1) * QUEUE_PAGE_SIZE + 1}–${Math.min(page * QUEUE_PAGE_SIZE, total)} of ${total} jobs` : "0 jobs"}</span>
      <div><button aria-label="Previous queue page" disabled={busy || page <= 1} onClick={() => onChange({ page: page - 1 })}><Icon name="left" size={16} /></button>
        <span>{page} / {pageCount}</span><button aria-label="Next queue page" disabled={busy || page >= pageCount} onClick={() => onChange({ page: page + 1 })}><Icon name="right" size={16} /></button></div>
    </div></div>
    {rows.map(row => {
      const [label, tone] = queueStatus(row, alerts?.some(alert => alert.order_id === row.order_id));
      const isStock = row.job_kind === "stock";
      return <button key={row.order_id} type="button" data-tour="open-job" className={styles.jobRow} disabled={busy} onClick={() => onOpen(row.order_id)}>
        <span className={styles.jobIcon} data-stock={isStock}><Icon name={isStock ? "box" : "pages"} /></span>
        <span className={styles.rowText}><strong>{jobName(row)}</strong><span>{itemSummary(row, stockNames)}</span>
          <small>{isStock ? "Stock build" : "Customer order"}{!isStock && row.store_orders?.payment_livemode === false && " · Test"}{row.store_orders?.production_due_date && ` · Due ${row.store_orders.production_due_date}`}</small></span>
        <span className={styles.pill} data-tone={tone}>{label}</span><span className={styles.rowArrow}><Icon name="right" size={16} /></span>
      </button>;
    })}
    {!rows.length && <div className={styles.empty}><Icon name="stack" size={32} /><h3>{search ? "No matching jobs" : "No jobs in this view"}</h3><p>{search ? "Try another number or change the filter." : filter === "open" ? "New orders and stock builds appear here." : "Choose another filter to see more jobs."}</p></div>}
    <details className={styles.addOrder}><summary>Add an older paid order</summary>
      <form onSubmit={event => { event.preventDefault(); onAddOrder(manualId.trim()); }}>
        <label>Order ID<input required value={manualId} onChange={event => setManualId(event.target.value)} placeholder="Order UUID" /></label>
        <button className={styles.secondary} disabled={busy || !manualId.trim()}>Add order</button>
      </form>
    </details>
  </section>;
}

const catalog = new Map(storeProductDefinitions.map(product => [product.id, product]));
const productGroups = { packs: "Dive packs", decks: "Decks", kits: "Kits & supplies" };
function groupFor(id) {
  if (id.endsWith("-dive-pack")) return "packs";
  return catalog.get(id)?.category === "expansion-decks" || id === "conditions-deck" ? "decks" : "kits";
}

export function productPhotoSrc(id) {
  const image = catalog.get(id)?.image;
  if (!image) return undefined;
  const directory = "/images/store/product-photos/";
  const filename = image.startsWith(directory) ? image.slice(directory.length) : "";
  return thumbnailFiles.has(filename) ? `/images/store/print-thumbnails/${filename.replace(".png", ".webp")}` : image;
}

function ProductPhoto({ id }) {
  const src = productPhotoSrc(id);
  if (!src) return <Icon name="box" size={38} />;
  return <img src={src} alt="" draggable="false" decoding="async" />;
}

const thumbnailFiles = new Set([
  "starter-kit-v2.png", "dive-pack-reef.png", "dive-pack-deep.png", "dive-pack-oceanic.png",
  "deck-coral-garden.png", "deck-darkness-shroud.png", "deck-disruption.png", "deck-drop-off-v2.png",
  "deck-murky-water.png", "deck-pelagic-zone.png", "deck-stinging-fortress.png", "accessories-dice.png", "searealm-binder.png",
]);

function PartialPrintArt() {
  return <span className={orderStyles.partialArt} aria-hidden="true">
    <span className={orderStyles.paperShadow}></span>
    <span className={orderStyles.printSheet}>
      <img src="/images/store/print-thumbnails/bull-shark-card.webp" alt="" draggable="false" />
      <img src="/images/store/print-thumbnails/coral-reef-card.webp" alt="" draggable="false" />
      <img src="/images/store/print-thumbnails/coral-reef-card.webp" alt="" draggable="false" />
      <img src="/images/store/print-thumbnails/bull-shark-card.webp" alt="" draggable="false" />
    </span>
  </span>;
}

export function BuildMenu({ stock, busy, onBuild, onPartialPrints, exampleQuantity = 0, quantities: controlledQuantities, onQuantitiesChange, headingRef, printerSummary }) {
  const [category, setCategory] = useState("all");
  const [localQuantities, setLocalQuantities] = useState(() =>
    exampleQuantity > 0 && stock.length ? { [stock[0].product_id]: exampleQuantity } : {});
  const quantities = controlledQuantities ?? localQuantities;
  const setQuantities = onQuantitiesChange ?? setLocalQuantities;
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const submitting = useRef(false);
  const mounted = useRef(false);
  const orderHeading = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const locked = busy || sending;
  const chosen = stock.filter(item => Object.hasOwn(quantities, item.product_id));
  const total = chosen.reduce((sum, item) => sum + Number(quantities[item.product_id] || 0), 0);
  const invalidQuantity = chosen.some(item => {
    const quantity = Number(quantities[item.product_id]);
    return !Number.isInteger(quantity) || quantity < 1;
  });
  const quantityError = invalidQuantity ? "Enter a whole quantity of at least one for each product."
    : total > 100 ? "A print order can contain up to 100 items." : "";
  const categories = Object.entries(productGroups).filter(([key]) => stock.some(item => groupFor(item.product_id) === key));
  const activeCategory = categories.some(([key]) => key === category) ? category : "all";
  const products = activeCategory === "all" ? stock : stock.filter(item => groupFor(item.product_id) === activeCategory);

  function adjust(id, delta) {
    if (submitting.current || busy) return;
    setSendError("");
    setQuantities(current => {
      if (delta > 0 && Object.values(current).reduce((sum, value) => sum + Number(value || 0), 0) >= 100) return current;
      const next = { ...current };
      const newQuantity = Math.max(0, Number(current[id] || 0) + delta);
      if (newQuantity > 0) next[id] = newQuantity;
      else delete next[id];
      return next;
    });
  }

  async function sendOrder() {
    if (submitting.current || locked || quantityError || !chosen.length) return;
    submitting.current = true;
    setSending(true);
    setSendError("");
    try {
      const items = chosen.map(item => ({ productId: item.product_id, quantity: Number(quantities[item.product_id]) }));
      const sent = await onBuild({ action: "build_and_send_stock", items });
      if (sent && mounted.current) setQuantities({});
    } catch (error) {
      if (mounted.current) setSendError(error?.message || "Could not send this order. Please try again.");
    } finally {
      submitting.current = false;
      if (mounted.current) setSending(false);
    }
  }

  return <div className={orderStyles.workspace}>
    <section className={orderStyles.catalogPanel} aria-labelledby="new-print-order">
      <header className={orderStyles.intro}>
        <h1 id="new-print-order" ref={headingRef} tabIndex={-1}>New print order</h1>
        <p>Tap a product to add it to your order.</p>
      </header>
      {chosen.length > 0 && <button type="button" className={orderStyles.reviewJump}
        onClick={() => { orderHeading.current?.focus({ preventScroll: true }); orderHeading.current?.scrollIntoView({ block: "start" }); }}>
        <Icon name="stack" size={18} /> Review order <span>{total} {total === 1 ? "item" : "items"}</span><Icon name="right" size={15} />
      </button>}
      {categories.length > 0 && <div role="group" aria-label="Product categories" className={orderStyles.categories}>
        {[["all", "All products"], ...categories].map(([key, label]) => <button type="button" key={key}
          aria-pressed={activeCategory === key} onClick={() => setCategory(key)}>{label}</button>)}
      </div>}
      <div className={orderStyles.tiles}>
        <button type="button" className={orderStyles.partialTile} data-tour="partial-entry" disabled={locked} onClick={onPartialPrints}>
          <PartialPrintArt />
          <span className={orderStyles.partialText}><strong>Partial prints</strong><small>Reprint specific pages</small></span>
          <span className={orderStyles.tileAction}><Icon name="arrow" size={17} /></span>
        </button>
        {products.map(item => {
          const id = item.product_id;
          const quantity = Number(quantities[id]) || 0;
          return <button key={id} type="button" className={orderStyles.productTile} data-tour="product" data-picked={quantity > 0}
            disabled={locked || total >= 100} onClick={() => adjust(id, 1)}
            aria-label={`Add one ${item.product_name}${quantity ? `, ${quantity} in order` : ""}`}>
            <span className={orderStyles.productArt}><ProductPhoto id={id} /></span>
            {quantity > 0 && <span className={orderStyles.picked}><Icon name="check" size={12} /> ×{quantity}</span>}
            <span className={orderStyles.productText}><strong>{item.product_name}</strong>
              {item.available != null && <small>{item.available} in stock</small>}</span>
            <span className={orderStyles.tileAction}><Icon name="plus" size={16} /></span>
          </button>;
        })}
      </div>
      {!products.length && <p className={orderStyles.message}>No products available to print.</p>}
    </section>
    <div className={orderStyles.rail}>
      <aside className={orderStyles.order} aria-labelledby="my-print-order">
        <header className={orderStyles.orderHeader}><span className={orderStyles.receiptIcon}><Icon name="pages" size={21} /></span>
          <h2 id="my-print-order" ref={orderHeading} tabIndex={-1}>My print order</h2></header>
        {chosen.length ? <ul className={orderStyles.lines}>
          {chosen.map(item => <li key={item.product_id}>
            <span className={orderStyles.thumb}><ProductPhoto id={item.product_id} /></span>
            <div className={orderStyles.lineInfo}><strong>{item.product_name}</strong>
              <div className={orderStyles.stepper}>
                <button type="button" disabled={locked} aria-label={`Remove one ${item.product_name}`} onClick={() => adjust(item.product_id, -1)}><Icon name="minus" size={15} /></button>
                <input type="number" min="1" max="100" step="1" inputMode="numeric" disabled={locked} aria-label={`Quantity of ${item.product_name}`}
                  value={quantities[item.product_id]} onChange={event => {
                    const value = event.target.value;
                    setSendError("");
                    setQuantities(current => ({ ...current, [item.product_id]: value }));
                  }} />
                <button type="button" disabled={locked || total >= 100} aria-label={`Increase ${item.product_name}`} onClick={() => adjust(item.product_id, 1)}><Icon name="plus" size={15} /></button>
              </div>
            </div>
          </li>)}
        </ul> : <div className={orderStyles.empty}>
          <span className={orderStyles.emptyMark}><Icon name="box" size={30} /></span>
          <strong>Your order is empty</strong><p>Selected products will appear here.</p>
        </div>}
        <footer className={orderStyles.orderFooter}>
          <div className={orderStyles.total} aria-live="polite" aria-atomic="true"><span>Total items</span><strong>{total}</strong></div>
          {(quantityError || sendError) && <p role="alert" className={orderStyles.error}>{quantityError || sendError}</p>}
          <button type="button" className={orderStyles.send} data-tour="send-order" disabled={locked || !!quantityError || !chosen.length} onClick={sendOrder}>
            <Icon name="print" size={19} />{sending ? "Sending…" : "Send to printers"}
          </button>
        </footer>
      </aside>
      {printerSummary}
    </div>
  </div>;
}
