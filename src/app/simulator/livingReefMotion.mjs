import { REEF_SCHOOL_CAPACITY } from './livingReefState.mjs';
import { installSchoolSwim } from './livingReefSwim.mjs';
import { annotateSchoolGeometry } from './livingReefGeometry.mjs';
import { predictReefEncounter, reefClearDepth } from './livingReefAvoidance.mjs';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const random = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const smooth = x => x * x * (3 - 2 * x);
const easeLevel = x => x*x*x*(10+x*(-15+6*x));
const easeLevelDerivative = x => 30*x*x*(1-x)*(1-x);

function validateRouteProfile(profile){
  if(profile===null)return null;
  const vector=(value,name)=>{
    if(!Array.isArray(value)||value.length!==3||!value.every(Number.isFinite))throw new TypeError(`${name} must contain three finite metres`);
    return value.slice();
  };
  if(!profile||!Number.isFinite(profile.yaw))throw new TypeError('Route profile yaw must be finite radians');
  const band=(value,name)=>{
    if(value===undefined||value===null)return null;
    if(!Number.isFinite(value.width)||!Number.isFinite(value.depth)||value.width<=0||value.depth<=0||!Number.isFinite(value.heightOffset??0)||value.speed!==undefined&&(!Number.isFinite(value.speed)||value.speed<=0))throw new RangeError(`${name} route dimensions, speed and height offset must be finite`);
    return {center:vector(value.center??[0,0,0],`${name} centre`),width:value.width,depth:value.depth,heightOffset:value.heightOffset??0,sideEntriesOnly:value.sideEntriesOnly!==false,speed:value.speed};
  };
  const creatures={};
  for(const [key,value] of Object.entries(profile.creatures??{}))creatures[key]=band(value,key);
  return {origin:vector(profile.origin,'Route origin'),yaw:profile.yaw,creatures,school:band(profile.school,'School')};
}

/** Seeded presentation motion. Never consumes the game's random stream. */
export function createReefMotion({ THREE: T, capacity = REEF_SCHOOL_CAPACITY, sampleFloor = () => 0, floorCeiling = 6, surfaceHeight = 44 }) {
  let width = 32, depth = 48, clock = 0, delta = 0, moving = false, theme = {};
  let schoolWidth=width,schoolSpan=depth,schoolCenterX=0,schoolCenterZ=0,schoolBounds=null;
  let routeProfile=null,frameCos=1,frameSin=0,schoolOffsetY=0,schoolPreviousCreatures=[];
  const frameOrigin=new T.Vector3(),schoolSnapshotPool=Array.from({length:64},()=>({}));
  let disposed = false, initialized = false, started = false, activeCount = 0;
  let records = new WeakMap();
  let previousCreatures=[],nextCreatures=[],frameNumber=0;
  const MAX_CREATURES=64,bindings = new Map(), materials = new Map();
  const encounter={},schoolBody={};
  const schoolThreats=[],schoolThreatPool=Array.from({length:64},()=>({})),schoolClearance={};
  const swimClock={value:0};
  const px = new Float32Array(capacity), pz = new Float32Array(capacity);
  const vx = new Float32Array(capacity), vz = new Float32Array(capacity);
  const nx = new Float32Array(capacity), nz = new Float32Array(capacity);
  const phase = new Float32Array(capacity), bank = new Float32Array(capacity), effort = new Float32Array(capacity);
  const turn = new Float32Array(capacity), py = new Float32Array(capacity), vy = new Float32Array(capacity), entering = new Uint8Array(capacity);
  const schoolLift=new Float32Array(capacity),schoolYield=new Float32Array(capacity),schoolRisk=new Float32Array(capacity);
  const next = new Int32Array(capacity), group = new Uint8Array(capacity);
  const dummy = new T.Object3D(), look = new T.Matrix4(), velocity = new T.Vector3(), target = new T.Vector3();
  const up = new T.Vector3(0, 1, 0), roll = new T.Quaternion(), rollAxis = new T.Vector3(0, 0, 1);
  const stats={neighborChecks:0,maxNeighborsPerFish:64,count:0,creatureChecks:0,schoolCreatureChecks:0,
    creatureYields:0,schoolYields:0,maxCreatureNeighbors:MAX_CREATURES};
  const guides = Array.from({length:6}, () => ({x:0,z:0}));
  let columns = 1, rows = 1, heads = new Int32Array(1);
  const cellSize = 3;

  function allocateGrid() {
    columns = Math.max(1, Math.ceil(schoolWidth / cellSize)); rows = Math.max(1, Math.ceil(schoolSpan / cellSize));
    heads = new Int32Array(columns * rows);
  }
  allocateGrid();
  function floorAt(x,z){
    const wx=routeProfile?frameOrigin.x+frameCos*x+frameSin*z:x,wz=routeProfile?frameOrigin.z-frameSin*x+frameCos*z:z;
    const value=sampleFloor(wx,wz),offset=routeProfile?frameOrigin.y+schoolOffsetY:0;
    return Number.isFinite(value)?value-offset:0;
  }
  function configureSchoolBounds(){
    const band=routeProfile?.school,bounds=band??schoolBounds;
    schoolWidth=bounds?Math.max(3,bounds.width):width;schoolSpan=bounds?Math.max(3,bounds.depth):depth;
    schoolCenterX=band?band.center[0]:Number.isFinite(bounds?.x)?bounds.x:0;
    schoolCenterZ=band?band.center[2]:Number.isFinite(bounds?.z)?bounds.z:0;
    schoolOffsetY=band?band.center[1]+band.heightOffset:0;allocateGrid();
  }
  function worldPoint(point,band){
    if(!routeProfile)return;
    const x=point.x+(band?.center[0]??0),z=point.z+(band?.center[2]??0);
    point.set(frameOrigin.x+frameCos*x+frameSin*z,frameOrigin.y+point.y+(band?.center[1]??0)+(band?.heightOffset??0),frameOrigin.z-frameSin*x+frameCos*z);
  }
  function worldDirection(vector){
    if(!routeProfile)return;
    const x=vector.x,z=vector.z;vector.x=frameCos*x+frameSin*z;vector.z=-frameSin*x+frameCos*z;
  }
  // The captured reef reaches approximately Y6. Keep a conservative depth band
  // above it so a tall colony entering the height sample cannot cause a pop.
  function depthAt(x,z,desired,clearance=.65,ceiling=surfaceHeight-.65){return Math.max(Math.max(floorCeiling,floorAt(x,z))+clearance,Math.min(ceiling,desired));}
  function forgetCreature(object){
    records.delete(object);
    previousCreatures=previousCreatures.filter(item=>item.object!==object);
    nextCreatures=nextCreatures.filter(item=>item.object!==object);
    schoolPreviousCreatures=schoolPreviousCreatures.filter(item=>item.object!==object);
    for(const snapshot of schoolSnapshotPool)if(snapshot.object===object)snapshot.object=null;
  }
  function publishCreature(record,object,entry,length,radius,halfHeight,halfLength,avoidanceHalfHeight,bodyHalfHeight){
    if(theme.hideCreatures)return;
    const snapshot=record.snapshots[frameNumber%2];
    const v=record.velocity,speed=Math.max(.001,Math.hypot(v.x,v.z));
    Object.assign(snapshot,{object,key:record.key,x:object.position.x,y:object.position.y,z:object.position.z,
      vx:v.x,vy:v.y,vz:v.z,fx:v.x/speed,fz:v.z/speed,radius,halfHeight,halfLength,
      species:entry.species,cycle:record.cycle,length,avoidanceHalfHeight,bodyHalfHeight});
    nextCreatures.push(snapshot);
  }
  function schoolDepth(i){return 7.1+group[i]*.78+random(i*19)*.45+Math.sin(clock*.13+group[i]*1.7)*.55+Math.sin(clock*.18+i)*.12;}
  function seedFish(i,settled){
    const g=group[i],gate=g%3,queue=.9+random(i*29)*2.2+Math.floor(i/6)*.018;
    if(settled){
      px[i]=schoolCenterX+(random(g*9+1)-.5)*schoolWidth*.55+(random(i*13+3)-.5)*3;
      pz[i]=schoolCenterZ+(random(g*9+2)-.5)*schoolSpan*.55+(random(i*13+4)-.5)*3;
      const heading=random(g*9+5)*TAU;vx[i]=Math.cos(heading)*.8;vz[i]=Math.sin(heading)*.8;
    }else if(gate<2){
      const side=gate===0?-1:1;px[i]=schoolCenterX+side*(schoolWidth/2+queue);
      pz[i]=schoolCenterZ+(random(g*31)-.5)*schoolSpan*.65+(random(i*13+4)-.5)*3;
      vx[i]=-side*(1+random(i)*.3);vz[i]=(random(i*17)-.5)*.25;
    }else{
      px[i]=schoolCenterX+(random(g*31)-.5)*schoolWidth*.65+(random(i*13+3)-.5)*3;pz[i]=schoolCenterZ-schoolSpan/2-queue;
      vx[i]=(random(i*17)-.5)*.25;vz[i]=1+random(i)*.3;
    }
    entering[i]=settled?0:1;bank[i]=0;turn[i]=0;
    py[i]=depthAt(px[i],pz[i],schoolDepth(i));vy[i]=0;
  }
  function seedSchool() {
    for (let i=0;i<capacity;i++) {
      group[i]=i%6;
      phase[i]=random(i*17)*TAU;effort[i]=.5;
    }
    initialized=true;
  }
  function guidePosition(g, school) {
    const interval=school?12:9, t=clock/interval, segment=Math.floor(t), blend=smooth(t-segment);
    const a=g*67+segment*19, b=g*67+(segment+1)*19;
    const spread=school?.16:.34;
    // A school has several nearby leaders; free-feeding groups roam separately.
    const centerX=schoolCenterX+(school?Math.sin(clock*.027)*schoolWidth*.18:0);
    const centerZ=schoolCenterZ+(school?Math.sin(clock*.019+1.2)*schoolSpan*.16:0);
    guides[g].x=centerX+((random(a+1)-.5)*(1-blend)+(random(b+1)-.5)*blend)*schoolWidth*spread*2;
    guides[g].z=centerZ+((random(a+2)-.5)*(1-blend)+(random(b+2)-.5)*blend)*schoolSpan*spread*2;
  }
  function stepSchool(count, schooling, options) {
    if (!initialized) seedSchool();
    for(let i=activeCount;i<count;i++)seedFish(i,!moving);
    activeCount=count;stats.count=count;stats.neighborChecks=0;
    for(let g=0;g<6;g++)guidePosition(g,schooling);
    if (!moving || delta<=0) return;
    heads.fill(-1);
    for(let i=0;i<count;i++) {
      const x=clamp(Math.floor((px[i]-schoolCenterX+schoolWidth/2)/cellSize),0,columns-1),z=clamp(Math.floor((pz[i]-schoolCenterZ+schoolSpan/2)/cellSize),0,rows-1),cell=z*columns+x;
      next[i]=heads[cell];heads[cell]=i;
    }
    const dt=Math.min(delta,.05);
    for(let i=0;i<count;i++) {
      const x=px[i],z=pz[i],g=group[i],cx=clamp(Math.floor((x-schoolCenterX+schoolWidth/2)/cellSize),0,columns-1),cz=clamp(Math.floor((z-schoolCenterZ+schoolSpan/2)/cellSize),0,rows-1);
      let ax=(guides[g].x-x)*.22,az=(guides[g].z-z)*.22,ay=0;
      let sx=0,sy=0,sz=0,avx=0,avy=0,avz=0,neighbors=0,visited=0;
      for(let cell=0;cell<9&&visited<64;cell++){
        // Center first, then rotate neighboring-cell order per fish to avoid a
        // directional preference. Candidate visits stay bounded in dense blooms.
        const offset=cell===0?4:(cell+Math.floor(random(i*7)*8)-1)%8;
        const neighbor=cell===0?4:offset>=4?offset+1:offset;
        const dx=neighbor%3-1,dz=Math.floor(neighbor/3)-1;
        const gx=cx+dx,gz=cz+dz;if(gx<0||gx>=columns||gz<0||gz>=rows)continue;
        let cellVisits=0;
        for(let j=heads[gz*columns+gx];j!==-1&&visited<64&&cellVisits<12;j=next[j],cellVisits++){
          if(j===i)continue;
          visited++;stats.neighborChecks++;
          const ox=px[j]-x,oy=py[j]-py[i],oz=pz[j]-z,d2=ox*ox+oy*oy+oz*oz;
          if(d2<.55*.55&&d2>.0001){ax-=ox/(d2+.025)*.23;ay-=oy/(d2+.025)*.23;az-=oz/(d2+.025)*.23;}
          if(group[j]===g&&d2<7.84){sx+=px[j];sy+=py[j];sz+=pz[j];avx+=vx[j];avy+=vy[j];avz+=vz[j];neighbors++;}
        }
      }
      if(neighbors){ax+=(sx/neighbors-x)*.24+(avx/neighbors-vx[i])*.7;ay+=(sy/neighbors-py[i])*.18+(avy/neighbors-vy[i])*.4;az+=(sz/neighbors-z)*.24+(avz/neighbors-vz[i])*.7;}
      let alarm=0;
      const schoolSize=(options.bodyLength??2)*((options.scaleMin??.15)+random(i*17)*((options.scaleMax??.23)-(options.scaleMin??.15)));
      const schoolSpeed=Math.max(.001,Math.hypot(vx[i],vz[i]));
      Object.assign(schoolBody,{key:'school:'+i,x,y:py[i],z,vx:vx[i],vy:vy[i],vz:vz[i],fx:vx[i]/schoolSpeed,fz:vz[i]/schoolSpeed,
        halfLength:schoolSize*.35,radius:Math.max(.08,schoolSize*.15),halfHeight:Math.max(.08,schoolSize*.15),avoidanceHalfHeight:Math.max(.08,schoolSize*.40)});
      schoolRisk[i]=0;schoolYield[i]=schoolDepth(i);
      schoolThreats.length=0;
      for(const predator of schoolPreviousCreatures){
        stats.schoolCreatureChecks++;
        const risk=predictReefEncounter(schoolBody,predator,5,encounter).risk;
        if(!risk)continue;
        const threat=schoolThreatPool[schoolThreats.length];
        Object.assign(threat,{key:predator.key,y:encounter.predictedOtherY,separation:encounter.separation,risk});schoolThreats.push(threat);
        // A near predator still bends the school horizontally, but only when
        // its 3D envelope actually approaches this layer of fish.
        const along=clamp((x-predator.x)*predator.fx+(z-predator.z)*predator.fz,-predator.halfLength,predator.halfLength);
        const ox=x-predator.x-predator.fx*along,oz=z-predator.z-predator.fz*along;
        const safe=Math.max(.1,Math.hypot(ox,oz));
        alarm=Math.max(alarm,risk);ax+=ox/safe*risk*2.1;az+=oz/safe*risk*2.1;
      }
      reefClearDepth(schoolBody,schoolThreats,Math.max(floorCeiling,floorAt(x,z))+.65,Math.min(18.5,surfaceHeight-.65),schoolYield[i],schoolClearance);
      schoolRisk[i]=schoolClearance.risk;schoolYield[i]=schoolClearance.height;
      schoolLift[i]=clamp(ay,-1.1,1.1);if(schoolRisk[i]>.05)stats.schoolYields++;
      ax+=Math.sin(clock*.39+i*2.41)*.12;az+=Math.cos(clock*.31+i*1.73)*.12;
      const edgeX=Math.max(.5,schoolWidth/2-1),edgeZ=Math.max(.5,schoolSpan/2-1),localX=x-schoolCenterX,localZ=z-schoolCenterZ;
      if(!entering[i]&&Math.abs(localX)>edgeX)ax-=Math.sign(localX)*(Math.abs(localX)-edgeX)*3;
      if(!entering[i]&&Math.abs(localZ)>edgeZ)az-=Math.sign(localZ)*(Math.abs(localZ)-edgeZ)*3;
      const acceleration=Math.hypot(ax,az),limit=alarm>0?3.2:1.4;
      if(acceleration>limit){ax*=limit/acceleration;az*=limit/acceleration;}
      let ux=vx[i]+ax*dt,uz=vz[i]+az*dt,speed=Math.hypot(ux,uz);
      const maxSpeed=(schooling?1.3:1.05)+random(i*7)*.55+alarm*1.8,minSpeed=.33+random(i*11)*.12;
      const previousSpeed=Math.hypot(vx[i],vz[i]);
      const targetSpeed=clamp(clamp(speed,minSpeed,maxSpeed),Math.max(minSpeed,previousSpeed-dt*1.2),previousSpeed+dt*1.6);
      if(speed<.00001){ux=minSpeed;uz=0;speed=minSpeed;}
      const angle=Math.atan2(vx[i]*uz-vz[i]*ux,vx[i]*ux+vz[i]*uz);
      const turnLimit=(alarm>.1?2.6:1.45)*dt,change=clamp(angle,-turnLimit,turnLimit);
      const c=Math.cos(change),s=Math.sin(change),inverse=1/Math.max(.001,previousSpeed);
      ux=(vx[i]*c-vz[i]*s)*inverse*targetSpeed;uz=(vx[i]*s+vz[i]*c)*inverse*targetSpeed;
      nx[i]=ux;nz[i]=uz;
      // X/Z planar angle has the opposite sign to right-handed +Y yaw.
      const turnRate=change/dt;
      turn[i]+=(clamp(-turnRate*.12,-.2,.2)-turn[i])*Math.min(1,dt*5);
      bank[i]+=(clamp(-turnRate*.17,-.3,.3)-bank[i])*Math.min(1,dt*4);
      effort[i]+=(clamp(targetSpeed/maxSpeed*.75+acceleration*.14+Math.abs(schoolLift[i])*.08+schoolRisk[i]*.12,.18,1)-effort[i])*Math.min(1,dt*3);
      const size=(options.scaleMin??.15)+random(i*17)*((options.scaleMax??.23)-(options.scaleMin??.15));
      const speedLengths=targetSpeed/Math.max(.1,(options.bodyLength??2)*size);
      // The tang's pectoral strokes, a sardine's tail beats and a krill's
      // appendage cycle have different rates. Integrating phase avoids jumps
      // when a fish accelerates, joins another group, or changes its gait.
      const frequency=options.profile==='tang'?1.25+speedLengths*.26:
        options.profile==='krill'?3.4+speedLengths*.43:1.4+speedLengths*.48;
      phase[i]=(phase[i]+dt*TAU*frequency*(.94+random(i*5)*.12))%TAU;
    }
    for(let i=0;i<count;i++){
      vx[i]=nx[i];vz[i]=nz[i];px[i]+=vx[i]*dt;pz[i]+=vz[i]*dt;
      if(entering[i]&&Math.abs(px[i]-schoolCenterX)<schoolWidth/2-.5&&Math.abs(pz[i]-schoolCenterZ)<schoolSpan/2-.5)entering[i]=0;
      const risk=schoolRisk[i],blend=Math.min(1,risk*2),desired=schoolDepth(i)*(1-blend)+schoolYield[i]*blend,speed=Math.hypot(vx[i],vz[i]);
      const riseLimit=speed*(risk>.05?.58:.28);
      const targetRise=clamp((depthAt(px[i]+vx[i]*2,pz[i]+vz[i]*2,desired,.65,Math.min(18.5,surfaceHeight-.65))-py[i])*.8+schoolLift[i],-riseLimit,riseLimit);
      vy[i]+=(targetRise-vy[i])*Math.min(1,dt*2);
      const nextY=Math.max(py[i]+vy[i]*dt,floorAt(px[i],pz[i])+.65);
      vy[i]=(nextY-py[i])/dt;py[i]=nextY;
      // Boundary steering can take a fish briefly outside the view. Let its
      // bounded turn bring it back; never teleport or reflect its velocity.
    }
  }
  function applySwimMaterial(material,{bodyLength=2,profile='baitfish'}={}) {
    if(!material?.isMeshStandardMaterial)return;
    let controller=materials.get(material);
    if(!controller){
      controller=installSchoolSwim(material,{bodyLength,profile,uniforms:{reefSwimClock:swimClock}});
      materials.set(material,controller);
    }else controller.setProfile(profile);
    return controller;
  }

  return {
    capacity,stats,
    reset(){if(disposed)return;records=new WeakMap();initialized=false;activeCount=0;previousCreatures.length=0;nextCreatures.length=0;schoolPreviousCreatures=[];started=false;stats.count=0;stats.neighborChecks=0;},
    resetCreature:forgetCreature,
    resize(w,d){if(disposed||!(w>0)||!(d>0))return;const oldW=schoolWidth,oldD=schoolSpan;width=w;depth=d;
      configureSchoolBounds();
      if(initialized&&!schoolBounds&&!routeProfile?.school)for(let i=0;i<capacity;i++){px[i]*=schoolWidth/oldW;pz[i]*=schoolSpan/oldD;}},
    // View changes happen under the existing fade. Only school roaming bounds
    // shrink to the near-camera frustum; animal sizes and large routes stay intact.
    setSchoolBounds(bounds){
      if(disposed)return;
      schoolBounds=bounds&&Number.isFinite(bounds.width)&&Number.isFinite(bounds.depth)&&bounds.width>0&&bounds.depth>0?bounds:null;
      configureSchoolBounds();
    },
    // A rigid yaw frame preserves gravity, metre scale and the existing gait.
    // Configure under the view fade; reset() may restart offscreen entrances.
    setRouteProfile(profile){
      if(disposed)return;
      const next=validateRouteProfile(profile);routeProfile=next;
      frameCos=next?Math.cos(next.yaw):1;frameSin=next?Math.sin(next.yaw):0;
      frameOrigin.fromArray(next?.origin??[0,0,0]);configureSchoolBounds();
    },
    update(options={}){
      if(disposed)return;
      moving=!!options.moving;theme=options.theme??{};delta=moving?clamp(options.delta??0,0,.08):0;
      if(Number.isFinite(options.clock)&&(moving||!started))clock=options.clock;
      started=true;
      // Every mover reads the same completed frame, regardless of update order.
      // The double-buffered snapshots do not reference mutable Object3D poses.
      previousCreatures=theme.hideCreatures?[]:nextCreatures.sort((a,b)=>String(a.key).localeCompare(String(b.key))).slice(0,MAX_CREATURES);
      schoolPreviousCreatures=previousCreatures;
      if(routeProfile)schoolPreviousCreatures=previousCreatures.map((source,index)=>{
        const target=Object.assign(schoolSnapshotPool[index],source),x=source.x-frameOrigin.x,z=source.z-frameOrigin.z;
        target.x=frameCos*x-frameSin*z;target.z=frameSin*x+frameCos*z;target.y=source.y-frameOrigin.y-schoolOffsetY;
        target.vx=frameCos*source.vx-frameSin*source.vz;target.vz=frameSin*source.vx+frameCos*source.vz;
        target.fx=frameCos*source.fx-frameSin*source.fz;target.fz=frameSin*source.fx+frameCos*source.fz;return target;
      });
      nextCreatures=[];frameNumber++;
      stats.creatureChecks=0;stats.schoolCreatureChecks=0;stats.creatureYields=0;stats.schoolYields=0;
      swimClock.value=clock;
    },
    updateCreature(object,entry,{age=0,scale=1,ambient=false,animationRate=1,articulated=false,collision}={}){
      if(disposed)return null;
      let record=records.get(object);
      if(!record){record={swimTime:(entry.seed??.5)*7,hasMoved:false,age:0,originAge:age,effort:1,position:object.position,velocity:new T.Vector3(),snapshots:[{},{}],key:String(entry.id??entry.species+':'+(entry.seed??.5))};records.set(object,record);}
      const seed=entry.seed??.5,whale=entry.species==='whale',length=2*scale;
      const band=routeProfile?.creatures[entry.species]??routeProfile?.creatures.default;
      const routeWidth=band?.width??width,routeDepth=band?.depth??depth;
      if(moving)record.age=Math.max(0,age-record.originAge);
      // Large animals follow their authored route independently. Other bodies
      // never brake, redirect or change their water-column level.
      record.travelRate=1;record.travelAge=record.age;age=record.age;
      // Optional platform speed is measured in world metres/second. Frame
      // width can grow with a wide viewport without accelerating the animal.
      const speedSpan=whale||band?.sideEntriesOnly?routeWidth:Math.max(routeWidth,routeDepth);
      const duration=band?.speed?(speedSpan+length*1.1+16)/band.speed:
        ((whale?38:ambient?31:entry.large?27:22)+8)*( .88+seed*.24);
      const phaseSeed=seed*TAU;
      // An initially reduced-motion scene starts settled in the view. Keep
      // that route offset when animation resumes instead of restarting it.
      record.routeOffset??=moving?0:(.2+seed*.6)*duration;
      age+=record.routeOffset;
      const cycle=Math.floor(Math.max(0,age)/duration);
      const u=(Math.max(0,age)/duration)%1;
      const glide=whale?.28:.38;
      const t=u-glide/TAU*(Math.sin(TAU*u+phaseSeed)-Math.sin(phaseSeed));
      const fromAbove=!whale&&!band?.sideEntriesOnly&&random(seed*43+cycle*11)<.28;
      const along=fromAbove?routeDepth:routeWidth,across=fromAbove?routeWidth:routeDepth;
      // The whole body leaves the view before a new transit restores its base
      // depth. This offscreen runway also keeps new card arrivals continuous.
      const direction=fromAbove?1:seed>.5?1:-1,extent=along/2+length*.55+8;
      const z0=(random(seed*101+cycle*13)-.5)*across*.48,z1=(random(seed*101+cycle*13+1)-.5)*across*.48;
      const bend=(random(seed*31+cycle*7)-.5)*across*.22;
      const acrossPosition=(1-smooth(t))*z0+smooth(t)*z1+Math.sin(Math.PI*t)*bend;
      const alongPosition=(2*t-1)*extent*direction;
      object.position.set(fromAbove?acrossPosition:alongPosition,record.depth??0,fromAbove?alongPosition:acrossPosition);
      const derivative=1-glide*Math.cos(TAU*u+phaseSeed);
      const alongSpeed=2*extent*direction*derivative/duration*record.travelRate,acrossSpeed=(6*t*(1-t)*(z1-z0)+Math.PI*Math.cos(Math.PI*t)*bend)*derivative/duration*record.travelRate;
      velocity.set(fromAbove?acrossSpeed:alongSpeed,0,fromAbove?alongSpeed:acrossSpeed);
      const radius=collision?.radius??Math.max(.15,length*(whale?.25:.20));
      const bodyHalfHeight=collision?.halfHeight??length*(whale?.13:entry.species==='shark'?.11:.13);
      const halfLength=collision?.halfLength??Math.max(.05,length*.5-radius);
      const ceiling=surfaceHeight-bodyHalfHeight-.4;
      const shark=entry.species==='shark';
      const desiredBase=whale?37+seed*1.8:shark?9.1+random(seed*177)*12.9:7.8+random(seed*177)*7.2;
      // Reserve the complete pitched body above the known terrain ceiling.
      // The floor field remains available to the school; large-animal routes
      // use this fixed bound so a local rock never makes the animal bob.
      const maxPitch=34*Math.PI/180;
      const floorBound=floorCeiling+bodyHalfHeight+.45+(shark?length*.5*Math.sin(maxPitch):0);
      const baseDepth=clamp(desiredBase,floorBound,ceiling);
      const hasAscent=shark&&random(seed*67+cycle*19)>.43;
      const ascentStartU=.29+random(seed*73+cycle*23)*.13;
      const requestedAscentSeconds=4.8+random(seed*79+cycle*29)*2;
      const ascentSeconds=band?.speed?Math.min(requestedAscentSeconds,duration*.42):requestedAscentSeconds;
      const ascentEndU=ascentStartU+ascentSeconds/duration;
      const routeProgress=q=>q-glide/TAU*(Math.sin(TAU*q+phaseSeed)-Math.sin(phaseSeed));
      const ascentStart=routeProgress(ascentStartU),ascentEnd=routeProgress(ascentEndU),ascentSpan=ascentEnd-ascentStart;
      // Quintic easing has zero velocity and acceleration at both ends. Its
      // peak derivative is1.875. Deriving gain from forward distance bounds
      // pitch independently of the route's smoothly varying glide speed.
      const ascentPitch=(30+random(seed*83+cycle*31)*4)*Math.PI/180;
      const ascentGain=hasAscent?Math.max(0,Math.min(2*extent*ascentSpan*Math.tan(ascentPitch)/1.875,
        ceiling-baseDepth-length*.5*Math.sin(maxPitch))):0;
      const ascentPhase=clamp((t-ascentStart)/ascentSpan,0,1);
      record.depth=baseDepth+ascentGain*easeLevel(ascentPhase);
      record.rise=ascentGain*easeLevelDerivative(ascentPhase)/ascentSpan*derivative/duration;
      record.cycle=cycle;record.ascentPhase=hasAscent?(ascentPhase===1?'level':ascentPhase===0?'cruise':'ascending'):'cruise';
      record.ascentProgress=hasAscent?ascentPhase:0;
      record.ascentBase=baseDepth;record.ascentHeight=ascentGain;
      record.ascentStartAge=cycle*duration+ascentStartU*duration-record.routeOffset;
      record.ascentEndAge=record.ascentStartAge+ascentSeconds;
      record.avoidanceRisk=0;record.avoidanceConstrained=false;record.avoidanceTarget=record.depth;
      const avoidanceHalfHeight=bodyHalfHeight+(shark?length*.5*Math.sin(maxPitch):0);
      object.position.y=record.depth;velocity.y=record.rise;
      const routeVisible=Math.abs(object.position.x)<routeWidth/2+length*.55+.5&&Math.abs(object.position.z)<routeDepth/2+length*.55+.5;
      worldPoint(object.position,band);worldDirection(velocity);
      target.copy(object.position).add(velocity);look.lookAt(object.position,target,up);object.quaternion.setFromRotationMatrix(look);
      const curve=6*(1-2*t)*(z1-z0)-Math.PI*Math.PI*Math.sin(Math.PI*t)*bend;
      const alongTangent=2*extent*direction,acrossTangent=6*t*(1-t)*(z1-z0)+Math.PI*Math.cos(Math.PI*t)*bend;
      const heading=Math.atan2(-velocity.x,-velocity.z);
      const turnRate=(fromAbove?1:-1)*alongTangent*curve*(derivative/duration)*record.travelRate/(alongTangent*alongTangent+acrossTangent*acrossTangent);
      const banking=(whale?.10:.21)*Math.tanh(turnRate*1.9);
      if(!articulated){roll.setFromAxisAngle(rollAxis,banking);object.quaternion.multiply(roll);}
      object.scale.setScalar(scale);
      object.visible=routeVisible;
      record.effort=.7+.45*derivative;
      if(moving){record.swimTime+=delta*(.55+.45*record.effort)*record.travelRate*Math.max(0,animationRate);record.hasMoved=true;}
      record.velocity.copy(velocity);record.visible=object.visible;record.speed=velocity.length();
      const leadU=u+.18/duration;
      const leadDerivative=1-glide*Math.cos(TAU*leadU+phaseSeed);
      const leadT=leadU-glide/TAU*(Math.sin(TAU*leadU+phaseSeed)-Math.sin(phaseSeed));
      const leadAcross=6*leadT*(1-leadT)*(z1-z0)+Math.PI*Math.cos(Math.PI*leadT)*bend;
      record.delta=delta;record.moving=moving;record.time=record.age;record.bodyLength=length;
      record.speedBodyLengths=record.speed/length;
      const leadPhase=clamp((leadT-ascentStart)/ascentSpan,0,1);
      const leadRise=ascentGain*easeLevelDerivative(leadPhase)/ascentSpan*leadDerivative/duration;
      record.driveBodyLengths=Math.hypot(Math.hypot(alongTangent,leadAcross)*leadDerivative/duration,leadRise)/length;
      record.heading=heading;record.turnRate=turnRate;
      record.pitch=Math.atan2(velocity.y,Math.hypot(velocity.x,velocity.z));
      record.bank=banking;record.steering=turnRate;
      record.collision={radius,halfLength,halfHeight:bodyHalfHeight+length*.5*Math.abs(Math.sin(record.pitch))};
      publishCreature(record,object,entry,length,radius,record.collision.halfHeight,halfLength,avoidanceHalfHeight,bodyHalfHeight);
      return record;
    },
    updateSchool(meshes,options={}){
      if(disposed)return 0;
      const parts=(Array.isArray(meshes)?meshes:[meshes]).filter(Boolean);
      if(!parts.length)return 0;
      const count=Math.min(capacity,Math.max(0,options.count??theme.fish??45),...parts.map(p=>p.instanceMatrix.count));
      const schooling=options.schooling??!!theme.school;
      const profile=options.profile??(options.krill?'krill':'tang');
      stepSchool(count,schooling,{...options,profile});
      for(const part of parts){
        if(!bindings.has(part)||part.geometry.getAttribute('reefSwim')!==bindings.get(part)){
          const existing=part.geometry.getAttribute('reefSwim');
          const attribute=existing?.isInstancedBufferAttribute&&existing.itemSize===4&&existing.count===part.instanceMatrix.count?existing:
            new T.InstancedBufferAttribute(new Float32Array(part.instanceMatrix.count*4),4);
          attribute.setUsage(T.DynamicDrawUsage);
          annotateSchoolGeometry(part.geometry,{bodyLength:options.bodyLength??2,profile});
          part.geometry.setAttribute('reefSwim',attribute);bindings.set(part,attribute);
          part.frustumCulled=false;
        }
        for(const material of [part.material].flat())applySwimMaterial(material,{bodyLength:options.bodyLength??2,profile});
        part.count=count;
      }
      for(let i=0;i<count;i++){
        const seed=random(i*17);
        dummy.position.set(px[i],py[i],pz[i]);
        velocity.set(vx[i],vy[i],vz[i]);
        if(routeProfile){dummy.position.y+=schoolOffsetY;worldPoint(dummy.position);worldDirection(velocity);}
        target.copy(dummy.position).add(velocity);look.lookAt(dummy.position,target,up);dummy.quaternion.setFromRotationMatrix(look);
        roll.setFromAxisAngle(rollAxis,bank[i]);dummy.quaternion.multiply(roll);
        dummy.scale.setScalar((options.scaleMin??.15)+seed*((options.scaleMax??.23)-(options.scaleMin??.15)));dummy.updateMatrix();
        for(const part of parts){part.setMatrixAt(i,dummy.matrix);bindings.get(part).setXYZW(i,phase[i],effort[i],seed,turn[i]);}
      }
      for(const part of parts){part.instanceMatrix.needsUpdate=true;bindings.get(part).needsUpdate=true;}
      return count;
    },
    applySwimMaterial,
    dispose(){disposed=true;records=new WeakMap();previousCreatures.length=0;nextCreatures.length=0;schoolPreviousCreatures=[];for(const snapshot of schoolSnapshotPool)snapshot.object=null;bindings.clear();for(const controller of materials.values())controller.dispose?.();materials.clear();},
  };
}
