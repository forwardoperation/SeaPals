import test from 'node:test';
import assert from 'node:assert/strict';
import { stormLightning, waterSwell } from './livingReefWeather.mjs';

test('lightning has a crisp isolated attack, long quiet gaps, and no reduced-motion flash', () => {
  assert.equal(stormLightning(2.34,true,true),0);
  assert.ok(stormLightning(2.368,true,true)>.999);
  assert.ok(stormLightning(2.55,true,true)<.3);
  assert.equal(stormLightning(4,true,true),0);
  assert.equal(stormLightning(2.368,false,true),0);
  assert.equal(stormLightning(2.368,true),0);
  assert.equal(stormLightning(2.368,true,undefined),0);
  assert.equal(stormLightning(2.368,true,false),0);
  assert.equal(stormLightning(NaN,true,true),0);
  const starts=[];let previous=false;
  for(let frame=0;frame<60*120;frame++){
    const active=stormLightning(frame/60,true,true)>.08;
    if(active&&!previous)starts.push(frame/60);
    previous=active;
  }
  assert.ok(starts.length>=9&&starts.length<=11);
  assert.ok(starts.slice(1).every((time,i)=>time-starts[i]>8));
});

test('turbulent caustics reverse coherently in metres and calm water has no swell displacement', () => {
  assert.deepEqual(waterSwell({id:'clear-water'},10),{x:0,z:0,compression:1});
  const forward=waterSwell({id:'undertow'},9.5/4),backward=waterSwell({id:'undertow'},9.5*3/4);
  assert.ok(forward.x>1&&forward.z>0);
  assert.ok(backward.x<-.8&&backward.z<0);
  assert.ok(waterSwell({storm:true},6.4/4).x>forward.x*1.8);
  assert.deepEqual(waterSwell({storm:true},NaN),waterSwell({storm:true},0));
});
