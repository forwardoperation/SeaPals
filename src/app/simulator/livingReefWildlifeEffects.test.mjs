import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeAtmosphereUniforms } from './livingReefAtmosphere.mjs';
import { createReefWildlifeEffects } from './livingReefWildlifeEffects.mjs';
import { createReefCameras } from './livingReefCamera.mjs';

test('jelly field and fishing net follow conditions and red tide clears both', () => {
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene});
  effects.update({theme:{id:'jelly-field',jelly:15},clock:1,moving:true});
  assert.equal(effects.activeJellies,15);assert.equal(effects.activeNet,false);assert.equal(effects.drawCalls,3);
  effects.update({theme:{id:'fishing-nets',nets:true},clock:2,moving:true});
  assert.equal(effects.activeJellies,0);assert.equal(effects.activeNet,true);assert.equal(effects.drawCalls,4);
  assert.equal(effects.activeNets,2);
  effects.update({theme:{id:'red-tide',jelly:18,nets:true},clock:3,moving:true});
  assert.equal(effects.activeJellies,0);assert.equal(effects.activeNet,false);assert.equal(effects.drawCalls,0);
  effects.update({theme:{jelly:100}});assert.equal(effects.activeJellies,18);
  effects.update({theme:{jelly:12,hideCreatures:true}});assert.equal(effects.activeJellies,0);
  effects.dispose();
});

test('net entrances restart for a new condition or arena, pause in place, and settle for reduced motion', () => {
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene});
  const uniforms=scene.getObjectByName('MoonJellyBells').material.uniforms;
  const theme={id:'jelly-field',jelly:15};
  effects.update({theme,clock:10,moving:true});assert.equal(uniforms.entranceTime.value,0);
  effects.update({theme,clock:13,moving:true});assert.equal(uniforms.entranceTime.value,3);
  effects.update({theme,clock:99,moving:false});assert.equal(uniforms.entranceTime.value,3);
  effects.update({theme,clock:99,moving:false,reducedMotion:true});assert.equal(uniforms.entranceTime.value,30);
  effects.update({theme,clock:14,moving:true});assert.equal(uniforms.entranceTime.value,30);
  effects.update({theme,clock:14,moving:true,arena:'deep'});assert.equal(uniforms.entranceTime.value,0);
  effects.update({theme:{id:'fishing-nets',nets:true},clock:18,moving:true,arena:'deep'});assert.equal(uniforms.entranceTime.value,0);
  effects.update({theme:{id:'fishing-nets',nets:true},clock:22,moving:true,arena:'deep'});assert.equal(uniforms.entranceTime.value,4);
  effects.reset();effects.update({theme,clock:23,moving:true});assert.equal(uniforms.entranceTime.value,0);
  effects.reset();effects.update({theme,clock:23,moving:false});assert.equal(uniforms.entranceTime.value,30);
  effects.dispose();
});

test('jelly fields occupy their settled water column on first activation while nets retain descending entrances',()=>{
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene});
  const bell=scene.getObjectByName('MoonJellyBells'),net=scene.getObjectByName('WovenDiamondNet');
  const placements=bell.geometry.attributes.jellyPlacement.array.slice();
  for(const [id,arena,count] of [['jelly-field','reef',15],['midnight','reef',8],['clear-water','deep',7]]){
    effects.reset();effects.update({theme:{id,jelly:count},arena,clock:0,moving:true});
    assert.equal(effects.activeJellies,count);
    assert.deepEqual(bell.geometry.attributes.jellyPlacement.array,placements);
    assert.match(bell.material.vertexShader,/vEntrance\s*=\s*1\.0/);
    assert.doesNotMatch(bell.material.vertexShader,/entrySide|mix\(origin|1\.0-arrival/);
    assert.match(bell.material.vertexShader,/center\.y\s*\+=\s*sin/,'Gentle water-column drift remains');
  }
  assert.match(net.material.vertexShader,/1\.0-arrival/,'Fishing nets keep their staged descent');
  effects.dispose();
});

test('platform jelly field occupies the calibrated open-water frustum at varied depths and restores the top-down field',()=>{
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene}),bell=scene.getObjectByName('MoonJellyBells');
  const placement=bell.geometry.attributes.jellyPlacement,original=placement.array.slice();
  const camera=new THREE.PerspectiveCamera(102.68038349181981,.5625,.15,300);
  camera.position.set(4.32436860878337,.44313888528779216,-3.811502984936742);
  camera.up.set(-.17589489159283256,.9552778378322699,-.2377083079281187);
  camera.lookAt(camera.position.clone().add(new THREE.Vector3(.5682210497586252,.29570974596774996,.7679066250208384)));
  effects.resize(28,49.78);effects.setCamera(camera,'platform');
  const depths=[];
  for(let i=0;i<placement.count;i++){
    const world=new THREE.Vector3(placement.getX(i)*28,placement.getY(i),placement.getZ(i)*49.78),ndc=world.clone().project(camera);
    assert.ok(Math.abs(ndc.x)<.8&&ndc.y>.025&&ndc.y<.61&&ndc.z>-1&&ndc.z<1,'Every settled centre lies in open-water viewport');
    assert.ok(world.y>=8&&world.y<=12.2,'Native tentacles clear the foreground bed');
    depths.push(-world.applyMatrix4(camera.matrixWorldInverse).z);
  }
  assert.ok(Math.max(...depths)-Math.min(...depths)>10,'The field is distributed in depth, not a flat curtain');
  const visible=placement.array.slice();effects.update({theme:{jelly:15},clock:10,moving:true});effects.update({theme:{jelly:15},clock:99,moving:false});
  assert.deepEqual(placement.array,visible,'Animation does not upload/recalculate the layout each frame');
  const cameras=createReefCameras({THREE});cameras.resize({worldWidth:28,worldDepth:49.78,aspect:.5625});
  effects.setCamera(cameras.surface,'surface');
  for(let i=0;i<placement.count;i++){
    const ndc=new THREE.Vector3(placement.getX(i)*28,placement.getY(i),placement.getZ(i)*49.78).project(cameras.surface);
    assert.ok(Math.abs(ndc.x)<.8&&Math.abs(ndc.y)<.7&&ndc.z>-1&&ndc.z<1,'Upward-looking deep view also starts populated');
  }
  effects.setCamera(camera,'top-down');assert.deepEqual(placement.array,original);
  effects.dispose();effects.setCamera(camera,'platform');assert.deepEqual(placement.array,original);
});

test('two instanced nets conform to separate terrain footprints without per-frame sampling', () => {
  let sampled=0;
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene,heightAt:(x,z)=>{sampled++;return x*.2-z*.1;}});
  effects.resize(20,40);
  const net=scene.getObjectByName('WovenDiamondNet'),ropes=scene.getObjectByName('CurvedFloatAndLeadLines');
  assert.equal(net.isInstancedMesh,true);assert.equal(net.count,2);assert.equal(ropes.count,2);
  assert.equal(scene.getObjectByName('WeatheredNetFloats').count,16);
  assert.equal(scene.getObjectByName('NetLeadWeights').count,30);
  assert.deepEqual(Array.from(net.geometry.attributes.netIndex.array),[0,1]);
  const uv=net.geometry.attributes.uv,ground=net.geometry.attributes.netGround;
  let center=-1;
  for(let i=0;i<uv.count;i++)if(uv.getX(i)===.5&&uv.getY(i)===.5){center=i;break;}
  assert.ok(center>=0);
  assert.ok(Math.abs(ground.getX(center)-1.92)<1e-5);
  assert.ok(Math.abs(ground.getY(center)+1.92)<1e-5);
  const initialSamples=sampled;
  effects.update({theme:{nets:true},clock:1,moving:true});effects.update({theme:{nets:true},clock:8,moving:true});
  assert.equal(sampled,initialSamples);
  effects.refreshTerrain(()=>7.25);
  assert.equal(ground.getX(center),7.25);assert.equal(ground.getY(center),7.25);
  effects.refreshTerrain(()=>NaN);assert.equal(ground.getX(center),0);assert.equal(ground.getY(center),0);
  effects.dispose();
});

test('all animated parts share a frozen clock and respond to valid viewport resize', () => {
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene});
  const bells=scene.getObjectByName('MoonJellyBells'),net=scene.getObjectByName('WovenDiamondNet');
  effects.update({theme:{jelly:15},clock:4.5,moving:true});
  effects.update({theme:{nets:true},clock:99,moving:false});
  assert.equal(bells.material.uniforms.time.value,4.5);assert.equal(net.material.uniforms.time.value,4.5);
  effects.resize(18,36);assert.deepEqual(net.material.uniforms.worldSize.value.toArray(),[18,36]);
  effects.resize(Infinity,-2);assert.deepEqual(net.material.uniforms.worldSize.value.toArray(),[18,36]);
  effects.update({theme:{nets:true},clock:6,moving:true});assert.equal(net.material.uniforms.time.value,6);
  effects.dispose();
});

test('shared analytical fog, instanced geometry and single-pass transparency stay bounded', () => {
  const scene=new THREE.Scene(),atmosphereUniforms=makeAtmosphereUniforms(THREE);
  const effects=createReefWildlifeEffects({THREE,scene,atmosphereUniforms});
  let objects=0,vertices=0;
  scene.traverse(object=>{
    if(!object.isMesh)return;objects++;vertices+=object.geometry.attributes.position.count;
    assert.equal(object.castShadow,false);assert.equal(object.receiveShadow,false);
    assert.equal(object.material.uniforms.reefFogDensity,atmosphereUniforms.reefFogDensity);
    assert.match(object.material.fragmentShader,/reefWaterAtmosphere/);
    assert.equal(object.material.forceSinglePass,true);
    if(object.material.transparent)assert.equal(object.material.depthWrite,false);
    for(const number of object.geometry.attributes.position.array)assert.ok(Number.isFinite(number));
  });
  assert.equal(objects,7);assert.ok(vertices<8000,`Unexpected geometry size: ${vertices}`);
  const bell=scene.getObjectByName('MoonJellyBells');
  assert.equal(bell.isInstancedMesh,true);assert.equal(bell.geometry.attributes.jellyPlacement.count,18);
  assert.match(bell.material.fragmentShader,/horseshoe/);assert.match(bell.material.fragmentShader,/canal/);
  const net=scene.getObjectByName('WovenDiamondNet');
  assert.match(net.material.fragmentShader,/distanceToCord/);assert.match(net.material.vertexShader,/netAt/);
  effects.dispose();
});

test('dispose releases every owned mesh resource once and prevents later updates', () => {
  const scene=new THREE.Scene(),effects=createReefWildlifeEffects({THREE,scene});
  const resources=new Set(),counts=new Map();
  scene.traverse(object=>{
    if(object.geometry)resources.add(object.geometry);
    if(object.material)resources.add(object.material);
    if(object.isInstancedMesh)resources.add(object);
  });
  for(const resource of resources){counts.set(resource,0);resource.addEventListener('dispose',()=>counts.set(resource,counts.get(resource)+1));}
  effects.dispose();effects.dispose();effects.update({theme:{nets:true,jelly:18},clock:100,moving:true});effects.resize(30,40);
  assert.equal(scene.children.length,0);
  for(const count of counts.values())assert.equal(count,1);
});
