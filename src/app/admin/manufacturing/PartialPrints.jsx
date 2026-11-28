"use client";

import { useState } from "react";
import { storePreparedProductIds, storeProductDefinitions } from "../../../data/store/products";
import { hasProductPrintPages } from "../../../lib/manufacturing/reprintPages.mjs";
import ProductPrintPages from "./ProductPrintPages";
import { productPhotoSrc } from "./WorkshopMenu";
import styles from "./PartialPrints.module.css";

const productCatalog = storeProductDefinitions.filter(product => hasProductPrintPages(product.id));
const categories = [
  ["all", "All items"], ["starter-kits", "Starter kits"], ["expansion-decks", "Decks"],
  ["dive-packs", "Dive packs"], ["game-accessories", "Accessories"],
];
const sampleProduct = productCatalog.find(product => product.id === "coral-garden");
const sampleHistory = async () => ({
  historyLimit: 100,
  jobs: [{ orderId: "tutorial", displayNumber: "Example print run", phase: "awaiting_operator", revision: 0,
    printRequestedAt: true, pages: Array.from({ length: 7 }, (_, index) => ({
      sheetId: `tutorial-page-${index + 1}`, label: `Coral Garden · Page ${index + 1}`, unit: 1, frontsStatus: "submitted", backsStatus: "submitted",
    })) }],
});
const samplePreview = async ({ side }) => ({
  plan: { demoLayout: Array.from({ length: 9 }, (_, index) => ({ label: side === "backs" ? "Back" : `Card ${index + 1}` })) },
});

export default function PartialPrints({ stock = [], busy, sessionKey, onLoadProductPages, onLoadPagePreview, onReprintPages, tourStep }) {
  const [item, setItem] = useState(null), [category, setCategory] = useState("all");
  const example = tourStep === "partial-side" || tourStep === "partial-send";
  const product = example ? sampleProduct : tourStep === "partial-product" ? null : item;
  const currentStock = new Set([...storePreparedProductIds, ...stock.map(row => row.product_id)]);
  const items = productCatalog.filter(item => currentStock.has(item.id));
  const filtered = category === "all" ? items : items.filter(item => item.category === category);

  return <div className={styles.container}>
    {product ? <>
      <div className={styles.productHeader}>
        <img src={productPhotoSrc(product.id)} alt="" />
        <div><h2>{product.shortName || product.name}</h2>
          <button type="button" className={styles.change} disabled={busy} onClick={() => setItem(null)}>Change item</button>
        </div>
      </div>
      <ProductPrintPages key={`${product.id}:${sessionKey}:${tourStep || ""}`} productId={product.id} productName={product.name}
        busy={busy} sessionKey={sessionKey} onLoadProductPages={example ? sampleHistory : onLoadProductPages}
        onLoadPagePreview={example ? samplePreview : onLoadPagePreview} onReprintPages={onReprintPages} tourStep={example ? tourStep : undefined} />
    </> : <>
      <h2>Choose an item</h2>
      <p className={styles.hint}>Find the original print run and choose the sides to replace.</p>
      <div className={styles.categories} aria-label="Item categories">
        {categories.filter(([id]) => id === "all" || items.some(item => item.category === id)).map(([id, name]) =>
          <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>{name}</button>)}
      </div>
      <div className={styles.products}>
        {filtered.map((item, index) =>
          <button key={item.id} type="button" className={styles.tile} data-tour={index === 0 ? "partial-product" : undefined} onClick={() => setItem(item)}>
            <span className={styles.image}><img src={productPhotoSrc(item.id)} alt="" loading={index < 4 ? "eager" : "lazy"} /></span>
            <strong>{item.shortName || item.name}</strong>
          </button>)}
      </div>
    </>}
  </div>;
}
