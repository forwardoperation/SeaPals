// Measured from placed instances in Moorea_ForeReef, not the Tripo model bounds.
// Client X/Y/Z = Unreal X/Z/Y in metres, relative to the capture centre/seabed.
export const REEF_SUN_TO_LIGHT = [0.527282, 0.743145, 0.411958];
export const REEF_CORAL_METRES = {
  branch: { diameter: .5966164268079373, height: .5028848408129534 },
  boulder: { diameter: .5107761737519808, height: .36957227335286234 },
  plate: { diameter: .9341962670664017, height: .7152518655913013 },
};

export function coralDimensions(form, stage = 0) {
  const source = REEF_CORAL_METRES[form] ?? REEF_CORAL_METRES.branch;
  const growth = .9 + Math.min(2, Math.max(0, Number(stage) || 0)) * .1;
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
