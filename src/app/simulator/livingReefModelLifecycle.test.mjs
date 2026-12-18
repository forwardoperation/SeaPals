import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./livingReefRenderer.mjs', import.meta.url), 'utf8');
function rendererFunction(name, next) {
  const start = source.indexOf(`  function ${name}(`);
  const end = source.indexOf(`  function ${next}(`, start + 1);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

test('model pruning protects board, strike, detached prey, school and weather ownership', () => {
  let retained;
  vm.runInNewContext(`${rendererFunction('pruneModels', 'loadDefinition')} pruneModels();`, {
    warmingModels: new Set(['replay.glb']),
    scene: { traverse(visit) {
      for (const reefAssetUrl of ['coral.glb', 'fish.glb', 'strike-prey.glb']) visit({ userData: { reefAssetUrl } });
      visit({ userData: {} });
    } },
    departed: new Map([['prey', { asset: 'detached-prey.glb' }]]),
    schoolRoots: new Map([['herring', { userData: { reefAssetUrl: 'herring.glb' } }]]),
    wildlifeEffects: { jellySource: 'authored' },
    modelDefinitions: [{ key: 'jellyfish', url: 'jelly.glb' }, { key: 'unused', url: 'unused.glb' }],
    templates: { prune(keys) { retained = [...keys]; } },
  });
  assert.deepEqual(retained.sort(), ['replay.glb', 'coral.glb', 'fish.glb', 'strike-prey.glb',
    'detached-prey.glb', 'herring.glb', 'jelly.glb'].sort());
});

test('school removal releases its motion bindings and owned buffers once, leaving templates alone', () => {
  const calls = [];
  const geometry = { dispose() { calls.push('geometry'); } };
  const root = { userData: { reefAssetUrl: 'herring.glb' } };
  const pieces = [1, 2].map(id => ({ geometry,
    removeFromParent() { calls.push(`detach-${id}`); }, dispose() { calls.push(`instance-${id}`); },
  }));
  const schools = new Map([['herring', pieces]]), schoolRoots = new Map([['herring', root]]);
  vm.runInNewContext(`${rendererFunction('releaseSchool', 'anchorCorals')}
    releaseSchool('herring'); releaseSchool('herring');`, {
    schools, schoolRoots,
    motion: { releaseFlock(key) { calls.push(`motion-${key}`); } },
    releaseVisual(visual) { assert.equal(visual, root); calls.push('clone'); },
    templates: { dispose() { assert.fail('A school must not release shared model assets'); } },
  });
  assert.deepEqual(calls, ['motion-herring', 'detach-1', 'instance-1', 'detach-2', 'instance-2', 'geometry', 'clone']);
  assert.equal(schools.size, 0);
  assert.equal(schoolRoots.size, 0);
});

test('queued model demand includes incoming arena state and drops cards removed from both snapshots', () => {
  const definitions = [
    { key: 'fish', url: 'fish.glb', lod: { url: 'fish-low.glb' } },
    { key: 'herring', url: 'school.glb' }, { key: 'shark', url: 'shark.glb' },
    { key: 'jellyfish', url: 'jelly.glb' },
  ];
  const state = { snapshot: { corals: [], creatures: [{ cardId: 'fish' }] }, schools: [], theme: {} };
  const requestedState = { snapshot: { corals: [], creatures: [] }, schools: [{ key: 'herring' }], theme: { sharks: 3, jelly: 2 } };
  const context = vm.createContext({ state, requestedState, warmingModels: new Set(['replay.glb']), modelDefinitions: definitions,
    resolveDefinition: entry => definitions.find(definition => definition.key === entry.cardId),
  });
  vm.runInContext(rendererFunction('neededModelUrls', 'pruneModels'), context);
  assert.deepEqual([...context.neededModelUrls()].sort(), ['replay.glb', 'fish.glb', 'fish-low.glb', 'school.glb', 'shark.glb', 'jelly.glb'].sort());
  state.snapshot.creatures = [];
  assert.equal(context.neededModelUrls().has('fish.glb'), false);
});
