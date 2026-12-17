import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReefLighting } from './livingReefLighting.mjs';
import { waterSwell } from './livingReefWeather.mjs';

test('shafts and dust stay above creatures, cover the viewport and release their resources', () => {
  const scene = new THREE.Scene();
  const lighting = createReefLighting({THREE,scene});
  assert.equal(scene.children.length,3);
  const [shafts,dust]=scene.children;
  assert.ok(shafts.position.y>44,'Shaft overlay stays above the closer whale layer');
  assert.equal(shafts.material.depthWrite,false);
  assert.equal(dust.material.depthWrite,false);
  assert.equal(shafts.material.blending,THREE.AdditiveBlending);
  lighting.resize(18,36);
  assert.deepEqual(shafts.scale.toArray(),[18,36,1]);
  assert.deepEqual(dust.material.uniforms.worldSize.value.toArray(),[18,36]);
  let disposed=0;
  for(const object of scene.children)for(const resource of [object.geometry,object.material])resource.addEventListener('dispose',()=>disposed++);
  lighting.dispose();lighting.dispose();
  assert.equal(disposed,6);
  assert.equal(scene.children.length,0);
});

test('motion freezes without clock drift and reduced motion cannot retain a lightning flash', () => {
  const scene = new THREE.Scene(), lighting = createReefLighting({THREE,scene});
  const uniforms=scene.children[0].material.uniforms;
  const peak=2.368;
  lighting.update({theme:{storm:true},clock:peak,moving:true});
  assert.ok(uniforms.strength.value>.2);
  lighting.update({theme:{storm:true},clock:100,moving:false});
  assert.equal(uniforms.time.value,peak);
  assert.equal(uniforms.strength.value,.018);
  assert.equal(uniforms.lightning.value,0);
  lighting.dispose();
});

test('sediment is a bounded water-column point draw that follows the caustic swell and freezes with motion', () => {
  const scene=new THREE.Scene(),lighting=createReefLighting({THREE,scene});
  const sediment=scene.getObjectByName('SuspendedSediment');
  const theme={id:'hurricane',storm:true,current:3.4};
  lighting.update({theme,clock:2.368,moving:true});
  assert.equal(sediment.visible,true);
  assert.equal(sediment.geometry.drawRange.count,420);
  assert.equal(sediment.material.depthTest,true);
  assert.equal(sediment.material.blending,THREE.NormalBlending);
  const swell=waterSwell(theme,2.368);
  assert.deepEqual(sediment.material.uniforms.sedimentSwell.value.toArray(),[swell.x,swell.z,swell.compression]);
  const depths=Array.from({length:420},(_,i)=>sediment.geometry.attributes.position.getY(i));
  assert.ok(Math.min(...depths)>=1.5&&Math.max(...depths)<=12.5);
  assert.ok(Math.max(...depths)-Math.min(...depths)>10);
  lighting.update({theme,clock:100,moving:false});
  assert.deepEqual(sediment.material.uniforms.sedimentSwell.value.toArray(),[swell.x,swell.z,swell.compression]);
  assert.equal(sediment.material.uniforms.lightning.value,0);
  lighting.update({theme:{id:'undertow',current:1.5},clock:5,moving:true});
  assert.equal(sediment.geometry.drawRange.count,240);
  assert.equal(sediment.material.uniforms.lightning.value,0);
  lighting.update({theme:{id:'clear-water'},clock:6,moving:true});
  assert.equal(sediment.visible,false);
  assert.deepEqual(sediment.material.uniforms.sedimentSwell.value.toArray(),[0,0,1]);
  lighting.dispose();
});

test('murk shortens and diffuses rays while deep water reduces the illuminated dust count', () => {
  const scene=new THREE.Scene(),lighting=createReefLighting({THREE,scene});
  const [shafts,dust]=scene.children,uniforms=shafts.material.uniforms;
  lighting.update({theme:{id:'nutrient-rich'},moving:true});
  const sunlight=uniforms.strength.value;
  lighting.update({theme:{id:'murky-water'},moving:true});
  assert.ok(uniforms.strength.value<sunlight);
  assert.ok(uniforms.diffusion.value>.8);
  lighting.update({theme:{id:'clear-water'},arena:'deep'});
  assert.equal(dust.geometry.drawRange.count,24);
  assert.ok(uniforms.lightColor.value.b>uniforms.lightColor.value.r);
  lighting.dispose();
});
