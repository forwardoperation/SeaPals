import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReefBackdrop } from './livingReefBackdrop.mjs';
import { reefTheme } from './livingReefState.mjs';

function setup() {
  const loads = [], statuses = [];
  class TextureLoader {
    load(url, success, progress, failure) { loads.push({url,success,failure}); }
  }
  const scene = new THREE.Scene();
  const backdrop = createReefBackdrop({THREE:{...THREE,TextureLoader},scene,onStatus:value=>statuses.push(value)});
  return {backdrop,scene,loads,statuses,mesh:scene.children[0]};
}

test('late frame completion cannot replace the selected arena; repeated frames reuse decoded texture', async () => {
  const {backdrop,loads,mesh} = setup();
  const old = backdrop.setFrame({url:'portrait.webp',width:100,height:200});
  const active = backdrop.setFrame({url:'landscape.webp',width:200,height:100});
  const landscape = new THREE.Texture(), portrait = new THREE.Texture();
  loads[1].success(landscape);
  assert.equal(await active,true);
  loads[0].success(portrait);
  assert.equal(await old,false);
  assert.equal(mesh.material.uniforms.image.value,landscape);
  assert.equal(await backdrop.setFrame({url:'portrait.webp',width:100,height:200}),true);
  assert.equal(loads.length,2);
  assert.equal(mesh.material.uniforms.image.value,portrait);
  assert.equal(portrait.colorSpace,THREE.SRGBColorSpace);
  backdrop.dispose();
});

test('cover cropping preserves image aspect and storm refraction stays inside the source image', async () => {
  const {backdrop,loads,mesh} = setup();
  const ready = backdrop.setFrame({url:'portrait.webp',width:100,height:200});
  loads[0].success(new THREE.Texture());
  await ready;
  backdrop.resize(32,16);
  const uniforms = mesh.material.uniforms;
  assert.equal(uniforms.crop.value.x,1/1.02);
  assert.equal(uniforms.crop.value.y,.25/1.02);
  assert.deepEqual(mesh.scale.toArray(),[32,16,1]);
  assert.equal(mesh.position.y,-.05);
  assert.equal(mesh.material.toneMapped,false);
  assert.equal(mesh.material.depthWrite,false,'The image plane must not hide coral anchored below the median seabed');
  assert.ok(mesh.renderOrder<0,'The image renders behind all live geometry');
  backdrop.update({theme:{storm:true,current:3.4,brightness:.65},clock:2.368,moving:true,arena:'deep'});
  assert.ok(mesh.visible,'Caller-selected deep image must remain visible');
  const furthestUv=(.5+1.35*uniforms.distortion.value)*Math.max(...uniforms.crop.value.toArray());
  assert.ok(furthestUv<.5,'Strongest refraction must not reach clamped texture edges');
  assert.ok(uniforms.lightning.value>.99,'Storm strike should illuminate the baked reef immediately');
  backdrop.update({theme:{storm:true,current:3.4,brightness:.65},clock:Math.PI/1.7,moving:false});
  assert.equal(uniforms.distortion.value,0);
  assert.ok(uniforms.caustic.value>0, 'Reduced motion retains a frozen underwater light pattern');
  assert.equal(uniforms.brightness.value,.3);
  assert.equal(uniforms.lightning.value,0);
  backdrop.setVisible(false);
  assert.equal(backdrop.visible,false);
  backdrop.dispose();
});

test('dispose releases cached and subsequently arriving textures without late status changes', async () => {
  const {backdrop,scene,loads,statuses,mesh} = setup();
  let textureDisposals=0,geometryDisposals=0,materialDisposals=0;
  mesh.geometry.addEventListener('dispose',()=>geometryDisposals++);
  mesh.material.addEventListener('dispose',()=>materialDisposals++);
  const texture = new THREE.Texture();texture.addEventListener('dispose',()=>textureDisposals++);
  const ready=backdrop.setFrame({url:'a.webp',width:1,height:1});
  loads[0].success(texture);await ready;
  const pending=backdrop.setFrame({url:'b.webp',width:1,height:1});
  const late=new THREE.Texture();late.addEventListener('dispose',()=>textureDisposals++);
  backdrop.dispose();backdrop.dispose();
  loads[1].success(late);
  assert.equal(await pending,false);
  assert.equal(scene.children.length,0);
  assert.equal(textureDisposals,2);
  assert.equal(geometryDisposals,1);
  assert.equal(materialDisposals,1);
  assert.deepEqual(statuses,['ready']);
});

test('failed texture requests are retryable', async () => {
  const {backdrop,loads,statuses} = setup();
  const failed=backdrop.setFrame({url:'a.webp'});loads[0].failure();
  assert.equal(await failed,false);
  const retry=backdrop.setFrame({url:'a.webp'});
  assert.equal(loads.length,2);
  loads[1].success(new THREE.Texture());
  assert.equal(await retry,true);
  assert.deepEqual(statuses,['fallback','ready']);
  backdrop.dispose();
});

test('bleaching and disease preserve every backdrop ground treatment from clear water', () => {
  const {backdrop,mesh}=setup();
  const uniforms=mesh.material.uniforms;
  const values=()=>Object.fromEntries(Object.entries(uniforms).map(([key,{value}])=>[key,value?.toArray?.()??value]));
  backdrop.update({theme:reefTheme('clear-water'),clock:2,moving:true});
  const baseline=values();
  for(const id of ['severe-coral-bleaching','coral-disease']){
    backdrop.update({theme:reefTheme(id),clock:2,moving:true});
    assert.deepEqual(values(),baseline,`${id} must only change live corals`);
  }
  assert.equal('bleach' in uniforms,false);
  assert.doesNotMatch(mesh.material.fragmentShader,/bleach|paleSubstrate/);
  backdrop.dispose();
});

test('height data uses linear samples and cannot carry over from reef into open water', async () => {
  const {backdrop,loads,mesh}=setup();
  const ready=backdrop.setFrame({url:'reef.webp',heightField:{url:'height.png',minHeightMeters:-2,maxHeightMeters:6}});
  const image=new THREE.Texture(),height=new THREE.Texture();
  loads[0].success(image);loads[1].success(height);assert.equal(await ready,true);
  const uniforms=mesh.material.uniforms;
  assert.equal(height.colorSpace,THREE.NoColorSpace);
  assert.equal(uniforms.heightReady.value,1);
  assert.deepEqual(uniforms.heightRange.value.toArray(),[-2,6]);
  const ocean=backdrop.setFrame({url:'ocean.webp'});loads[2].success(new THREE.Texture());await ocean;
  assert.equal(uniforms.heightReady.value,0);assert.equal(uniforms.heightMap.value,null);
  backdrop.update({theme:{id:'clear-water',brightness:2},arena:'open-ocean'});
  assert.equal(uniforms.caustic.value,0,'Deep open water has no illuminated seafloor');
  backdrop.dispose();
});

test('CPU terrain anchors use GPU texel centres and the source image top-to-bottom orientation', async () => {
  const previousDocument=globalThis.document;
  const pixels=new Uint8ClampedArray([0,0,0,255,85,85,85,255,170,170,170,255,255,255,255,255]);
  globalThis.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:pixels})})})};
  const {backdrop,loads}=setup();
  try {
    const ready=backdrop.setFrame({url:'reef.webp',width:2,height:2,heightField:{url:'height.png',minHeightMeters:0,maxHeightMeters:10}});
    loads[0].success(new THREE.Texture());loads[1].success(new THREE.Texture({width:2,height:2}));await ready;
    backdrop.resize(10,10);
    assert.ok(Math.abs(backdrop.heightAt(-2.55,-2.55,10,10))<1e-10);
    assert.ok(Math.abs(backdrop.heightAt(2.55,2.55,10,10)-10)<1e-10);
    assert.ok(Math.abs(backdrop.heightAt(0,0,10,10)-5)<1e-10);
  } finally {
    backdrop.dispose();
    if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;
  }
});
