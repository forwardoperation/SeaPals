// Local-only QA fixture. Never contacts a printer, buyer, or production database.
import http from "node:http";
import { connect } from "node:net";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildPrintingCatalog, contentHash } from "../../src/lib/manufacturing/boosters.mjs";
import {
  createManufacturingManifest,
  PRINT_LAYOUT,
  BACK_TEMPLATE,
} from "../../src/lib/manufacturing/printPlan.mjs";
import {
  createManufacturingState,
  applyManufacturingEvent,
} from "../../src/lib/manufacturing/workflow.mjs";
import {
  normalizedEvent,
  productionPhase,
  validatedBarcode,
  validatedReceiptItems,
  validatedStockItems,
} from "../../src/lib/manufacturing/integration.mjs";
import { renderTicket } from "./render.mjs";
import { PRIVATE_ROOT, REPO_ROOT, atomicJson } from "./orders.mjs";

import { printSidesForSheet } from "../../src/lib/manufacturing/sheetKinds.mjs";
import { FLYER_RECIPE_VERSION } from "../../src/lib/manufacturing/recipes.mjs";
import { parseQueueQuery, QUEUE_PAGE_SIZE } from "../../src/lib/manufacturing/queue.mjs";
import { OFFLINE_PREVIEW_ORIGIN, OFFLINE_PREVIEW_PORT, OFFLINE_PREVIEW_TOKEN } from "../../src/lib/manufacturing/stationSession.mjs";
import { storeProductDefinitions, storePreparedProductIds } from "../../src/data/store/products.js";
import { hasProductPrintPages, savedProductRun, pageReprintBlockedReason } from "../../src/lib/manufacturing/reprintPages.mjs";

const orderId = "10000000-0000-4000-8000-000000000001";
const productNames = new Map(storeProductDefinitions.map(product => [product.id, product.name]));
export async function previewFixture({
  id = orderId,
  items = [{ productId: "deep-dive-pack", quantity: 1 }],
  inventoryPlan,
  jobKind = "order",
  orderNumber,
  awaitingSend = false,
  capturePreparationError = false,
  printTemplates,
  flyerVersion,
} = {}) {
  const displayNumber = orderNumber ?? (jobKind === "stock" ? `STOCK-DEMO-${id.slice(0, 8)}` : "DEMO-1001");
  const job = {
    order_id: id, job_kind: jobKind, display_number: displayNumber,
    stock_request: jobKind === "stock" ? items : null,
    received_quantities: {}, created_at: new Date().toISOString(), inventory_plan: inventoryPlan,
    print_requested_at: awaitingSend ? null : new Date().toISOString(),
    manifest: null, state: null, revision: 0, phase: "queued", release_id: "preview-only",
    order: {
      id, order_number: displayNumber,
      payment_status: jobKind === "stock" ? "stock build" : "paid",
      payment_livemode: jobKind === "stock",
      fulfillment_method: jobKind === "stock" ? "inventory" : "shipping",
      fulfillment_status: "unfulfilled",
      production_due_date: jobKind === "stock" ? null : "2026-10-12",
      production_option_name: "Standard production",
      store_order_items: items.map(item => ({
        product_id: item.productId,
        product_name: productNames.get(item.productId) ?? item.productId.replaceAll("-", " "),
        quantity: item.quantity,
      })),
    },
  };
  if (awaitingSend) return job;
  const load = async (name) =>
    JSON.parse(await readFile(path.join(REPO_ROOT, "src/data", name), "utf8"));
  const catalog = buildPrintingCatalog(
    await load("gallery-set-list.json"),
    await load("gallery-images.json"),
  );
  let manifest;
  try {
    manifest = createManufacturingManifest({
      request: { orderId: id, orderNumber: displayNumber, items }, catalog,
      artworkRelease: "preview-only", printTemplates, flyerVersion,
      randomIndex: () => 0, inventoryPlan, jobKind,
    });
  } catch (error) {
    if (!capturePreparationError) throw error;
    return { ...job, phase: "blocked", issue: error.message };
  }
  const state = createManufacturingState(manifest);
  // Seed a simulated printer receipt for each side. Building the sample event
  // log directly keeps large kiosk orders linear in their printed page count.
  for (const target of [
    ...(manifest.jobKind === "stock" ? [] : [{ sheetId: "work-ticket", side: "ticket" }]),
    ...manifest.sheets.flatMap((s) =>
      printSidesForSheet(s).map((side) => ({ sheetId: s.sheetId, side })),
    ),
  ]) {
    for (const type of ["submission_started", "submission_succeeded"]) {
      const event = normalizedEvent({ id: crypto.randomUUID(), type, expectedRevision: state.revision, ...target }, "agent");
      state.revision++;
      state.events.push({ ...event, fingerprint: contentHash(event), appliedRevision: state.revision, recordedAt: new Date().toISOString() });
    }
    const sheet = target.side === "ticket" ? state.ticket : state.sheets[target.sheetId];
    sheet[target.side] = "submitted";
  }
  return { ...job, manifest, state, revision: state.revision, phase: "awaiting_operator" };
}
export function approvePreviewJob(detail) {
  if (detail.print_requested_at) return detail;
  if (detail.phase === "blocked" || detail.state?.hold)
    throw new Error("Resolve the job hold before sending to printers");
  if (
    detail.phase === "complete" ||
    detail.state?.packed ||
    detail.inventory_posted_at ||
    detail.inventory_consumed_at
  )
    throw new Error("This job is already complete");
  if (
    detail.inventory_released_at ||
    (detail.job_kind !== "stock" &&
      (detail.order.payment_status !== "paid" ||
        !["unfulfilled", "in_production", "packing"].includes(
          detail.order.fulfillment_status,
        )))
  )
    throw new Error("This order is not eligible for manufacturing");
  detail.print_requested_at = new Date().toISOString();
  return detail;
}
export async function previewStockRequest(jobs, payload) {
  const items = validatedStockItems(payload.id, payload.items);
  const id = payload.id.toLowerCase();
  const send = payload.action === "build_and_send_stock";
  if (!jobs.has(id)) {
    const job = await previewFixture({
      id, items, jobKind: "stock", awaitingSend: !send, flyerVersion: FLYER_RECIPE_VERSION, capturePreparationError: send,
    });
    // Another request may have inserted this ID while fixture artwork loaded.
    if (!jobs.has(id)) jobs.set(id, job);
  }
  const job = jobs.get(id);
  if (job.job_kind !== "stock" || JSON.stringify(validatedStockItems(id, job.stock_request)) !== JSON.stringify(items))
    throw new Error("Job ID reused with different contents");
  if (!send) return job;
  const { order_id, display_number, print_requested_at } = approvePreviewJob(job);
  return { order_id, display_number, print_requested_at };
}
async function calibration(file) {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica);
  for (const side of ["EPSON FRONT", "CANON BACK"]) {
    const p = doc.addPage([612, 792]);
    p.drawText(`SEA REALM / ${side} ALIGNMENT`, {
      x: 38,
      y: 772,
      size: 11,
      font,
    });
    p.drawText(
      "Letter / Actual size / Simplex / Measure the 1-inch square before gluing",
      { x: 38, y: 16, size: 8, font },
    );
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) {
        const position = (side === "CANON BACK" ? BACK_TEMPLATE : PRINT_LAYOUT).positions[row * 3 + col];
        const x = position.x * 0.24,
          y = 792 - (position.y + position.height) * 0.24;
        p.drawRectangle({
          x,
          y,
          width: position.width * 0.24,
          height: position.height * 0.24,
          borderColor: rgb(0, 0, 0),
          borderWidth: 0.5,
        });
        p.drawText(
          `${row + 1}:${col + 1} / ${side}`,
          {
            x: x + 10,
            y: y + 12,
            size: 9,
            font,
          },
        );
        if (row === 1 && col === 1) {
          p.drawRectangle({
            x: x + 50,
            y: y + 85,
            width: 72,
            height: 72,
            borderColor: rgb(0, 0, 0),
            borderWidth: 0.5,
          });
          p.drawText("1 inch square", { x: x + 53, y: y + 70, size: 8, font });
        }
      }
  }
  await writeFile(file, await doc.save(), { flush: true });
}
async function main() {
  let detail = await previewFixture({
    items: [{ productId: "deep-dive-pack", quantity: 5 }],
    inventoryPlan: [
      { productId: "deep-dive-pack", quantity: 5, fromStock: 3, toMake: 2 },
    ],
    awaitingSend: true,
  });
  const stockBuild = await previewFixture({
      id: "20000000-0000-4000-8000-000000000002",
      items: [{ productId: "reef-dive-pack", quantity: 8 }],
      jobKind: "stock",
      awaitingSend: false,
    }),
    preparedJob = await previewFixture({
      id: "30000000-0000-4000-8000-000000000003",
      orderNumber: "DEMO-1002",
      items: [{ productId: "oceanic-dive-pack", quantity: 9 }],
    });
  const reviewSheetId = preparedJob.manifest.sheets[0].sheetId;
  const sampleRun = await previewFixture({
    id: "50000000-0000-4000-8000-000000000005", orderNumber: "DEMO-1010",
    items: storePreparedProductIds.filter(id => hasProductPrintPages(id) &&
      !["reef-dive-pack", "oceanic-dive-pack"].includes(id)).map(productId => ({ productId, quantity: 1 })),
    flyerVersion: FLYER_RECIPE_VERSION,
  });
  const gallery = JSON.parse(await readFile(path.join(REPO_ROOT, "src/data/gallery-images.json"), "utf8"));
  const galleryImage = new Map(gallery.cards.map(card => [card.cardId, card.src]));
  preparedJob.state.sheets[reviewSheetId].fronts = "needs_review";
  preparedJob.issue = "Inspect the Epson output after a paper jam.";
  const previewPrinters = () => [
    { printerName: "Epson · Preview", roles: ["fronts"], status: "ready", issue: null,
      observedAt: new Date().toISOString(), inkStatus: "reported",
      supplies: [{ name: "Cyan", percent: 64 }, { name: "Magenta", percent: 52 }, { name: "Yellow", percent: 68 }, { name: "Black", percent: 83 }] },
    { printerName: "Canon · Preview", roles: ["backs", "ticket"], status: "ready", issue: null,
      observedAt: new Date(Date.now() - 7 * 60000).toISOString(), inkStatus: "unknown", supplies: [] },
  ];
  const jobs = new Map(
      [detail, stockBuild, preparedJob, sampleRun].map((job) => [job.order_id, job]),
    ),
    operations = new Set(),
    movements = [];
  for (let index = 3; index <= 8; index++) {
    const job = structuredClone(detail);
    job.order_id = job.order.id = `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
    job.display_number = job.order.order_number = `DEMO-100${index}`;
    if (index === 6) {
      job.phase = "blocked";
      job.print_requested_at = new Date().toISOString();
      job.issue = "Printer tray was empty. Load the tray to resume.";
    }
    jobs.set(job.order_id, job);
  }
  const barcodes = [{barcode:"DEMO-REEF", product_id:"reef-dive-pack"}];
  const receipts = new Map();
  const stock = storeProductDefinitions
    .filter((p) => storePreparedProductIds.includes(p.id))
    .map((p) => ({
      product_id: p.id,
      product_name: p.name,
      on_hand: p.id === "deep-dive-pack" ? 3 : 0,
      reserved: p.id === "deep-dive-pack" ? 3 : 0,
    }));
  function record(productId, hand, reserved, reason) {
    const s = stock.find((s) => s.product_id === productId);
    s.on_hand += hand;
    s.reserved += reserved;
    movements.unshift({
      id: crypto.randomUUID(),
      product_id: productId,
      on_hand_delta: hand,
      reserved_delta: reserved,
      reason,
      created_at: new Date().toISOString(),
    });
  }
  const dir = path.join(PRIVATE_ROOT, "preview");
  await mkdir(dir, { recursive: true });
  await renderTicket({
    manifest: preparedJob.manifest,
    order: preparedJob.order,
    siteOrigin: "https://searealm.com",
    file: path.join(dir, "work-ticket.pdf"),
  });
  await calibration(path.join(dir, "alignment-check.pdf"));
  await atomicJson(path.join(dir, "fixture.json"), detail);
  console.log(`Preview PDFs: ${dir}`);
  if (!process.argv.includes("--serve")) return;
  const upstream = "http://127.0.0.1:3127";
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, OFFLINE_PREVIEW_ORIGIN);
      if (req.method === "GET" && url.pathname === "/api/admin/manufacturing/promo-alerts") {
        res.writeHead(req.headers["x-admin-token"] === OFFLINE_PREVIEW_TOKEN ? 200 : 401, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ jobs: [], total: 0, page: 1, pageSize: 5 }));
        return;
      }
      if (["/api/admin/manufacturing", "/api/admin/manufacturing/preview"].includes(url.pathname)) {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        if (req.headers["x-admin-token"] !== OFFLINE_PREVIEW_TOKEN) {
          res.writeHead(401);
          res.end(
            JSON.stringify({
              error: "Open the offline print station to start a demo session.",
            }),
          );
          return;
        }
        if (url.pathname.endsWith("/preview")) {
          const job = jobs.get(url.searchParams.get("orderId")), side = url.searchParams.get("side");
          const sheet = job?.manifest?.sheets.find(entry => entry.sheetId === url.searchParams.get("sheetId"));
          if (req.method !== "GET" || !sheet || !printSidesForSheet(sheet).includes(side) || url.searchParams.has("assetId")) {
            res.writeHead(404); res.end(JSON.stringify({ error: "This demo has no such saved page." })); return;
          }
          const pack = sheet.packId && job.manifest.packs.find(p => p.packId === sheet.packId);
          const cells = sheet.kind === "flyer" ? [{ label: "Single-sided flyer" }] :
            side === "fronts" && pack ? pack.cards.map(card => ({
              label: card.requiresHoloSticker ? `Pull ${card.name}` : card.name,
              image: card.requiresHoloSticker ? null : galleryImage.get(card.cardId),
            })) : job.manifest.layout.positions.map((_, index) => ({ label: side === "backs" ? "Back" : `Card ${index + 1}` }));
          res.end(JSON.stringify({ plan: { demoLayout: cells } })); return;
        }
        if (req.method === "POST") {
          let text = "";
          for await (const chunk of req) {
            text += chunk;
            if (text.length > 256000) throw new Error("Too large");
          }
          const payload = JSON.parse(text);
          if (payload.action === "set_product_barcode") {
            const barcode = validatedBarcode(payload.barcode);
            if (!stock.some(s=>s.product_id===payload.productId)) throw new Error("Unknown product");
            const prior=barcodes.find(b=>b.barcode===barcode);
            if(prior && prior.product_id!==payload.productId) throw new Error("Barcode already belongs to another product");
            if(!prior) barcodes.push({barcode,product_id:payload.productId});
            res.end(JSON.stringify({recorded:true})); return;
          }
          if (payload.action === "receive_stock") {
            const items=validatedReceiptItems(payload.items);
            const fingerprint=JSON.stringify({orderId:payload.orderId,items,qualityConfirmed:payload.qualityConfirmed});
            const prior=receipts.get(payload.id);
            if(prior) {
              if(prior!==fingerprint) throw new Error("Receipt ID reused with different contents");
              res.end(JSON.stringify({recorded:true,duplicate:true}));return;
            }
            const job=jobs.get(payload.orderId);
            if(!payload.qualityConfirmed || job?.job_kind!=="stock" || !job.manifest || !job.print_requested_at || job.state?.hold || job.inventory_posted_at) throw new Error("Choose an open prepared stock build and confirm packaged quality");
            const quantities={};
            for(const item of items) {
              const product=barcodes.find(b=>b.barcode===item.barcode)?.product_id;
              if(!product) throw new Error("Unknown barcode");
              quantities[product]=(quantities[product]??0)+item.quantity;
            }
            for(const [product,quantity] of Object.entries(quantities)) {
              const planned=job.stock_request.find(i=>i.productId===product)?.quantity??0;
              if((job.received_quantities[product]??0)+quantity>planned) throw new Error("Quantity exceeds remaining batch");
            }
            for(const [product,quantity] of Object.entries(quantities)) {
              record(product,quantity,0,"Packaged products received by barcode");
              job.received_quantities[product]=(job.received_quantities[product]??0)+quantity;
            }
            receipts.set(payload.id,fingerprint);job.revision++;job.state.revision=job.revision;
            const complete=job.stock_request.every(i=>job.received_quantities[i.productId]===i.quantity);
            if(complete){job.inventory_posted_at=new Date().toISOString();job.phase="complete";}
            res.end(JSON.stringify({recorded:true,duplicate:false,complete}));return;
          }
          if (payload.action === "adjust_stock") {
            const s = stock.find((s) => s.product_id === payload.productId);
            if (
              !s ||
              !Number.isSafeInteger(payload.quantity) ||
              !payload.quantity ||
              !payload.reason?.trim()
            )
              throw new Error("Enter a quantity change and reason");
            if (!operations.has(payload.id)) {
              if (s.on_hand + payload.quantity < s.reserved)
                throw new Error("Cannot remove reserved stock");
              record(s.product_id, payload.quantity, 0, payload.reason);
              operations.add(payload.id);
            }
            res.end(JSON.stringify({ recorded: true }));
            return;
          }
          if (payload.action === "build_stock" || payload.action === "build_and_send_stock") {
            res.end(JSON.stringify(await previewStockRequest(jobs, payload)));
            return;
          }
          detail = jobs.get(payload.orderId);
          if (!detail) throw new Error("Unknown preview job");
          if (payload.action === "send_to_printers") {
            res.end(JSON.stringify(approvePreviewJob(detail)));
            return;
          }
          if (payload.action === "retry") {
            if (detail.state?.hold || detail.phase === "complete")
              throw new Error("This job cannot be retried");
            detail.phase = "queued";
            detail.issue = null;
            res.end(JSON.stringify({ queued: true }));
            return;
          }
          if (!detail.manifest || !detail.state)
            throw new Error("This preview job is waiting in the print queue");
          const event = normalizedEvent(payload.event, "operator");
          if (event.targets && !detail.state.events.some(entry => entry.id === event.id)) {
            const reason = pageReprintBlockedReason(detail, detail.manifest, Date.now(), { jobSelection: event.productId === undefined });
            if (reason) throw new Error(reason);
          }
          detail.state = applyManufacturingEvent(
            detail.state,
            detail.manifest,
            event,
          );
          detail.revision = detail.state.revision;
          detail.phase = productionPhase(detail.state);
          if (detail.order_id === preparedJob.order_id && detail.state.sheets[reviewSheetId].fronts !== "needs_review") detail.issue = null;
          if (payload.event.type === "packed" && !detail.previewReceived) {
            if (detail.job_kind === "order")
              for (const i of detail.manifest.inventoryPlan ?? [])
                if (i.fromStock)
                  record(
                    i.productId,
                    -i.fromStock,
                    -i.fromStock,
                    "Packed for example customer",
                  );
            detail.previewReceived = true;
          }
          if (detail.job_kind === "stock" && !detail.inventory_posted_at && detail.phase === "complete") detail.phase = "awaiting_operator";
          res.end(JSON.stringify(detail));
          return;
        }
        if (url.searchParams.has("productId")) {
          const productId = url.searchParams.get("productId");
          if (!hasProductPrintPages(productId)) throw new Error("Choose a printable product.");
          const runs = [...jobs.values()].filter(job => job.manifest)
            .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 100)
            .map(job => savedProductRun(job, job.manifest, productId)).filter(Boolean);
          res.end(JSON.stringify({ productId, jobs: runs, historyLimit: 100 })); return;
        }
        const { search, filter, page: requestedPage } = parseQueueQuery(url.searchParams);
        const visibleJobs = [...jobs.values()].filter((job) => {
          if (!job.display_number.toLowerCase().includes(search.toLowerCase())) return false;
          const complete = job.job_kind === "stock" ? !!job.inventory_posted_at : job.phase === "complete";
          if (filter === "open") return !complete;
          if (filter === "complete") return complete;
          if (filter === "ready") return job.phase === "queued" && !job.print_requested_at && !complete;
          return true;
        });
        const page = (requestedPage - 1) * QUEUE_PAGE_SIZE < visibleJobs.length ? requestedPage : 1;
        const pageRows = visibleJobs.slice((page - 1) * QUEUE_PAGE_SIZE, page * QUEUE_PAGE_SIZE);
        const alerts = [...jobs.values()].flatMap(job => {
          const review = Object.values(job.state?.sheets ?? {}).some(side => ["fronts", "backs"].some(name => side[name] === "needs_review"));
          if (!review && job.phase !== "blocked") return [];
          return [{ order_id: job.order_id, display_number: job.display_number, issue: job.issue, kind: review ? "review" : "blocked" }];
        });
        res.end(
          JSON.stringify(
            url.searchParams.has("orderId")
              ? jobs.get(url.searchParams.get("orderId"))
              : {
                  enabled: false,
                  page,
                  alerts,
                  printers: previewPrinters(),
                  promoAlertCount: 0,
                  total: visibleJobs.length,
                  orders: pageRows.map((j) => ({
                    order_id: j.order_id,
                    job_kind: j.job_kind,
                    display_number: j.display_number,
                    phase: j.phase,
                    print_requested_at: j.print_requested_at,
                    issue: j.issue,
                    stock_request: j.stock_request,
                    inventory_posted_at: j.inventory_posted_at,
                    store_orders: j.job_kind === "stock" ? null : j.order,
                  })),
                  stock: stock.map((s) => ({
                    ...s,
                    available: s.on_hand - s.reserved,
                    planned: [...jobs.values()]
                      .filter(
                        (j) => j.job_kind === "stock" && !j.inventory_posted_at,
                      )
                      .reduce(
                        (n, j) =>
                          n +
                          (j.stock_request.find(
                            (i) => i.productId === s.product_id,
                          )?.quantity ?? 0) - (j.received_quantities?.[s.product_id] ?? 0),
                        0,
                      ),
                  })),
                  movements,
                  barcodes,
                },
          ),
        );
        return;
      }
      if (req.method !== "GET" || url.pathname.startsWith("/api/")) {
        res.writeHead(403);
        res.end("Preview only");
        return;
      }
      const response = await fetch(upstream + url.pathname + url.search, {
        redirect: "manual",
      });
      res.writeHead(
        response.status,
        Object.fromEntries(
          [...response.headers].filter(
            ([key]) =>
              ![
                "content-encoding",
                "content-length",
                "transfer-encoding",
              ].includes(key),
          ),
        ),
      );
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  });
  // Next's development client waits for its HMR connection before hydrating.
  server.on("upgrade", (request, client, head) => {
    if (new URL(request.url, upstream).pathname !== "/_next/webpack-hmr") return client.destroy();
    const next = connect(3127, "127.0.0.1", () => {
      const headers = Object.entries(request.headers).map(([name, value]) => `${name}: ${value}`);
      next.write([`GET ${request.url} HTTP/1.1`, ...headers, "", ""].join("\r\n"));
      if (head.length) next.write(head);
      client.pipe(next).pipe(client);
    });
    client.on("error", () => next.destroy()).on("close", () => next.destroy());
    next.on("error", () => client.destroy()).on("close", () => client.destroy());
  });
  server.listen(OFFLINE_PREVIEW_PORT, "127.0.0.1", () =>
    console.log(
      `Offline workshop demo: ${OFFLINE_PREVIEW_ORIGIN}/admin/manufacturing`,
    ),
  );
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
