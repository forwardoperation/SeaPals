import { isIP } from "node:net";
import { queueIsIdle, readPrinterQueue } from "./printer-queue.mjs";
import { readIppSupplies } from "./printer-supplies.mjs";

const printerProblems = [
  [0x8, "Paper jam. Clear the paper path."],
  [0x10, "Out of paper. Refill the printer tray."],
  [0x40000, "Ink or toner is empty."],
  [0x400000, "Printer cover is open."],
  [0x80, "Printer is offline."],
  [0x1, "Printer queue is paused."],
  [0x20, "Printer is waiting for manual paper feed."],
  [0x800, "Printer output bin is full."],
];

function deviceUri(snapshot) {
  if (snapshot?.ippUri) return snapshot.ippUri;
  const host = snapshot?.printerHost;
  if (!host) return null;
  if (isIP(host) === 6) return "ipp://[" + host + "]:631/ipp/print";
  if (/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(host)) return "ipp://" + host + ":631/ipp/print";
  return null;
}

export async function collectPrinterStatus(config, { readQueue = readPrinterQueue, readSupplies = readIppSupplies } = {}) {
  const printers = new Map();
  for (const role of ["fronts", "backs", "ticket"]) {
    const route = config[role];
    if (!route?.printerName) continue;
    const key = route.printerName.toLowerCase();
    if (!printers.has(key)) printers.set(key, { printerName: route.printerName, roles: [], uri: null });
    const printer = printers.get(key);
    printer.roles.push(role);
    printer.uri ??= route.ippUri;
  }
  return Promise.all([...printers.values()].map(async ({ printerName, roles, uri }) => {
    let status = "unavailable", issue = "The helper could not read this Windows printer queue.";
    let flags = 0, reading = { inkStatus: "unknown", supplies: [] };
    try {
      const snapshot = await readQueue(printerName, { includeDevicePort: !uri });
      flags = snapshot.printerStatus;
      uri ??= deviceUri(snapshot);
      try {
        status = queueIsIdle(snapshot) ? "ready" : "busy";
        issue = null;
      } catch {
        status = "attention";
        issue = printerProblems.find(([mask]) => flags & mask)?.[1] ?? "Check the printer and its Windows queue.";
      }
    } catch { /* Queue and supply observations can succeed independently. */ }
    if (uri) {
      try { reading = await readSupplies(uri); }
      catch { /* Vendor and USB ports may expose only the Windows supply flags. */ }
    }
    let { inkStatus } = reading;
    if (flags & 0x40000) inkStatus = "empty";
    else if ((flags & 0x20000) && inkStatus !== "empty") inkStatus = "low";
    if (reading.issue && ["ready", "busy"].includes(status)) {
      status = "attention";
      issue = reading.issue;
    }
    return { printerName, roles, status, issue, inkStatus, supplies: reading.supplies };
  }));
}
