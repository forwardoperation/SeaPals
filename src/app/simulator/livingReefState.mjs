// Presentation only. Never consumes the match's random stream or changes rules.
export const REEF_ARENAS = [
  { id: "reef", name: "The reef" },
  { id: "open-ocean", name: "Open ocean" },
  { id: "deep", name: "The deep" },
];

const clear = { water: "#1069ad", floor: "#a6b997", light: "#e9fff2", brightness: 2.2, fog: .008, current: .16, fish: 45, sharks: 0, jelly: 0, coral: "#ffffff", particles: .25 };
export const REEF_SCHOOL_CAPACITY = 420;
export const REEF_CONDITIONS = {
  "clear-water": { ...clear, name: "Clear water" },
  "abundant-sunlight": { ...clear, name: "Abundant sunlight", brightness: 3.8, water: "#129da7", floor: "#d0d3a2" },
  "murky-water": { ...clear, name: "Murky water", water: "#185e4e", floor: "#546d40", light: "#97b97e", brightness: 1.3, fog: .055, fish: 10, sharks: 3, particles: .85 },
  "bleak-overcast": { ...clear, name: "Bleak overcast", water: "#254856", light: "#91b1bf", brightness: 1.1, fish: 20 },
  undertow: { ...clear, name: "Undertow", current: 1.5, particles: .7 },
  "algae-bloom": { ...clear, name: "Algae bloom", water: "#227a56", floor: "#819b47", coral: "#86ad5c", particles: 1, fish: 20 },
  "jelly-field": { ...clear, name: "Jelly field", water: "#084353", brightness: 1.4, jelly: 15, fish: 12 },
  "severe-coral-bleaching": { ...clear, name: "Coral bleaching", coral: "#eee6d7", bleach: 1, fish: 12 },
  "fishing-nets": { ...clear, name: "Fishing nets", nets: true, fish: 12 },
  "coral-disease": { ...clear, name: "Coral disease", coral: "#79533b", disease: 1, fish: 12 },
  hurricane: { ...clear, name: "Hurricane", water: "#082c36", floor: "#3b615c", light: "#8bafc1", brightness: .65, fog: .04, current: 3.4, fish: 6, particles: 1, storm: true },
  "red-tide": { ...clear, name: "Red tide", water: "#8a231c", floor: "#ac6343", light: "#ffb48b", brightness: 1.5, fog: .035, fish: 0, sharks: 0, hideCreatures: true, particles: .9 },
  "sardine-run": { ...clear, name: "Sardine run", fish: 360, school: true },
  "krill-ball": { ...clear, name: "Krill bloom", fish: 420, school: true, krill: true, particles: .8 },
  // These artwork concepts are supported without adding them to the rules deck.
  "nutrient-rich": { ...clear, name: "Nutrient rich", fish: 150, brightness: 3.2, particles: .55 },
  midnight: { ...clear, name: "Midnight", water: "#020e2c", floor: "#122d45", light: "#5299ee", brightness: .75, jelly: 12, fish: 18 },
};

export function reefTheme(condition, arena = "reef") {
  const id = typeof condition === "string" ? condition : condition?.id;
  const base = arena === "deep" ? { ...clear, water: "#031326", floor: "#142937", light: "#489fdb", brightness: .9, fish: 14, jelly: 8 }
    : arena === "open-ocean" ? { ...clear, water: "#07557c", floor: "#165977", brightness: 2, fish: 60 } : clear;
  const theme = { ...base, ...(id && REEF_CONDITIONS[id] ? REEF_CONDITIONS[id] : {}), id: REEF_CONDITIONS[id] ? id : "clear-water", name: REEF_CONDITIONS[id]?.name ?? "Clear water" };
  if (arena === "deep" && REEF_CONDITIONS[id] && id !== "midnight") {
    const darken = hex => `#${hex.slice(1).match(/../g).map(channel => Math.round(parseInt(channel, 16) * .5).toString(16).padStart(2, "0")).join("")}`;
    theme.water = darken(theme.water); theme.floor = darken(theme.floor); theme.brightness *= .45;
  }
  return theme;
}

export function reefHash(value) {
  let hash = 2166136261;
  for (const char of String(value)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  // Final avalanche keeps adjacent entity IDs from producing nearly identical
  // positions, headings and timing while retaining deterministic presentation.
  hash ^= hash >>> 16; hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15; hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967296;
}

export function reefSpecies(card) {
  const id = card?.id ?? "";
  if (/shark|barracuda|^great-white$|^hammerhead$/.test(id)) return "shark";
  if (/dolphin/.test(id)) return "dolphin";
  if (/whale|orca/.test(id)) return "whale";
  if (/(?:^|-)ray(?:-|$)|manta|deep-sea-skate/.test(id)) return "ray";
  if (/jelly|^man-o-war$/.test(id)) return "jelly";
  if (/turtle/.test(id)) return "turtle";
  if (/octopus|squid/.test(id)) return "octopus";
  return "fish";
}

// The live scene uses shared underwater light without dynamic cast shadows.
export function reefCastsShadow() {
  return false;
}

export function reefCoralForm(card) {
  const id = card?.id ?? "";
  if (/brain|boulder|star|lobe|massive/.test(id)) return "boulder";
  if (/lettuce|plate|table|mushroom/.test(id)) return "plate";
  if (/fan|sea-whip|gorgonian/.test(id)) return "fan";
  if (/pillar|tube/.test(id)) return "pillar";
  return "branch";
}

// Both players share a colony. Preserve hyphenated reef IDs and the
// underscore spelling used by the deep set.
export function reefCoralType(card) {
  const id = typeof card === 'string' ? card : card?.cardId ?? card?.id ?? '';
  return String(id).replace(/(?:[-_]base|[-_]stage[-_]?[012])$/, '');
}

export function reefCoralIdentity(card) {
  return `coral:${reefCoralType(card)}`;
}

export function displayColonies(entries) {
  const byType=new Map();
  for(const entry of entries){
    const type=reefCoralType(entry),id=reefCoralIdentity(entry);
    const previous=byType.get(type);
    if(!previous||entry.stage>previous.stage||(entry.stage===previous.stage&&entry.cardId<previous.cardId)){
      byType.set(type,{...entry,id,type,side:'shared',seed:reefHash(id)});
    }
  }
  return [...byType.values()].sort((a,b)=>a.type.localeCompare(b.type));
}

/** Euler offsets in radians. Hard skeletons remain planted in every weather. */
export function reefCoralSway(form, theme = {}, clock = 0, phase = 0) {
  if (form !== "fan" && form !== "soft") return { x: 0, z: 0 };
  const time = Number.isFinite(clock) ? clock : 0;
  const offset = Number.isFinite(phase) ? phase : 0;
  const rawCurrent = Number(theme?.current);
  const current = Number.isFinite(rawCurrent) ? Math.max(0, Math.min(3.4, rawCurrent)) : 0;
  const amplitude = Math.min(.035, .012 + current * .008);
  const rate = 1 + Math.min(1, current) * .18;
  return {
    x: Math.sin(time * .63 * rate + offset) * amplitude * .6,
    z: Math.sin(time * .83 * rate + offset * .79 + .4) * amplitude * .8,
  };
}

/** Project only public, played cards. Stable identity survives upgrades and movement. */
export function buildReefSnapshot({ player, opponent, cardsById = {}, persistentConditionIds = [] }) {
  const foundations = [], creatures = [], habitats = [], seen = new Set();
  for (const [side, state] of [["player", player], ["opponent", opponent]]) {
    if (!state) continue;
    (state.habitatInstances ?? state.habitats ?? []).forEach((entry, index) => {
      const cardId = typeof entry === "string" ? entry : entry?.cardId;
      if (cardId) habitats.push({ cardId, id: `${side}:${entry.instanceId ?? entry.id ?? cardId + ":" + index}` });
    });
    const addCreature = (entry, fallback, coralId) => {
      if (!entry) return;
      const cardId = typeof entry === "string" ? entry : entry.cardId;
      const card = cardsById[cardId];
      if (!card || card.kind !== "creature") return;
      const id = `${side}:${entry.instanceId ?? entry.cardInstanceId ?? fallback}`;
      if (seen.has(id)) return;
      seen.add(id);
      creatures.push({ id, cardId, side, ...(coralId ? {coralId} : {}), species: reefSpecies(card), category: card.category, large: card.category === "apex" || /whale|manta/.test(cardId), seed: reefHash(id) });
      (entry.hostedCardIds ?? []).forEach((hosted, index) => addCreature(
        typeof hosted === "string" && entry.hostedCardInstanceIds?.[index]
          ? { cardId: hosted, instanceId: entry.hostedCardInstanceIds[index] } : hosted,
        `${id}:hosted:${index}`,
        coralId,
      ));
    };
    for (const [index, foundation] of (state.corals ?? []).entries()) {
      const card = cardsById[foundation.cardId];
      const id = `${side}:${foundation.id ?? foundation.instanceId ?? `coral:${index}`}`;
      const colonyId=card?.kind==='coral'?reefCoralIdentity(card):undefined;
      if (colonyId) {
        const stage=Math.max(0,Math.min(2,Number(card.stage) || Number(/stage[-_]?([12])$/.exec(card.id)?.[1]) || 0));
        foundations.push({cardId:card.id,stage,form:reefCoralForm(card)});
      }
      else addCreature(foundation, id);
      (foundation.slots ?? []).forEach((slot, i) => addCreature(slot, `${id}:slot:${slot?.id ?? i}`, colonyId));
    }
    (state.reefCreatureInstances ?? state.reefCreatures ?? []).forEach((entry, i) => addCreature(entry, `reef:${i}`));
    (state.orphanCreatures ?? state.orphanCreatureInstances ?? []).forEach((entry, i) => addCreature(entry, `orphan:${i}`));
  }
  // A density discount is spent separately by each player. Expose only the
  // remaining share, never the private card that consumed it.
  const seats = [player, opponent].filter(Boolean);
  const events = ["sardine-run", "krill-ball"].map(id => ({
    id, persistent: persistentConditionIds.includes(id),
    remaining: seats.length ? seats.filter(seat => !seat.conditionDensityUses?.[id]).length / seats.length : 1,
  }));
  return { corals:displayColonies(foundations), creatures, habitats, events };
}
