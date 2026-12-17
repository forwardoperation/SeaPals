// Angles are radians in the fish's local frame (-Z forward, +Y up).
const clamp=(x,limit)=>Math.max(-limit,Math.min(limit,x));
const follow=(from,to,dt,tau)=>from+(to-from)*-Math.expm1(-dt/tau);
const signedAngle=a=>Math.atan2(Math.sin(a),Math.cos(a));

// Settle into the first browsing leg with its exact velocity and zero
// acceleration. A long camera tangent used unscaled can carry a small fish
// beyond the colony, forcing a mid-water reversal on entry.
export function approachColony(arrival,age,position,velocity) {
  const {start,tangent,seconds}=arrival;
  if(!arrival.entryVelocity){
    const chord=position.clone().sub(start),distance=chord.length();
    arrival.chord=chord;
    const forward=chord.clone().normalize();
    const side=tangent.clone().normalize();
    side.addScaledVector(forward,-side.dot(forward));
    arrival.entryVelocity=forward.multiplyScalar(1.27).addScaledVector(side,1.8)
      .multiplyScalar(distance/seconds);
  }
  const u=age/seconds,u2=u*u,u3=u2*u,u4=u3*u,u5=u4*u;
  const blend=10*u3-15*u4+6*u5,rate=30*u2*(1-u)*(1-u)/seconds;
  const a=u-6*u3+8*u4-3*u5,b=-4*u3+7*u4-3*u5;
  const da=1-18*u2+32*u3-15*u4,db=-12*u2+28*u3-15*u4;
  position.multiplyScalar(blend).addScaledVector(start,1-blend)
    .addScaledVector(arrival.entryVelocity,a*seconds).addScaledVector(velocity,b*seconds);
  velocity.multiplyScalar(db).addScaledVector(arrival.entryVelocity,da)
    .addScaledVector(arrival.chord,rate);
}

// The shoulders anticipate a change of course, while more posterior joints
// sample progressively older steering. Shared by skeletons and vertex gaits.
export function steerReefFish(record,heading,pitch,speed,dt) {
  const slow=record.forage?.name==='grouper'||record.forage?.name==='lionfish';
  const steer=record.fishTurn??={heading,pitch,rate:0,bank:0,lead:0,bend:0,tail:0,
    pitchLead:0,pitchTrail:0,brake:0,kick:0,speed};
  if(dt<=0)return steer;
  const arrived=!record.arriving&&!record.scattering;
  const yawError=signedAngle(heading-steer.heading);
  const yawStep=clamp(yawError*-Math.expm1(-dt/.085),dt*(record.scattering?6:slow?1.04:2.15));
  steer.heading+=yawStep;
  const pitchStep=clamp((pitch-steer.pitch)*-Math.expm1(-dt/.13),dt*(slow?.52:1.16));
  steer.pitch+=pitchStep;
  if(record.levelHold&&arrived)steer.pitch=clamp(steer.pitch,.035);
  const yaw=arrived?record.forageTurnRate:yawStep/dt;
  const ahead=arrived?record.forageLookAheadTurnRate:yaw;
  const vertical=arrived?record.foragePitchRate:pitchStep/dt;
  const acceleration=arrived?record.forageSpeedChange:(speed-steer.speed)/dt;
  steer.speed=speed;
  steer.rate=follow(steer.rate,clamp(yaw,1.85),dt,.105);
  // Looking into a turn precedes the thrust from the outside fin. Bend is
  // governed by the arc in body lengths, so slow pivots cannot kink the tail.
  const curvature=arrived?Math.sign(yaw)*record.forage.length/record.forageTurnRadius:yaw/Math.max(.5,speed);
  const demand=Math.tanh(.74*clamp(curvature,2.3)+.36*steer.rate);
  const lead=Math.tanh(.65*clamp(ahead,1.8)+.64*steer.rate);
  steer.lead=follow(steer.lead,(slow?.105:.18)*lead,dt,.085);
  steer.bank=follow(steer.bank,(slow?.14:.31)*lead*Math.min(1,.48+speed),dt,.19);
  steer.bend=follow(steer.bend,(slow?.39:.54)*demand,dt,.14);
  steer.tail=follow(steer.tail,steer.bend,dt,.21);
  steer.pitchLead=follow(steer.pitchLead,(slow?.031:.085)*Math.tanh(vertical),dt,.12);
  steer.pitchTrail=follow(steer.pitchTrail,steer.pitchLead,dt,.2);
  steer.brake=follow(steer.brake,Math.tanh(Math.max(0,-acceleration)*1.1),dt,.15);
  steer.kick=follow(steer.kick,Math.tanh(Math.max(0,acceleration)*1.4),dt,.12);
  return steer;
}
