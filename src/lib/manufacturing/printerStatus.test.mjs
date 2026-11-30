import assert from "node:assert/strict";
import test from "node:test";
import { collectPrinterStatus } from "../../../scripts/manufacturing/printer-status.mjs";
import { decodeSupplyReport, readIppSupplies } from "../../../scripts/manufacturing/printer-supplies.mjs";
import { normalizePrinterReport } from "./printerReports.mjs";

function ipp(attributes) {
  const buffers = [Buffer.from([1, 1, 0, 0, 0, 0, 0, 1, 4])];
  for (const [name, tag, values] of attributes) {
    values.forEach((v, index) => {
      const key = Buffer.from(index ? "" : name);
      const data = typeof v === "number" ? Buffer.alloc(4) : Buffer.from(v);
      if (typeof v === "number") data.writeInt32BE(v);
      const header = Buffer.alloc(3), length = Buffer.alloc(2);
      header[0] = tag; header.writeUInt16BE(key.length, 1); length.writeUInt16BE(data.length);
      buffers.push(header, key, length, data);
    });
  }
  return Buffer.concat([...buffers, Buffer.from([3])]);
}

test("read-only device request reports only known ink and toner, respecting device low marks", async () => {
  const data = ipp([
    ["marker-names", 0x42, ["Black ink", "Cyan", "Maintenance box", "Yellow"]],
    ["marker-types", 0x44, ["ink-cartridge", "ink", "waste-ink", "ink"]],
    ["marker-levels", 0x21, [68, 6, 0, -3]],
    ["marker-low-levels", 0x21, [10, 10, 0, 10]],
  ]);
  const result = await readIppSupplies("ipps://printer.local/ipp/print", async (url, options) => {
    assert.equal(url.href, "https://printer.local:631/ipp/print");
    assert.equal(options.body.readUInt16BE(2), 11);
    assert.equal(options.body.at(-1), 3);
    assert.equal(options.redirect, "error");
    return new Response(data, { headers: { "content-type": "application/ipp" } });
  });
  assert.deepEqual(result, { inkStatus: "low", supplies: [{ name: "Black ink", percent: 68 }, { name: "Cyan", percent: 6 }] });
  assert.throws(() => decodeSupplyReport(data.subarray(0, -4)));
});

test("PWG supplies exclude waste and unknown levels, and convert valid capacities", () => {
  const bytes = ipp([["printer-supply", 0x30, [
    "type=inkCartridge;level=0;unit=percent;colorantname=Magenta",
    "type=toner;level=750;maxcapacity=1000;unit=impressions;colorantname=Black",
    "type=wasteInk;level=0;unit=percent;colorantname=Waste",
    "type=toner;level=-2;unit=percent;colorantname=Cyan",
  ]]]);
  assert.deepEqual(decodeSupplyReport(bytes), { inkStatus: "empty",
    supplies: [{ name: "Magenta", percent: 0 }, { name: "Black", percent: 75 }] });
});

const snapshot = (flags, printerHost) => ({ printerStatus: flags, jobs: [], failures: [], jobCount: 0, printerHost });

test("read each configured queue once; publish roles, Windows ink warnings and hardware issues without port details", async () => {
  const config = { fronts: { printerName: "Epson" }, backs: { printerName: "Canon" }, ticket: { printerName: "Canon" } };
  const calls = [];
  const readings = await collectPrinterStatus(config, {
    readQueue: async name => { calls.push(name); return name === "Canon" ? snapshot(0x40008) : snapshot(0, "printer.local"); },
    readSupplies: async uri => { assert.equal(uri, "ipp://printer.local:631/ipp/print"); return { inkStatus: "reported", supplies: [{ name: "Cyan", percent: 52 }] }; },
  });
  assert.deepEqual(calls, ["Epson", "Canon"]);
  assert.deepEqual(normalizePrinterReport(readings), readings);
  assert.deepEqual(readings[1], { printerName: "Canon", roles: ["backs", "ticket"], status: "attention",
    issue: "Paper jam. Clear the paper path.", inkStatus: "empty", supplies: [] });
  assert.doesNotMatch(JSON.stringify(readings), /printer\.local/);
});

test("partial telemetry failure preserves hardware facts for each queue", async () => {
  const [low, offline] = await collectPrinterStatus({ fronts: { printerName: "One", ippUri: "ipp://one/ink" }, backs: { printerName: "Two" } }, {
    readQueue: async name => { if (name === "Two") throw new Error("Cannot read"); return snapshot(0x20000); },
    readSupplies: async () => { throw new Error("Unsupported"); },
  });
  assert.equal(low.status, "ready"); assert.equal(low.inkStatus, "low");
  assert.equal(offline.status, "unavailable"); assert.equal(offline.inkStatus, "unknown");
  assert.deepEqual(offline.supplies, []);
});

test("hardware-reported paper jams appear before a job fails even when Windows reports ready", async () => {
  const [printer] = await collectPrinterStatus({ fronts: { printerName: "Epson" } }, {
    readQueue: async () => snapshot(0, "printer.local"),
    readSupplies: async () => decodeSupplyReport(ipp([["printer-state-reasons", 0x44, ["media-jam-error"]]])),
  });
  assert.equal(printer.status, "attention");
  assert.match(printer.issue, /Paper jam/);
  assert.equal(printer.inkStatus, "unknown");
});
