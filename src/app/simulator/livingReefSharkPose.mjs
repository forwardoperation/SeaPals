// Anatomical motion from the editable homepage rig, tmp/moorea-swim/stage.py.
// World translation and route heading/pitch belong to livingReefMotion.
const TAU=Math.PI*2, RAD=Math.PI/180;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
const ease=(a,b,value)=>{const q=clamp((value-a)/(b-a),0,1);return q*q*(3-2*q);};
const names=['spine_01','spine_02','spine_03','spine_04','spine_05','spine_06','caudal'];
const stations=[.22,.34,.46,.57,.66,.74,.81,.92];
const amplitudes=[.74,1.65,4.25,8.3,13.5,20,28];
const required=['head',...names,'upper_lobe','pectoral_L','pectoral_R','pelvic_L','pelvic_R'];

/** Long, independently phased effort changes; never randomize a frame or reset
 * a tail stroke when an animal starts coasting. Higher route demand shortens it.
 */
export function sharkStrokePlan(time=0,seed=.5,drive=.675,out={}) {
  const t=finite(time),s=finite(seed,.5);
  const swell=.58*Math.sin(t*.29+s*7.3)+.29*Math.sin(t*.113+s*13.1)+.13*Math.sin(t*.071+1.9+s*3.7);
  const glide=(1-ease(-.48,.42,swell))*(1-.8*ease(.75,1.4,drive))*ease(0,4,t);
  out.glide=glide;out.activity=1-.35*glide;out.cadence=1-.17*glide+.025*Math.sin(t*.43+s*9.2);
  out.trim=.65*Math.sin(t*.37+s*4.1)+.35*Math.sin(t*.149+s*8.7);return out;
}

/** Source local Euler angles in the exported joints' unchanged local bases. */
export function evaluateMooreaSharkPose({phase=0,time=0,seed=.5,speedBodyLengths=.675,
  driveBodyLengths=speedBodyLengths,turnRate=0,pitch=0,headingOffsetAtDelay,cadenceScale=1}={},out={joints:{}}) {
  const drive=clamp(driveBodyLengths,.15,1.65),turn=clamp(turnRate,-1.5,1.5);
  const steer=Math.tanh(turn*1.8);
  const plan=sharkStrokePlan(time,seed,drive,out.plan??(out.plan={}));
  const amp=clamp((.58+.22*plan.activity+.16*(drive-.675))*(.97+.03*Math.sin(.37*time+seed)),.50,1.05);
  const joint=(name,x,y,z)=>{const q=out.joints[name]??(out.joints[name]=[0,0,0]);q[0]=x;q[1]=y;q[2]=z;};
  joint('head',0,0,.86*RAD*plan.activity*Math.sin(phase+1.1)+.095*turn);
  let previous=0;
  for(let i=0;i<names.length;i++){
    const u=(stations[i]+stations[i+1])/2,wave=phase-TAU*(u-.22)/1.07;
    const axial=amplitudes[i]*RAD*amp*(Math.sin(wave)+.026*Math.sin(2*wave+.7));
    const delay=(u-.45)/Math.max(.15,speedBodyLengths);
    const headingOffset=headingOffsetAtDelay?headingOffsetAtDelay(delay):-turn*delay;
    const tangent=axial+.66*clamp(headingOffset,-.65,.65);
    joint(names[i],0,0,tangent-previous);previous=tangent;
  }
  joint('upper_lobe',0,0,6.4*RAD*plan.activity*Math.sin(phase-4.66));
  for(const [side,label] of [[-1,'L'],[1,'R']]){
    joint('pectoral_'+label,side*(.42*pitch+.85*RAD*plan.activity*Math.sin(phase+.5))+.055*steer+RAD*.55*plan.trim,
      .55*RAD*Math.sin(phase+.71)*side+3.1*RAD*steer+side*RAD*.8*plan.glide,0);
    joint('pelvic_'+label,.018*plan.activity*Math.sin(phase-1.6)*side+.02*steer,0,0);
  }
  out.bodyYaw=.83*RAD*plan.activity*Math.sin(phase+.36);
  out.bodyPitch=.18*RAD*plan.activity*Math.sin(2*phase-.4);
  out.bodyRoll=-12*RAD*Math.tanh(turn*1.9)+.72*RAD*plan.activity*Math.cos(phase-.3);
  out.strokeHz=clamp((.932+1.08*(drive-.675))*plan.cadence*cadenceScale,.45,1.75);
  out.amplitude=amp;out.tailTangent=previous;out.glide=plan.glide;out.activity=plan.activity;
  return out;
}

export function createReefSharkPose({THREE:T,object,seed=.5,profile}={}) {
  if(!object||!T)return null;
  const bones=new Map();let body=null;
  object.traverse(node=>{if(node.isBone)bones.set(node.name,node);if(node.name==='MooreaSharkBody')body=node;});
  if(!body||!required.every(name=>bones.has(name)))return null;
  const rest=new Map([...bones].map(([name,bone])=>[name,bone.quaternion.clone()]));
  const bodyRest=body.quaternion.clone(),sourceRotation=new T.Quaternion(),mapped=new T.Quaternion(),euler=new T.Euler();
  const species=profile??body.userData.ownedSpecies??'reef-shark';
  const cadenceScale=species==='tiger-shark'?.84:species==='great-white-shark'?.78:species==='bull-shark'?.88:1;
  const pose={joints:{}},stats={phase:seed*TAU,strokeHz:.932,amplitude:.70,bank:0,headAngle:0,tailTangent:0,historySamples:0,glide:0,activity:1,profile:species};
  let phase=seed*TAU,clock=0,initialized=false,disposed=false,lastCycle;
  let drive=.675,speed=.675,turn=0,incline=0;
  let headingRaw=0,headingUnwrapped=0;
  const historyTime=new Float64Array(256),historyHeading=new Float64Array(256);
  let head=0,count=0;
  function remember(heading,reset=false){
    if(reset||!count){head=0;count=0;headingRaw=heading;headingUnwrapped=heading;}
    else{const d=heading-headingRaw;headingUnwrapped+=Math.atan2(Math.sin(d),Math.cos(d));headingRaw=heading;}
    historyTime[head]=clock;historyHeading[head]=headingUnwrapped;
    head=(head+1)%256;count=Math.min(256,count+1);
  }
  function offsetAtDelay(delay,rate){
    if(delay<=0)return -rate*delay;
    const wanted=clock-delay;let newer=(head+255)%256;
    for(let n=1;n<count;n++){
      const older=(head+255-n+256)%256;
      if(historyTime[older]<=wanted){
        const span=historyTime[newer]-historyTime[older];
        const u=span>1e-8?(wanted-historyTime[older])/span:0;
        return historyHeading[older]+(historyHeading[newer]-historyHeading[older])*u-headingUnwrapped;
      }
      newer=older;
    }
    return -rate*delay;
  }
  return {
    stats,
    update({delta=0,moving=true,time,speedBodyLengths=.675,driveBodyLengths=speedBodyLengths,
      heading=0,turnRate=0,pitch=0,cycle}={}){
      if(disposed||(!moving&&initialized))return stats;
      const dt=moving?clamp(finite(delta),0,.08):0;
      const wrapping=cycle!==undefined&&cycle!==lastCycle;
      if(!initialized||wrapping){drive=finite(driveBodyLengths,.675);speed=finite(speedBodyLengths,.675);turn=finite(turnRate);incline=finite(pitch);}
      else if(dt>0){const blend=1-Math.exp(-dt*2.6);drive+=(finite(driveBodyLengths,.675)-drive)*blend;speed+=(finite(speedBodyLengths,.675)-speed)*blend;turn+=(finite(turnRate)-turn)*blend;incline+=(finite(pitch)-incline)*blend;}
      const startTime=clock;clock+=dt;
      remember(heading,!initialized||(cycle!==undefined&&cycle!==lastCycle));lastCycle=cycle;
      evaluateMooreaSharkPose({phase,time:startTime,seed,cadenceScale,speedBodyLengths:speed,driveBodyLengths:drive,turnRate:turn,pitch:incline},pose);
      const startHz=pose.strokeHz;
      evaluateMooreaSharkPose({phase,time:clock,seed,cadenceScale,speedBodyLengths:speed,driveBodyLengths:drive,turnRate:turn,pitch:incline},pose);
      phase=(phase+dt*TAU*(startHz+pose.strokeHz)*.5)%TAU;
      // Re-evaluate at the integrated phase so fins/body never lag the spine.
      evaluateMooreaSharkPose({phase,time:clock,seed,cadenceScale,speedBodyLengths:speed,driveBodyLengths:drive,turnRate:turn,pitch:incline,
        headingOffsetAtDelay:delay=>offsetAtDelay(delay,turn)},pose);
      for(const [name,angles] of Object.entries(pose.joints)){
        // Blender XYZ is Rz*Ry*Rx. glTF converts the armature's world basis,
        // but preserves each bone's local pose axes; do not swap Y and Z here.
        sourceRotation.setFromEuler(euler.set(angles[0],angles[1],angles[2],'ZYX'));
        bones.get(name).quaternion.copy(rest.get(name)).multiply(sourceRotation);
      }
      // Source +X longitudinal -> local -Z. Positive source roll therefore
      // rotates about local -Z. Parent already supplies the actual route pitch.
      mapped.setFromEuler(euler.set(pose.bodyPitch,pose.bodyYaw,-pose.bodyRoll,'YXZ'));
      body.quaternion.copy(bodyRest).multiply(mapped);
      stats.phase=phase;stats.strokeHz=pose.strokeHz;stats.amplitude=pose.amplitude;
      stats.bank=pose.bodyRoll;stats.headAngle=pose.joints.head[2];stats.tailTangent=pose.tailTangent;stats.historySamples=count;
      stats.glide=pose.glide;stats.activity=pose.activity;
      initialized=true;return stats;
    },
    reset(){phase=seed*TAU;clock=0;initialized=false;head=0;count=0;lastCycle=undefined;},
    dispose(){if(disposed)return;for(const [name,bone] of bones)bone.quaternion.copy(rest.get(name));body.quaternion.copy(bodyRest);disposed=true;},
  };
}
