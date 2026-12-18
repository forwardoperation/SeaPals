import { displayColonies, reefCoralIdentity, reefHash, reefSpecies, REEF_SCHOOL_CAPACITY } from './livingReefState.mjs';

const habitatArena = {
  'rock-arch': 'reef', 'coral-reef': 'reef', 'marine-sanctuary': 'reef',
  'drop-off': 'reef', 'ship-wreck': 'reef', 'open-ocean': 'open-ocean', abyss: 'deep',
};
const residents = {
  'open-ocean': ['blue-whale', 'oceanic-manta-ray', 'great-barracuda','bottlenose-dolphin','ocean-sunfish'],
  // These three set-list specimens have no playable card in this ruleset.
  deep: ['yeti-crab', 'hatchetfish', 'bloody-belly-comb-jelly'],
};

export function habitatAdded(previous, next) {
  if (!previous || previous.paused || next.paused || previous.arena !== next.arena) return false;
  return next.snapshot.habitats.some(h => habitatArena[h.cardId] === next.arena
    && !previous.snapshot.habitats.some(old => old.id === h.id && old.cardId === h.cardId));
}

// Pure presentation projection. A replay or camera change can reconstruct the
// whole habitat without synthesizing a card play or advancing the game RNG.
export function reefPopulation(state) {
  const { snapshot, arena, theme } = state;
  const habitats = (snapshot.habitats ?? []).map(h => ({ ...h }));
  const thriving = habitats.some(h => habitatArena[h.cardId] === arena);
  const requests = new Map(), creatures = [];
  // Replays and the isolated scene preview can also supply instance-based
  // snapshots. Keep their hosted animals attached to the shared colony.
  const hostIds=new Map(snapshot.corals.map(c=>[c.id,reefCoralIdentity(c)]));
  function school(key, count, settled = false) {
    if (theme.hideCreatures || count <= 0) return;
    const old = requests.get(key);
    requests.set(key, { key, count: Math.max(old?.count ?? 0, count), settled: !!old?.settled || settled });
  }
  for (const [id, key, count] of [['sardine-run','searealm-sardine-ball',360], ['krill-ball','searealm-krill-bloom',420]]) {
    const event = snapshot.events?.find(item => item.id === id);
    if (event?.persistent || id === theme.id) school(key, count * (event?.remaining ?? 1), true);
  }
  for (const entry of snapshot.creatures) {
    const ball = /^((?:sardine|anchovy|silverside|herring)-ball|krill-bloom)-(?:base|stage-?([12]))$/.exec(entry.cardId);
    if (ball) {
      school('searealm-' + ball[1], 60 + 45 * Number(ball[2] ?? 0), !!entry.settled);
      continue;
    }
    if (entry.cardId === 'blue-tang') school('blue-tang-school', 24);
    const resident={...entry};
    if(entry.coralId&&hostIds.has(entry.coralId))resident.coralId=hostIds.get(entry.coralId);
    creatures.push(resident);
  }
  if (theme.id === 'nutrient-rich') school(arena === 'deep' ? 'searealm-krill-bloom' : 'searealm-herring-ball', 150, true);
  let jelly = theme.jelly;
  // On the reef the reward is rooted growth. No new animal or school is
  // implied by a habitat, and two played habitats never stack the size bonus.
  const coralHabitat = thriving && arena === 'reef';
  if (thriving && !coralHabitat && !theme.hideCreatures) {
    if (arena === 'open-ocean') school('searealm-herring-ball', 125, true);
    else { jelly = Math.max(18, jelly ?? 0); school('searealm-krill-bloom', 90, true); }
    for (const cardId of residents[arena]) {
      if (creatures.some(item => item.cardId === cardId)) continue;
      const id = 'habitat:' + cardId;
      const species = reefSpecies({ id: cardId });
      creatures.push({ id, side: 'habitat', cardId, species, large: ['ray','shark','whale'].includes(species), seed: reefHash(id) });
    }
  }
  // One phone budget across simultaneous events, residents and played schools.
  const schools = [...requests.values()];
  const total = schools.reduce((n, group) => n + group.count, 0);
  if (total > REEF_SCHOOL_CAPACITY) {
    for (const group of schools) group.count = Math.floor(group.count * REEF_SCHOOL_CAPACITY / total);
  }
  const fish = schools.reduce((n, group) => n + group.count, 0);
  return { ...state, thriving, coralHabitat, schools, theme: { ...theme, fish, jelly: theme.hideCreatures ? 0 : jelly },
    snapshot: { habitats, corals: displayColonies(snapshot.corals), creatures } };
}

// A single expanding pearl of sunlight followed by a long, soft afterglow.
// Drive from the scene clock so backgrounding the app pauses the reveal.
export function habitatLight(age) {
  if (age < 0 || age >= 2.7) return 0;
  const t = age < .58 ? age / .58 : Math.max(0, (2.7 - age) / 2.12);
  return t * t * (3 - 2 * t);
}
