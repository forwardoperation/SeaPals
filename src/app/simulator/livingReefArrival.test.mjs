import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import * as T from 'three';
import {createCruiseArrival,sampleCruiseArrival} from './livingReefArrival.mjs';
import {createReefMotion} from './livingReefMotion.mjs';
import {platformLanes,sampleResident} from './livingReefPassage.mjs';
import {createReefCameras} from './livingReefCamera.mjs';
import {swimmerScale} from './livingReefScale.mjs';

function setup(){
 const camera=new T.PerspectiveCamera(102.68,393/852,.15,300);camera.position.set(4.324,.443,-3.811);camera.lookAt(camera.position.clone().add(new T.Vector3(.568,.296,.768)));camera.updateMatrixWorld();
 const f=camera.getWorldDirection(new T.Vector3()),motion=createReefMotion({THREE:T});
 const habitat={platform:true,camera,floor:()=>.22,corals:[]};motion.setReefSites(habitat);motion.setRouteProfile({origin:camera.position.toArray(),yaw:Math.atan2(-f.x,-f.z),creatures:platformLanes(d=>d/camera.projectionMatrix.elements[0]*2)});
 return {camera,motion,habitat};
}

test('cruise correction has analytic velocity and a C2 join to the actual live lane',()=>{
 const {camera}=setup(),arrival=createCruiseArrival({THREE:T,camera,length:6,seconds:12,seed:.3,normalPosition:new T.Vector3(4,3,-20),nominalSpeed:1.2,platform:true,floor:()=>.2});
 const sample=t=>{const p=new T.Vector3(4+t*.7,3+Math.sin(t*.1),-20+t*.1),v=new T.Vector3(.7,.1*Math.cos(t*.1),.1);sampleCruiseArrival(arrival,t,p,v);return {p,v};};
 const h=1e-4;for(let t=.2;t<12;t+=.37){const a=sample(t-h),b=sample(t),c=sample(t+h);assert.ok(c.p.sub(a.p).multiplyScalar(.5/h).distanceTo(b.v)<1e-7);}
 const end=sample(12);assert.ok(end.p.distanceTo(new T.Vector3(12.4,3+Math.sin(1.2),-18.8))<1e-10);assert.ok(end.v.distanceTo(new T.Vector3(.7,.1*Math.cos(1.2),.1))<1e-10);
 const acceleration=end.v.clone().sub(sample(12-h).v).multiplyScalar(1/h);assert.ok(acceleration.distanceTo(new T.Vector3(0,-.01*Math.sin(1.2),0))<1e-4);
 arrival.endPosition=new T.Vector3(8,2,-4);arrival.endVelocity=new T.Vector3(.4,.02,-.1);arrival.endAcceleration=new T.Vector3(.01,-.005,.02);
 const residentEnd=sample(12);assert.ok(residentEnd.p.distanceTo(arrival.endPosition)<1e-10);assert.ok(residentEnd.v.distanceTo(arrival.endVelocity)<1e-10);
 const residentAcceleration=residentEnd.v.clone().sub(sample(12-h).v).multiplyScalar(1/h);assert.ok(residentAcceleration.distanceTo(arrival.endAcceleration)<1e-4);
});

test('played predators, nurse, lurkers and filters cross a visible camera gate then join without a pop or late reversal',()=>{
 const cases=[['reef-shark','shark','predator',1.85],['great-barracuda','shark','predator',1.62],['nurse-shark','shark','predator',2.55],['great-white','shark','apex',6],['whale-shark','shark','filter-feeder',11],['blue-whale','whale','filter-feeder',30]];
 for(const [cardId,species,category,length] of cases)for(const seed of [.2,.65]){
  const {camera,motion,habitat}=setup(),object=new T.Group(),entry={id:cardId,cardId,species,category,large:true,seed};let oldPosition,oldVelocity,cue=null,joined=false,pose,maxTurn=0;
  for(let f=0;f<60*40;f++){
   const age=f/60;motion.update({clock:age,delta:f?1/60:0,moving:true});pose=motion.updateCreature(object,entry,{age,scale:length/2,arrivalCamera:camera,articulated:true});
   if(f===0){assert.equal(pose.arriving,true);assert.equal(pose.arrivalGate,'camera');assert.ok(pose.arrivalNoseDistance<pose.arrivalGateThreshold);assert.equal(pose.arrivalVisible,false);}
   if(pose.arriving&&pose.arrivalVisible&&pose.arrivalNoseDistance>=pose.arrivalGateThreshold)cue??=age;
   if(oldPosition){
    const measured=object.position.clone().sub(oldPosition).multiplyScalar(60),average=pose.velocity.clone().add(oldVelocity).multiplyScalar(.5);assert.ok(measured.distanceTo(average)<.025,`${cardId}: velocity must describe its actual entrance`);
    if(age<pose.arrivalDuration+.3)maxTurn=Math.max(maxTurn,pose.velocity.angleTo(oldVelocity));
   }
   if(!pose.arriving){joined=true;if(cardId==='nurse-shark'||cardId==='great-barracuda'){const p=new T.Vector3(),v=new T.Vector3();sampleResident({},entry,age+pose.residentAgeOffset,length,habitat,p,v);assert.ok(p.distanceTo(object.position)<1e-9);assert.ok(v.distanceTo(pose.velocity)<1e-9);}break;}
   oldPosition=object.position.clone();oldVelocity=pose.velocity.clone();
  }
  assert.ok(cue!==null&&cue<8,`${cardId} must enter the actual image before the cue`);assert.ok(joined);assert.ok(maxTurn<.045,`${cardId}: abrupt frame rotation ${maxTurn}`);motion.dispose();
 }
});

test('camera entrances freeze exactly, resume continuously and remain independent of render frame rate',()=>{
 const runs=[];for(const fps of [30,60,120]){
  const {camera,motion}=setup(),object=new T.Group(),entry={id:'nurse',cardId:'nurse-shark',species:'shark',seed:.65};let pose;
  for(let f=0;f<=fps*3;f++){motion.update({clock:f/fps,delta:1/fps,moving:true});pose=motion.updateCreature(object,entry,{age:f/fps,scale:1.275,arrivalCamera:camera,articulated:true});}
  runs.push({position:object.position.clone(),velocity:pose.velocity.clone()});const p=object.position.clone(),q=object.quaternion.toArray();motion.update({clock:3,delta:1,moving:false});motion.updateCreature(object,entry,{age:3,scale:1.275,arrivalCamera:camera,articulated:true});assert.deepEqual(object.position,p);assert.deepEqual(object.quaternion.toArray(),q);
  motion.update({clock:3+1/fps,delta:1/fps,moving:true});motion.updateCreature(object,entry,{age:3+1/fps,scale:1.275,arrivalCamera:camera,articulated:true});assert.ok(object.position.distanceTo(p)<.05);motion.dispose();
 }
 for(const run of runs){assert.ok(run.position.distanceTo(runs[0].position)<1e-9);assert.ok(run.velocity.distanceTo(runs[0].velocity)<1e-9);}
});

test('top-down and near-vertical surface views cue at the visible side gate instead of the remote lens',()=>{
 for(const surface of [false,true]){
  const camera=surface?new T.PerspectiveCamera(76,.5,.1,150):new T.OrthographicCamera(-16,16,24,-24,.1,100);camera.position.set(0,surface?2.4:50,0);camera.up.set(0,0,-1);camera.lookAt(0,surface?40:0,surface?-8:0);camera.updateMatrixWorld();
  const motion=createReefMotion({THREE:T}),object=new T.Group(),entry={id:'shark',species:'shark',cardId:'reef-shark',seed:.65,large:true};motion.setReefSites({camera,overhead:!surface,platform:false,floor:()=>0});let cue=null;
  for(let f=0;f<60*35;f++){const age=f/60;motion.update({clock:age,delta:1/60,moving:true});const p=motion.updateCreature(object,entry,{age,scale:1.2,arrivalCamera:camera,articulated:true});if(!f){assert.equal(p.arrivalGate,'side');assert.ok(p.arrivalNoseDistance<0);assert.equal(p.arrivalVisible,false);}if(p.arriving&&p.arrivalVisible&&p.arrivalNoseDistance>=p.arrivalGateThreshold)cue??=age;}
  assert.ok(cue!==null,'An actual visible side entry must occur');motion.dispose();
 }
});

for(const [view,aspect] of [['portrait',393/852],['landscape',16/9]])test(`${view} calibrated arrivals and crossings clear the real rock and its projected skyline`,()=>{
 const frames=JSON.parse(fs.readFileSync(new URL('../../../public/models/reef/platform-bake.json',import.meta.url))).frames;
 const cameras=createReefCameras({THREE:T});cameras.setPlatformCalibration(frames[view]);cameras.resize({worldWidth:32,worldDepth:48,aspect});const camera=cameras.setMode('platform');
 const forward=camera.getWorldDirection(new T.Vector3()).setY(0).normalize(),right=new T.Vector3(-forward.z,0,forward.x);
 // Production route Y is the seabed reference, not the camera's .443m height.
 const profile={origin:[camera.position.x,0,camera.position.z],yaw:Math.atan2(-forward.x,-forward.z),creatures:platformLanes(d=>cameras.frustumAtViewDepth(d,'platform').width*1.06)};
 const cases=[['reef-shark','shark'],['tiger-shark','shark'],['blue-whale','whale'],['manta-ray','ray']];
 let solidChecks=0,skylineChecks=0,arrivalChecks=0,crossingChecks=0;
 const axis=new T.Vector3(),relative=new T.Vector3(),previousPosition=new T.Vector3(),previousVelocity=new T.Vector3(),measured=new T.Vector3(),average=new T.Vector3();
 for(const [cardId,species] of cases)for(const seed of [.1875,.6875])for(const arrival of [true,false]){
  const motion=createReefMotion({THREE:T}),body=new T.Group(),entry={id:cardId,cardId,species,seed,large:true},scale=swimmerScale(entry,'platform',32),length=scale*2;
  motion.setRouteProfile(profile);motion.setReefSites({camera,platform:true,floor:()=>.23,corals:[]});let previous=false;
  for(let frame=0;frame<=1800;frame++){
   const age=frame*.05;motion.update({clock:age,delta:.05,moving:true});const pose=motion.updateCreature(body,entry,{age,scale,articulated:true,arrivalCamera:arrival?camera:null,settled:!arrival});
   if(pose.cycle>0)break;
   if(previous){
    measured.subVectors(body.position,previousPosition).multiplyScalar(20);average.copy(pose.velocity).add(previousVelocity).multiplyScalar(.5);
    assert.ok(measured.distanceTo(average)<.02,`${view} ${cardId} ${arrival?'arrival':'crossing'} at ${age}s: clearance velocity must match the actual swept path`);
   }
   previousPosition.copy(body.position);previousVelocity.copy(pose.velocity);previous=true;
   if(!body.visible)continue;
   axis.copy(pose.velocity).normalize();relative.subVectors(body.position,camera.position);const x=relative.dot(right),d=relative.dot(forward),ax=axis.dot(right),ad=axis.dot(forward);
   if(view==='portrait'&&arrival&&cardId==='blue-whale'&&age>=2&&age<=8){
    const nose=relative.copy(body.position).addScaledVector(axis,length*.48).project(camera);
    assert.ok(nose.y<.62&&nose.z<1,'The close whale pass must stay in shot while climbing over the spur');
   }
   const halfHeight=length*(species==='shark'?.11:.13);
   // Twenty-one tapered cross-sections include the pitched nose and tail;
   // testing just the centre would miss a long whale's low rear underside.
   for(let section=-10;section<=10;section++){
    const u=section/10,along=scale*u,sx=x+along*ax,sd=d+along*ad,underside=body.position.y+along*axis.y-halfHeight*Math.sqrt(1-u*u);
    if(sx>=-8.154&&sx<=-1.512&&sd>=8.253&&sd<=19.996){
     solidChecks++;if(pose.arriving)arrivalChecks++;else crossingChecks++;
     assert.ok(underside>=3.524-.002,`${view} ${cardId} section ${section} at ${age}s intersects CarbonateSpur_C (${underside.toFixed(3)}m)`);
    }
    // A creature behind the physical rock still needs to clear its visible
    // crest. This slope is measured from the calibrated baked depth, rather
    // than copied from the renderer's clearance formula.
    if(sd>8.253&&sx/sd>=-1&&sx/sd<=-.085){
     skylineChecks++;
     assert.ok(underside>=camera.position.y+sd*.272-.002,`${view} ${cardId} section ${section} at ${age}s is cut by the projected rock skyline`);
    }
   }
  }
  motion.dispose();
 }
 assert.ok(solidChecks>500&&skylineChecks>500,'Both physical and projected rock envelopes must be exercised');
 assert.ok(arrivalChecks>50&&crossingChecks>50,'Exercise the camera approach and normal crossing, not only settled poses');
});
