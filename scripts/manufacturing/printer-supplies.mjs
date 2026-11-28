// IPP Get-Printer-Attributes (RFC 8010/8011), PWG 5100.13 printer-supply,
// and the CUPS marker-* extension. This request contains no document or job.
const requested = ["printer-supply", "printer-supply-description", "marker-types",
  "marker-names", "marker-levels", "marker-low-levels", "printer-state-reasons"];
const maxBytes = 128 * 1024;

function field(tag, name, value) {
  const key = Buffer.from(name), data = Buffer.from(value);
  const out = Buffer.alloc(5 + key.length + data.length);
  out[0] = tag;
  out.writeUInt16BE(key.length, 1);
  key.copy(out, 3);
  out.writeUInt16BE(data.length, 3 + key.length);
  data.copy(out, 5 + key.length);
  return out;
}

function request(uri) {
  return Buffer.concat([
    Buffer.from([1, 1, 0, 11, 0, 0, 0, 1, 1]),
    field(0x47, "attributes-charset", "utf-8"),
    field(0x48, "attributes-natural-language", "en"),
    field(0x45, "printer-uri", uri),
    ...requested.map((name, index) => field(0x44, index ? "" : "requested-attributes", name)),
    Buffer.from([3]),
  ]);
}

function readAttributes(bytes) {
  const invalid = () => { throw new Error("Invalid IPP printer response."); };
  if (bytes.length < 9 || bytes[0] < 1 || bytes[0] > 2 ||
      bytes.readUInt16BE(2) > 0xff || bytes.readUInt32BE(4) !== 1) invalid();
  let offset = 8, group = 0, name = "";
  const attributes = new Map();
  function value() {
    if (offset + 2 > bytes.length) invalid();
    const length = bytes.readUInt16BE(offset);
    offset += 2;
    if (offset + length > bytes.length) invalid();
    offset += length;
    return bytes.subarray(offset - length, offset);
  }
  while (offset < bytes.length) {
    const tag = bytes[offset++];
    if (tag === 3) return attributes;
    if (tag <= 0x0f) { group = tag; name = ""; continue; }
    const key = value(), data = value();
    if (key.length) name = key.toString("ascii");
    if (group !== 4 || !requested.includes(name)) continue;
    const integer = name === "marker-levels" || name === "marker-low-levels";
    if (integer ? (tag !== 0x21 || data.length !== 4) : ![0x30, 0x41, 0x42, 0x44].includes(tag)) continue;
    if (!attributes.has(name)) attributes.set(name, []);
    attributes.get(name).push(integer ? data.readInt32BE() : data.toString("utf8"));
  }
  invalid();
}

const isInk = type => ["toner", "tonercartridge", "ink", "inkcartridge", "inkribbon"]
  .includes(String(type).replaceAll("-", "").toLowerCase());
const goodName = text => typeof text === "string" && text.trim() && text.length <= 100 && !/[\x00-\x1f\x7f]/.test(text);

export function decodeSupplyReport(bytes) {
  const attrs = readAttributes(bytes);
  const get = key => attrs.get(key) ?? [];
  const supplies = [];
  let low = false, empty = false;
  for (const [i, raw] of get("printer-supply").entries()) {
    const fields = Object.fromEntries(raw.split(";").map(pair => pair.trim().split("=")));
    if (!isInk(fields.type) || fields.class?.toLowerCase() === "receptaclethatisfilled" ||
        !/^\d+$/.test(fields.level ?? "")) continue;
    const level = Number(fields.level);
    const max = fields.unit === "percent" ? 100 : Number(fields.maxcapacity);
    const name = get("printer-supply-description")[i] || fields.colorantname;
    if (!goodName(name) || !Number.isFinite(max) || max <= 0 || level > max) continue;
    empty ||= level === 0;
    supplies.push({ name: name.trim(), percent: level === 0 ? 0 : Math.max(1, Math.round(level / max * 100)) });
  }
  if (!supplies.length) {
    for (const [i, percent] of get("marker-levels").entries()) {
      const name = get("marker-names")[i];
      if (!isInk(get("marker-types")[i]) || !goodName(name) || percent < 0 || percent > 100) continue;
      supplies.push({ name: name.trim(), percent });
      empty ||= percent === 0;
      if (percent <= get("marker-low-levels")[i]) low = true;
    }
  }
  const reasons = get("printer-state-reasons").map(reason => reason.replace(/-(error|warning|report)$/, ""));
  empty ||= reasons.some(reason => ["toner-empty", "marker-supply-empty"].includes(reason));
  low ||= reasons.some(reason => ["toner-low", "marker-supply-low"].includes(reason));
  const problems = {
    "media-jam": "Paper jam. Clear the paper path.",
    "media-empty": "Out of paper. Refill the printer tray.",
    "cover-open": "Printer cover is open.",
    "door-open": "Printer door is open.",
    "output-area-full": "Printer output bin is full.",
    "paused": "Printer is paused.",
  };
  const issue = reasons.map(reason => Object.hasOwn(problems, reason) ? problems[reason] : null).find(Boolean);
  return { supplies: supplies.slice(0, 24), inkStatus: empty ? "empty" : low ? "low" : supplies.length ? "reported" : "unknown",
    ...(issue ? { issue } : {}) };
}

export async function readIppSupplies(uri, fetchImpl = fetch) {
  const device = new URL(uri);
  if (!["ipp:", "ipps:"].includes(device.protocol) || !device.hostname || device.username || device.password ||
      device.search || device.hash || device.href.length > 2048) throw new Error("Expected a printer IPP URI.");
  const http = new URL("http" + (device.protocol === "ipps:" ? "s" : "") +
    "://" + device.hostname + ":" + (device.port || "631"));
  // Assign a path separately so a path starting with // cannot change hosts.
  http.pathname = device.pathname || "/";
  const response = await fetchImpl(http, { method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
    headers: { "Content-Type": "application/ipp", Accept: "application/ipp" }, body: request(device.href) });
  if (!response.ok || response.headers.get("content-type")?.split(";")[0].trim() !== "application/ipp" ||
      Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Printer supplies are unavailable over IPP.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("IPP status report is too large.");
    chunks.push(chunk);
  }
  return decodeSupplyReport(Buffer.concat(chunks));
}
