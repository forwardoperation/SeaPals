import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createReefMotion} from './livingReefMotion.mjs';
import {predictReefEncounter,reefVerticalYield,reefClearDepth} from './livingReefAvoidance.mjs';
import {createReefCameras} from './livingReefCamera.mjs';

test('creatures face their curved travel direction and loop only outside the viewport',()=>{
  const motion=createReefMotion({THREE:T}),body=new T.Group(),entry={seed:.71,species:'whale'};
  motion.resize(32,48);
  let lastTime=-1,lastPosition=null,visibleTurns=0;
  for(let frame=0;frame<4800;frame++){
    const age=frame/60;
    motion.update({clock:age,delta:1/60,moving:true});
    const pose=motion.updateCreature(body,entry,{age,scale:10});
    assert.ok(pose.swimTime>lastTime,'Animation time is monotonic across glide changes and transit resets');
    lastTime=pose.swimTime;
    const forward=new T.Vector3(0,0,-1).applyQuaternion(body.quaternion).normalize();
    assert.ok(forward.dot(pose.velocity.clone().normalize())>.99999,'Nose follows actual velocity');
    if(lastPosition&&lastPosition.distanceTo(body.position)>1){assert.equal(body.visible,false,'Transit resets offscreen');visibleTurns++;}
    lastPosition=body.position.clone();
  }
  assert.ok(visibleTurns>=1);
  motion.dispose();
});

function school(count=80,options={}){
  const motion=createReefMotion({THREE:T,...options}),mesh=new T.InstancedMesh(new T.BoxGeometry(.2,.2,2),new T.MeshStandardMaterial(),count);
  motion.resize(32,48);return {motion,mesh};
}
test('evicted flocks release their bindings and can return without disturbing another school',()=>{
  const motion=createReefMotion({THREE:T}),reference=createReefMotion({THREE:T});
  const meshes=Array.from({length:4},()=>new T.InstancedMesh(new T.BoxGeometry(.2,.2,2),new T.MeshStandardMaterial(),12));
  const [oldMesh,survivor,expectedSurvivor,replacement]=meshes;
  const oldHook=oldMesh.material.onBeforeCompile,oldKey=oldMesh.material.customProgramCacheKey;
  const request=(key,mesh)=>({key,meshes:[mesh],count:12,seed:key==='evicted'?.2:.7,profile:'tang'});
  try{
    for(let frame=0;frame<60;frame++){
      for(const current of [motion,reference])current.update({clock:frame/60,delta:1/60,moving:true});
      motion.updateFlocks([request('evicted',oldMesh),request('survivor',survivor)]);
      reference.updateFlocks([request('survivor',expectedSurvivor)]);
    }
    assert.notEqual(oldMesh.material.onBeforeCompile,oldHook);
    const oldMatrices=oldMesh.instanceMatrix.array.slice(),oldStrokes=oldMesh.geometry.getAttribute('reefSwim').array.slice();
    assert.equal(motion.releaseFlock('evicted'),true);
    assert.equal(motion.releaseFlock('evicted'),false,'An already released flock is not disposed again');
    assert.equal(motion.releaseFlock('missing'),false);
    assert.equal(oldMesh.material.onBeforeCompile,oldHook,'Disposal restores the material hook held by the removed flock');
    assert.equal(oldMesh.material.customProgramCacheKey,oldKey);
    assert.equal(oldMesh.material.userData.reefSchoolSwim,undefined);
    for(let frame=60;frame<90;frame++){
      for(const current of [motion,reference])current.update({clock:frame/60,delta:1/60,moving:true});
      motion.updateFlocks([request('survivor',survivor),request('evicted',replacement)]);
      reference.updateFlocks([request('survivor',expectedSurvivor)]);
      assert.deepEqual(survivor.instanceMatrix.array,expectedSurvivor.instanceMatrix.array);
      assert.deepEqual(survivor.geometry.getAttribute('reefSwim').array,expectedSurvivor.geometry.getAttribute('reefSwim').array);
    }
    assert.ok(replacement.material.userData.reefSchoolSwim,'A returning school gets a fresh controller');
    assert.ok(Array.from(replacement.instanceMatrix.array).every(Number.isFinite));
    assert.deepEqual(oldMesh.instanceMatrix.array,oldMatrices,'The retired mesh is never updated after replacement');
    assert.deepEqual(oldMesh.geometry.getAttribute('reefSwim').array,oldStrokes);
    assert.equal(oldMesh.material.onBeforeCompile,oldHook);
  }finally{
    motion.dispose();reference.dispose();
    for(const mesh of meshes){mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();}
  }
  assert.equal(motion.releaseFlock('survivor'),false,'Release remains harmless after renderer cleanup');
});

test('school motion is deterministic, individually phased, and freezes completely for reduced motion',()=>{
  const a=school(),b=school();
  for(let frame=0;frame<120;frame++)for(const state of [a,b]){
    state.motion.update({clock:frame/60,delta:1/60,moving:true});state.motion.updateSchool(state.mesh,{count:80,schooling:true});
  }
  assert.deepEqual(a.mesh.instanceMatrix.array,b.mesh.instanceMatrix.array);
  const phase=a.mesh.geometry.getAttribute('reefSwim');
  assert.ok(new Set(Array.from({length:80},(_,i)=>phase.getX(i).toFixed(3))).size>70);
  const matrix=Array.from(a.mesh.instanceMatrix.array),phases=Array.from(phase.array);
  a.motion.update({clock:999,delta:1,moving:false});a.motion.updateSchool(a.mesh,{count:80});
  assert.deepEqual(Array.from(a.mesh.instanceMatrix.array),matrix);
  assert.deepEqual(Array.from(phase.array),phases);
  for(const state of [a,b]){state.motion.dispose();state.mesh.geometry.dispose();state.mesh.material.dispose();}
});

test('dense bloom arrivals remain bounded and fish pitch into their actual depth changes',()=>{
  const {motion,mesh}=school(420,{sampleFloor:()=>6});
  const matrix=new T.Matrix4(),position=new T.Vector3(),quaternion=new T.Quaternion(),scale=new T.Vector3(),forward=new T.Vector3(),previous=[];
  let visible=0,climbing=0,maxChecks=0;
  for(let frame=0;frame<600;frame++){
    motion.update({clock:frame/60,delta:1/60,moving:true});motion.updateSchool(mesh,{count:420,schooling:true,krill:true});
    assert.equal(mesh.count,420);assert.ok(motion.stats.neighborChecks<=420*64);maxChecks=Math.max(maxChecks,motion.stats.neighborChecks);
    for(let i=0;i<420;i++){
      mesh.getMatrixAt(i,matrix);matrix.decompose(position,quaternion,scale);
      assert.ok(position.y>=6.65-1e-5,'Floor clearance survives depth variation');
      if(frame===0)assert.ok(Math.abs(position.x)>16+.5||position.z<-24-.5,'New fish begin fully outside');
      if(frame===599&&Math.abs(position.x)<16&&Math.abs(position.z)<24)visible++;
      if(frame>0&&i<24){
        const travel=position.clone().sub(previous[i]);
        forward.set(0,0,-1).applyQuaternion(quaternion);
        assert.ok(forward.dot(travel.normalize())>.999,'Fish faces its real 3D displacement, including ascent/descent');
        if(Math.abs(forward.y)>.015)climbing++;
      }
      if(i<24)previous[i]=position.clone();
    }
  }
  assert.ok(maxChecks>0);assert.ok(visible>300);assert.ok(climbing>100);
  motion.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

test('late creatures and newly activated school members enter outside; reset restarts arrivals',()=>{
  const {motion,mesh}=school(420),body=new T.Group(),entry={seed:.12,species:'shark'};
  motion.update({clock:100,delta:1/60,moving:true});
  motion.updateCreature(body,entry,{age:100,scale:3});assert.equal(body.visible,false);
  motion.updateSchool(mesh,{count:10});
  for(let frame=0;frame<300;frame++){
    motion.update({clock:100+frame/60,delta:1/60,moving:true});motion.updateSchool(mesh,{count:10});
  }
  motion.updateSchool(mesh,{count:420});
  const matrix=new T.Matrix4(),p=new T.Vector3();
  for(let i=10;i<420;i++){mesh.getMatrixAt(i,matrix);p.setFromMatrixPosition(matrix);assert.ok(Math.abs(p.x)>16+.5||p.z<-24-.5);}
  motion.resetCreature(body);motion.updateCreature(body,entry,{age:999,scale:3});assert.equal(body.visible,false);
  motion.reset();motion.update({clock:300,delta:1/60,moving:true});motion.updateSchool(mesh,{count:420});
  for(let i=0;i<420;i++){mesh.getMatrixAt(i,matrix);p.setFromMatrixPosition(matrix);assert.ok(Math.abs(p.x)>16+.5||p.z<-24-.5);}
  motion.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

test('initial reduced motion shows a settled, varied water column',()=>{
  const {motion,mesh}=school(420),matrix=new T.Matrix4(),p=new T.Vector3(),heights=[];
  motion.update({clock:0,delta:0,moving:false});motion.updateSchool(mesh,{count:420});
  for(let i=0;i<420;i++){mesh.getMatrixAt(i,matrix);p.setFromMatrixPosition(matrix);assert.ok(Math.abs(p.x)<16&&Math.abs(p.z)<24);heights.push(p.y);}
  assert.ok(Math.max(...heights)-Math.min(...heights)>3.5);
  motion.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

test('articulated creatures receive measured speed, heading and climb without extra parent wobble',()=>{
  const motion=createReefMotion({THREE:T}),body=new T.Group(),entry={seed:.41,species:'shark'};
  let previous=null,previousHeading=null,lastCycle,climbing=0,turning=0;
  for(let frame=0;frame<2400;frame++){
    motion.update({clock:frame/60,delta:1/60,moving:true});
    const pose=motion.updateCreature(body,entry,{age:frame/60,scale:2.4,articulated:true});
    const forward=new T.Vector3(0,0,-1).applyQuaternion(body.quaternion);
    assert.ok(forward.dot(pose.velocity.clone().normalize())>.999999);
    assert.ok(Number.isFinite(pose.driveBodyLengths)&&pose.driveBodyLengths>0);
    assert.ok(Math.abs(pose.speedBodyLengths-pose.velocity.length()/4.8)<1e-12);
    assert.ok(Math.abs(Math.sin(pose.pitch)-forward.y)<1e-12);
    if(previous&&lastCycle===pose.cycle){
      const measured=body.position.clone().sub(previous).multiplyScalar(60);
      assert.ok(measured.distanceTo(pose.velocity)<.015,'Pose uses travel velocity, not a separate animation clock');
      const angle=pose.heading-previousHeading;
      const measuredTurn=Math.atan2(Math.sin(angle),Math.cos(angle))*60;
      assert.ok(Math.abs(measuredTurn-pose.turnRate)<.003,'Steering follows route curvature');
      if(Math.abs(pose.pitch)>.005)climbing++;
      if(Math.abs(pose.turnRate)>.005)turning++;
    }
    previous=body.position.clone();previousHeading=pose.heading;lastCycle=pose.cycle;
  }
  assert.ok(climbing>100&&turning>100);
  const position=body.position.clone(),orientation=body.quaternion.clone();
  motion.update({clock:999,delta:1,moving:false});
  const paused=motion.updateCreature(body,entry,{age:999,scale:2.4,articulated:true});
  assert.equal(paused.delta,0);assert.equal(paused.moving,false);
  assert.deepEqual(body.position,position);assert.deepEqual(body.quaternion.toArray(),orientation.toArray());
  motion.dispose();
});

test('reef ridges do not pop creatures vertically; depth velocity matches measured travel',()=>{
  const floor=x=>x>0?6:-2;
  const motion=createReefMotion({THREE:T,sampleFloor:floor}),body=new T.Group(),entry={seed:.71,species:'whale'};
  motion.resize(32,48);
  let previous=null,maxSlope=0;
  for(let frame=0;frame<2100;frame++){
    motion.update({clock:frame/60,delta:1/60,moving:true});
    const pose=motion.updateCreature(body,entry,{age:frame/60,scale:10});
    assert.ok(body.position.y>=floor(body.position.x)+3.5-1e-5);
    if(previous&&previous.distanceTo(body.position)<1){
      const displacement=body.position.clone().sub(previous);
      assert.ok(Math.abs(displacement.y*60-pose.velocity.y)<1e-9);
      const direction=new T.Vector3(0,0,-1).applyQuaternion(body.quaternion);
      assert.ok(direction.dot(displacement.clone().normalize())>.9999,'Pitch follows actual displacement');
      maxSlope=Math.max(maxSlope,Math.abs(displacement.y)/Math.max(1e-6,Math.hypot(displacement.x,displacement.z)));
    }
    previous=body.position.clone();
  }
  assert.ok(maxSlope<.17,'Ascent/descent stays bounded through the steep ridge');motion.dispose();
});

test('a nearby shark changes school depth, while a high whale leaves that layer alone',()=>{
  const a=school(),b=school(),c=school(),predator=new T.Group(),whale=new T.Group(),entry={seed:.1,species:'shark',id:'passing-shark'};
  let yields=0,maxVerticalStep=0;const previous=new Float32Array(80),matrix=new T.Matrix4();
  for(let frame=0;frame<900;frame++)for(const [index,state] of [a,b,c].entries()){
    state.motion.update({clock:frame/60,delta:1/60,moving:true});
    if(index===1)state.motion.updateCreature(predator,entry,{age:frame/60,scale:2.4});
    if(index===2)state.motion.updateCreature(whale,{seed:.5,species:'whale',id:'high-whale'},{age:frame/60,scale:10});
    state.motion.updateSchool(state.mesh,{count:80,schooling:true});
    if(index===1){
      yields+=state.motion.stats.schoolYields;
      assert.ok(state.motion.stats.schoolCreatureChecks<=80*64);
      for(let i=0;i<80;i++){state.mesh.getMatrixAt(i,matrix);const y=matrix.elements[13];if(frame)maxVerticalStep=Math.max(maxVerticalStep,Math.abs(y-previous[i]));previous[i]=y;}
    }
  }
  let different=0;for(let i=0;i<a.mesh.instanceMatrix.array.length;i++)different+=Math.abs(a.mesh.instanceMatrix.array[i]-b.mesh.instanceMatrix.array[i]);
  assert.ok(different>1&&yields>0,'Shark approach changes paths and prompts vertical yields');
  assert.ok(maxVerticalStep<.05,'Depth changes use continuous velocity');
  assert.deepEqual(a.mesh.instanceMatrix.array,c.mesh.instanceMatrix.array,'A safely separated overhead whale does not cause screen-space repulsion');
  for(const state of [a,b,c]){state.motion.dispose();state.mesh.geometry.dispose();state.mesh.material.dispose();}
});

test('swept capsules anticipate crossings, ignore safe depth layers and choose reciprocal vertical yields',()=>{
  const a={key:'a',x:-5,y:10,z:0,vx:1,vy:0,vz:0,fx:1,fz:0,halfLength:1,radius:.5,halfHeight:.5};
  const b={key:'b',x:0,y:10,z:-5,vx:0,vy:0,vz:1,fx:0,fz:1,halfLength:1,radius:.5,halfHeight:.5};
  const ab=predictReefEncounter(a,b,6),ba=predictReefEncounter(b,a,6);
  assert.ok(ab.risk>0&&ab.time>3&&ab.time<6,'Detects the future crossing before present bodies overlap');
  const up=reefVerticalYield(a,b,ab,7,18),down=reefVerticalYield(b,a,ba,7,18);
  assert.ok(up.height>a.y&&down.height<b.y,'Stable keys resolve equal-depth head-on ambiguity');
  assert.ok(up.height-down.height>=a.halfHeight+b.halfHeight+.45);
  assert.equal(predictReefEncounter(a,{...b,y:16},6).risk,0,'A different depth layer is safe');
  const upper={...a,y:17.8};const nearTop=predictReefEncounter(upper,{...b,y:17.8},6);
  assert.equal(reefVerticalYield(upper,{...b,y:17.8},nearTop,7,18).height,18,'Upper-priority animal holds the surface boundary');
  const lower=predictReefEncounter({...b,y:17.8},upper,6);
  assert.ok(reefVerticalYield({...b,y:17.8},upper,lower,7,18).height<17,'The other animal dives instead of following it into the same gap');
  const tipA={key:'a',x:-1,y:10,z:0,vx:1,vy:0,vz:0,fx:1,fz:0,halfLength:.1,radius:.1,halfHeight:.1};
  const tipB={key:'b',x:0,y:10,z:-40,vx:0,vy:0,vz:10,fx:0,fz:1,halfLength:30,radius:.1,halfHeight:.1};
  const swept=predictReefEncounter(tipA,tipB,6);
  assert.ok(swept.risk>0&&swept.time<1.2,'Long moving tips cannot pass between time samples');
  const rising={key:'a',x:0,y:8,z:0,vx:0,vy:1,vz:0,fx:0,fz:-1,halfLength:1,radius:.25,halfHeight:.5};
  const falling={...rising,key:'b',y:12,vy:-1};
  assert.ok(predictReefEncounter(rising,falling,5).risk>0,'Predicts vertical convergence while horizontal capsules already overlap');
  const blocked=reefClearDepth({key:'a',y:10},[{key:'b',y:10,separation:8,risk:1}],7,12,10);
  assert.equal(blocked.feasible,false,'An impossible crowded water column is reported, not claimed collision-free');
  const trapped=reefClearDepth({key:'b',y:7.8},[{key:'a',y:9,separation:3.4,risk:1,side:-1},{key:'c',y:7.3,separation:1.2,risk:.8,side:1}],7,18,7.8);
  assert.ok(trapped.height>=7.3&&trapped.height<=9,'A floor clamp cannot cross either peer in a constrained gap');assert.equal(trapped.feasible,false);
});

test('planned shark levels, speeds and turns are unchanged by nearby creatures',()=>{
  const entries=Array.from({length:10},(_,i)=>({id:'bench-shark-'+i,species:'shark',large:true,seed:(i+.5)/10}));
  entries.push({id:'whale',species:'whale',seed:.45});
  const crowded=createReefMotion({THREE:T}),lone=createReefMotion({THREE:T}),objects=entries.map(()=>new T.Group()),single=new T.Group();
  const initialBases=[];let ascents=0,levelFrames=0;
  for(let frame=0;frame<4800;frame++){
    const age=frame/60;
    crowded.update({clock:age,delta:1/60,moving:true});lone.update({clock:age,delta:1/60,moving:true});
    let subject;
    for(let i=entries.length-1;i>=0;i--){
      const pose=crowded.updateCreature(objects[i],entries[i],{age,scale:i===10?28:3.3,articulated:true});
      initialBases[i]??=pose.ascentBase;assert.equal(pose.ascentBase,initialBases[i],'Each animal retains its own base level across transits');
      assert.equal(pose.travelRate,1);assert.equal(pose.avoidanceRisk,0);
      assert.ok(objects[i].position.y+pose.collision.halfHeight<44);
      assert.ok(objects[i].position.y-pose.collision.halfHeight>6);
      if(i===6)subject=pose;
    }
    const solo=lone.updateCreature(single,entries[6],{age,scale:3.3,articulated:true});
    assert.deepEqual(single.position,objects[6].position);assert.deepEqual(solo.velocity,subject.velocity);
    assert.deepEqual(single.quaternion.toArray(),objects[6].quaternion.toArray());
    assert.equal(solo.driveBodyLengths,subject.driveBodyLengths);
    if(subject.ascentPhase==='ascending')ascents++;
    if(subject.ascentPhase==='level')levelFrames++;
    assert.equal(crowded.stats.creatureChecks,0,'Large creatures do not run peer collision steering');
  }
  assert.ok(ascents>200&&levelFrames>180);assert.ok(Math.max(...initialBases.slice(0,10))-Math.min(...initialBases.slice(0,10))>6,'Stable base levels span several body heights');
  crowded.dispose();lone.dispose();
});

test('planned ascents ease into a clear climb, level out, hold, and reset only fully offscreen',()=>{
  for(const width of [28,50]){
    const motion=createReefMotion({THREE:T}),body=new T.Group(),entry={id:'preview-shark',species:'shark',large:true,seed:.65};
    motion.resize(width,48);let previous=null,lastCycle=-1,maxPitch=0,levelFrames=0,firstGain=0,firstStart=0,firstEnd=0;
    for(let frame=0;frame<4800;frame++){
      const age=frame/60;motion.update({clock:age,delta:1/60,moving:true});
      const pose=motion.updateCreature(body,entry,{age,scale:3.3,articulated:true});
      if(frame===0){firstGain=pose.ascentHeight;firstStart=pose.ascentStartAge;firstEnd=pose.ascentEndAge;}
      if(pose.cycle===0){
        assert.ok(pose.pitch>=0,'The deliberate maneuver never turns into vertical bobbing');maxPitch=Math.max(maxPitch,pose.pitch);
        if(pose.ascentPhase==='level'){
          assert.equal(body.position.y,pose.ascentBase+firstGain);assert.equal(pose.velocity.y,0);assert.equal(pose.pitch,0);levelFrames++;
        }
      }
      if(previous&&pose.cycle!==lastCycle){assert.equal(previous.visible,false);assert.equal(body.visible,false,'Depth resets after the whole body leaves view');}
      previous={visible:body.visible};lastCycle=pose.cycle;
    }
    assert.ok(firstEnd-firstStart>=4&&firstEnd-firstStart<=7);
    assert.ok(firstGain>(width===50?3:2));assert.ok(maxPitch>20*Math.PI/180&&maxPitch<35*Math.PI/180);
    assert.ok(levelFrames>180,'New level persists for several seconds');motion.dispose();
  }
});

test('analytic ascent velocity and acceleration join smoothly and do not depend on frame rate',()=>{
  const entry={id:'preview-shark',species:'shark',large:true,seed:.65},options={scale:3.3,articulated:true};
  const motion=createReefMotion({THREE:T}),body=new T.Group();motion.resize(50,48);
  motion.update({clock:0,delta:0,moving:true});const first=motion.updateCreature(body,entry,{...options,age:0});
  const start=first.ascentStartAge,end=first.ascentEndAge,h=.0001;
  const sample=age=>{motion.update({clock:age,delta:0,moving:true});const p=motion.updateCreature(body,entry,{...options,age});return {position:body.position.clone(),velocity:p.velocity.clone(),drive:p.driveBodyLengths,pitch:p.pitch};};
  for(const at of [start-.1,start,start+.1,(start+end)/2,end-.1,end,end+.1]){
    const before=sample(at-h),atPose=sample(at),after=sample(at+h);
    const measured=after.position.clone().sub(before.position).multiplyScalar(1/(2*h));
    assert.ok(measured.distanceTo(atPose.velocity)<1e-6,'Velocity is the analytical derivative of the same route');
    if(at===start||at===end){assert.ok(Math.abs(atPose.velocity.y)<1e-10);assert.ok(Math.abs((after.velocity.y-before.velocity.y)/(2*h))<.0001,'Acceleration also joins the level segment continuously');}
  }
  const climbing=sample((start+end)/2),future=sample((start+end)/2+.18);
  assert.ok(Math.abs(climbing.drive-future.velocity.length()/6.6)<1e-10,'Rig anticipation includes upcoming upward speed');
  const snapshots=[];
  for(const fps of [30,60,120]){
    const m=createReefMotion({THREE:T}),o=new T.Group();m.resize(50,48);const results=[];
    for(let frame=0;frame<=30*fps;frame++){
      const age=frame/fps;m.update({clock:age,delta:1/fps,moving:true});const p=m.updateCreature(o,entry,{...options,age});
      if(frame%fps===0)results.push([...o.position.toArray(),...p.velocity.toArray(),...o.quaternion.toArray(),p.driveBodyLengths]);
    }
    snapshots.push(results);m.dispose();
  }
  assert.deepEqual(snapshots[0],snapshots[1]);assert.deepEqual(snapshots[1],snapshots[2]);motion.dispose();
});

test('planned ascent freezes and resumes continuously, including a scene initially in reduced motion',()=>{
  for(const initiallyReduced of [false,true]){
    const motion=createReefMotion({THREE:T}),body=new T.Group(),entry={id:'preview-shark',species:'shark',large:true,seed:.65};
    motion.update({clock:0,delta:0,moving:!initiallyReduced});let pose=motion.updateCreature(body,entry,{age:0,scale:3.3,articulated:true});
    let time=initiallyReduced?0:17;
    if(!initiallyReduced){motion.update({clock:time,delta:1/60,moving:true});pose=motion.updateCreature(body,entry,{age:time,scale:3.3,articulated:true});}
    const position=body.position.clone(),orientation=body.quaternion.toArray(),swimTime=pose.swimTime;
    for(let i=0;i<60;i++){
      motion.update({clock:999,delta:1,moving:false});pose=motion.updateCreature(body,entry,{age:999,scale:3.3,articulated:true});
      assert.deepEqual(body.position,position);assert.deepEqual(body.quaternion.toArray(),orientation);assert.equal(pose.swimTime,swimTime);
    }
    time+=1/60;motion.update({clock:time,delta:1/60,moving:true});pose=motion.updateCreature(body,entry,{age:time,scale:3.3,articulated:true});
    assert.ok(body.position.distanceTo(position)<.08,'Resuming continues the current route instead of teleporting to its start');
    motion.dispose();
  }
});

test('28/50/56 m whales stay serenely level below the surface with their full animated envelope',()=>{
  for(const length of [28,50,56]){
    const motion=createReefMotion({THREE:T,surfaceHeight:44}),object=new T.Group();let height;
    for(let frame=0;frame<4800;frame++){
      motion.update({clock:frame/60,delta:1/60,moving:true});
      const pose=motion.updateCreature(object,{id:'whale',species:'whale',seed:.7},{age:frame/60,scale:length/2,articulated:true});
      height??=object.position.y;assert.equal(object.position.y,height);assert.equal(pose.pitch,0);assert.equal(pose.velocity.y,0);
      assert.ok(height+pose.collision.halfHeight<44);assert.ok(height-pose.collision.halfHeight>6);
    }
    assert.ok(height>=36&&height<=39,'Whale occupies the uppermost safe band');motion.dispose();
  }
});

test('swim deformation composes with atmosphere and caustic shader hooks',()=>{
  const motion=createReefMotion({THREE:T}),material=new T.MeshStandardMaterial();
  material.onBeforeCompile=shader=>{shader.uniforms.previous={value:1};shader.vertexShader='// previous hook\n'+shader.vertexShader;};
  material.customProgramCacheKey=()=> 'previous-key';
  motion.applySwimMaterial(material);
  const shader={uniforms:{},vertexShader:'#include <beginnormal_vertex>\n#include <begin_vertex>'};
  material.onBeforeCompile(shader,null);
  assert.ok(shader.uniforms.previous);assert.ok(shader.vertexShader.includes('// previous hook'));
  assert.ok(shader.vertexShader.includes('reefLocalStroke(reefSwimPosition,objectNormal,reefStrokeTangent,reefStroke)'));
  assert.ok(shader.uniforms.reefSwimBody&&shader.uniforms.reefSwimFins);
  assert.ok(material.customProgramCacheKey().includes('previous-key|reef-profiled-swim'));
  motion.dispose();material.dispose();
});


test('school geometry and gait can switch between krill and fish without stale attributes',()=>{
  const {motion,mesh}=school(40),original=mesh.geometry,replacement=new T.BoxGeometry(.1,.1,.45);
  const frames=[],attributes=[];
  for(const [profile,geometry] of [['baitfish',original],['krill',replacement],['baitfish',original]]){
    mesh.geometry=geometry;
    motion.update({clock:frames.length,delta:1/60,moving:true});
    motion.updateSchool(mesh,{count:40,bodyLength:.45,scaleMin:.8,scaleMax:1.4,profile});
    const attribute=geometry.getAttribute('reefSwim');
    assert.ok(attribute&&geometry.getAttribute('reefFin'));
    assert.ok(Array.from(attribute.array).every(Number.isFinite));
    frames.push(attribute.getX(0));
    attributes.push(attribute);
  }
  assert.ok(frames[0]!==frames[1]&&frames[1]!==frames[2]);
  assert.equal(attributes[0],attributes[2],'Returning to an existing geometry reuses its GPU swim stream');
  motion.dispose();original.dispose();replacement.dispose();mesh.material.dispose();
});

test('surface school bounds keep nearby tang visible without changing large-creature routes',()=>{
  const cameras=createReefCameras({THREE:T});
  cameras.resize({worldWidth:28,worldDepth:48,aspect:28/48,viewportHeight:844});cameras.setMode('surface');
  const footprint=cameras.frustumAtHeight(9.5);
  const bounds={...footprint,width:footprint.width*.9,depth:footprint.depth*.9};
  const original=school(150),bounded=school(150),states=[original,bounded];
  const entries=[{id:'visibility-shark',species:'shark',large:true,seed:.65},{id:'visibility-whale',species:'whale',seed:.45}];
  const objects=states.map(()=>entries.map(()=>new T.Group()));
  const options={count:150,profile:'tang',bodyLength:2,scaleMin:.15,scaleMax:.23,schooling:false};
  for(const state of states)state.motion.resize(28,48);
  bounded.motion.setSchoolBounds(bounds);
  try{
    for(let frame=0;frame<=1200;frame++){
      const age=frame/60,poses=[];
      for(const [stateIndex,state] of states.entries()){
        state.motion.update({clock:age,delta:frame?1/60:0,moving:true});
        poses[stateIndex]=entries.map((entry,i)=>state.motion.updateCreature(objects[stateIndex][i],entry,{age,scale:i?14:3.3,articulated:true}));
        state.motion.updateSchool(state.mesh,options);
      }
      for(let i=0;i<entries.length;i++){
        assert.deepEqual(objects[0][i].position,objects[1][i].position,'School framing cannot move the shark or whale');
        assert.deepEqual(objects[0][i].quaternion.toArray(),objects[1][i].quaternion.toArray());
        assert.deepEqual(poses[0][i].velocity,poses[1][i].velocity);
        assert.equal(poses[0][i].driveBodyLengths,poses[1][i].driveBodyLengths);
      }
    }
    const matrix=new T.Matrix4(),point=new T.Vector3();
    const coverage=states.map(state=>{
      let visible=0,minY=Infinity,maxY=-Infinity;
      for(let i=0;i<150;i++){
        state.mesh.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);
        assert.ok(point.toArray().every(Number.isFinite));minY=Math.min(minY,point.y);maxY=Math.max(maxY,point.y);
        point.project(cameras.current);
        if(Math.abs(point.x)<=1&&Math.abs(point.y)<=1&&Math.abs(point.z)<=1)visible++;
      }
      return {visible,minY,maxY};
    });
    assert.ok(coverage[1].visible>=135,`At least90% remain in the actual perspective frustum: ${coverage[1].visible}/150`);
    assert.ok(coverage[1].visible>=coverage[0].visible+30,'Surface bounds provide a substantial visible-school improvement');
    assert.ok(coverage[1].maxY-coverage[1].minY>3,'Framing retains several metres of individual depth variation');
    assert.ok(coverage[1].minY>6.65&&coverage[1].maxY<13);
  }finally{
    for(const state of states){state.motion.dispose();state.mesh.geometry.dispose();state.mesh.material.dispose();}
  }
});

test('school bounds survive reset, null restores world roaming, and disposal stops later changes',()=>{
  const state=school(150),reference=school(150),options={count:150,profile:'tang',bodyLength:2,scaleMin:.15,scaleMax:.23};
  const bounds={width:5.1,depth:10.77,z:-2.56},matrix=new T.Matrix4();
  const horizontal=mesh=>Array.from({length:150},(_,i)=>{mesh.getMatrixAt(i,matrix);return [matrix.elements[12],matrix.elements[14]];});
  state.motion.resize(28,48);reference.motion.resize(28,48);state.motion.setSchoolBounds(bounds);
  try{
    state.motion.update({clock:0,delta:0,moving:true});state.motion.updateSchool(state.mesh,options);
    const arrivals=horizontal(state.mesh);
    state.motion.reset();state.motion.update({clock:5,delta:0,moving:true});state.motion.updateSchool(state.mesh,options);
    assert.deepEqual(horizontal(state.mesh),arrivals,'An arena reset keeps the selected view bounds and restarts the same entrances');
    const before=state.mesh.instanceMatrix.array.slice();
    state.motion.setSchoolBounds(null);state.motion.update({clock:5,delta:0,moving:false});state.motion.updateSchool(state.mesh,options);
    assert.deepEqual(state.mesh.instanceMatrix.array,before,'Changing guide bounds does not teleport existing fish');
    for(const current of [state,reference]){
      current.motion.reset();current.motion.update({clock:10,delta:0,moving:true});current.motion.updateSchool(current.mesh,options);
    }
    assert.deepEqual(state.mesh.instanceMatrix.array,reference.mesh.instanceMatrix.array,'Null restores the full world width, depth and zero Z centre');
    assert.notDeepEqual(horizontal(state.mesh),arrivals);
    const finalMatrices=state.mesh.instanceMatrix.array.slice(),finalPhases=state.mesh.geometry.getAttribute('reefSwim').array.slice();
    state.motion.dispose();state.motion.setSchoolBounds(bounds);state.motion.resize(80,90);state.motion.reset();
    state.motion.update({clock:20,delta:1/60,moving:true});assert.equal(state.motion.updateSchool(state.mesh,options),0);
    assert.deepEqual(state.mesh.instanceMatrix.array,finalMatrices);assert.deepEqual(state.mesh.geometry.getAttribute('reefSwim').array,finalPhases);
  }finally{
    for(const current of [state,reference]){current.motion.dispose();current.mesh.geometry.dispose();current.mesh.material.dispose();}
  }
});

test('platform route frames preserve analytic ascent, speed, gravity and pause while placing animals in separate distance bands',()=>{
  const origin=new T.Vector3(4.324,.443,-3.811),yaw=-2.504,rotation=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),yaw);
  const base={origin:[0,0,0],yaw:0,creatures:{shark:{center:[0,0,-30],width:75,depth:18},whale:{center:[0,0,-78],width:175,depth:26}}};
  const profile={...base,origin:origin.toArray(),yaw};
  const local=createReefMotion({THREE:T}),world=createReefMotion({THREE:T});local.setRouteProfile(base);world.setRouteProfile(profile);
  const entries=[{id:'profile-shark',species:'shark',large:true,seed:.65},{id:'profile-whale',species:'whale',seed:.45}];
  const a=entries.map(()=>new T.Group()),b=entries.map(()=>new T.Group());
  let climb=0;
  try{
    for(let frame=0;frame<=1800;frame++){
      const age=frame/60;for(const motion of [local,world])motion.update({clock:age,delta:frame?1/60:0,moving:true});
      for(let i=0;i<entries.length;i++){
        const options={age,scale:i?15:3.3,articulated:true};
        const first=local.updateCreature(a[i],entries[i],options),second=world.updateCreature(b[i],entries[i],options);
        assert.ok(b[i].position.distanceTo(a[i].position.clone().applyQuaternion(rotation).add(origin))<1e-10);
        assert.ok(second.velocity.distanceTo(first.velocity.clone().applyQuaternion(rotation))<1e-10);
        assert.ok(b[i].quaternion.angleTo(rotation.clone().multiply(a[i].quaternion))<1e-7);
        assert.ok(Math.abs(first.speedBodyLengths-second.speedBodyLengths)<1e-12);assert.equal(first.driveBodyLengths,second.driveBodyLengths);
        assert.equal(first.turnRate,second.turnRate);assert.ok(Math.abs(first.pitch-second.pitch)<1e-12);
        if(!i&&second.pitch>.3)climb++;
      }
    }
    assert.ok(climb>50,'A deliberate upward maneuver survives the yaw frame');
    const position=b[0].position.clone(),orientation=b[0].quaternion.toArray();
    world.update({clock:999,delta:1,moving:false});world.updateCreature(b[0],entries[0],{age:999,scale:3.3,articulated:true});
    assert.deepEqual(b[0].position,position);assert.deepEqual(b[0].quaternion.toArray(),orientation);
  }finally{local.dispose();world.dispose();}
});

test('platform school bounds include both centre axes and keep predator snapshots in the same rigid frame',()=>{
  const count=60,local=school(count),world=school(count),states=[local,world];
  const origin=new T.Vector3(4,.4,-3),yaw=.9,rotation=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),yaw);
  const profile={origin:[0,0,0],yaw:0,school:{center:[5,0,-10],width:15,depth:8,heightOffset:-4.7},creatures:{shark:{center:[0,0,-15],width:28,depth:10}}};
  local.motion.setRouteProfile(profile);world.motion.setRouteProfile({...profile,origin:origin.toArray(),yaw});
  // Renderer clears the ordinary bounds after setting the platform profile.
  for(const state of states)state.motion.setSchoolBounds(null);
  const objects=states.map(()=>new T.Group()),entry={id:'school-profile-shark',species:'shark',seed:.1};
  const matrix=new T.Matrix4(),point=new T.Vector3(),expected=new T.Vector3();
  try{
    for(let frame=0;frame<=600;frame++)for(const [i,state] of states.entries()){
      state.motion.update({clock:frame/60,delta:frame?1/60:0,moving:true});
      state.motion.updateCreature(objects[i],entry,{age:frame/60,scale:2.4,articulated:true});
      state.motion.updateSchool(state.mesh,{count,profile:'tang',bodyLength:2,scaleMin:.15,scaleMax:.23});
    }
    let averageX=0,averageZ=0;
    for(let i=0;i<count;i++){
      local.mesh.getMatrixAt(i,matrix);expected.setFromMatrixPosition(matrix);averageX+=expected.x/count;averageZ+=expected.z/count;
      expected.applyQuaternion(rotation).add(origin);world.mesh.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);
      assert.ok(point.distanceTo(expected)<1e-5,'World-space predators are converted back before local school steering');
    }
    assert.ok(averageX>2&&averageX<8);assert.ok(averageZ>-14&&averageZ<-6);
  }finally{for(const state of states){state.motion.dispose();state.mesh.geometry.dispose();state.mesh.material.dispose();}}
});

test('invalid platform profiles leave motion intact and null restores the original route exactly',()=>{
  const original=createReefMotion({THREE:T}),changed=createReefMotion({THREE:T}),a=new T.Group(),b=new T.Group(),entry={id:'restore-profile',species:'shark',seed:.65};
  const options={age:0,scale:3.3,articulated:true};
  for(const motion of [original,changed])motion.update({clock:0,delta:0,moving:true});
  original.updateCreature(a,entry,options);changed.updateCreature(b,entry,options);
  changed.setRouteProfile({origin:[4,0,-3],yaw:.7,creatures:{shark:{center:[0,0,-30],width:75,depth:18}}});
  changed.updateCreature(b,entry,{...options,age:12});const transformed=b.position.clone();
  assert.throws(()=>changed.setRouteProfile({origin:[0,NaN,0],yaw:0}));
  changed.updateCreature(b,entry,{...options,age:12});assert.deepEqual(b.position,transformed);
  changed.setRouteProfile(null);
  original.updateCreature(a,entry,{...options,age:12});changed.updateCreature(b,entry,{...options,age:12});
  assert.deepEqual(b.position,a.position);assert.deepEqual(b.quaternion.toArray(),a.quaternion.toArray());
  changed.dispose();changed.setRouteProfile({invalid:true});assert.equal(changed.updateCreature(b,entry,options),null);
  original.dispose();
});

test('platform cruise speed remains in metres per second as the camera-facing route widens',()=>{
  const entry={id:'speed-profile-shark',species:'shark',large:true,seed:.65},length=6.6,speed=length*.8;
  const h=.0001,phaseSeed=entry.seed*Math.PI*2;
  for(const width of [60,150]){
    const motion=createReefMotion({THREE:T}),body=new T.Group();
    motion.setRouteProfile({origin:[4,0,-3],yaw:.9,creatures:{shark:{center:[0,0,-30],width,depth:18,speed}}});
    const duration=(width+length*1.1+16)/speed;
    const sample=age=>{motion.update({clock:age,delta:0,moving:true});const pose=motion.updateCreature(body,entry,{age,scale:length/2,articulated:true});return {position:body.position.clone(),velocity:pose.velocity.clone(),pitch:pose.pitch,end:pose.ascentEndAge,visible:body.visible};};
    sample(0);
    for(const fraction of [.1,.4,.6,.8]){
      const at=duration*fraction,before=sample(at-h),current=sample(at),after=sample(at+h);
      assert.ok(after.position.clone().sub(before.position).multiplyScalar(1/(2*h)).distanceTo(current.velocity)<1e-6);
      const localVelocity=current.velocity.clone().applyAxisAngle(new T.Vector3(0,1,0),-.9);
      const expected=speed*(1-.38*Math.cos(Math.PI*2*fraction+phaseSeed));
      assert.ok(Math.abs(Math.abs(localVelocity.x)-expected)<1e-10,'Widening the route changes transit duration, not cruise speed');
      assert.ok(current.pitch>=0&&current.pitch<35*Math.PI/180);assert.ok(current.end<duration,'The ascent levels out before the offscreen route reset');
    }
    assert.equal(sample(duration).visible,false);motion.dispose();
  }
});

test('reef foragers preserve camera arrivals, use independent gates, and pause without restarting visits',()=>{
 const camera=new T.PerspectiveCamera(102.68,393/852,.05,200);camera.position.set(4.324,.443,-3.811);camera.lookAt(camera.position.clone().add(new T.Vector3(.568,.296,.768)));camera.updateMatrixWorld(true);
 const corals=[{id:'home',x:6,y:.2,z:-1.5,radius:.4,height:.35,surface:()=>.55}],sites={corals,camera,platform:true,overhead:false,floor:()=>.2};
 const motion=createReefMotion({THREE:T}),objects=Array.from({length:8},()=>new T.Group()),entries=objects.map((_,i)=>({id:'resident-'+i,species:'fish',cardId:'blue-tang',coralId:'home',seed:.05+i*.12}));
 motion.setReefSites(sites);const forward=camera.getWorldDirection(new T.Vector3());let entranceXs=[];
 for(let frame=0;frame<=240;frame++){
  const age=frame/60;motion.update({clock:age,delta:frame?1/60:0,moving:true});
  for(let i=0;i<objects.length;i++){
   const pose=motion.updateCreature(objects[i],entries[i],{age,scale:.135,arrivalCamera:camera,articulated:true});
   assert.equal(pose.foraging,true);
   if(frame===0){assert.ok(objects[i].position.clone().sub(camera.position).dot(forward)<0);assert.equal(pose.arriving,true);assert.equal(pose.forageSite,'home');}
   if(frame===72)entranceXs.push(objects[i].position.clone().project(camera).x);
  }
 }
 assert.ok(Math.max(...entranceXs)-Math.min(...entranceXs)>.45,'Simultaneous residents do not share the same entrance pixel');
 const paused=objects.map(o=>({position:o.position.clone(),quaternion:o.quaternion.clone()}));
 motion.update({clock:999,delta:1,moving:false});
 for(let i=0;i<objects.length;i++){
  motion.setReefSites({...sites});const pose=motion.updateCreature(objects[i],entries[i],{age:999,scale:.135,arrivalCamera:camera,articulated:true});
  assert.equal(pose.moving,false);assert.deepEqual(objects[i].position,paused[i].position);assert.deepEqual(objects[i].quaternion.toArray(),paused[i].quaternion.toArray());
 }
 motion.resetCreature(objects[0]);motion.update({clock:1000,delta:1/60,moving:true});
 assert.equal(motion.updateCreature(objects[0],entries[0],{age:1000,scale:.135,arrivalCamera:camera,articulated:true}).arriving,true);
 motion.dispose();motion.setReefSites(sites);assert.equal(motion.updateCreature(objects[0],entries[0]),null);
});

test('grouper and lionfish hold nearly level while grazers make bounded feeding nips',()=>{
 const camera=new T.PerspectiveCamera(102.68,.8,.05,200);camera.position.set(0,.4,0);camera.lookAt(0,1,-4);camera.updateMatrixWorld(true);
 const motion=createReefMotion({THREE:T}),entries=[{species:'fish',cardId:'goliath-grouper',large:true,seed:.37},{species:'fish',cardId:'lionfish',seed:.61},{species:'fish',cardId:'blue-tang',seed:.28}],objects=entries.map(()=>new T.Group());
 motion.setReefSites({platform:true,camera,floor:()=>0,corals:[{id:'reef',x:0,y:0,z:-3,radius:.6,height:.5,surface:()=>.5}]});let holds=0,nips=0;
 for(let frame=0;frame<60*90;frame++){
  const age=frame/60;motion.update({clock:age,delta:1/60,moving:true});
  entries.forEach((entry,i)=>{
   const pose=motion.updateCreature(objects[i],entry,{age,scale:i===0?.7:.135,articulated:true,settled:true});
   const forward=new T.Vector3(0,0,-1).applyQuaternion(objects[i].quaternion);
   if(pose.levelHold){holds++;assert.ok(Math.abs(pose.pitch)<=.035);assert.ok(Math.abs(forward.y)<.036);}
   if(i===0)assert.ok(Math.abs(pose.pitch)<=.32,'A grouper never dives vertically between sheltered positions');
   if(pose.feedingPitch<-.1){nips++;assert.equal(i,2);assert.ok(pose.feedingPitch>=-.221);}
   assert.equal(pose.cycle,0,'A reef visit never resets an onscreen rig as a cruise route wraps');
  });
 }
 assert.ok(holds>500&&nips>50);motion.dispose();
});

test('reef site updates leave large animals and school routes unchanged',()=>{
 const a=createReefMotion({THREE:T}),b=createReefMotion({THREE:T}),bodyA=new T.Group(),bodyB=new T.Group(),entry={id:'unaffected-whale',species:'whale',cardId:'blue-whale',seed:.45};
 const meshA=new T.InstancedMesh(new T.BoxGeometry(.2,.2,2),new T.MeshStandardMaterial(),30),meshB=new T.InstancedMesh(meshA.geometry.clone(),meshA.material.clone(),30);
 const sites={overhead:true,floor:()=>0,corals:[{id:'reef',x:0,y:0,z:0,radius:1,height:1}]};b.setReefSites(sites);
 for(let frame=0;frame<180;frame++){
  const age=frame/60;for(const m of [a,b])m.update({clock:age,delta:1/60,moving:true});
  const one=a.updateCreature(bodyA,entry,{age,scale:10,articulated:true}),two=b.updateCreature(bodyB,entry,{age,scale:10,articulated:true});
  assert.deepEqual(bodyA.position,bodyB.position);assert.deepEqual(bodyA.quaternion.toArray(),bodyB.quaternion.toArray());assert.deepEqual(one.velocity,two.velocity);
  a.updateSchool(meshA,{count:30,profile:'tang'});b.updateSchool(meshB,{count:30,profile:'tang'});
  assert.deepEqual(meshA.instanceMatrix.array,meshB.instanceMatrix.array);b.setReefSites({...sites});
 }
 a.dispose();b.dispose();for(const mesh of [meshA,meshB]){mesh.geometry.dispose();mesh.material.dispose();}
});
