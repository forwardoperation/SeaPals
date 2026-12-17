import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveReefModel, reefAssetCoverage } from './livingReefAssets.mjs';

const brain = { key:'boulder', url:'/models/reef/brain-coral.glb', cardIds:['brain-coral-base','brain-coral-stage-1','brain-coral-stage-2'] };
const shark = { key:'shark', url:'/models/reef/blacktip-reef-shark.glb', cardIds:['reef-shark'] };
const generic = { key:'shark', generic:true, url:'/models/reef/generic.glb' };

test('exact card assignments preserve every explicitly supported growth stage', () => {
  for (const cardId of brain.cardIds) assert.equal(resolveReefModel([brain],{cardId,form:'boulder'}),brain);
  assert.equal(resolveReefModel([shark],{cardId:'reef-shark',species:'shark'}),shark);
});
test('production cannot substitute a blacktip for a tiger shark or a brain for another coral', () => {
  assert.equal(resolveReefModel([generic,shark],{cardId:'tiger-shark',species:'shark'}),null);
  assert.equal(resolveReefModel([brain],{cardId:'boulder-coral-base',form:'boulder'}),null);
  assert.equal(resolveReefModel([brain],{cardId:'lettuce-coral-base',form:'plate'}),null);
  assert.equal(resolveReefModel([shark],{species:'shark'}),null);
});
test('generic geometry is available only to an explicitly opted-in developer preview', () => {
  const entry = {cardId:'tiger-shark',species:'shark'};
  assert.equal(resolveReefModel([generic],entry,{allowGeneric:true}),generic);
  assert.equal(resolveReefModel([generic,shark],{cardId:'reef-shark',species:'shark'},{allowGeneric:true}),shark);
});
test('coverage reports missing played models without altering the board snapshot', () => {
  const snapshot={corals:[{cardId:'brain-coral-stage-2'},{cardId:'lettuce-coral-base'}],creatures:[{cardId:'reef-shark'},{cardId:'tiger-shark'},{cardId:'tiger-shark'}]};
  const before=structuredClone(snapshot);
  assert.deepEqual(reefAssetCoverage(snapshot,[brain,shark,generic]),{assigned:['brain-coral-stage-2','reef-shark'],missing:['lettuce-coral-base','tiger-shark']});
  assert.deepEqual(snapshot,before);
});

test('every shallow coral card and growth stage has one existing, owned delivery model',()=>{
 const manifest=JSON.parse(fs.readFileSync(new URL('../../../public/models/reef/manifest.json',import.meta.url)));
 const provenance=JSON.parse(fs.readFileSync(new URL('../../../public/models/reef/provenance.json',import.meta.url)));
 const catalog=fs.readFileSync(new URL('../../data/cards/coral.js',import.meta.url),'utf8');
 const coralIds=[...catalog.matchAll(/^    id:\s*"([^"]+)"/gm)].map(match=>match[1]);
 assert.ok(coralIds.length>0,'Read the shallow coral catalog');
 for(const cardId of coralIds){
  const matches=manifest.models.filter(definition=>definition.cardIds?.includes(cardId));
  assert.equal(matches.length,1,cardId);
  for(const url of [matches[0].url,matches[0].lod?.url].filter(Boolean)){
   assert.match(url,/^\/models\/reef\/[a-z0-9-]+\.glb$/);
   assert.ok(fs.statSync(new URL(`../../../public${url}`,import.meta.url)).size>0);
   assert.ok(provenance.models.some(model=>model.file===url.split('/').at(-1)),`Source provenance: ${url}`);
  }
 }
});
