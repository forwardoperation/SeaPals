import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createReefSurface} from './livingReefSurface.mjs';
import {waterSwell} from './livingReefWeather.mjs';

test('surface uses one hidden opaque fullscreen draw and disposes owned resources once',()=>{
  const scene=new THREE.Scene(),surface=createReefSurface({THREE,scene});
  assert.equal(scene.children.length,1);assert.equal(surface.visible,false);
  const mesh=scene.getObjectByName('UnderwaterSurfaceBackdrop'),material=mesh.material;
  assert.equal(mesh.frustumCulled,false);assert.ok(mesh.renderOrder<0);
  assert.equal(material.transparent,false);assert.equal(material.depthTest,false);assert.equal(material.depthWrite,false);
  assert.equal(material.toneMapped,false);assert.equal(material.fog,false);
  assert.ok(material.vertexShader.includes('gl_Position=vec4(position.xy,1.0,1.0)'));
  assert.ok(material.fragmentShader.includes('#include <colorspace_fragment>'));
  assert.ok(!Object.values(material.uniforms).some(uniform=>uniform.value?.isTexture),'No texture or render-target resources');
  surface.visible=true;assert.equal(mesh.visible,true);surface.visible=false;assert.equal(mesh.visible,false);
  let disposed=0;mesh.geometry.addEventListener('dispose',()=>disposed++);material.addEventListener('dispose',()=>disposed++);
  surface.dispose();surface.dispose();surface.visible=true;
  assert.equal(disposed,2);assert.equal(scene.children.length,0);assert.equal(surface.visible,false);
});

test('surface preserves circular screen optics in portrait and landscape without geometry rebuilds',()=>{
  const scene=new THREE.Scene(),surface=createReefSurface({THREE,scene}),mesh=scene.children[0],geometry=mesh.geometry,u=mesh.material.uniforms;
  surface.resize(390,844);assert.equal(u.aspect.value,390/844);assert.deepEqual(u.resolution.value.toArray(),[390,844]);
  surface.resize(1920,1080);assert.equal(u.aspect.value,1920/1080);assert.equal(mesh.geometry,geometry);
  surface.resize(0,NaN);assert.equal(u.aspect.value,1920/1080);surface.dispose();
});

test('surface freezes ripple and swell time and suppresses lightning under reduced motion',()=>{
  const scene=new THREE.Scene(),surface=createReefSurface({THREE,scene}),u=scene.children[0].material.uniforms;
  const theme={id:'hurricane',storm:true,current:3.4};
  surface.update({theme,clock:2.368,moving:true});
  assert.ok(u.lightning.value>.99);const expected=waterSwell(theme,2.368);
  assert.deepEqual(u.swell.value.toArray(),[expected.x,expected.z,expected.compression]);
  surface.update({theme,clock:999,moving:false});
  assert.equal(u.time.value,2.368);assert.equal(u.lightning.value,0);
  assert.deepEqual(u.swell.value.toArray(),[expected.x,expected.z,expected.compression]);
  surface.update({theme:{id:'clear-water'},clock:3,moving:true});
  assert.equal(u.lightning.value,0);assert.deepEqual(u.swell.value.toArray(),[0,0,1]);surface.dispose();
});

test('surface conditions change absorption and sun visibility while deep water remains subdued',()=>{
  const scene=new THREE.Scene(),surface=createReefSurface({THREE,scene}),u=scene.children[0].material.uniforms;
  surface.update({theme:{id:'clear-water',brightness:2.2},clock:5,moving:false});
  const clearLight=u.sunlight.value,clearColor=u.windowColor.value.clone();assert.equal(u.time.value,5);
  surface.update({theme:{id:'murky-water',brightness:1.3}});
  assert.ok(u.murk.value>.8);assert.ok(u.sunlight.value<clearLight);assert.notDeepEqual(u.windowColor.value,clearColor);
  surface.update({theme:{id:'red-tide'}});assert.ok(u.windowColor.value.r>u.windowColor.value.b);
  surface.update({theme:{id:'clear-water'},arena:'deep'});
  assert.equal(u.night.value,1);assert.ok(u.sunlight.value<clearLight*.3);assert.ok(u.deepColor.value.b>u.deepColor.value.r);
  surface.update({theme:{id:'clear-water'},arena:'open-ocean'});assert.equal(u.night.value,0);assert.equal(u.sunlight.value,clearLight);
  surface.update({theme:{id:'midnight'}});assert.equal(u.sunlight.value,0);
  surface.dispose();
});
