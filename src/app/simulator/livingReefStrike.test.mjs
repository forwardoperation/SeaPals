import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { reefStrikeCue, createStrikePass, createStrikeDirector, STRIKE_CONTACT, STRIKE_DURATION } from './livingReefStrike.mjs';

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
