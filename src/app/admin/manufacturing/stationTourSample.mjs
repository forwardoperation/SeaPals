const stock = [
  { product_id: "reef-dive-pack", product_name: "Reef Dive Pack", on_hand: 18, reserved: 2, available: 16 },
  { product_id: "deep-dive-pack", product_name: "Deep Dive Pack", on_hand: 9, reserved: 1, available: 8 },
  { product_id: "coral-garden", product_name: "Coral Garden", on_hand: 6, reserved: 0, available: 6 },
  { product_id: "starter-kit", product_name: "Starter Kit", on_hand: 3, reserved: 0, available: 3 },
];

function sampleBuild(number, product, quantity) {
  const displayNumber = `SAMPLE-${number}`;
  return {
    order_id: `tour-stock-${number}`, display_number: displayNumber,
    job_kind: "stock", phase: "queued", revision: 0, print_requested_at: null,
    stock_request: [{ productId: product.product_id, quantity }],
    order: { order_number: displayNumber, store_order_items: [{
      product_id: product.product_id, product_name: product.product_name, quantity,
    }] },
  };
}

const ready = sampleBuild(104, stock[0], 2);
const issue = "Paper jam while printing the back of sheet 2 on the Canon.";
const reportedAt = "2026-01-15T15:40:00Z";
const detail = {
  ...sampleBuild(103, stock[1], 2),
  phase: "awaiting_operator", revision: 3, print_requested_at: reportedAt, issue,
  manifest: {
    jobKind: "stock", artworkRelease: "Sample release", manifestHash: "sample-pages-103",
    holoHandling: "pull-finished", holoChecklist: [], accessoryChecklist: [],
    sheets: [1, 2].map(unit => ({
      sheetId: `tour-sheet-${unit}`, packId: `tour-pack-${unit}`, set: "deep", productId: "deep-dive-pack", unit,
    })),
  },
  state: {
    sheets: {
      "tour-sheet-1": { fronts: "submitted", backs: "submitted" },
      "tour-sheet-2": { fronts: "submitted", backs: "needs_review" },
    },
    holos: {}, events: [],
  },
};

// The report stays visibly marked "Last known" whenever the sample station is opened.
export const tourSample = {
  rows: [ready, detail], stock, detail,
  alerts: [{ order_id: detail.order_id, display_number: detail.display_number, kind: "review", issue }],
  printers: [
    {
      printerName: "Sample Epson", roles: ["fronts"], status: "ready", observedAt: reportedAt, inkStatus: "reported",
      supplies: [{ name: "Cyan", percent: 72 }, { name: "Magenta", percent: 56 }, { name: "Yellow", percent: 61 }, { name: "Black", percent: 84 }],
    },
    {
      printerName: "Sample Canon", roles: ["backs", "ticket"], status: "ready", observedAt: reportedAt, inkStatus: "reported",
      supplies: [{ name: "Black", percent: 38 }],
    },
  ],
};
