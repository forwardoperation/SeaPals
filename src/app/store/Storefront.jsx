"use client";

import Image from "next/image";
import Link from "next/link";
import ProductDetails from "./ProductDetails";
import StoreHero from "./StoreHero";
import { getStoreProductPath } from "@/lib/store/productDetails.mjs";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  STORE_PRIORITY_UPGRADE_CENTS,
  STORE_STANDARD_SHIPPING_CENTS,
  storeShippingOptionDefinitions,
} from "@/data/store/shipping.js";
import { getStorePreorderCampaign } from "@/data/store/preorders.js";
import {
  cartContainsStoreBinder,
  STORE_BINDER_PRODUCT_ID,
  storeBinderProductionOption,
} from "@/data/store/binder.js";
import {
  STORE_MAX_CART_QUANTITY,
  STORE_MAX_PER_PRODUCT_QUANTITY,
} from "@/lib/store/cart.mjs";
import { getOrCreateCheckoutRequest } from "@/lib/store/checkoutRequest.mjs";
import { normalizeReefPromoCode, reefPromoPackCount } from "@/lib/store/reefPromo.mjs";
import { shippingChargeRows } from "@/lib/store/shippingChargeRows.mjs";
import {
  parseCheckoutRequestStorage,
  serializeCheckoutRequestStorage,
} from "@/lib/store/inventory.mjs";
import {
  isCartSummaryAheadOfViewport,
  shouldShowMobileCartDock,
} from "@/lib/store/mobileCartAccess.mjs";
import { PUBLIC_SUPPORT_EMAIL } from "@/lib/siteIdentity.mjs";

const CART_STORAGE_KEY = "seapals-store-cart-v1";
const CHECKOUT_REQUEST_STORAGE_KEY = "seapals-store-checkout-request-v1";
const FALLBACK_PRODUCTION_OPTIONS = Object.freeze([
  Object.freeze({
    id: "standard-production",
    displayName: "Standard production",
    description:
      "Complete production within 5 business days; mailed orders are dispatched and pickup orders are marked ready.",
    amountCents: 0,
    maxBusinessDays: 5,
    expedited: false,
  }),
]);

const CATEGORY_ORDER = [
  "starter-kits",
  "dive-packs",
  "expansion-decks",
  "game-accessories",
  "apparel",
  "storage",
  "plush-toys",
];

const CATEGORY_META = {
  "starter-kits": {
    label: "Starter Kits",
    eyebrow: "Start playing",
    description:
      "One Starter Kit gives two players a ready-to-play deck each, plus the shared Conditions Deck, dice, and Reef Point tokens.",
  },
  "expansion-decks": {
    label: "Expansion Decks",
    eyebrow: "Choose a strategy",
    description:
      "Optional ready-to-play 60-card decks for different strategies. The Starter Kit already includes Coral Garden and Drop Off.",
  },
  "dive-packs": {
    label: "Dive Packs",
  },
  "game-accessories": {
    label: "Game Accessories",
    eyebrow: "Build the table",
    description:
      "Add the shared Conditions Deck, seven-die pack, and 15 Reef Point tokens in one complete kit.",
  },
  apparel: {
    label: "Custom T-Shirts",
    eyebrow: "Wear SeaRealm",
    description:
      "Custom apparel is previewed here while size, color, design, and pricing choices are prepared.",
  },
  storage: {
    label: "Card Storage",
    eyebrow: "Carry the reef",
    description:
      "SeaRealm storage gear for organizing cards and bringing a full play setup along.",
  },
  "plush-toys": {
    label: "Plush Toys",
    eyebrow: "Meet the crew",
    description:
      "A future collection of soft SeaRealm character companions for players and ocean fans.",
  },
};

function unavailableButtonLabel(product, checkoutEnabled) {
  if (product.requiresConfiguration) return "Options coming soon";
  if (!product.priceConfigured) {
    return "Price to confirm";
  }
  return checkoutEnabled ? "Unavailable" : "Preview only";
}

function formatMoney(cents, currency) {
  const normalizedCurrency =
    typeof currency === "string" && currency.trim()
      ? currency.trim().toUpperCase()
      : "USD";

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalizedCurrency,
    }).format(Number(cents ?? 0) / 100);
  } catch {
    return normalizedCurrency + " " + (Number(cents ?? 0) / 100).toFixed(2);
  }
}

function formatCatalogPrice(cents, currency) {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) {
    return "Price TBA";
  }

  return formatMoney(cents, currency);
}

function readStoredCart(productById) {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return {};

    const parsed = JSON.parse(raw);
    let savedItems = [];

    if (Array.isArray(parsed)) {
      savedItems = parsed;
    } else if (Array.isArray(parsed?.items)) {
      savedItems = parsed.items;
    } else if (parsed && typeof parsed === "object") {
      savedItems = Object.entries(parsed).map(([productId, quantity]) => ({
        productId,
        quantity,
      }));
    }

    let savedTotal = 0;
    return savedItems.reduce((nextCart, item) => {
      const productId = String(item?.productId ?? "");
      const product = productById.get(productId);
      const quantity = Math.min(
        STORE_MAX_PER_PRODUCT_QUANTITY,
        Math.floor(Number(item?.quantity ?? 0))
      );

      if (!product?.available || !Number.isFinite(quantity) || quantity < 1) {
        return nextCart;
      }

      const acceptedQuantity = Math.min(
        STORE_MAX_PER_PRODUCT_QUANTITY,
        STORE_MAX_CART_QUANTITY - savedTotal,
        quantity
      );
      if (acceptedQuantity < 1) return nextCart;

      nextCart[productId] = acceptedQuantity;
      savedTotal += acceptedQuantity;
      return nextCart;
    }, {});
  } catch {
    return {};
  }
}

function CartGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M3 4h2l2.2 10.1a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.6L20.5 8H6.1" />
      <circle cx="9.5" cy="19" r="1.2" />
      <circle cx="17.5" cy="19" r="1.2" />
    </svg>
  );
}

export default function Storefront({
  checkoutEnabled,
  paymentMode,
  currency,
  shippingOptions,
  defaultShippingOptionId,
  productionOptions,
  defaultProductionOptionId,
  defaultProductionOption,
  expeditedProductionDailyOrderLimit,
  expeditedProductionTimeZone,
  automaticTaxEnabled,
  products,
  heroCards = [],
  preorderCampaign: initialPreorderCampaign,
  highlightedProductId,
  detailProductId,
}) {
  const testCheckout = checkoutEnabled && paymentMode === "test";
  const [preorderCampaign, setPreorderCampaign] = useState(
    () => initialPreorderCampaign ?? getStorePreorderCampaign()
  );
  useEffect(() => {
    const refreshCampaign = () => setPreorderCampaign(getStorePreorderCampaign());
    refreshCampaign();
    const timer = window.setInterval(refreshCampaign, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const catalogProducts = Array.isArray(products) ? products : [];
  const productById = useMemo(
    () => new Map(catalogProducts.map((product) => [product.id, product])),
    [catalogProducts]
  );
  const detailProduct = detailProductId ? productById.get(detailProductId) : null;
  const highlightedProduct = useMemo(
    () => {
      const requestedProductId = String(highlightedProductId ?? "").trim();
      if (!requestedProductId) return null;

      return (
        catalogProducts.find(
          (product) =>
            product.id === requestedProductId ||
            product.deckId === requestedProductId
        ) ?? null
      );
    },
    [catalogProducts, highlightedProductId]
  );
  const categoryGroups = useMemo(() => {
    const knownCategories = new Set(CATEGORY_ORDER);
    const categories = [
      ...CATEGORY_ORDER,
      ...catalogProducts
        .map((product) => product.category)
        .filter((category) => category && !knownCategories.has(category)),
    ];

    return [...new Set(categories)]
      .map((category) => {
        const categoryProducts = catalogProducts.filter(
          (product) => product.category === category
        );
        if (highlightedProduct?.category === category) {
          categoryProducts.sort((first, second) => {
            if (first.id === highlightedProduct.id) return -1;
            if (second.id === highlightedProduct.id) return 1;
            return 0;
          });
        }

        return {
          id: category,
          meta: CATEGORY_META[category] ?? {
            label: "More SeaRealm Gear",
            eyebrow: "Explore the shop",
            description: "More products being prepared for the SeaRealm store.",
          },
          products: categoryProducts,
        };
      })
      .filter((group) => group.products.length > 0);
  }, [catalogProducts, highlightedProduct]);
  const firstPreorderCategoryId = categoryGroups.find((group) =>
    group.products.some((product) => product.preorder)
  )?.id;

  const fulfillmentOptions = useMemo(() => {
    const configuredOptions = (Array.isArray(shippingOptions)
      ? shippingOptions
      : []
    ).filter(
      (option) =>
        option &&
        typeof option.id === "string" &&
        typeof option.displayName === "string" &&
        Number.isSafeInteger(option.amountCents) &&
        option.amountCents >= 0
    );

    return configuredOptions.length
      ? configuredOptions
      : storeShippingOptionDefinitions.filter((option) => option.fulfillmentMethod === "shipping");
  }, [shippingOptions]);

  const productionChoices = useMemo(() => {
    const configuredOptions = (Array.isArray(productionOptions)
      ? productionOptions
      : []
    ).filter(
      (option) =>
        option &&
        typeof option.id === "string" &&
        typeof option.displayName === "string" &&
        Number.isSafeInteger(option.amountCents) &&
        option.amountCents >= 0 &&
        Number.isSafeInteger(option.maxBusinessDays) &&
        option.maxBusinessDays > 0
    );

    return configuredOptions.length
      ? configuredOptions
      : FALLBACK_PRODUCTION_OPTIONS;
  }, [productionOptions]);
  const configuredDefaultProductionOptionId = String(
    defaultProductionOptionId ??
      (typeof defaultProductionOption === "string"
        ? defaultProductionOption
        : defaultProductionOption?.id ?? "")
  ).trim();
  const expeditedProductionOption =
    productionChoices.find((option) => option.expedited) ??
    productionChoices.find((option) => option.id === "expedited-production") ??
    null;
  const normalizedExpeditedDailyOrderLimit = Number(
    expeditedProductionDailyOrderLimit
  );
  const hasExpeditedDailyOrderLimit =
    Number.isSafeInteger(normalizedExpeditedDailyOrderLimit) &&
    normalizedExpeditedDailyOrderLimit > 0;
  const normalizedExpeditedTimeZone = String(
    expeditedProductionTimeZone ?? ""
  ).trim();

  const [cart, setCart] = useState({});
  const [cartReady, setCartReady] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [isCartSummaryAhead, setIsCartSummaryAhead] = useState(true);
  const cartSummaryRef = useRef(null);
  const checkoutRequestRef = useRef(null);
  const [selectedFulfillmentOptionId, setSelectedFulfillmentOptionId] =
    useState(() => {
      const configuredDefault = String(defaultShippingOptionId ?? "").trim();
      return fulfillmentOptions.some(
        (option) => option.id === configuredDefault
      )
        ? configuredDefault
        : fulfillmentOptions[0].id;
    });
  const [selectedProductionOptionId, setSelectedProductionOptionId] = useState(
    () =>
      productionChoices.some(
        (option) => option.id === configuredDefaultProductionOptionId
      )
        ? configuredDefaultProductionOptionId
        : productionChoices[0].id
  );

  useEffect(() => {
    if (
      productionChoices.some(
        (option) => option.id === selectedProductionOptionId
      )
    ) {
      return;
    }

    setSelectedProductionOptionId(
      productionChoices.find(
        (option) => option.id === configuredDefaultProductionOptionId
      )?.id ?? productionChoices[0].id
    );
  }, [
    configuredDefaultProductionOptionId,
    productionChoices,
    selectedProductionOptionId,
  ]);

  useEffect(() => {
    setCart(readStoredCart(productById));
    try {
      checkoutRequestRef.current = parseCheckoutRequestStorage(
        window.sessionStorage.getItem(CHECKOUT_REQUEST_STORAGE_KEY),
        Date.now()
      );
      // A return from an open Stripe session should reuse its held code and
      // idempotency key, including when payment is still pending.
      if (checkoutRequestRef.current) {
        const saved = JSON.parse(checkoutRequestRef.current.fingerprint);
        const heldCode = normalizeReefPromoCode(saved?.promoCode);
        if (heldCode) {
          setPromoCode(heldCode.match(/.{4}/g).join("-"));
          setSelectedFulfillmentOptionId(saved.fulfillmentOptionId);
          setSelectedProductionOptionId(saved.productionOptionId);
        }
      }
    } catch {
      checkoutRequestRef.current = null;
    }
    setCartReady(true);
  }, [productById]);

  const cartItems = useMemo(
    () =>
      Object.entries(cart)
        .map(([productId, quantity]) => ({
          product: productById.get(productId),
          quantity,
        }))
        .filter(({ product, quantity }) => product && quantity > 0),
    [cart, productById]
  );
  const cartHasPreorders = cartItems.some(({ product }) => product.preorder);
  const promoPacks = reefPromoPackCount(cartItems.map(({ product }) => product));
  const cartHasBinder = cartContainsStoreBinder(cartItems);
  const eligibleFulfillmentOptions = cartHasBinder
    ? fulfillmentOptions.filter((option) => option.id !== "priority-upgrade")
    : fulfillmentOptions;
  const selectedFulfillmentOption =
    eligibleFulfillmentOptions.find((option) => option.id === selectedFulfillmentOptionId) ??
    eligibleFulfillmentOptions.find((option) => option.id === defaultShippingOptionId) ??
    eligibleFulfillmentOptions[0];
  useEffect(() => {
    if (selectedFulfillmentOptionId !== selectedFulfillmentOption.id) {
      setSelectedFulfillmentOptionId(selectedFulfillmentOption.id);
    }
  }, [selectedFulfillmentOptionId, selectedFulfillmentOption.id]);
  const cartProductionChoices = cartHasBinder
    ? [storeBinderProductionOption]
    : productionChoices;

  useEffect(() => {
    if (!cartReady) return;

    try {
      if (!cartItems.length) {
        window.localStorage.removeItem(CART_STORAGE_KEY);
        return;
      }

      window.localStorage.setItem(
        CART_STORAGE_KEY,
        JSON.stringify({
          items: cartItems.map(({ product, quantity }) => ({
            productId: product.id,
            quantity,
          })),
        })
      );
    } catch {
      // The cart still works for this visit when storage is unavailable.
    }
  }, [cartItems, cartReady]);

  useEffect(() => {
    const cartSummary = cartSummaryRef.current;
    if (!cartSummary || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsCartSummaryAhead(isCartSummaryAheadOfViewport(entry));
      },
      { threshold: 0.1 }
    );
    observer.observe(cartSummary);

    return () => observer.disconnect();
  }, []);

  const cartCount = cartItems.reduce(
    (total, item) => total + item.quantity,
    0
  );
  const subtotalCents = cartItems.reduce(
    (total, { product, quantity }) =>
      total + Number(product.priceCents ?? 0) * quantity,
    0
  );
  const shippingCents = selectedFulfillmentOption.amountCents;
  const shippingRows = shippingChargeRows(
    selectedFulfillmentOption.id,
    shippingCents,
    selectedFulfillmentOption.fulfillmentMethod === "pickup"
      ? selectedFulfillmentOption.displayName
      : "Standard shipping & handling"
  );
  const selectedProductionOption = cartHasPreorders
    ? productionChoices.find((option) => option.id === "standard-production") ??
      productionChoices.find((option) => !option.expedited) ?? productionChoices[0]
    : cartProductionChoices.find(
        (option) => option.id === selectedProductionOptionId
      ) ?? cartProductionChoices[0];
  const normalizedProductionCents = Math.max(
    0,
    Number(selectedProductionOption.amountCents)
  );
  const totalCents =
    subtotalCents + normalizedProductionCents + shippingCents;

  function addToCart(product) {
    if (!checkoutEnabled || !product.available || isCheckingOut) return;

    if (cartItems.length && cartHasBinder !== (product.id === STORE_BINDER_PRODUCT_ID)) {
      setCheckoutError("Please order SeaRealm binders separately from cards and accessories. Binders have a 5-week lead time.");
      cartSummaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const currentTotal = Object.values(cart).reduce(
      (total, quantity) => total + Number(quantity || 0),
      0
    );
    if (currentTotal >= STORE_MAX_CART_QUANTITY) {
      setCheckoutError(
        `Online checkout supports up to ${STORE_MAX_CART_QUANTITY} items per order.`
      );
      return;
    }

    setCheckoutError("");
    setCart((currentCart) => ({
      ...currentCart,
      [product.id]: Math.min(
        STORE_MAX_PER_PRODUCT_QUANTITY,
        (currentCart[product.id] ?? 0) + 1
      ),
    }));
  }

  function changeQuantity(productId, amount) {
    setCheckoutError("");
    if (amount > 0 && cartCount >= STORE_MAX_CART_QUANTITY) {
      setCheckoutError(
        `Online checkout supports up to ${STORE_MAX_CART_QUANTITY} items per order.`
      );
      return;
    }

    setCart((currentCart) => {
      const nextQuantity = Math.min(
        STORE_MAX_PER_PRODUCT_QUANTITY,
        (currentCart[productId] ?? 0) + amount
      );
      const nextCart = { ...currentCart };

      if (nextQuantity < 1) {
        delete nextCart[productId];
      } else {
        nextCart[productId] = nextQuantity;
      }

      return nextCart;
    });
  }

  function removeFromCart(productId) {
    setCheckoutError("");
    setCart((currentCart) => {
      const nextCart = { ...currentCart };
      delete nextCart[productId];
      return nextCart;
    });
  }

  function viewCart() {
    const cartSummary = cartSummaryRef.current;
    if (!cartSummary) return;

    const prefersReducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    )?.matches;
    cartSummary.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "start",
    });
    window.requestAnimationFrame(() => {
      cartSummary.focus({ preventScroll: true });
    });
  }

  async function beginCheckout() {
    if (!checkoutEnabled) {
      setCheckoutError(
        "Checkout is in preview mode. Payments are not enabled yet."
      );
      return;
    }

    if (!cartItems.length || isCheckingOut) return;

    const normalizedPromoCode = normalizeReefPromoCode(promoCode);
    if (normalizedPromoCode === null) {
      setCheckoutError("Enter the 16-character code from your promo card.");
      return;
    }
    if (normalizedPromoCode && !promoPacks) {
      setCheckoutError("Add a Starter Kit or an Expansion Deck, or clear the promo code.");
      return;
    }

    setCheckoutError("");
    setIsCheckingOut(true);
    const checkoutInput = {
      fulfillmentOptionId: selectedFulfillmentOption.id,
      displayedShippingCents: shippingCents,
      promoCode: normalizedPromoCode || null,
      productionOptionId: selectedProductionOption.id,
      items: cartItems.map(({ product, quantity }) => ({
        productId: product.id,
        quantity,
      })),
    };

    try {
      const checkoutRequest = getOrCreateCheckoutRequest(
        checkoutRequestRef.current,
        checkoutInput
      );
      checkoutRequestRef.current = checkoutRequest;
      try {
        const storedRequest = serializeCheckoutRequestStorage(
          checkoutRequest,
          Date.now()
        );
        if (storedRequest) {
          window.sessionStorage.setItem(
            CHECKOUT_REQUEST_STORAGE_KEY,
            storedRequest
          );
        }
      } catch {
        // Memory-only idempotency remains available for this visit.
      }
      const response = await fetch("/api/store/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkoutRequestId: checkoutRequest.id,
          ...checkoutInput,
        }),
      });

      let result = null;
      try {
        result = await response.json();
      } catch {
        result = null;
      }

      if (!response.ok) {
        if (
          response.status < 500 ||
          result?.code !== "retry_same_request"
        ) {
          checkoutRequestRef.current = null;
          try {
            window.sessionStorage.removeItem(CHECKOUT_REQUEST_STORAGE_KEY);
          } catch {
            // The in-memory key is already cleared.
          }
        }
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Checkout could not be started. Please try again."
        );
      }

      if (typeof result?.url !== "string" || !result.url) {
        throw new Error("Checkout did not return a payment link.");
      }

      const checkoutUrl = new URL(result.url, window.location.origin);
      if (
        checkoutUrl.protocol !== "https:" ||
        checkoutUrl.hostname !== "checkout.stripe.com"
      ) {
        throw new Error("Checkout returned an invalid payment link.");
      }

      window.location.assign(checkoutUrl.toString());
    } catch (error) {
      setCheckoutError(
        error instanceof Error
          ? error.message
          : "Checkout could not be started. Please try again."
      );
      setIsCheckingOut(false);
    }
  }

  return (
    <main
      className={
        "text-white " +
        (checkoutEnabled && cartReady && cartCount > 0
          ? "pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-24"
          : "pb-16 md:pb-24")
      }
    >
      {!detailProduct ? (<>
      <StoreHero cards={heroCards} />
      {testCheckout ? (
        <p role="status" className="mt-5 rounded-2xl border border-amber-200/40 bg-amber-950/45 px-5 py-4 text-sm font-semibold text-amber-100">
          Stripe sandbox mode is on. Use test payment details only; no real
          charge or payout will occur.
        </p>
      ) : !checkoutEnabled ? (
        <p role="status" className="mt-5 rounded-2xl border border-cyan-200/30 bg-cyan-300/10 px-5 py-4 text-sm text-cyan-50">
          Store preview is on. Ordering stays disabled while shipping-rate,
          inventory, tax, and fulfillment launch checks are completed.
        </p>
      ) : null}

      </>) : null}

      {detailProduct && testCheckout ? (
        <p role="status" className="mb-6 rounded-2xl border border-amber-200/40 bg-amber-950/45 px-5 py-4 text-sm font-semibold text-amber-100">
          Stripe sandbox mode is on. Use test payment details only; no real
          charge or payout will occur.
        </p>
      ) : null}

      <div className={(detailProduct ? "" : "mt-10 ") + "grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]"}>
        <section aria-labelledby={detailProduct ? "product-detail-heading" : "store-products-heading"}>
          {detailProduct ? (
            <ProductDetails
              product={detailProduct}
              products={catalogProducts}
              currency={currency}
              preorderCampaign={preorderCampaign}
              checkoutEnabled={checkoutEnabled}
              quantityInCart={cart[detailProduct.id] ?? 0}
              cartCount={cartCount}
              isCheckingOut={isCheckingOut}
              onAddToCart={addToCart}
            />
          ) : (<>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.18em] text-cyan-100">
                The SeaRealm collection
              </p>
              <h2
                id="store-products-heading"
                className="mt-2 font-serif text-3xl font-bold tracking-tight text-white sm:text-4xl"
              >
                {checkoutEnabled
                  ? "Shop the SeaRealm collection"
                  : "Preview the launch collection"}
              </h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-cyan-100">
              {checkoutEnabled
                ? `Standard shipping is ${formatMoney(STORE_STANDARD_SHIPPING_CENTS, currency)} per order. Cards and accessories can ship by Priority Mail for an additional ${formatMoney(STORE_PRIORITY_UPGRADE_CENTS, currency)}.`
                : "Preview the Starter Kit, seven expansion decks, three Dive Packs, and Accessories Kit. Current prices are shown below. Ordering opens soon."}
            </p>
          </div>

          {categoryGroups.length ? (
            <>
              <nav
                aria-label="Store categories"
                className="mt-6 flex flex-wrap gap-2"
              >
                {categoryGroups.map((group) => (
                  <Link
                    key={group.id}
                    href={`#category-${group.id}`}
                    className="rounded-full border border-cyan-200/30 bg-slate-950/40 px-4 py-2 text-sm font-bold text-cyan-100 shadow-sm transition hover:border-cyan-400 hover:bg-cyan-300/20 focus:outline-none focus:ring-4 focus:ring-cyan-200/60"
                  >
                    {group.meta.label}
                  </Link>
                ))}
              </nav>

              <div className="mt-9 space-y-14">
                {categoryGroups.map((group, categoryIndex) => (
                  <div key={group.id}>
                    {group.id === firstPreorderCategoryId ? (
                      <aside
                        aria-labelledby="preorder-heading"
                        className="mb-9 overflow-hidden rounded-3xl border border-amber-200/40 bg-slate-950/40 px-6 py-7 shadow-sm sm:px-8"
                      >
                        <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-200">
                          Starter Kits &amp; Expansion Decks
                        </p>
                        <h3 id="preorder-heading" className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
                          {preorderCampaign.headline}
                        </h3>
                        <p className="mt-3 max-w-2xl text-base font-semibold leading-7 text-cyan-50">
                          {preorderCampaign.message}
                        </p>
                      </aside>
                    ) : null}
                  <section
                    id={`category-${group.id}`}
                    aria-labelledby={`category-${group.id}-heading`}
                    className="scroll-mt-8"
                  >
                    <div className="border-b border-cyan-100/30 pb-4">
                      {group.meta.eyebrow ? (
                        <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-100">
                          {group.meta.eyebrow}
                        </p>
                      ) : null}
                      <h3
                        id={`category-${group.id}-heading`}
                        className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl"
                      >
                        {group.meta.label}
                      </h3>
                      {group.meta.description ? (
                        <p className="mt-2 max-w-2xl text-sm leading-6 text-cyan-100">
                          {group.meta.description}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-6 grid gap-6 sm:grid-cols-2">
                      {group.products.map((product, productIndex) => {
                        const isHighlighted =
                          product.id === highlightedProduct?.id;
                        const quantityInCart = cart[product.id] ?? 0;
                        const canAdd =
                          Boolean(checkoutEnabled) &&
                          Boolean(product.available) &&
                          quantityInCart < STORE_MAX_PER_PRODUCT_QUANTITY &&
                          cartCount < STORE_MAX_CART_QUANTITY &&
                          !isCheckingOut;
                        const comingSoonLabel = product.requiresConfiguration
                          ? "Options coming soon"
                          : !product.priceConfigured
                            ? "Price to confirm"
                            : checkoutEnabled ? "Unavailable" : "Preview only";

                        return (
                          <article
                            key={product.id}
                            id={`product-${product.id}`}
                            className={
                              "group flex scroll-mt-8 flex-col overflow-hidden rounded-[1.75rem] border bg-slate-950/40 shadow-lg shadow-cyan-950/5 transition duration-200 " +
                              (isHighlighted
                                ? "border-amber-300 ring-4 ring-amber-200/35"
                                : "border-white/20 hover:-translate-y-1 hover:border-cyan-300 hover:shadow-xl")
                            }
                          >
                            <Link
                              href={getStoreProductPath(product.id)}
                              aria-label={`View ${product.name} details`}
                              className="relative block aspect-[4/3] overflow-hidden bg-gradient-to-br from-cyan-100 via-sky-50 to-amber-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-cyan-400"
                            >
                              <Image
                                src={product.image}
                                alt={product.imageAlt || `${product.name} product preview`}
                                fill
                                loading={categoryIndex === 0 && productIndex === 0 ? "eager" : "lazy"}
                                sizes="(max-width: 640px) 90vw, (max-width: 1024px) 44vw, 340px"
                                className="object-contain p-5 transition duration-300 group-hover:scale-[1.03]"
                              />
                              {product.preorder || !product.available ? (
                                <span className="absolute left-4 top-4 rounded-full bg-amber-300 px-3 py-1.5 text-xs font-black uppercase tracking-[0.12em] text-amber-950 shadow-sm">
                                  {product.preorder ? "Pre-order" : comingSoonLabel}
                                </span>
                              ) : null}
                            </Link>

                            <div className="flex flex-1 flex-col p-5 sm:p-6">
                              <div className="flex items-start justify-between gap-4">
                                <h4 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                                  <Link href={getStoreProductPath(product.id)} className="rounded-sm transition hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-200">
                                    {product.name}
                                  </Link>
                                </h4>
                                <p className="shrink-0 text-lg font-black text-cyan-100">
                                  {formatCatalogPrice(product.priceCents, currency)}
                                </p>
                              </div>

                              {product.fulfillmentNote ? (
                                <p className="mt-3 text-sm leading-6 text-cyan-100">{product.fulfillmentNote}</p>
                              ) : null}

                              {product.trialDecks?.length ? (
                                <div className="mt-auto flex flex-wrap gap-2 pt-4" aria-label={`Preview ${product.name} decks in the simulator`}>
                                  {product.trialDecks.map((deck) => {
                                    const deckName = (catalogProducts.find((item) => item.deckId === deck.id)?.shortName ?? deck.name).replace(/\s+Deck$/i, "");
                                    return (
                                      <Link
                                        key={deck.id}
                                        href={deck.href}
                                        className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl border-2 border-cyan-200/50 bg-cyan-300/10 px-3 py-2 text-center text-sm font-black text-cyan-100 transition hover:bg-cyan-300/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-200/70"
                                      >
                                        {product.trialDecks.length > 1 ? `Preview ${deckName}` : "Preview deck"}
                                      </Link>
                                    );
                                  })}
                                </div>
                              ) : null}

                              {product.setListHref && product.setListLabel ? (
                                <div className="mt-auto pt-4">
                                  <Link
                                    href={product.setListHref}
                                    className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border-2 border-cyan-200/50 bg-cyan-300/10 px-3 py-2 text-center text-sm font-black text-cyan-100 transition hover:bg-cyan-300/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-200/70"
                                  >
                                    {product.setListLabel}
                                  </Link>
                                </div>
                              ) : null}

                              <button
                                type="button"
                                disabled={!canAdd}
                                onClick={() => addToCart(product)}
                                className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f7c948] px-5 py-3 font-black text-[#082f49] shadow-sm transition hover:-translate-y-0.5 hover:bg-[#ffda68] focus:outline-none focus:ring-4 focus:ring-cyan-200/70 disabled:cursor-not-allowed disabled:bg-slate-900/60 disabled:text-slate-300 disabled:shadow-none"
                              >
                                <CartGlyph />
                                {!product.available
                                  ? unavailableButtonLabel(product, checkoutEnabled)
                                  : !checkoutEnabled
                                    ? "Preview only"
                                    : quantityInCart >=
                                        STORE_MAX_PER_PRODUCT_QUANTITY ||
                                        cartCount >= STORE_MAX_CART_QUANTITY
                                      ? "Cart limit reached"
                                    : quantityInCart
                                      ? product.preorder ? "Add another pre-order" : "Add another"
                                      : product.preorder ? "Pre-order" : "Add to cart"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="mt-7 rounded-3xl border border-dashed border-white/30 bg-slate-950/40 px-6 py-12 text-center">
              <h3 className="text-xl font-bold text-white">
                Products are being prepared
              </h3>
              <p className="mt-2 text-cyan-100">
                Check back soon to explore the SeaRealm store.
              </p>
            </div>
          )}
          </>)}
        </section>

        <aside
          id="store-cart-summary"
          ref={cartSummaryRef}
          tabIndex={-1}
          aria-labelledby="cart-heading"
          className="scroll-mt-4 overflow-hidden rounded-[1.75rem] border border-cyan-100/25 bg-slate-950/55 shadow-xl shadow-cyan-950/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-300/70 lg:sticky lg:top-6"
        >
          <div className="bg-slate-950/35 px-5 py-5 text-white">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-cyan-100">
                  <CartGlyph />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-cyan-200">
                    {checkoutEnabled ? "Order summary" : "Store preview"}
                  </p>
                  <h2 id="cart-heading" className="text-xl font-bold">
                    {checkoutEnabled ? "Your cart" : "Ordering opens soon"}
                  </h2>
                </div>
              </div>
              <span
                aria-live="polite"
                aria-label={
                  cartCount === 1 ? "1 item in cart" : cartCount + " items in cart"
                }
                className="flex min-h-9 min-w-9 items-center justify-center rounded-full bg-[#f7c948] px-2 text-sm font-black text-[#082f49]"
              >
                {cartCount}
              </span>
            </div>
          </div>

          <div className="p-5">
            {!cartReady ? (
              <p className="py-8 text-center text-sm text-cyan-100/85" role="status">
                Loading your saved cart...
              </p>
            ) : cartItems.length ? (
              <div className="space-y-5">
                <ul className="divide-y divide-white/15" aria-label="Cart items">
                  {cartItems.map(({ product, quantity }) => (
                    <li key={product.id} className="py-4 first:pt-0">
                      <div className="flex items-start gap-3">
                        <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-cyan-50">
                          <Image
                            src={product.image}
                            alt=""
                            fill
                            sizes="56px"
                            className="object-contain"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-bold leading-5 text-white">
                              {product.name}
                            </h3>
                            <span className="shrink-0 text-sm font-bold text-white">
                              {formatMoney(
                                Number(product.priceCents ?? 0) * quantity,
                                currency
                              )}
                            </span>
                          </div>
                          {product.preorder ? (
                            <p className="mt-1 text-xs font-bold leading-5 text-amber-200">
                              {preorderCampaign.fulfillmentLabel}
                            </p>
                          ) : null}
                          {product.leadTimeWeeks ? (
                            <p className="mt-1 text-xs font-bold leading-5 text-amber-200">
                              {product.leadTimeWeeks}-week lead time before shipping or pickup
                            </p>
                          ) : null}
                          <div className="mt-3 flex items-center justify-between gap-3">
                            <div
                              role="group"
                              className="inline-flex items-center rounded-full border border-white/20"
                              aria-label={"Quantity for " + product.name}
                            >
                              <button
                                type="button"
                                onClick={() => changeQuantity(product.id, -1)}
                                className="flex h-9 w-9 items-center justify-center rounded-l-full text-lg font-bold text-cyan-50 transition hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-cyan-200/60"
                                aria-label={"Decrease " + product.name + " quantity"}
                              >
                                -
                              </button>
                              <span className="min-w-8 text-center text-sm font-black tabular-nums text-white">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                disabled={
                                  !checkoutEnabled ||
                                  quantity >= STORE_MAX_PER_PRODUCT_QUANTITY ||
                                  cartCount >= STORE_MAX_CART_QUANTITY
                                }
                                onClick={() => changeQuantity(product.id, 1)}
                                className="flex h-9 w-9 items-center justify-center rounded-r-full text-lg font-bold text-cyan-50 transition hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-cyan-200/60 disabled:cursor-not-allowed disabled:text-slate-500"
                                aria-label={"Increase " + product.name + " quantity"}
                              >
                                +
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFromCart(product.id)}
                              className="text-xs font-bold text-cyan-100/85 underline decoration-cyan-200/50 underline-offset-4 transition hover:text-rose-200 focus:outline-none focus:ring-4 focus:ring-cyan-200/60"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                {(promoPacks > 0 || promoCode) && (
                  <div className="space-y-2 border-t border-white/20 pt-4">
                    <label htmlFor="reef-promo-code" className="block text-sm font-black text-white">
                      Reef Dive Pack promo code <span className="font-normal">(optional)</span>
                    </label>
                    <input
                      id="reef-promo-code"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="characters"
                      maxLength={64}
                      placeholder="XXXX-XXXX-XXXX-XXXX"
                      value={promoCode}
                      disabled={isCheckingOut}
                      aria-describedby="reef-promo-description"
                      onChange={(event) => {
                        setPromoCode(event.target.value);
                        setCheckoutError("");
                      }}
                      className="w-full rounded-lg border border-white/25 bg-slate-950/50 px-3 py-2 font-mono text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-300"
                    />
                    <p id="reef-promo-description" className="text-xs leading-5 text-cyan-100/85">
                      {promoPacks
                        ? `A valid printed code adds ${promoPacks} free Reef Dive Packs to this order. One code per order.`
                        : "Add a Starter Kit or an Expansion Deck to redeem your code."}
                    </p>
                  </div>
                )}

                {cartHasPreorders ? (
                  <div className="rounded-xl border border-amber-200/40 bg-amber-950/45 px-4 py-3 text-sm leading-6 text-amber-100">
                    <p className="font-black">Your order includes a pre-order</p>
                    <p className="mt-1">{preorderCampaign.message}</p>
                    <p className="mt-2 text-xs leading-5">
                      Items in this order ship together when the pre-order is ready.
                      Place a separate order for Dive Packs or accessories if you
                      would like them sooner.
                    </p>
                  </div>
                ) : (
                <fieldset className="space-y-2 border-t border-white/20 pt-4">
                  <legend className="text-sm font-black text-white">
                    Production speed
                  </legend>
                  {cartProductionChoices.map((option) => {
                    const selected = option.id === selectedProductionOption.id;
                    return (
                      <label
                        key={option.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition ${
                          selected
                            ? "border-cyan-200 bg-cyan-300/20"
                            : "border-white/20 bg-slate-950/25 hover:border-cyan-200/70 hover:bg-white/10"
                        }`}
                      >
                        <input
                          type="radio"
                          name="production-option"
                          value={option.id}
                          checked={selected}
                          disabled={isCheckingOut}
                          onChange={() => {
                            setCheckoutError("");
                            setSelectedProductionOptionId(option.id);
                          }}
                          className="mt-1 h-4 w-4 accent-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-200"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-3">
                            <span className="text-sm font-bold text-white">
                              {option.displayName}
                            </span>
                            <span className="shrink-0 text-sm font-black text-white">
                              {option.amountCents
                                ? `+${formatMoney(option.amountCents, currency)}`
                                : "Included"}
                            </span>
                          </span>
                          {option.description ? (
                            <span className="mt-1 block text-xs leading-5 text-cyan-100/85">
                              {option.description}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                  <p className="px-1 text-xs leading-5 text-cyan-100/85">
                    Production timing ends when a mailed order is handed to the
                    carrier or a pickup order is marked ready. It is not a
                    delivery estimate.
                  </p>
                  {expeditedProductionOption && !cartHasBinder ? (
                    <p className="rounded-lg border border-amber-200/40 bg-amber-950/45 px-3 py-2 text-xs font-semibold leading-5 text-amber-100">
                      Expedited production is limited to{" "}
                      {hasExpeditedDailyOrderLimit
                        ? `${normalizedExpeditedDailyOrderLimit} orders per SeaRealm production day`
                        : "a fixed number of orders per SeaRealm production day"}
                      {normalizedExpeditedTimeZone
                        ? ` (${normalizedExpeditedTimeZone})`
                        : ""}
                      {" "}and is subject to server-confirmed availability.
                      Selecting it does not reserve a rush slot; checkout
                      confirms the slot before opening payment.
                    </p>
                  ) : null}
                </fieldset>
                )}

                <fieldset className="space-y-2 border-t border-white/20 pt-4">
                  <legend className="text-sm font-black text-white">
                    Shipping or pickup
                  </legend>
                  {eligibleFulfillmentOptions.map((option) => {
                    const selected = option.id === selectedFulfillmentOption.id;
                    return (
                      <label
                        key={option.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition ${
                          selected
                            ? "border-cyan-200 bg-cyan-300/20"
                            : "border-white/20 bg-slate-950/25 hover:border-cyan-200/70 hover:bg-white/10"
                        }`}
                      >
                        <input
                          type="radio"
                          name="fulfillment-option"
                          value={option.id}
                          checked={selected}
                          disabled={isCheckingOut}
                          onChange={() => {
                            setCheckoutError("");
                            setSelectedFulfillmentOptionId(option.id);
                          }}
                          className="mt-1 h-4 w-4 accent-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-200"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-3">
                            <span className="text-sm font-bold text-white">
                              {option.displayName}
                            </span>
                            <span className="shrink-0 text-sm font-black text-white">
                              {option.amountCents
                                ? formatMoney(option.amountCents, currency)
                                : "Free"}
                            </span>
                          </span>
                          {option.fulfillmentMethod === "pickup" ? (
                            <span className="mt-1 block text-xs leading-5 text-cyan-100/85">
                              Free scheduled pickup in Elverson, PA. After your
                              order is built, we will email you to arrange a
                              pickup time. You do not choose a pickup time during
                              checkout.
                            </span>
                          ) : option.description ? (
                            <span className="mt-1 block text-xs leading-5 text-cyan-100/85">
                              {option.id === "priority-upgrade"
                                ? `Includes a ${formatMoney(STORE_PRIORITY_UPGRADE_CENTS, currency)} Priority upgrade. `
                                : "One flat rate for your whole order. "}
                              {option.description}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>

                <dl className="space-y-2 border-t border-white/20 pt-4 text-sm">
                  <div className="flex justify-between gap-4 text-cyan-100">
                    <dt>Subtotal</dt>
                    <dd className="font-bold text-white">
                      {formatMoney(subtotalCents, currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 text-cyan-100">
                    <dt>{cartHasPreorders ? "Pre-order fulfillment" : selectedProductionOption.displayName}</dt>
                    <dd className="font-bold text-white">
                      {normalizedProductionCents
                        ? formatMoney(normalizedProductionCents, currency)
                        : "Included"}
                    </dd>
                  </div>
                  {shippingRows.map(([label, amountCents]) => (
                    <div key={label} className="flex justify-between gap-4 text-cyan-100">
                      <dt>{label}</dt>
                      <dd className="font-bold text-white">
                        {amountCents ? formatMoney(amountCents, currency) : "Free"}
                      </dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-4 border-t border-white/20 pt-3 text-base">
                    <dt className="font-black text-white">
                      {automaticTaxEnabled ? "Estimated total" : "Total"}
                    </dt>
                    <dd className="font-black text-cyan-100">
                      {formatMoney(totalCents, currency)}
                    </dd>
                  </div>
                </dl>

                {automaticTaxEnabled ? (
                  <p className="text-xs leading-5 text-cyan-100/85">
                    Applicable tax is calculated in secure checkout.
                  </p>
                ) : null}

                {checkoutError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-200/40 bg-rose-950/60 px-3 py-2 text-sm font-semibold leading-5 text-rose-100"
                  >
                    {checkoutError}
                  </p>
                ) : null}

                <p className="rounded-xl border border-white/20 bg-slate-950/40 px-3 py-2 text-xs leading-5 text-cyan-100">
                  Need to change an order? Email{" "}
                  <a
                    href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
                    className="font-bold text-cyan-100 underline underline-offset-4"
                  >
                    {PUBLIC_SUPPORT_EMAIL}
                  </a>{" "}
                  within two hours to request cancellation. Unopened items may
                  be returned within 30 days after delivery or pickup; the{" "}
                  <Link
                    href="/terms#purchases"
                    className="font-bold text-cyan-100 underline underline-offset-4"
                  >
                    purchase terms
                  </Link>{" "}
                  explain return postage, exceptions, and problem-reporting
                  deadlines.
                </p>

                <p className="rounded-xl border border-cyan-200/30 bg-cyan-300/10 px-3 py-2 text-xs leading-5 text-cyan-100">
                  Stripe will collect the adult purchaser&apos;s payment,
                  contact, and billing details
                  {selectedFulfillmentOption.fulfillmentMethod === "shipping"
                    ? ", plus the delivery address"
                    : "; no delivery address is required for local pickup"}
                  . By
                  continuing, you agree to the{" "}
                  <Link
                    href="/terms#purchases"
                    className="font-bold text-cyan-100 underline underline-offset-4"
                  >
                    Terms of Use
                  </Link>{" "}
                  and acknowledge the{" "}
                  <Link
                    href="/privacy#collection"
                    className="font-bold text-cyan-100 underline underline-offset-4"
                  >
                    Privacy Policy
                  </Link>
                  .
                </p>

                <button
                  type="button"
                  disabled={!checkoutEnabled || isCheckingOut}
                  onClick={beginCheckout}
                  aria-busy={isCheckingOut}
                  className="inline-flex min-h-13 w-full items-center justify-center rounded-xl bg-[#f7c948] px-5 py-3.5 text-base font-black text-[#082f49] shadow-md transition hover:-translate-y-0.5 hover:bg-[#ffda68] focus:outline-none focus:ring-4 focus:ring-cyan-200/70 disabled:cursor-not-allowed disabled:bg-slate-900/60 disabled:text-slate-300 disabled:shadow-none"
                >
                  {isCheckingOut
                    ? "Opening secure checkout..."
                    : testCheckout
                      ? "Continue to test payment"
                      : checkoutEnabled
                        ? "Continue to payment"
                      : "Checkout preview only"}
                </button>
              </div>
            ) : (
              <div className="py-8 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-cyan-300/10 text-cyan-200">
                  <CartGlyph />
                </span>
                <h3 className="mt-4 font-bold text-white">
                  Your cart is empty
                </h3>
                <p className="mt-2 text-sm leading-6 text-cyan-100/85">
                  {checkoutEnabled
                    ? "Choose an available product to begin your order."
                    : "Browse the collection while final launch checks are completed."}
                </p>
              </div>
            )}

            <p className="mt-5 border-t border-white/15 pt-4 text-xs leading-5 text-cyan-100/85">
              Prices and availability shown here come from the current SeaRealm
              store catalog. {checkoutEnabled
                ? "The checkout service verifies them again before payment."
                : "Ordering will open after the final launch checks are complete."}
            </p>
          </div>
        </aside>
      </div>

      {shouldShowMobileCartDock({
        checkoutEnabled,
        cartReady,
        cartCount,
        isCartSummaryAhead,
      }) ? (
        <div
          className="fixed inset-x-0 bottom-0 z-40 border-t border-cyan-100/20 bg-slate-950/85 pt-3 shadow-[0_-12px_30px_rgba(6,47,70,0.16)] backdrop-blur lg:hidden"
          style={{
            paddingRight: "max(1rem, env(safe-area-inset-right))",
            paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
            paddingLeft: "max(1rem, env(safe-area-inset-left))",
          }}
        >
          <button
            type="button"
            onClick={viewCart}
            aria-controls="store-cart-summary"
            aria-label={`${cartCount === 1 ? "1 item" : `${cartCount} items`} in cart. View cart. Subtotal ${formatMoney(subtotalCents, currency)}.`}
            className="mx-auto flex min-h-14 w-full max-w-lg items-center justify-between gap-4 rounded-2xl bg-[#073d58] px-4 py-3 text-left text-white shadow-lg shadow-cyan-950/25 transition active:scale-[0.99] focus:outline-none focus:ring-4 focus:ring-cyan-300/70"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-cyan-100">
                <CartGlyph />
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-[#f7c948] px-1 text-[11px] font-black tabular-nums text-[#082f49]"
                >
                  {cartCount}
                </span>
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-black">View cart</span>
                <span className="block text-xs text-cyan-100">
                  {cartCount === 1 ? "1 item" : `${cartCount} items`}
                </span>
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-cyan-200">
                Subtotal
              </span>
              <span className="block text-base font-black text-white">
                {formatMoney(subtotalCents, currency)}
              </span>
            </span>
          </button>
        </div>
      ) : null}
    </main>
  );
}
