"use client";

import Image from "next/image";
import Link from "next/link";
import { getStorePreorderCampaign } from "@/data/store/preorders.js";
import { STORE_BINDER_PRODUCT_ID } from "@/data/store/binder.js";
import { STORE_PRIORITY_UPGRADE_CENTS, STORE_STANDARD_SHIPPING_CENTS } from "@/data/store/shipping.js";
import { formatMoney } from "@/lib/store/cart.mjs";
import {
  getStoreProductById,
  getStoreProductOrderState,
} from "@/lib/store/productDetails.mjs";

export default function ProductDetails({
  product,
  products = [],
  currency,
  preorderCampaign,
  checkoutEnabled,
  quantityInCart = 0,
  cartCount = 0,
  isCheckingOut = false,
  onAddToCart,
}) {
  const campaign = preorderCampaign ?? getStorePreorderCampaign();
  const { canAdd, buttonLabel } = getStoreProductOrderState({
    product, checkoutEnabled, quantityInCart, cartCount, isCheckingOut,
  });
  const includedItems = product.includedItems?.length
    ? product.includedItems
    : product.details ? [product.details] : [];
  const trialDecks = Array.isArray(product.trialDecks) ? product.trialDecks : [];
  const dispatchDays = Number(product.buildDispatchMaxBusinessDays);
  const hasDispatchWindow = Number.isSafeInteger(dispatchDays) && dispatchDays > 0;

  return (
    <article className="min-w-0" aria-labelledby="product-detail-heading">
      <Link
        href="/store"
        className="inline-flex min-h-10 items-center gap-2 rounded-lg text-sm font-bold text-cyan-100 underline-offset-4 transition hover:text-white hover:underline focus:outline-none focus:ring-4 focus:ring-cyan-200/70"
      >
        <span aria-hidden="true">←</span> Back to shop
      </Link>

      <div className="mt-5 overflow-hidden rounded-[1.75rem] border border-cyan-100/20 bg-slate-950/40 shadow-lg shadow-cyan-950/5">
        <div className="grid md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <div className="relative aspect-[4/3] min-w-0 overflow-hidden bg-gradient-to-br from-cyan-100 via-sky-50 to-amber-50 md:aspect-auto md:min-h-80 lg:aspect-[4/3] xl:aspect-auto">
            <Image
              src={product.image}
              alt={product.imageAlt || `${product.name} product photo`}
              fill
              priority
              sizes="(max-width: 767px) 92vw, (max-width: 1023px) 45vw, (max-width: 1279px) 60vw, 400px"
              className="object-contain p-6 sm:p-8"
            />
          </div>

          <div className="flex min-w-0 flex-col justify-center p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-200">
                {product.productLabel || product.shortName}
              </p>
              {product.preorder ? (
                <span className="rounded-full bg-amber-200 px-2.5 py-1 text-[0.65rem] font-black uppercase tracking-wider text-amber-950">
                  Pre-order
                </span>
              ) : null}
            </div>
            <h1 id="product-detail-heading" className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
              {product.name}
            </h1>
            <p className="mt-4 text-3xl font-black text-cyan-100">
              {product.priceCents == null ? "Price TBA" : formatMoney(product.priceCents, currency)}
            </p>
            {product.fulfillmentNote ? (
              <p className="mt-3 text-sm leading-6 text-cyan-100">{product.fulfillmentNote}</p>
            ) : null}
            {product.details ? (
              <p className="mt-3 text-sm leading-6 text-cyan-100">{product.details}</p>
            ) : null}

            <button
              type="button"
              disabled={!canAdd}
              onClick={() => onAddToCart(product)}
              className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#f7c948] px-5 py-3 font-black text-[#082f49] shadow-sm transition hover:-translate-y-0.5 hover:bg-[#ffda68] focus:outline-none focus:ring-4 focus:ring-cyan-200/70 disabled:cursor-not-allowed disabled:bg-slate-900/60 disabled:text-slate-300 disabled:shadow-none"
            >
              {buttonLabel}
            </button>
            {quantityInCart > 0 ? (
              <p className="mt-3 text-sm font-semibold text-cyan-100" aria-live="polite">
                {quantityInCart} in your cart · <a href="#store-cart-summary" className="rounded font-bold text-cyan-100 underline underline-offset-4 focus:outline-none focus:ring-4 focus:ring-cyan-200/70">View cart</a>
              </p>
            ) : null}
            {product.availabilityNote && (!checkoutEnabled || !product.available) ? (
              <p className="mt-3 text-sm leading-6 text-cyan-100/85">{product.availabilityNote}</p>
            ) : null}
          </div>
        </div>

        <div className="space-y-7 border-t border-white/15 p-6 sm:p-8">
          <section aria-labelledby="product-about-heading">
            <h2 id="product-about-heading" className="text-xl font-black tracking-tight text-white">About this product</h2>
            <p className="mt-3 leading-7 text-cyan-100">{product.description}</p>
            {product.playerSetupNote ? (
              <div className="mt-4 rounded-2xl border border-emerald-200/35 bg-emerald-950/40 px-4 py-4 text-sm leading-6 text-emerald-100">
                <p className="font-black">One kit supports two players</p>
                <p className="mt-1">{product.playerSetupNote}</p>
              </div>
            ) : null}
          </section>

          {includedItems.length ? (
            <section className="border-t border-white/15 pt-6" aria-labelledby="product-contents-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="product-contents-heading" className="text-xl font-black tracking-tight text-white">What’s included</h2>
                {product.fullContentsHref ? (
                  <Link href={product.fullContentsHref} className="rounded font-bold text-cyan-100 underline decoration-cyan-300 underline-offset-4 hover:text-white focus:outline-none focus:ring-4 focus:ring-cyan-200/70">Full deck contents</Link>
                ) : null}
              </div>
              <ul className="mt-3 space-y-2 text-sm leading-6 text-cyan-50">
                {includedItems.map((item) => (
                  <li key={item} className="flex gap-3">
                    <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              {product.setListHref && product.setListLabel ? (
                <Link href={product.setListHref} className="mt-4 inline-flex min-h-10 items-center rounded font-bold text-cyan-100 underline decoration-cyan-300 underline-offset-4 hover:text-white focus:outline-none focus:ring-4 focus:ring-cyan-200/70">
                  {product.setListLabel}
                </Link>
              ) : null}
            </section>
          ) : null}

          {trialDecks.length ? (
            <section className="border-t border-white/15 pt-6" aria-labelledby="product-preview-heading">
              <h2 id="product-preview-heading" className="text-xl font-black tracking-tight text-white">Preview the {trialDecks.length > 1 ? "decks" : "deck"}</h2>
              <p className="mt-2 text-sm leading-6 text-cyan-100">
                {product.simulatorNote || "Try this deck in our free online simulator before you order."}
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {trialDecks.map((deck) => {
                  const retailName = getStoreProductById(products, deck.id)?.shortName ??
                    (trialDecks.length === 1 ? product.shortName : deck.name.replace(/\s+Deck$/i, ""));
                  return (
                    <Link key={deck.id} href={deck.href} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border-2 border-cyan-200/50 bg-cyan-300/10 px-4 py-2 text-center text-sm font-black text-cyan-100 transition hover:bg-cyan-300/20 focus:outline-none focus:ring-4 focus:ring-cyan-200/70">
                      Preview {retailName} online
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="border-t border-white/15 pt-6" aria-labelledby="product-delivery-heading">
            <h2 id="product-delivery-heading" className="text-xl font-black tracking-tight text-white">Ordering &amp; delivery</h2>
            <p className="mt-3 text-sm leading-6 text-cyan-100">
              Standard shipping is {formatMoney(STORE_STANDARD_SHIPPING_CENTS, currency)} per order.
              {product.id !== STORE_BINDER_PRODUCT_ID && (
                <> Priority Mail is an additional {formatMoney(STORE_PRIORITY_UPGRADE_CENTS, currency)} per order.</>
              )}
            </p>
            {product.preorder ? (
              <div className="mt-3 rounded-2xl border border-amber-200/40 bg-amber-950/45 px-4 py-4 text-sm leading-6 text-amber-100">
                <p className="font-black">{campaign.fulfillmentLabel}</p>
                <p className="mt-2">{campaign.message}</p>
                <p className="mt-2">Items in this order ship together when the pre-order is ready. Order Dive Packs or accessories separately if you would like them sooner. Expedited production is unavailable for pre-orders.</p>
              </div>
            ) : (
              <div className="mt-3 space-y-2 text-sm leading-6 text-cyan-100">
                {product.madeToOrder ? (
                  <p><strong className="font-bold text-cyan-100">Made to order.</strong>{product.leadTimeWeeks ? ` ${product.leadTimeWeeks}-week lead time after payment before shipping or pickup. No expedited shipping or production.` : hasDispatchWindow ? ` Standard production is included, with dispatch within ${dispatchDays} business ${dispatchDays === 1 ? "day" : "days"} after payment.` : " Production timing is shown in your cart."}</p>
                ) : null}
                <p>Available delivery choices are shown in your cart. Carrier transit time is separate from production.</p>
              </div>
            )}
            <Link href="/terms#purchases" className="mt-3 inline-block rounded text-sm font-bold text-cyan-100 underline underline-offset-4 hover:text-white focus:outline-none focus:ring-4 focus:ring-cyan-200/70">Purchase terms</Link>
          </section>
        </div>
      </div>
    </article>
  );
}
