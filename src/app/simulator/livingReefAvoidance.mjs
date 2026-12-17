// Conservative swept horizontal capsules with separate vertical envelopes.
// Coordinates and velocities use metres and seconds; inputs are frame snapshots.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function pointSegment(px,pz,ax,az,bx,bz){
  const dx=bx-ax,dz=bz-az,t=clamp(((px-ax)*dx+(pz-az)*dz)/(dx*dx+dz*dz||1),0,1);
  return (px-ax-t*dx)**2+(pz-az-t*dz)**2;
}
function segmentDistance(a,b,t){
  const ax=a.x+a.vx*t,az=a.z+a.vz*t,bx=b.x+b.vx*t,bz=b.z+b.vz*t;
  const ah=a.halfLength??0,bh=b.halfLength??0;
  const ax0=ax-a.fx*ah,az0=az-a.fz*ah,ax1=ax+a.fx*ah,az1=az+a.fz*ah;
  const bx0=bx-b.fx*bh,bz0=bz-b.fz*bh,bx1=bx+b.fx*bh,bz1=bz+b.fz*bh;
  const ux=ax1-ax0,uz=az1-az0,vx=bx1-bx0,vz=bz1-bz0,den=ux*vz-uz*vx;
  if(Math.abs(den)>1e-8){
    const dx=bx0-ax0,dz=bz0-az0,s=(dx*vz-dz*vx)/den,q=(dx*uz-dz*ux)/den;
    if(s>=0&&s<=1&&q>=0&&q<=1)return 0;
  }
  return Math.min(pointSegment(ax0,az0,bx0,bz0,bx1,bz1),pointSegment(ax1,az1,bx0,bz0,bx1,bz1),
    pointSegment(bx0,bz0,ax0,az0,ax1,az1),pointSegment(bx1,bz1,ax0,az0,ax1,az1));
}

export function reefCapsuleDistance(a,b){return Math.sqrt(segmentDistance(a,b,0));}

// Exact minimum of a translating capsule pair over a bounded interval. The
// Minkowski sum of the two center segments is a convex parallelogram; compare
// the relative-motion segment to its four edges, retaining the closest time.
// This catches a long animal's moving tip even when center-closest sampling
// misses the contact. Work is fixed: four edges, no time-stepping search.
const corners=new Float64Array(8);
function sweptDistance(a,b,horizon,out,offset=0){
  const ax=a.fx*(a.halfLength??0),az=a.fz*(a.halfLength??0),bx=b.fx*(b.halfLength??0),bz=b.fz*(b.halfLength??0);
  corners[0]=ax+bx;corners[1]=az+bz;corners[2]=ax-bx;corners[3]=az-bz;
  corners[4]=-ax-bx;corners[5]=-az-bz;corners[6]=-ax+bx;corners[7]=-az+bz;
  const x=b.x-a.x+(b.vx-a.vx)*offset,z=b.z-a.z+(b.vz-a.vz)*offset,dx=(b.vx-a.vx)*horizon,dz=(b.vz-a.vz)*horizon;
  const pathSquared=dx*dx+dz*dz;
  let best=Infinity,time=0,positive=false,negative=false;
  for(let i=0;i<4;i++){
    const j=(i+1)%4,cx=corners[i*2],cz=corners[i*2+1],ex=corners[j*2]-cx,ez=corners[j*2+1]-cz;
    const cross=ex*(z-cz)-ez*(x-cx);positive ||= cross>1e-8;negative ||= cross<-1e-8;
    const den=dx*ez-dz*ex;
    if(Math.abs(den)>1e-10){
      const px=cx-x,pz=cz-z,t=(px*ez-pz*ex)/den,u=(px*dz-pz*dx)/den;
      if(t>=0&&t<=1&&u>=0&&u<=1&&(best>0||t<time)){best=0;time=t;}
    }
    for(let k=0;k<4;k++){
      let t,d;
      if(k<2){t=k;d=pointSegment(x+dx*t,z+dz*t,cx,cz,cx+ex,cz+ez);}
      else{const qx=cx+(k-2)*ex,qz=cz+(k-2)*ez;t=clamp(((qx-x)*dx+(qz-z)*dz)/(pathSquared||1),0,1);d=(qx-x-dx*t)**2+(qz-z-dz*t)**2;}
      if(d<best-1e-10||(Math.abs(d-best)<1e-10&&t<time)){best=d;time=t;}
    }
  }
  if(Math.abs(ax*bz-az*bx)>1e-10&&!(positive&&negative)){best=0;time=0;}
  out.time=offset+time*horizon;out.horizontalDistance=Math.sqrt(best);return out;
}

/** Return zero risk for animals safely separated in depth, even on one pixel. */
export function predictReefEncounter(a,b,horizon=5,out={}){
  out.risk=0;out.time=0;out.horizontalDistance=Infinity;
  const dx=b.x-a.x,dz=b.z-a.z,dvx=b.vx-a.vx,dvz=b.vz-a.vz;
  const radius=a.radius+b.radius+.45;
  const reach=(a.halfLength??0)+(b.halfLength??0)+radius+Math.hypot(dvx,dvz)*horizon;
  if(dx*dx+dz*dz>reach*reach)return out;
  const separation=(a.avoidanceHalfHeight??a.halfHeight)+(b.avoidanceHalfHeight??b.halfHeight)+.85;
  const y=a.y-b.y,dy=(a.vy??0)-(b.vy??0);
  let start=0,end=horizon;
  if(Math.abs(dy)<1e-8){if(Math.abs(y)>separation+.25)return out;}
  else{
    const t0=(-separation-.25-y)/dy,t1=(separation+.25-y)/dy;
    start=Math.max(0,Math.min(t0,t1));end=Math.min(horizon,Math.max(t0,t1));
    if(start>end)return out;
  }
  sweptDistance(a,b,end-start,out,start);
  const distance=out.horizontalDistance,at=out.time;
  if(distance>=radius+.75)return out;
  const vertical=(a.y+(a.vy??0)*at)-(b.y+(b.vy??0)*at);
  out.separation=separation;out.predictedOtherY=b.y+(b.vy??0)*Math.min(at,2);
  out.verticalDistance=Math.abs(vertical);
  if(Math.abs(vertical)>=separation+.65)return out;
  const h=clamp((radius+.75-distance)/.75,0,1),v=clamp((separation+.65-Math.abs(vertical))/.65,0,1);
  out.risk=h*v*(1-.55*at/horizon);
  return out;
}

/** Nearest reachable vertical gap among all approaching envelopes. */
export function reefClearDepth(self,threats,minY,maxY,preferred,out={}){
  out.risk=0;out.height=preferred;out.feasible=true;
  if(!threats.length)return out;
  const candidates=[clamp(preferred,minY,maxY),clamp(self.y,minY,maxY),minY,maxY];
  let primary=threats[0];
  for(const threat of threats){
    if(threat.risk>primary.risk)primary=threat;
    candidates.push(clamp(threat.y-threat.separation-.12,minY,maxY),clamp(threat.y+threat.separation+.12,minY,maxY));
    out.risk=Math.max(out.risk,threat.risk);
  }
  const direction=primary.side??(Math.abs(self.y-primary.y)>.35?Math.sign(self.y-primary.y):String(self.key)<String(primary.key)?1:-1);
  const primaryGoal=primary.y+direction*primary.separation;
  if(primaryGoal<minY||primaryGoal>maxY){
    // Keep the established upper/lower ordering at a boundary. Sending both
    // equal-depth peers to the same alternate gap would preserve a collision.
    const bounded=clamp(primaryGoal,minY,maxY);
    const crosses=threats.some(threat=>{
      const side=threat.side??(Math.abs(self.y-threat.y)>.35?Math.sign(self.y-threat.y):String(self.key)<String(threat.key)?1:-1);
      return (bounded-threat.y)*side<0;
    });
    if(!crosses){out.height=bounded;out.feasible=false;return out;}
    // A blocked boundary still needs the combined-gap search. Holding the
    // current height blindly can let another approaching envelope close on it.
  }
  let best=Infinity;
  for(const height of candidates){
    let overlap=0;
    for(const threat of threats)overlap+=Math.max(0,threat.separation-Math.abs(height-threat.y))*(.3+threat.risk);
    // Preserve ordering against every encounter, not only the strongest one.
    // Otherwise two secondary peers can exchange depth lanes into one another.
    let crossesPeer=false;
    for(const threat of threats){const side=threat.side??(Math.abs(self.y-threat.y)>.35?Math.sign(self.y-threat.y):String(self.key)<String(threat.key)?1:-1);if((height-threat.y)*side<0){crossesPeer=true;break;}}
    if(crossesPeer)continue;
    const score=overlap*100+Math.abs(height-self.y)+Math.abs(height-preferred)*.2;
    if(score<best){best=score;out.height=height;out.feasible=overlap<1e-8;}
  }
  if(!Number.isFinite(best)){out.height=clamp(self.y,minY,maxY);out.feasible=false;}
  return out;
}

/** Stable reciprocal yielding: nearby equal-depth peers choose opposite sides. */
export function reefVerticalYield(a,b,encounter,minY,maxY){
  const difference=a.y-b.y;
  const side=Math.abs(difference)>.35?Math.sign(difference):String(a.key)<String(b.key)?1:-1;
  const goal=encounter.predictedOtherY+side*encounter.separation;
  return {height:clamp(goal,minY,maxY),side,feasible:goal>=minY&&goal<=maxY};
}
