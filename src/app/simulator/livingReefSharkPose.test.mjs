import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {evaluateMooreaSharkPose,createReefSharkPose} from './livingReefSharkPose.mjs';

const names=['head','spine_01','spine_02','spine_03','spine_04','spine_05','spine_06','caudal',
 'upper_lobe','pectoral_L','pectoral_R','pelvic_L','pelvic_R'];
function makeRig(){const object=new T.Group(),body=new T.Group();body.name='MooreaSharkBody';object.add(body);
 for(const name of names){const b=new T.Bone();b.name=name;b.quaternion.setFromEuler(new T.Euler(.1,.2,.3));body.add(b);}return object;}

test('homepage body wave is periodic, increasingly flexible behind a quiet head',()=>{
 let tail=0,nose=0,lobe=0;
 for(let i=0;i<=120;i++){
   const p=evaluateMooreaSharkPose({phase:i/120*Math.PI*2,time:0});
   const tangent=['spine_01','spine_02','spine_03','spine_04','spine_05','spine_06','caudal'].reduce((sum,n)=>sum+p.joints[n][2],0);
   assert.ok(Math.abs(tangent-p.tailTangent)<1e-12,'Local joints subtract inherited parent bend');
   tail=Math.max(tail,Math.abs(tangent));nose=Math.max(nose,Math.abs(p.joints.head[2]));lobe=Math.max(lobe,Math.abs(p.joints.upper_lobe[2]));
 }
 assert.ok(tail>nose*15);assert.ok(lobe>.10);
 const first=evaluateMooreaSharkPose({phase:0,time:0}),last=evaluateMooreaSharkPose({phase:Math.PI*2,time:0});
 for(const n of names)for(let a=0;a<3;a++)assert.ok(Math.abs(first.joints[n][a]-last.joints[n][a])<1e-12);
});

test('stroke anticipates speed, fins steer, and turning bends the trailing spine',()=>{
 const slow=evaluateMooreaSharkPose({phase:.8,speedBodyLengths:.675,driveBodyLengths:.675});
 const fast=evaluateMooreaSharkPose({phase:.8,speedBodyLengths:.675,driveBodyLengths:1.1});
 assert.ok(fast.strokeHz>slow.strokeHz+.4);assert.ok(fast.amplitude>slow.amplitude);
 const turn=evaluateMooreaSharkPose({phase:.8,speedBodyLengths:.675,turnRate:.3,pitch:.08});
 assert.ok(turn.tailTangent<slow.tailTangent);assert.ok(turn.bodyRoll<slow.bodyRoll);
 assert.notDeepEqual(turn.joints.pectoral_L,slow.joints.pectoral_L);
 assert.notDeepEqual(turn.joints.pectoral_R,slow.joints.pectoral_R);
});

test('controller freezes exactly, preserves route transform and restores source rest poses',()=>{
 const object=makeRig();object.position.set(3,7,2);object.quaternion.setFromEuler(new T.Euler(.2,.7,.1));
 const route=object.matrix.clone(),position=object.position.clone(),orientation=object.quaternion.clone();
 const original=object.getObjectByName('head').quaternion.clone();
 const controller=createReefSharkPose({THREE:T,object,seed:.3});
 for(let f=0;f<180;f++)controller.update({delta:1/60,heading:f*.002,turnRate:.12,speedBodyLengths:.8});
 const snapshot=[];object.traverse(o=>snapshot.push(o.quaternion.toArray()));const phase=controller.stats.phase;
 controller.update({delta:20,moving:false,heading:4,turnRate:1,pitch:1});
 const frozen=[];object.traverse(o=>frozen.push(o.quaternion.toArray()));assert.deepEqual(frozen,snapshot);assert.equal(controller.stats.phase,phase);
 assert.deepEqual(object.position,position);assert.deepEqual(object.quaternion.toArray(),orientation.toArray());assert.deepEqual(object.matrix,route);
 controller.dispose();assert.deepEqual(object.getObjectByName('head').quaternion.toArray(),original.toArray());
});

test('heading history unwraps angles and resets on an offscreen route change',()=>{
 const object=makeRig(),controller=createReefSharkPose({THREE:T,object,seed:0});
 let previous=null,maxStep=0;
 for(let f=0;f<300;f++){
   const yaw=3+f*.002,wrapped=Math.atan2(Math.sin(yaw),Math.cos(yaw));
   controller.update({delta:1/60,heading:wrapped,turnRate:.12,speedBodyLengths:.675,cycle:0});
   const q=object.getObjectByName('caudal').quaternion.clone();if(previous)maxStep=Math.max(maxStep,previous.angleTo(q));previous=q;
 }
 assert.ok(maxStep<.03,`No wrap spike: ${maxStep}`);
 controller.update({delta:1/60,heading:-1,turnRate:0,cycle:1});assert.equal(controller.stats.historySamples,1);
 assert.equal(createReefSharkPose({THREE:T,object:new T.Group()}),null);
});
