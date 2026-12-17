const TAU = Math.PI * 2;
const fract = value => value - Math.floor(value);

/** One isolated strike per 11.8-second window, with a crisp attack and no strobe train. */
export function stormLightning(clock = 0, moving = false, storm = false) {
  if (!moving || !storm || !Number.isFinite(clock) || clock < 0) return 0;
  const period = 11.8;
  const cycle = Math.floor(clock / period);
  const offset = 2.35 + fract(Math.sin(cycle * 127.1) * 43758.5453) * 2.7;
  const age = clock - cycle * period - offset;
  if (age < 0 || age > 1.5) return 0;
  if (age < .018) return age / .018;
  const decay = age - .018;
  return .84 * Math.exp(-decay / .095) + .16 * Math.exp(-decay / .34);
}

/** Metre-scale coherent water displacement shared by every caustic receiver. */
export function waterSwell(theme = {}, clock = 0) {
  const storm = !!theme.storm;
  const active = storm || theme.id === 'undertow';
  if (!active) return { x: 0, z: 0, compression: 1 };
  const time = Number.isFinite(clock) ? clock : 0;
  const phase = time * TAU / (storm ? 6.4 : 9.5);
  const wave = Math.sin(phase) + .16 * Math.sin(phase * .5);
  const amplitude = storm ? 2.7 : 1.35;
  return {
    x: wave * amplitude * .86,
    z: wave * amplitude * .51,
    compression: 1 + Math.cos(phase) * (storm ? .10 : .045),
  };
}
