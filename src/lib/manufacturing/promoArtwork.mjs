// Native Figma pixels from the Promos page. The printer scales this whole
// frame, including its text field, into each calibrated Epson front slot.
export const PROMO_INSERT_VERSION = "reef-dive-promo-v3";

export function supportsPromoPrintVersion(version, kind) {
  if (kind === "order") return version === PROMO_INSERT_VERSION || version === "reef-dive-promo-v2";
  return kind === "manual" && version === PROMO_INSERT_VERSION;
}

export const PROMO_ARTWORK = Object.freeze({
  id: "free-dive-pack-promo",
  kind: "promo",
  nodeId: "4739:19175",
  width: 739,
  height: 1034,
  codeBoxNodeId: "4739:19216",
  codeBox: Object.freeze({ x: 80, y: 275, width: 579, height: 153 }),
  headline: Object.freeze({ nodeId: "4739:19176", text: "Earn 6 Reef Dive Packs!" }),
  terms: Object.freeze({ nodeId: "4739:19218",
    text: "Buy a Starter Kit in the SeaRealm online store and enter this code at checkout. One code per order. Valid for 30 days." }),
});

export function validPromoAsset(asset) {
  const { kind, nodeId, width, height } = PROMO_ARTWORK;
  return asset?.kind === kind && asset.nodeId === nodeId &&
    asset.width === width && asset.height === height;
}

export function validatePromoFrame(node) {
  const field = node?.children?.find(child => child.id === PROMO_ARTWORK.codeBoxNodeId);
  const box = field?.absoluteBoundingBox, frame = node?.absoluteBoundingBox;
  const expected = PROMO_ARTWORK.codeBox;
  if (node?.id !== PROMO_ARTWORK.nodeId || node.type !== "FRAME" || !node.clipsContent ||
      node.visible === false || (node.rotation ?? 0) !== 0 ||
      field?.type !== "RECTANGLE" || field.visible === false || (field.rotation ?? 0) !== 0 ||
      frame?.width !== PROMO_ARTWORK.width || frame.height !== PROMO_ARTWORK.height ||
      !box || ![box.x, box.y, frame.x, frame.y].every(Number.isFinite) ||
      Math.abs(box.x - frame.x - expected.x) > 0.01 ||
      Math.abs(box.y - frame.y - expected.y) > 0.01 ||
      box.width !== expected.width || box.height !== expected.height)
    throw new Error("The promo frame or its printed code field has moved. Verify the Figma source before publishing.");
  for (const { nodeId, text } of [PROMO_ARTWORK.headline, PROMO_ARTWORK.terms]) {
    const layer = node.children.find(child => child.id === nodeId);
    if (layer?.type !== "TEXT" || layer.visible === false || layer.characters?.replace(/\s+/g, " ").trim() !== text)
      throw new Error("The Figma promo must show the current six-pack Starter Kit offer before publishing.");
  }
}
