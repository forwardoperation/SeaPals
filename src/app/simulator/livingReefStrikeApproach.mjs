const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const STRIKE_TURN=.5;

// A quintic Bezier supplies position, velocity and acceleration from the same
// curve. Matching those at the joins prevents a last-frame heading snap.
function segment(T,p0,v0,a0,p1,v1,a1,seconds){
  const c=[p0.clone(),p0.clone().addScaledVector(v0,seconds/5),
    p0.clone().addScaledVector(v0,2*seconds/5).addScaledVector(a0,seconds*seconds/20),
    p1.clone().addScaledVector(v1,-2*seconds/5).addScaledVector(a1,seconds*seconds/20),
    p1.clone().addScaledVector(v1,-seconds/5),p1.clone()];
  const v=c.slice(1).map((p,i)=>p.clone().sub(c[i]).multiplyScalar(5/seconds));
  const a=v.slice(1).map((p,i)=>p.clone().sub(v[i]).multiplyScalar(4/seconds));
  const polynomial=(points,t,out)=>{
    const n=points.length-1,s=1-t;out.set(0,0,0);let binomial=1;
    for(let i=0;i<=n;i++){
      out.addScaledVector(points[i],binomial*s**(n-i)*t**i);
      binomial=binomial*(n-i)/(i+1);
    }
  };
  return {controls:c,sample(age,p,velocity,acceleration){
    const t=clamp(age/seconds,0,1);polynomial(c,t,p);polynomial(v,t,velocity);polynomial(a,t,acceleration);
  }};
}

/** Depart in the live swimming direction, turn beyond the selected frustum
 * side, then meet the strike pass at its exact position and tangent. */
export function strikeExitSide({THREE:T,camera,position,velocity,seed=.5}){
  const right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
  const lateral=velocity?.dot(right)??0;
  if(Math.abs(lateral)>.04)return Math.sign(lateral);
  const x=position?.clone().sub(camera.position).dot(right)??0;
  return Math.abs(x)>.05?Math.sign(x):seed>.5?1:-1;
}

export function createStrikeApproach({THREE:T,camera,position,velocity,span,side,pass}){
  const right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0),forward=camera.getWorldDirection(new T.Vector3());
  const depth=position.clone().sub(camera.position).dot(forward);
  if(!Number.isFinite(depth)||depth<camera.near||depth>camera.far)return null;
  const start=pass(0),end=start.source.clone(),endVelocity=start.velocity.clone(),endAcceleration=start.acceleration.clone();
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const plane=frustum.planes[side>0?0:1];
  const support=span*.60+.08;
  const clear=position.clone();
  // Keep the outward tangent in the camera plane; perspective depth therefore
  // remains positive and a departing animal cannot veer through the lens.
  const outside=Math.max(0,(plane.distanceToPoint(clear)+support)/Math.max(.1,-side*plane.normal.dot(right)));
  clear.addScaledVector(right,side*outside);
  const departure=clamp(.84+outside/Math.max(5,span*4)*.10,.86,1.22),turn=STRIKE_TURN;
  const launch=velocity?.clone()??right.clone().multiplyScalar(side*Math.max(.25,span*.3));
  if(launch.lengthSq()<1e-8)launch.copy(right).multiplyScalar(side*.15);
  const outward=right.clone().multiplyScalar(side*Math.max(launch.length(),outside/departure*.85,span*.65));
  const zero=new T.Vector3(),depart=segment(T,position,launch,zero,clear,outward,zero,departure);
  const turnaround=segment(T,clear,outward,zero,end,endVelocity,endAcceleration,turn);
  // All six controls lie beyond the same half-space, so the entire turn is
  // offscreen, not just its endpoints. The outward/inward endpoint tangents
  // take the inner controls further away from the image.
  const turnClearance=Math.min(...turnaround.controls.map(p=>-plane.distanceToPoint(p)));
  const sample={source:new T.Vector3(),velocity:new T.Vector3(),acceleration:new T.Vector3(),direction:new T.Vector3()};
  return {duration:departure+turn,departure,turn,side,plane,support,turnClearance,
    sample(age){
      if(age<departure){depart.sample(Math.max(0,age),sample.source,sample.velocity,sample.acceleration);sample.phase='departing';}
      else{turnaround.sample(age-departure,sample.source,sample.velocity,sample.acceleration);sample.phase='turning';}
      sample.speed=sample.velocity.length();sample.direction.copy(sample.velocity).normalize();return sample;
    }};
}

/** Continue the exit, arc back toward the living route, then remove the
 * correction with zero position/velocity/acceleration error at the join. */
export function createStrikeRejoin({THREE:T,camera,position,velocity,acceleration,span}){
  const start=position.clone(),launch=velocity.clone(),initialAcceleration=acceleration?.clone()??new T.Vector3();
  const arc=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1).multiplyScalar(Math.max(.16,span*.38));
  const seconds=2.4,p=new T.Vector3(),v=new T.Vector3();
  return {seconds,sample(age,normalPosition,normalVelocity){
    const t=clamp(age,0,seconds),u=t/seconds,q=u*u*u*(10+u*(-15+6*u)),rate=30*u*u*(1-u)*(1-u)/seconds;
    const decay=Math.exp(-t/.3);
    p.copy(start).addScaledVector(launch,t).addScaledVector(initialAcceleration,.3*(t-.3*(1-decay)));
    v.copy(launch).addScaledVector(initialAcceleration,.3*(1-decay));
    const bend=64*u*u*u*(1-u)**3,bendRate=192*u*u*(1-u)**2*(1-2*u)/seconds;
    normalVelocity.multiplyScalar(q).addScaledVector(v,1-q).addScaledVector(normalPosition,rate).addScaledVector(p,-rate).addScaledVector(arc,bendRate);
    normalPosition.multiplyScalar(q).addScaledVector(p,1-q).addScaledVector(arc,bend);
  }};
}
