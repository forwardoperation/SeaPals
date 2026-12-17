const TAU=Math.PI*2,RAD=Math.PI/180;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,f=0)=>Number.isFinite(v)?v:f;
export const REEF_RAY_JOINTS=['Ray_body','Ray_head','Ray_cephalic_L','Ray_cephalic_R',
 'Ray_wing_L_01','Ray_wing_L_02','Ray_wing_L_03','Ray_wing_L_04',
 'Ray_wing_R_01','Ray_wing_R_02','Ray_wing_R_03','Ray_wing_R_04',
 'Ray_trailing_L_01','Ray_trailing_L_02','Ray_trailing_R_01','Ray_trailing_R_02',
 'Ray_tail_01','Ray_tail_02','Ray_tail_03'];

/** Broad manta wing strokes propagate out from the shoulders. Tail movement
 * is a small stabilizing response, never the animal's source of propulsion.
 */
export function reefRayLocalPose(phase,{effort=.4,turnRate=0,pitch=0,time=0,seed=.5}={},out=new Float64Array(REEF_RAY_JOINTS.length*3)){
 const drive=clamp(finite(effort,.4),0,1.5),turn=clamp(finite(turnRate),-1,1),incline=clamp(finite(pitch),-.6,.6),steer=Math.tanh(turn*1.8);
 const long=Math.sin(time*.19+seed*5.7)+.28*Math.sin(time*.073+seed*12.1);
 const coast=clamp((-long-.2)/.8,0,1)*(1-.7*clamp(drive,0,1));
 const power=(.62+.38*clamp(drive,0,1))*(1-.68*coast);
 out.fill(0);const set=(i,x,y=0,z=0)=>{out[i*3]=x;out[i*3+1]=y;out[i*3+2]=z;};
 set(0,RAD*.32*power*Math.cos(phase-.3),RAD*.12*Math.sin(phase),RAD*10*Math.tanh(turn*2));
 set(1,-RAD*.2*power*Math.cos(phase-.3),RAD*.4*steer);
 for(const [side,offset] of [[-1,4],[1,8]]){
  const load=1+side*.18*steer;let previous=0;
  for(let i=0;i<4;i++){
   const tangent=side*RAD*[5.5,12,22,29][i]*power*load*Math.sin(phase-i*.37)+side*incline*.10*(i+1)/4;
   set(offset+i,RAD*.7*power*Math.cos(phase-i*.4),0,tangent-previous);previous=tangent;
  }
  const trailing=side<0?12:14;
  set(trailing,RAD*3.3*power*Math.sin(phase-.8)+incline*.08,0,-side*RAD*2.2*power*Math.sin(phase-1.0));
  set(trailing+1,RAD*5.2*power*Math.sin(phase-1.35)+incline*.08,0,-side*RAD*3*power*Math.sin(phase-1.6));
  set(side<0?2:3,RAD*1.1*Math.sin(time*.47+seed*3+side*.3),side*RAD*.7*Math.sin(time*.33));
 }
 for(let i=0;i<3;i++)set(16+i,RAD*.6*Math.sin(time*.37-i*.5),RAD*(1.2+i*.7)*Math.sin(time*.29-i*.7)-steer*.025);
 return out;
}

export function createReefRayPose({THREE:T,object,seed=.5}={}){
 if(!T||!object)return null;const bones=REEF_RAY_JOINTS.map(name=>object.getObjectByName(name));if(bones.some(b=>!b?.isBone))return null;
 const rest=bones.map(b=>b.quaternion.clone()),angles=new Float64Array(bones.length*3),q=new T.Quaternion(),euler=new T.Euler();
 const stats={profile:'manta',bones:bones.length,phase:seed*TAU,strokeHz:.5,amplitude:0,bank:0};
 let phase=seed*TAU,clock=0,drive=.4,turn=0,incline=0,initialized=false,disposed=false;
 return {stats,update({delta=0,moving=true,driveBodyLengths=.4,turnRate=0,pitch=0}={}){
  if(disposed||(!moving&&initialized))return stats;const dt=moving?clamp(finite(delta),0,.08):0,target=clamp(finite(driveBodyLengths,.4),0,1.5);
  if(!initialized){drive=target;turn=finite(turnRate);incline=finite(pitch);}else if(dt>0){const a=1-Math.exp(-dt*2.3);drive+=(target-drive)*a;turn+=(finite(turnRate)-turn)*a;incline+=(finite(pitch)-incline)*a;}
  clock+=dt;stats.strokeHz=.35+.32*drive+.025*Math.sin(clock*.21+seed*7.3);phase=(phase+dt*TAU*stats.strokeHz)%TAU;
  reefRayLocalPose(phase,{effort:drive,turnRate:turn,pitch:incline,time:clock,seed},angles);
  for(let i=0;i<bones.length;i++){q.setFromEuler(euler.set(angles[i*3],angles[i*3+1],angles[i*3+2],'XYZ'));bones[i].quaternion.copy(rest[i]).multiply(q);}
  stats.phase=phase;stats.amplitude=drive;stats.bank=angles[2];initialized=true;return stats;
 },dispose(){if(disposed)return;disposed=true;for(let i=0;i<bones.length;i++)bones[i].quaternion.copy(rest[i]);}};
}
