import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createColonySite} from './livingReefContacts.mjs';
import {measureCoralBase} from './livingReefCoralGrowth.mjs';
import {swimmerScale} from './livingReefScale.mjs';

test('footing follows the raised part of a rotating, growing colony and leaves the gaps empty',()=>{
  const shared=new Map();
  const visual=new T.Group(),group=new T.Group();
  const branch=new T.Mesh(new T.BoxGeometry(.3,1,.4));
  branch.position.set(.7,0,0);
  const low=new T.Mesh(new T.BoxGeometry(.3,.5,.4));
  low.position.set(-.7,-.25,0);
  visual.add(branch,low);group.add(visual);
  const record={group,entry:{id:'first'},asset:'test',visual,baseSize:measureCoralBase(visual)};
  const site=createColonySite(record,shared);
  Object.assign(site,{y:.3,height:.4});
  assert.equal(site.surface(0,0),null);
  assert.ok(Math.abs(site.surface(.8,0)-.7)<1e-6);
  assert.ok(Math.abs(site.surface(-.8,0)-.5)<1e-6);
  group.rotation.y=Math.PI/2;
  site.height=.9;
  assert.equal(site.surface(.8,0),null);
  assert.ok(Math.abs(site.surface(0,-.8)-1.2)<1e-6);
  assert.ok(Math.abs(site.surface(0,.8)-.75)<1e-6);
  assert.equal(shared.size,1);
});

test('similar rigs retain distinct, stable body lengths across reef views',()=>{
  for(const view of ['platform','top-down']){
    const length=cardId=>2*swimmerScale({cardId,seed:.4,species:'fish'},view,28);
    assert.ok(length('clownfish') < length('blue-tang'));
    assert.ok(length('blue-tang') < length('queen-angelfish'));
    assert.ok(length('goliath-grouper') > 2.5*length('queen-angelfish'));
    assert.ok(length('manta-ray') < length('oceanic-manta-ray'));
    assert.ok(length('nurse-shark') < length('great-white'));
  }
});
