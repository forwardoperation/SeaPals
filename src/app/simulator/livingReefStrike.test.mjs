import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { reefStrikeCue, createStrikePass, createStrikeDirector, leaseStrikeActor, deferStrikeRelease, STRIKE_CONTACT, STRIKE_DURATION, STRIKE_ARRIVAL_WAIT, STRIKE_MAX_DURATION } from './livingReefStrike.mjs';
import { createStrikeApproach, createStrikeRejoin, strikeExitSide } from './livingReefStrikeApproach.mjs';
import { createReefCameras } from './livingReefCamera.mjs';

const cards={shark:{kind:'creature'},clown:{kind:'creature'},reef:{kind:'coral'}};
const entries=[{id:'player:1',cardId:'shark',side:'player'},
  ...['2','3'].map(id=>({id:'opponent:'+id,cardId:'clown',side:'opponent'}))];
const checkpoint={id:7,outcome:'attack-succeeded',playerRole:'attacker',
  event:{type:'faceoff-result',attackerInstanceId:'1',sourceCardId:'shark',defenderCardId:'clown'},
  discardCue:{cardId:'clown',sourceOwner:'opponent',targetInstanceId:'slot-card:3'}};

test('strike uses confirmed public attack and exact target instance, even with identical neighbours',()=>{
  const cue=reefStrikeCue(checkpoint,entries,cards);
  assert.equal(cue.attacker,entries[0]);assert.equal(cue.prey,entries[2]);
  const online={...checkpoint,discardCue:null,event:{...checkpoint.event,targetInstanceId:'3',reefDestroyed:true}};
  assert.equal(reefStrikeCue(online,entries.slice(0,2),cards).prey.id,'opponent:3');
  const defending={...checkpoint,outcome:'defense-broken',playerRole:'defender',discardCue:{...checkpoint.discardCue,sourceOwner:'player'}};
  const flipped=entries.map(c=>({...c,side:c.side==='player'?'opponent':'player',id:c.id.replace(/player|opponent/,c.side==='player'?'opponent':'player')}));
  assert.equal(reefStrikeCue(defending,flipped,cards).prey.id,'player:3');
});
test('no consumption for a block, damage, recovery, tutorial, ambiguous target or unrelated discard',()=>{
  for(const change of [{discardCue:null},{tutorialTeachingStep:0},{outcome:'attack-blocked'},
    {discardCue:{cardId:'clown',sourceOwner:'opponent'}},{discardCue:{...checkpoint.discardCue,sourceOwner:'player'}},
    {event:{...checkpoint.event,defenderCardId:'reef'}},{event:{...checkpoint.event,type:'regenerate'}}]){
    assert.equal(reefStrikeCue({...checkpoint,...change},entries,cards),null);
  }
});
test('the mouth reaches the contact point continuously before the victim disappears',()=>{
  for(const camera of [new T.PerspectiveCamera(90,.46,.05,180),new T.OrthographicCamera(-7,7,15,-15,.1,100)]){
    camera.position.z=6;camera.updateMatrixWorld();
    const sample=createStrikePass({THREE:T,camera,preyPosition:new T.Vector3(.3,0,0),seed:.75,attackerSpan:3,preySpan:.2});
    const before=sample(STRIKE_CONTACT-.0001),start=before.source.clone();
    assert.equal(before.preyVisible,true);
    const hit=sample(STRIKE_CONTACT);assert.equal(hit.preyVisible,false);
    assert.ok(start.distanceTo(hit.source)<.01);
    assert.ok(hit.source.clone().addScaledVector(hit.direction,.435*hit.size).distanceTo(hit.target)<hit.size*.15);
    assert.equal(sample(STRIKE_DURATION).phase,'complete');
  }
});
test('a resident target keeps its actual location, size and orientation as the attack begins',()=>{
  const camera=new T.PerspectiveCamera(75,.46,.05,120);camera.updateMatrixWorld();
  const life=new T.Group(),host={dataset:{}},creatures=new Map(),victim=new T.Group();
  const cue=reefStrikeCue(checkpoint,entries,cards);
  victim.position.set(-.24,-.31,-2.5);victim.scale.setScalar(.047);
  victim.rotation.set(.05,.81,-.08);
  creatures.set(cue.prey.id,{group:victim});
  const director=createStrikeDirector({THREE:T,life,host,
    createActor:()=>({group:new T.Group(),visual:new T.Group(),span:1}),release(){},scatter(){}});
  director.sync(cue,()=>{},camera,creatures,0,true);director.update(0,0,creatures);
  const target=life.children[1];
  assert.ok(target.position.distanceTo(victim.position)<1e-10);
  assert.ok(target.quaternion.angleTo(victim.quaternion)<1e-6);
  assert.equal(target.scale.x,victim.scale.x);
  director.clear();
});
test('a preview is one continuous side chase with a single timed response and no permanent actors',()=>{
  const camera=new T.PerspectiveCamera(90,.46,.05,120);camera.updateMatrixWorld();
  const life=new T.Group(),host={dataset:{}},creatures=new Map(),pulses=[],calls=[];
  const cue={...reefStrikeCue(checkpoint,entries,cards),leadIn:1.16};
  const director=createStrikeDirector({THREE:T,life,host,
    createActor:entry=>({group:new T.Group(),visual:new T.Group(),span:entry===cue.attacker?1.85:.27}),
    release(){},scatter:(...args)=>pulses.push(args)});
  director.sync(cue,v=>calls.push(v),camera,creatures,0,true);
  let last,enter=0,contact=0;
  for(let frame=0;frame<230;frame++){
    const t=frame/60;
    director.update(t,1/60,creatures);
    if(t>=cue.leadIn+STRIKE_DURATION)break;
    const [shark,tang]=life.children;
    assert.equal(shark.visible,t>=cue.leadIn);
    assert.equal(tang.visible,t<cue.leadIn+STRIKE_CONTACT);
    if(t<cue.leadIn)assert.equal(pulses.length,0);
    if(tang.visible){
      const screen=tang.position.clone().project(camera);
      if(!last)assert.ok(Math.abs(screen.x)>1.12);
      else assert.ok(screen.distanceTo(last)<.032,'No mid-swim target replacement');
      if(Math.abs(screen.x)<1)enter++;
      last=screen;
    }else if(!contact++){
      const nose=new T.Vector3(0,0,-.87).applyMatrix4(shark.matrix.compose(shark.position,shark.quaternion,shark.scale));
      assert.equal(pulses.length,1);
      assert.equal(pulses[0][1].length,1.85);
      assert.equal(pulses[0][1].cardId,'shark');
      assert.ok(nose.distanceTo(pulses[0][1].origin)<.11);
    }
  }
  assert.ok(enter>85&&contact>45);assert.deepEqual(calls,[true,false]);
  assert.equal(life.children.length,0);assert.equal(creatures.size,0);
});
test('one skippable cutaway per checkpoint, no replay when paused, originals restored by game updates',()=>{
  const camera=new T.PerspectiveCamera(80,.46,.01,100);camera.updateMatrixWorld();
  const life=new T.Group(),host={dataset:{}},calls=[],creatures=new Map(entries.map(e=>[e.id,{group:new T.Group()}]));
  const cue=reefStrikeCue(checkpoint,entries,cards),notify=value=>calls.push(value);
  const director=createStrikeDirector({THREE:T,life,host,createActor:()=>({group:new T.Group(),visual:new T.Group(),span:1}),release(){},scatter(){}});
  director.sync(cue,notify,camera,creatures,0,false);assert.deepEqual(calls,[]);
  director.sync(cue,notify,camera,creatures,1,true);director.sync(cue,notify,camera,creatures,1.1,true);
  director.update(1.2,.02,creatures);assert.equal(life.children.length,2);assert.equal(creatures.get('opponent:2').group.visible,true);
  director.finish();director.finish();assert.equal(life.children.length,0);assert.deepEqual(calls,[true,false]);
  director.sync(cue,notify,camera,creatures,2,true);assert.equal(life.children.length,0);
  director.clear();assert.equal(host.dataset.reefStrike,undefined);
});

function calibratedCamera(view){
  const frames=JSON.parse(fs.readFileSync(new URL('../../../public/models/reef/platform-bake.json',import.meta.url))).frames;
  const cameras=createReefCameras({THREE:T});cameras.setPlatformCalibration(frames[view==='top-down'?'portrait':view]);
  cameras.resize({worldWidth:32,worldDepth:48,aspect:view==='landscape'?16/9:393/852});
  return cameras.setMode(view==='top-down'?view:'platform');
}

test('nearby swimming prey flee from their exact ledge position into a strike clear of the sand',()=>{
  const camera=calibratedCamera('portrait'),forward=camera.getWorldDirection(new T.Vector3());
  const preyPosition=camera.position.clone().addScaledVector(forward,.85);
  const floor=preyPosition.y-.07,span=1.85,departure=1.6;
  const pass=createStrikePass({THREE:T,camera,attackerSpan:span,preySpan:.09,preyPosition,
    entrySide:1,preserveSpan:true,ledgeFloor:()=>floor});
  const start=pass(-departure,departure);
  assert.ok(start.target.distanceTo(preyPosition)<1e-8);
  assert.ok(pass(-.1,departure).target.y>preyPosition.y);
  for(let frame=0;frame<120;frame++){
    const sample=pass(frame/60,departure);
    assert.ok(sample.source.y-floor>span*.15);
    assert.equal(sample.size,span);
  }
  const hit=pass(STRIKE_CONTACT,departure);
  assert.ok(hit.source.clone().addScaledVector(hit.direction,.435*span).distanceTo(hit.target)<.05);
  const screen=hit.target.clone().project(camera);
  assert.ok(Math.abs(screen.y)<.85&&Math.abs(screen.x)<.93);
});

test('live departures preserve position and speed, hide the whole turnaround, and meet the strike with continuous acceleration',()=>{
  for(const view of ['portrait','landscape','top-down'])for(const sign of [-1,1])for(const span of [1.85,4.8,7.6]){
    const camera=calibratedCamera(view),forward=camera.getWorldDirection(new T.Vector3());
    const right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0),up=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
    const position=camera.position.clone().addScaledVector(forward,view==='top-down'?33:12).addScaledVector(right,-sign*4);
    const velocity=right.clone().multiplyScalar(sign*1.14).addScaledVector(up,.03).addScaledVector(forward,.1);
    const preyPosition=camera.position.clone().addScaledVector(forward,view==='top-down'?35:3);
    const side=strikeExitSide({THREE:T,camera,position,velocity}),pass=createStrikePass({THREE:T,camera,attackerSpan:span,preySpan:.27,preyPosition,entrySide:side,preserveSpan:true});
    const approach=createStrikeApproach({THREE:T,camera,position,velocity,span,side,pass});
    assert.equal(side,sign);assert.ok(approach.duration+STRIKE_DURATION<4);
    assert.ok(approach.sample(0).source.distanceTo(position)<1e-10);
    assert.ok(approach.sample(0).velocity.distanceTo(velocity)<1e-10);
    assert.ok(approach.turnClearance>=approach.support-1e-8,`${view}: the full turn must remain outside the frustum`);
    let previousDirection;
    for(let age=0;age<approach.duration;age+=1/60){
      const s=approach.sample(age),direction=s.direction.clone();
      assert.ok(s.speed>.1,'A predator must not stop and pivot in place');
      if(age<approach.departure&&previousDirection)assert.ok(direction.angleTo(previousDirection)<.06,'No visible heading snap on departure');
      if(age>=approach.departure)assert.ok(approach.plane.distanceToPoint(s.source)+approach.support<1e-8);
      previousDirection=direction;
    }
    for(const age of [.3,approach.departure,approach.duration]){
      const evaluate=t=>t<=approach.duration?approach.sample(t):pass(t-approach.duration);
      const before=evaluate(age-1e-6),p0=before.source.clone(),v0=before.velocity.clone(),a0=before.acceleration.clone();
      const after=evaluate(age+1e-6),p1=after.source.clone(),v1=after.velocity.clone();
      const exact=evaluate(age);
      assert.ok(p1.sub(p0).multiplyScalar(500000).distanceTo(exact.velocity)<.002,'Reported velocity matches the path through each join');
      assert.ok(v1.sub(v0).multiplyScalar(500000).distanceTo(exact.acceleration)<.02,'Acceleration remains continuous at the turn/strike joins');
      assert.ok(exact.acceleration.distanceTo(a0)<.02);
    }
    const beforeHit=pass(STRIKE_CONTACT-1e-6);assert.ok(beforeHit.preyVisible);
    const hit=pass(STRIKE_CONTACT);assert.equal(hit.size,span);assert.equal(hit.preyVisible,false);
    assert.ok(hit.source.clone().addScaledVector(hit.direction,.435*span).distanceTo(hit.target)<span*.15);
  }
});

test('a live mesh lease retains the skeleton and disposes a removed victim exactly once',()=>{
  for(const removed of [false,true]){
    const record={group:new T.Group(),visual:new T.Group()},bone=new T.Bone(),released=[];
    record.visual.userData.authored=true;record.visual.add(bone);bone.rotation.z=.63;
    record.group.position.set(2,3,-8);record.group.scale.setScalar(.925);record.group.add(record.visual);
    const actor=leaseStrikeActor({THREE:T,record,isCurrent:()=>!removed,release:v=>released.push(v)});
    assert.equal(actor.visual,record.visual);assert.equal(actor.visual.children[0],bone);assert.equal(bone.rotation.z,.63);
    assert.equal(actor.span,1.85);assert.deepEqual(actor.group.position,record.group.position);
    assert.equal(leaseStrikeActor({THREE:T,record,isCurrent:()=>true,release(){}}),null,'The same live model cannot be leased twice');
    if(removed)assert.equal(deferStrikeRelease(record.visual),true);
    actor.restore();actor.restore();
    assert.equal(deferStrikeRelease(record.visual),false);assert.equal(released.length,removed?1:0);
    if(!removed)assert.equal(record.visual.parent,record.group);
  }
});

test('director departs from the actual animated actor, keeps one prey, strikes once, and completes before the result deadline',()=>{
  const camera=calibratedCamera('portrait'),forward=camera.getWorldDirection(new T.Vector3()),right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
  const life=new T.Group(),host={dataset:{}},calls=[],pulses=[],released=[],creatures=new Map();
  const cue=reefStrikeCue(checkpoint,entries,cards);
  for(const [entry,depth,scale] of [[cue.attacker,11,.925],[cue.prey,3,.135]]){
    const group=new T.Group(),visual=new T.Group();visual.userData.authored=true;group.add(visual);life.add(group);
    group.position.copy(camera.position).addScaledVector(forward,depth);group.scale.setScalar(scale);
    group.quaternion.setFromRotationMatrix(new T.Matrix4().lookAt(new T.Vector3(),right,new T.Vector3(0,1,0)));
    creatures.set(entry.id,{group,visual,pose:{velocity:right.clone().multiplyScalar(1.14),swimTime:14.2,cycle:1}});
  }
  const original=creatures.get(cue.attacker.id),start=original.group.position.clone(),rotation=original.group.quaternion.clone();
  const director=createStrikeDirector({THREE:T,life,host,release:v=>released.push(v),scatter:(...args)=>pulses.push(args),
    createActor:(entry,record)=>leaseStrikeActor({THREE:T,record,isCurrent:()=>creatures.get(entry.id)===record,release:v=>released.push(v)})});
  director.sync(cue,value=>calls.push(value),camera,creatures,0,true);director.update(0,0,creatures);
  const attacker=original.visual.parent,prey=creatures.get(cue.prey.id).visual.parent;
  assert.ok(attacker.position.distanceTo(start)<1e-10);assert.ok(attacker.quaternion.angleTo(rotation)<1e-7);assert.equal(attacker.scale.x,.925);
  assert.equal(director.owns(cue.attacker.id),true);assert.equal(original.group.visible,false);assert.equal(host.dataset.reefStrike,'departing');
  const phases=new Set();let completedAt;
  for(let frame=1;frame<260;frame++){
    const clock=frame/60;director.update(clock,1/60,creatures);phases.add(host.dataset.reefStrike);
    if(host.dataset.reefStrike==='departing'||host.dataset.reefStrike==='turning'){assert.equal(pulses.length,0);assert.equal(prey.visible,true);}
    if(host.dataset.reefStrike==='complete'){completedAt=clock;break;}
    assert.deepEqual(calls,[true],'Results remain withheld throughout departure, turn and strike');
  }
  assert.ok(completedAt>3&&completedAt<4);assert.ok(completedAt<STRIKE_MAX_DURATION);
  assert.ok(['departing','turning','approach','contact','complete'].every(p=>phases.has(p)));
  assert.equal(pulses.length,1);assert.deepEqual(calls,[true,false]);assert.equal(released.length,0);
  assert.equal(life.children.length,2);assert.equal(original.visual.parent,original.group);assert.equal(director.owns(cue.attacker.id),false);
  assert.equal(director.rejoining(cue.attacker.id),true);
  let prior=original.group.position.clone(),first=true;
  // The renderer samples the regular route first; the returning correction
  // must replace that position until it can meet the route continuously.
  director.sync(null,value=>calls.push(value),camera,creatures,completedAt,true);
  for(let frame=1;frame<=150;frame++){
    const time=frame/60,normal=start.clone().addScaledVector(right,time*1.14);
    original.group.position.copy(normal);original.pose.velocity.copy(right).multiplyScalar(1.14);
    director.update(completedAt+time,1/60,creatures);
    if(first){assert.ok(original.group.position.distanceTo(prior)<.5,'No respawn at the unrelated normal-route position');first=false;}
    if(time>=2.4)assert.ok(original.group.position.distanceTo(normal)<1e-8,'The bounded return fully releases the normal route');
    prior.copy(original.group.position);
  }
  assert.equal(director.rejoining(cue.attacker.id),false);assert.deepEqual(calls,[true,false]);
  director.sync(cue,value=>calls.push(value),camera,creatures,7,true);assert.deepEqual(calls,[true,false]);director.clear();
});

test('post-strike return follows its true velocity, joins the same moving route and is independent of frame rate',()=>{
  const camera=calibratedCamera('portrait'),p0=new T.Vector3(-7,3,-6),v0=new T.Vector3(-2,.1,-.3);
  const normal=t=>new T.Vector3(1+t*.7,3.5,-10),normalVelocity=new T.Vector3(.7,0,0);
  const path=createStrikeRejoin({THREE:T,camera,position:p0,velocity:v0,acceleration:new T.Vector3(),span:1.85});
  const p=new T.Vector3(),v=new T.Vector3();
  for(const age of [0,.4,1.2,2.399,2.4]){
    p.copy(normal(age));v.copy(normalVelocity);path.sample(age,p,v);
    if(age===0){assert.ok(p.distanceTo(p0)<1e-10);assert.ok(v.distanceTo(v0)<1e-10);}
    else if(age<2.4){
      const before=normal(age-1e-5),after=normal(age+1e-5),scratch=normalVelocity.clone();
      path.sample(age-1e-5,before,scratch);scratch.copy(normalVelocity);path.sample(age+1e-5,after,scratch);
      assert.ok(after.sub(before).multiplyScalar(50000).distanceTo(v)<1e-6);
    }else{assert.ok(p.distanceTo(normal(age))<1e-10);assert.ok(v.distanceTo(normalVelocity)<1e-10);}
  }
  const checkpoints=[];
  for(const fps of [30,60,120])for(let frame=0;frame<=fps;frame++){
    const t=frame/fps;p.copy(normal(t));v.copy(normalVelocity);path.sample(t,p,v);
    if(frame===fps)checkpoints.push(p.clone());
  }
  for(const point of checkpoints)assert.ok(point.distanceTo(checkpoints[0])<1e-10);
});

test('only the attacking animal delays a strike, queued prey survives removal, and waiting is bounded and skippable',()=>{
  for(const early of [true,false]){
    const camera=new T.PerspectiveCamera(75,.46,.05,120);camera.updateMatrixWorld();
    const cue=reefStrikeCue(checkpoint,entries,cards),life=new T.Group(),host={dataset:{}},calls=[],released=[],rigTimes=[],clipTimes=[],creatures=new Map();
    for(const entry of [cue.attacker,cue.prey]){
      const group=new T.Group(),visual=new T.Group();group.add(visual);group.position.set(0,0,-3);visual.userData.authored=true;
      if(entry===cue.prey){visual.userData.poseController={update:p=>rigTimes.push({time:p.time,cycle:p.cycle})};visual.userData.mixers=[{setTime:t=>clipTimes.push(t)}];}
      creatures.set(entry.id,{group,visual,pose:{arriving:entry===cue.attacker,velocity:new T.Vector3(.7,0,0),swimTime:12.4,cycle:3}});
    }
    creatures.set('unrelated',{pose:{arriving:true}});
    const director=createStrikeDirector({THREE:T,life,host,release:v=>released.push(v),scatter(){},
      createActor:(entry,record)=>leaseStrikeActor({THREE:T,record,isCurrent:()=>creatures.get(entry.id)===record,release:v=>released.push(v)})});
    director.sync(cue,value=>calls.push(value),camera,creatures,0,true);
    assert.equal(host.dataset.reefStrike,'waiting');assert.equal(director.owns(cue.attacker.id),false);assert.equal(director.owns(cue.prey.id),true);
    assert.equal(life.children.length,1);const prey=creatures.get(cue.prey.id);assert.equal(deferStrikeRelease(prey.visual),true);creatures.delete(cue.prey.id);
    director.update(.5,1/60,creatures);assert.equal(host.dataset.reefStrike,'waiting');assert.deepEqual(calls,[true]);
    assert.ok(rigTimes[0].time>12.4);assert.ok(clipTimes[0]>12.4,'Waiting prey keeps its current fin/tail animation running');
    if(early)creatures.get(cue.attacker.id).pose.arriving=false;
    director.update(early?.6:STRIKE_ARRIVAL_WAIT+.01,1/60,creatures);
    assert.equal(host.dataset.reefStrike,'departing');assert.equal(life.children.length,2);
    assert.ok(clipTimes.at(-1)>clipTimes[0]);assert.equal(rigTimes.at(-1).cycle,3,'The strike must not reset a waiting rig or native clip');
    director.finish();director.finish();assert.deepEqual(calls,[true,false]);assert.equal(released.length,1);assert.equal(life.children.length,0);
  }
});

test('an unavailable attack asset returns every reserved live model and releases the result gate',()=>{
  for(const waiting of [false,true]){
    const camera=new T.PerspectiveCamera(75,.46,.05,120);camera.updateMatrixWorld();
    const cue=reefStrikeCue(checkpoint,entries,cards),creatures=new Map(),life=new T.Group(),calls=[],released=[];
    for(const entry of [cue.attacker,cue.prey]){
      const group=new T.Group(),visual=new T.Group();visual.userData.authored=true;group.add(visual);group.position.z=-3;
      creatures.set(entry.id,{group,visual,pose:{arriving:waiting&&entry===cue.attacker}});
    }
    const missing=waiting?cue.attacker.id:cue.prey.id;
    const director=createStrikeDirector({THREE:T,life,host:{dataset:{}},release:v=>released.push(v),scatter(){},
      createActor:(entry,record)=>entry.id===missing?null:leaseStrikeActor({THREE:T,record,isCurrent:()=>true,release:v=>released.push(v)})});
    director.sync(cue,v=>calls.push(v),camera,creatures,0,true);
    if(waiting){assert.equal(life.children.length,1);director.update(STRIKE_ARRIVAL_WAIT+.1,.016,creatures);}
    assert.deepEqual(calls,[true,false]);assert.equal(life.children.length,0);assert.equal(released.length,0);
    for(const record of creatures.values()){
      assert.equal(record.visual.parent,record.group);assert.equal(record.visual.userData.reefStrikeLeased,undefined);
    }
    director.clear();assert.deepEqual(calls,[true,false]);
  }
});
