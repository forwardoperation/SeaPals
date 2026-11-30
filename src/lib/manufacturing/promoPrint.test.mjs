import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, decodePDFRawStream } from "pdf-lib";
import { PNG } from "pngjs";
import { PRINT_LAYOUT, BACK_TEMPLATE } from "./printPlan.mjs";
import { sha256 } from "./integration.mjs";
import { PROMO_ARTWORK, PROMO_INSERT_VERSION } from "./promoArtwork.mjs";
import { renderPromoOrder, validatePromoPrintJob } from "../../../scripts/manufacturing/promo-print.mjs";
import { agentClient, runPromoPrint } from "../../../scripts/manufacturing/agent.mjs";
import { preparePrinterPdf } from "../../../scripts/manufacturing/printer-placement.mjs";

const sequence = start => index => (start + index).toString(16).toUpperCase().padStart(16, "0").match(/.{4}/g).join("-");
const codeList = (n, start) => Array.from({ length: n }, (_, index) => sequence(start)(index));
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "reef-promo-proof-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const assets = {}, assetFiles = {}, assetDir = path.join(root, "assets");
  await mkdir(assetDir);
  for (const [id, meta] of [[PRINT_LAYOUT.background.assetId, PRINT_LAYOUT.background], [PROMO_ARTWORK.id, PROMO_ARTWORK]]) {
    const png = new PNG({ width: meta.width, height: meta.height });
    png.data.fill(255);
    const bytes = PNG.sync.write(png), hash = sha256(bytes);
    assets[id] = { kind: meta.kind, nodeId: meta.nodeId, width: meta.width, height: meta.height,
      sha256: hash, path: `manufacturing/sha256/${hash}.png` };
    assetFiles[id] = path.join(assetDir, `${hash}.png`);
    await writeFile(assetFiles[id], bytes);
  }
  const job = { order_id: randomUUID(), lease_token: randomUUID(), order_number: "SP-TEST-123",
    release: { releaseId: "test-release", promoInsertVersion: PROMO_INSERT_VERSION,
      printTemplates: { version: PRINT_LAYOUT.version, fronts: PRINT_LAYOUT, backs: BACK_TEMPLATE }, assets },
    sheets: [{ productId: "starter-kit", unit: 1, codes: codeList(6, 1) },
      { productId: "starter-kit", unit: 2, codes: codeList(6, 7) }] };
  return { root, job, assetFiles, outputDir: path.join(root, "pdf") };
}

test("paid-order PDF draws six distinct promo codes inside the native code boxes for each purchased Starter Kit", async t => {
  const f = await fixture(t);
  const result = await renderPromoOrder(f), doc = await PDFDocument.load(await readFile(result.file));
  assert.equal(result.kind, "promo-insert");
  assert.equal(result.side, "fronts");
  assert.equal(doc.getPageCount(), 2);
  for (const [index, page] of doc.getPages().entries()) {
    assert.deepEqual(page.getSize(), { width: 612, height: 792 });
    const contents = page.node.Contents();
    const stream = Buffer.from(decodePDFRawStream(doc.context.lookup(contents.get(0))).decode()).toString("ascii");
    assert.equal((stream.match(/ Do\b/g) ?? []).length, 1 + f.job.sheets[index].codes.length);
    const text = [...stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm\s*<([\dA-F]+)> Tj/g)].map(match =>
      ({ x: Number(match[1]), y: Number(match[2]), value: Buffer.from(match[3], "hex").toString("ascii") }));
    assert.deepEqual(text.slice(0, f.job.sheets[index].codes.length).map(label => label.value), f.job.sheets[index].codes);
    assert.ok(text.some(label => label.value.includes(f.job.order_number)));
    for (const [slot, code] of f.job.sheets[index].codes.entries()) {
      const position = PRINT_LAYOUT.positions[slot], label = text.find(item => item.value === code);
      const left = (position.x + PROMO_ARTWORK.codeBox.x * position.width / PROMO_ARTWORK.width) * 0.24;
      const top = 792 - (position.y + PROMO_ARTWORK.codeBox.y * position.height / PROMO_ARTWORK.height) * 0.24;
      assert.ok(label.x > left && label.x < left + 139);
      assert.ok(label.y < top && label.y > top - 37);
    }
  }
  const device = { rasterDpiX: 720, rasterDpiY: 720, physicalWidth: 6284, physicalHeight: 8020,
    offsetX: 0, offsetY: 0, printableWidth: 6284, printableHeight: 8020 };
  const config = { fronts: { printerName: "Test Epson", printSettings: "noscale,simplex,color,paper=letter",
    pagePlacement: { mode: "fill-driver-page", expectedDevice: device } } };
  const ready = await preparePrinterPdf(config, result, { probe: async () => ({ ...device, paperSize: 1, orientation: 1 }) });
  const transport = await PDFDocument.load(await readFile(ready.file));
  assert.equal(transport.getPageCount(), 2);
  for (const page of transport.getPages()) assert.equal(page.node.Resources().lookup(PDFName.of("XObject")).entries().length, 1);
});

test("promo queue acknowledges start before exactly one spool submission and blocks a failed attempt", async t => {
  const f = await fixture(t);
  for (const fail of [false, true]) {
    const actions = [];
    const client = { async post({ action }) { actions.push(action); return { ok: true }; },
      download() { assert.fail("Valid cached artwork should be reused"); } };
    const run = () => runPromoPrint({ ...f, client, config: {}, prepare: async () => {}, print: async (_config, target, options) => {
      assert.equal(target.kind, "promo-insert"); options.assertCanSubmit(); actions.push("spool");
      if (fail) throw new Error("printer offline");
    } });
    if (fail) await assert.rejects(run(), /printer offline/); else await run();
    assert.deepEqual(actions, ["promo_start", "spool", fail ? "promo_block" : "promo_done"]);
  }
  const invalid = structuredClone(f.job);
  invalid.sheets[1].codes[0] = invalid.sheets[0].codes[0];
  assert.throws(() => validatePromoPrintJob(invalid), /distinct/);
  for (const productId of ["blue-water", "reef-dive-pack"]) {
    const unsupported = structuredClone(f.job);
    unsupported.sheets[0].productId = productId;
    assert.throws(() => validatePromoPrintJob(unsupported), /Starter Kit/);
  }
  const legacy = structuredClone(f.job);
  legacy.release.promoInsertVersion = "reef-dive-promo-v1";
  assert.throws(() => validatePromoPrintJob(legacy), /pinned artwork/);
});

test("a standalone request prints one identifiable Epson sheet and reprints the original six codes", async t => {
  const f = await fixture(t);
  const job = { ...f.job, job_kind: "manual", job_id: randomUUID(), order_id: null, order_number: "PROMO-AB12CD34",
    sheets: f.job.sheets.slice(0, 1) };
  assert.throws(() => validatePromoPrintJob({ ...job, sheets: f.job.sheets }), /one six-code sheet/);
  assert.throws(() => validatePromoPrintJob({ ...job, order_id: job.job_id }), /identity/);
  assert.throws(() => validatePromoPrintJob({ ...job, order_number: "SP-123" }), /identity/);
  assert.throws(() => validatePromoPrintJob({ ...job, release: { ...job.release, promoInsertVersion: "reef-dive-promo-v2" } }), /pinned artwork/);
  validatePromoPrintJob({ ...f.job, release: { ...job.release, promoInsertVersion: "reef-dive-promo-v2" } });
  const attempts = [], pages = [];
  const client = { async post({ action, jobId, orderId, leaseToken }) {
    assert.equal(jobId, job.job_id); assert.equal(orderId, undefined); assert.equal(leaseToken, job.lease_token);
    attempts.push(action); return { ok: true };
  } };
  for (let attempt = 0; attempt < 2; attempt++) {
    job.lease_token = randomUUID();
    const result = await runPromoPrint({ ...f, job, client, config: {}, prepare: async () => {}, print: async (_config, target) => {
      assert.equal(target.kind, "promo-insert"); assert.equal(target.sheetId, `${job.job_id}-promo`);
      const bytes = await readFile(target.file), doc = await PDFDocument.load(bytes);
      assert.equal(doc.getPageCount(), 1);
      const stream = doc.context.lookup(doc.getPage(0).node.Contents().get(0));
      const labels = [...Buffer.from(decodePDFRawStream(stream).decode()).toString("ascii").matchAll(/<([0-9A-F]+)> Tj/g)]
        .map(match => Buffer.from(match[1], "hex").toString("ascii"));
      assert.deepEqual(labels.slice(0, 6), job.sheets[0].codes);
      assert.ok(labels.includes(`Manual sheet ${job.order_number}`));
      pages.push(sha256(bytes)); attempts.push("spool");
    } });
    assert.equal(result.jobId, job.job_id); assert.equal(result.sheets, 1);
  }
  assert.equal(pages[0], pages[1]);
  assert.deepEqual(attempts, ["promo_start", "spool", "promo_done", "promo_start", "spool", "promo_done"]);
});

test("promo artwork downloads authenticate to the promo lease independently of a production manifest", async () => {
  const expected = { order_id: randomUUID(), lease_token: randomUUID() };
  const client = agentClient("https://example.test", "test-token", async (url, options) => {
    assert.equal(url.searchParams.get("kind"), "promo");
    assert.equal(url.searchParams.get("orderId"), expected.order_id);
    assert.equal(url.searchParams.get("leaseToken"), expected.lease_token);
    assert.equal(options.headers.Authorization, "Bearer test-token");
    return new Response("ok");
  });
  await client.download(expected, PROMO_ARTWORK.id, "promo");
  const jobId = randomUUID();
  await agentClient("https://example.test", "test-token", async url => {
    assert.equal(url.searchParams.get("kind"), "promo");
    assert.equal(url.searchParams.get("jobId"), jobId);
    assert.equal(url.searchParams.has("orderId"), false);
    return new Response("ok");
  }).download({ ...expected, job_id: jobId, order_id: null }, PROMO_ARTWORK.id, "promo");
});

test("Windows helper supports an Epson-only poll and can serve legacy card queues during rollout", { skip: process.platform !== "win32" }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "reef-promo-poll-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const actions = [];
  const server = createServer(async (request, response) => {
    let payload = "";
    for await (const chunk of request) payload += chunk;
    const { action, promoInsertVersion, printers } = JSON.parse(payload);
    if (action === "promo_claim") assert.equal(promoInsertVersion, PROMO_INSERT_VERSION);
    if (action === "printer_status") {
      assert.ok(printers.length > 0);
      assert.equal(printers[0].printerName, "Test Epson");
      assert.equal(printers[0].inkStatus, "unknown");
    }
    actions.push(action);
    response.writeHead(action === "promo_claim" ? 409 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(action === "promo_claim" ? { error: "Unknown operation." } : { job: null }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const device = { rasterDpiX: 720, rasterDpiY: 720, physicalWidth: 6284, physicalHeight: 8020,
    offsetX: 0, offsetY: 0, printableWidth: 6284, printableHeight: 8020 };
  const config = { sumatraPath: process.execPath, calibrationConfirmed: true,
    siteOrigin: `http://127.0.0.1:${server.address().port}`,
    fronts: { printerName: "Test Epson", printSettings: "noscale,simplex,color,paper=letter",
      pagePlacement: { mode: "fill-driver-page", expectedDevice: device } } };
  const file = path.join(dir, "printers.json");
  const cli = fileURLToPath(new URL("../../../scripts/manufacturing/agent.mjs", import.meta.url));
  const run = args => promisify(execFile)(process.execPath, [cli, "--config", file, "--once", ...args], {
    windowsHide: true, env: { ...process.env, MANUFACTURING_AGENT_TOKEN: "test-token" },
  });
  await writeFile(file, JSON.stringify(config));
  await run(["--promo-only"]);
  assert.deepEqual(actions.splice(0).sort(), ["printer_status", "promo_claim"]);
  const canon = { printerName: "Test Canon", printSettings: "noscale,simplex,paper=letter" };
  await writeFile(file, JSON.stringify({ ...config, backs: canon, ticket: canon }));
  await run([]);
  assert.deepEqual(actions.sort(), ["claim", "printer_status", "promo_claim"]);
});
