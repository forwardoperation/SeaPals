const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const ease = (a,b,value) => {const q=clamp((value-a)/(b-a),0,1);return q*q*(3-2*q);};

export const WHALE_STROKE_SECONDS = 5.2;
export const WHALE_CRUISE_SPEED = .15555555555555556;

// glTF rest coordinates: Y up, nose toward -Z, one body length. All bind
// rotations are identity; translations below are absolute joint pivots.
export const WHALE_RIG = [
  ['Whale_body', null, [0, 0, -.17]],
  ['Whale_head', 'Whale_body', [0, 0, -.30]],
  ['Whale_spine_01', 'Whale_body', [0, 0, -.08]],
  ['Whale_spine_02', 'Whale_spine_01', [0, 0, .04]],
  ['Whale_spine_03', 'Whale_spine_02', [0, 0, .16]],
  ['Whale_spine_04', 'Whale_spine_03', [0, 0, .26]],
  ['Whale_spine_05', 'Whale_spine_04', [0, 0, .33]],
  ['Whale_spine_06', 'Whale_spine_05', [0, 0, .38]],
  ['Whale_peduncle', 'Whale_spine_06', [0, 0, .405]],
  ['Whale_flukes', 'Whale_peduncle', [0, 0, .418]],
  ['Whale_fluke_L', 'Whale_flukes', [-.064, 0, .45]],
  ['Whale_fluke_R', 'Whale_flukes', [.064, 0, .45]],
  ['Whale_pectoral_L', 'Whale_body', [-.05, -.018, -.25]],
  ['Whale_pectoral_R', 'Whale_body', [.05, -.018, -.25]],
  ['Whale_pectoral_tip_L', 'Whale_pectoral_L', [-.102, -.025, -.19]],
  ['Whale_pectoral_tip_R', 'Whale_pectoral_R', [.102, -.025, -.19]],
];

const SPINE_AMPLITUDES = [1.25, 2.55, 4.9, 8.4, 13.2, 18.4, 23.5];
const SPINE_DELAYS = [.32, .68, 1.09, 1.55, 2.00, 2.42, 2.77];
const SPINE_DISTANCE = [.09, .21, .33, .43, .50, .55, .575];

/** Smooth effort bouts followed by a coast. Different long periods keep the
 * same whale from replaying an identical five-second gesture on every stroke.
 */
export function whaleStrokePlan(time=0,seed=.5,drive=WHALE_CRUISE_SPEED,out={}) {
  const t=finite(time),s=finite(seed,.5);
  const slow=Math.sin(t*.24+s*TAU)+.32*Math.sin(t*.071+s*11.7);
  const glide=(1-ease(-.8,-.1,slow))*(1-.82*ease(.22,.55,drive))*ease(0,3,t);
  out.glide=glide;out.power=1-glide;out.trim=.65*Math.sin(t*.43+s*4.7)+.35*Math.sin(t*.19+s*9.1);
  out.cadence=1+.025*Math.sin(t*.17+s*7.3);return out;
}

/** Shared by runtime control and the reproducible fallback glTF animation. */
export function whaleLocalPose(phase, {
  amplitude = 1, turnRate = 0, pitch = 0, speedBodyLengths = WHALE_CRUISE_SPEED, trim = 0, glide = 0,
} = {}, out = new Float64Array(WHALE_RIG.length * 3)) {
  const amp = clamp(finite(amplitude, 1), .18, 1.4);
  const turn = clamp(finite(turnRate), -.7, .7);
  const incline = clamp(finite(pitch), -.45, .45);
  const speed = Math.max(.08, finite(speedBodyLengths, WHALE_CRUISE_SPEED));
  const steer = Math.tanh(turn * 2);
  out.fill(0);
  const set = (i, x, y = 0, z = 0) => { out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z; };

  // The cranium is steady, but is not disconnected from the body. A restrained
  // shoulder response precedes the wave; the head counters part of that pitch.
  const shoulder = RAD * .95 * amp * Math.sin(phase + .28);
  const bank = RAD * 9 * Math.tanh(turn * 2.8);
  set(0, shoulder, 0, bank + RAD * .65 * amp * Math.sin(phase - .48));
  set(1, -RAD * .42 * amp * Math.sin(phase + .48), RAD * .5 * steer);

  // Specify absolute tangents, then remove inherited bend. Summing absolute
  // rotations at each joint would overbend the tail and create a rubber eel.
  let previousPitch = shoulder, previousYaw = 0;
  for (let i = 0; i < SPINE_AMPLITUDES.length; i++) {
    const wave = phase - SPINE_DELAYS[i];
    const tangent = RAD * SPINE_AMPLITUDES[i] * amp * (Math.sin(wave) + .045 * Math.sin(2 * wave + .3));
    const curve = clamp(-turn * SPINE_DISTANCE[i] / speed * .24, -.20, .20);
    set(i + 2, tangent - previousPitch, curve - previousYaw);
    previousPitch = tangent; previousYaw = curve;
  }

  // Flukes feather about the caudal root; their outer spans trail under load.
  // This is dorsoventral cetacean propulsion, not a fish's lateral tail wag.
  const tailPhase = phase - 2.77;
  set(9, RAD * 22 * amp * Math.cos(tailPhase + .30));
  set(10, RAD * 2.5 * amp * Math.cos(tailPhase - .2), 0, -RAD * 6.2 * amp * Math.sin(tailPhase - .45)+RAD*.45*trim);
  set(11, RAD * 2.5 * amp * Math.cos(tailPhase - .2), 0, RAD * 6.2 * amp * Math.sin(tailPhase - .45)+RAD*.45*trim);

  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    const finPhase = phase + .55 + side * .15 * steer;
    const load = 1 + side * .23 * steer;
    set(12 + i,
      RAD * 5.5 * Math.cos(finPhase - .3) * amp + incline * .22 + RAD*.7*trim,
      side * (RAD * 2.2 * Math.sin(finPhase - .5) * amp - RAD*1.2*glide) + steer * .035,
      side * (RAD * 8.5 * Math.sin(finPhase) * amp * load + incline * .25) + steer * .045 + RAD*.6*trim);
    set(14 + i,
      -RAD * 4 * Math.cos(finPhase - .65) * amp,
      0,
      -side * RAD * 5.2 * Math.sin(finPhase - .8) * amp * load);
  }
  return out;
}

/**
 * Owns local bone rotations only. The parent owns heading and velocity pitch;
 * this controller owns turn bank and stroke roll. Do not also bank the parent.
 * A missing/older rig returns null so the caller can use its AnimationMixer.
 */
export function createWhalePose({ THREE, object, seed = .5 }) {
  if (!THREE || !object) return null;
  const byName = new Map(); object.traverse(node => { if (node.isBone) byName.set(node.name, node); });
  const bones = WHALE_RIG.map(([name]) => byName.get(name));
  if (bones.some(bone => !bone)) return null;
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  const angles = new Float64Array(bones.length * 3);
  const stats = { phase: 0, strokeHz: 1 / WHALE_STROKE_SECONDS, amplitude: 1, bones: bones.length, bankOwner: 'controller',glide:0,activity:'power',bank:0 };
  let disposed = false, initialized = false, lastCycle, phase = 0,clock=0;
  let effort = WHALE_CRUISE_SPEED, speed = WHALE_CRUISE_SPEED, turn = 0, incline = 0;
  let trim=0,glide=0;
  const plan={};

  function apply() {
    whaleLocalPose(phase, { amplitude: stats.amplitude, turnRate: turn, pitch: incline, speedBodyLengths: speed,trim,glide }, angles);
    stats.bank=angles[2];
    for (let i = 0; i < bones.length; i++) {
      euler.set(angles[i * 3], angles[i * 3 + 1], angles[i * 3 + 2]);
      bones[i].quaternion.setFromEuler(euler);
    }
  }
  return {
    stats,
    update({ delta = 0, moving = true, time = 0, speedBodyLengths = WHALE_CRUISE_SPEED,
      driveBodyLengths = speedBodyLengths, turnRate = 0, pitch = 0, cycle = 0 } = {}) {
      if (disposed || (!moving&&initialized)) return stats;
      const dt = moving ? clamp(finite(delta), 0, .1) : 0;
      const drive = clamp(finite(driveBodyLengths, WHALE_CRUISE_SPEED), 0, 1);
      const actualSpeed = clamp(finite(speedBodyLengths, WHALE_CRUISE_SPEED), 0, 1);
      const wrapping = initialized && cycle !== lastCycle;
      clock+=dt;
      if (!initialized || wrapping) {
        // cycle is an offscreen route index, never a stroke angle.
        phase = 0; effort = drive; speed = actualSpeed; turn = finite(turnRate); incline = finite(pitch);
        initialized = true; lastCycle = cycle;
      } else if (dt > 0) {
        const blend = 1 - Math.exp(-dt * 2.1);
        effort += (drive - effort) * blend;
        speed += (actualSpeed - speed) * blend;
        turn += (clamp(finite(turnRate), -.7, .7) - turn) * blend;
        incline += (clamp(finite(pitch), -.45, .45) - incline) * blend;
      }
      if (dt > 0 || wrapping || stats.phase === 0) {
        whaleStrokePlan(clock,seed,effort,plan);
        glide=plan.glide;trim=plan.trim;
        // The phase keeps advancing through the coast. The flukes settle near
        // neutral as stroke strength fades; no held-key jump starts the next bout.
        stats.strokeHz = (1 / WHALE_STROKE_SECONDS) * clamp(.72 + 1.8 * effort, .74, 1.65) * plan.cadence * (.30+.70*plan.power);
        stats.amplitude = clamp((.76+1.55*effort)*(.25+.75*plan.power),.20,1.3);
        // A brisk transit needs enough fluke cycles to account for the
        // distance covered. Even on a coast, keep the lobes working at speed.
        stats.strokeHz=Math.max(stats.strokeHz,Math.min(.37,speed*1.12));
        stats.amplitude=Math.max(stats.amplitude,Math.min(.94,Math.max(0,speed-.10)*4.6));
        stats.glide=glide;stats.activity=glide>.6?'glide':glide>.2?'recovery':'power';
      }
      if (dt > 0) phase += TAU * stats.strokeHz * dt;
      stats.phase = phase;
      apply();
      return stats;
    },
    dispose() { disposed = true; byName.clear(); bones.length = 0; },
  };
}
