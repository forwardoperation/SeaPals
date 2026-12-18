import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as T from 'three';
import { createReefMotion } from './livingReefMotion.mjs';
import { resolveReefModel } from './livingReefAssets.mjs';
import { reefPopulation } from './livingReefEcology.mjs';
import { buildReefSnapshot, reefTheme, REEF_SCHOOL_CAPACITY } from './livingReefState.mjs';

const root = new URL('../../../public/models/reef/', import.meta.url);
const read = name => readFileSync(new URL(name, root));
const { models } = JSON.parse(read('manifest.json'));
const audit = new Map(JSON.parse(read('provenance.json')).models.map(row => [row.file, row]));
const rigs = models.filter(model => model.swimRig === 'searealm-clip');
const schools = rigs.filter(model => model.school);

test('restored swimmers crossing in either direction occupy both sides of the arena', () => {
  const motion = createReefMotion({ THREE: T });
  motion.resize(32, 48);
  motion.update({ clock: 0, delta: 0, moving: false });
  const placements = new Set();
  for (let i = 1; i <= 48; i++) {
    const body = new T.Group();
    const entry = { id: 'swimmer-' + i, cardId: 'killer-whale-oceanic', species: 'whale', seed: i / 49 };
    const pose = motion.updateCreature(body, entry, { scale: 3.8, settled: true });
    placements.add([Math.sign(body.position.x), Math.sign(pose.velocity.x)].join(','));
  }
  motion.dispose();
  assert.deepEqual(placements, new Set(['-1,-1', '-1,1', '1,-1', '1,1']));
});

test('every SeaRealm entry has one exact assignment, including all school upgrades', () => {
  assert.equal(rigs.length, 75);
  assert.equal(schools.length, 5);
  assert.equal(new Set(rigs.flatMap(model => model.cardIds)).size, 85);
  for (const rig of rigs) {
    assert.deepEqual(rig.rotation, [0, Math.PI / 2, 0]);
    assert.equal(rig.cardIds.length, rig.school ? 3 : 1);
    for (const cardId of rig.cardIds) {
      assert.equal(models.filter(m => m.cardIds?.includes(cardId)).length, 1, cardId);
      assert.equal(resolveReefModel(models, { cardId }), rig);
    }
  }
});

test('all mobile meshes retain the reviewed skin and a moving, closed animation loop at both detail levels', () => {
  for (const rig of rigs) for (const url of [rig.url, rig.lod?.url].filter(Boolean)) {
    const file = url.replace(/^\/models\/reef\//, '');
    const bytes = read(file), row = audit.get(file);
    assert.equal(bytes.length, row.bytes, file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256, file);
    const end = 20 + bytes.readUInt32LE(12);
    const doc = JSON.parse(bytes.toString('utf8', 20, end));
    const clip = doc.animations[0], skin = doc.skins[0];
    assert.equal(clip.name, rig.animation, file);
    assert.equal(skin.joints.length, row.bones, file);
    assert.ok(doc.nodes.some(n => n.mesh === 0 && n.skin === 0), file);
    let triangles = 0, moving = false;
    for (const { indices, attributes } of doc.meshes[0].primitives) {
      triangles += doc.accessors[indices].count / 3;
      for (const id of ['JOINTS_0', 'WEIGHTS_0', 'TEXCOORD_0']) {
        assert.equal(doc.accessors[attributes[id]].count, doc.accessors[attributes.POSITION].count, file);
      }
    }
    assert.equal(triangles, row.triangles, file);
    assert.ok(triangles > 0 && triangles <= (rig.school ? 820 : 17000), file);
    for (const { sampler, target } of clip.channels) {
      assert.ok(skin.joints.includes(target.node), file);
      const { input, output } = clip.samplers[sampler];
      const values = doc.accessors[output], time = doc.accessors[input];
      assert.ok(time.count === values.count && time.max[0] > 0, file);
      const view = doc.bufferViews[values.bufferView];
      const offset = end + 8 + (view.byteOffset ?? 0) + (values.byteOffset ?? 0);
      const width = values.type === 'VEC4' ? 4 : 3;
      for (let i = 0; i < width; i++) {
        const sample = frame => bytes.readFloatLE(offset + 4 * (frame * width + i));
        assert.ok(Math.abs(sample(0) - sample(values.count - 1)) < 1e-5, file);
        for (let j = 1; j < values.count; j++) {
          const v = sample(j);
          assert.ok(Number.isFinite(v), file);
          if (Math.abs(v - sample(0)) > 1e-5) moving = true;
        }
      }
    }
    assert.ok(moving, file);
  }
});

test('played school stages use their own species, share the phone budget and disappear during Red Tide', () => {
  const cardsById = Object.fromEntries(schools.flatMap(m => m.cardIds.map(id => [id, { id, kind: 'creature', category: 'baitball' }])));
  const scene = (reefCreatures, condition) => reefPopulation({
    arena: 'open-ocean', theme: reefTheme(condition, 'open-ocean'),
    snapshot: buildReefSnapshot({ player: { reefCreatures, hand: Object.keys(cardsById) }, cardsById }),
  });
  assert.deepEqual(scene([]).schools, []);
  for (const rig of schools) for (const cardId of rig.cardIds) {
    const size = cardId.endsWith('base') ? 60 : cardId.endsWith('1') ? 105 : 150;
    const { schools: groups, snapshot } = scene([cardId]);
    assert.deepEqual(groups, [{ key: rig.key, count: size, settled: false }]);
    assert.equal(snapshot.creatures.length, 0);
  }
  const all = Object.keys(cardsById);
  assert.equal(scene(all).schools.length, schools.length);
  assert.ok(scene(all).theme.fish <= REEF_SCHOOL_CAPACITY);
  assert.equal(scene(all, 'red-tide').theme.fish, 0);
});

test('the three habitat-only specimens appear once in the Abyss and stay out of other arenas', () => {
  const snapshot = buildReefSnapshot({ player: { habitats: ['abyss', 'abyss'] } });
  const residents = arena => reefPopulation({ snapshot, arena, theme: reefTheme(null, arena) })
    .snapshot.creatures.map(c => c.cardId).sort();
  assert.deepEqual(residents('deep'), ['bloody-belly-comb-jelly', 'hatchetfish', 'yeti-crab']);
  assert.deepEqual(residents('reef'), []);
  assert.deepEqual(residents('open-ocean'), []);
});
