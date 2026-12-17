import test from 'node:test';import assert from 'node:assert/strict';import * as T from 'three';
import {REEF_FISH_JOINTS,reefFishLocalPose,createReefFishPose,createReefClipSteering} from './livingReefFishPose.mjs';
function rig(){const object=new T.Group();for(const name of REEF_FISH_JOINTS){const b=new T.Bone();b.name=name;object.add(b);}return object;}
test('fish skeleton gives paired pectorals a phased stroke while the head remains quiet',()=>{
 for(const profile of ['angelfish','parrotfish','tang']){
  let head=0,fin=0,tail=0;for(let f=0;f<128;f++){const a=reefFishLocalPose(f/128*Math.PI*2,{profile});head=Math.max(head,Math.abs(a[4]));fin=Math.max(fin,Math.abs(a[8*3+2]));tail=Math.max(tail,Math.abs(a[7*3+1]));assert.ok([...a].every(Number.isFinite));}
  assert.ok(fin>head*30&&fin>tail*2);const a=reefFishLocalPose(0,{profile}),b=reefFishLocalPose(Math.PI*2,{profile});for(let i=0;i<a.length;i++)assert.ok(Math.abs(a[i]-b[i])<1e-12);
 }
});
test('fish fins steer and bank into actual turns, with pitch trim independent of parent transform',()=>{
 const a=reefFishLocalPose(.7,{turnRate:.4,pitch:.3}),b=reefFishLocalPose(.7,{turnRate:-.4,pitch:-.3});
 assert.ok(a[2]>0&&b[2]<0);assert.notEqual(a[8*3+2],-a[11*3+2]);assert.notEqual(a[8*3],b[8*3]);
 const object=rig(),parent=new T.Group();parent.position.set(2,8,3);parent.rotation.set(.2,.7,.1);parent.add(object);parent.updateMatrix();const matrix=parent.matrix.clone();
 const pose=createReefFishPose({THREE:T,object,profile:'parrotfish'});for(let f=0;f<180;f++)pose.update({delta:1/60,turnRate:.3,pitch:.2,driveBodyLengths:.6});
 parent.updateMatrix();assert.deepEqual(parent.matrix.elements,matrix.elements);
 const before=object.children.map(b=>b.quaternion.toArray());pose.update({delta:40,moving:false,turnRate:-1,pitch:-1});assert.deepEqual(object.children.map(b=>b.quaternion.toArray()),before);
 pose.dispose();pose.dispose();assert.ok(object.children.every(b=>b.quaternion.equals(new T.Quaternion())));
 assert.equal(createReefFishPose({THREE:T,object:new T.Group()}),null);
});

test('sunfish uses synchronized dorsal and anal strokes with a rigid body and quiet clavus',()=>{
 let fin=0;for(let f=0;f<128;f++){
  const a=reefFishLocalPose(f/128*Math.PI*2,{profile:'sunfish',effort:.6});
  assert.equal(Math.abs(a[6*3+1]),0);assert.equal(Math.abs(a[7*3+1]),0);
  assert.equal(a[0],0);assert.equal(a[1],0);
  assert.ok(Math.abs(a[14*3+2]+a[18*3+2])<1e-12);
  fin=Math.max(fin,Math.abs(a[14*3+2]));
 }
 assert.ok(fin>.20);
 const object=rig(),controller=createReefFishPose({THREE:T,object,profile:'sunfish'});
 for(let f=0;f<600;f++){const stats=controller.update({delta:1/60,driveBodyLengths:.6});assert.ok(stats.strokeHz>.4&&stats.strokeHz<.6);}
 const before=object.children.map(b=>b.quaternion.toArray());controller.update({delta:3,moving:false});assert.deepEqual(object.children.map(b=>b.quaternion.toArray()),before);
 controller.dispose();
});


test('authored lionfish fan rays ripple with delayed tips and retain clip ownership without drift',async()=>{
 const {readFileSync}=await import('node:fs'),{GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
 globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,{type},data);}};
 const raw=readFileSync(new URL('../../../public/models/reef/lionfish.glb',import.meta.url)),size=raw.readUInt32LE(12),json=JSON.parse(raw.subarray(20,20+size));
 const binary=raw.subarray(28+size,28+size+raw.readUInt32LE(20+size));
 for(const mesh of json.meshes)for(const primitive of mesh.primitives)delete primitive.material;
 delete json.materials;delete json.images;delete json.textures;delete json.samplers;
 json.buffers[0].uri=`data:application/octet-stream;base64,${binary.toString('base64')}`;
 const gltf=await new GLTFLoader().parseAsync(JSON.stringify(json),''),object=gltf.scene,mixer=new T.AnimationMixer(object);
 mixer.clipAction(gltf.animations[0]).play();mixer.setTime(.3);object.updateMatrixWorld(true);
 const control=createReefClipSteering(T,object),rays=[];object.traverse(b=>{if(/^fan_[LR]_/.test(b.name))rays.push(b);});
 assert.equal(rays.length,54);const base=rays.map(b=>b.quaternion.clone()),route=object.matrix.clone();
 const turn={lead:.1,bend:.2,tail:.15,brake:.3,rate:.3},pose={swimTime:1.2,driveBodyLengths:.4};
 control.apply(turn,pose);const shown=rays.map(b=>b.quaternion.clone());
 assert.ok(shown.every((q,i)=>q.angleTo(base[i])<.12));assert.ok(shown.some((q,i)=>q.angleTo(base[i])>.02));
 for(let frame=0;frame<240;frame++){control.restore();control.apply(turn,pose);}
 assert.deepEqual(rays.map(b=>b.quaternion.toArray()),shown.map(q=>q.toArray()),'Paused clip time cannot accumulate fan offsets');
 control.restore();assert.deepEqual(rays.map(b=>b.quaternion.toArray()),base.map(q=>q.toArray()));
 control.apply(turn,{...pose,swimTime:1.5});assert.ok(rays.some((b,i)=>b.quaternion.angleTo(shown[i])>.01));
 control.restore();object.updateMatrix();assert.deepEqual(object.matrix.elements,route.elements);
 mixer.stopAllAction();mixer.uncacheRoot(object);
});
