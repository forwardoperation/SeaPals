const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const ease=u=>u*u*u*(10+u*(-15+6*u));
const slope=u=>30*u*u*(1-u)*(1-u);
const sections=[[0,1],[.20,1],[.36,.80],[.47,.32]];

/** A PLAY entrance joins the already sampled living route. The correction and
 * its first two derivatives vanish at the join, preserving the normal lane. */
export function createCruiseArrival({THREE:T,camera,length,seconds,seed,normalPosition,nominalSpeed,platform=false,floor=()=>0,radius=length*.13,halfHeight=length*.10}){
 camera.updateWorldMatrix(true,false);
 const cameraForward=camera.getWorldDirection(new T.Vector3()),right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0),cameraUp=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
 const start=new T.Vector3(),entryVelocity=new T.Vector3(),gatePoint=new T.Vector3(),gateNormal=new T.Vector3();
 const side=seed>.5?-1:1,sideGate=camera.isOrthographicCamera||Math.abs(cameraForward.y)>.75;
 const speed=Math.max(.18,nominalSpeed??length*.24),near=camera.near??.1;
 if(sideGate){
  // Looking up/down, the camera itself is far outside the swimming column.
  // Enter across its visible rim at the animal's natural water level instead.
  const viewDistance=Math.abs(cameraForward.y)>.75?(normalPosition.y-camera.position.y)/cameraForward.y:
   normalPosition.clone().sub(camera.position).dot(cameraForward);
  const center=camera.position.clone().addScaledVector(cameraForward,Math.max(near,viewDistance));center.y=normalPosition.y;
  const halfWidth=camera.isOrthographicCamera?(camera.right-camera.left)/(2*(camera.zoom??1)):Math.max(near,viewDistance)/camera.projectionMatrix.elements[0];
  const halfHeight=camera.isOrthographicCamera?(camera.top-camera.bottom)/(2*(camera.zoom??1)):Math.max(near,viewDistance)/camera.projectionMatrix.elements[5];
  center.addScaledVector(cameraUp,(seed-.5)*halfHeight*.42);center.y=normalPosition.y;
  gatePoint.copy(center).addScaledVector(right,side*halfWidth);gateNormal.copy(right).multiplyScalar(-side);
  start.copy(gatePoint).addScaledVector(right,side*(length*.54+near));
  entryVelocity.copy(gateNormal).multiplyScalar(Math.max(speed,length*.12));
 }else{
  const flat=cameraForward.clone().setY(0).normalize();
  // Keep a whale's underside clear of the ledge while allowing its flank to
  // pass close above the viewer. The lane's own depth takes over gradually.
  const floorY=floor(camera.position.x,camera.position.z),clearance=length*.15+.10;
  const launchY=platform?Math.max(Number.isFinite(floorY)?floorY+clearance:camera.position.y,camera.position.y+length*.15+near*.54):normalPosition.y;
  const back=length*.509+(near+(launchY-camera.position.y)*cameraForward.y)/Math.max(.2,Math.hypot(cameraForward.x,cameraForward.z));
  start.copy(camera.position).addScaledVector(flat,-back).addScaledVector(right,(seed-.5)*length*.13);start.y=launchY;
  gatePoint.copy(camera.position);gateNormal.copy(cameraForward);
  entryVelocity.copy(flat).multiplyScalar(speed*.90);
 }
 const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
 // The passing animal clears the lens before it banks toward the far lane.
 // Otherwise even a small early yaw can swing a whale's nose off screen.
 const gateTravel=platform&&!sideGate?clamp(length/14,.13,.25):0;
 const surge=gateTravel?Math.max(0,length*.123/entryVelocity.length()-1):0;
 return {cruise:true,start,entryVelocity,seconds,gatePoint,gateNormal,gate:sideGate?'side':'camera',gateThreshold:sideGate?0:near,length,frustum,gateTravel,surge,
  radius:Math.min(radius,length*.11),halfHeight:Math.min(halfHeight,length*.08),forward:new T.Vector3(),right:new T.Vector3(),up:new T.Vector3(),section:new T.Vector3()};
}

export function sampleCruiseArrival(arrival,age,position,velocity){
 const u=clamp(age/arrival.seconds,0,1);
 if(arrival.endPosition){
  const blend=ease(u),rate=slope(u)/arrival.seconds;
  const u2=u*u,u3=u2*u,u4=u3*u,u5=u4*u,D=arrival.seconds;
  const g0=u-6*u3+8*u4-3*u5,g1=-4*u3+7*u4-3*u5,a1=.5*u3-u4+.5*u5;
  position.copy(arrival.start).multiplyScalar(1-blend).addScaledVector(arrival.endPosition,blend).addScaledVector(arrival.entryVelocity,g0*D).addScaledVector(arrival.endVelocity,g1*D).addScaledVector(arrival.endAcceleration,a1*D*D);
  velocity.copy(arrival.endPosition).sub(arrival.start).multiplyScalar(rate).addScaledVector(arrival.entryVelocity,1-18*u2+32*u3-15*u4).addScaledVector(arrival.endVelocity,-12*u2+28*u3-15*u4).addScaledVector(arrival.endAcceleration,(1.5*u2-4*u3+2.5*u4)*D);
  return;
 }
 // Blend a finite forward launch segment with the live route. Differentiating
 // the complete expression avoids invented pitch/effort and the late swivel
 // caused by blending positions but keeping the route's sideways velocity.
 const q=Math.max(0,(u-arrival.gateTravel)/(1-arrival.gateTravel)),blend=ease(q);
 const rate=slope(q)/(arrival.seconds*(1-arrival.gateTravel));
 const decay=Math.exp(-age/4),travel=age+4*arrival.surge*(1-decay),drive=1+arrival.surge*decay;
 const x=arrival.start.x+arrival.entryVelocity.x*travel,y=arrival.start.y+arrival.entryVelocity.y*travel,z=arrival.start.z+arrival.entryVelocity.z*travel;
 velocity.set(velocity.x*blend+arrival.entryVelocity.x*drive*(1-blend)+(position.x-x)*rate,
  velocity.y*blend+arrival.entryVelocity.y*drive*(1-blend)+(position.y-y)*rate,
  velocity.z*blend+arrival.entryVelocity.z*drive*(1-blend)+(position.z-z)*rate);
 position.set(position.x*blend+x*(1-blend),position.y*blend+y*(1-blend),position.z*blend+z*(1-blend));
}

export function cruiseArrivalNoseDistance(arrival,position,velocity){
 const n=arrival.gateNormal,speed=Math.max(1e-9,velocity.length());
 return (position.x-arrival.gatePoint.x)*n.x+(position.y-arrival.gatePoint.y)*n.y+(position.z-arrival.gatePoint.z)*n.z+
  arrival.length*.5*(velocity.x*n.x+velocity.y*n.y+velocity.z*n.z)/speed;
}

/** The head/front body must intersect the actual image, not merely pass the
 * near plane above it. Four conservative ellipsoids cost no scene raycasts. */
export function cruiseArrivalVisible(a,position,velocity){
 a.forward.copy(velocity).normalize();a.right.set(a.forward.z,0,-a.forward.x).normalize();a.up.crossVectors(a.forward,a.right).normalize();
 for(const [along,taper] of sections){
  a.section.copy(position).addScaledVector(a.forward,along*a.length);let inside=true;
  for(const plane of a.frustum.planes){
   const n=plane.normal,support=Math.hypot(n.dot(a.right)*a.radius*taper,n.dot(a.up)*a.halfHeight*taper,n.dot(a.forward)*a.length*.035);
   if(plane.distanceToPoint(a.section)+support<0){inside=false;break;}
  }
  if(inside)return true;
 }
 return false;
}
