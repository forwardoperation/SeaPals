"use client";

import { useState } from "react";
import { isPrintSubmitted, workflowReadiness } from "@/lib/manufacturing/readiness.mjs";
import { isFlyerSheet } from "@/lib/manufacturing/sheetKinds.mjs";
import { sheetDisplayLabel } from "./sheetRecovery.mjs";
import HoloFinishing from "./HoloFinishing";
import StockReceiving from "./StockReceiving";

export default function JobFinishing({ detail, inventoryPlan, stock, barcodes, busy, receiptRetry, lastReceipt, receiveStock, setProductBarcode, update, panel, button }) {
  const { manifest, state } = detail;
  const [sheetId, setSheetId] = useState("");
  const sheets = manifest?.sheets ?? [];
  const sheet = sheets.find(item => item.sheetId === sheetId) ?? sheets[0];
  const ready = state && workflowReadiness(state, manifest);
  return <div className="grid gap-4">
    {inventoryPlan && (
      <div className={panel}>
        <h3 className="font-bold">
          Stock to pick and products to make
        </h3>
        <ul className="mt-3 space-y-3">
          {inventoryPlan.map((p) => (
            <li key={p.productId}>
              <p className="text-sm">
                {detail.order.store_order_items.find(
                  (i) => i.product_id === p.productId,
                )?.product_name ?? p.productId}
                : <strong>{p.fromStock} from stock</strong> ·{" "}
                {p.toMake} to make
              </p>
              {p.fromStock > 0 && state && (
                <button
                  className={`${button} mt-2`}
                  disabled={
                    busy ||
                    state.hold ||
                    state.stock?.[p.productId] ||
                    !!detail.inventory_released_at
                  }
                  onClick={() =>
                    update("stock_picked", { productId: p.productId })
                  }
                >
                  {state.stock?.[p.productId]
                    ? "Stock picked ✓"
                    : `Confirm ${p.fromStock} picked`}
                </button>
              )}
            </li>
          ))}
        </ul>
        {detail.inventory_released_at && (
          <p className="mt-3 text-sm text-amber-800">
            The stock reservation was released. Review this order
            before continuing.
          </p>
        )}
      </div>
    )}
    {detail && !inventoryPlan && (
      <p className={`${panel} text-sm text-slate-600`}>
        Stock allocation is pending. Sending this job will reserve
        available finished products and print the remaining quantity.
      </p>
    )}
    {detail?.job_kind === "stock" && (
      <StockReceiving key={detail.order_id} detail={detail} stock={stock} barcodes={barcodes} busy={busy} pendingReceipt={receiptRetry} lastReceipt={lastReceipt} onReceive={receiveStock} onSetBarcode={setProductBarcode} />
    )}
    {sheets.length > 0 && <label className={panel}>
      <strong>Sheet to finish</strong>
      <select className="mt-2 block min-h-12 w-full rounded-lg border border-slate-300 px-3" value={sheet?.sheetId ?? ""} onChange={event => setSheetId(event.target.value)}>
        {sheets.map(item => <option key={item.sheetId} value={item.sheetId}>{sheetDisplayLabel(manifest, item.sheetId)}</option>)}
      </select>
    </label>}
    {sheet && (
      <article key={sheet.sheetId} className={panel}>
        <h3 className="break-words font-black">{sheetDisplayLabel(manifest, sheet.sheetId)}</h3>
        <p className="mt-1 text-sm capitalize text-slate-600">
          {sheet.set
            ? `${sheet.set === "ocean" ? "Oceanic" : sheet.set} Dive Pack · 9 cards`
            : sheet.productId === "blue-water" ? "Drop Off deck" : sheet.productId?.replaceAll("-", " ")}
        </p>
        {isFlyerSheet(sheet) ? <p className="mt-4 text-sm text-slate-600">Include this flyer with the packaged kit.</p> : <div className="mt-4 flex flex-wrap gap-3">
          <button
            className={button}
            disabled={
              busy ||
              state.hold ||
              state.sheets[sheet.sheetId].glued ||
              !isPrintSubmitted(state.sheets[sheet.sheetId].fronts) ||
              !isPrintSubmitted(state.sheets[sheet.sheetId].backs)
            }
            onClick={() =>
              update("glued", { sheetId: sheet.sheetId })
            }
          >
            {state.sheets[sheet.sheetId].glued
              ? "Glued ✓"
              : "Confirm glued"}
          </button>
          <button
            className={button}
            disabled={
              busy ||
              state.hold ||
              !state.sheets[sheet.sheetId].glued ||
              state.sheets[sheet.sheetId].cut
            }
            onClick={() => update("cut", { sheetId: sheet.sheetId })}
          >
            {state.sheets[sheet.sheetId].cut
              ? "Cut ✓"
              : "Confirm dry and cut"}
          </button>
        </div>}
        {manifest.holoChecklist
          .filter((h) => h.sheetId === sheet.sheetId)
          .map((holo) => <HoloFinishing
            key={holo.id}
            holo={holo}
            holoHandling={manifest.holoHandling}
            confirmed={state.holos[holo.id]}
            disabled={busy || state.hold || !isPrintSubmitted(state.sheets[sheet.sheetId].fronts)}
            onConfirmSticker={() => update("holo_applied", { holoId: holo.id })}
            buttonClassName={button}
          />)}
      </article>
     )}
    {manifest?.accessoryChecklist?.length > 0 && (
      <div className={panel}>
        <h3 className="font-black">Accessories</h3>
        {manifest.accessoryChecklist.map((item) => (
          <div
            key={item.id}
            className="mt-3 flex flex-wrap items-center justify-between gap-3"
          >
            <span>
              {item.quantity} total — {item.name}
            </span>
            <button
              className={button}
              disabled={
                busy || state.hold || state.accessories[item.id]
              }
              onClick={() =>
                update("accessory_picked", { accessoryId: item.id })
              }
            >
              {state.accessories[item.id]
                ? "Picked ✓"
                : "Confirm picked"}
            </button>
          </div>
        ))}
      </div>
    )}
    {state && (
      <div className={panel}>
        <h3 className="font-black">Quality check & packing</h3>
        <p className="my-3 text-sm">
          {manifest.holoHandling !== "pull-finished" && <>{ready.holosRemaining} holo stickers and{" "}</>}
          {ready.accessoriesRemaining} accessory groups and{" "}
          {ready.stockRemaining} finished-stock picks remaining. Check
          card counts, alignment, glue, and cut edges.
          {manifest.holoHandling === "pull-finished" && manifest.holoChecklist.length > 0 && " Include each listed finished holo in its matching pack."}
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            className={button}
            disabled={
              busy || !ready.canQualityCheck || state.qualityChecked
            }
            onClick={() => update("quality_checked")}
          >
            {state.qualityChecked
              ? "Quality checked ✓"
              : "Pass quality check"}
          </button>
          <button
            className={button}
            disabled={busy || !ready.canPack || state.packed}
            onClick={() => update("packed")}
          >
            {state.packed ? "Packed ✓" : "Confirm packed"}
          </button>
        </div>
        <p className="mt-3 text-sm text-slate-500">
          {detail.job_kind === "stock"
            ? "This confirms packaging only. Scan packaged products in Receive packaged products above to add actual finished quantities to inventory. Partial receipts are allowed."
            : "Production and packing updates follow these confirmations. Record shipment or pickup readiness in Orders & shipping."}
        </p>
      </div>
    )}
  </div>;
}
