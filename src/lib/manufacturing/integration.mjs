import { createHash, timingSafeEqual } from "node:crypto";
import {
  createManufacturingManifest,
  preflightPrintAssets,
  verifyManifest,
  assertRequestMatchesManifest,
  productionItemsForPlan,
  validateOrderRequest,
  resolvePrintTemplates,
} from "./printPlan.mjs";
import {
  applyManufacturingEvent,
  createManufacturingState,
  normalizedPageReprint,
} from "./workflow.mjs";
import { validateBoosterPool } from "./boosters.mjs";
import { PROMO_ARTWORK, PROMO_INSERT_VERSION, validPromoAsset } from "./promoArtwork.mjs";
import { BOOSTER_PRODUCTS, fixedSheetAssets, fixedSheetLabel, FLYER_RECIPE_VERSION, FLYER_SOURCES, productPrintAssets } from "./recipes.mjs";
import { isFlyerSheet, printSidesForSheet } from "./sheetKinds.mjs";
import { validFixedSheetPositions, validFixedSheetOutputPositions } from "./sourceGeometry.mjs";
import {
  backgroundsForLayout,
  backgroundSide,
  hasPrintBackgrounds,
  validateBackgroundAsset,
} from "./backdrops.mjs";

export const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export const uuid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
export function authenticated(request, env, role) {
  const expected =
    role === "agent" ? env.MANUFACTURING_AGENT_TOKEN : env.STORE_ADMIN_TOKEN;
  const supplied =
    role === "agent"
      ? request.headers.get("authorization")?.replace(/^Bearer /, "")
      : request.headers.get("x-admin-token");
  if (!expected || !supplied || expected.length < 24) return false;
  const a = Buffer.from(expected),
    b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function mutationOriginAllowed(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
export function normalizedEvent(input, role) {
  if (
    !input ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0
  )
    throw new Error("A revision is required.");
  const event = {
    id: input.id,
    type: input.type,
    actor: role === "agent" ? "local-print-agent" : "staff",
    role,
    expectedRevision: input.expectedRevision,
  };
  for (const key of [
    "sheetId",
    "side",
    "holoId",
    "accessoryId",
    "productId",
    "reason",
  ])
    if (input[key] !== undefined)
      event[key] = String(input[key]).slice(0, key === "reason" ? 500 : 200);
  if (input.targets !== undefined) {
    if (role !== "operator") throw new Error("Only staff can authorize page reprints.");
    Object.assign(event, normalizedPageReprint(input));
  }
  return event;
}

const pageDeckNames = {
  "coral-garden": "Coral Garden", "blue-water": "Drop Off", "conditions": "Conditions",
  "darkness-shroud": "Darkness Shroud", "open-ocean-hunt": "Open Ocean",
  "murky-water": "Murky Water", "stinging-fortress": "Stinging Fortress", "disruption": "Disruption",
};
function pageDisplayLabel(assetId, fallback) {
  const match = /^sheet-(.+)-(\d+)$/.exec(assetId ?? "");
  return match && pageDeckNames[match[1]] ? `${pageDeckNames[match[1]]} \u00b7 Page ${match[2]}` : `Page ${fallback}`;
}

export function pageReprintBlockedReason(row, manifest, now = Date.now()) {
  if (!manifest || !row?.state) return "This job has not been prepared yet.";
  if (!["stock", "order"].includes(row.job_kind ?? "order")) return "This job cannot be reprinted here.";
  if (row.inventory_posted_at || Object.values(row.received_quantities ?? {}).some(q => Number(q) > 0)) return "This build has received stock. Adjust damaged stock and create a replacement build.";
  if (row.state.hold) return "Release the job hold before reprinting pages.";
  if (!row.print_requested_at) return "Send this job to printers before requesting reprints.";
  if (Date.parse(row.leased_until ?? "") > now) return "Wait for the print helper to finish this job before reprinting pages.";
  const statuses = Object.values(row.state.sheets ?? {}).flatMap(s => [s.fronts, s.backs]);
  if (manifest.jobKind !== "stock") statuses.push(row.state.ticket?.ticket);
  if (statuses.includes("submitting")) return "Review the interrupted print attempt before reprinting pages.";
  if (statuses.includes("queued")) return "Finish or resolve the current print queue before reprinting selected pages.";
  if (!["awaiting_operator", "complete"].includes(row.phase)) return "Finish or resolve this workshop job before reprinting selected pages.";
  return "";
}

export function productionPhase(state, leaseActive = false) {
  const statuses = [
    state.ticket?.ticket,
    ...Object.values(state.sheets).flatMap((s) => [s.fronts, s.backs]),
  ];
  if (statuses.includes("submitting")) return "active";
  if (state.hold) return "blocked";
  if (statuses.includes("queued")) return leaseActive ? "active" : "queued";
  if (statuses.includes("needs_review")) return "awaiting_operator";
  if (state.packed) return "complete";
  return "awaiting_operator";
}
// Release-scoped exclusions apply only to new Dive Pack draws. Keep the full
// catalog and artwork available for fixed decks, manual holo batches, and reprints.
export function releaseBoosterCatalog(release) {
  const catalog = release.catalog;
  if (release.excludedBoosterArtwork === undefined) return catalog;
  const excluded = release.excludedBoosterArtwork;
  const printings = new Map(catalog.map((card) => [card.printingId, card]));
  if (!Array.isArray(excluded) || new Set(excluded.map((item) => item?.printingId)).size !== excluded.length ||
      excluded.some((item) => {
        const card = printings.get(item?.printingId);
        return !/^(reef|deep|ocean)-\d{3}$/.test(item?.printingId ?? "") || !card ||
          item.cardId !== card.cardId || item.name !== card.name ||
          typeof item.reason !== "string" || !item.reason.trim() || item.reason.length > 500;
      }))
    throw new Error("Invalid booster-artwork exclusions. Review their printing IDs, card identities, and reasons.");
  const ids = new Set(excluded.map((item) => item.printingId));
  return catalog.filter((card) => !ids.has(card.printingId));
}

export function requireOrderArtwork(items, release) {
  const ids = new Set(), catalog = releaseBoosterCatalog(release);
  for (const item of items) {
    const set = BOOSTER_PRODUCTS[item.productId];
    if (set)
      for (const card of catalog.filter((c) => c.set === set))
        ids.add(card.printingId);
    else for (const id of productPrintAssets(item.productId, release.flyerVersion)) ids.add(id);
  }
  if (ids.size) {
    ids.add("standard-back-sheet");
    if (hasPrintBackgrounds(release.printTemplates?.version)) {
      resolvePrintTemplates(release.printTemplates);
      for (const [side, background] of Object.entries(backgroundsForLayout(release.printTemplates.version))) {
        ids.add(background.assetId);
        validateBackgroundAsset(release.assets?.[background.assetId], side, release.printTemplates.version);
      }
    }
  }
  const missing = [...ids].filter((id) => !release.assets?.[id]);
  if (missing.length)
    throw new Error(
      `Artwork is incomplete for this order: ${missing.slice(0, 8).map(fixedSheetLabel).join(", ")}. ${items.some((item) => BOOSTER_PRODUCTS[item.productId]) ? "No booster draw was created." : "No print sheets were prepared."} Publish the required artwork and retry preparation.`,
    );
}
export function assetKey(asset) {
  if (!/^[a-f0-9]{64}$/.test(asset?.sha256 ?? ""))
    throw new Error("Invalid private artwork checksum.");
  return `manufacturing/sha256/${asset.sha256}.png`;
}
export function pngDimensions(bytes) {
  const b = Buffer.from(bytes);
  if (
    b.length < 33 ||
    b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    b.subarray(12, 16).toString() !== "IHDR"
  )
    throw new Error("A PNG export is required.");
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
export function validateRelease(release) {
  if (
    !/^[A-Za-z0-9._-]{1,100}$/.test(release?.releaseId ?? "") ||
    !release.figmaVersion ||
    !Array.isArray(release.catalog)
  )
    throw new Error("A versioned artwork release and catalog are required.");
  const boosterCatalog = releaseBoosterCatalog(release);
  if ((release.promoInsertVersion !== undefined || release.assets?.[PROMO_ARTWORK.id]) &&
      (!["reef-dive-promo-v1", "reef-dive-promo-v2", PROMO_INSERT_VERSION].includes(release.promoInsertVersion) ||
       !validPromoAsset(release.assets?.[PROMO_ARTWORK.id]) ||
       release.printTemplates?.fronts?.nodeId !== "4311:139557"))
    throw new Error("The promo release requires the native promo artwork and the Epson front template.");
  if (release.flyerVersion !== undefined && release.flyerVersion !== FLYER_RECIPE_VERSION)
    throw new Error("Unsupported Starter Kit flyer recipe.");
  if (release.flyerVersion === FLYER_RECIPE_VERSION && FLYER_SOURCES.some(source => !release.assets?.[source.id]))
    throw new Error("The Starter Kit flyer release requires both complete flyers.");
  for (const set of ["reef", "deep", "ocean"])
    validateBoosterPool(boosterCatalog, set);
  if (release.printTemplates !== undefined)
    resolvePrintTemplates(release.printTemplates);
  if (hasPrintBackgrounds(release.printTemplates?.version))
    for (const [side, background] of Object.entries(backgroundsForLayout(release.printTemplates.version)))
      validateBackgroundAsset(release.assets?.[background.assetId], side, release.printTemplates.version);
  for (const [id, asset] of Object.entries(release.assets ?? {})) {
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id) || asset.path !== assetKey(asset))
      throw new Error("Invalid private asset entry.");
    if (!validFixedSheetOutputPositions(asset, id))
      throw new Error(`Missing or invalid fixed-sheet output positions: ${id}`);
    const side = backgroundSide(id, release.printTemplates?.version);
    if (side) {
      if (!hasPrintBackgrounds(release.printTemplates?.version))
        throw new Error("A private background requires matching versioned print templates.");
      if (backgroundsForLayout(release.printTemplates.version)[side]?.assetId !== id)
        throw new Error("A private background requires its matching versioned asset identity.");
      validateBackgroundAsset(asset, side, release.printTemplates.version);
    } else if (FLYER_SOURCES.some(source => source.id === id)) {
      const source = FLYER_SOURCES.find(source => source.id === id);
      if (release.flyerVersion !== FLYER_RECIPE_VERSION || asset.kind !== "flyer" ||
          asset.nodeId !== source.nodeId || asset.width !== 2550 || asset.height !== 3300 ||
          asset.positions !== undefined || asset.sourceGeometry !== undefined || asset.outputPositions !== undefined)
        throw new Error(`Incorrect native Letter flyer: ${id}`);
    } else if (id === "standard-back-sheet" || id.startsWith("sheet-")) {
      if (asset.width !== 2550 || asset.height !== 3300)
        throw new Error(`Incorrect Letter sheet dimensions: ${id}`);
      if (
        id.startsWith("sheet-") &&
        !validFixedSheetPositions(asset.positions, id)
      )
        throw new Error(`Missing or invalid Figma card positions: ${id}`);
    } else if (
      asset.width < 720 ||
      asset.height < 1008 ||
      asset.width > 3000 ||
      asset.height > 4200 ||
      Math.abs(asset.width / asset.height - 5 / 7) > 0.003
    )
      throw new Error(`Incorrect card dimensions: ${id}`);
  }
  return release;
}

// Barcode strings preserve leading zeros and case. Scanner Enter is handled by
// the receiving form, never folded into a product code.
export function validatedBarcode(value) {
  if (typeof value !== "string" || !/^[\x21-\x7e][\x20-\x7e]{0,127}$/.test(value) || value.trim() !== value)
    throw new Error("Scan or enter a barcode using 1 to 128 printable characters.");
  return value;
}
export function validatedReceiptItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 100)
    throw new Error("Scan at least one packaged product.");
  const seen = new Set();
  let total = 0;
  const normalized = items.map((item) => {
    const barcode = validatedBarcode(item?.barcode);
    if (seen.has(barcode) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100)
      throw new Error("Use one positive count per barcode, up to 100 products per receipt.");
    seen.add(barcode);
    total += item.quantity;
    return { barcode, quantity: item.quantity };
  });
  if (total > 100) throw new Error("Receive at most 100 products at a time.");
  return normalized.sort((a, b) => a.barcode < b.barcode ? -1 : a.barcode > b.barcode ? 1 : 0);
}

export function manufacturingService(db) {
  async function result(query) {
    let data, error;
    try { ({ data, error } = await query); }
    catch {
      // A read failure during an event retry cannot prove that an earlier
      // commit failed. Keep every unknown transport outcome retryable.
      const failure = new Error("Manufacturing storage could not be reached. Retry the same request.");
      failure.status = 503;
      throw failure;
    }
    if (error) {
      const failure = new Error(
        error.code === "P0001"
          ? error.message
          : "Manufacturing storage rejected the request. Reload and check the migration or agent lease.",
      );
      failure.status = error.code === "P0001" ? 409 : 503;
      throw failure;
    }
    return data;
  }
  const rpc = (name, args) => result(db.rpc(`manufacturing_${name}`, args));
  const row = (orderId) =>
    result(
      db
        .from("manufacturing_orders")
        .select("*")
        .eq("order_id", orderId)
        .single(),
    );
  const customerOrder = (orderId) =>
    result(
      db
        .from("store_orders")
        .select(
          "id,order_number,payment_status,payment_livemode,fulfillment_status,fulfillment_method,pickup_location,production_due_date,production_option_name,tracking_number,tracking_url,customer_email,store_order_items(product_id,product_name,quantity)",
        )
        .eq("id", orderId)
        .single(),
    );
  async function order(orderId, job) {
    const r = job ?? (await row(orderId));
    if (r.job_kind !== "stock") return customerOrder(orderId);
    const products = await result(
      db.from("manufacturing_stock").select("product_id,product_name"),
    );
    return {
      id: r.order_id,
      order_number: r.display_number,
      payment_status: "stock build",
      payment_livemode: true,
      fulfillment_status: r.phase,
      fulfillment_method: "inventory",
      production_due_date: null,
      store_order_items: r.stock_request.map((i) => ({
        product_id: i.productId,
        product_name:
          products.find((p) => p.product_id === i.productId)?.product_name ??
          i.productId,
        quantity: i.quantity,
      })),
    };
  }
  async function release(id) {
    const r = await result(
      db
        .from("manufacturing_releases")
        .select("manifest_text")
        .eq("id", id)
        .single(),
    );
    return validateRelease(JSON.parse(r.manifest_text));
  }
  function unpack(r) {
    return {
      ...r,
      manifest: r.manifest_text
        ? verifyManifest(JSON.parse(r.manifest_text))
        : null,
      manifest_text: undefined,
    };
  }
  async function claim(token, allowTest = false) {
    let r = await rpc("claim", { p_token: token, p_allow_test: allowTest });
    if (!r) return null;
    try {
      const o = await order(r.order_id, r);
      const art = r.release_id
        ? await release(r.release_id)
        : { releaseId: "stock-only", catalog: [], assets: {} };
      const request = validateOrderRequest({
        orderId: o.id, orderNumber: o.order_number,
        items: o.store_order_items.map(item => ({ productId: item.product_id, quantity: item.quantity })),
      });
      if (!r.manifest_text) {
        requireOrderArtwork(productionItemsForPlan(request.items, r.inventory_plan), art);
        const manifest = createManufacturingManifest({
          request,
          catalog: releaseBoosterCatalog(art),
          artworkRelease: art.releaseId,
          printTemplates: art.printTemplates,
          flyerVersion: art.flyerVersion,
          inventoryPlan: r.inventory_plan ?? undefined,
          jobKind: r.job_kind ?? "order",
        });
        r = await rpc("save_manifest", {
          p_order: o.id,
          p_token: token,
          p_manifest: JSON.stringify(manifest),
          p_state: createManufacturingState(manifest),
        });
      }
      const unpacked = unpack(r);
      assertRequestMatchesManifest(request, unpacked.manifest);
      const check = preflightPrintAssets(unpacked.manifest, art);
      if (!check.ready)
        throw new Error(
          `Private artwork incomplete: ${check.errors.slice(0, 5).join("; ")}`,
        );
      // No buyer email or address is required on a workshop PC.
      const { customer_email, ...ticketOrder } = o;
      return { ...unpacked, order: ticketOrder, release: art };
    } catch (error) {
      await rpc("block", {
        p_order: r.order_id,
        p_token: token,
        p_issue: String(error.message).slice(0, 500),
      });
      return { blocked: true, orderId: r.order_id, issue: error.message };
    }
  }
  async function event(orderId, input, role, token = null) {
    // Retain the original event identity and revision even when unrelated staff
    // progress races a printer acknowledgement. Retries must have one fingerprint.
    const e = normalizedEvent(input, role);
    const progressEvents = new Set([
      "confirm_printed", "glued", "cut", "holo_applied", "holo_pulled",
      "accessory_picked", "stock_picked",
    ]);
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await row(orderId);
      if (!r.manifest_text)
        throw new Error("The order has not been prepared yet.");
      const manifest = verifyManifest(JSON.parse(r.manifest_text));
      const replay = r.state.events.some(entry => entry.id === e.id);
      if (!replay && role === "operator" && e.type === "reprint" &&
          Date.parse(r.leased_until ?? "") > Date.now())
        throw new Error("Wait for the print helper to finish this job before reprinting pages.");
      if (!replay && e.targets) {
        const reason = pageReprintBlockedReason(r, manifest);
        if (reason) throw new Error(reason);
      }
      if (!replay && r.inventory_posted_at && e.type === "reprint" && e.side !== "ticket")
        throw new Error(
          "This build was received into stock. Adjust damaged stock and create a replacement build.",
        );
      if (
        role === "operator" &&
        e.type === "submission_uncertain" &&
        new Date(r.leased_until) > new Date()
      )
        throw new Error(
          "The print agent is still active. Wait for its lease to expire before reviewing an interrupted attempt.",
        );
      let currentRevision = e.expectedRevision;
      const interveningCount = r.state.revision - e.expectedRevision;
      const intervening = Array.isArray(r.state.events) && interveningCount > 0
        ? r.state.events.slice(-interveningCount) : [];
      if (
        role === "agent" &&
        ["submission_started", "submission_succeeded", "submission_uncertain"].includes(e.type) &&
        interveningCount > 0 && intervening.length === interveningCount &&
        intervening.every((entry, index) =>
          (entry?.appliedRevision ?? entry?.expectedRevision + 1) === e.expectedRevision + index + 1 &&
          entry?.role === "operator" && progressEvents.has(entry.type) &&
          !(entry.type === "confirm_printed" && entry.sheetId === e.sheetId && entry.side === e.side))
      ) currentRevision = r.state.revision;
      // Receipts can advance the revision without recording an event. Only a
      // complete contiguous suffix proves which changes occurred after this request.
      // Target-state, hold and idempotency checks still run against the latest
      // state. A reprint, another agent, or an uncertain attempt is never rebased.
      const next = applyManufacturingEvent(r.state, manifest, e, { currentRevision });
      if (next === r.state) return unpack(r);
      try {
        return unpack(
          await rpc("commit", {
            p_order: orderId,
            p_token: token,
            p_expected: r.revision,
            p_state: next,
            p_event: e,
            p_phase: productionPhase(
              next,
              Boolean(r.lease_token && new Date(r.leased_until) > new Date()),
            ),
          }),
        );
      } catch (error) {
        // A rejected transport may occur after commit. Preserve the request ID.
        if (error.status !== 409) error.status = 503;
        // Retry only a known compare-and-swap conflict, not a lease failure or
        // unknown acknowledgement. Physical printing is outside this operation.
        if (role !== "agent" || attempt === 2 || error.status !== 409 || error.message !== "Revision conflict")
          throw error;
      }
    }
  }
  return {
    rpc,
    row,
    order,
    release,
    claim,
    event,
    unpack,
    async sendToPrinters(id) {
      if (!uuid(id)) throw new Error("Invalid order ID.");
      return unpack(await rpc("send_to_printers", { p_order: id }));
    },
    async inventory() {
      const [stock, jobs, movements, barcodes] = await Promise.all([
        result(
          db.from("manufacturing_stock").select("*").order("product_name"),
        ),
        result(
          db
            .from("manufacturing_orders")
            .select("stock_request,received_quantities,phase")
            .eq("job_kind", "stock")
            .is("inventory_posted_at", null),
        ),
        result(
          db
            .from("manufacturing_stock_movements")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(50),
        ),
        result(db.from("manufacturing_product_barcodes").select("barcode,product_id").order("barcode")),
      ]);
      return {
        stock: stock.map((s) => ({
          ...s,
          available: s.on_hand - s.reserved,
          planned: jobs.reduce(
            (sum, j) =>
              sum +
              Math.max(0, (j.stock_request.find((i) => i.productId === s.product_id)
                ?.quantity ?? 0) - (j.received_quantities?.[s.product_id] ?? 0)),
            0,
          ),
        })),
        movements,
        barcodes,
      };
    },
    async setProductBarcode(barcode, productId) {
      const normalized = validatedBarcode(barcode);
      if (typeof productId !== "string" || !/^[a-z0-9-]{1,100}$/.test(productId))
        throw new Error("Choose a finished product for this barcode.");
      return rpc("set_product_barcode", { p_barcode: normalized, p_product: productId });
    },
    async receiveStock(id, orderId, items, qualityConfirmed) {
      let normalized;
      try {
        if (!uuid(id) || !uuid(orderId)) throw new Error("A receiving request and stock build ID are required.");
        if (qualityConfirmed !== true) throw new Error("Confirm these products are packaged and quality checked.");
        normalized = validatedReceiptItems(items);
      } catch (error) {
        error.status = 422;
        throw error;
      }
      try {
        return await rpc("receive_stock", {
          p_id: id, p_order: orderId, p_items: normalized, p_quality_confirmed: true,
        });
      } catch (error) {
        // A transport failure may arrive after the transaction committed. The
        // browser must keep this exact receipt ID until the outcome is known.
        if (error.status !== 409) error.status = 503;
        throw error;
      }
    },
    async createStock(id, items) {
      if (!uuid(id)) throw new Error("A stock build ID is required.");
      const request = validateOrderRequest({
        orderId: id,
        orderNumber: "STOCK",
        items,
      });
      return unpack(
        await rpc("create_stock_job", { p_id: id, p_items: request.items }),
      );
    },
    async adjustStock(id, productId, quantity, reason) {
      if (
        !uuid(id) ||
        !Number.isSafeInteger(quantity) ||
        quantity === 0 ||
        Math.abs(quantity) > 10000 ||
        typeof reason !== "string" ||
        !reason.trim() ||
        reason.length > 500
      )
        throw new Error("Enter a quantity change and a reason.");
      return rpc("adjust_stock", {
        p_id: id,
        p_product: productId,
        p_quantity: quantity,
        p_reason: reason.trim(),
      });
    },
    async list() {
      return result(
        db
          .from("manufacturing_orders")
          .select(
            "order_id,job_kind,display_number,inventory_plan,inventory_posted_at,received_quantities,print_requested_at,phase,revision,issue,release_id,created_at,updated_at,store_orders(order_number,payment_status,fulfillment_status,production_due_date,payment_livemode)",
          )
          .order("created_at", { ascending: false })
          .limit(100),
      );
    },
    async productPages(productId) {
      if (typeof productId !== "string" || fixedSheetAssets(productId).length < 2) {
        const error = new Error("Choose a product with multiple print pages."); error.status = 400; throw error;
      }
      // Bound the response and explain the window to the UI. Only prepared jobs
      // are useful; no release, manifest or booster contents are created here.
      const rows = await result(db.from("manufacturing_orders")
        .select("order_id,job_kind,display_number,created_at,phase,revision,release_id,manifest_text,state,print_requested_at,leased_until,inventory_posted_at,received_quantities")
        .not("manifest_text", "is", null).order("created_at", { ascending: false }).limit(100));
      const jobs = [];
      for (const r of rows) {
        const manifest = verifyManifest(JSON.parse(r.manifest_text));
        const pages = manifest.sheets.filter(sheet => sheet.productId === productId).map((sheet, index) => ({
          sheetId: sheet.sheetId, label: pageDisplayLabel(sheet.fronts.assetId, index + 1),
          ...(isFlyerSheet(sheet) ? { kind: "flyer" } : {}), sides: printSidesForSheet(sheet),
          unit: sheet.unit ?? 1, frontsStatus: r.state?.sheets?.[sheet.sheetId]?.fronts ?? "unknown",
          backsStatus: r.state?.sheets?.[sheet.sheetId]?.backs ?? "unknown",
        }));
        if (!pages.length) continue;
        jobs.push({ orderId: r.order_id, displayNumber: r.display_number || manifest.order.orderNumber,
          createdAt: r.created_at, phase: r.phase, revision: r.revision, releaseId: r.release_id,
          manifestHash: manifest.manifestHash, printRequestedAt: r.print_requested_at, leasedUntil: r.leased_until,
          hold: Boolean(r.state?.hold), received: Boolean(r.inventory_posted_at || Object.values(r.received_quantities ?? {}).some(q => Number(q) > 0)),
          reprintBlockedReason: pageReprintBlockedReason(r, manifest), pages });
      }
      return { productId, jobs, historyLimit: 100 };
    },
    async detail(id) {
      const [r, o, notifications] = await Promise.all([
        row(id),
        order(id),
        result(
          db
            .from("manufacturing_notifications")
            .select("milestone,status,created_at,first_attempt_at,sent_at")
            .eq("order_id", id)
            .order("created_at"),
        ),
      ]);
      const { customer_email, ...safeOrder } = o;
      return { ...unpack(r), order: safeOrder, notifications };
    },
  };
}
export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
