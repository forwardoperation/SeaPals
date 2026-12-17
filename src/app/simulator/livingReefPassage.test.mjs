import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReefMotion } from './livingReefMotion.mjs';
import { cruiseSpeed, isPassage, passageLayer, platformLanes, sampleResident, scatterDirection, scatterEnvelope, scatterOffset, scatterProfile } from './livingReefPassage.mjs';
import { swimmerScale } from './livingReefScale.mjs';

test('reef lanes keep predators, apex and filter feeders in separate successive depth bands',()=>{
  const lanes=platformLanes(d=>d*1.1);
  assert.equal(passageLayer({category:'predator'}),'predator');
  assert.equal(passageLayer({category:'apex'}),'apex');
  assert.equal(passageLayer({cardId:'whale-shark',species:'shark'}),'filter');
  assert.equal(passageLayer({category:'filter-feeder',species:'ray'}),'filter');
  for(const [a,b] of [[lanes.predator,lanes.apex],[lanes.apex,lanes.filter]]){
    assert.ok(-a.center[2]+a.depth/2 < -b.center[2]-b.depth/2);
  }
  assert.equal(isPassage({species:'shark',cardId:'great-barracuda'}),false);
  assert.equal(isPassage({species:'whale',cardId:'sperm-whale'}),true);
  assert.ok(swimmerScale({cardId:'lionfish'},'platform',32)<.15);
});
test('a large play makes swimmers diverge, coast back and resume the original route exactly',()=>{
  const alarm={id:'shark',at:3},a=new THREE.Vector3(),v=a.clone(),r={};
  const entry={seed:.37,species:'fish',id:'resident'};
  const sample=clock=>{a.set(0,0,0);v.set(0,0,0);scatterOffset(r,entry,alarm,clock,.32,{platform:true},a,v);};
  sample(3);assert.equal(a.length(),0);sample(3.44);assert.ok(v.length()>1);
  const p=a.clone(),speed=v.clone();sample(3.44001);assert.ok(a.clone().sub(p).multiplyScalar(1e5).distanceTo(speed)<.002);
  sample(4.2);assert.ok(a.length()>1&&a.y>0);sample(15);
  assert.equal(a.length()+v.length(),0);assert.equal(r.scattering,false);
});
test('small fish react sooner and escape considerably faster and farther than large fish',()=>{
  for(const seed of [0,.3,.7,1]){
    const small=scatterProfile(.1,seed),large=scatterProfile(1.56,seed);
    assert.ok(small.delay<large.delay*.6);
    assert.ok(small.dash<large.dash*.75);
    assert.ok(small.distance>large.distance*2.5);
    assert.ok(small.distance/small.dash>large.distance/large.dash*3.5);
    assert.ok(small.returnTime>large.returnTime);
  }
  assert.notEqual(scatterProfile(.3,.2).returnTime,scatterProfile(.3,.8).returnTime);
});
test('scatter holds an open space and returns with continuous position, velocity and acceleration',()=>{
  const p=scatterProfile(.27,.43),end=p.delay+p.dash+p.hold+p.returnTime;
  for(const boundary of [p.delay,p.delay+p.dash,p.delay+p.dash+p.hold,end]){
    const a=scatterEnvelope(p,boundary-.00001),b=scatterEnvelope(p,boundary+.00001);
    assert.ok(Math.abs(a.amount-b.amount)<1e-8);
    assert.ok(Math.abs(a.rate-b.rate)<1e-7);
    assert.ok(Math.abs(a.arcRate-b.arcRate)<1e-7);
  }
  for(const q of [.1,.5,.9]){
    const held=scatterEnvelope(p,p.delay+p.dash+p.hold*q);
    assert.equal(held.amount,1);assert.equal(held.rate,0);assert.equal(held.arc,0);
    const t=p.delay+p.dash+p.hold+p.returnTime*q,a=scatterEnvelope(p,t),b=scatterEnvelope(p,t+.000001);
    assert.ok(Math.abs((b.amount-a.amount)*1e6-a.rate)<.00001);
    assert.ok(Math.abs((b.arc-a.arc)*1e6-a.arcRate)<.00001);
  }
  assert.equal(scatterEnvelope(p,end+1).active,false);
});
test('attack escapes point away from the swimming corridor rather than random directions',()=>{
  const pulse={origin:new THREE.Vector3(0,4,0),direction:new THREE.Vector3(0,0,-1)};
  for(const seed of [.1,.5,.9])for(const side of [-1,1]){
    const position=new THREE.Vector3(side*.6,4,-3),d=scatterDirection(position,pulse,null,seed);
    assert.ok(d.x*side>.98);
    assert.ok(Math.abs(d.z)<.14);
    assert.ok(Math.abs(Math.hypot(d.x,d.y,d.z)-1)<1e-12);
  }
});
test('camera bow wave opens the image at real platform fish depths without fleeing toward the lens',()=>{
  const camera=new THREE.PerspectiveCamera(102.68,.8,.04,200);
  camera.position.set(4.324,.443,-3.811);
  const forward=new THREE.Vector3(.568221,.295710,.767907).normalize();
  camera.lookAt(camera.position.clone().add(forward));camera.updateMatrixWorld();
  const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
  const up=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
  for(const height of [3,5,8])for(const side of [-1,1]){
    const position=camera.position.clone().addScaledVector(forward,10).addScaledVector(right,side);
    position.y=height;
    const d=new THREE.Vector3().copy(scatterDirection(position,{}, {platform:true,camera},.3));
    assert.ok(d.dot(right)*side>.2);
    assert.ok(d.dot(forward)>.1);
    assert.ok(d.dot(up)*position.clone().sub(camera.position).dot(up)>=0);
    assert.ok(position.y+d.y*scatterProfile(.1,.3).distance>1);
  }
});
test('paused samples and repeated attacks preserve the complete preceding escape and its derivative',()=>{
  const record={},entry={id:'tang',species:'fish',seed:.27},habitat={platform:true};
  const first={id:'shark',at:0,origin:new THREE.Vector3(-1,2,0)};
  const second={id:'orca',at:1.6,origin:new THREE.Vector3(1,2,0)};
  const third={id:'ray',at:2.9,origin:new THREE.Vector3(0,2,-1)};
  const position=new THREE.Vector3(),velocity=new THREE.Vector3();
  const sample=(pulse,time)=>{
    position.set(0,2,0);velocity.set(0,0,0);
    scatterOffset(record,entry,pulse,time,.27,habitat,position,velocity);
    return {position:position.clone(),velocity:velocity.clone()};
  };
  sample(first,.2);sample(first,1.5);
  const before=sample(first,1.8),after=sample(second,1.8);
  const profile=scatterProfile(.27,.27),newEnvelope=scatterEnvelope(profile,.2);
  assert.ok(after.position.distanceTo(before.position)<=profile.distance*newEnvelope.amount+1e-10);
  sample(second,2.85);sample(third,3.1);
  assert.equal(record.startle.previous.previous.pulse,first);
  const a=sample(third,3.2),paused=sample(third,3.2),b=sample(third,3.200001);
  assert.deepEqual(paused,a);
  assert.ok(b.position.sub(a.position).multiplyScalar(1e6).distanceTo(a.velocity)<.0001);
  sample(null,20);assert.equal(record.startle,null);assert.equal(record.scattering,false);
  assert.deepEqual(position,new THREE.Vector3(0,2,0));assert.equal(velocity.length(),0);
});
test('startle propagates to instanced schools without changing their population or unpausing them',()=>{
  function sample(run){
    const motion=createReefMotion({THREE,capacity:34});
    const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),34);
    for(let i=0;i<=92;i++){
      motion.update({moving:true,clock:i/60,delta:1/60});
      if(run&&i===15)motion.scatter('whale');
      motion.updateFlocks([{key:'blue-tang-school',seed:.6,profile:'tang',meshes:[mesh],count:34,settled:true,schooling:true}]);
    }
    const matrices=mesh.instanceMatrix.array.slice();motion.update({moving:false,clock:22,delta:7});
    motion.updateFlocks([{key:'blue-tang-school',seed:.6,profile:'tang',meshes:[mesh],count:34,settled:true,schooling:true}]);
    assert.equal(mesh.count,34);assert.deepEqual(matrices,mesh.instanceMatrix.array);
    motion.dispose();mesh.geometry.dispose();mesh.material.dispose();return matrices;
  }
  assert.notDeepEqual(sample(false),sample(true));
});
test('instanced fish clear a corridor faster at small scales with the same starting positions',()=>{
  function school(length,react){
    const count=60,motion=createReefMotion({THREE,capacity:count});
    const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),count);
    motion.resize(16,12);
    const flock={key:'tang',seed:.6,profile:'tang',meshes:[mesh],count,settled:true,schooling:true,
      bodyLength:2,scaleMin:length/2,scaleMax:length/2};
    let previous,speed,radius;
    for(let i=0;i<=84;i++){
      motion.update({moving:true,delta:1/60,clock:i/60});
      if(react&&i===30)motion.scatter('large');
      motion.updateFlocks([flock]);
      if(i<83)continue;
      const pts=Array.from({length:count},(_,k)=>new THREE.Vector3().fromArray(mesh.instanceMatrix.array,k*16+12));
      if(previous){
        speed=pts.reduce((sum,p,j)=>sum+p.distanceTo(previous[j]),0)*60/count;
        radius=pts.reduce((sum,p)=>sum+Math.hypot(p.x,p.z),0)/count;
      }
      previous=pts;
    }
    motion.dispose();mesh.geometry.dispose();mesh.material.dispose();return {speed,radius};
  }
  const calm=school(.18,false),small=school(.18,true),big=school(1.56,true);
  assert.ok(small.speed>big.speed*1.7);
  assert.ok(big.radius>calm.radius+.2&&small.radius>big.radius+.8);
});
test('barracuda watches most of the time, jelly bell rises on contraction, nurse returns to the floor',()=>{
  const h={platform:true,floor:()=>.22,corals:[{x:0,y:.22,z:-1.73,radius:.26,height:.36}]};
  const p=new THREE.Vector3(),v=p.clone(),r={};
  let still=0,pulses=0,top=0,bottom=10;
  for(let i=0;i<1800;i++){
    const t=i/30;
    sampleResident(r,{cardId:'great-barracuda',seed:.47},t,1.6,h,p,v);
    if(v.length()<.05)still++;
    sampleResident(r,{cardId:'box-jellyfish',seed:.47},t,.84,h,p,v);
    if(r.bellPulse>.9){assert.ok(v.y>.07);pulses++;}
    assert.ok(v.length()<.22);
    sampleResident(r,{cardId:'nurse-shark',seed:.47},t,2.55,h,p,v);
    top=Math.max(top,p.y);bottom=Math.min(bottom,p.y);
    assert.ok(p.y>=.22+2.55*.085);
  }
  assert.ok(still>1100&&pulses>120&&top-bottom>.22&&bottom<.50);
});
test('barracudas yield nose-first to a larger swimmer, watch, and resume nearby lurking without a backward return',()=>{
  const habitat={platform:true,floor:()=>0},length=1.62;
  for(const cardId of ['great-barracuda','barracuda-oceanic'])for(const seed of [.1,.3,.5,.7,.9]){
    const record={},entry={id:'resident',cardId,species:'shark',large:true,seed};
    const pulse={id:'white',at:3,length:6,species:'shark',origin:new THREE.Vector3(-2,1,0),direction:new THREE.Vector3(1,0,0)};
    const p=new THREE.Vector3(),v=p.clone();let previous,heading,start,initialForward,watchStart,watchEnd,turn=0,maxTurn=0;
    let yielded=0,watched=0,resumed=0;
    for(let i=0;i<1800;i++){
      const time=i/60;sampleResident(record,entry,time,length,habitat,p,v);
      scatterOffset(record,entry,pulse,time,length,habitat,p,v);
      const angle=Math.atan2(v.x,v.z);
      if(previous){
        assert.ok(previous.distanceTo(p)<.035,'no jump at the watch/resident join');
        const yaw=Math.atan2(Math.sin(angle-heading),Math.cos(angle-heading));
        if(record.scattering){maxTurn=Math.max(maxTurn,Math.abs(yaw)*60);turn+=Math.abs(yaw);}
      }
      if(record.hunting==='yielding'){
        if(!start){start=p.clone();initialForward=v.clone().normalize();}
        assert.ok(v.dot(initialForward)>0,'the entire escape travels forward');yielded++;
      }else if(record.hunting==='watching'){
        watchStart??=p.clone();watchEnd=p.clone();assert.ok(v.length()<.012);watched++;
      }else if(record.hunterStation&&record.hunting==='lurking')resumed++;
      previous=p.clone();heading=angle;
    }
    assert.ok(yielded>170&&watched>250&&resumed>200);
    assert.ok(watchStart.distanceTo(start)>1.8);
    assert.ok(watchStart.distanceTo(watchEnd)<.065);
    assert.ok(maxTurn<1.2&&turn<1.5,'one bounded turn, not a stationary pivot or circle');
  }
});
test('barracuda ignores smaller animals and its own passage; repeated large pulses preserve position and velocity',()=>{
  const record={},entry={id:'resident',cardId:'great-barracuda',species:'shark',seed:.31};
  const habitat={platform:true,floor:()=>0},p=new THREE.Vector3(),v=p.clone(),length=1.62;
  const sample=(time,pulse)=>{sampleResident(record,entry,time,length,habitat,p,v);scatterOffset(record,entry,pulse,time,length,habitat,p,v);return {p:p.clone(),v:v.clone()};};
  sample(1,{id:'small',at:.5,length:1,species:'shark'});assert.equal(record.hunterYield,undefined);
  sample(2,{id:entry.id,at:1.5,length:10,species:'whale'});assert.equal(record.hunterYield,undefined);
  const first={id:'white',at:3,length:6,species:'shark'},second={id:'whale',at:4.5,length:25,species:'whale'};
  sample(3.3,first);const before=sample(4.8,first),after=sample(4.8,second);
  assert.ok(before.p.distanceTo(after.p)<1e-12);assert.ok(before.v.distanceTo(after.v)<1e-12);
  assert.deepEqual(sample(4.8,second),after,'a paused sample is identical');
  const a=sample(5.4,second),b=sample(5.400001,second);
  assert.ok(b.p.sub(a.p).multiplyScalar(1e6).distanceTo(a.v)<.00001);
  const plan=record.hunterYield,join=plan.at+plan.duration+plan.hold;
  const c=sample(join-.000001,second),d=sample(join+.000001,second);
  assert.ok(c.p.distanceTo(d.p)<1e-6);assert.ok(c.v.distanceTo(d.v)<1e-6);
  assert.equal(record.hunterYield,null);assert.equal(record.hunting,'lurking');
});
test('the smallest reef shark displaces the largest barracuda, while barracuda peers do not',()=>{
  const entry={id:'b',cardId:'great-barracuda',species:'shark',seed:.5},habitat={platform:true};
  for(const cardId of ['reef-shark','great-barracuda','barracuda-oceanic']){
    const record={},p=new THREE.Vector3(),v=p.clone();
    sampleResident(record,entry,3,1.685,habitat,p,v);
    scatterOffset(record,entry,{id:'other',at:2.7,length:1.776,species:'shark',cardId},3,1.685,habitat,p,v);
    assert.equal(!!record.hunterYield,cardId==='reef-shark');
  }
});
test('portrait barracuda escapes and nearby watch stations retain the full body inside the view',()=>{
  const camera=new THREE.PerspectiveCamera(102.68,393/852,.04,200);
  camera.position.set(4.324,.443,-3.811);
  camera.lookAt(camera.position.clone().add(new THREE.Vector3(.568221,.295710,.767907)));camera.updateMatrixWorld();
  const habitat={platform:true,camera,floor:()=>0};
  for(const seed of [.1,.3,.5,.7,.9]){
    const record={},entry={id:'resident',cardId:'great-barracuda',species:'shark',seed};
    const pulse={id:'white',at:3,length:6,species:'shark'},p=new THREE.Vector3(),v=p.clone();
    for(let i=0;i<2400;i++){
      const time=i/60;sampleResident(record,entry,time,1.62,habitat,p,v);
      scatterOffset(record,entry,pulse,time,1.62,habitat,p,v);
      for(const sign of [-1,1]){
        const projected=p.clone().addScaledVector(v.clone().normalize(),sign*.81).project(camera);
        assert.ok(Math.abs(projected.x)<.95&&Math.abs(projected.y)<.95&&Math.abs(projected.z)<1);
      }
    }
  }
});
test('only a nearby returning pass displaces the barracuda without a new card play',()=>{
  for(const near of [true,false]){
    const motion=createReefMotion({THREE}),camera=new THREE.PerspectiveCamera(102.68,.46,.15,300);
    camera.position.y=.443;camera.rotation.x=.3;camera.updateMatrixWorld();
    motion.setReefSites({platform:true,camera,floor:()=>.22});
    motion.setRouteProfile({origin:[0,0,0],yaw:0,creatures:platformLanes(d=>d*1.2)});
    const hunter=new THREE.Group(),passing=new THREE.Group();
    const b={cardId:'great-barracuda',species:'shark',seed:.5,large:true,id:'b'};
    const s={cardId:near?'reef-shark':'great-white',species:'shark',seed:.48,large:true,id:'s'};
    const stages=new Set();
    for(let i=0;i<27*30;i++){
      const age=i/30;motion.update({moving:true,clock:age,delta:1/30});
      motion.updateCreature(passing,s,{age,scale:near?.925:3,articulated:true});
      const pose=motion.updateCreature(hunter,b,{age,scale:.81,articulated:true});
      stages.add(pose.hunting);
    }
    assert.equal(stages.has('yielding'),near);assert.equal(stages.has('watching'),near);
    motion.dispose();
  }
});
test('repeated large plays keep the barracuda in the water between the lens and the spur',()=>{
  const camera=new THREE.PerspectiveCamera(102.68,393/852,.15,300);
  camera.position.y=.443;camera.rotation.x=.3;camera.updateMatrixWorld();
  for(const seed of [.1,.5,.7,.94427]){
    const motion=createReefMotion({THREE}),fish=new THREE.Group();
    motion.setReefSites({platform:true,camera,floor:()=>.22});
    const entry={cardId:'great-barracuda',species:'shark',id:'b',seed,large:true};
    let dashCount=0,previous;
    for(let i=0;i<120*30;i++){
      const age=i/30;motion.update({moving:true,clock:age,delta:1/30});
      if(i%360===60)motion.scatter('whale'+i,{length:30,species:'whale',cardId:'blue-whale'});
      const pose=motion.updateCreature(fish,entry,{age,scale:.81,articulated:true});
      if(pose.hunting==='yielding'&&previous!=='yielding')dashCount++;
      previous=pose.hunting;
      assert.ok(-fish.position.z>2.4&&-fish.position.z<7.2);
      assert.ok(Math.abs(fish.position.clone().project(camera).x)<.9);
    }
    assert.equal(dashCount,10);motion.dispose();
  }
});
test('a coasting whale covers less distance while the other animals stay on their own clocks',()=>{
  const entry={id:'blue',species:'whale',cardId:'blue-whale',seed:.32};
  const motion=createReefMotion({THREE}),a=new THREE.Group(),b=new THREE.Group();
  assert.ok(cruiseSpeed({species:'whale'},5.5,2.4)<=1);
  for(let i=0;i<181;i++){
    motion.update({moving:true,delta:1/60,clock:i/60});
    motion.updateCreature(a,entry,{age:i/60,scale:15,gaitGlide:0,settled:true});
    motion.updateCreature(b,entry,{age:i/60,scale:15,gaitGlide:1,settled:true});
  }
  assert.ok(a.position.distanceTo(b.position)>1);motion.dispose();
});
