import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {WHALE_RIG} from './livingReefWhalePose.mjs';
import {CETACEAN_PROFILES,createCetaceanPose} from './livingReefCetaceanPose.mjs';

function rig(){
  const object=new THREE.Group(),map=new Map();
  for(const [name,parent,pivot] of WHALE_RIG){
    const bone=new THREE.Bone();bone.name=name;
    const origin=parent?WHALE_RIG.find(([n])=>n===parent)[2]:[0,0,0];
    bone.position.fromArray(pivot.map((v,i)=>v-origin[i]));
    (map.get(parent)||object).add(bone);map.set(name,bone);
  }
  return {object,bones:[...map.values()]};
}
const values=bones=>bones.flatMap(b=>b.quaternion.toArray());

test('owned cetacean profiles use articulated local poses and preserve route transforms',()=>{
  const rates={};
  for(const profile of Object.keys(CETACEAN_PROFILES)){
    const {object,bones}=rig(),positions=bones.map(b=>b.position.toArray());
    object.position.set(3,12,-18);object.rotation.set(.2,.4,0);
    const orientation=object.quaternion.toArray(),pose=createCetaceanPose({THREE,object,profile,seed:.4});
    for(let i=0;i<30;i++)pose.update({delta:1/60,speedBodyLengths:.25,turnRate:.1,pitch:.18});
    assert.deepEqual(object.position.toArray(),[3,12,-18]);assert.deepEqual(object.quaternion.toArray(),orientation);
    bones.forEach((b,i)=>{assert.deepEqual(b.position.toArray(),positions[i]);assert.ok(Math.abs(b.quaternion.length()-1)<1e-12);});
    rates[profile]=pose.stats.phase;assert.equal(pose.stats.bones,16);
  }
  assert.ok(rates.bottlenose>rates['pilot-whale']*1.4);
  assert.ok(rates['pilot-whale']>rates['sperm-whale']*1.4);
});

test('accelerated cadence stays consistent at30/60/120Hz, pauses exactly, and disposes',()=>{
  const runs=[];
  for(const fps of [30,60,120]){
    const {object,bones}=rig(),pose=createCetaceanPose({THREE,object,profile:'bottlenose',seed:.23});
    for(let i=0;i<fps*8;i++)pose.update({delta:1/fps,speedBodyLengths:.45,driveBodyLengths:.45});
    runs.push({phase:pose.stats.phase,quaternions:values(bones)});
    const before=values(bones),stats={...pose.stats};
    for(let i=0;i<60;i++)pose.update({delta:1,moving:false,cycle:999,turnRate:-.6});
    assert.deepEqual(values(bones),before);assert.deepEqual(pose.stats,stats);
    pose.update({delta:1/fps,cycle:1});assert.ok(pose.stats.phase<1,'Only route-cycle change resets stroke');
    const disposed=values(bones);pose.dispose();pose.dispose();pose.update({delta:1,cycle:2});assert.deepEqual(values(bones),disposed);
  }
  for(const run of runs.slice(1)){
    assert.ok(Math.abs(run.phase-runs[0].phase)<.008,'Numerical cadence difference stays well below one visible frame');
    assert.ok(Math.max(...run.quaternions.map((v,i)=>Math.abs(v-runs[0].quaternions[i])))<.004);
  }
});

test('unknown profiles fail clearly and unrigged source meshes retain their loader fallback',()=>{
  assert.throws(()=>createCetaceanPose({THREE,object:new THREE.Group(),profile:'unknown'}),RangeError);
  assert.equal(createCetaceanPose({THREE,object:new THREE.Group(),profile:'bottlenose'}),null);
});
