// Anatomical motion from the editable homepage rig, tmp/moorea-swim/stage.py.
// World translation and route heading/pitch belong to livingReefMotion.
const TAU=Math.PI*2, RAD=Math.PI/180;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const names=['spine_01','spine_02','spine_03','spine_04','spine_05','spine_06','caudal'];
const stations=[.22,.34,.46,.57,.66,.74,.81,.92];
const amplitudes=[.74,1.65,4.25,8.3,13.5,20,28];
const required=['head',...names,'upper_lobe','pectoral_L','pectoral_R','pelvic_L','pelvic_R'];

/** Source local Euler angles in the exported joints' unchanged local bases. */
export function evaluateMooreaSharkPose({phase=0,time=0,speedBodyLengths=.675,
  driveBodyLengths=speedBodyLengths,turnRate=0,pitch=0,headingOffsetAtDelay}={},out={joints:{}}) {
  const drive=clamp(driveBodyLengths,.15,1.65),turn=clamp(turnRate,-1.5,1.5);
  const steer=Math.tanh(turn*1.8);
  const amp=clamp(.70+.065*Math.sin(1.49*time+.5)+.16*(drive-.675),.50,1.05);
  const joint=(name,x,y,z)=>{const q=out.joints[name]??(out.joints[name]=[0,0,0]);q[0]=x;q[1]=y;q[2]=z;};
  joint('head',0,0,.86*RAD*Math.sin(phase+1.1)+.095*turn);
  let previous=0;
  for(let i=0;i<names.length;i++){
    const u=(stations[i]+stations[i+1])/2,wave=phase-TAU*(u-.22)/1.07;
    const axial=amplitudes[i]*RAD*amp*(Math.sin(wave)+.026*Math.sin(2*wave+.7));
    const delay=(u-.45)/Math.max(.15,speedBodyLengths);
    const headingOffset=headingOffsetAtDelay?headingOffsetAtDelay(delay):-turn*delay;
    const tangent=axial+.66*clamp(headingOffset,-.65,.65);
    joint(names[i],0,0,tangent-previous);previous=tangent;
  }
  joint('upper_lobe',0,0,6.4*RAD*Math.sin(phase-4.66));
  for(const [side,label] of [[-1,'L'],[1,'R']]){
    joint('pectoral_'+label,side*(.42*pitch+.85*RAD*Math.sin(phase+.5))+.055*steer,
      .55*RAD*Math.sin(phase+.71)*side+3.1*RAD*steer,0);
    joint('pelvic_'+label,.018*Math.sin(phase-1.6)*side+.02*steer,0,0);
  }
  out.bodyYaw=.83*RAD*Math.sin(phase+.36);
  out.bodyPitch=.18*RAD*Math.sin(2*phase-.4);
  out.bodyRoll=-12*RAD*Math.tanh(turn*1.9)+.72*RAD*Math.cos(phase-.3);
  out.strokeHz=clamp(.932+1.08*(drive-.675)+.018*Math.sin(3*time+.31),.55,1.75);
  out.amplitude=amp;out.tailTangent=previous;
  return out;
}

export function createReefSharkPose({THREE:T,object,seed=.5}={}) {
  if(!object||!T)return null;
  const bones=new Map();let body=null;
  object.traverse(node=>{if(node.isBone)bones.set(node.name,node);if(node.name==='MooreaSharkBody')body=node;});
  if(!body||!required.every(name=>bones.has(name)))return null;
  const rest=new Map([...bones].map(([name,bone])=>[name,bone.quaternion.clone()]));
  const bodyRest=body.quaternion.clone(),sourceRotation=new T.Quaternion(),mapped=new T.Quaternion(),euler=new T.Euler();
  const pose={joints:{}},stats={phase:seed*TAU,strokeHz:.932,amplitude:.70,bank:0,headAngle:0,tailTangent:0,historySamples:0};
  let phase=seed*TAU,clock=0,initialized=false,disposed=false,lastCycle;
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
      const dt=moving?clamp(delta,0,.08):0;
      clock+=dt;
      remember(heading,!initialized||(cycle!==undefined&&cycle!==lastCycle));lastCycle=cycle;
      const localTime=clock+seed*5;
      evaluateMooreaSharkPose({phase,time:localTime,speedBodyLengths,driveBodyLengths,turnRate,pitch,
        headingOffsetAtDelay:delay=>offsetAtDelay(delay,turnRate)},pose);
      phase=(phase+dt*TAU*pose.strokeHz)%TAU;
      // Re-evaluate at the integrated phase so fins/body never lag the spine.
      evaluateMooreaSharkPose({phase,time:localTime,speedBodyLengths,driveBodyLengths,turnRate,pitch,
        headingOffsetAtDelay:delay=>offsetAtDelay(delay,turnRate)},pose);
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
      initialized=true;return stats;
    },
    reset(){phase=seed*TAU;clock=0;initialized=false;head=0;count=0;lastCycle=undefined;},
    dispose(){if(disposed)return;for(const [name,bone] of bones)bone.quaternion.copy(rest.get(name));body.quaternion.copy(bodyRest);disposed=true;},
  };
}
