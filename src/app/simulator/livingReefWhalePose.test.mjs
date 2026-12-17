import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWhalePose, WHALE_RIG, whaleLocalPose, whaleStrokePlan } from './livingReefWhalePose.mjs';

function makeRig() {
  const object=new THREE.Group(),byName=new Map();
  for(const [name,parent,pivot] of WHALE_RIG) {
    const bone=new THREE.Bone();bone.name=name;
    const origin=parent?WHALE_RIG.find(r=>r[0]===parent)[2]:[0,0,0];
    bone.position.fromArray(pivot.map((v,i)=>v-origin[i]));
    (parent?byName.get(parent):object).add(bone);byName.set(name,bone);
  }
  return {object,bones:[...byName.values()]};
}
const snapshot=bones=>bones.flatMap(b=>b.quaternion.toArray());

test('older meshes without the named rig retain their mixer fallback',()=>{
  assert.equal(createWhalePose({THREE,object:new THREE.Group()}),null);
});

test('controller bends the entire skeleton without translating any bone',()=>{
  const {object,bones}=makeRig(),positions=bones.map(b=>b.position.toArray());
  const pose=createWhalePose({THREE,object});
  for(let i=0;i<300;i++)pose.update({delta:1/60,time:i/60,speedBodyLengths:.17,turnRate:.08,pitch:.12});
  assert.equal(pose.stats.bones,16);assert.equal(pose.stats.bankOwner,'controller');
  for(let i=0;i<bones.length;i++) {
    assert.deepEqual(bones[i].position.toArray(),positions[i]);
    assert.ok(Math.abs(bones[i].quaternion.length()-1)<1e-12);
  }
  assert.notDeepEqual(bones[1].quaternion.toArray(),[0,0,0,1]);
  assert.notDeepEqual(bones[3].quaternion.toArray(),[0,0,0,1]);
  assert.notEqual(bones[12].rotation.z,-bones[13].rotation.z,'Fins react asymmetrically to the turn');
});

test('propulsion phase is continuous through speed changes and freezes with reduced motion',()=>{
  const {object,bones}=makeRig(),pose=createWhalePose({THREE,object});
  let prior=-1,slowHz=0;
  for(let i=0;i<300;i++) {
    pose.update({delta:1/60,time:i/60,speedBodyLengths:i<120?.07:.4,driveBodyLengths:i<120?.07:.5});
    assert.ok(pose.stats.phase>prior);assert.ok(pose.stats.phase-prior<1||prior===-1);
    prior=pose.stats.phase;if(i===119)slowHz=pose.stats.strokeHz;
  }
  assert.ok(pose.stats.strokeHz>slowHz*1.3);
  const before=snapshot(bones),phase=pose.stats.phase;
  for(let i=0;i<20;i++)pose.update({delta:1,moving:false,time:999,turnRate:.5,pitch:.4});
  assert.deepEqual(snapshot(bones),before);assert.equal(pose.stats.phase,phase);
  pose.update({delta:1/60,cycle:1});assert.ok(pose.stats.phase<.1,'Only an offscreen transit reset restarts the stroke');
});

test('fallback pose values and derivatives meet at the loop seam',()=>{
  const a=whaleLocalPose(0),b=whaleLocalPose(2*Math.PI),eps=1e-5;
  const left=whaleLocalPose(2*Math.PI-eps),right=whaleLocalPose(eps);
  for(let i=0;i<a.length;i++) {
    assert.ok(Math.abs(a[i]-b[i])<1e-12);
    assert.ok(Math.abs((a[i]-left[i])/eps-(right[i]-b[i])/eps)<1e-4);
  }
});

test('instances remain independent and disposed controllers stop writing',()=>{
  const a=makeRig(),b=makeRig(),one=createWhalePose({THREE,object:a.object}),two=createWhalePose({THREE,object:b.object});
  one.update({delta:.1,turnRate:.3});two.update({delta:.1,turnRate:-.3});
  assert.notDeepEqual(snapshot(a.bones),snapshot(b.bones));
  const before=snapshot(a.bones);one.dispose();one.update({delta:1,cycle:5});assert.deepEqual(snapshot(a.bones),before);
});


test('turn bank lowers the inside pectoral side in the Y-up, -Z-forward frame',()=>{
  const left=whaleLocalPose(0,{turnRate:.3}),right=whaleLocalPose(0,{turnRate:-.3});
  const leftRotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(left[0],left[1],left[2]));
  const rightRotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(right[0],right[1],right[2]));
  assert.ok(new THREE.Vector3(-1,0,0).applyQuaternion(leftRotation).y<0);
  assert.ok(new THREE.Vector3(1,0,0).applyQuaternion(rightRotation).y<0);
});

test('whale power bouts ease into a quiet coast with continuous phase and bounded fin changes',()=>{
 const {object,bones}=makeRig(),controller=createWhalePose({THREE,object,seed:.41});
 let minAmp=2,maxAmp=0,maxStep=0,previous=snapshot(bones),priorPhase=0;const activities=new Set();
 for(let i=0;i<7200;i++){
  controller.update({delta:1/60,speedBodyLengths:.16,driveBodyLengths:.16,turnRate:.08,pitch:.12});
  minAmp=Math.min(minAmp,controller.stats.amplitude);maxAmp=Math.max(maxAmp,controller.stats.amplitude);activities.add(controller.stats.activity);
  assert.ok(controller.stats.phase>=priorPhase);priorPhase=controller.stats.phase;
  const current=snapshot(bones);if(i>0)for(let j=0;j<current.length;j++)maxStep=Math.max(maxStep,Math.abs(current[j]-previous[j]));previous=current;
 }
 assert.ok(minAmp<.30&&maxAmp>1);assert.ok(activities.has('glide')&&activities.has('power'));
 assert.ok(maxStep<.015,'No fin or fluke snap when coasting begins or ends');
 const before=snapshot(bones),stats={...controller.stats};controller.update({delta:100,moving:false,time:999,cycle:44,turnRate:-.7});
 assert.deepEqual(snapshot(bones),before);assert.deepEqual(controller.stats,stats);
});

test('whale variation is deterministic per animal and demanding movement suppresses long coasts',()=>{
 assert.deepEqual(whaleStrokePlan(17,.23,.16),whaleStrokePlan(17,.23,.16));
 assert.notDeepEqual(whaleStrokePlan(17,.23,.16),whaleStrokePlan(17,.76,.16));
 let coast=0,driveCoast=0;
 for(let t=0;t<80;t+=.1){coast+=whaleStrokePlan(t,.4,.16).glide;driveCoast+=whaleStrokePlan(t,.4,.6).glide;}
 assert.ok(coast>driveCoast*4);
});
