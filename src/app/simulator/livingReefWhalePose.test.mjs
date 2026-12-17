import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWhalePose, WHALE_RIG, whaleLocalPose } from './livingReefWhalePose.mjs';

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
