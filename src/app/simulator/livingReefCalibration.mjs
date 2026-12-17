// Measured from placed instances in Moorea_ForeReef, not the Tripo model bounds.
// Client X/Y/Z = Unreal X/Z/Y in metres, relative to the capture centre/seabed.
export const REEF_SUN_TO_LIGHT = [0.527282, 0.743145, 0.411958];
export const REEF_CORAL_METRES = {
  branch: { diameter: .5966164268079373, height: .5028848408129534 },
  boulder: { diameter: .5107761737519808, height: .36957227335286234 },
  plate: { diameter: .9341962670664017, height: .7152518655913013 },
};

// Preserve species proportions throughout growth. The last upgrade should read
// even beside a fully grown neighbour, from either of the two reef cameras.
const colonyGrowth = [.90, 1.12, 1.58];
export function coralDimensions(form, stage = 0, authoredDimensions = null, habitat = false) {
  // New owned species keep their authored proportions; the original Unreal
  // measurements remain the default for the previously calibrated models.
  const source = Number.isFinite(authoredDimensions?.diameter) && authoredDimensions.diameter > 0
    && Number.isFinite(authoredDimensions?.height) && authoredDimensions.height > 0
    ? authoredDimensions : REEF_CORAL_METRES[form] ?? REEF_CORAL_METRES.branch;
  const growth = colonyGrowth[Math.min(2, Math.max(0, Math.trunc(Number(stage) || 0)))] * (habitat ? 1.15 : 1);
  return { diameter: source.diameter * growth, height: source.height * growth };
}

export function reefViewport(frame, aspect) {
  const width = (Number(frame?.camera?.orthoWidthCm) || 3200) / 100;
  const sourceAspect = frame ? frame.width / frame.height : aspect;
  // Match the backdrop's 2% refraction guard exactly; one unit stays one metre
  // across portrait, landscape and cover crops.
  const depth = Math.min(width / sourceAspect, width / aspect) / 1.02;
  return { width: depth * aspect, depth };
}
