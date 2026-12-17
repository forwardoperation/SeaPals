import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {platformCrop,platformDepthBuffer,platformSunUv,platformWaterState,createReefPlatform} from './livingReefPlatform.mjs';
import {REEF_SUN_TO_LIGHT} from './livingReefCalibration.mjs';
import {reefTheme} from './livingReefState.mjs';

test('perspective backdrop and camera use the same centered cover crop',()=>{
  assert.deepEqual(platformCrop(.8,.8),[1,1]);
  assert.deepEqual(platformCrop(.8,.4),[.5,1]);
  assert.deepEqual(platformCrop(.8,1.6),[1,.5]);
});
test('packed linear depth reconstructs the perspective depth buffer',()=>{
  const camera=new T.PerspectiveCamera(90,.8,.15,300);
  for(const metres of [.15,1,3.2,12,90,299]){
    const expected=new T.Vector3(0,0,-metres).project(camera).z*.5+.5;
    assert.ok(Math.abs(expected-platformDepthBuffer(metres,.15,300))<1e-12);
  }
  assert.equal(platformDepthBuffer(1000,.15,300),1);
});

test('invalid or stale capture pairs cannot replace calibrated depth, and disposal stops pending loads',async()=>{
  const pending=new Map();
  class Loader{load(url,success){pending.set(url,success);}}
  const scene=new T.Scene(),platform=createReefPlatform({THREE:{...T,TextureLoader:Loader},scene});
  const frame=key=>({version:1,coordinateSystem:'three-y-up-meters',width:800,height:1000,camera:{position:[0,1,0],forward:[0,0,-1],up:[0,1,0],verticalFovDeg:80,near:.15,far:300},url:key+'.webp',depth:{url:key+'.png',minMeters:.1,maxMeters:300}});
  const invalid=frame('bad');invalid.camera.forward=[0,1,0];
  assert.equal(await platform.setFrame(invalid),false);assert.equal(pending.size,0);
  const a=platform.setFrame(frame('a')),b=platform.setFrame(frame('b'));
  const colourB=new T.Texture(),depthB=new T.Texture();pending.get('b.webp')(colourB);pending.get('b.png')(depthB);
  assert.equal(await b,true);platform.visible=true;
  const mesh=scene.children[0];assert.equal(mesh.material.uniforms.image.value,colourB);
  assert.equal(depthB.colorSpace,T.NoColorSpace);assert.equal(depthB.magFilter,T.NearestFilter);
  pending.get('a.webp')(new T.Texture());pending.get('a.png')(new T.Texture());assert.equal(await a,false);
  assert.equal(mesh.material.uniforms.depthMap.value,depthB);
  platform.update({theme:{bleach:.4},clock:10});assert.equal(mesh.material.uniforms.bleach,undefined);
  const c=platform.setFrame(frame('c'));let disposals=0;mesh.material.addEventListener('dispose',()=>disposals++);
  platform.dispose();platform.dispose();pending.get('c.webp')(new T.Texture());pending.get('c.png')(new T.Texture());
  assert.equal(await c,false);assert.equal(disposals,1);assert.equal(scene.children.length,0);
  assert.equal(await platform.setFrame(frame('d')),false);assert.ok(!pending.has('d.webp'));
});

test('source sun projection agrees with the calibrated camera at every aspect',()=>{
  const camera=new T.PerspectiveCamera(102.6803834918198,.8,.15,300);
  const forward=new T.Vector3(.5682210497586252,.29570974596774996,.7679066250208384);
  camera.position.set(4.32436860878337,.44313888528779216,-3.811502984936742);
  camera.up.set(-.17589489159283256,.9552778378322699,-.2377083079281187);
  camera.lookAt(camera.position.clone().add(forward));camera.updateMatrixWorld(true);
  for(const aspect of [.5625,.8,16/9]){
    camera.aspect=aspect;camera.updateProjectionMatrix();
    const frame={width:aspect*1600,height:1600,camera:{forward:forward.toArray(),up:camera.up.toArray(),verticalFovDeg:camera.fov}};
    const expected=new T.Vector3().fromArray(REEF_SUN_TO_LIGHT).multiplyScalar(100).add(camera.position).project(camera);
    const [x,y]=platformSunUv(frame);assert.ok(Math.abs(x-(expected.x*.5+.5))<1e-9);assert.ok(Math.abs(y-(expected.y*.5+.5))<1e-9);
  }
});

test('night has no sun; storm increases waves; coral conditions leave the substrate unchanged',()=>{
  const clear=platformWaterState(reefTheme('clear-water'));
  assert.deepEqual(platformWaterState(reefTheme('severe-coral-bleaching')),clear);
  assert.deepEqual(platformWaterState(reefTheme('coral-disease')),clear);
  const night=platformWaterState(reefTheme('midnight')),storm=platformWaterState(reefTheme('hurricane'));
  assert.equal(night.sunlight,0);assert.equal(storm.sunlight,0);
  assert.ok(night.brightness<.2);assert.ok(storm.waves>platformWaterState(reefTheme('undertow')).waves);
  assert.ok(platformWaterState(reefTheme('undertow')).waves>clear.waves);
});

test('platform freezes its surface phase and drops lightning when motion stops',()=>{
  const scene=new T.Scene(),platform=createReefPlatform({THREE:T,scene}),u=scene.children[0].material.uniforms;
  platform.update({theme:reefTheme('hurricane'),clock:2.368,moving:true});
  assert.ok(u.lightning.value>.99);
  platform.update({theme:reefTheme('hurricane'),clock:100,moving:false});
  assert.equal(u.time.value,2.368);assert.equal(u.lightning.value,0);
  platform.update({theme:reefTheme('midnight'),clock:100,moving:false});
  assert.equal(u.sunlight.value,0);assert.equal(u.time.value,2.368);platform.dispose();
});

test('coral coverage loads atomically with its frame and resets when changing to an unmasked frame',async()=>{
  const pending=new Map();class Loader{load(url,success,progress,failure){pending.set(url,{success,failure});}}
  const scene=new T.Scene(),platform=createReefPlatform({THREE:{...T,TextureLoader:Loader},scene}),u=scene.children[0].material.uniforms;
  const make=key=>({version:1,coordinateSystem:'three-y-up-meters',width:800,height:1000,camera:{position:[0,1,0],forward:[0,0,-1],up:[0,1,0],verticalFovDeg:80,near:.15,far:300},url:key+'.webp',depth:{url:key+'-depth.png',minMeters:.1,maxMeters:300}});
  const frame=make('corals');frame.coralMask={url:'mask.png'};
  const ready=platform.setFrame(frame);pending.get(frame.url).success(new T.Texture());pending.get(frame.depth.url).success(new T.Texture());
  await Promise.resolve();assert.equal(u.image.value,null);
  const mask=new T.Texture();pending.get('mask.png').success(mask);assert.equal(await ready,true);
  assert.equal(u.coralMask.value,mask);assert.equal(mask.colorSpace,T.NoColorSpace);assert.equal(mask.minFilter,T.LinearFilter);
  platform.update({theme:{bleach:.4,disease:.7}});assert.equal(u.coralBleach.value,.4);assert.equal(u.coralDisease.value,.7);
  const without=make('unmasked'),load=platform.setFrame(without);
  pending.get(without.url).success(new T.Texture());pending.get(without.depth.url).success(new T.Texture());assert.equal(await load,true);
  assert.equal(u.coralMaskReady.value,0);assert.equal(u.coralMask.value,null);
  platform.update({theme:{}});assert.equal(u.coralBleach.value,0);assert.equal(u.coralDisease.value,0);
  platform.dispose();
});
