import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { approachColony, steerReefFish } from './livingReefSteering.mjs';
import { reefFishLocalPose, createReefClipSteering } from './livingReefFishPose.mjs';
import { createReefMotion } from './livingReefMotion.mjs';

test('a near colony does not reverse a camera entrance and the exit matches the first glide',()=>{
  const arrival={start:new T.Vector3(-.12,.38,.25),tangent:new T.Vector3(2,1,-8),seconds:3.2};
  const end=new T.Vector3(.08,.49,-.92),exit=new T.Vector3(.01,0,-.045);
  const chord=end.clone().sub(arrival.start);
  for(let i=0;i<=240;i++){
    const p=end.clone(),v=exit.clone();
    approachColony(arrival,arrival.seconds*i/240,p,v);
    assert.ok(v.dot(chord)>0);
    if(i===0)assert.ok(p.distanceTo(arrival.start)<1e-10);
    if(i===240){assert.ok(p.distanceTo(end)<1e-10);assert.ok(v.distanceTo(exit)<1e-10);}
  }
});

test('anticipation reaches the head first and a delayed arc travels through the spine and tail',()=>{
  const record={forage:{length:.4},foragePitchRate:.32,forageTurnRadius:Infinity,
    forageSpeedChange:0,forageTurnRate:0,forageLookAheadTurnRate:.85};
  const step=(rate=.0)=>steerReefFish(record,rate,.21,.65,1/60);
  for(let i=0;i<14;i++)step();
  const turn=record.fishTurn;
  assert.ok(turn.lead>.08&&turn.bank>.05);
  assert.equal(turn.bend,0);assert.equal(turn.tail,0);
  record.forageTurnRadius=.4;record.forageTurnRate=.85;
  for(let i=0;i<14;i++)step(i*.85/60);
  assert.ok(turn.bend>turn.tail&&turn.tail>.06);
  const angles=reefFishLocalPose(1,{fishTurn:turn,turnRate:turn.rate});
  const yaw=i=>angles[i*3+1];
  assert.ok(yaw(0)+yaw(1)>.07);
  assert.ok([0,2,3,4,5,6].reduce((sum,i)=>sum+yaw(i),0)<-.1);
  assert.ok(angles[2]>.1&&angles[0]>.005);
  record.forageTurnRadius=Infinity;record.forageTurnRate=record.forageLookAheadTurnRate=0;
  for(let i=0;i<20;i++)step(.2);
  assert.ok(turn.tail>turn.bend&&turn.tail>turn.lead*3);
  const stopped={...turn};steerReefFish(record,-2,.3,.2,0);
  assert.deepEqual(turn,stopped);
});

test('additive steering leaves no drift on constant authored clip tracks',()=>{
  for(const name of ['posterior','spine_01']){
    const object=new T.Group(),body=new T.Bone(),head=new T.Bone(),tail=new T.Bone();
    object.add(body);body.add(head,tail);head.name='head';tail.name=name;
    body.rotation.set(.2,1.3,-.25);tail.rotation.set(.1,0,0);
    const clip=createReefClipSteering(T,object),base=tail.quaternion.clone();
    const turn={lead:.15,bend:.4,tail:.3};
    clip.apply(turn);const posed=tail.quaternion.clone();
    assert.ok(posed.angleTo(base)>.03);
    for(let i=0;i<120;i++){clip.restore();clip.apply(turn);}
    assert.deepEqual(tail.quaternion.toArray(),posed.toArray());
    clip.restore();clip.apply(null);assert.deepEqual(tail.quaternion.toArray(),base.toArray());
  }
});

test('fish remain oriented through three-dimensional turns at phone and desktop frame rates',()=>{
  for(const fps of [30,60]){
    const motion=createReefMotion({THREE:T}),body=new T.Group(),camera=new T.PerspectiveCamera(100,.46,.05,100);
    camera.position.set(0,.3,0);camera.lookAt(0,.7,-2);camera.updateMatrixWorld();
    motion.setReefSites({camera,platform:true,floor:()=>0,corals:[
      {id:'a',x:-.56,y:0,z:-2.3,radius:.22,height:.34},{id:'b',x:.42,y:0,z:-1.6,radius:.19,height:.27},
    ]});
    const entry={cardId:'queen-angelfish',id:'q',coralId:'a',species:'fish',seed:.36};
    const last=new T.Quaternion();let bent=0,banked=0,climbing=0;
    for(let i=0;i<95*fps;i++){
      const age=i/fps;motion.update({moving:true,clock:age,delta:1/fps});
      const p=motion.updateCreature(body,entry,{age,scale:.19,articulated:true,arrivalCamera:camera});
      if(i)assert.ok(last.angleTo(body.quaternion)*fps<2.5);
      last.copy(body.quaternion);
      if(p.arriving)continue;
      if(Math.abs(p.fishTurn.bend)>.21)bent++;
      if(Math.abs(p.fishTurn.bank)>.12)banked++;
      if(Math.abs(p.pitch)>.09)climbing++;
    }
    assert.ok(bent>fps&&banked>fps&&climbing>fps);
    motion.dispose();
  }
});
