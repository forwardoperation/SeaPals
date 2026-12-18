import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {placeGroundLife,updateGroundLife,groundTravelProgress,groundFacingYaw,groundHabitatSites,createMorayCrevice,GROUND_SPANS,CRAB_CORAL_FOOTPRINT,groundCrabSpan,measureGroundFootprint} from './livingReefGround.mjs';
import {createReefGroundPose,groundLegIK,CRAB_LEGS} from './livingReefGroundPose.mjs';
import {createReefNetContactSampler} from './livingReefCameraNet.mjs';
import {coralSlotDimensions} from './livingReefLedge.mjs';
globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,{type},data);}};
const floor=(x,z)=>.245+.018*(x-4.8)-.01*(z+3.2);
function setup(cardId='arrow-crab',profile='crab'){
 const camera=new T.PerspectiveCamera(102.68,393/852,.15,300);camera.position.set(4.324,.443,-3.811);camera.lookAt(camera.position.clone().add(new T.Vector3(.568,.296,.767)));camera.updateMatrixWorld();
 const coral={id:'c1',cardId:'brain-coral',x:4.85,y:floor(4.85,-3.05),z:-3.05,radius:.13,height:.09,targetRadius:.13,targetHeight:.09};
 coral.surface=(dx,dz)=>dx*dx+dz*dz<=1?coral.y+coral.height*Math.sqrt(1-dx*dx-dz*dz):null;
 const record={entry:{id:'life1',cardId,seed:.65,coralId:'c1'},groundProfile:profile,arrival:true,group:new T.Group()};
 const options={camera,platform:true,overhead:false,width:5,depth:5,floor,corals:[coral]};placeGroundLife(T,[record],options);return {record,options,coral};
}
test('floor walk-in has host-relative crab scale, terrain contact, stable coral selection and no falling entrance',()=>{
 const {record,options,coral}=setup();let firstVisible=Infinity,previous=null,maxSpeed=0;
 for(let frame=0;frame<2400;frame++){
  const age=frame/60,pose=updateGroundLife(record,age,true),p=record.group.position;
  assert.equal(record.group.scale.x,groundCrabSpan('arrow-crab',coral,{platform:true})/2);
  if(pose.phase==='walking')assert.ok(Math.abs(p.y-floor(p.x,p.z))<1e-10);
  const projected=p.clone().project(options.camera);if(projected.x>-1.05&&projected.x<1.05&&projected.z<1)firstVisible=Math.min(firstVisible,age);
  if(previous)maxSpeed=Math.max(maxSpeed,p.distanceTo(previous)*60);previous=p.clone();
 }
 assert.ok(firstVisible<2.1,`First appearance ${firstVisible}`);assert.ok(maxSpeed<.12,`Walk/climb speed ${maxSpeed}`);
 const scale=record.group.scale.x;options.corals.unshift({...options.corals[0],id:'new',x:4.7});placeGroundLife(T,[record],options);
 assert.equal(record.group.scale.x,scale);assert.equal(record.ground.coral,coral);
});
test('crab finishes on the actual coral surface and freezes mid-stride instead of teleporting',()=>{
 const {record,coral}=setup();updateGroundLife(record,.7,true);updateGroundLife(record,.8,true);
 const p=record.group.position.clone(),q=record.group.quaternion.clone();const paused=updateGroundLife(record,.8,false);
 assert.ok(record.group.position.equals(p)&&record.group.quaternion.equals(q));assert.equal(paused.delta,0);
 let climbed=false;for(let i=49;i<2400;i++){const pose=updateGroundLife(record,i/60,true);climbed||=pose.phase==='climbing';}
 assert.ok(climbed);assert.equal(record.ground.pose.phase,'resting');const pos=record.group.position;
 assert.ok(Math.abs(pos.y-coral.surface((pos.x-coral.x)/coral.radius,(pos.z-coral.z)/coral.radius))<1e-8);
 const initial=pos.clone(),span=record.group.scale.x;
 coral.radius*=1.15;coral.height*=1.15;
 updateGroundLife(record,41,true);
 assert.ok(Math.abs(pos.y-coral.y-1.15*(initial.y-coral.y))<1e-8);
 assert.ok(Math.abs(pos.x-coral.x-1.15*(initial.x-coral.x))<1e-8);
 assert.ok(Math.abs(record.group.scale.x-span*1.15)<1e-12);
});

test('each crab fits its specific supporting coral at all stages and habitat sizes in both views',()=>{
 const types=['pillar-coral','staghorn-coral','elkhorn-coral','clubfinger-coral','lettuce-coral','mustard-hill-coral','brain-coral','boulder-star-coral'];
 for(const view of ['platform','top-down'])for(const habitat of [false,true])for(const type of types)for(const cardId of ['arrow-crab','blue-crab']){
  let previous=0;
  for(const stage of [0,1,2]){
   const dimensions=coralSlotDimensions({type,cardId:type,stage},{view,habitat,width:32,depth:48});
   const span=groundCrabSpan(cardId,{radius:dimensions.diameter/2,targetRadius:dimensions.diameter/2},{platform:view==='platform',footprint:1.8});
   assert.ok(span>=previous-1e-12);assert.ok(span*1.8<=dimensions.diameter*CRAB_CORAL_FOOTPRINT+1e-12);
   previous=span;
  }
 }
 const {record,options,coral}=setup();
 const other={...coral,id:'other',radius:.4,targetRadius:.4};options.corals.unshift(other);placeGroundLife(T,[record],options);
 updateGroundLife(record,Infinity,false);const before=record.group.scale.x,origin=record.ground.origin.clone(),slot=record.ground.coralSlot;
 other.radius*=3;other.targetRadius*=3;options.corals.reverse();placeGroundLife(T,[record],options);updateGroundLife(record,Infinity,false);
 assert.equal(record.ground.coral,coral);assert.equal(record.group.scale.x,before);assert.ok(record.ground.origin.equals(origin));assert.equal(record.ground.coralSlot,slot);
});

test('live coral growth resizes its crab without restarting the route, including paused and zero-radius frames',()=>{
 const {record,coral}=setup('blue-crab');
 const origin=record.ground.origin.clone(),duration=record.ground.duration,slot=record.ground.coralSlot;
 let previous=0;
 for(let i=0;i<=60;i++){
  coral.radius=.13*i/60;updateGroundLife(record,i/60,true);
  const span=record.group.scale.x*2;
  assert.ok(span>=previous&&span*record.ground.footprint<=Math.max(.001,2*coral.radius)*CRAB_CORAL_FOOTPRINT+1e-12);previous=span;
 }
 assert.ok(record.ground.origin.equals(origin));assert.equal(record.ground.duration,duration);assert.equal(record.ground.coralSlot,slot);
 const position=record.group.position.clone(),scale=record.group.scale.x;
 coral.radius*=1.15;updateGroundLife(record,1,false);
 assert.ok(record.group.position.equals(position));assert.ok(Math.abs(record.group.scale.x-scale*1.15)<1e-12);
 for(const cardId of ['arrow-crab','blue-crab'])for(const platform of [false,true]){
  const fallback=GROUND_SPANS[cardId][platform?'platform':'overhead'];
  for(const missing of [null,{}, {radius:NaN},{radius:0,targetRadius:0}])assert.equal(groundCrabSpan(cardId,missing,{platform}),fallback);
  assert.ok(groundCrabSpan(cardId,{targetRadius:.02},{platform})<fallback);
 }
});

test('fitting a tiny coral does not delay the established crab entrance or climb pace',()=>{
 for(const cardId of ['arrow-crab','blue-crab']){
  const {record,options,coral}=setup(cardId);coral.radius=coral.targetRadius=.0225;coral.height=coral.targetHeight=.025;
  record.ground=undefined;placeGroundLife(T,[record],options);
  assert.ok(record.ground.span<.012);
  assert.equal(record.ground.travelSpan,cardId==='arrow-crab'?.12:.13);
  let firstVisible=Infinity;
  for(let i=0;i<180;i++){
   updateGroundLife(record,i/60,true);const p=record.group.position.clone().project(options.camera);
   if(Math.abs(p.x)<1.05&&Math.abs(p.z)<1)firstVisible=Math.min(firstVisible,i/60);
  }
  assert.ok(firstVisible<2.1,`${cardId} entrance delayed to ${firstVisible}s`);
 }
});
test('crabs seek a solid inner branch when the outer shelf has open water',()=>{
 const {record,coral}=setup();
 coral.surface=(x,z)=>Math.hypot(x,z)<.52 ? coral.y+.07 : null;
 updateGroundLife(record,60,true);
 assert.equal(record.ground.pose.phase,'resting');
 assert.ok(Math.abs(record.group.position.y-coral.y-.07)<1e-8);
});
test('paced entrance has continuous velocity at start, cruise and stop',()=>{
 const d=9,h=1e-5,derivative=t=>(groundTravelProgress(t+h,d)-groundTravelProgress(t-h,d))/(2*h);
 assert.equal(groundTravelProgress(0,d),0);assert.equal(groundTravelProgress(d,d),1);
 assert.ok(derivative(0)<1e-7&&derivative(d)<1e-7);
 for(const join of [.8,d-.8])assert.ok(Math.abs(derivative(join-h*3)-derivative(join+h*3))<1e-7);
});
test('moray chooses a lateral coral hideout and raises its head without moving its tail position',()=>{
 const {record,coral}=setup('green-moray-eel','moray');updateGroundLife(record,0,true);const origin=record.group.position.clone();
 for(let i=1;i<601;i++)updateGroundLife(record,i/60,true);
 assert.ok(record.group.position.equals(origin));assert.equal(record.ground.pose.phase,'peeking');assert.ok(record.ground.pose.headRise>0);
 assert.ok(Math.hypot(origin.x-coral.x,origin.z-coral.z)>coral.radius*.7);
});
test('new crabs partition one colony without changing the earlier route, including zero-radius snapshots',()=>{
 const {record,options,coral}=setup();coral.radius=0;record.entry.coralId=undefined;record.entry.seed=.618;
 record.ground=undefined;placeGroundLife(T,[record],options);assert.equal(record.ground.coral,coral);
 const origin=record.ground.origin.clone(),target=record.ground.target.clone();
 const second={entry:{...record.entry,id:'life2',seed:.854},groundProfile:'crab',arrival:true,group:new T.Group()};
 placeGroundLife(T,[record,second],options);
 assert.ok(record.ground.origin.equals(origin)&&record.ground.target.equals(target));
 assert.ok(second.ground.origin.distanceTo(origin)>.10);assert.ok(second.ground.target.distanceTo(target)>.10);
 assert.notEqual(record.ground.coralSlot,second.ground.coralSlot);
  coral.radius=coral.targetRadius;
  for(let i=0;i<2400;i++){updateGroundLife(record,i/60,true);updateGroundLife(second,i/60,true);}
  assert.ok(record.group.position.distanceTo(second.group.position)>.12,'Crabs retain separate stops on the colony');
});
async function model(name){
 const bytes=fs.readFileSync(new URL(`../../../public/models/reef/${name}.glb`,import.meta.url)),n=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+n));
 doc.buffers[0].uri='data:application/octet-stream;base64,'+bytes.subarray(28+n).toString('base64');delete doc.images;delete doc.textures;delete doc.materials;delete doc.samplers;
 for(const mesh of doc.meshes)for(const p of mesh.primitives)delete p.material;
 return (await new GLTFLoader().parseAsync(JSON.stringify(doc),'')).scene;
}

test('owned crab claws and every articulated leg fit the reserved full-mesh footprint on tilted coral',async()=>{
 for(const cardId of ['arrow-crab','blue-crab']){
  const object=await model(cardId),controller=createReefGroundPose({THREE:T,object,profile:'crab',cardId,seed:.37});
  object.updateMatrixWorld(true);object.traverse(m=>{if(m.isSkinnedMesh)m.skeleton.update();});
  const sourceBox=new T.Box3().setFromObject(object),size=sourceBox.getSize(new T.Vector3()),longest=Math.max(size.x,size.y,size.z);
  const visual=new T.Group();visual.add(object);object.scale.multiplyScalar(2/longest);
  const footprint=measureGroundFootprint(T,visual);assert.ok(footprint>1.15);
  const span=groundCrabSpan(cardId,{radius:.065},{platform:true,footprint}),point=new T.Vector3(),bounds=new T.Box3();
  const tilt=new T.Matrix4().makeRotationAxis(new T.Vector3(.7,0,.7).normalize(),.6);
  for(let frame=0;frame<100;frame++){
   controller.update({delta:1/30,moving:true,speedBodyLengths:.35,localVelocity:new T.Vector3(1,0,0),phase:'climbing',footHeight:(x,z)=>.10*Math.sin(x*5+z*3)});
   visual.updateMatrixWorld(true);bounds.makeEmpty();
   visual.traverse(mesh=>{
    if(!mesh.isMesh)return;if(mesh.isSkinnedMesh)mesh.skeleton.update();
    for(let i=0;i<mesh.geometry.attributes.position.count;i++){
     mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).applyMatrix4(tilt).multiplyScalar(span/2);bounds.expandByPoint(point);
    }
   });
   const extent=bounds.getSize(point);
   assert.ok(Math.max(extent.x,extent.z)<=.13*CRAB_CORAL_FOOTPRINT,`${cardId} claws/legs exceed its host-relative footprint`);
  }
  // World scale, position, yaw and parent slope must not contaminate the
  // reusable local measurement when the prepared visual is replaced.
  const factor=measureGroundFootprint(T,visual),parent=new T.Group();parent.add(visual);parent.position.set(4,2,-3);parent.scale.setScalar(.07);parent.rotation.set(.2,.8,.3);
  const transformed=measureGroundFootprint(T,visual);assert.ok(Math.abs(transformed-factor)<1e-6,`${cardId} local footprint ${factor} changed to ${transformed}`);
  controller.dispose();
 }
});
test('actual owned crabs use weighted leg joints, retain their rigid shell and freeze articulation',async()=>{
 for(const cardId of ['arrow-crab','blue-crab']){
  const object=await model(cardId);let original;object.traverse(m=>{if(m.isMesh)original=m.geometry;});let disposed=false;original.addEventListener('dispose',()=>{disposed=true;});
  const controller=createReefGroundPose({THREE:T,object,profile:'crab',cardId,seed:.37});assert.ok(controller);
  let mesh;object.traverse(m=>{if(m.isSkinnedMesh)mesh=m;});assert.ok(mesh);assert.notEqual(mesh.geometry,original);let ownedDisposals=0;mesh.geometry.addEventListener('dispose',()=>ownedDisposals++);
  const weights=mesh.geometry.attributes.skinWeight;for(let i=0;i<weights.count;i++)assert.ok(Math.abs(weights.getX(i)+weights.getY(i)+weights.getZ(i)+weights.getW(i)-1)<1e-6);
  const shell=[];const source=mesh.geometry.attributes.position;for(let i=0;i<source.count;i++)if(Math.abs(source.getX(i))<.10&&source.getY(i)>.20)shell.push(i);
  const p=new T.Vector3();for(let frame=0;frame<180;frame++){
   controller.update({delta:1/60,moving:true,speedBodyLengths:.30,localVelocity:new T.Vector3(1,0,.1),phase:'walking'});object.updateMatrixWorld(true);mesh.skeleton.update();
   for(let i=0;i<source.count;i+=23){mesh.getVertexPosition(i,p);assert.ok(p.toArray().every(Number.isFinite));}
  }
  const before=mesh.skeleton.bones.map(b=>b.quaternion.toArray());controller.update({delta:9,moving:false,speedBodyLengths:2});assert.deepEqual(mesh.skeleton.bones.map(b=>b.quaternion.toArray()),before);
  assert.ok(mesh.skeleton.bones.filter(b=>b.name.includes('_0')&&!b.quaternion.equals(new T.Quaternion())).length>=6);
  let shellDelta=0;for(const i of shell){mesh.getVertexPosition(i,p);shellDelta=Math.max(shellDelta,p.distanceTo(new T.Vector3().fromBufferAttribute(source,i)));}assert.ok(shellDelta<.025,`${cardId} shell ${shellDelta}`);
  controller.dispose();controller.dispose();assert.equal(disposed,false);assert.equal(ownedDisposals,1);
 }
});
test('two-link foot solve preserves authored segment lengths',()=>{
 for(const legs of Object.values(CRAB_LEGS))for(const row of legs){const hip=new T.Vector3(...row[0]),knee=new T.Vector3(...row[1]),foot=new T.Vector3(...row.at(-1)),target=foot.clone().add(new T.Vector3(-.02,.025,.015));const pose=groundLegIK(T,hip,knee,foot,target);
  assert.ok(Math.abs(hip.distanceTo(pose.knee)-hip.distanceTo(knee))<1e-7);assert.ok(Math.abs(pose.knee.distanceTo(pose.foot)-knee.distanceTo(foot))<1e-7);
 }
});

test('actual moray skin lifts the visible head while leaving the concealed tail fixed',async()=>{
 const object=await model('green-moray-eel'),controller=createReefGroundPose({THREE:T,object,profile:'moray',cardId:'green-moray-eel'});assert.ok(controller);
 let mesh;object.traverse(m=>{if(m.isSkinnedMesh)mesh=m;});const source=mesh.geometry.attributes.position,p=new T.Vector3();
 for(let f=0;f<180;f++)controller.update({delta:1/60,moving:true,headRise:.22,phase:'peeking'});
 object.updateMatrixWorld(true);mesh.skeleton.update();let headLift=0,headCount=0,tailMove=0;
 for(let i=0;i<source.count;i++){mesh.getVertexPosition(i,p);assert.ok(p.toArray().every(Number.isFinite));if(source.getZ(i)<-.42){headLift+=p.y-source.getY(i);headCount++;}if(source.getZ(i)>.43)tailMove=Math.max(tailMove,p.distanceTo(new T.Vector3().fromBufferAttribute(source,i)));}
 assert.ok(headLift/headCount>.09);assert.ok(tailMove<1e-6);controller.dispose();
});

test('owned crawling animals lead with the actual -Z head; crabs walk sideways even on the coral slope',()=>{
 const species=[['arrow-crab','crab'],['blue-crab','crab'],['cleaner-shrimp','shrimp'],['mantis-shrimp','shrimp'],['nudibranch','nudibranch'],['giant-triton','snail'],['frogfish','frogfish'],['flounder','flounder'],['octopus','octopus']];
 for(const [cardId,profile] of species)for(const seed of [.21,.79]){
  const {record,options}=setup(cardId,profile);record.entry.seed=seed;record.ground=undefined;placeGroundLife(T,[record],options);
  let walked=0,climbed=0;
  for(let f=0;f<2100;f++){
   const pose=updateGroundLife(record,f/60,true),v=pose.localVelocity;
   if(v.length()<2e-5)continue;
   if(pose.phase==='walking')walked++;
   if(pose.phase==='climbing')climbed++;
   if(profile==='crab')assert.ok(Math.abs(v.z)<1e-8&&Math.abs(v.x)>0,`${cardId} must travel sideways: ${v.toArray()}`);
   else assert.ok(v.z<0&&Math.abs(v.x)<1e-8,`${cardId} must lead with its native -Z head: ${v.toArray()}`);
  }
  assert.ok(walked>60);if(profile==='crab')assert.ok(climbed>30);
 }
 // Reversing which side does the stepping must not turn a crab through 180°.
 const a=groundFacingYaw('crab',new T.Vector3(1,0,0),0),b=groundFacingYaw('crab',new T.Vector3(-1,0,0),a);
 assert.ok(Math.abs(Math.atan2(Math.sin(b-a),Math.cos(b-a)))<1e-10);
});

test('actual moray lower jaw breathes at its cheek hinge while the skull remains rigid',async()=>{
 const object=await model('green-moray-eel'),controller=createReefGroundPose({THREE:T,object,profile:'moray',cardId:'green-moray-eel',seed:0});
 let mesh;object.traverse(m=>{if(m.isSkinnedMesh)mesh=m;});const source=mesh.geometry.attributes.position,skinIndex=mesh.geometry.attributes.skinIndex,skinWeight=mesh.geometry.attributes.skinWeight;
 const pick=(predicate)=>{let result=-1;for(let i=0;i<source.count;i++)if(predicate(i)){result=i;break;}assert.ok(result>=0);return result;};
 const jaw=pick(i=>source.getZ(i)<-.475&&source.getY(i)<.052&&skinIndex.getX(i)===8&&skinWeight.getX(i)>.999);
 const skull=pick(i=>source.getZ(i)<-.435&&source.getY(i)>.10&&skinIndex.getX(i)===7&&skinWeight.getX(i)>.999);
 const head=mesh.skeleton.bones[7],hinge=mesh.skeleton.bones[8].position.clone(),p=new T.Vector3(),inverse=new T.Matrix4();
 let minGap=Infinity,maxGap=-Infinity,minAngle=Infinity,maxAngle=-Infinity,previousAngle=null,maxStep=0,referenceSkull=null,radius=null;
 for(let frame=0;frame<720;frame++){
  controller.update({delta:1/60,moving:true,headRise:.12,phase:'peeking'});object.updateMatrixWorld(true);mesh.skeleton.update();inverse.copy(head.matrixWorld).invert().multiply(mesh.matrixWorld);
  mesh.getVertexPosition(skull,p).applyMatrix4(inverse);referenceSkull??=p.clone();assert.ok(p.distanceTo(referenceSkull)<1e-6,'Skull/eyes must not follow the jaw');
  mesh.getVertexPosition(jaw,p).applyMatrix4(inverse);radius??=p.distanceTo(hinge);assert.ok(Math.abs(p.distanceTo(hinge)-radius)<1e-6,'The mandible rotates around a fixed anatomical hinge');
  minGap=Math.min(minGap,p.y);maxGap=Math.max(maxGap,p.y);
  const angle=controller.stats.jawAngle;minAngle=Math.min(minAngle,angle);maxAngle=Math.max(maxAngle,angle);if(previousAngle!==null)maxStep=Math.max(maxStep,Math.abs(angle-previousAngle));previousAngle=angle;
 }
 assert.ok(maxGap-minGap>.014,`Visible mouth excursion ${maxGap-minGap}`);assert.ok(minAngle<-.12&&maxAngle>.095);assert.ok(maxStep<.004,'Breathing should have no snapping or cycle seam');
 const frozen=mesh.skeleton.bones.map(b=>b.quaternion.toArray()),stats={...controller.stats};controller.update({delta:30,moving:false,headRise:.30});assert.deepEqual(mesh.skeleton.bones.map(b=>b.quaternion.toArray()),frozen);assert.deepEqual(controller.stats,stats);
 controller.dispose();
});

test('duplicate morays receive separate stable crevices even with identical card seeds',()=>{
 const {record,options}=setup('green-moray-eel','moray');
 let serial=0;const duplicate=()=>({entry:{...record.entry,id:'moray-'+serial++},groundProfile:'moray',arrival:true,group:new T.Group()});
 const second=duplicate(),third=duplicate();placeGroundLife(T,[record,second,third],options);
 for(const r of [record,second,third])updateGroundLife(r,5,true);
 const positions=[record,second,third].map(r=>r.ground.crevice.position.clone());
 for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)assert.ok(positions[i].distanceTo(positions[j])>.17,'Each occupied mouth has physical separation');
 assert.deepEqual([record,second,third].map(r=>r.ground.moraySlot),[0,1,2]);
 const later=duplicate();placeGroundLife(T,[third,record,second,later],options);
 for(let i=0;i<3;i++)assert.ok([record,second,third][i].ground.crevice.position.equals(positions[i]),'Adding/reordering animals must not move existing hideouts');
 assert.equal(later.ground.moraySlot,3);
 const replacement=duplicate();placeGroundLife(T,[record,third,later,replacement],options);assert.equal(replacement.ground.moraySlot,1,'Only a vacated slot can be reused');
});

test('moray crevice has a recessed shaded throat, follows its own site and releases only owned resources',()=>{
 const {record}=setup('green-moray-eel','moray');updateGroundLife(record,5,true);
 const scene=new T.Group(),helper=createMorayCrevice({THREE:T,scene});helper.update(record);
 assert.equal(helper.object.parent,scene);assert.ok(helper.object.visible);assert.ok(helper.object.position.equals(record.ground.crevice.position));
 const mesh=helper.object.children[0];mesh.geometry.computeBoundingBox();assert.ok(mesh.geometry.boundingBox.max.z-mesh.geometry.boundingBox.min.z>.17);assert.ok(mesh.geometry.boundingBox.min.y<.002,'Lower lip meets the ground');assert.ok(mesh.geometry.boundingBox.max.y<.05,'The crevice must not become a freestanding arch');
 const colors=mesh.geometry.attributes.color;assert.ok(colors.getZ(0)>colors.getZ(colors.count-1)*20,'Interior darkens with actual depth');assert.equal(colors.getW(0),0);assert.equal(colors.getW(colors.count-1),1);
 helper.object.updateMatrixWorld(true);const rim=new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,0).applyMatrix4(helper.object.matrixWorld);assert.ok(Math.abs(rim.y-floor(rim.x,rim.z)-record.ground.span*.001)<1e-7,'The outside edge follows the real sloped floor');
 const frozen=helper.object.position.clone();updateGroundLife(record,5,false);helper.update(record);assert.ok(helper.object.position.equals(frozen));
 let geometryDisposals=0,materialDisposals=0;mesh.geometry.addEventListener('dispose',()=>geometryDisposals++);mesh.material.addEventListener('dispose',()=>materialDisposals++);
 helper.dispose();helper.dispose();assert.equal(helper.object.parent,null);assert.equal(geometryDisposals,1);assert.equal(materialDisposals,1);
});

test('anemone habitat accessor reports live measured world bounds and removes stale entries',()=>{
 const {record}=setup('sea-anemone','anemone');const parent=new T.Group();parent.position.set(1,.5,2);parent.add(record.group);
 const model=new T.Mesh(new T.BoxGeometry(2,1,1),new T.MeshBasicMaterial());model.position.y=.5;record.group.add(model);updateGroundLife(record,Infinity,false);
 const sites=[],result=groundHabitatSites([record],{out:sites});assert.equal(result,sites);assert.equal(sites.length,1);
 const measured=new T.Box3().setFromObject(record.group),center=measured.getCenter(new T.Vector3()),size=measured.getSize(new T.Vector3());
 assert.equal(sites[0].id,record.entry.id);assert.equal(sites[0].coralId,'c1');assert.equal(sites[0].x,center.x);assert.equal(sites[0].y,measured.min.y);assert.equal(sites[0].radius,Math.max(size.x,size.z)/2);assert.equal(sites[0].height,size.y);
 const item=sites[0],oldX=item.x;parent.position.x+=.3;groundHabitatSites([record],{out:sites});assert.equal(sites[0],item);assert.ok(Math.abs(sites[0].x-oldX-.3)<1e-9);
 record.group.visible=false;groundHabitatSites([record],{out:sites});assert.equal(sites.length,0);model.geometry.dispose();model.material.dispose();
});

test('triton and flounder retain their enlarged measured spans as neighbours and colonies change',()=>{
 for(const [id,profile,span] of [['giant-triton','snail',.18],['flounder','flounder',.22]]){
  const {record,options}=setup(id,profile);updateGroundLife(record,1,true);assert.equal(record.group.scale.x*2,span);
  options.corals[0].radius*=2;options.corals.push({...options.corals[0],id:'other'});placeGroundLife(T,[record],options);updateGroundLife(record,2,true);assert.equal(record.group.scale.x*2,span);
 }
});

test('actual platform terrain keeps morays on opposite sides and residents on visible mid-distance sand',async()=>{
 const metadata=JSON.parse(fs.readFileSync(new URL('../../../public/models/reef/platform-bake.json',import.meta.url))),frame=metadata.frames.portrait.camera,grid=metadata.netContactGrid;
 const sampler=createReefNetContactSampler({...grid,corrections:[]}),floor=(x,z)=>sampler(T.MathUtils.clamp(x,grid.minX,grid.maxX),T.MathUtils.clamp(z,grid.minZ,grid.maxZ));
 const camera=new T.PerspectiveCamera(frame.verticalFovDeg,393/852,frame.near,frame.far);camera.position.fromArray(frame.position);camera.up.fromArray(frame.up);camera.lookAt(camera.position.clone().add(new T.Vector3(...frame.forward)));camera.updateMatrixWorld();
 const colonies=[[4.81803,-3.42693,.0395],[5.47556,-2.6407,.1208],[5.90408,-.89187,.2459],[5.18122,-3.22208,.0847],[4.59037,-3.34137,.0361],[4.93472,-2.88838,.0806],[5.13479,-.90662,.1814],[4.63807,-2.97232,.0579]].map(([x,z,radius],i)=>({id:'colony'+i,x,y:floor(x,z),z,radius,height:.15}));
 const species=[['anemone','anemone'],['green-moray-eel','moray'],['green-moray-eel','moray'],['giant-triton','snail'],['flounder','flounder']];
 const records=species.map(([cardId,groundProfile],i)=>({entry:{id:'resident'+i,cardId,seed:.65,coralId:'colony'+i},groundProfile,arrival:true,group:new T.Group()}));
 const options={camera,platform:true,floor,corals:colonies,width:5,depth:5};placeGroundLife(T,records,options);
 for(const r of records){updateGroundLife(r,Infinity,false);const d=r.ground.residentDistance;
  if(['snail','flounder'].includes(r.groundProfile))assert.ok(d>=.64&&d<.96,'Foreground residents must show their broad surface');
  else assert.ok(d>=1.05&&d<=1.8);}
 assert.ok(records[1].ground.crevice.position.clone().project(camera).x<-.25);assert.ok(records[2].ground.crevice.position.clone().project(camera).x>.25,'Opposite coral assignments must not put both morays on the same screen side');
 for(const r of records.filter(r=>r.groundProfile==='moray')){
  const object=await model('green-moray-eel'),controller=createReefGroundPose({THREE:T,object,profile:'moray',cardId:'green-moray-eel'});controller.update({moving:false,headRise:.269});object.updateMatrixWorld(true);let mesh;object.traverse(m=>{if(m.isSkinnedMesh)mesh=m;});mesh.skeleton.update();
  const p=new T.Vector3();for(let i=0;i<mesh.geometry.attributes.position.count;i++){if(mesh.geometry.attributes.position.getZ(i)>-.30)continue;mesh.getVertexPosition(i,p).multiplyScalar(r.ground.span).applyQuaternion(r.group.quaternion).add(r.group.position).project(camera);assert.ok(Math.abs(p.x)<.85&&Math.abs(p.y)<.85,'The entire actual moray head remains in frame');}controller.dispose();
 }
 for(const r of [records[0],records[3],records[4]]){
  const p=r.group.position;for(const c of colonies)assert.ok(Math.hypot(p.x-c.x,p.z-c.z)>c.radius+r.ground.span*.55,'Open sand must clear the played coral footprint');
  for(const t of [.3,.5,.7,.85,.94]){const x=camera.position.x+(p.x-camera.position.x)*t,z=camera.position.z+(p.z-camera.position.z)*t,lineY=camera.position.y+(p.y+.012-camera.position.y)*t;assert.ok(floor(x,z)<lineY-.004,'The floor must not occlude the resident');}
 }
 assert.ok(Math.abs(records[0].ground.span*.8894619345664978-.13)<.001,'The anemone crown accommodates a .09m clownfish');
 const old=records.map(r=>(r.ground.crevice?.position??r.ground.target).clone());options.corals.reverse();placeGroundLife(T,[...records].reverse(),options);records.forEach((r,i)=>assert.ok((r.ground.crevice?.position??r.ground.target).equals(old[i])));
});
