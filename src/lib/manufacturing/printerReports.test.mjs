import assert from "node:assert/strict";
import test from "node:test";
import { manufacturingService } from "./integration.mjs";
import { normalizePrinterReport } from "./printerReports.mjs";

const epson = { printerName: "Epson", roles: ["fronts"], status: "ready", inkStatus: "reported", supplies: [{ name: "Cyan", percent: 67 }] };
const canon = { printerName: "Canon", roles: ["backs", "ticket"], status: "attention", issue: "Toner low", inkStatus: "low", supplies: [] };

test("station storage and reads preserve measured ink, unknown levels and physical printer roles", async () => {
  let row;
  const service = manufacturingService({ from(table) {
    assert.equal(table, "manufacturing_printer_status");
    return {
      upsert(value) { row = value; return Promise.resolve({ data: null }); },
      select() { return { eq: () => ({ maybeSingle: () => Promise.resolve({ data: row }) }) }; },
    };
  } });
  assert.deepEqual(await service.printers(), []);
  assert.deepEqual(await service.savePrinterStatus([{ ...epson, spoolDocument: "private.pdf" }, canon]), { ok: true });
  assert.equal(row.id, true);
  assert.ok(Number.isFinite(Date.parse(row.observed_at)));
  assert.deepEqual(await service.printers(), [
    { ...epson, issue: null, observedAt: row.observed_at }, { ...canon, observedAt: row.observed_at },
  ]);
});

test("malformed or ambiguous telemetry cannot overwrite a previous reading", () => {
  for (const report of [[], [epson, epson], [epson, { ...canon, roles: ["fronts"] }], [{ ...epson, roles: [] }],
    [{ ...epson, status: "maybe" }], [{ ...epson, printerName: "bad\nname" }], [{ ...epson, supplies: [{ name: "Black", percent: null }] }],
    [{ ...epson, supplies: [{ name: "Cyan", percent: -1 }] }], [{ ...epson, supplies: [{ name: "Cyan", percent: 101 }] }]]) {
    assert.throws(() => normalizePrinterReport(report), error => error.status === 400);
  }
});
