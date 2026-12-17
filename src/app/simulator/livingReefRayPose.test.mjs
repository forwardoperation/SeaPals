import test from 'node:test';import assert from 'node:assert/strict';import * as T from 'three';
import {REEF_RAY_JOINTS,reefRayLocalPose,createReefRayPose} from './livingReefRayPose.mjs';
const rig=()=>{const object=new T.Group();for(const name of REEF_RAY_JOINTS){const b=new T.Bone();b.name=name;object.add(b);}return object;};
test('ray wings have coherent inherited span angles and opposing symmetric joint signs',()=>{
 for(let f=0;f<128;f++){
  const phase=f/128*Math.PI*2,a=reefRayLocalPose(phase,{effort:.6,time:0});let left=0,right=0;
  for(let i=0;i<4;i++){left+=a[(4+i)*3+2];right+=a[(8+i)*3+2];assert.ok(Math.abs(left+right)<1e-12);}
  assert.ok(Math.abs(left)<.6);assert.ok([...a].every(Number.isFinite));
  const b=reefRayLocalPose(phase+Math.PI*2,{effort:.6,time:0});for(let i=0;i<a.length;i++)assert.ok(Math.abs(a[i]-b[i])<1e-12);
 }
});
test('ray steering changes wing loading, with exact paused state and no parent route mutation',()=>{
 const object=rig(),parent=new T.Group();parent.position.set(3,8,-2);parent.rotation.set(.1,.3,.2);parent.add(object);parent.updateMatrix();const matrix=parent.matrix.clone();
 const controller=createReefRayPose({THREE:T,object,seed:.2});for(let i=0;i<300;i++)controller.update({delta:1/60,turnRate:.4,pitch:.2});
 const poses=object.children.map(b=>b.quaternion.toArray()),stats={...controller.stats};assert.ok(stats.bank>0);
 controller.update({delta:30,moving:false,turnRate:-.5,pitch:-.4});assert.deepEqual(object.children.map(b=>b.quaternion.toArray()),poses);assert.deepEqual(controller.stats,stats);
 parent.updateMatrix();assert.deepEqual(parent.matrix.elements,matrix.elements);controller.dispose();assert.ok(object.children.every(b=>b.quaternion.equals(new T.Quaternion())));
 const a=reefRayLocalPose(.4,{turnRate:.4}),b=reefRayLocalPose(.4,{turnRate:-.4});assert.notEqual(a[4*3+2],b[4*3+2]);
});
