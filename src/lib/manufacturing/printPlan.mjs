import {
  BOOSTER_POLICY,
  contentHash,
  generateBooster,
  normalizeBoosterSet,
  validateBoosterPool,
} from "./boosters.mjs";
import {
  BOOSTER_PRODUCTS as PRODUCTS,
  FIXED_PRODUCTS,
  fixedSheetAssets, productFlyerAssets, validateFlyerVersion, isFlyerAsset, FLYER_SOURCES,
} from "./recipes.mjs";
import { isFlyerSheet } from "./sheetKinds.mjs";
import { validFixedSheetPositions, validFixedSheetOutputPositions } from "./sourceGeometry.mjs";
import {
  CUTTER_LAYOUT_V2,
  CUTTER_LAYOUT_V3,
  CUTTER_LAYOUT_V4,
  CUTTER_LAYOUT_V5,
  CUTTER_LAYOUT_V6,
  CUTTER_LAYOUT_V7,
  CUTTER_LAYOUT_V8,
  CUTTER_LAYOUT_V9,
  CUTTER_LAYOUT_V10,
  CUTTER_LAYOUT_V11,
  CUTTER_LAYOUT_V12,
  PRINT_BACKGROUNDS_V10,
  PRINT_BACKGROUNDS_V11,
  PRINT_BACKGROUNDS_V12,
  PRINT_BACKGROUNDS_V8,
  PRINT_BACKGROUNDS_V9,
  PRINT_BACKGROUNDS_V5,
  PRINT_BACKGROUNDS_V3,
  PRINT_BACKGROUNDS_V4,
  backgroundsForLayout,
  backgroundSide,
  hasPrintBackgrounds,
  isCutterLayout,
  validateBackground,
  validateBackgroundAsset,
} from "./backdrops.mjs";

const cutterWidth = 738.59521484375,
  cutterHeight = 1034.0333251953125;
const cutterPositions = (xs, ys) => Object.freeze(
  ys.flatMap((y) => xs.map((x) => Object.freeze({
    x, y, width: cutterWidth, height: cutterHeight,
  }))),
);

// Measured from the owner's die-cut templates on 2026-10-13. Geometry is saved
// inside each immutable manifest; old manifests retain their original layout.
export const LEGACY_PRINT_LAYOUT = Object.freeze({
  version: CUTTER_LAYOUT_V2,
  fileKey: "xeol2YE0jCE0N5vAD6tjzx",
  nodeId: "4099:61637",
  name: "print-test-die-cut-front-epson",
  width: 2550,
  height: 3300,
  dpi: 300,
  columns: 3,
  rows: 3,
  cardWidth: cutterWidth,
  cardHeight: cutterHeight,
  left: 164.702392578125,
  top: 61.316650390625,
  positions: cutterPositions(
    [164.702392578125, 944.702392578125, 1724.702392578125],
    [61.316650390625, 1117.9832763671875, 2174.64990234375],
  ),
});

export const PRINTER_ROUTES = Object.freeze({
  fronts: "ET-8550 Series(Network)",
  backs: "Canon MF750C II Series UFR II",
});

// V2/V3 used one logo crop from this older artwork frame. Their cutting
// templates contain placeholders, so they remain separate from the art source.
export const V3_BACK_ART_SOURCE = Object.freeze({
  fileKey: "xeol2YE0jCE0N5vAD6tjzx",
  nodeId: "3758:338124",
  name: "card-back-sea-realm-laser-print",
  width: 2550,
  height: 3300,
  crop: Object.freeze({ x: 150, y: 75, width: 750, height: 1050 }),
});

export const LEGACY_BACK_TEMPLATE = Object.freeze({
  fileKey: LEGACY_PRINT_LAYOUT.fileKey,
  nodeId: "4099:61666",
  name: "print-test-die-cut-rear-canon",
  width: 2550,
  height: 3300,
  positions: cutterPositions(
    [85.702392578125, 865.702392578125, 1645.702392578125],
    [79.316650390625, 1135.9832763671875, 2192.64990234375],
  ),
});

export const V3_PRINT_LAYOUT = Object.freeze({
  ...LEGACY_PRINT_LAYOUT,
  version: CUTTER_LAYOUT_V3,
  background: PRINT_BACKGROUNDS_V3.fronts,
});

export const V3_BACK_TEMPLATE = Object.freeze({
  ...LEGACY_BACK_TEMPLATE,
  background: PRINT_BACKGROUNDS_V3.backs,
});

export const V4_PRINT_LAYOUT = Object.freeze({
  ...LEGACY_PRINT_LAYOUT,
  version: CUTTER_LAYOUT_V4,
  name: "die-cut-front-epson",
  left: 153.89588928222656,
  top: 54.32331466674805,
  positions: Object.freeze([
    [153.89588928222656, 54.32331466674805],
    [930.5480346679688, 59.06767272949219],
    [1707.200439453125, 63.812034606933594],
    [147.4411163330078, 1110.97021484375],
    [924.09326171875, 1115.714599609375],
    [1700.7457275390625, 1120.458984375],
    [140.9864044189453, 2167.6171875],
    [917.6384887695312, 2172.361572265625],
    [1694.2908935546875, 2177.10595703125],
  ].map(([x, y]) => Object.freeze({
    x, y, width: cutterWidth, height: cutterHeight,
    rotation: 0.35000001238844786,
  }))),
  background: PRINT_BACKGROUNDS_V4.fronts,
});

export const V4_BACK_TEMPLATE = Object.freeze({
  fileKey: LEGACY_PRINT_LAYOUT.fileKey,
  nodeId: "4244:451219",
  name: "die-cut-rear-canon",
  width: 2550,
  height: 3300,
  positions: Object.freeze(
    [79.31329345703125, 1135.97998046875, 2192.646484375].flatMap((y) =>
      [94.033447265625, 870.7001953125, 1647.36669921875].map((x) => Object.freeze({
        x, y, width: 738.5999755859375, height: 1034.0400390625, rotation: 0,
      }))),
  ),
  background: PRINT_BACKGROUNDS_V4.backs,
});

// The October 26 front grids are empty, equal-track grids. Place native-size
// card artwork at each cell center rather than stretching it to fill a track.
const v5Grid = (nodeId, x, y, cardWidth, cardHeight) => Object.freeze({
  nodeId, x, y, width: 2330, height: 3170, columns: 3, rows: 3,
  cardWidth, cardHeight,
});
const v5Front = (nodeId, name, gridNodeId, x, background, version = CUTTER_LAYOUT_V5, y = 65.6435546875) => {
  const grid = v5Grid(gridNodeId, x, y, cutterWidth, cutterHeight),
    cellWidth = grid.width / grid.columns,
    cellHeight = grid.height / grid.rows,
    positions = Object.freeze(Array.from({ length: 9 }, (_, index) => Object.freeze({
      x: grid.x + (index % grid.columns) * cellWidth + (cellWidth - cutterWidth) / 2,
      y: grid.y + Math.floor(index / grid.columns) * cellHeight + (cellHeight - cutterHeight) / 2,
      width: cutterWidth,
      height: cutterHeight,
      rotation: 0,
    })));
  return Object.freeze({
    ...LEGACY_PRINT_LAYOUT,
    version,
    nodeId, name, grid,
    left: positions[0].x,
    top: positions[0].y,
    positions,
    background,
  });
};
const v5Back = (nodeId, name, gridNodeId, x, background) => {
  const grid = v5Grid(gridNodeId, x, 85.83999633789062, 738.5999755859375, 1034.0400390625);
  return Object.freeze({
    fileKey: LEGACY_PRINT_LAYOUT.fileKey,
    nodeId, name, width: 2550, height: 3300, grid,
    positions: Object.freeze(
      [11.31329345703125, 1067.97998046875, 2124.646484375].flatMap((y) =>
        [19.033355712890625, 795.7000732421875, 1572.36669921875].map((localX) => Object.freeze({
          x: grid.x + localX,
          y: grid.y + y,
          width: grid.cardWidth,
          height: grid.cardHeight,
          rotation: 0,
        }))),
    ),
    background,
  });
};

// Preserve the original October 26 layout for every pinned V5 job.
export const V5_PRINT_LAYOUT = v5Front(
  "4290:38532", "die-cut-front-epson", "4290:38534", 135, PRINT_BACKGROUNDS_V5.fronts,
);
export const V5_HOLO_PRINT_LAYOUT = v5Front(
  "4311:139557", "die-cut-front-epson-holographic-template", "4311:139561", 80, PRINT_BACKGROUNDS_V5.holoFronts,
);
// Later printer tuning moves ordinary fronts 15 px right. The water moves
// independently inside its native full-page PNG; the other three pages retain
// their geometry. A separate version keeps saved V5 renders reproducible.
export const V6_PRINT_LAYOUT = v5Front(
  "4290:38532", "die-cut-front-epson", "4290:38534", 150, PRINT_BACKGROUNDS_V5.fronts, CUTTER_LAYOUT_V6,
);
export const V6_HOLO_PRINT_LAYOUT = Object.freeze({ ...V5_HOLO_PRINT_LAYOUT, version: CUTTER_LAYOUT_V6 });
export const V5_BACK_TEMPLATE = v5Back(
  "4244:451219", "die-cut-rear-canon", "4244:451221", 80, PRINT_BACKGROUNDS_V5.backs,
);
export const V5_HOLO_BACK_TEMPLATE = v5Back(
  "4311:139076", "die-cut-rear-canon-holographic-template", "4311:139077", 125, PRINT_BACKGROUNDS_V5.holoBacks,
);
export const V6_BACK_TEMPLATE = V5_BACK_TEMPLATE;
export const V6_HOLO_BACK_TEMPLATE = V5_HOLO_BACK_TEMPLATE;

// October 28 tuning changes each independent grid origin. Keep every earlier
// layout immutable so saved manifests and explicit reprints remain reproducible.
export const V7_PRINT_LAYOUT = v5Front(
  "4290:38532", "die-cut-front-epson", "4290:38534", 145, PRINT_BACKGROUNDS_V5.fronts, CUTTER_LAYOUT_V7,
);
export const V7_HOLO_PRINT_LAYOUT = v5Front(
  "4311:139557", "die-cut-front-epson-holographic-template", "4311:139561", 95, PRINT_BACKGROUNDS_V5.holoFronts, CUTTER_LAYOUT_V7,
);
export const V7_BACK_TEMPLATE = v5Back(
  "4244:451219", "die-cut-rear-canon", "4244:451221", 65, PRINT_BACKGROUNDS_V5.backs,
);
export const V7_HOLO_BACK_TEMPLATE = v5Back(
  "4311:139076", "die-cut-rear-canon-holographic-template", "4311:139077", 110, PRINT_BACKGROUNDS_V5.holoBacks,
);

// November 1 unifies ordinary and holo pages without rewriting saved layouts.
export const V8_PRINT_LAYOUT = v5Front(
  "4311:139557", "die-cut-front-epson-template", "4311:139561", 70,
  PRINT_BACKGROUNDS_V8.fronts, CUTTER_LAYOUT_V8, 62.84000015258789,
);
export const V8_BACK_TEMPLATE = v5Back(
  "4311:139076", "die-cut-rear-canon-template", "4311:139077", 131.400390625, PRINT_BACKGROUNDS_V8.backs,
);
export const V8_HOLO_PRINT_LAYOUT = V8_PRINT_LAYOUT;
export const V8_HOLO_BACK_TEMPLATE = V8_BACK_TEMPLATE;

// November 11 moves both shared grids right; saved V8 jobs keep their exact
// earlier geometry and artwork. Front water is refreshed in its native PNG.
export const V9_PRINT_LAYOUT = v5Front(
  "4311:139557", "die-cut-front-epson-template", "4311:139561", 85,
  PRINT_BACKGROUNDS_V9.fronts, CUTTER_LAYOUT_V9, 62.84000015258789,
);
export const V9_BACK_TEMPLATE = v5Back(
  "4311:139076", "die-cut-rear-canon-template", "4311:139077", 146.39999389648438, PRINT_BACKGROUNDS_V9.backs,
);
// November 13 uses the nine observed calibration rectangles, not inferred
// cell centers. These literal dimensions also retain the small source rounding.
export const V10_PRINT_LAYOUT = Object.freeze({
  ...LEGACY_PRINT_LAYOUT,
  version: CUTTER_LAYOUT_V10,
  nodeId: "4311:139557", name: "die-cut-front-epson-template",
  cardWidth: 738.5999755859375, cardHeight: 1034.4000244140625,
  left: 74.03335571289062, top: 98.97329711914062,
  grid: Object.freeze({
  nodeId: "4311:139561",
  x: 55,
  y: 87.83999633789062,
  width: 2330,
  height: 3170,
  columns: 3,
  rows: 3,
  cardWidth: 738.5999755859375,
  cardHeight: 1034.4000244140625
}),
  positions: Object.freeze([
  {
    x: 74.03335571289062,
    y: 98.97329711914062,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 850.7000732421875,
    y: 98.97329711914062,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 1627.36669921875,
    y: 98.97329711914062,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 74.03335571289062,
    y: 1155.6399230957031,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 850.7000732421875,
    y: 1155.6399230957031,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 1627.36669921875,
    y: 1155.6399230957031,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 74.03335571289062,
    y: 2212.3065490722656,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 850.7000732421875,
    y: 2212.3065490722656,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  },
  {
    x: 1627.36669921875,
    y: 2212.3065490722656,
    width: 738.5999755859375,
    height: 1034.4000244140625,
    rotation: 0
  }
].map(Object.freeze)),
  background: PRINT_BACKGROUNDS_V10.fronts,
});
export const V10_BACK_TEMPLATE = Object.freeze({
  fileKey: LEGACY_PRINT_LAYOUT.fileKey,
  nodeId: "4311:139076", name: "die-cut-rear-canon-template", width: 2550, height: 3300,
  grid: Object.freeze({
  nodeId: "4311:139077",
  x: 158,
  y: 86,
  width: 2310,
  height: 3170,
  columns: 3,
  rows: 3,
  cardWidth: 738.5999755859375,
  cardHeight: 1034.0400390625
}),
  positions: Object.freeze([
  {
    x: 173.70001220703125,
    y: 97.31329345703125,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 943.7000122070312,
    y: 97.31329345703125,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 1713.699951171875,
    y: 97.31329345703125,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 173.70001220703125,
    y: 1153.97998046875,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 943.7000122070312,
    y: 1153.97998046875,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 1713.699951171875,
    y: 1153.97998046875,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 173.70001220703125,
    y: 2210.646484375,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 943.7000122070312,
    y: 2210.646484375,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  },
  {
    x: 1713.699951171875,
    y: 2210.646484375,
    width: 738.5999755859375,
    height: 1034.0400390625,
    rotation: 0
  }
].map(Object.freeze)),
  background: PRINT_BACKGROUNDS_V10.backs,
});
// Final November 13 tuning translates the approved front exactly 10 px up.
// Preserve every V10 coordinate and its Figma rounding for pinned jobs.
export const V11_PRINT_LAYOUT = Object.freeze({
  ...V10_PRINT_LAYOUT,
  version: CUTTER_LAYOUT_V11,
  top: V10_PRINT_LAYOUT.top - 10,
  grid: Object.freeze({ ...V10_PRINT_LAYOUT.grid, y: V10_PRINT_LAYOUT.grid.y - 10 }),
  positions: Object.freeze(V10_PRINT_LAYOUT.positions.map(position => Object.freeze({
    ...position, y: position.y - 10,
  }))),
  background: PRINT_BACKGROUNDS_V11.fronts,
});
export const V11_BACK_TEMPLATE = V10_BACK_TEMPLATE;
// December 10 moves the shared front grid to the owner's measured (63, 63).
// Keep the original card sizes and Figma float rounding for every saved version.
const v12DeltaX = 63 - V11_PRINT_LAYOUT.grid.x;
const v12DeltaY = 63 - V11_PRINT_LAYOUT.grid.y;
export const V12_PRINT_LAYOUT = Object.freeze({
  ...V11_PRINT_LAYOUT,
  version: CUTTER_LAYOUT_V12,
  left: V11_PRINT_LAYOUT.left + v12DeltaX,
  top: V11_PRINT_LAYOUT.top + v12DeltaY,
  grid: Object.freeze({ ...V11_PRINT_LAYOUT.grid, x: 63, y: 63 }),
  positions: Object.freeze(V11_PRINT_LAYOUT.positions.map(position => Object.freeze({
    ...position, x: position.x + v12DeltaX, y: position.y + v12DeltaY,
  }))),
  background: PRINT_BACKGROUNDS_V12.fronts,
});
export const V12_BACK_TEMPLATE = V11_BACK_TEMPLATE;
export const PRINT_LAYOUT = V12_PRINT_LAYOUT;
export const BACK_TEMPLATE = V12_BACK_TEMPLATE;
export const HOLO_PRINT_LAYOUT = PRINT_LAYOUT;
export const HOLO_BACK_TEMPLATE = BACK_TEMPLATE;

export const BACK_ART_SOURCE = Object.freeze({
  fileKey: BACK_TEMPLATE.fileKey,
  nodeId: BACK_TEMPLATE.nodeId,
  name: BACK_TEMPLATE.name,
  width: BACK_TEMPLATE.width,
  height: BACK_TEMPLATE.height,
});

// Resolve from the release pinned to the job. An omitted template retains the
// original v2 behavior for old callers and releases, even after newer tuning.
export function resolvePrintTemplates(templates) {
  if (templates === undefined)
    return {
      layout: structuredClone(LEGACY_PRINT_LAYOUT),
      backTemplate: structuredClone(LEGACY_BACK_TEMPLATE),
    };
  if (!isCutterLayout(templates?.version))
    throw new Error("Unsupported versioned print templates.");
  if ([CUTTER_LAYOUT_V8, CUTTER_LAYOUT_V9, CUTTER_LAYOUT_V10, CUTTER_LAYOUT_V11, CUTTER_LAYOUT_V12].includes(templates.version) &&
      (templates.holoFronts !== undefined || templates.holoBacks !== undefined))
    throw new Error("Shared print templates cannot contain separate holo front or back sources.");
  const sharedHolo = [CUTTER_LAYOUT_V8, CUTTER_LAYOUT_V9, CUTTER_LAYOUT_V10, CUTTER_LAYOUT_V11, CUTTER_LAYOUT_V12].includes(templates.version),
    dedicatedHolo = [CUTTER_LAYOUT_V5, CUTTER_LAYOUT_V6, CUTTER_LAYOUT_V7].includes(templates.version),
    expectedHoloFront = templates.version === CUTTER_LAYOUT_V7 ? V7_HOLO_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V6 ? V6_HOLO_PRINT_LAYOUT : V5_HOLO_PRINT_LAYOUT;
  const expectedFront = templates.version === CUTTER_LAYOUT_V12 ? V12_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V11 ? V11_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V10 ? V10_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V9 ? V9_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V8 ? V8_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V7 ? V7_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V6 ? V6_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V5 ? V5_PRINT_LAYOUT
      : templates.version === CUTTER_LAYOUT_V4 ? V4_PRINT_LAYOUT
        : templates.version === CUTTER_LAYOUT_V3 ? V3_PRINT_LAYOUT : LEGACY_PRINT_LAYOUT,
    expectedBack = templates.version === CUTTER_LAYOUT_V12 ? V12_BACK_TEMPLATE
      : templates.version === CUTTER_LAYOUT_V11 ? V11_BACK_TEMPLATE
      : templates.version === CUTTER_LAYOUT_V10 ? V10_BACK_TEMPLATE
      : templates.version === CUTTER_LAYOUT_V9 ? V9_BACK_TEMPLATE
      : templates.version === CUTTER_LAYOUT_V8 ? V8_BACK_TEMPLATE
      : templates.version === CUTTER_LAYOUT_V7 ? V7_BACK_TEMPLATE
      : dedicatedHolo ? V5_BACK_TEMPLATE
      : templates.version === CUTTER_LAYOUT_V4 ? V4_BACK_TEMPLATE
        : templates.version === CUTTER_LAYOUT_V3 ? V3_BACK_TEMPLATE : LEGACY_BACK_TEMPLATE,
    expectedTemplates = [
      ["fronts", expectedFront],
      ["backs", expectedBack],
      ...(dedicatedHolo ? [
        ["holoFronts", expectedHoloFront],
        ["holoBacks", templates.version === CUTTER_LAYOUT_V7 ? V7_HOLO_BACK_TEMPLATE : V5_HOLO_BACK_TEMPLATE],
      ] : []),
    ];
  for (const [side, expected] of expectedTemplates) {
    const saved = templates[side];
    if (
      !saved ||
      ["fileKey", "nodeId", "name", "width", "height"].some(
        (key) => saved[key] !== expected[key],
      ) ||
      (expected.grid && saved.grid !== undefined &&
        Object.entries(expected.grid).some(([key, value]) =>
          typeof value === "number"
            ? !Number.isFinite(saved.grid?.[key]) || Math.abs(saved.grid[key] - value) > 0.01
            : saved.grid?.[key] !== value,
        )) ||
      !Array.isArray(saved.positions) ||
      saved.positions.length !== 9 ||
      saved.positions.some((position, index) =>
        ["x", "y", "width", "height"].some((key) =>
          !Number.isFinite(position?.[key]) ||
          Math.abs(position[key] - expected.positions[index][key]) > 0.01,
        ) || !Number.isFinite(position.rotation ?? 0) ||
          Math.abs((position.rotation ?? 0) - (expected.positions[index].rotation ?? 0)) > 0.000001,
      )
    )
      throw new Error(`The saved ${side} print template has incorrect identity or card geometry.`);
    if (hasPrintBackgrounds(templates.version))
      validateBackground(saved.background, side, templates.version);
    else if (saved.background !== undefined)
      throw new Error("Legacy print templates cannot contain a background.");
  }
  const reference = (saved) => ({
    fileKey: saved.fileKey,
    nodeId: saved.nodeId,
    name: saved.name,
    width: saved.width,
    height: saved.height,
    positions: structuredClone(saved.positions),
    ...(saved.background ? { background: { ...saved.background } } : {}),
  });
  return {
    layout: {
      ...structuredClone(expectedFront),
      ...reference(templates.fronts),
      version: templates.version,
    },
    backTemplate: reference(templates.backs),
    ...(sharedHolo ? {
      holoLayout: {
        ...structuredClone(expectedFront),
        ...reference(templates.fronts),
        version: templates.version,
      },
      holoBackTemplate: reference(templates.backs),
    } : {}),
    ...(dedicatedHolo ? {
      holoLayout: {
        ...structuredClone(expectedHoloFront),
        ...reference(templates.holoFronts),
        version: templates.version,
      },
      holoBackTemplate: reference(templates.holoBacks),
    } : {}),
  };
}

export function validateOrderRequest(request) {
  if (
    !request ||
    typeof request.orderId !== "string" ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(request.orderId)
  )
    throw new Error("A safe, nonempty orderId is required.");
  if (
    typeof request.orderNumber !== "string" ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(request.orderNumber)
  )
    throw new Error("A safe orderNumber is required.");
  if (
    !Array.isArray(request.items) ||
    !request.items.length ||
    request.items.length > 100
  )
    throw new Error("At least one order item is required.");
  const items = new Map();
  for (const item of request.items) {
    if (
      !Object.hasOwn(PRODUCTS, item.productId) &&
      !Object.hasOwn(FIXED_PRODUCTS, item.productId)
    )
      throw new Error(
        `No manufacturing recipe for ${item.productId}. The entire order is held.`,
      );
    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 100
    )
      throw new Error("Item quantity must be between 1 and 100.");
    items.set(item.productId, (items.get(item.productId) ?? 0) + item.quantity);
  }
  const normalized = [...items]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
  if (normalized.reduce((sum, item) => sum + item.quantity, 0) > 100)
    throw new Error("At most 100 packs per production manifest.");
  return {
    orderId: request.orderId,
    orderNumber: request.orderNumber,
    items: normalized,
  };
}

export function createManufacturingManifest({
  request,
  catalog,
  artworkRelease,
  printTemplates,
  flyerVersion,
  policy = BOOSTER_POLICY,
  randomIndex,
  now = new Date().toISOString(),
  inventoryPlan,
  jobKind = "order",
}) {
  const order = validateOrderRequest(request);
  validateFlyerVersion(flyerVersion);
  const { layout, backTemplate } = resolvePrintTemplates(printTemplates);
  if (!["order", "stock"].includes(jobKind))
    throw new Error("Unknown job kind.");
  const productionItems = productionItemsForPlan(order.items, inventoryPlan);
  if (jobKind === "stock" && inventoryPlan)
    throw new Error("Stock builds cannot consume finished stock.");
  if (
    typeof artworkRelease !== "string" ||
    !/^[A-Za-z0-9._-]{1,100}$/.test(artworkRelease)
  )
    throw new Error("An explicit artwork release is required.");
  for (const item of productionItems.filter((item) => PRODUCTS[item.productId]))
    validateBoosterPool(catalog, PRODUCTS[item.productId], policy);
  const packs = [];
  for (const item of productionItems) {
    if (!PRODUCTS[item.productId]) continue;
    for (let index = 0; index < item.quantity; index++) {
      const packId = `${order.orderNumber}-${String(packs.length + 1).padStart(3, "0")}`;
      packs.push(
        generateBooster({
          catalog,
          set: PRODUCTS[item.productId],
          packId,
          policy,
          randomIndex,
        }),
      );
    }
  }
  const sheets = packs.map((pack) => ({
    sheetId: pack.packId,
    packId: pack.packId,
    set: normalizeBoosterSet(pack.set),
    fronts: {
      printerRole: "fronts",
      printerName: PRINTER_ROUTES.fronts,
      side: "fronts",
      copies: 1,
      paper: "thin-photo-paper",
      // Finished holos are picked from existing cards, not printed again.
      assetIds: pack.cards.filter((card) => !card.requiresHoloSticker).map((card) => card.printingId),
    },
    backs: {
      printerRole: "backs",
      printerName: PRINTER_ROUTES.backs,
      side: "backs",
      copies: 1,
      paper: "separate-backing-sheet",
      assetId: "standard-back-sheet",
      template: structuredClone(backTemplate),
    },
    slots: pack.cards.map((card) => ({
      printingId: card.printingId,
      slot: card.slot,
      ...layout.positions[card.slot - 1],
      ...(card.requiresHoloSticker ? { pullFinishedHolo: {
        name: card.name,
        set: card.set,
        collectorNumber: card.collectorNumber,
        setTotal: card.setTotal,
        printingId: card.printingId,
      } } : {}),
    })),
  }));
  const accessoryChecklist = [];
  for (const item of productionItems.filter(
    (item) => FIXED_PRODUCTS[item.productId],
  )) {
    for (let unit = 1; unit <= item.quantity; unit++) {
      for (const [index, assetId] of fixedSheetAssets(
        item.productId,
      ).entries()) {
        sheets.push({
          sheetId: `${order.orderNumber}-${item.productId}-${unit}-${index + 1}`,
          productId: item.productId,
          unit,
          fronts: {
            printerRole: "fronts",
            printerName: PRINTER_ROUTES.fronts,
            copies: 1,
            paper: "thin-photo-paper",
            assetId,
          },
          backs: {
            printerRole: "backs",
            printerName: PRINTER_ROUTES.backs,
            copies: 1,
            paper: "separate-backing-sheet",
            assetId: "standard-back-sheet",
            template: structuredClone(backTemplate),
          },
          slots: [],
        });
      }
      for (const assetId of productFlyerAssets(item.productId, flyerVersion)) {
        sheets.push({
          sheetId: `${order.orderNumber}-${item.productId}-${unit}-${assetId}`,
          kind: "flyer", productId: item.productId, unit,
          fronts: { printerRole: "fronts", printerName: PRINTER_ROUTES.fronts,
            side: "fronts", copies: 1, paper: "thin-photo-paper", assetId },
          slots: [],
        });
      }
    }
    for (const accessory of FIXED_PRODUCTS[item.productId].accessories)
      accessoryChecklist.push({
        ...accessory,
        id: `${item.productId}-${accessory.id}`,
        quantity: accessory.quantity * item.quantity,
      });
  }
  if (sheets.length > 500)
    throw new Error(
      "This order exceeds the 500-sheet production limit. Review it manually.",
    );
  const body = {
    schemaVersion: 1,
    ...(inventoryPlan ? { inventoryPlan } : {}),
    ...(jobKind === "stock" ? { jobKind } : {}),
    createdAt: now,
    requestHash: contentHash(order),
    order,
    catalogHash: contentHash(catalog),
    artworkRelease,
    ...(flyerVersion === undefined ? {} : { flyerVersion }),
    policy: { ...policy },
    layout,
    assembly: "separate-sheets-glued-together",
    // Omitted on older manifests, which retain their printed-holo/sticker flow.
    holoHandling: "pull-finished",
    physicalPrintVerified: false,
    packs,
    sheets,
    accessoryChecklist,
    workTicket: { printerRole: "ticket", printerName: PRINTER_ROUTES.backs },
    holoChecklist: packs.flatMap((pack) =>
      pack.cards
        .filter((card) => card.requiresHoloSticker)
        .map((card) => ({
          id: `${pack.packId}:${card.slot}`,
          packId: pack.packId,
          sheetId: pack.packId,
          printingId: card.printingId,
          name: card.name,
          set: card.set,
          collectorNumber: card.collectorNumber,
          setTotal: card.setTotal,
          slot: card.slot,
          row: card.row,
          column: card.column,
          instruction: "Pull the finished holo card and insert it into this pack. Do not pack the printed placeholder.",
        })),
    ),
  };
  return { ...body, manifestHash: contentHash(body) };
}

export function productionItemsForPlan(items, plan) {
  if (plan == null) return items;
  if (!Array.isArray(plan) || plan.length !== items.length)
    throw new Error("The finished-stock allocation does not match this order.");
  const seen = new Set();
  for (const entry of plan) {
    const item = items.find((i) => i.productId === entry.productId);
    if (
      !item ||
      seen.has(entry.productId) ||
      entry.quantity !== item.quantity ||
      !Number.isSafeInteger(entry.fromStock) ||
      entry.fromStock < 0 ||
      !Number.isSafeInteger(entry.toMake) ||
      entry.toMake < 0 ||
      entry.fromStock + entry.toMake !== item.quantity
    )
      throw new Error("Invalid finished-stock allocation.");
    seen.add(entry.productId);
  }
  return items
    .map((item) => ({
      ...item,
      quantity: plan.find((p) => p.productId === item.productId).toMake,
    }))
    .filter((item) => item.quantity > 0);
}

export function verifyManifest(manifest) {
  if (!manifest || manifest.schemaVersion !== 1)
    throw new Error("Unsupported manufacturing manifest.");
  const { manifestHash, ...body } = manifest;
  if (!manifestHash || contentHash(body) !== manifestHash)
    throw new Error(
      "Manufacturing manifest has changed. Use its original saved copy.",
    );
  if (
    manifest.requestHash !== contentHash(validateOrderRequest(manifest.order))
  )
    throw new Error("Manifest order does not match its request hash.");
  if (manifest.holoHandling !== undefined && manifest.holoHandling !== "pull-finished")
    throw new Error("Unsupported holo handling in the saved manifest.");
  validateFlyerVersion(manifest.flyerVersion);
  const flyers = manifest.sheets.filter(isFlyerSheet), expectedFlyers = [];
  for (const item of productionItemsForPlan(manifest.order.items, manifest.inventoryPlan))
    for (let unit = 1; unit <= item.quantity; unit++)
      for (const assetId of productFlyerAssets(item.productId, manifest.flyerVersion))
        expectedFlyers.push({ assetId, productId: item.productId, unit,
          sheetId: `${manifest.order.orderNumber}-${item.productId}-${unit}-${assetId}` });
  if (flyers.length !== expectedFlyers.length || new Set(manifest.sheets.map(sheet => sheet.sheetId)).size !== manifest.sheets.length ||
      manifest.sheets.some(sheet => sheet.kind !== undefined && !isFlyerSheet(sheet)) ||
      flyers.some((sheet, index) => {
        const expected = expectedFlyers[index];
        return sheet.sheetId !== expected.sheetId || sheet.productId !== expected.productId || sheet.unit !== expected.unit ||
          sheet.fronts?.assetId !== expected.assetId || sheet.fronts.printerRole !== "fronts" ||
          sheet.fronts.printerName !== PRINTER_ROUTES.fronts || sheet.fronts.copies !== 1 ||
          sheet.fronts.side !== "fronts" || sheet.fronts.assetIds !== undefined || sheet.backs !== undefined ||
          !Array.isArray(sheet.slots) || sheet.slots.length !== 0;
      })) throw new Error("The saved Starter Kit flyer pages do not match their pinned recipe.");
  return manifest;
}

export function assertRequestMatchesManifest(request, manifest) {
  verifyManifest(manifest);
  if (contentHash(validateOrderRequest(request)) !== manifest.requestHash)
    throw new Error(
      "This order already has different saved contents. Do not reroll it.",
    );
  return manifest;
}

// Refuse incomplete releases before rendering/submission. Do not filter missing
// artwork out of the random pool or substitute public previews.
export function preflightPrintAssets(manifest, release) {
  verifyManifest(manifest);
  if (release?.releaseId !== manifest.artworkRelease)
    throw new Error("Artwork release does not match the saved manifest.");
  const required = new Set(
    manifest.sheets.flatMap((sheet) => [
      ...(sheet.fronts.assetIds ?? [sheet.fronts.assetId]),
      ...(isFlyerSheet(sheet) ? [] : [sheet.backs.assetId]),
    ]),
  );
  const errors = [];
  const cardSheets = manifest.sheets.filter(sheet => !isFlyerSheet(sheet));
  if (manifest.flyerVersion !== undefined && manifest.flyerVersion !== release.flyerVersion)
    errors.push("The saved flyers require their matching pinned artwork recipe.");
  if (
    [CUTTER_LAYOUT_V4, CUTTER_LAYOUT_V5, CUTTER_LAYOUT_V6, CUTTER_LAYOUT_V7, CUTTER_LAYOUT_V8, CUTTER_LAYOUT_V9, CUTTER_LAYOUT_V10, CUTTER_LAYOUT_V11, CUTTER_LAYOUT_V12].includes(release.printTemplates?.version) &&
    manifest.layout.version !== release.printTemplates.version
  )
    errors.push("The full-page Canon artwork requires its matching versioned release templates; it cannot be cropped as a legacy back.");
  if (hasPrintBackgrounds(manifest.layout.version)) {
    try {
      const templates = resolvePrintTemplates(release.printTemplates);
      if (templates.layout.version !== manifest.layout.version)
        throw new Error("The saved background layout requires its matching versioned release templates.");
      validateBackground(manifest.layout.background, "fronts", manifest.layout.version);
      for (const sheet of cardSheets)
        validateBackground(sheet.backs.template?.background, "backs", manifest.layout.version);
    } catch (error) {
      errors.push(error.message);
    }
    if (cardSheets.length)
      for (const background of Object.values(backgroundsForLayout(manifest.layout.version)))
        required.add(background.assetId);
  } else if (
    manifest.layout.background !== undefined ||
    cardSheets.some((sheet) => sheet.backs.template?.background !== undefined)
  ) {
    errors.push("Legacy print manifests cannot contain a background.");
  }
  for (const id of required) {
    const asset = release.assets?.[id];
    const side = backgroundSide(id, manifest.layout.version);
    if (isFlyerAsset(id)) {
      const source = FLYER_SOURCES.find(item => item.id === id);
      if (asset?.kind !== "flyer" || asset.nodeId !== source.nodeId)
        errors.push(`${id}: the verified native flyer source is required`);
    }
    if (side) {
      try {
        validateBackgroundAsset(asset, side, manifest.layout.version);
      } catch (error) {
        errors.push(error.message);
      }
      continue;
    }
    if (!validFixedSheetOutputPositions(asset, id))
      errors.push(`${id}: valid linked fixed-sheet output positions are required`);
    if (!asset?.path || !/^[a-f0-9]{64}$/.test(asset.sha256 ?? ""))
      errors.push(`${id}: missing private asset or checksum`);
    else if (
      id === "standard-back-sheet" || id.startsWith("sheet-") || isFlyerAsset(id)
        ? asset.width !== 2550 || asset.height !== 3300
        : asset.width < 720 ||
          asset.height < 1008 ||
          Math.abs(asset.width / asset.height - 5 / 7) > 0.003
    )
      errors.push(`${id}: incorrect dimensions or insufficient resolution`);
    if (
      isCutterLayout(manifest.layout.version) &&
      id.startsWith("sheet-") &&
      !validFixedSheetPositions(asset?.positions, id)
    ) errors.push(`${id}: valid source card positions are required for the cutting template`);
  }
  return {
    ready: errors.length === 0,
    errors,
    requiredAssetIds: [...required],
  };
}
