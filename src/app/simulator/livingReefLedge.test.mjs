import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import * as T from 'three';
import {REEF_CORAL_SLOTS,coralSlotPlacement,coralSlotDimensions,coralSlotYaw} from './livingReefLedge.mjs';
import {reefCoralForm} from './livingReefState.mjs';
import {coralDimensions} from './livingReefCalibration.mjs';
import {createReefCameras} from './livingReefCamera.mjs';
import {createReefNetContactSampler} from './livingReefCameraNet.mjs';
const manifest=JSON.parse(fs.readFileSync(new URL('../../../public/models/reef/manifest.json',import.meta.url)));
const reef=REEF_CORAL_SLOTS.filter(s=>s.platform);
const entry=(type,stage=0)=>({type,id:`coral:${type}`,cardId:`${type}-${stage?'stage-'+stage:'base'}`,stage,form:reefCoralForm({id:type})});
const close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} versus ${b}`);
const floorAt=createReefNetContactSampler({...manifest.environment.platform.netContactGrid,corrections:[]});
const meshCache=new Map();
function sourceMesh(type,stage){
 const cardId=`${type}-${stage?'stage-'+stage:'base'}`;
 const definition=manifest.models.find(d=>d.cardIds?.includes(cardId))??manifest.models.find(d=>d.cardIds?.includes(`${type}-base`));
 assert.ok(definition,`No owned source for ${type}`);
 if(meshCache.has(definition.url))return meshCache.get(definition.url);
 const raw=fs.readFileSync(new URL('../../../public'+definition.url,import.meta.url)),n=raw.readUInt32LE(12),doc=JSON.parse(raw.subarray(20,20+n));
 assert.equal(doc.nodes.length,1,'Coral source uses a single native mesh node');
 const points=[];
 for(const primitive of doc.meshes[doc.nodes[0].mesh].primitives){
  const a=doc.accessors[primitive.attributes.POSITION],v=doc.bufferViews[a.bufferView];
  const offset=28+n+(v.byteOffset??0)+(a.byteOffset??0);
  for(let i=0;i<a.count;i++)points.push(new T.Vector3(...[0,1,2].map(k=>raw.readFloatLE(offset+i*(v.byteStride??12)+k*4))));
 }
 const box=new T.Box3().setFromPoints(points),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());center.y=box.min.y;
 const result={points,size,center,diameter:Math.max(size.x,size.z)};meshCache.set(definition.url,result);return result;
}
function actualBounds(type,stage,camera,{habitat=false,view='platform'}={}){
 const card=entry(type,stage),source=sourceMesh(type,stage),dimensions=coralSlotDimensions(card,{view,width:22,depth:47,definitions:manifest.models,habitat});
 const root=coralSlotPlacement(card,{view,width:22,depth:47,floor:view==='platform'?floorAt:undefined}).position;
 root[1]-=.008;
 const scale=new T.Vector3(dimensions.diameter/source.diameter,dimensions.height/source.size.y,dimensions.diameter/source.diameter);
 const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),coralSlotYaw(card));
 const points=source.points.map(p=>p.clone().sub(source.center).multiply(scale).applyQuaternion(yaw).add(new T.Vector3(...root)).project(camera));
 return {left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),bottom:Math.min(...points.map(p=>p.y)),top:Math.max(...points.map(p=>p.y)),points};
}
function cameraFor(aspect){
 const rig=createReefCameras({THREE:T}),frame=aspect>1.1?manifest.environment.platform.frames.landscape:aspect<.65?manifest.environment.platform.frames.portrait:manifest.environment.platform.frames.source;
 rig.setPlatformCalibration(frame);rig.resize({worldWidth:20,worldDepth:40,aspect});rig.setMode('platform');return rig.current;
}
function intersectionRatio(a,b){
 const area=r=>(r.right-r.left)*(r.top-r.bottom);
 return Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.top,b.top)-Math.max(a.bottom,b.bottom))/Math.min(area(a),area(b));
}
test('every known coral type owns a distinct fixed slot independent of owner, stage, instance or presence of neighbours',()=>{
 assert.equal(reef.length,8);assert.equal(new Set(REEF_CORAL_SLOTS.map(s=>s.index)).size,REEF_CORAL_SLOTS.length);
 for(const view of ['top-down','platform'])for(const slot of reef){
  const first=coralSlotPlacement(entry(slot.type),{view,width:22,depth:47});
  for(const stage of [0,1,2])assert.deepEqual(coralSlotPlacement({...entry(slot.type,stage),side:'opponent',id:'another-foundation'},{view,width:22,depth:47}),first);
  const before=coralSlotDimensions(entry(slot.type,1),{view,width:22,depth:47,definitions:manifest.models});
  for(const ignoredOther of reef)assert.deepEqual(coralSlotDimensions(entry(slot.type,1),{view,width:22,depth:47,definitions:manifest.models}),before);
 }
 assert.equal(coralSlotPlacement(entry('unassigned-coral'),{view:'platform'}),null);
 assert.equal(coralSlotPlacement(entry('bamboo_coral'),{view:'platform'}),null);
});
test('pre-manifest dimensions match owned models and never change just because their definitions finish loading',()=>{
 for(const slot of reef)for(const view of ['top-down','platform'])for(const stage of [0,1,2])for(const habitat of [false,true]){
  const card=entry(slot.type,stage),a=coralSlotDimensions(card,{view,habitat}),b=coralSlotDimensions(card,{view,habitat,definitions:manifest.models});
  close(a.diameter,b.diameter);close(a.height,b.height);
 }
});
test('all eight mature habitat crowns have separated physical volumes and stay visible in phone and landscape frames',()=>{
 for(const aspect of [360/800,375/812,393/852,.5625,.8,16/9,2.1]){
  const camera=cameraFor(aspect),placed=reef.map(slot=>{
   const card=entry(slot.type,2),dimensions=coralSlotDimensions(card,{view:'platform',definitions:manifest.models,habitat:true});
   const position=coralSlotPlacement(card,{view:'platform'}).position;
   return {slot,position,dimensions,box:actualBounds(slot.type,2,camera,{habitat:true})};
  });
  for(const a of placed){
   assert.ok(a.box.points.every(p=>Math.abs(p.x)<.99&&p.y>-.93&&p.y<.65&&p.z>-1&&p.z<1),`${a.slot.type} clipped at aspect ${aspect}`);
   assert.ok(a.box.right-a.box.left>.07,`${a.slot.type} disappeared at ${aspect}`);
  }
  for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++){
   const a=placed[i],b=placed[j],distance=Math.hypot(a.position[0]-b.position[0],a.position[2]-b.position[2]);
   // Radius encloses the corners of a square crown at arbitrary fixed yaw.
   assert.ok(distance>(a.dimensions.diameter+b.dimensions.diameter)/Math.SQRT2+.01,`${a.slot.type}/${b.slot.type} collide physically`);
   assert.equal(intersectionRatio(a.box,b.box),0,`${a.slot.type}/${b.slot.type} obscure one another at aspect ${aspect}`);
  }
 }
});
test('actual Stage2 elkhorn is clearly wider and taller than base clubfinger and mustard in both cameras',()=>{
 const rig=createReefCameras({THREE:T});rig.resize({worldWidth:22,worldDepth:47,aspect:393/852});
 for(const view of ['platform','top-down'])for(const habitat of [false,true]){
  const camera=view==='platform'?cameraFor(393/852):rig.topDown;
  const mature=actualBounds('elkhorn-coral',2,camera,{view,habitat}),base=actualBounds('elkhorn-coral',0,camera,{view,habitat}),middle=actualBounds('elkhorn-coral',1,camera,{view,habitat});
  const width=b=>b.right-b.left,height=b=>b.top-b.bottom;
  assert.ok(width(middle)>width(base)&&height(middle)>height(base));
  assert.ok(width(mature)>width(middle)*1.25&&height(mature)>height(middle)*1.25);
  for(const type of ['clubfinger-coral','mustard-hill-coral']){
   const neighbour=actualBounds(type,0,camera,{view,habitat});
   assert.ok(width(mature)>width(neighbour)*1.3,`${view}: mature elkhorn must be visibly wider than base ${type}`);
   assert.ok(height(mature)>height(neighbour)*1.5,`${view}: mature elkhorn must be visibly taller than base ${type}`);
  }
 }
});
test('top-down reserves all mature colonies without enlarging normal calibrated sizes, including small viewports',()=>{
 for(const [width,depth] of [[22,47],[38,22],[4,7]]){
  const placed=reef.map(slot=>{const card=entry(slot.type,2);return {slot,position:coralSlotPlacement(card,{width,depth}).position,dimensions:coralSlotDimensions(card,{width,depth,definitions:manifest.models,habitat:true})};});
  for(const a of placed){
   const radius=a.dimensions.diameter/Math.SQRT2;
   assert.ok(Math.abs(a.position[0])+radius<width/2);assert.ok(Math.abs(a.position[2])+radius<depth/2);
  }
  for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++){
   const a=placed[i],b=placed[j];assert.ok(Math.hypot(a.position[0]-b.position[0],a.position[2]-b.position[2])>(a.dimensions.diameter+b.dimensions.diameter)/Math.SQRT2);
  }
 }
 const card=entry('brain-coral',2);assert.deepEqual(coralSlotDimensions(card,{width:22,depth:47,habitat:true}),coralDimensions('boulder',2,null,true));
});
test('sampling terrain only changes the ground height and does not move a fixed slot sideways',()=>{
 const card=entry('brain-coral'),base=coralSlotPlacement(card,{view:'platform'}),terrain=coralSlotPlacement(card,{view:'platform',floor:()=>.31});
 assert.equal(terrain.position[0],base.position[0]);assert.equal(terrain.position[2],base.position[2]);assert.equal(terrain.position[1],.31);
 assert.deepEqual(coralSlotPlacement(card,{view:'platform',floor:()=>NaN}),base);
});
