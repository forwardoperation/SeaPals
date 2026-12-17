import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createAuthoredFishSwim} from './livingReefAuthoredSwim.mjs';
globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,{type},data);}};

async function loadFish(suffix=''){
 const raw=fs.readFileSync(new URL(`../../../public/models/reef/barracuda${suffix}.glb`,import.meta.url));
 const length=raw.readUInt32LE(12),gltf=JSON.parse(raw.subarray(20,20+length));
 const binary=raw.subarray(28+length,28+length+raw.readUInt32LE(20+length));
 for(const mesh of gltf.meshes)for(const primitive of mesh.primitives)delete primitive.material;
 delete gltf.materials;delete gltf.images;delete gltf.textures;delete gltf.samplers;
 gltf.buffers[0].uri=`data:application/octet-stream;base64,${binary.toString('base64')}`;
 const result=await new GLTFLoader().parseAsync(JSON.stringify(gltf),'');
 result.scene.traverse(mesh=>{if(mesh.isMesh)mesh.material=new T.MeshStandardMaterial();});
 return result.scene;
}

test('owned barracuda faces forward and its vertex gait preserves source buffers, route and paused pose',async()=>{
 for(const suffix of ['', '-lod1']){
  const object=await loadFish(suffix),meshes=[];object.traverse(m=>{if(m.isMesh)meshes.push(m);});
  const original=meshes[0].geometry,position=original.attributes.position;
  let headMin=Infinity,headMax=-Infinity,tailMin=Infinity,tailMax=-Infinity;
  for(let i=0;i<position.count;i++){
   if(position.getZ(i)<-.4){headMin=Math.min(headMin,position.getY(i));headMax=Math.max(headMax,position.getY(i));}
   if(position.getZ(i)>.4){tailMin=Math.min(tailMin,position.getY(i));tailMax=Math.max(tailMax,position.getY(i));}
  }
  assert.ok(tailMax-tailMin>(headMax-headMin)*1.8,'Tall caudal fan is behind the -Z-facing head');
  const originalPositions=position.array.slice(),originalUV=original.attributes.uv.array.slice();
  const route=new T.Group();route.position.set(8,4,2);route.rotation.set(.2,.4,.1);route.add(object);route.updateMatrix();
  const matrix=route.matrix.clone(),controller=createAuthoredFishSwim({THREE:T,object,seed:.2});assert.ok(controller);
  assert.notEqual(meshes[0].geometry,original);
  assert.deepEqual(meshes[0].geometry.attributes.position.array,originalPositions);
  assert.deepEqual(meshes[0].geometry.attributes.uv.array,originalUV);
  const fin=meshes[0].geometry.attributes.reefFin;assert.ok([...fin.array].every(Number.isFinite));
  let finVertices=0;for(let i=0;i<fin.count;i++)if(fin.getY(i)>.95)finVertices++;assert.ok(finVertices>30);
  for(let i=0;i<120;i++)controller.update({delta:1/60,driveBodyLengths:.5,effort:.8,turnRate:.25});
  assert.ok(new T.Vector3(1,0,0).applyQuaternion(object.quaternion).y>0,'Bank inward through a positive-Y left turn');
  const pose=object.quaternion.clone(),stats={...controller.stats};assert.ok(Math.abs(stats.headAngle)>0);
  for(let i=0;i<60;i++)controller.update({delta:1/60,moving:false,turnRate:-1});
  assert.deepEqual(object.quaternion.toArray(),pose.toArray());assert.deepEqual(controller.stats,stats);
  route.updateMatrix();assert.deepEqual(route.matrix.elements,matrix.elements);
  const shader={uniforms:{},vertexShader:'#include <beginnormal_vertex>\n#include <begin_vertex>'};
  meshes[0].material.onBeforeCompile(shader,null);assert.equal(shader.uniforms.reefSwimClock.value,0);
  assert.equal(shader.uniforms.reefSwimSingle.value[0],stats.phase);
  let disposed=0;meshes[0].geometry.addEventListener('dispose',()=>disposed++);
  controller.dispose();controller.dispose();assert.equal(disposed,1);assert.equal(meshes[0].geometry,original);
  assert.deepEqual(original.attributes.position.array,originalPositions);assert.equal(original.attributes.reefFin,undefined);
 }
});

test('authored cruise phase is frame-rate independent and leaves an existing skeletal model alone',()=>{
 const phases=[];
 for(const fps of [30,60,120]){
  const object=new T.Group(),geometry=new T.BoxGeometry(.2,.2,1),mesh=new T.Mesh(geometry,new T.MeshStandardMaterial());object.add(mesh);
  const controller=createAuthoredFishSwim({THREE:T,object,seed:.37});
  for(let i=0;i<fps*4;i++)controller.update({delta:1/fps,driveBodyLengths:.4});
  phases.push(controller.stats.phase);controller.dispose();
 }
 assert.ok(phases.every(phase=>Math.abs(phase-phases[0])<1e-11));
 const skinned=new T.SkinnedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial()),source=skinned.geometry;
 assert.equal(createAuthoredFishSwim({THREE:T,object:skinned}),null);assert.equal(skinned.geometry,source);
});
