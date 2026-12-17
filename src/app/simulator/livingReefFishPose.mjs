// Native -Z-forward/Y-up skeleton. Bind rotations are identity; each source's
// measured fin attachments and body proportions are encoded in its GLB skin.
const TAU=Math.PI*2,RAD=Math.PI/180;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
export const REEF_FISH_JOINTS=['Fish_body','Fish_head','Fish_spine_01','Fish_spine_02','Fish_spine_03','Fish_spine_04','Fish_caudal','Fish_caudal_tip',
 'Fish_pectoral_L','Fish_pectoral_L_mid','Fish_pectoral_L_tip','Fish_pectoral_R','Fish_pectoral_R_mid','Fish_pectoral_R_tip',
 'Fish_dorsal_front','Fish_dorsal_front_tip','Fish_dorsal_back','Fish_dorsal_back_tip',
 'Fish_anal_front','Fish_anal_front_tip','Fish_anal_back','Fish_anal_back_tip'];
const PROFILES={
 angelfish:{pectoral:12,tail:5.8,body:1,median:2.7,frequency:1.2},
 parrotfish:{pectoral:17,tail:4.8,body:.75,median:1.7,frequency:1.05},
 tang:{pectoral:15,tail:4.2,body:.65,median:2.2,frequency:1.25},
 sunfish:{pectoral:3,tail:0,body:0,median:20,frequency:.30},
};

/** Local rotations only. Parrotfish and angelfish carry most cruise effort in
 * their paired pectorals; caudal motion grows when actual route demand rises.
 */
export function reefFishLocalPose(phase,{profile='angelfish',effort=.5,turnRate=0,pitch=0,time=0,seed=.5,fishTurn}={},out=new Float64Array(REEF_FISH_JOINTS.length*3)){
 const p=PROFILES[profile]??PROFILES.angelfish,drive=clamp(finite(effort,.5),0,1.5),turn=clamp(finite(turnRate),-1,1),incline=clamp(finite(pitch),-.6,.6);
 const steer=Math.tanh(turn*1.8),variation=.92+.05*Math.sin(time*.39+seed*7.1)+.03*Math.sin(time*.151+seed*11.3);
 const power=(.58+.42*clamp(drive,0,1))*variation,trim=RAD*.45*Math.sin(time*.31+seed*5.8);
 out.fill(0);const set=(i,x,y=0,z=0)=>{out[i*3]=x;out[i*3+1]=y;out[i*3+2]=z;};
 if(profile==='sunfish'){
  // Mola propels itself with the paired dorsal/anal hydrofoils. Its rigid
  // body and clavus do not perform the ordinary fish's caudal traveling wave.
  set(0,0,0,RAD*8*Math.tanh(turn*1.6));
  for(const [side,start] of [[-1,8],[1,11]]){
   set(start,incline*.07,steer*.035,side*RAD*3*power*Math.sin(phase+.4));
   set(start+1,0,0,side*RAD*.7*Math.sin(phase));
  }
  for(let i=0;i<8;i++){
   const side=i<4?1:-1,tip=i%2,lag=tip?.40:0;
   set(14+i,0,side*RAD*(tip?2:4)*power*Math.cos(phase-lag)+steer*.025,
    side*RAD*(tip?6:19)*power*Math.sin(phase-lag));
  }
  // The clavus supplies a small steering trim, never a tail beat.
  set(6,0,-steer*.045);set(7,0,-steer*.018);
  return out;
 }
 // Turn into the next patch with the face first. Fish_body sits just behind
 // the gill cover. Each child receives only the difference from its parent
 // so the tail keeps tracing the arc after the head straightens.
 const lead=fishTurn?.lead??steer*.13,bend=fishTurn?.bend??steer*.36,trail=fishTurn?.tail??bend;
 const nod=fishTurn?.pitchLead??0,lag=fishTurn?.pitchTrail??0;
 const brake=fishTurn?.brake??0,kick=fishTurn?.kick??0;
 const work=clamp(.18+.77*drive+.46*kick+.29*Math.abs(steer),.18,1.45);
 const bodyYaw=lead*.54+RAD*(.28+work*.46)*power*Math.sin(phase-.3);
 const bodyPitch=nod*.64+RAD*.38*power*Math.sin(phase*2-.4);
 set(0,bodyPitch,bodyYaw,fishTurn?.bank??RAD*11*Math.tanh(turn*1.9));
 set(1,nod-bodyPitch,lead-bodyYaw*.75);
 let previous=bodyYaw,previousPitch=bodyPitch;
 for(let i=0;i<5;i++){
  const s=[.18,.40,.59,.78,1][i],wave=phase-(.7+2.5*s);
  const curve=bend+(trail-bend)*s*s;
  const tangent=RAD*p.tail*1.68*work*s**1.55*Math.sin(wave)*p.body-curve*s**1.15;
  const pitchTangent=-s*(nod+(lag-nod)*s);
  set(i+2,pitchTangent-previousPitch,tangent-previous);previous=tangent;previousPitch=pitchTangent;
 }
 set(7,0,RAD*5*work*Math.sin(phase-3.7)-trail*.11);
 for(const [side,start] of [[-1,8],[1,11]]){
  // The outside blade pulls; the inside one opens and feathers as a brake.
  const finPhase=phase+side*(.22+.32*steer),load=1+side*.35*steer;
  const sweep=side*RAD*p.pectoral*power*load*(Math.sin(finPhase)+.19*Math.sin(2*finPhase-.4));
  const flare=brake*.19+Math.max(0,-side*steer)*.15;
  const feather=side*(RAD*8*Math.cos(finPhase-.45)*power+flare);
  set(start,RAD*4.2*Math.cos(finPhase+.3)+incline*.11+nod,feather+steer*.035,sweep+side*incline*.16+trim);
  set(start+1,side*RAD*3.2*power*Math.sin(finPhase-.55),-feather*.35,side*RAD*4.2*power*Math.sin(finPhase-.65));
  set(start+2,side*RAD*3.8*power*Math.sin(finPhase-.95),0,side*RAD*5.2*power*Math.sin(finPhase-1.0));
 }
 for(let i=0;i<8;i++){
  const sign=i<4?1:-1,tip=i%2,back=(i%4)>=2,lag=(back?1.1:.25)+tip*.45;
  set(14+i,RAD*.5*Math.cos(phase-lag),sign*RAD*p.median*(.65+.35*drive)*(tip?.8:1)*Math.sin(phase-lag));
 }
 return out;
}

// The lionfish and cleaner wrasse have their own authored fin clips and
// different bind axes. Cache the parent-space axes once, then add steering
// to each *fresh* clip pose. Undo our offset before sampling the next frame,
// since a mixer can skip writes for constant tracks.
export function createReefClipSteering(T,object) {
 const bones=[];
 object.updateMatrixWorld(true);
 const segments=object.getObjectByName('posterior')?
   [['head','lead',.8],['posterior','bend',-.54],['caudal','tail',-.41]]:
   [['head','lead',.8],['spine_01','bend',-.10],['spine_02','bend',-.16],
    ['spine_03','bend',-.19],['spine_04','tail',-.21],['spine_05','tail',-.22],['spine_06','tail',-.18]];
 for(const [name,key,gain] of segments){
  const joint=object.getObjectByName(name);
  if(!joint?.isBone)continue;
  const inverse=joint.parent.getWorldQuaternion(new T.Quaternion()).invert();
  bones.push({joint,key,gain,base:joint.quaternion.clone(),axis:new T.Vector3(0,1,0).applyQuaternion(inverse)});
 }
 const fans=[];
 if(object.getObjectByName('posterior'))object.traverse(joint=>{
  const match=/^fan_([LR])_(\d+)_(\d+)$/.exec(joint.name);
  if(!joint.isBone||!match)return;
  const inverse=joint.parent.getWorldQuaternion(new T.Quaternion()).invert();
  fans.push({joint,base:joint.quaternion.clone(),side:match[1]==='L'?-1:1,ray:Number(match[2]),segment:Number(match[3]),
    axis:new T.Vector3(0,0,1).applyQuaternion(inverse)});
 });
 const q=new T.Quaternion(),allBones=[...bones,...fans];
 return {
  restore(){for(const b of allBones)b.joint.quaternion.copy(b.base);},
  apply(turn,pose){
   for(const b of bones){
    b.base.copy(b.joint.quaternion);
    if(turn)b.joint.quaternion.premultiply(q.setFromAxisAngle(b.axis,b.gain*finite(turn[b.key])));
   }
   // The native lionfish clip keeps its full fan anatomy. A small traveling
   // ripple adds membrane life and steering trim without flapping the rigid
   // dorsal spines or replacing the authored stroke.
   const time=finite(pose?.swimTime,finite(pose?.time)),drive=clamp(finite(pose?.driveBodyLengths,.3),0,1.5);
   for(const f of fans){
    f.base.copy(f.joint.quaternion);
    if(!pose)continue;
    const phase=time*TAU*(.62+.16*drive)-f.ray*.32-f.segment*.48+f.side*.41;
    const ripple=RAD*(1.5+f.segment*.7)*(.65+.35*drive)*Math.sin(phase);
    const trim=RAD*(finite(turn?.brake)*2.4+Math.max(0,-f.side*finite(turn?.rate))*2.0)/(f.segment+1);
    f.joint.quaternion.premultiply(q.setFromAxisAngle(f.axis,f.side*(ripple+trim)));
   }
  },
 };
}

export function createReefFishPose({THREE:T,object,seed=.5,profile='angelfish'}={}){
 if(!T||!object)return null;
 const bones=REEF_FISH_JOINTS.map(name=>object.getObjectByName(name));if(bones.some(b=>!b?.isBone))return null;
 const rest=bones.map(b=>b.quaternion.clone()),angles=new Float64Array(bones.length*3),q=new T.Quaternion(),euler=new T.Euler();
 const stats={profile,bones:bones.length,phase:seed*TAU,strokeHz:0,amplitude:0,bank:0};
 let phase=seed*TAU,clock=0,drive=.5,turn=0,incline=0,initialized=false,disposed=false;
 return {stats,update({delta=0,moving=true,driveBodyLengths=.5,speedBodyLengths=driveBodyLengths,turnRate=0,pitch=0,fishTurn}={}){
  if(disposed||(!moving&&initialized))return stats;
  const dt=moving?clamp(finite(delta),0,.08):0,target=clamp(finite(driveBodyLengths,finite(speedBodyLengths,.5)),0,1.5);
  if(!initialized){drive=target;turn=finite(turnRate);incline=finite(pitch);}
  else if(dt>0){const blend=1-Math.exp(-dt*3);drive+=(target-drive)*blend;turn+=(finite(turnRate)-turn)*blend;incline+=(finite(pitch)-incline)*blend;}
  clock+=dt;stats.strokeHz=(PROFILES[profile]??PROFILES.angelfish).frequency+(profile==='sunfish'?.30:1.0)*drive+(profile==='sunfish'?.018:.055)*Math.sin(clock*.23+seed*7);
  if(fishTurn)stats.strokeHz+=.32*fishTurn.kick+.17*fishTurn.brake+.09*Math.sin(clock*1.17+seed*17);
  phase=(phase+dt*TAU*stats.strokeHz)%TAU;
  reefFishLocalPose(phase,{profile,effort:drive,turnRate:turn,pitch:incline,time:clock,seed,fishTurn},angles);
  for(let i=0;i<bones.length;i++){q.setFromEuler(euler.set(angles[i*3],angles[i*3+1],angles[i*3+2],'XYZ'));bones[i].quaternion.copy(rest[i]).multiply(q);}
  stats.phase=phase;stats.amplitude=drive;stats.bank=angles[2];initialized=true;return stats;
 },dispose(){if(disposed)return;disposed=true;for(let i=0;i<bones.length;i++)bones[i].quaternion.copy(rest[i]);}};
}
