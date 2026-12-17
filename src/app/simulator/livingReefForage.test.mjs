import test from 'node:test';import assert from 'node:assert/strict';import * as T from 'three';
import {createReefForage,reefForageProfile,sampleReefForageLeg} from './livingReefForage.mjs';
const corals=[{id:'branch',x:-2,y:0,z:0,radius:.6,height:1.2},{id:'brain',x:1.2,y:.1,z:1.5,radius:.7,height:.8},{id:'fan',x:3,y:0,z:-1.8,radius:.4,height:1.5}];
function make(cardId='yellow-tang',length=.5,options={}){
 const helper=createReefForage({THREE:T}),record={},entry={species:'fish',cardId,seed:.37,large:cardId==='goliath-grouper'},position=new T.Vector3(),velocity=new T.Vector3();
 helper.setReefSites({corals,overhead:true,floor:()=>0,...options});
 return {helper,record,entry,position,velocity,sample(age){helper.sample(record,entry,{age,bodyLength:length,position,velocity});return {p:position.clone(),v:velocity.clone()};}};
}

test('species select different feeding behaviours without enrolling pelagic or large animals',()=>{
 assert.equal(reefForageProfile({species:'fish',cardId:'yellow-tang'}),'tang');
 assert.equal(reefForageProfile({species:'fish',cardId:'bicolor-parrotfish'}),'parrotfish');
 assert.equal(reefForageProfile({species:'fish',cardId:'french-angelfish'}),'angelfish');
 assert.equal(reefForageProfile({species:'fish',large:true,cardId:'goliath-grouper'}),'grouper');
 for(const id of ['lionfish','sargeant-major','sergeant-major','spotfin-butterflyfish','hogfish','longhorn-cowfish','porcupinefish','queen-triggerfish','french-grunt'])assert.ok(reefForageProfile({species:'fish',cardId:id}),id);
 for(const entry of [{species:'shark',cardId:'tiger-shark'},{species:'dolphin',cardId:'bottlenose-dolphin'},{species:'fish',cardId:'mahi-mahi'},{species:'ray',cardId:'manta-ray'}])assert.equal(reefForageProfile(entry),null);
});

test('grazers prefer their assigned coral and nip close to its measured surface while lionfish watch',()=>{
 const site={id:'assigned',x:0,y:0,z:0,radius:1,height:.6,surface:()=>.6};
 for(const id of ['yellow-tang','bicolor-parrotfish']){
  const helper=createReefForage({THREE:T}),record={},p=new T.Vector3(),v=new T.Vector3(),entry={species:'fish',cardId:id,seed:.28,coralId:'assigned'};
  helper.setReefSites({overhead:true,corals:[...corals,site],floor:()=>0});let deepest=0,clearance=0;
  for(let frame=0;frame<60*15;frame++){
   helper.sample(record,entry,{age:frame/60,bodyLength:.27,position:p,velocity:v});
   if(frame===0)assert.equal(record.forageSite,'assigned');
   if(record.feedingPitch<deepest){deepest=record.feedingPitch;clearance=p.y-.6;}
  }
  assert.ok(deepest<-.19&&deepest>=-.261);assert.ok(clearance>.05&&clearance<.13,`Head can reach the actual crest (${clearance}m clearance)`);helper.dispose();
 }
 const lion=make('lionfish',.45),phases=new Set();
 for(let frame=0;frame<60*80;frame++){lion.sample(frame/60);phases.add(lion.record.foragePhase);assert.equal(lion.record.feedingPitch,0);}
 assert.ok(phases.has('watch'));assert.ok(!phases.has('inspect'));lion.helper.dispose();
});

test('surface lookup uses current coral radius while planning can reserve its grown footprint',()=>{
 const calls=[],site={id:'growing',x:2,y:0,z:-1,radius:.2,targetRadius:1,height:.4,targetHeight:.8,surface:(dx,dz)=>{calls.push([dx,dz]);return .4;}};
 const helper=createReefForage({THREE:T}),record={},entry={species:'fish',cardId:'yellow-tang',coralId:'growing',seed:.28};
 helper.setReefSites({corals:[site],overhead:true,floor:()=>0});helper.sample(record,entry,{age:0,bodyLength:.27,position:new T.Vector3(),velocity:new T.Vector3()});
 const b=record.forage.leg.b;
 assert.ok(calls.some(([x,z])=>Math.abs(x-(b.x-site.x)/site.radius)<1e-10&&Math.abs(z-(b.z-site.z)/site.radius)<1e-10));
 site.radius=0;site.surface=()=>{throw new Error('An unmeasured radius must use height fallback');};
 assert.doesNotThrow(()=>helper.sample({},entry,{age:0,bodyLength:.27,position:new T.Vector3(),velocity:new T.Vector3()}));helper.dispose();
});

test('many seeded residents keep bounded turns and local terrain clearance lifts',()=>{
 for(let i=0;i<40;i++){
  const id=['yellow-tang','bicolor-parrotfish','french-angelfish','goliath-grouper'][i%4],state=make(id,i%4===3?1.4:.5);
  state.entry.seed=(i+.3)/40;let lastHeading,maxTurn=0,maxY=0;
  for(let frame=0;frame<120*60;frame++){
   const {p,v}=state.sample(frame/60),heading=Math.atan2(-v.x,-v.z);
   if(lastHeading!==undefined)maxTurn=Math.max(maxTurn,Math.abs(Math.atan2(Math.sin(heading-lastHeading),Math.cos(heading-lastHeading)))*60);
   lastHeading=heading;maxY=Math.max(maxY,p.y);
  }
  assert.ok(maxTurn<(id==='goliath-grouper'?1.8:3),`${id} seed${state.entry.seed} turn${maxTurn}`);
  assert.ok(maxY<3.5,'An adjacent colony does not amplify clearance into a high-water jump');state.helper.dispose();
 }
});

test('foraging visits real colonies, slows to inspect, weaves between patches and keeps C2 joins',()=>{
 const state=make(),phases=new Set(),visited=new Set();let oldLeg=null,minSpeed=Infinity,maxSpeed=0,maxTurn=0,heading;
 for(let frame=0;frame<=120*120;frame++){
  const age=frame/120,{p,v}=state.sample(age),leg=state.record.forage.leg;
  assert.ok(p.toArray().every(Number.isFinite)&&v.toArray().every(Number.isFinite));assert.ok(p.y>.06);
  phases.add(state.record.foragePhase);visited.add(state.record.forageSite);minSpeed=Math.min(minSpeed,v.length());maxSpeed=Math.max(maxSpeed,v.length());
  const nextHeading=Math.atan2(-v.x,-v.z);if(heading!==undefined)maxTurn=Math.max(maxTurn,Math.abs(Math.atan2(Math.sin(nextHeading-heading),Math.cos(nextHeading-heading)))*120);heading=nextHeading;
  if(oldLeg&&oldLeg!==leg){
   const a=new T.Vector3(),av=new T.Vector3(),b=new T.Vector3(),bv=new T.Vector3();
   sampleReefForageLeg(oldLeg,oldLeg.start+oldLeg.duration,a,av);sampleReefForageLeg(leg,leg.start,b,bv);
   assert.ok(a.distanceTo(b)<1e-10&&av.distanceTo(bv)<1e-10,'Position and velocity meet exactly between behaviours');
   const epsilon=1e-4,ap=new T.Vector3(),bp=new T.Vector3();sampleReefForageLeg(oldLeg,oldLeg.start+oldLeg.duration-epsilon,a,ap);sampleReefForageLeg(leg,leg.start+epsilon,b,bp);
   assert.ok(ap.distanceTo(av)/epsilon<.002&&bp.distanceTo(bv)/epsilon<.002,'Acceleration eases to zero on both sides');
  }
  oldLeg=leg;
 }
 assert.ok(visited.size>=3);assert.ok(phases.has('inspect')&&phases.has('weave')&&phases.has('travel'));assert.ok(maxSpeed>minSpeed*5);
 assert.ok(maxTurn<6,`No velocity reversal/head snap (${maxTurn} rad/s)`);state.helper.dispose();
});

test('grouper holds low near cover and makes occasional deliberate moves',()=>{
 const state=make('goliath-grouper',1.4),phases=new Set();let holding=0,holdingSpeed=0,holdingHeight=0,travelSpeed=0,visits=0;
 for(let frame=0;frame<120*60;frame++){
  const {p,v}=state.sample(frame/60),phase=state.record.foragePhase;phases.add(phase);visits=Math.max(visits,state.record.forageVisit);
  if(phase==='lurk'){holding++;holdingSpeed+=v.length();holdingHeight+=p.y;}else if(phase==='travel')travelSpeed=Math.max(travelSpeed,v.length());
 }
 assert.ok(holding>120*60*.20,'Long low holds remain visible');assert.ok(holdingSpeed/holding<.06);assert.ok(holdingHeight/holding<.8);
 assert.ok(travelSpeed>.15&&visits>=2);assert.ok(phases.has('lurk')&&phases.has('travel'));assert.ok(!phases.has('inspect'));
 state.helper.dispose();
});

test('live site updates retain the current curve; removed colonies are not selected again',()=>{
 const state=make();state.sample(1);const leg=state.record.forage.leg,at=state.sample(2);
 const replacement={id:'new-colony',x:-1,y:0,z:-2,radius:.5,height:.9};
 for(let i=0;i<20;i++)state.helper.setReefSites({corals:[replacement],overhead:true,floor:()=>0});
 assert.deepEqual(state.sample(2),at);assert.equal(state.record.forage.leg,leg);
 state.sample(100);assert.equal(state.record.forageSite,'new-colony');state.helper.dispose();
 assert.equal(state.helper.enabled(state.entry),false);state.helper.setReefSites({corals,overhead:true});assert.equal(state.helper.enabled(state.entry),false);
});

test('analytic velocity follows the complete terrain arch and all frame rates reach the same pose',()=>{
 const a=make('bicolor-parrotfish'),b=make('bicolor-parrotfish'),c=make('bicolor-parrotfish');
 for(const [state,fps] of [[a,30],[b,60],[c,120]])for(let frame=0;frame<=fps*80;frame++)state.sample(frame/fps);
 assert.ok(a.position.distanceTo(b.position)<1e-10&&a.position.distanceTo(c.position)<1e-10);
 const leg=a.record.forage.leg,age=leg.start+leg.duration*.4,h=1e-5,p=new T.Vector3(),v=new T.Vector3(),lo=new T.Vector3(),hi=new T.Vector3();
 sampleReefForageLeg(leg,age,p,v);sampleReefForageLeg(leg,age-h,lo,new T.Vector3());sampleReefForageLeg(leg,age+h,hi,new T.Vector3());
 assert.ok(hi.sub(lo).multiplyScalar(1/(2*h)).distanceTo(v)<1e-7);
 for(const state of [a,b,c])state.helper.dispose();
});

test('arrival heading leads from the supplied camera origin toward the first coral',()=>{
 for(const seed of [.07,.28,.51,.83]){
  const state=make('blue-tang',.27);state.entry.seed=seed;state.record.approachOrigin=new T.Vector3(8,.4,4);state.sample(0);
  const leg=state.record.forage.leg,toward=leg.b.clone().sub(state.record.approachOrigin).setY(0).normalize(),heading=leg.va.clone().setY(0).normalize();
  assert.ok(toward.angleTo(heading)>=.799999&&toward.angleTo(heading)<=1.050001);state.helper.dispose();
 }
});

test('turn and speed signals differentiate the real path, including look-ahead across a queued join',()=>{
 const state=make('french-angelfish'),h=1e-5;
 for(let cycle=0;cycle<18;cycle++){
  const leg=state.record.forage?.leg;if(!leg){state.sample(0);continue;}
  const age=leg.start+leg.duration-.2;state.sample(age);
  const p=new T.Vector3(),v=new T.Vector3(),a=new T.Vector3(),lo=new T.Vector3(),hi=new T.Vector3();
  sampleReefForageLeg(leg,age,p,v,a);
  const expected=(v.z*a.x-v.x*a.z)/Math.max(1e-12,v.x*v.x+v.z*v.z);
  assert.ok(Math.abs(expected-state.record.forageTurnRate)<1e-10,'Planning the next leg cannot overwrite current acceleration');
  sampleReefForageLeg(leg,age-h,p,lo);sampleReefForageLeg(leg,age+h,p,hi);
  const left=Math.atan2(-lo.x,-lo.z),right=Math.atan2(-hi.x,-hi.z),measured=Math.atan2(Math.sin(right-left),Math.cos(right-left))/(2*h);
  assert.ok(Math.abs(measured-state.record.forageTurnRate)<1e-6,'Positive turn is increasing atan2(-vx,-vz), not XZ planar angle');
  assert.ok(hi.clone().sub(lo).multiplyScalar(1/(2*h)).distanceTo(a)<1e-6,'Analytical acceleration includes the actual height curve');
  const futureLeg=state.record.forage.queued?.leg??leg;sampleReefForageLeg(futureLeg,age+.35,p,v,a);
  assert.ok(Math.abs(state.record.forageLookAheadSpeed-v.length()/.5)<1e-10);
  assert.ok(Math.abs(state.record.forageLookAheadTurnRate-(v.z*a.x-v.x*a.z)/Math.max(1e-12,v.x*v.x+v.z*v.z))<1e-10);
  state.sample(leg.start+leg.duration+.01);
 }
 state.helper.dispose();
});

test('repeated species routes keep forward body travel through turns without pivoting or reversing',t=>{
 const ids=['blue-tang','fairy-parrotfish','french-angelfish','goliath-grouper','lionfish','spanish-hogfish','longhorn-cowfish','sargeant-major','spotfin-butterflyfish'];
 let turns=0,visits=0,minRadius=Infinity,maxYaw=0,maxPitch=0,maxPitchRate=0,minimumForward=Infinity;
 for(let run=0;run<36;run++){
  const id=ids[run%ids.length],length=id==='goliath-grouper'?1.4:.5,state=make(id,length);state.entry.seed=(run+.31)/36;
  let previous=null;
  for(let frame=0;frame<=300*30;frame++){
   const {p,v}=state.sample(frame/30),r=state.record,leg=r.forage.leg;
   assert.ok(p.toArray().every(Number.isFinite)&&v.toArray().every(Number.isFinite));
   if(previous&&previous.leg===leg){
    const travel=p.clone().sub(previous.p),average=v.clone().add(previous.v);
    if(travel.length()>1e-9)assert.ok(travel.normalize().dot(average.normalize())>.999,'Body travel follows its continuous tangent');
   }
   if(leg.phase==='turn'){
    turns++;const omega=Math.abs(r.forageTurnRate);
    if(omega>.05){minRadius=Math.min(minRadius,r.forageTurnRadius/length);assert.ok(r.forageTurnRadius>=leg.turnRadius-1e-8,'A turning fish advances through its planned radius instead of pivoting');}
   }else{
    const forward=leg.b.clone().sub(leg.a).setY(0).normalize(),along=v.x*forward.x+v.z*forward.z;
    minimumForward=Math.min(minimumForward,along/length);assert.ok(along>=-1e-10,'Braking never overshoots into reverse motion');
   }
   maxYaw=Math.max(maxYaw,Math.abs(r.forageTurnRate));
   if(!r.levelHold){maxPitch=Math.max(maxPitch,Math.abs(Math.atan2(v.y,Math.hypot(v.x,v.z))));maxPitchRate=Math.max(maxPitchRate,Math.abs(r.foragePitchRate));}
   previous={p,v,leg};
  }
  visits+=state.record.forageVisit;state.helper.dispose();
 }
 assert.ok(turns>20000&&visits>120);assert.ok(maxYaw<1.0);assert.ok(maxPitch<.75&&maxPitchRate<1.7,`Terrain clearance is anticipated rather than a fast vertical lift (${maxPitch},${maxPitchRate})`);
 t.diagnostic(JSON.stringify({simulatedMinutes:180,turnSamples:turns,coralVisits:visits,minRadiusBodyLengths:minRadius,maxYawRadiansPerSecond:maxYaw,maxPitchDegrees:maxPitch*180/Math.PI,maxPitchRate,minimumForwardBodyLengthsPerSecond:minimumForward}));
});

test('angelfish middle-sized turns retain the reference forward glide instead of a stationary yaw',t=>{
 let matched=0,slow=Infinity,fast=0,minSeconds=Infinity,maxSeconds=0;
 const flat=corals;
 for(let run=0;run<12;run++){
  const state=make('french-angelfish',.5,{corals:flat});state.entry.seed=(run+.27)/12;const seen=new Set();
  for(let frame=0;frame<240*10;frame++){
   state.sample(frame/10);const leg=state.record.forage.leg;if(seen.has(leg))continue;seen.add(leg);
   const degrees=Math.abs(leg.turnAngle??0)*180/Math.PI;
   if(degrees>=70&&degrees<=90&&leg.duration<3){
    matched++;minSeconds=Math.min(minSeconds,leg.duration);maxSeconds=Math.max(maxSeconds,leg.duration);
    for(const u of [.3,.5,.7]){const p=new T.Vector3(),v=new T.Vector3();sampleReefForageLeg(leg,leg.start+leg.duration*u,p,v);slow=Math.min(slow,v.length()/.5);fast=Math.max(fast,v.length()/.5);}
   }
  }
  state.helper.dispose();
 }
 assert.ok(matched>=3);assert.ok(slow>.4&&fast<.9);t.diagnostic(JSON.stringify({matchedTurns:matched,durationSeconds:[minSeconds,maxSeconds],bodyLengthsPerSecond:[slow,fast]}));
});


test('close platform colonies still get a forward turning exit before a grouper moves',async()=>{
 const {readFileSync}=await import('node:fs');
 const {createReefCameras}=await import('./livingReefCamera.mjs');
 const {REEF_CORAL_SLOTS,coralSlotPlacement,coralSlotDimensions}=await import('./livingReefLedge.mjs');
 const {createReefNetContactSampler}=await import('./livingReefCameraNet.mjs');
 const {swimmerScale}=await import('./livingReefScale.mjs');
 const manifest=JSON.parse(readFileSync(new URL('../../../public/models/reef/manifest.json',import.meta.url)));
 const platform=manifest.environment.platform,cameras=createReefCameras({THREE:T});
 cameras.setPlatformCalibration(platform.frames.portrait);cameras.resize({worldWidth:22,worldDepth:47,aspect:393/852});cameras.setMode('platform');
 const camera=cameras.current,grid=platform.netContactGrid,sampleFloor=createReefNetContactSampler({...grid,corrections:[]});
 const floor=(x,z)=>sampleFloor(T.MathUtils.clamp(x,grid.minX,grid.maxX),T.MathUtils.clamp(z,grid.minZ,grid.maxZ));
 const sites=REEF_CORAL_SLOTS.slice(0,8).map(({type})=>{
  const cardId=manifest.models.flatMap(d=>d.cardIds??[]).filter(id=>id.startsWith(type)).sort().at(-1);
  const entry={cardId,type,stage:Number(cardId.at(-1))||0},options={view:'platform',habitat:true,definitions:manifest.models,floor};
  const [x,y,z]=coralSlotPlacement(entry,options).position,{diameter,height}=coralSlotDimensions(entry,options);
  return {x,y:y-.008,z,id:type,radius:diameter/2,height};
 });
 const entry={species:'fish',cardId:'goliath-grouper',seed:(.6180339*6)%1,coralId:'pillar-coral'};
 const bodyLength=swimmerScale(entry,'platform',22)*2,helper=createReefForage({THREE:T}),record={},position=new T.Vector3(),velocity=new T.Vector3();
 helper.setReefSites({camera,corals:sites,platform:true,floor});let turns=0,old;
 for(let frame=0;frame<180*30;frame++){
  helper.sample(record,entry,{age:frame/30,bodyLength,position,velocity});
  assert.ok(Math.abs(record.forageTurnRate)<1.04,'A close destination cannot force a turn faster than the grouper body can follow');
  const leg=record.forage.leg;
  if(old!==leg&&leg.phase==='turn')turns++;
  if(leg.phase==='travel'){
   const chord=leg.b.clone().sub(leg.a).setY(0).normalize();
   assert.ok(velocity.x*chord.x+velocity.z*chord.z>=0,'Travel starts forward toward its real colony even after a close turn');
  }
  old=leg;
 }
 assert.ok(turns>=4);helper.dispose();cameras.dispose?.();
});


test('territorial residents retain their home coral while grunts remain roaming browsers',()=>{
 assert.equal(reefForageProfile({species:'fish',cardId:'clownfish'}),'clownfish');
 for(const id of ['sargeant-major','sergeant-major','blue-damselfish','cleaner-wrasse'])assert.equal(reefForageProfile({species:'fish',cardId:id}),'territorial');
 assert.equal(reefForageProfile({species:'fish',cardId:'bluestriped-grunt'}),'shoalResident');
 for(const id of ['sargeant-major','blue-damselfish','cleaner-wrasse']){
  const state=make(id,.21);state.entry.coralId='brain';let radius=0,visits=0;
  for(let frame=0;frame<240*30;frame++){
   const {p}=state.sample(frame/30);assert.equal(state.record.forageTerritory,'brain');assert.equal(state.record.forageSite,'brain');
   radius=Math.max(radius,Math.hypot(p.x-1.2,p.z-1.5));visits=state.record.forageVisit;
  }
  assert.ok(radius<.7+.21*4.5,`${id} patrols its local patch (${radius}m)`);assert.ok(visits>5);state.helper.dispose();
 }
});

test('clownfish select their host, duck into its tentacles and emerge without resetting refreshed habitat',()=>{
 const hosts=[{id:'far-host',coralId:'branch',x:-2,y:.1,z:0,radius:.18,height:.18},{id:'home',coralId:'brain',x:1.2,y:.1,z:1.5,radius:.20,height:.20}];
 const state=make('clownfish',.16,{anemones:hosts});state.entry.coralId='brain';const phases=new Set();let sheltered=0,exposed=0,maxRange=0,old;
 for(let frame=0;frame<180*60;frame++){
  const age=frame/60,{p}=state.sample(age),leg=state.record.forage.leg;phases.add(leg.phase);
  assert.equal(state.record.forageTerritory,'home');assert.ok(p.y>.1);
  const range=Math.hypot(p.x-1.2,p.z-1.5);maxRange=Math.max(maxRange,range);
  if(state.record.forageShelter>.6&&p.y<.25&&range<.2)sheltered++;
  if(p.y>.31&&range>.2)exposed++;
  if(old&&old!==leg){
   const a=new T.Vector3(),av=new T.Vector3(),b=new T.Vector3(),bv=new T.Vector3();
   sampleReefForageLeg(old,old.start+old.duration,a,av);sampleReefForageLeg(leg,leg.start,b,bv);
   assert.ok(a.distanceTo(b)<1e-10&&av.distanceTo(bv)<1e-10);
  }
  if(frame===1200){
   const frozen=state.sample(age);state.helper.setReefSites({corals,anemones:hosts.map(h=>({...h})),overhead:true,floor:()=>0});
   assert.deepEqual(state.sample(age),frozen);assert.equal(state.record.forage.leg,leg);
  }
  old=leg;
 }
 assert.ok(phases.has('shelter')&&phases.has('shelter-hold')&&phases.has('emerge'));assert.ok(sheltered>120&&exposed>120);assert.ok(maxRange<.9);
 state.helper.setReefSites({corals,anemones:[hosts[0]],overhead:true,floor:()=>0});state.sample(300);assert.equal(state.record.forageTerritory,'far-host');state.helper.dispose();
});

test('smaller lionfish patrol near the floor with brief watches and visible purposeful movement',()=>{
 const state=make('lionfish',.27),home=new Set();let maxAbove=0,minAbove=Infinity,watchFrames=0,movingFrames=0,maxSpeed=0,maxWatch=0;
 for(let frame=0;frame<180*30;frame++){
  const {p,v}=state.sample(frame/30),r=state.record;home.add(r.forageTerritory);maxAbove=Math.max(maxAbove,p.y);minAbove=Math.min(minAbove,p.y);maxSpeed=Math.max(maxSpeed,v.length()/.27);
  if(r.foragePhase==='watch'){watchFrames++;maxWatch=Math.max(maxWatch,r.forage.leg.duration);}else if(v.length()/.27>.18)movingFrames++;
  assert.equal(r.feedingPitch,0);
 }
 assert.equal(home.size,1);assert.ok(minAbove>.07&&maxAbove<.25,`Lionfish stays just above the bottom (${minAbove}?${maxAbove}m)`);
 assert.ok(maxWatch<=3.4*1.3&&watchFrames>120&&movingFrames>watchFrames);assert.ok(maxSpeed>.4);state.helper.dispose();
});
