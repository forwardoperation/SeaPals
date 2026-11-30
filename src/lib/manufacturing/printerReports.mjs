const roles = ["fronts", "backs", "ticket"];
const printerStates = ["ready", "busy", "attention", "unavailable"];
const inkStates = ["reported", "low", "empty", "unknown"];
const validText = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);

export function normalizePrinterReport(printers) {
  const invalid = () => { throw Object.assign(new Error("Invalid printer status report."), { status: 400 }); };
  if (!Array.isArray(printers) || !printers.length || printers.length > roles.length) invalid();
  const reportedRoles = new Set(), names = new Set();
  return printers.map(printer => {
    if (!validText(printer?.printerName, 255) || !printerStates.includes(printer.status) || !inkStates.includes(printer.inkStatus) ||
        !Array.isArray(printer.roles) || !printer.roles.length || printer.roles.length > roles.length ||
        !Array.isArray(printer.supplies) || printer.supplies.length > 24 ||
        (printer.issue != null && printer.issue !== "" && !validText(printer.issue, 500))) invalid();
    const name = printer.printerName.trim(), key = name.toLowerCase();
    if (names.has(key)) invalid();
    names.add(key);
    for (const role of printer.roles) {
      if (!roles.includes(role) || reportedRoles.has(role)) invalid();
      reportedRoles.add(role);
    }
    const supplies = printer.supplies.map(supply => {
      if (!validText(supply?.name, 100) || !Number.isFinite(supply.percent) || supply.percent < 0 || supply.percent > 100) invalid();
      return { name: supply.name.trim(), percent: Math.round(supply.percent) };
    });
    return { printerName: name, roles: printer.roles, status: printer.status, inkStatus: printer.inkStatus,
      issue: printer.issue?.trim() || null, supplies };
  });
}
