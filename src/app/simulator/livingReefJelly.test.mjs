import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReefWildlifeEffects } from './livingReefWildlifeEffects.mjs';
import { sampleJellyDeformation,createAuthoredJellySwim } from './livingReefJelly.mjs';
import { createReefAtmosphere } from './livingReefAtmosphere.mjs';

function source() {
  const group=new THREE.Group(),map=new THREE.Texture();
  const geometry=new THREE.CylinderGeometry(.9,.13,4,12,12);
  const material=new THREE.MeshPhysicalMaterial({map,transmission:.8,roughness:.25});
  const mesh=new THREE.Mesh(geometry,material);mesh.name='NativeBellAndTentacles';
  mesh.position.y=-1;group.add(mesh);
  return {group,mesh,geometry,material,map};
}
const anatomy={bellRimY:0,bellRadius:.9,bellCenterXZ:[0,0]};

test('the authored bell contracts while native tentacle roots stay attached and tips carry a travelling wave',()=>{
  const rest=sampleJellyDeformation([1,.4,0],{phase:-Math.PI/2});
  const squeeze=sampleJellyDeformation([1,.4,0],{phase:Math.PI/2});
  assert.equal(rest[0],1);assert.ok(squeeze[0]<.9);assert.ok(squeeze[1]>.45);
  for(const time of [0,1,7.4]) {
    assert.deepEqual(sampleJellyDeformation([0,0,0],{time}),[0,0,0]);
    const near=sampleJellyDeformation([0,-.2,0],{time}),tip=sampleJellyDeformation([0,-3,0],{time});
    assert.ok(Math.hypot(tip[0],tip[2])>Math.hypot(near[0],near[2])*5);
    assert.ok(tip.every(Number.isFinite));
  }
  assert.notDeepEqual(sampleJellyDeformation([0,-3,0],{time:1}),sampleJellyDeformation([0,-3,0],{time:2}));
});

test('one authored mesh replaces procedural draws without modifying native UVs, normals or source resources',()=>{
  const scene=new THREE.Scene(),effect=createReefWildlifeEffects({THREE,scene}),asset=source();
  const positions=asset.geometry.attributes.position.array.slice(),uv=asset.geometry.attributes.uv.array.slice();
  effect.update({theme:{id:'jelly-field',jelly:15},clock:1,moving:true});
  assert.equal(effect.setJellyModel(asset.group,anatomy),true);
  assert.equal(effect.jellySource,'authored');assert.equal(effect.activeJellies,15);assert.equal(effect.drawCalls,1);
  const authored=scene.getObjectByName('AuthoredJelly:NativeBellAndTentacles');
  assert.equal(authored.isInstancedMesh,true);assert.equal(authored.count,15);
  assert.notEqual(authored.geometry,asset.geometry);assert.notEqual(authored.material,asset.material);
  assert.equal(authored.material.map,asset.map);assert.equal(authored.material.transmission,0);
  assert.equal(authored.material.depthWrite,true);assert.equal(authored.material.forceSinglePass,true);
  assert.equal(authored.material.opacity,asset.material.opacity);
  assert.deepEqual(asset.geometry.attributes.position.array,positions);assert.deepEqual(authored.geometry.attributes.uv.array,uv);
  assert.equal(asset.material.transmission,.8);assert.equal(asset.mesh.position.y,-1);
  assert.equal(scene.getObjectByName('MoonJellyBells').visible,false);
  assert.equal(effect.setJellyModel(asset.group,anatomy),false);
  effect.dispose();asset.geometry.dispose();asset.material.dispose();asset.map.dispose();
});

test('authored materials compile native-map lighting, deformed normals and fog with the same frozen entrance clock',()=>{
  const scene=new THREE.Scene(),effect=createReefWildlifeEffects({THREE,scene}),asset=source();
  effect.setJellyModel(asset.group,anatomy);
  const mesh=scene.getObjectByName('AuthoredJelly:NativeBellAndTentacles');
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.physical.vertexShader,fragmentShader:THREE.ShaderLib.physical.fragmentShader};
  mesh.material.onBeforeCompile(shader,{});
  assert.match(shader.vertexShader,/reefJellyDeform\(reefJellyPosition,objectNormal,reefJellyTangent\)/);
  assert.match(shader.vertexShader,/transformed=jellyPlace\(reefJellyPosition\)/);
  assert.match(shader.fragmentShader,/#include <map_fragment>/);
  assert.match(shader.fragmentShader,/diffuseColor\.a\*=vEntrance/);
  assert.match(shader.fragmentShader,/reefWaterAtmosphere\(gl_FragColor\.rgb,vJellyWorld\)/);
  effect.update({theme:{id:'jelly-field',jelly:15},clock:4,moving:true});
  effect.update({theme:{id:'jelly-field',jelly:15},clock:7,moving:true});
  assert.equal(shader.uniforms.time.value,7);assert.equal(shader.uniforms.entranceTime.value,3);
  effect.update({theme:{id:'jelly-field',jelly:15},clock:99,moving:false});
  assert.equal(shader.uniforms.time.value,7);assert.equal(shader.uniforms.entranceTime.value,3);
  effect.update({theme:{id:'midnight',jelly:6},clock:99,moving:false,reducedMotion:true,arena:'deep'});
  assert.equal(shader.uniforms.time.value,7);assert.equal(shader.uniforms.entranceTime.value,30);assert.equal(mesh.count,6);
  effect.update({theme:{id:'red-tide',jelly:6},clock:100,moving:true});
  assert.equal(effect.activeJellies,0);assert.equal(effect.drawCalls,0);
  effect.dispose();
});

test('replacing or clearing the authored template disposes only owned instancing resources exactly once',()=>{
  const scene=new THREE.Scene(),effect=createReefWildlifeEffects({THREE,scene}),first=source(),second=source();
  effect.setJellyModel(first.group,anatomy);
  const old=scene.getObjectByName('AuthoredJelly:NativeBellAndTentacles'),counts=new Map();
  for(const resource of [old,old.geometry,old.material,first.geometry,first.material,first.map]){
    counts.set(resource,0);resource.addEventListener('dispose',()=>counts.set(resource,counts.get(resource)+1));
  }
  assert.equal(effect.setJellyModel(new THREE.Group(),anatomy),false);
  assert.equal(effect.jellySource,'authored');assert.equal(old.parent?.name,'MoonJellyField');
  effect.setJellyModel(second.group,anatomy);
  for(const resource of [old,old.geometry,old.material])assert.equal(counts.get(resource),1);
  for(const resource of [first.geometry,first.material,first.map])assert.equal(counts.get(resource),0);
  effect.setJellyModel(null);assert.equal(effect.jellySource,'procedural');assert.equal(scene.getObjectByName('MoonJellyBells').visible,true);
  effect.dispose();effect.dispose();assert.equal(effect.setJellyModel(first.group,anatomy),false);
  for(const resource of [old,old.geometry,old.material])assert.equal(counts.get(resource),1);
});

test('played jelly uses native anatomy and composes with fog in either order while pause and disposal preserve the source',()=>{
  for(const before of [false,true]){
    const asset=source(),atmosphere=createReefAtmosphere({THREE});
    // prepareModel centres the object, but its native vertex coordinates and
    // definition anatomy do not change. The pose hook must not rebase again.
    asset.group.position.set(2,-.5,3);
    if(before)atmosphere.applyMaterial(asset.material,{creature:true});
    const original=asset.material.onBeforeCompile,originalGeometry=asset.mesh.geometry;
    const controller=createAuthoredJellySwim({THREE,object:asset.group,seed:.7,anatomy:{bellRimY:.78,bellRadius:.14204,minY:0}});
    if(!before)atmosphere.applyMaterial(asset.material,{creature:true});
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.physical.vertexShader,fragmentShader:THREE.ShaderLib.physical.fragmentShader};
    asset.material.onBeforeCompile(shader,{});
    assert.equal(shader.uniforms.jellyRim.value,.78);assert.deepEqual(shader.uniforms.jellyAnatomy.value,[.14204,.78]);
    assert.match(shader.vertexShader,/transformed=reefJellyPosition/);assert.match(shader.vertexShader,/vReefFogWorld/);
    assert.match(shader.fragmentShader,/reefWaterAtmosphere/);
    assert.equal(asset.mesh.geometry,originalGeometry);assert.deepEqual(asset.group.position.toArray(),[2,-.5,3]);
    controller.update({time:2,moving:true});controller.update({time:6,moving:false});assert.equal(controller.uniforms.time.value,2);
    controller.update({swimTime:3,moving:true});assert.equal(controller.uniforms.time.value,3);
    controller.update({time:NaN,moving:true});assert.equal(controller.uniforms.time.value,3);
    controller.dispose();controller.dispose();controller.update({time:20,moving:true});assert.equal(controller.uniforms.time.value,3);
    if(before)assert.equal(asset.material.onBeforeCompile,original);
    assert.equal(asset.material.transmission,.8);
  }
});
