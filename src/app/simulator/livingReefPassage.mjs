// World-space behaviour for animals which don't use a grazing circuit.
const TAU=Math.PI*2;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const ease=x=>x*x*x*(10+x*(-15+6*x));
const slope=x=>30*x*x*(1-x)*(1-x);
export const isJelly=e=>e.species==='jelly'||e.cardId==='box-jellyfish'||e.cardId==='man-o-war';
export const isHunter=e=>e.cardId==='great-barracuda'||e.cardId==='barracuda-oceanic';
export const isNurse=e=>e.cardId==='nurse-shark';
export const isPassage=e=>!isJelly(e)&&!isHunter(e)&&!isNurse(e)&&
  (e.large||['ray','dolphin','whale','shark'].includes(e.species)||e.category==='filter-feeder');

export function passageLayer(e) {
  if(isHunter(e)||isNurse(e))return 'resident';
  if(e.category==='filter-feeder'||/^(blue-whale|basking-shark|whale-shark|oceanic-manta-ray|manta-ray)$/.test(e.cardId))return 'filter';
  if(e.category==='apex'||/^(great-white|hammerhead|tiger-shark|bull-shark|thresher-shark|killer-whale-oceanic|sperm-whale)$/.test(e.cardId))return 'apex';
  if(e.category==='predator'||e.species==='shark'||e.species==='dolphin')return 'predator';
  return e.species;
}

// Depth is horizontal distance behind the ledge. Eye height is independent
// of that distance and keeps the lane inside the upward-facing camera.
export function platformLanes(widthAt){
  const lane=(distance,span,speed,eye)=>({center:[0,0,-distance],width:widthAt(distance*1.12),depth:span,speed,eye});
  return {predator:lane(11,6,1.14,2.8),apex:lane(23,10,1.55,7.2),
    filter:lane(43,13,1.68,15),whale:lane(31,11,1.45,10),
    ray:lane(15,8,1.2,4.5),default:lane(8,4,.55,2.2)};
}

// Limit cruise speed to the animal's stroke length. Its arrival duration
// accounts for the extra distance from the lens to its own water layer.
export function cruiseSpeed(entry,length,nominal){
  if(entry.species==='whale')return Math.min(nominal??Infinity,Math.max(.78,Math.min(1.85,length*.18)));
  if(entry.cardId==='basking-shark'||entry.cardId==='whale-shark')return Math.min(nominal??Infinity,1.24);
  return nominal;
}

function hunterPhase(age,seed){
  const period=15+seed*4,cycle=age/period+seed,u=cycle-Math.floor(cycle),q=clamp((u-.61)/.34,0,1);
  return {phase:TAU*seed+1.62*(Math.floor(cycle)+.075*u+.925*ease(q)),
    rate:1.62/period*(.075+.925*slope(q)/.34),hunting:q>0&&q<1?'relocating':'lurking'};
}

export function sampleResident(record,entry,age,length,habitat,position,velocity) {
  const seed=entry.seed??.5, platform=habitat?.platform, cam=habitat?.camera;
  const floor=habitat?.floor,angle=TAU*seed;
  // Use the horizontal camera axes for the shelf, and world axes overhead.
  let fx=0,fz=-1,cx=0,cz=0;
  if(platform&&cam){
    const m=cam.matrixWorld.elements,n=Math.hypot(m[8],m[10])||1;
    fx=-m[8]/n;fz=-m[10]/n;cx=cam.position.x;cz=cam.position.z;
  }
  const wx=(l,d)=>cx-fz*l+fx*d,wz=(l,d)=>cz+fx*l+fz*d;
  const overhead=habitat?.overhead, base=platform?0:overhead?0:9;
  const bottom=(x,z)=>Math.max(base,floor?.(x,z)??0);
  let side,depth,height,ds,dd,dh;
  if(isJelly(entry)){
    const drift=age*.135+angle,pulse=age*2.65+angle;
    // Keep long oral arms clear of the foreground shelf. Large bells drift
    // in a wider lane behind the small jellies instead of filling the lens.
    const reach=platform?Math.max(0,length-1):0;
    const spread=platform?.76+reach*.58:3.5;
    side=spread*(Math.sin(angle*2.4)*.67+.33*Math.sin(drift));
    ds=spread*.33*.135*Math.cos(drift);
    depth=(platform?2.45+reach*1.3:0)+spread*.52*Math.cos(drift*.71+angle);
    dd=-spread*.52*.135*.71*Math.sin(drift*.71+angle);
    const lift=platform?.19:.52;
    height=(platform?1.13+seed*.63+reach*.59:11+seed*4)+lift*Math.sin(drift*1.21)-.052*Math.cos(pulse);
    dh=lift*.135*1.21*Math.cos(drift*1.21)+.052*2.65*Math.sin(pulse);
    record.bellPulse=(.5+.5*Math.sin(pulse))**2;
  }else if(isHunter(entry)){
    // Long station holds interrupted by short forward relocations. A curved
    // path changes the bearing gradually even when holding against current.
    record.residentSampleAge=age;
    const station=record.hunterStation,p= hunterPhase(age-(station?.ageOffset??0),seed);
    const phase=p.phase+(station?.phaseOffset??0),rate=p.rate,span=station?.span??(platform?1.42:3.8);
    side=span*Math.sin(phase);ds=span*rate*Math.cos(phase);
    depth=(platform?4.55:0)+span*.51*Math.cos(phase);dd=-span*.51*rate*Math.sin(phase);
    height=(platform?1.05+seed*.55:base+1.8+seed)+.09*Math.sin(phase*1.3);
    dh=.117*rate*Math.cos(phase*1.3);
    record.hunting=p.hunting;
  }else{
    // The near leg crests the planted shelf, then settles on the sand
    // behind the corals. Sample shoulders as well as the centre of the body.
    const radius=platform?2.34:Math.min(9,(habitat?.width??32)*.29);
    const omega=(platform?.39:.74)/radius,phase=age*omega+(record.residentEntry?Math.PI*.62:angle);
    const sign=record.residentEntry&&seed<.5?-1:1;
    const reach=platform?.89:radius*.65,center=platform?2.62:0;
    const elevation=a=>{
      const l=sign*radius*Math.sin(a),d=center+reach*Math.cos(a),x=wx(l,d),z=wz(l,d);
      let y=bottom(x,z)+length*.103;
      for(const site of habitat?.corals??[]){
        const dx=site.x-x,dz=site.z-z;
        const along=dx*(-fz)+dz*fx,across=dx*fx+dz*fz;
        const r=Math.max(.06,site.radius??0);
        const f=along/(length*.52+r),g=across/(length*.19+r);
        y=Math.max(y,bottom(x,z)+length*.103+Math.max(0,site.y+(site.height??0)-bottom(x,z)+.075)*Math.exp(-.78*(f*f+g*g)));
      }
      return y;
    };
    const smoothBottom=a=>{
      const w=length*.18/radius;
      return (elevation(a-2*w)+4*elevation(a-w)+6*elevation(a)+4*elevation(a+w)+elevation(a+2*w))/16;
    };
    side=sign*radius*Math.sin(phase);ds=sign*radius*omega*Math.cos(phase);
    depth=center+reach*Math.cos(phase);dd=-reach*omega*Math.sin(phase);
    height=smoothBottom(phase);dh=(smoothBottom(phase+.025)-smoothBottom(phase-.025))*omega/.05;
    record.hunting='bottom';
  }
  const station=isHunter(entry)?record.hunterStation:null;
  const x=wx(side,depth)+(station?.x??0),z=wz(side,depth)+(station?.z??0);
  const clearance=isJelly(entry)?.55:isNurse(entry)?.087:.17;
  position.set(x,Math.max(height+(station?.y??0),bottom(x,z)+length*clearance),z);
  velocity.set(-fz*ds+fx*dd,dh,fx*ds+fz*dd);
}

// Length and distance are world metres, including for instanced fish. A small
// fish has a faster start and a substantially larger escape than a large one.
// These same parameters drive schools, whose normalized model length first
// needs multiplying by the individual instance scale.
export function scatterProfile(length,seed=.5) {
  const agility=1/(1+(Math.max(.035,length||.3)/.42)**1.4),individual=clamp(seed,0,1);
  return {delay:.035+(1-agility)*.15+individual*.09,
    dash:1.2-agility*.54+individual*.06,
    hold:.45+agility*.65+individual*.35,
    returnTime:3.5+agility*2.1+individual*2.2,
    distance:(.45+agility*1.45)*(.93+individual*.14)};
}

// The hold leaves a real opening rather than immediately springing back.
// Position, velocity and acceleration join continuously at every phase.
export function scatterEnvelope(profile,age,out={}) {
  const t=age-profile.delay;
  out.amount=out.rate=out.arc=out.arcRate=0;out.active=false;
  if(t<=0||t>=profile.dash+profile.hold+profile.returnTime)return out;
  out.active=true;
  if(t<profile.dash){
    const q=t/profile.dash;out.amount=ease(q);out.rate=slope(q)/profile.dash;
  }else if(t<profile.dash+profile.hold){out.amount=1;}
  else{
    const q=(t-profile.dash-profile.hold)/profile.returnTime;
    out.amount=1-ease(q);out.rate=-slope(q)/profile.returnTime;
    out.arc=64*q*q*q*(1-q)**3;
    out.arcRate=192*q*q*(1-q)**2*(1-2*q)/profile.returnTime;
  }
  return out;
}

// Camera entries split the visible school across the image, not toward the
// lens. An attack instead clears its world-space swimming corridor. A small
// seeded deflection breaks symmetry without ever reversing the escape.
export function scatterDirection(position,pulse,habitat,seed=.5,out={}) {
  const m=habitat?.platform?habitat.camera?.matrixWorld?.elements:null;
  const camera=habitat?.camera,origin=pulse?.origin;
  let x,y,z;
  if(!origin&&m){
    const dx=position.x-camera.position.x,dy=position.y-camera.position.y,dz=position.z-camera.position.z;
    let right=dx*m[0]+dy*m[1]+dz*m[2],up=(dx*m[4]+dy*m[5]+dz*m[6])*.55;
    if(Math.hypot(right,up)<.08){right=seed<.5?-1:1;up=.18+seed*.2;}
    const n=Math.hypot(right,up);right/=n;up/=n;
    x=m[0]*right+m[4]*up-m[8]*.22;
    y=m[1]*right+m[5]*up-m[9]*.22;
    z=m[2]*right+m[6]*up-m[10]*.22;
  }else{
    x=position.x-(origin?.x??0);y=origin?(position.y-origin.y)*.5:0;z=position.z-(origin?.z??0);
    const d=pulse?.direction,n=d?Math.hypot(d.x,d.y,d.z):0;
    if(n>.0001){
      const along=(x*d.x+y*d.y+z*d.z)/(n*n);
      x-=d.x*along;y-=d.y*along;z-=d.z*along;
      if(Math.hypot(x,y,z)<.08){
        const side=seed<.5?-1:1;
        x=-d.z/n*side;z=d.x/n*side;y=.12;
      }
    }
    if(Math.hypot(x,y,z)<.08){const a=TAU*seed;x=Math.cos(a);z=Math.sin(a);y=.12;}
    const n1=Math.hypot(x,y,z);x/=n1;y/=n1;z/=n1;
    const angle=(seed-.5)*.26,c=Math.cos(angle),s=Math.sin(angle),oldX=x;
    x=x*c-z*s;z=oldX*s+z*c;
    if(m){
      const toward=x*m[8]+y*m[9]+z*m[10];
      if(toward>-.08){x-=m[8]*(toward+.08);y-=m[9]*(toward+.08);z-=m[10]*(toward+.08);}
    }
  }
  const n=Math.hypot(x,y,z)||1;out.x=x/n;out.y=y/n;out.z=z/n;return out;
}

function sampleHunterYield(plan,clock,position,velocity){
  const age=Math.max(0,clock-plan.at),duration=plan.duration;
  if(age>=duration){
    position.copy(plan.end).addScaledVector(plan.endVelocity,Math.min(plan.hold,age-duration));
    velocity.copy(plan.endVelocity);return 'watching';
  }
  const q=age/duration,v0=plan.startRate*duration,v1=plan.endRate*duration;
  const a=10-6*v0-4*v1,b=-15+8*v0+7*v1,c=6-3*v0-3*v1;
  const u=v0*q+a*q**3+b*q**4+c*q**5;
  const rate=(v0+3*a*q*q+4*b*q**3+5*c*q**4)/duration,t=1-u;
  position.copy(plan.start).multiplyScalar(t*t*t).addScaledVector(plan.control1,3*t*t*u)
    .addScaledVector(plan.control2,3*t*u*u).addScaledVector(plan.end,u*u*u);
  for(const axis of ['x','y','z'])velocity[axis]=3*rate*(t*t*(plan.control1[axis]-plan.start[axis])+
    2*t*u*(plan.control2[axis]-plan.control1[axis])+u*u*(plan.end[axis]-plan.control2[axis]));
  return 'yielding';
}

// A barracuda yields with one forward curve, then watches at its new station.
// It never springs backward along an additive offset or pivots while stopped.
// The existing resident circuit resumes from this station's matching tangent.
function yieldHunter(record,entry,pulse,clock,length,habitat,position,velocity){
  let plan=record.hunterYield;
  if(plan){
    if(clock>=plan.at+plan.duration+plan.hold){
      record.hunterStation=plan.station;record.hunterYield=null;
      sampleResident(record,entry,record.residentSampleAge,length,habitat,position,velocity);
    }else{record.hunting=sampleHunterYield(plan,clock,position,velocity);record.scattering=true;}
  }
  if(!pulse||entry.id===pulse.id||record.lastStartle===pulse)return;
  const age=clock-pulse.at,seed=entry.seed??.5;
  if(age<.18+seed*.12)return;
  record.lastStartle=pulse;
  const threatLength=Number.isFinite(pulse.length)?pulse.length:
    pulse.species==='whale'?length*3:pulse.species==='shark'||pulse.species==='dolphin'?length*1.6:0;
  if(isHunter(pulse)||threatLength<=length*1.04||age>1.6)return;
  const speed=velocity.length(),forward=velocity.clone();
  if(speed>.00001)forward.multiplyScalar(1/speed);
  else forward.set(-Math.sin(record.heading??0),0,-Math.cos(record.heading??0));
  const horizontal=Math.hypot(forward.x,forward.z)||1,fx=forward.x/horizontal,fz=forward.z/horizontal;
  const away=scatterDirection(position,pulse,habitat,seed),side=(-fz*away.x+fx*away.z)>=0?1:-1;
  const forwardReach=length*(.95+seed*.12);
  const sideReach=Math.min(length*1.35,length*.62+threatLength*.085);
  const camera=habitat?.platform?habitat.camera:null,m=camera?.matrixWorld?.elements;
  const end=position.clone().addScaledVector(forward,forwardReach);
  end.x-=fz*sideReach*side;end.z+=fx*sideReach*side;
  end.y=position.y;
  const direction=end.clone().sub(position).setY(0).normalize();
  const n=m?Math.hypot(m[8],m[10]):1,cfx=m?-m[8]/n:0,cfz=m?-m[10]/n:-1;
  const stationSpan=Math.min(habitat?.platform?.34:.7,length*.22);
  let h0=forwardReach*.56,h1=length*.38,seconds=3.15+seed*.55;
  // A succession of passes mustn't walk the lurker off the ledge. Select a
  // forward arc with room to turn back into the water at the next station.
  // Plan once per encounter, never clamp or steer against the frame mid-dash.
  if(camera){
    const candidate=end.clone(),tip=end.clone(),heading=direction.clone();
    const oldSide=-cfz*(position.x-camera.position.x)+cfx*(position.z-camera.position.z);
    let best=Infinity;
    for(const bend of [0,.8,-.8,1.55,-1.55,2.25,-2.25,2.85,-2.85,3.4,-3.4]){
      const turn=bend*side,c=Math.cos(turn/2),s=Math.sin(turn/2);
      const dx=c*fx-s*fz,dz=s*fx+c*fz;
      heading.set(c*dx-s*dz,0,s*dx+c*dz);
      for(const distance of [1.32,1,.74,.52]){
        const chord=distance*length;
        candidate.set(position.x+chord*dx,position.y,position.z+chord*dz);
        const x=candidate.x-camera.position.x,z=candidate.z-camera.position.z;
        const lateral=-cfz*x+cfx*z,depth=cfx*x+cfz*z;
        // Reserve the whole subsequent lurking circuit, including a turn
        // broadside to the lens, rather than just testing the endpoint.
        const tangent=Math.atan2(-(cfx*heading.x+cfz*heading.z)/.51,-cfz*heading.x+cfx*heading.z);
        const centerX=lateral-stationSpan*Math.sin(tangent),centerD=depth-.51*stationSpan*Math.cos(tangent);
        const halfWidth=(centerD*n-m[9]*(candidate.y-camera.position.y))/camera.projectionMatrix.elements[0];
        let excess=Math.max(0,Math.abs(centerD-4.8)-1.05)**2+Math.max(0,Math.abs(centerX)-1.65)**2+
          Math.max(0,Math.abs(centerX)+stationSpan+.5*length-.91*halfWidth)**2;
        for(const sign of [-1,1]){
          tip.copy(candidate).addScaledVector(heading,sign*length*.55).project(camera);
          excess+=Math.max(0,Math.abs(tip.x)-.85)**2+Math.max(0,Math.abs(tip.y)-.88)**2+
            (Math.abs(tip.z)>=1?10:0);
        }
        const clearance=pulse.origin?dx*away.x+dz*away.z:Math.sign(oldSide)*lateral;
        const score=excess*100+Math.abs(depth-4.8)*.26+.13*Math.abs(turn)
          -.42*distance-clearance*.64-Math.abs(lateral)*.26;
        if(score>=best)continue;
        best=score;end.copy(candidate);direction.copy(heading);
        h0=h1=chord/(3*Math.cos(turn/4)**2);
        seconds=1.2+chord*.66+Math.abs(turn)*.55;
      }
    }
  }
  const right=-cfz*direction.x+cfx*direction.z,ahead=cfx*direction.x+cfz*direction.z;
  const phase=Math.atan2(-ahead/.51,right),quietAge=(.18-seed)*(15+seed*4);
  const duration=Math.min(seconds,speed>.0001?1.8*3*h0/speed:Infinity),hold=4.2+seed*2.8;
  const resumeAge=record.residentSampleAge+duration+hold;
  const station={ageOffset:resumeAge-quietAge,phaseOffset:phase-hunterPhase(quietAge,seed).phase,
    span:stationSpan,x:0,y:0,z:0};
  const native=position.clone(),endVelocity=velocity.clone();
  sampleResident({hunterStation:station},entry,resumeAge,length,habitat,native,endVelocity);
  const endSpeed=endVelocity.length(),endDirection=endVelocity.clone().multiplyScalar(1/Math.max(.000001,endSpeed));
  const resting=end.clone().addScaledVector(endVelocity,hold);
  station.x=resting.x-native.x;station.y=resting.y-native.y;station.z=resting.z-native.z;
  plan={at:clock,duration,hold,station,start:position.clone(),end,endVelocity,
    control1:position.clone().addScaledVector(forward,h0),control2:end.clone().addScaledVector(endDirection,-h1),
    startRate:speed/(3*h0),endRate:endSpeed/(3*h1)};
  // A fresh scare starts at the current posed location/velocity, including a
  // preceding escape, rather than restarting at the old lurking route.
  record.hunterYield=plan;record.hunting=sampleHunterYield(plan,clock,position,velocity);record.scattering=true;
}

// Add an analytic escape to the normal swimming route. Its derivative is
// added too, so the animal pitches and turns into the actual displacement.
// Keep overlapping pulses until they expire; a new attack cannot teleport a
// fish out of a preceding return. No wall-clock or frame-rate state is used.
export function scatterOffset(record,entry,pulse,clock,length,habitat,position,velocity) {
  record.scattering=false;
  if(isHunter(entry)){yieldHunter(record,entry,pulse,clock,length,habitat,position,velocity);return;}
  if(entry.species!=='fish'||entry.large){record.startle=null;return;}
  const seed=entry.seed??.5;
  const apply=s=>{
    const e=scatterEnvelope(s.profile,clock-s.pulse.at,s.envelope);
    if(!e.active)return;
    position.x+=s.x*e.amount+s.ax*e.arc;position.y+=s.y*e.amount;
    position.z+=s.z*e.amount+s.az*e.arc;
    velocity.x+=s.x*e.rate+s.ax*e.arcRate;velocity.y+=s.y*e.rate;
    velocity.z+=s.z*e.rate+s.az*e.arcRate;record.scattering=true;
  };
  let last=null;
  for(let s=record.startle;s;){
    const next=s.previous;
    if(clock-s.pulse.at>=s.profile.delay+s.profile.dash+s.profile.hold+s.profile.returnTime){
      if(last)last.previous=next;else record.startle=next;
    }else{apply(s);last=s;}
    s=next;
  }
  if(pulse&&entry.id!==pulse.id&&record.lastStartle!==pulse){
    const profile=scatterProfile(length,seed),age=clock-pulse.at;
    if(age>profile.delay&&age<profile.delay+profile.dash+profile.hold+profile.returnTime){
      const direction=scatterDirection(position,pulse,habitat,seed),reach=profile.distance;
      let y=direction.y*reach;
      // Reserve body clearance before choosing a downward escape. Do not
      // clamp the animated position afterwards, which would cause a pop.
      if(y<0&&habitat?.floor){
        const floor=Math.max(habitat.floor(position.x,position.z)??-Infinity,
          habitat.floor(position.x+direction.x*reach,position.z+direction.z*reach)??-Infinity);
        y=Math.max(y,Math.min(0,floor+length*.5+.08-position.y));
      }
      const bend=(seed<.5?-1:1)*reach*.12;
      const s={pulse,profile,envelope:{},previous:record.startle??null,
        x:direction.x*reach,y,z:direction.z*reach,ax:-direction.z*bend,az:direction.x*bend};
      record.startle=s;record.lastStartle=pulse;apply(s);
    }else if(age>=profile.delay+profile.dash+profile.hold+profile.returnTime)record.lastStartle=pulse;
  }
  if(!record.scattering)return;
  record.feedingPitch=0;record.levelHold=false;
  record.forageTurnRate=record.forageLookAheadTurnRate=0;
}
