// Foreground contacts sampled on the actual Moorea limestone mesh. The site
// normals are in the same Y-up frame as the depth-checked coral contacts.
const shelf = [
  [4.90562,.24691,-3.23731,-.214,.971,-.102],
  [4.63807,.24607,-2.97232,-.206,.957,.206],
  [4.72617,.24575,-3.32238,-.123,.986,-.116],
  [4.53486,.22467,-3.05724,-.127,.975,-.181],
  [5.18122,.26087,-3.22208,-.096,.994,-.041],
  [4.59037,.22662,-3.34137,.172,.968,.183],
  [4.73954,.24877,-3.53812,-.275,.904,.327],
  [4.93472,.23833,-2.88838,-.374,.926,-.052],
  [4.63086,.21950,-3.47039,-.091,.992,-.083],
  [5.13936,.24568,-3.08915,-.065,.915,-.399],
  [4.54001,.22838,-3.21254,-.066,.946,-.317],
  [4.81803,.25493,-3.42693,-.371,.926,.064],
  [4.79739,.24657,-2.84209,.028,.973,-.228],
  [4.95376,.27461,-3.41467,-.087,.939,.332],
  [4.78271,.24499,-3.19209,.110,.991,-.072],
];
const movingProfiles = new Set(['crab','shrimp','octopus','flounder','moray','snail','nudibranch','frogfish']);
const gait = {
  anemone: 'float tip=smoothstep(.37,.96,p.y); transformed.x+=tip*(.036*sin(t+p.z*5.)+.022*sin(.62*t+p.x*4.)); transformed.z+=tip*.027*cos(.88*t+p.x*6.);',
  octopus: 'float arm=smoothstep(.10,.49,r); float curl=sin(1.3*t-r*12.+angle*3.); transformed.y+=arm*.027*(.5+.5*curl); transformed.xz+=arm*.024*vec2(curl,sin(t+angle*5.));',
  crab: 'float leg=smoothstep(.2,.4,r)*(1.-smoothstep(.06,.24,p.y)); float lift=sin(t*4.+angle*4.); transformed.y+=leg*.017*max(0.,lift); transformed.z+=leg*.014*cos(t*4.+angle*4.);',
  shrimp: 'float feeler=smoothstep(.2,.46,-p.z)+smoothstep(.23,.46,p.y); transformed.x+=.015*feeler*sin(2.3*t+6.*p.z); transformed.y+=.006*smoothstep(.2,.36,r)*(1.+sin(t*4.+p.z*13.));',
  nudibranch: 'transformed.x+=.022*smoothstep(.11,.36,p.y)*sin(t+p.z*6.); transformed.y+=.005*p.y*sin(t*1.8+p.z*14.);',
  flounder: 'transformed.y+=.016*smoothstep(.105,.25,abs(p.x))*(1.+sin(t*2.1-16.*p.z));',
  moray: 'transformed.x+=.041*smoothstep(-.46,.41,p.z)*sin(t*1.27-p.z*9.); transformed.y+=.023*(1.-smoothstep(-.48,-.24,p.z))*(1.+sin(.59*t));',
  snail: 'transformed.x+=.009*(1.-smoothstep(-.47,-.29,p.z))*sin(t*1.8+p.x*11.);',
  star: 'transformed.y+=.006*smoothstep(.32,.5,r)*(1.+sin(.62*t+angle*4.));',
  frogfish: 'transformed.y+=.007*smoothstep(.2,.52,p.y)*sin(2.1*t);',
};

// These meshes use their prepared, unit-length local coordinates. Only the
// flexible regions move. The shell, urchin test and contact point stay planted.
export function groundStroke(material,profile,seed,time) {
  const stroke=gait[profile];
  if(!stroke)return;
  const previous=material.onBeforeCompile, cacheKey=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,...args){
    previous.call(this,shader,...args);
    shader.uniforms.reefGroundTime=time;
    shader.uniforms.reefGroundPhase={value:seed*6.283185};
    shader.vertexShader='uniform float reefGroundTime,reefGroundPhase;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      {
        vec3 p=position;
        float t=reefGroundTime+reefGroundPhase;
        float r=length(p.xz),angle=atan(p.z,p.x+.00001);
        ${stroke}
      }`);
  };
  material.customProgramCacheKey=()=>cacheKey+'|reef-ground-'+profile;
}

export {createReefGroundPose} from './livingReefGroundPose.mjs';
export {createMorayCrevice} from './livingReefGroundCrevice.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=t=>{t=clamp(t,0,1);return t*t*t*(10+t*(-15+6*t));};
const finite=(v,f=0)=>Number.isFinite(v)?v:f;
const wrapAngle=a=>Math.atan2(Math.sin(a),Math.cos(a));

// Prepared animal heads face native -Z. Walking crabs propel themselves along
// +/-X; the other crawlers advance head-first. Pick the crab orientation
// closest to its prior heading so a side change never causes a half-turn.
export function groundFacingYaw(profile,velocity,previous=0,frontYaw=0){
 if(Math.hypot(velocity.x,velocity.z)<1e-8)return previous;
 const forward=Math.atan2(-velocity.x,-velocity.z)-frontYaw;
 if(profile!=='crab')return forward;
 const a=forward+Math.PI/2,b=forward-Math.PI/2;
 return Math.abs(wrapAngle(a-previous))<=Math.abs(wrapAngle(b-previous))?a:b;
}
// Display spans for unhosted animals. Crabs use their actual supporting
// colony below; other animals retain their independent species scale.
export const GROUND_SPANS={
 'tripod-fish':{platform:.24,overhead:.68},'giant-isopod':{platform:.19,overhead:.53},
 'brittlestar':{platform:.16,overhead:.48},'giant-tube-worm':{platform:.36,overhead:1.55},
 'yeti-crab':{platform:.13,overhead:.40},
 'arrow-crab':{platform:.065,overhead:.14},'blue-crab':{platform:.070,overhead:.14},
 'green-moray-eel':{platform:.78,overhead:1.25},'cleaner-shrimp':{platform:.050,overhead:.12},
 'mantis-shrimp':{platform:.075,overhead:.24},'octopus':{platform:.14,overhead:.70},
 'flounder':{platform:.22,overhead:.60},'giant-triton':{platform:.18,overhead:.45},
 // Authored anemone diameter/height is .88946; this span gives a .13m crown.
 'anemone':{platform:.1462,overhead:.36},
 'frogfish':{platform:.065,overhead:.25},
};
export const CRAB_CORAL_FOOTPRINT=.38;
// Keep the established walk-in pace independent of this visual size change.
// Otherwise a small crown's correctly sized crab would arrive ten times later.
const crabTravelSpans={'arrow-crab':{platform:.12,overhead:.24},'blue-crab':{platform:.13,overhead:.22}};

/** A conservative diameter of the entire normalized animal, including claws,
 * feet and body height. The 3D diagonal remains safe as a crab yaws or tilts
 * onto a coral shoulder; the margin reserves its planted-leg articulation.
 * Measure once per authored visual, never once per animation frame.
 */
export function measureGroundFootprint(T,visual){
 if(!visual)return 1.8;
 visual.updateWorldMatrix(true,false);visual.updateMatrixWorld(true);
 const inverse=new T.Matrix4().copy(visual.matrixWorld).invert(),transform=new T.Matrix4(),point=new T.Vector3(),box=new T.Box3();
 visual.traverse(mesh=>{
  if(!mesh.isMesh||!mesh.geometry?.attributes.position)return;
  if(mesh.isSkinnedMesh)mesh.skeleton.update();
  transform.multiplyMatrices(inverse,mesh.matrixWorld);
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
   mesh.getVertexPosition(i,point).applyMatrix4(transform);box.expandByPoint(point);
  }
 });
 if(box.isEmpty())return 1.8;
 const size=box.getSize(point),longest=Math.max(size.x,size.y,size.z);
 return longest>1e-6?Math.hypot(size.x,size.y,size.z)/longest*1.15:1.8;
}

/** World span of a crab on its own coral, in either camera view. A newly
 * growing colony may legitimately have radius zero: use a near-zero crab,
 * not its mature target size. Target dimensions only plan the walk-in or
 * stand in for an unavailable live measurement. No neighbour affects size.
 */
export function groundCrabSpan(cardId,coral,{platform=false,footprint=1.8,target=false}={}){
 const fallback=(GROUND_SPANS[cardId]??GROUND_SPANS['arrow-crab'])[platform?'platform':'overhead'];
 const live=coral?.radius,planned=coral?.targetRadius;
 const valid=v=>Number.isFinite(v)&&v>0;
 let radius=target&&valid(planned)?planned:Number.isFinite(live)&&live>=0&&(live>0||valid(planned))?live:planned;
 if(!Number.isFinite(radius)||radius<0||(!valid(radius)&&!valid(planned)))return fallback;
 // Large colonies should not turn a crab into an oversized foreground hero.
 const diameter=Math.max(.001,radius*2),envelope=Number.isFinite(footprint)&&footprint>=1?footprint:1.8;
 return Math.min(fallback*2,diameter*CRAB_CORAL_FOOTPRINT/envelope);
}
function refreshCrabSize(record,target=false){
 const g=record.ground;
 if(g.footprintVisual!==record.visual||!g.footprint){
  g.footprintVisual=record.visual;g.footprint=measureGroundFootprint(g.T,record.visual);
 }
 g.span=groundCrabSpan(record.entry.cardId,g.coral,{platform:g.platform,footprint:g.footprint,target});g.size=g.span/2;
}
function floorHeight(g,x,z){return finite(g.floor?.(x,z),g.floorFallback);}
function chooseCoral(entry,corals){
 const candidates=corals.filter(c=>Math.max(finite(c.radius),finite(c.targetRadius))>0);
 return corals.find(c=>c.id===entry.coralId)??candidates[Math.floor((entry.seed??.5)*Math.max(1,candidates.length))%Math.max(1,candidates.length)]??null;
}
export function groundTravelProgress(elapsed,duration){
 const t=clamp(elapsed,0,duration),ramp=Math.min(.8,duration*.20),distance=duration-ramp;
 const integral=u=>u*u*u*u*(2.5+u*(-3+u));
 if(t<ramp)return ramp*integral(t/ramp)/distance;
 if(t>duration-ramp)return 1-ramp*integral((duration-t)/ramp)/distance;
 return (t-ramp*.5)/distance;
}
function surface(c,dx,dz){const y=c?.surface?.(dx,dz);return Number.isFinite(y)?y:null;}
function sampleNormal(T,g,x,z,coral=null){
 const e=Math.max(.001,g.span*.09),r=Math.max(.001,coral?.radius??0);
 const at=(xx,zz)=>coral?surface(coral,(xx-coral.x)/r,(zz-coral.z)/r):floorHeight(g,xx,zz);
 const a=at(x-e,z),b=at(x+e,z),c=at(x,z-e),d=at(x,z+e);
 return a===null||b===null||c===null||d===null?new T.Vector3(0,1,0):new T.Vector3(a-b,2*e,c-d).normalize();
}
function buildClimb(T,g){
 const c=g.coral;if(!c?.surface||!c.radius||!c.height)return null;
 const r=c.radius,points=[g.target.clone()];
 // A staghorn can have open water where a brain coral has a solid shoulder.
 // Search nearby ridges on this crab's side before trying the inner branches.
 for(const inner of [.72,.48,.24]){
  for(const offset of [0,.15,-.15,.32,-.32,.48,-.48]){
   const dx=Math.sin(g.coralAngle+offset),dz=Math.cos(g.coralAngle+offset);
   points.length=1;
   for(let i=0;i<=20;i++){
    const radius=1.04-(i/20)*(1.04-inner),x=c.x+dx*r*radius,z=c.z+dz*r*radius,y=surface(c,dx*radius,dz*radius);
    if(y!==null&&y>floorHeight(g,x,z)+.002)points.push(new T.Vector3(x,y,z));
   }
   if(points.length>=3)break;
  }
  if(points.length>=3)break;
 }
 if(points.length<3)return null;
 const lengths=[0];for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+points[i].distanceTo(points[i-1]));
 return {points,lengths,radius:r,height:c.height,length:lengths.at(-1),duration:Math.max(3.8,lengths.at(-1)/((g.travelSpan??g.span)*.13))};
}
function alongPath(out,path,u){
 const length=ease(u)*path.length;let i=1;while(i<path.lengths.length-1&&path.lengths[i]<length)i++;
 return out.lerpVectors(path.points[i-1],path.points[i],clamp((length-path.lengths[i-1])/Math.max(1e-9,path.lengths[i]-path.lengths[i-1]),0,1));
}

function cameraGroundPoint(T,camera,g,distance,screenX){
 const forward=camera.getWorldDirection(new T.Vector3()),flat=forward.clone().setY(0).normalize(),right=new T.Vector3(-flat.z,0,flat.x);
 const point=camera.position.clone().addScaledVector(flat,distance);point.y=floorHeight(g,point.x,point.z);
 for(let pass=0;pass<2;pass++){
  const viewDepth=distance*Math.hypot(forward.x,forward.z)+(point.y-camera.position.y)*forward.y;
  const lateral=screenX*viewDepth/camera.projectionMatrix.elements[0];point.copy(camera.position).addScaledVector(flat,distance).addScaledVector(right,lateral);point.y=floorHeight(g,point.x,point.z);
 }
 return point;
}

function platformResidentPosition(T,g,camera,record,corals,occupied){
 const moray=g.profile==='moray',anemone=g.profile==='anemone',slot=g.residentSlot??0;
 // The low camera sees a flounder edge-on near the back lip. Use the
 // front sand channel where its broad side and the shell stay in view.
 const triton=record.entry.cardId==='giant-triton';
 const desiredX=moray?(slot%2===0?-.48:.48):anemone?.02:triton?-.23:.55;
 const desiredDepth=moray?1.34+(slot%2)*.27+Math.floor(slot/2)*.12:anemone?1.22:triton?.725:.675;
 let best=null,bestScore=Infinity;
 for(const depthOffset of [0,.12,-.10,.25])for(const xOffset of [0,-.10,.10,-.20,.20]){
  const screenX=clamp(desiredX+xOffset+(slot>1?(slot%2===0?1:-1)*.10:0),-.65,.65),distance=clamp(desiredDepth+depthOffset,moray||anemone?1.05:.64,1.80);
  const p=cameraGroundPoint(T,camera,g,distance,screenX);let score=Math.abs(xOffset)*2+Math.abs(depthOffset);
  for(const coral of corals){const margin=Math.max(coral.radius??0,coral.targetRadius??0)+g.span*(moray?.16:.56),gap=Math.hypot(p.x-coral.x,p.z-coral.z)-margin;if(gap<0)score+=20+Math.abs(gap)*80;}
  for(const other of occupied){if(other.record===record)continue;const gap=Math.hypot(p.x-other.point.x,p.z-other.point.z)-(g.span*(moray?.16:.55)+other.radius);if(gap<0)score+=30+Math.abs(gap)*100;}
  // Check the camera-to-sand segment, so a low flounder is not hidden behind
  // an intervening baked rock. Near-ground samples are especially useful.
  for(const t of [.30,.50,.70,.85,.94]){
   const x=camera.position.x+(p.x-camera.position.x)*t,z=camera.position.z+(p.z-camera.position.z)*t,lineY=camera.position.y+(p.y+.012-camera.position.y)*t;
   if(floorHeight(g,x,z)>lineY-.004)score+=12;
  }
  if(score<bestScore){bestScore=score;best={point:p,distance,screenX};}
 }
 return best;
}

export function placeGroundLife(T,records,{camera,platform,overhead,width,depth,floor,corals=[]}) {
 const candidates=shelf.map((point,i)=>({point,i,p:new T.Vector3(...point.slice(0,3)).project(camera)}))
  .filter(({p})=>Math.abs(p.x)<.87&&p.y>-.86&&p.z<1&&p.z>-1);
 const taken=new Set(records.map(r=>r.ground?.site).filter(i=>i!==undefined));
 const usedSlots=new Map();for(const r of records){const g=r.ground;if(g?.coral?.id&&g.coralSlot!==undefined){if(!usedSlots.has(g.coral.id))usedSlots.set(g.coral.id,new Set());usedSlots.get(g.coral.id).add(g.coralSlot);}}
 const moraySlots=new Map();for(const r of records){const g=r.ground;if(g?.moraySite&&g.moraySlot!==undefined){if(!moraySlots.has(g.moraySite))moraySlots.set(g.moraySite,new Set());moraySlots.get(g.moraySite).add(g.moraySlot);}}
 const residentSlots=new Map(),occupied=[];for(const r of records){const g=r.ground;if(g?.platformResident){const key=r.groundProfile==='moray'?'moray':r.entry.cardId;if(!residentSlots.has(key))residentSlots.set(key,new Set());residentSlots.get(key).add(g.residentSlot);occupied.push({record:r,point:g.crevice?.position??g.target,radius:g.span*(r.groundProfile==='moray'?.16:.55)});}}
 const up=new T.Vector3(0,1,0),forward=camera.getWorldDirection(new T.Vector3());
 for(const record of records){
  const entry=record.entry,profile=record.groundProfile,seed=entry.seed??.5;
  const coral=chooseCoral({...entry,coralId:entry.coralId??record.ground?.coral?.id},corals);
  const g=record.ground??={target:new T.Vector3(),normal:new T.Vector3(0,1,0),orientation:new T.Quaternion(),origin:new T.Vector3(),previous:new T.Vector3(),velocity:new T.Vector3(),localVelocity:new T.Vector3(),lastAge:null,initialized:false};
  g.active=!!(platform||overhead);if(!g.active)continue;
  g.T=T;g.floor=floor;g.platform=platform;g.profile=profile;g.coral=coral;g.floorFallback=platform?.245:0;
  g.span=(GROUND_SPANS[entry.cardId]??{platform:.065,overhead:.28})[platform?'platform':'overhead'];g.size=g.span/2;
  if(profile==='crab')refreshCrabSize(record,true);
  g.travelSpan=profile==='crab'?(crabTravelSpans[entry.cardId]??crabTravelSpans['arrow-crab'])[platform?'platform':'overhead']:g.span;
  g.platformResident=platform&&(profile==='moray'||profile==='anemone'||entry.cardId==='giant-triton'||entry.cardId==='flounder');
  const anchor=candidates.find(a=>a.i===g.site)??candidates.find(a=>!taken.has(a.i));
  const key=g.platformResident?'platform:resident:'+camera.projectionMatrix.elements[0].toFixed(4):(platform?'platform:':'overhead:')+(coral?.id??anchor?.i??'floor');
  if(g.layoutKey===key)continue;
  const wasInitialized=g.initialized,prior=record.group.position.clone();g.layoutKey=key;g.climb=null;g.nextCheck=0;g.routeStartAge=finite(g.lastAge);g.initialized=false;
  if(coral){const slots=usedSlots.get(coral.id)??new Set();let slot=0;while(slots.has(slot))slot++;g.coralSlot=slot;slots.add(slot);usedSlots.set(coral.id,slots);}
  const slot=g.coralSlot??0,approachOffset=[-.90,.90,0,-1.70,1.70][slot%5];
  g.coralAngle=Math.atan2(camera.position.x-(coral?.x??0),camera.position.z-(coral?.z??0))+(coral?approachOffset:(seed-.5)*1.0);
  if(coral){
   const radius=Math.max(.001,coral.radius??0,coral.targetRadius??0),away=profile==='moray'?-1:1;
   const distance=profile==='moray'?radius*.70+g.span*.34:radius+g.span*.38;
   g.target.set(coral.x+Math.sin(g.coralAngle)*distance*away,0,coral.z+Math.cos(g.coralAngle)*distance*away);
   g.target.y=floorHeight(g,g.target.x,g.target.z);
  }else if(g.platformResident){g.target.copy(cameraGroundPoint(T,camera,g,1.3,0));
  }else if(platform){
   if(!anchor){g.active=false;continue;}g.site=anchor.i;taken.add(anchor.i);g.target.fromArray(anchor.point);g.target.y=floorHeight(g,g.target.x,g.target.z);
  }else{const x=(seed-.5)*width*.60,z=Math.sin(seed*163)*depth*.28;g.target.set(x,floorHeight(g,x,z),z);}
  if(g.platformResident){
   const slotKey=profile==='moray'?'moray':entry.cardId,slots=residentSlots.get(slotKey)??new Set();let index=g.residentSlot;
   if(index===undefined){index=0;while(slots.has(index))index++;}slots.add(index);residentSlots.set(slotKey,slots);g.residentSlot=index;
   const selected=platformResidentPosition(T,g,camera,record,corals,occupied);g.target.copy(selected.point);g.residentDistance=selected.distance;g.residentScreenX=selected.screenX;
   occupied.push({record,point:selected.point,radius:g.span*(profile==='moray'?.16:.55)});
  }
  const towardCamera=new T.Vector3().subVectors(camera.position,g.target).setY(0).normalize();
  if(profile==='moray'){
   // A seed is animation variation, not an occupancy slot. Two copies of
   // the same card must never inherit the same hole, even with equal seeds.
   const site=platform?'platform-holes':coral?.id??'floor',slots=moraySlots.get(site)??new Set();let index=platform?g.residentSlot:g.moraySite===site?g.moraySlot:undefined;
   if(index===undefined){index=0;while(slots.has(index))index++;}slots.add(index);moraySlots.set(site,slots);g.moraySite=site;g.moraySlot=index;
   const side=index%2===0?-1:1,row=Math.floor(index/2),right=new T.Vector3(towardCamera.z,0,-towardCamera.x).multiplyScalar(side),r=Math.max(.001,coral?.radius??0,coral?.targetRadius??0);
   // Locate the cheek beside the colony, then work backwards along the
   // animal's *final* bearing. This keeps even a thin staghorn's resident
   // in its crevice when it turns to look across the ledge.
   if(!platform){if(coral)g.target.set(coral.x,0,coral.z);g.target.addScaledVector(right,r*.84+g.span*(.070+row*.19));}
   const lip=floorHeight(g,g.target.x,g.target.z);
   if(platform){const center=camera.position.clone().addScaledVector(forward.clone().setY(0).normalize(),.80);towardCamera.subVectors(center,g.target).setY(0).normalize();}
   else towardCamera.addScaledVector(right,.78).normalize();
   g.crevice??={position:new T.Vector3(),forward:new T.Vector3(),span:g.span};
   g.crevice.position.copy(g.target).setY(lip);g.crevice.forward.copy(towardCamera);g.crevice.span=g.span;
   g.target.addScaledVector(towardCamera,-g.span*.385);
   g.target.y=lip-g.span*.177;
  }
  g.yaw=Math.atan2(-towardCamera.x,-towardCamera.z)+(profile==='crab'?(seed-.5)*.35:0);
  g.normal.copy(sampleNormal(T,g,g.target.x,g.target.z));g.orientation.setFromUnitVectors(up,g.normal).multiply(new T.Quaternion().setFromAxisAngle(up,g.yaw));
  if(wasInitialized)g.origin.copy(prior);
  else if(g.platformResident){g.origin.copy(cameraGroundPoint(T,camera,g,g.residentDistance,g.residentScreenX<0?-1.02:1.02));}
  else if(platform){
   const left=coral?slot%2===0:seed<.5,entryY=-.72+Math.floor(slot/2)%3*.10;
   const ray=new T.Vector3(left?-1.18:1.18,entryY,.5).unproject(camera).sub(camera.position).normalize();
   const distance=(g.target.y-camera.position.y)/Math.min(-.001,ray.y);g.origin.copy(camera.position).addScaledVector(ray,Math.max(.18,distance));
   g.origin.y=floorHeight(g,g.origin.x,g.origin.z);
  }else{g.origin.set((seed<.5?-1:1)*width*.58,0,g.target.z+g.span*1.5);g.origin.y=floorHeight(g,g.origin.x,g.origin.z);}
  if(profile==='moray')g.origin.copy(g.target);
  else if(movingProfiles.has(profile))g.yaw=groundFacingYaw(profile,g.target.clone().sub(g.origin),g.yaw);
  g.duration=Math.max(3,g.origin.distanceTo(g.target)/(g.travelSpan*(profile==='snail'||profile==='nudibranch'?.065:.38)));
  g.canClimb=profile==='crab'&&!!coral?.surface;
  g.pose={delta:0,moving:false,speedBodyLengths:0,localVelocity:g.localVelocity,phase:'resting',targetCoralId:coral?.id??null,headRise:0,climbing:false};
  const footWorld=new T.Vector3(),inverse=new T.Quaternion();
  g.pose.footHeight=(x,z)=>{
   footWorld.set(x*g.span,0,z*g.span).applyQuaternion(record.group.quaternion).add(record.group.position);
   const c=g.climb&&g.coral,r=Math.max(.001,c?.radius??0),hit=c?surface(c,(footWorld.x-c.x)/r,(footWorld.z-c.z)/r):null;
   footWorld.y=hit??floorHeight(g,footWorld.x,footWorld.z);inverse.copy(record.group.quaternion).invert();
   return footWorld.sub(record.group.position).applyQuaternion(inverse).y/g.span;
  };
 }
}

export function updateGroundLife(record,age,moving) {
 const {group,ground:g,groundProfile:profile}=record;
 if(!g?.active){group.visible=false;return null;}
 if(profile==='crab'){
  // Colony contacts are updated before this pass. Sampling their live radius
  // follows stage/habitat growth without changing the route, slot or gait.
  refreshCrabSize(record);group.scale.setScalar(g.size);
 }
 if(g.initialized&&!moving&&Number.isFinite(age)){g.pose.delta=0;g.pose.moving=false;return g.pose;}
 const T=g.T,immediate=!record.arrival||!Number.isFinite(age),elapsed=immediate?Infinity:Math.max(0,age-g.routeStartAge);
 const delta=g.lastAge===null?0:clamp(age-g.lastAge,0,.08);g.previous.copy(group.position);let phase='resting',climbing=false;
 if(profile==='moray'){
  group.position.copy(g.target);phase=elapsed<3?'emerging':'peeking';
  const height=g.platform?g.span*.269:g.span*.23+Math.min(g.span*.03,(g.coral?.height??g.coral?.targetHeight??0)*.18);
  g.pose.headRise=Math.min(.30,height/Math.max(.001,g.span))*(immediate?1:ease(elapsed/3));
 }else if(movingProfiles.has(profile)){
  const t=immediate?1:clamp(elapsed/g.duration,0,1);group.position.lerpVectors(g.origin,g.target,groundTravelProgress(t*g.duration,g.duration));group.position.y=floorHeight(g,group.position.x,group.position.z);phase=t<1?'walking':'settling';
  if(t>=1&&g.canClimb){
   if(!g.climb&&elapsed>=g.nextCheck){
    g.climb=buildClimb(T,g);
    g.nextCheck=elapsed+1;
   }
   if(g.climb){const u=immediate?1:clamp((elapsed-g.duration-1.5)/g.climb.duration,0,1);if(u>0){alongPath(group.position,g.climb,u);phase=u<1?'climbing':'resting';climbing=u<1;}
   // Hold the same place on the branch as it grows under the crab.
   if(u>0){
    const c=g.coral,dx=(group.position.x-c.x)/g.climb.radius,dz=(group.position.z-c.z)/g.climb.radius;
    const follow=ease(Math.min(1,u*4));
    group.position.x+=dx*(c.radius-g.climb.radius)*follow;
    group.position.z+=dz*(c.radius-g.climb.radius)*follow;
    group.position.y+=(group.position.y-c.y)*(c.height/g.climb.height-1)*follow;
    if(u>=1){const y=surface(c,dx,dz);if(y!==null)group.position.y=y;}
   }
   }else phase='resting';
  }else if(t>=1)phase='resting';
 }else{group.position.copy(g.target);phase='resting';}
 group.visible=true;group.scale.setScalar(g.size);
 if(g.initialized&&delta>0&&moving&&!immediate)g.velocity.subVectors(group.position,g.previous).divideScalar(delta);else g.velocity.set(0,0,0);
 const normal=sampleNormal(T,g,group.position.x,group.position.z,(phase==='resting'||phase==='climbing')&&g.climb?g.coral:null);
 // An eel is anchored within the ledge. A tangent measured far behind its
 // head could tip its entire body out of the opening on sloping terrain.
 if(profile==='moray')normal.set(0,1,0);
 // Limit extreme scan normals so animals climb a readable wall rather than flip.
 if(normal.y<.65){normal.y=.65;normal.normalize();}
 // Smooth terrain tilt separately. Lagging the heading itself can turn a
 // forward route into a visible backward slide at the start of a climb.
 if(!g.initialized||immediate)g.normal.copy(normal);else g.normal.lerp(normal,1-Math.exp(-delta*4)).normalize();
 const orientation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),g.normal);
 // Resolve travel in the tilted contact plane. A world-XZ heading alone
 // introduces a backward component when a sideways crab climbs a slope.
 if(profile!=='moray'&&movingProfiles.has(profile)&&g.velocity.lengthSq()>1e-10){
  const tangentVelocity=g.velocity.clone().applyQuaternion(orientation.clone().invert());
  g.yaw=groundFacingYaw(profile,tangentVelocity,g.yaw);
 }
 orientation.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),g.yaw));
 group.quaternion.copy(orientation);
 g.localVelocity.copy(g.velocity).applyQuaternion(group.quaternion.clone().invert());
 Object.assign(g.pose,{delta,moving:!!moving,speedBodyLengths:g.velocity.length()/g.span,phase,climbing,targetCoralId:g.coral?.id??null,gait:profile==='crab'?'sideways':'forward'});
 g.lastAge=Number.isFinite(age)?age:g.lastAge;g.initialized=true;return g.pose;
}

/** Live measured habitat positions. Pass a reusable `out` array each frame;
 * returned records are updated in place and removed animals cannot linger. */
export function groundHabitatSites(records,{profile='anemone',out=[]}={}){
 let count=0;
 for(const record of records){
  const g=record.ground,group=record.group,T=g?.T;
  if(!T||!g.active||record.groundProfile!==profile||!group.visible)continue;
  g.habitatBounds??=new T.Box3();g.habitatCenter??=new T.Vector3();g.habitatSize??=new T.Vector3();
  // GLTF geometry bounding boxes are cached. This walks only object transforms
  // and accurately follows the normalized model, slope and parent transform.
  group.updateWorldMatrix(true,true);g.habitatBounds.setFromObject(group);if(g.habitatBounds.isEmpty())continue;
  const center=g.habitatBounds.getCenter(g.habitatCenter),size=g.habitatBounds.getSize(g.habitatSize);
  const site=out[count]??={};Object.assign(site,{id:record.entry.id,coralId:record.entry.coralId??g.coral?.id??null,x:center.x,y:g.habitatBounds.min.y,z:center.z,radius:Math.max(size.x,size.z)/2,height:size.y});count++;
 }
 out.length=count;return out;
}
