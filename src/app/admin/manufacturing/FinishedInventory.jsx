"use client";
import { Fragment, useState } from "react";
import ProductPrintPages from "./ProductPrintPages";
import { productPageCount } from "./productPages.mjs";

const buttonClass = "rounded-xl bg-cyan-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-40";

export default function FinishedInventory({
  stock,
  movements,
  barcodes = [],
  busy,
  onOperation,
  onSetBarcode,
  sessionKey,
  onLoadProductPages,
  onLoadPagePreview,
  onReprintPages,
  onOpenJob,
}) {
  const [expandedProduct, setExpandedProduct] = useState("");
  const [product, setProduct] = useState("reef-dive-pack"),
    [quantity, setQuantity] = useState("1"),
    [reason, setReason] = useState("");
  const [barcode, setBarcode] = useState(""),
    [barcodeProduct, setBarcodeProduct] = useState("reef-dive-pack");
  const field =
    "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2";
  return (
    <section
      className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <h2 className="text-lg font-black">Stock levels</h2>
      <p className="my-3 text-sm text-slate-600">
        Select a multi-page product to preview or reprint a saved run.
      </p>
      <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="p-2">Product</th>
                <th className="p-2">On hand</th>
                <th className="p-2">Reserved</th>
                <th className="p-2">Available</th>
                <th className="p-2">Build queue</th>
              </tr>
            </thead>
            <tbody>
              {stock.map((s) => {
                const pageCount = productPageCount(s.product_id), expandable = pageCount > 1 && !!onLoadProductPages;
                const expanded = expandedProduct === s.product_id;
                return <Fragment key={s.product_id}>
                  <tr className={`border-b ${expanded ? "border-cyan-200 bg-cyan-50/60" : "border-slate-100"}`}>
                    <th scope="row" className="p-2 text-left font-medium">
                      {expandable ? <button type="button" className="flex w-full items-center gap-2 rounded-md py-1 text-left text-cyan-950 hover:text-cyan-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700" aria-expanded={expanded} aria-controls={`product-pages-${s.product_id}`} onClick={() => setExpandedProduct(expanded ? "" : s.product_id)}>
                        <span aria-hidden="true" className="w-3 shrink-0 text-xs">{expanded ? "▼" : "▶"}</span>
                        <span className="min-w-0"><span className="block">{s.product_name}</span><span className="text-[11px] font-normal text-slate-500">{s.product_id === "starter-kit" ? "Card pages and inserts" : `${pageCount} print pages`}</span></span>
                      </button> : <span className="block py-1">{s.product_name}</span>}
                    </th>
                    <td className="p-2">{s.on_hand}</td>
                    <td className="p-2">{s.reserved}</td>
                    <td className="p-2 font-bold">{s.available}</td>
                    <td className="p-2">{s.planned}</td>
                  </tr>
                  {expandable && expanded && <tr>
                    <td colSpan={5} className="border-b border-cyan-200 bg-slate-50 p-3 sm:p-4">
                      <div id={`product-pages-${s.product_id}`}>
                        <ProductPrintPages key={`${sessionKey}:${s.product_id}`} productId={s.product_id} productName={s.product_name} busy={busy} sessionKey={sessionKey} onLoadProductPages={onLoadProductPages} onLoadPagePreview={onLoadPagePreview} onReprintPages={onReprintPages} onOpenJob={onOpenJob} />
                      </div>
                    </td>
                  </tr>}
                </Fragment>;
              })}
            </tbody>
          </table>
        </div>
        <form
          className="space-y-3 rounded-xl bg-slate-50 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const saved = await onOperation({
              action: "adjust_stock", productId: product, quantity: Number(quantity), reason,
            });
            if (saved) setReason("");
          }}
        >
          <h3 className="font-bold">Adjust finished stock</h3>
          <label className="block text-sm">
            Finished product
            <select
              className={field}
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              disabled={busy}
            >
              {stock.map((s) => (
                <option key={s.product_id} value={s.product_id}>
                  {s.product_name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Quantity change (+ / −)
            <input
              className={field}
              type="number"
              min={-10000}
              max={10000}
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
              disabled={busy}
            />
          </label>
          <label className="block text-sm">
            Reason
            <input
              className={field}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              maxLength={500}
              disabled={busy}
              placeholder="Initial count, damaged pack, event sale…"
            />
          </label>
          <p className="text-xs text-slate-600">
            Enter the number of units to add or remove. Count only finished,
            checked products. Reserved stock cannot be removed.
          </p>
          <button
            className="w-full rounded-xl bg-cyan-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-40"
            disabled={busy || !stock.length}
          >
            Record stock change
          </button>
        </form>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer font-bold">Product barcodes</summary>
        <p className="my-3 text-sm text-slate-600">Connect the barcodes already printed on your packaging to finished products. Preserve leading zeros. Each barcode belongs to one product.</p>
        <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => {
          e.preventDefault();
          if (await onSetBarcode({ barcode: barcode.trim(), productId: barcodeProduct })) setBarcode("");
        }}>
          <label className="min-w-0 flex-1 text-sm">Barcode
            <input className={field} value={barcode} onChange={(e) => setBarcode(e.target.value)} maxLength={128} autoComplete="off" required disabled={busy} />
          </label>
          <label className="min-w-0 flex-1 text-sm">Finished product
            <select className={field} value={barcodeProduct} onChange={(e) => setBarcodeProduct(e.target.value)} disabled={busy}>
              {stock.map((item) => <option key={item.product_id} value={item.product_id}>{item.product_name}</option>)}
            </select>
          </label>
          <button className={buttonClass} disabled={busy || !stock.length || !barcode.trim()}>Save barcode</button>
        </form>
        {!!barcodes.length && <ul className="mt-3 space-y-1 text-sm">{barcodes.map((item) => <li key={item.barcode} className="break-words"><span className="font-mono">{item.barcode}</span> — {stock.find((product) => product.product_id === item.product_id)?.product_name ?? item.product_id}</li>)}</ul>}
      </details>
      {!!movements.length && (
        <details className="mt-4">
          <summary className="cursor-pointer font-bold">
            Recent stock changes
          </summary>
          <ul className="mt-3 space-y-2 text-sm">
            {movements.map((m) => (
              <li key={m.id}>
                {new Date(m.created_at).toLocaleString()} ·{" "}
                {stock.find((s) => s.product_id === m.product_id)
                  ?.product_name ?? m.product_id}{" "}
                · on hand {m.on_hand_delta > 0 ? "+" : ""}
                {m.on_hand_delta}, reserved {m.reserved_delta > 0 ? "+" : ""}
                {m.reserved_delta} · {m.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
