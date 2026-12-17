// Deliberate reef visits use cached C2 curves, never the game's random stream.
// Coordinates and terrain samples are world metres in either reef camera.
const TAU=Math.PI*2;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const random=n=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v);};
const ease=u=>u*u*u*(10+u*(-15+6*u));
const easeDerivative=u=>30*u*u*(1-u)*(1-u);
const TURN_RAMP=.22;
function turnEase(u){
  if(u<TURN_RAMP){const s=u/TURN_RAMP;return TURN_RAMP*(s*s*s-.5*s**4)/(1-TURN_RAMP);}
  if(u>1-TURN_RAMP){const s=(1-u)/TURN_RAMP;return 1-TURN_RAMP*(s*s*s-.5*s**4)/(1-TURN_RAMP);}
  return (u-TURN_RAMP*.5)/(1-TURN_RAMP);
}
function turnDerivative(u){const s=Math.min(1,u/TURN_RAMP,(1-u)/TURN_RAMP);return s*s*(3-2*s)/(1-TURN_RAMP);}
function turnSecond(u){
  if(u>=TURN_RAMP&&u<=1-TURN_RAMP)return 0;
  const s=(u<TURN_RAMP?u:1-u)/TURN_RAMP;
  return (u<TURN_RAMP?1:-1)*6*s*(1-s)/TURN_RAMP/(1-TURN_RAMP);
}
function turnComponent(leg,u,axis){
  const s=ease(u),angle=leg.heading0+leg.turnAngle*turnEase(u);
  const speed=leg.speed0+(leg.speed1-leg.speed0)*s+leg.turnRadius*Math.abs(leg.turnAngle)*turnDerivative(u)/leg.duration;
  return speed*(axis===0?Math.cos(angle):Math.sin(angle));
}
const profiles=Object.freeze({
  tang:{speed:.44,inspect:3.6,clearance:.045,crest:.72,weave:.70},
  parrotfish:{speed:.37,inspect:5.2,clearance:.045,crest:.92,weave:.52},
  angelfish:{speed:.33,inspect:4.4,clearance:.20,crest:.50,weave:.92},
  butterflyfish:{speed:.39,inspect:3.8,clearance:.13,crest:.68,weave:.65},
  picker:{speed:.39,inspect:4.2,clearance:.15,crest:.32,weave:.65},
  browser:{speed:.26,inspect:5.4,clearance:.18,crest:.42,weave:.58},
  shoalResident:{speed:.52,inspect:2.6,clearance:.28,crest:.82,weave:1.1},
  territorial:{speed:.42,inspect:2.5,clearance:.09,crest:.65,weave:.48},
  clownfish:{speed:.38,inspect:1.9,clearance:.025,crest:.65,weave:.30},
  lionfish:{speed:.31,inspect:3.4,clearance:.055,crest:0,weave:.38},
  grouper:{speed:.23,inspect:12.5,clearance:.12,crest:0,weave:.32},
});
export function reefForageProfile(entry={}){
  const id=String(entry.cardId??'');
  if(/goliath-grouper/.test(id))return 'grouper';
  if(entry.species!=='fish'||entry.large)return null;
  if(/lionfish/.test(id))return 'lionfish';
  if(/hogfish|triggerfish/.test(id))return 'picker';
  if(/cowfish|porcupine|puffer/.test(id))return 'browser';
  if(/clownfish/.test(id))return 'clownfish';
  if(/sargeant-major|sergeant-major|damselfish|cleaner-wrasse|goby|blenny/.test(id))return 'territorial';
  if(/grunt/.test(id))return 'shoalResident';
  if(/parrotfish/.test(id))return 'parrotfish';
  if(/angelfish|bannerfish/.test(id))return 'angelfish';
  if(/butterflyfish|spotfin|wrasse/.test(id))return 'butterflyfish';
  if(/tang|surgeonfish/.test(id))return 'tang';
  return null;
}

// Quintic Hermite basis with zero endpoint acceleration. All adjacent legs
// share their endpoint position/velocity, including long grouper holds.
export function sampleReefForageLeg(leg,age,position,velocity,acceleration){
  const u=clamp((age-leg.start)/leg.duration,0,1),u2=u*u,u3=u2*u,u4=u3*u,u5=u4*u;
  const h0=1-10*u3+15*u4-6*u5,h1=10*u3-15*u4+6*u5;
  const g0=u-6*u3+8*u4-3*u5,g1=-4*u3+7*u4-3*u5;
  const dh0=(-30*u2+60*u3-30*u4)/leg.duration,dh1=-dh0;
  const dg0=1-18*u2+32*u3-15*u4,dg1=-12*u2+28*u3-15*u4;
  position.copy(leg.a).multiplyScalar(h0).addScaledVector(leg.b,h1).addScaledVector(leg.va,g0*leg.duration).addScaledVector(leg.vb,g1*leg.duration);
  velocity.copy(leg.a).multiplyScalar(dh0).addScaledVector(leg.b,dh1).addScaledVector(leg.va,dg0).addScaledVector(leg.vb,dg1);
  if(acceleration){
    const d2h0=(-60*u+180*u2-120*u3)/(leg.duration*leg.duration),d2g0=(-36*u+96*u2-60*u3)/leg.duration,d2g1=(-24*u+84*u2-60*u3)/leg.duration;
    acceleration.copy(leg.a).multiplyScalar(d2h0).addScaledVector(leg.b,-d2h0).addScaledVector(leg.va,d2g0).addScaledVector(leg.vb,d2g1);
  }
  if(leg.turnTable){
    const index=Math.min(127,Math.floor(u*128)),lo=index/128,span=u-lo;
    for(let axis=0;axis<2;axis++){
      const integral=span*leg.duration/6*(turnComponent(leg,lo,axis)+4*turnComponent(leg,lo+span/2,axis)+turnComponent(leg,u,axis));
      const key=axis===0?'x':'z';position[key]=leg.a[key]+leg.turnTable[index*2+axis]+integral;velocity[key]=turnComponent(leg,u,axis);
    }
    if(acceleration){
      const s=ease(u),ds=easeDerivative(u),angular=turnDerivative(u),angularRate=turnSecond(u),angle=leg.heading0+leg.turnAngle*turnEase(u);
      const speed=leg.speed0+(leg.speed1-leg.speed0)*s+leg.turnRadius*Math.abs(leg.turnAngle)*angular/leg.duration;
      const speedRate=((leg.speed1-leg.speed0)*ds+leg.turnRadius*Math.abs(leg.turnAngle)*angularRate/leg.duration)/leg.duration;
      const yawRate=leg.turnAngle*angular/leg.duration;
      acceleration.x=speedRate*Math.cos(angle)-speed*Math.sin(angle)*yawRate;
      acceleration.z=speedRate*Math.sin(angle)+speed*Math.cos(angle)*yawRate;
    }
  }
  // A terrain-clearance arch also has zero value/velocity/acceleration at both
  // ends, so raised rock or a colony never introduces a vertical join/pop.
  const arch=64*u3*(1-u)**3;
  position.y+=leg.lift*arch;
  velocity.y+=leg.lift*192*u2*(1-u)**2*(1-2*u)/leg.duration;
  if(acceleration)acceleration.y+=leg.lift*192*(2*u*(1-u)*(1-2*u)**2-2*u2*(1-u)**2)/(leg.duration*leg.duration);
  return leg;
}

export function createReefForage({THREE:T}){
  let habitat=null,disposed=false;
  const point=new T.Vector3(),velocity=new T.Vector3(),forward=new T.Vector3(),right=new T.Vector3();
  const currentAcceleration=new T.Vector3();
  const futurePoint=new T.Vector3(),futureVelocity=new T.Vector3(),futureAcceleration=new T.Vector3();
  function floor(x,z){const y=habitat?.floor?.(x,z);return Number.isFinite(y)?y:0;}
  function sites(){return (habitat?.corals??[]).filter(site=>Number.isFinite(site.x)&&Number.isFinite(site.y)&&Number.isFinite(site.z));}
  function dimensions(site){return {radius:Math.max(.08,site.radius??0,site.targetRadius??0),height:Math.max(.08,site.height??0,site.targetHeight??0)};}
  const local=profile=>profile===profiles.clownfish||profile===profiles.territorial||profile===profiles.lionfish;
  const isHost=site=>(habitat?.anemones??[]).some(host=>host.id===site?.id);
  const grazing=profile=>profile===profiles.tang||profile===profiles.parrotfish;
  function crestAt(site,x,z){
    const d=dimensions(site),radius=Number.isFinite(site.radius)&&site.radius>0?site.radius:0;
    const sample=radius>0?site.surface?.((x-site.x)/radius,(z-site.z)/radius):NaN;
    return Number.isFinite(sample)?sample:site.y+d.height;
  }
  function safeY(x,z,length,profile,includeCorals=true){
    let y=floor(x,z)+Math.max(profile.clearance,length*(profile===profiles.grouper?.18:profile===profiles.lionfish?.24:.14));
    // A lurking grouper shelters below branching crowns. Treat the supplied
    // floor as solid, not the entire cylindrical colony envelope as a wall.
    if(includeCorals&&profile!==profiles.grouper&&profile!==profiles.lionfish&&profile!==profiles.clownfish)for(const site of sites()){
      const d=dimensions(site),distance=Math.hypot(x-site.x,z-site.z),margin=length*(profile===profiles.grouper?.45:.65);
      if(distance<d.radius+margin){
        const fade=ease(clamp((d.radius+margin-distance)/Math.max(.05,margin),0,1));
        y=Math.max(y,site.y+(crestAt(site,x,z)-site.y)*fade+Math.max(profile.clearance,length*.16));
      }
    }
    return y;
  }
  const landingY=(x,z,length,profile)=>safeY(x,z,length,profile)+length*(grazing(profile)||profile===profiles.grouper||profile===profiles.lionfish||profile===profiles.clownfish?.08:.22)+(grazing(profile)||profile===profiles.lionfish||profile===profiles.clownfish?.012:.045);
  function targetFor(site,seed,visit,length,profile,phase){
    const d=dimensions(site),grouper=profile===profiles.grouper;
    let angle=random(seed*173+visit*31)*TAU;
    // On the low camera put the inspection on the visible side of the coral,
    // not behind a baked ledge. The angle varies per visit instead of orbiting.
    if(habitat?.platform&&habitat.camera){
      const camera=habitat.camera;
      angle=Math.atan2(camera.position.z-site.z,camera.position.x-site.x)+(random(seed*47+visit*7)-.5)*1.5;
    }
    if(profile===profiles.clownfish&&isHost(site)){
      const sheltered=phase==='shelter',radius=sheltered?d.radius*(.20+.12*random(seed+visit)):d.radius+length*(.40+.40*random(seed*5+visit));
      const result=new T.Vector3(site.x+Math.cos(angle)*radius,0,site.z+Math.sin(angle)*radius);
      result.y=sheltered?site.y+Math.max(d.height*.35,length*.25):site.y+d.height+length*(.18+.15*random(seed*7+visit));
      result.y=Math.max(result.y,floor(result.x,result.z)+length*.20);
      return result;
    }
    const crest=!grouper&&random(seed*79+visit*13)<profile.crest;
    const standoff=crest?d.radius*(.32+.35*random(seed+visit)):
      d.radius+length*(grouper?1.55:profile===profiles.lionfish?.65:profile===profiles.territorial?.50:.85)+.10;
    const side=phase==='weave'?(seed>.5?1:-1)*.78:0;
    const result=new T.Vector3(site.x+Math.cos(angle+side)*standoff,0,site.z+Math.sin(angle+side)*standoff);
    result.y=crest?crestAt(site,result.x,result.z)+Math.max(profile.clearance,length*(grazing(profile)?.16:.24)):
      Math.max(site.y+Math.min(d.height*.45,length*.28),floor(result.x,result.z))+Math.max(profile.clearance,length*.20);
    if(!grouper&&profile!==profiles.lionfish)result.y=Math.max(result.y,site.y+d.height+Math.max(profile.clearance,length*.16));
    result.y=Math.max(result.y,landingY(result.x,result.z,length,profile));
    if(profile===profiles.territorial)result.y=Math.max(result.y,site.y+d.height+Math.max(profile.clearance,length*.16)+length*.22+.045);
    if(profile===profiles.lionfish)result.y=landingY(result.x,result.z,length,profile)+length*(.03+.12*random(seed*23+visit));
    // Keep a whole model in front of the actual low camera. This is framing,
    // not a pursuit target, and is evaluated only while planning a new leg.
    if(habitat?.platform&&habitat.camera){
      habitat.camera.getWorldDirection(forward);forward.y=0;forward.normalize();
      const viewDepth=(result.x-habitat.camera.position.x)*forward.x+(result.z-habitat.camera.position.z)*forward.z;
      // A grouper shelters along the back lip of the ledge. Leave room for
      // its whole flank to turn there when a new colony fills the foreground.
      const near=grouper?Math.max(4.15,length*2.65):Math.max(length*2.1,.75);
      if(viewDepth<near)result.addScaledVector(forward,near-viewDepth);
      if(grouper)result.y=landingY(result.x,result.z,length,profile)+length*.055;
      else if(viewDepth<near)result.y=Math.max(result.y,landingY(result.x,result.z,length,profile));
    }
    return result;
  }
  function fallbackSites(length){
    const camera=habitat?.camera;
    if(habitat?.platform&&camera){
      camera.getWorldDirection(forward);forward.y=0;forward.normalize();right.set(forward.z,0,-forward.x);
      return [-1,0,1].map((side,i)=>{
        const p=camera.position.clone().addScaledVector(forward,Math.max(2.5,length*4)+i*.55).addScaledVector(right,side*Math.max(.75,length*2));
        return {id:'reef-ground-'+i,x:p.x,y:floor(p.x,p.z),z:p.z,radius:.25,height:.2};
      });
    }
    return [-1,0,1].map((side,i)=>({id:'reef-ground-'+i,x:side*4,y:floor(side*4,(i-1)*2),z:(i-1)*2,radius:.4,height:.3}));
  }
  function chooseSite(state){
    const available=sites();let pool=available.length?available:fallbackSites(state.length);
    if(state.profile===profiles.clownfish){
      const hosts=(habitat?.anemones??[]).filter(site=>Number.isFinite(site.x)&&Number.isFinite(site.y)&&Number.isFinite(site.z));
      if(hosts.length){
        const home=hosts.find(site=>site.id===state.homeId),paired=hosts.find(site=>String(site.coralId??site.id)===String(state.preferredSite));
        const coral=available.find(site=>String(site.id)===String(state.preferredSite));
        const selected=home??paired??(coral?hosts.reduce((a,b)=>Math.hypot(a.x-coral.x,a.z-coral.z)<=Math.hypot(b.x-coral.x,b.z-coral.z)?a:b):hosts[Math.floor(random(state.seed*109)*hosts.length)]);
        state.homeId=selected.id;return selected;
      }
    }
    if(local(state.profile)){
      const home=pool.find(site=>site.id===state.homeId);
      if(home)return home;
      const preferred=pool.find(site=>String(site.id)===String(state.preferredSite));
      const selected=preferred??pool[Math.floor(random(state.seed*109)*pool.length)];
      state.homeId=selected.id;return selected;
    }
    if(state.visit===0&&state.preferredSite){
      const tied=pool.find(site=>String(site.id)===String(state.preferredSite));if(tied)return tied;
    }
    const previous=state.site?.id;
    if(state.visit>0&&state.leg){
      const roomy=pool.filter(site=>site.id!==previous&&Math.hypot(site.x-state.leg.b.x,site.z-state.leg.b.z)>dimensions(site).radius+state.length*1.5);
      if(roomy.length)pool=roomy;
    }
    let index=Math.floor(random(state.seed*109+state.visit*19)*pool.length);
    if(pool.length>1&&pool[index].id===previous)index=(index+1+Math.floor(random(state.seed*5+state.visit)* (pool.length-1)))%pool.length;
    return pool[index];
  }
  function clearTerrain(leg,state){
    // One broad C2 arch, sampled only while planning. Never add narrow bumps
    // or recursively lengthen a route: both caused abrupt lifts and drift.
    let needed=0;
    for(let i=2;i<15;i++){
      const u=i/16;sampleReefForageLeg(leg,leg.start+u*leg.duration,point,velocity);
      const arch=64*u*u*u*(1-u)**3;
      needed=Math.max(needed,(safeY(point.x,point.z,state.length,state.profile)-point.y)/Math.max(.4,arch));
    }
    const horizontalSpan=leg.turnTable?Math.max(Math.hypot(leg.b.x-leg.a.x,leg.b.z-leg.a.z),leg.turnRadius*Math.abs(leg.turnAngle)):Math.hypot(leg.b.x-leg.a.x,leg.b.z-leg.a.z);
    leg.lift+=clamp(needed,0,Math.min(state.length*.12,horizontalSpan*.035));
    return leg;
  }
  function makeTurn(state,start,a,va,target){
    const heading0=Math.atan2(va.z,va.x),desired=Math.atan2(target.z-a.z,target.x-a.x);
    let angle=Math.atan2(Math.sin(desired-heading0),Math.cos(desired-heading0));
    const targetDistance=Math.hypot(target.x-a.x,target.z-a.z);
    const turnRadius=Math.min(state.length*.85,targetDistance*.30);
    const cruise=state.length*(state.profile===profiles.grouper?.40:clamp(state.profile.speed*2.1,.52,.76));
    // Angular change carries the body along a real arc. The extra speed is
    // radius * angular velocity, so a fish cannot yaw around a fixed point.
    // Its peak is bounded by lengthening the turn, rather than shrinking it.
    let duration=Math.max(state.profile===profiles.grouper?5:2.3,Math.abs(angle)/(1-TURN_RAMP)*turnRadius/cruise,Math.abs(angle)/(1-TURN_RAMP)/(state.profile===profiles.lionfish?.65:local(state.profile)?.9:Infinity));
    const pendingPhase=state.pending?.phase;
    const speed0=Math.hypot(va.x,va.z),speed1=Math.min(state.length*(pendingPhase==='lurk'||pendingPhase==='watch'?.008:pendingPhase==='inspect'?.035:state.profile===profiles.grouper?.055:.15),Math.max(state.length*.008,targetDistance*.035));
    const leg={start,duration,a:a.clone(),b:a.clone(),va:va.clone(),vb:new T.Vector3(Math.cos(desired)*speed1,0,Math.sin(desired)*speed1),
      lift:0,phase:'turn',siteId:state.site?.id,heading0,turnAngle:angle,turnRadius,speed0,speed1,turnTable:new Float64Array(258)};
    const originalSign=Math.sign(angle)||1;
    // Find the forward tangent from the moving arc to the actual target.
    // A bounded coarse sweep handles close targets that a local angle
    // refinement can miss, then bisection gives a stable forward exit.
    function endpoint(candidate,steps=16){
      leg.turnAngle=candidate;
      leg.duration=Math.max(state.profile===profiles.grouper?5:2.3,Math.abs(candidate)/(1-TURN_RAMP)*turnRadius/cruise,Math.abs(candidate)/(1-TURN_RAMP)/(state.profile===profiles.lionfish?.65:local(state.profile)?.9:Infinity));
      let x=a.x,z=a.z;
      for(let i=0;i<steps;i++){
        const lo=i/steps,hi=(i+1)/steps;
        x+=leg.duration/steps/6*(turnComponent(leg,lo,0)+4*turnComponent(leg,(lo+hi)/2,0)+turnComponent(leg,hi,0));
        z+=leg.duration/steps/6*(turnComponent(leg,lo,1)+4*turnComponent(leg,(lo+hi)/2,1)+turnComponent(leg,hi,1));
      }
      const heading=heading0+candidate,dx=target.x-x,dz=target.z-z;
      return {cross:Math.cos(heading)*dz-Math.sin(heading)*dx,along:Math.cos(heading)*dx+Math.sin(heading)*dz};
    }
    let previous=endpoint(0),previousAngle=0;
    for(let step=1;step<=24;step++){
      const candidate=originalSign*(TAU-.04)*step/24,current=endpoint(candidate);
      if(previous.cross*current.cross<=0){
        let lo=previousAngle,hi=candidate,left=previous;
        for(let i=0;i<12;i++){
          const middle=(lo+hi)/2,value=endpoint(middle);
          if(left.cross*value.cross<=0)hi=middle;else{lo=middle;left=value;}
        }
        const solved=(lo+hi)/2;
        if(endpoint(solved).along>state.length*.025){angle=solved;break;}
      }
      previous=current;previousAngle=candidate;
    }
    endpoint(angle);
    for(let i=0;i<128;i++)for(let axis=0;axis<2;axis++){
      const lo=i/128,hi=(i+1)/128;
      leg.turnTable[(i+1)*2+axis]=leg.turnTable[i*2+axis]+leg.duration/128/6*(turnComponent(leg,lo,axis)+4*turnComponent(leg,(lo+hi)/2,axis)+turnComponent(leg,hi,axis));
    }
    leg.b.set(a.x+leg.turnTable[256],a.y,a.z+leg.turnTable[257]);
    const exit=heading0+angle;leg.vb.set(Math.cos(exit)*speed1,0,Math.sin(exit)*speed1);
    const heightChange=clamp(target.y-a.y,-state.length*.40,state.length*.40);
    const turnDistance=Math.max(Math.hypot(leg.b.x-a.x,leg.b.z-a.z),turnRadius*Math.abs(leg.turnAngle));
    leg.b.y=a.y+clamp(heightChange*.55,-turnDistance*.13,turnDistance*.13);
    if(state.profile!==profiles.grouper&&state.profile!==profiles.lionfish)leg.lift=Math.min(turnDistance*.018,state.length*.035)*(heightChange<-.03?-1:1);
    clearTerrain(leg,state);
    return leg;
  }
  function makeLeg(state,start,a,va,b,phase,duration){
    // Keep the real destination. Projecting it onto the previous heading
    // sent long glides out of the visible reef after a turn.
    b=b.clone();
    if(state.profile===profiles.lionfish){
      const rise=Math.hypot(b.x-a.x,b.z-a.z)*.25;
      b.y=a.y+clamp(b.y-a.y,-rise,rise);
    }
    const d=b.clone().sub(a),distance=d.length();
    const speed=phase==='travel'||phase==='shelter'||phase==='emerge'?state.profile.speed*state.length:
      phase==='lurk'||phase==='watch'||phase==='shelter-hold'?state.length*.018:state.length*.065;
    duration=duration??clamp(distance/Math.max(.06,speed)*1.4,phase==='travel'?3.5:2,phase==='travel'?22:14);
    const initialSpeed=va.length();
    // Bound the tangent handle instead of extending the destination.
    if(initialSpeed>0)duration=Math.min(duration,Math.max(1.4,distance/initialSpeed*.85));
    const tangent=d.clone().normalize();
    // Slow inspection exits keep head motion readable without freezing the
    // skeletal gait. Endpoints never require an instantaneous turnaround.
    const ambush=state.profile===profiles.grouper||state.profile===profiles.lionfish;
    const desiredEnd=state.length*(phase==='travel'?(ambush?.012:.06):phase==='turn'?.15:phase==='weave'?.10:phase==='lurk'||phase==='watch'||phase==='shelter-hold'?.008:.035);
    const endSpeed=Math.min(desiredEnd,distance/Math.max(1,duration)*.8);
    const vb=tangent.multiplyScalar(endSpeed);
    if(ambush&&(phase==='travel'||phase==='lurk'||phase==='watch')){
      vb.y=0;
      vb.normalize().multiplyScalar(endSpeed);
    }
    const leg={start,duration,a:a.clone(),b,va:va.clone(),vb,lift:0,phase,siteId:state.site?.id};
    clearTerrain(leg,state);
    return leg;
  }
  function nextLeg(state){
    const old=state.leg,start=old.start+old.duration,a=old.b,va=old.vb;
    let phase,b,duration;
    if(old.phase==='turn'&&state.pending){
      ({b,phase,duration}=state.pending);state.pending=null;
    }
    else if(old.phase==='shelter'){
      phase='shelter-hold';duration=1.3+random(state.seed*19+state.visit)*1.4;
      b=a.clone().addScaledVector(va.clone().setY(0).normalize(),state.length*.06);
    }else if(old.phase==='shelter-hold'){
      phase='emerge';state.visit++;state.site=chooseSite(state);
      b=targetFor(state.site,state.seed,state.visit,state.length,state.profile,phase);
    }else if(old.phase==='travel'||old.phase==='emerge'){
      phase=state.profile===profiles.grouper?'lurk':state.profile===profiles.lionfish?'watch':'inspect';
      duration=state.profile.inspect*(.8+random(state.seed*31+state.visit)*.5);
      // Inspect along the crest/side with a short purposeful glide. A grouper
      // barely advances while watching cover, then makes a separate move.
      b=a.clone().addScaledVector(va.clone().normalize(),state.length*(phase==='lurk'?.13:phase==='watch'?.20:.28));
      if(phase==='lurk'||phase==='watch'){
        b.y=a.y;
        for(let attempt=0;attempt<4&&safeY(b.x,b.z,state.length,state.profile)>a.y-.015;attempt++)b.lerp(a,.65);
      }else b.y=a.y;
    }else if(old.phase==='inspect'&&state.profile===profiles.clownfish&&isHost(state.site)){
      phase='shelter';b=targetFor(state.site,state.seed,state.visit,state.length,state.profile,phase);
    }else if(old.phase==='inspect'){
      phase='weave';
      const heading=Math.atan2(va.z,va.x)+(random(state.seed*17+state.visit)-.5)*.8;
      b=a.clone().add(new T.Vector3(Math.cos(heading),0,Math.sin(heading)).multiplyScalar(state.length*.48));
      b.y=a.y+state.length*(random(state.seed*29+state.visit)-.5)*.05;duration=3.2;
    }else{
      phase='travel';state.visit++;state.site=chooseSite(state);
      b=targetFor(state.site,state.seed,state.visit,state.length,state.profile,phase);
    }
    if(local(state.profile)&&phase==='travel'&&old.phase!=='turn'){
      // A territory is not a pivot point. Prefer a separated destination
      // inside the same patch when a new random perch is beside our nose.
      let separation=Math.hypot(b.x-a.x,b.z-a.z);
      for(let choice=1;choice<=6&&separation<state.length*1.4;choice++){
        const candidate=targetFor(state.site,state.seed,state.visit+choice*13,state.length,state.profile,phase);
        const distance=Math.hypot(candidate.x-a.x,candidate.z-a.z);
        if(distance>separation){b=candidate;separation=distance;}
      }
    }
    // If the next patch is behind, insert a generous lateral turning point
    // before approaching it. A single U-turn is not a repeated circular route.
    const to=b.clone().sub(a),direction=va.clone().normalize();
    const horizontalTo=to.clone().setY(0).normalize(),horizontalDirection=direction.clone().setY(0).normalize();
    if((phase==='travel'||phase==='shelter'||phase==='emerge')&&to.length()>.01&&horizontalDirection.dot(horizontalTo)<Math.cos(.10)&&old.phase!=='turn'){
      state.pending={b,phase,duration};state.leg=makeTurn(state,start,a,va,b);return;
    }
    state.leg=makeLeg(state,start,a,va,b,phase,duration);
  }
  function queuedLeg(state){
    if(!state.queued){
      // Plan once before the join. The rig and route then anticipate the same
      // immutable curve even while live coral dimensions keep refreshing.
      const queued={...state,queued:null,pending:state.pending?{...state.pending,b:state.pending.b.clone()}:null};
      nextLeg(queued);state.queued=queued;
    }
    return state.queued.leg;
  }
  const yawRate=(v,a)=>(v.z*a.x-v.x*a.z)/Math.max(1e-12,v.x*v.x+v.z*v.z);
  return {
    setReefSites(next){if(!disposed)habitat=next??null;},
    enabled(entry){return !disposed&&!!(habitat?.platform||habitat?.overhead)&&!!reefForageProfile(entry);},
    sample(record,entry,{age,bodyLength,position,velocity:outVelocity}){
      if(disposed)return null;
      const name=reefForageProfile(entry),profile=profiles[name];if(!profile)return null;
      let state=record.forage;
      if(!state){
        state={profile,name,length:bodyLength,seed:entry.seed??.5,preferredSite:entry.coralId,visit:0,site:null,leg:null};state.site=chooseSite(state);
        const b=targetFor(state.site,state.seed,0,state.length,profile,'travel');
        const origin=record.approachOrigin;
        const angle=origin&&Number.isFinite(origin.x)&&Number.isFinite(origin.z)?
          Math.atan2(b.z-origin.z,b.x-origin.x)+(random(state.seed*37)>.5?1:-1)*(profile===profiles.grouper?.35:.8+random(state.seed*41)*.25):random(state.seed*37)*TAU;
        const direction=new T.Vector3(Math.cos(angle),0,Math.sin(angle));
        const a=b.clone().addScaledVector(direction,-bodyLength*.8);a.y=Math.max(a.y,landingY(a.x,a.z,bodyLength,profile));
        state.leg=makeLeg(state,0,a,direction.multiplyScalar(profile.speed*bodyLength*.25),b,'travel');record.forage=state;
      }
      // A suspended tab can jump far forward. Bound catch-up work; normal
      // playback consumes one cached leg every few seconds, never per frame.
      let iterations=0;
      while(age>state.leg.start+state.leg.duration&&iterations++<128){
        if(state.queued){const queued=state.queued;Object.assign(state,queued);state.queued=null;}
        else nextLeg(state);
      }
      if(iterations>=128&&age>state.leg.start+state.leg.duration)state.leg.start=age;
      sampleReefForageLeg(state.leg,age,position,outVelocity,currentAcceleration);
      const lookAhead=age+.35,lookLeg=lookAhead>state.leg.start+state.leg.duration?queuedLeg(state):state.leg;
      sampleReefForageLeg(lookLeg,lookAhead,futurePoint,futureVelocity,futureAcceleration);
      const horizontal=Math.hypot(outVelocity.x,outVelocity.z),speed=outVelocity.length();
      record.forageTurnRate=yawRate(outVelocity,currentAcceleration);
      record.forageLookAheadTurnRate=yawRate(futureVelocity,futureAcceleration);
      record.forageSpeedChange=outVelocity.dot(currentAcceleration)/Math.max(1e-9,speed*state.length);
      record.forageLookAheadSpeed=futureVelocity.length()/state.length;
      record.forageTurnRadius=Math.abs(record.forageTurnRate)>1e-5?horizontal/Math.abs(record.forageTurnRate):Infinity;
      const horizontalRate=(outVelocity.x*currentAcceleration.x+outVelocity.z*currentAcceleration.z)/Math.max(1e-9,horizontal);
      record.foragePitchRate=(horizontal*currentAcceleration.y-outVelocity.y*horizontalRate)/Math.max(1e-12,speed*speed);
      record.foragePhase=state.leg.phase;record.forageSite=state.leg.siteId;record.forageVisit=state.visit;
      record.levelHold=state.leg.phase==='lurk'||state.leg.phase==='watch'||state.leg.phase==='shelter-hold';
      record.forageTerritory=local(profile)?state.homeId??null:null;
      record.forageShelter=0;
      if(profile===profiles.clownfish&&isHost(state.site)){
        const site=state.site,d=dimensions(site),radial=Math.hypot(position.x-site.x,position.z-site.z);
        record.forageShelter=(1-ease(clamp((position.y-site.y-d.height*.35)/(d.height*.65),0,1)))*(1-ease(clamp((radial-d.radius*.35)/Math.max(.01,d.radius*.65),0,1)));
      }
      record.feedingPitch=0;
      if(state.leg.phase==='inspect'&&grazing(profile)){
        const u=clamp((age-state.leg.start)/state.leg.duration,0,1);
        const nip=(center,radius)=>{const s=(u-center)/radius;return Math.abs(s)<1?(1-s*s)**3:0;};
        record.feedingPitch=profile===profiles.parrotfish?-.26*(nip(.32,.21)+nip(.73,.20)):-.22*nip(.52,.33);
      }
      return state;
    },
    dispose(){disposed=true;habitat=null;},
  };
}
