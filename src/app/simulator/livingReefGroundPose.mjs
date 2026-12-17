const TAU=Math.PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
// Prepared GLBs are +Y-up, -Z-forward, with original walking feet near Y=0.
// Coordinates describe the source appendages, not replacement leg geometry.
export const CRAB_LEGS={
 "arrow-crab": [
  [
   [
    0.0617,
    0.3269,
    -0.1589
   ],
   [
    0.2714,
    0.4844,
    -0.3352
   ],
   [
    0.4574,
    0.3489,
    -0.3808
   ],
   [
    0.494,
    0.127,
    -0.4271
   ]
  ],
  [
   [
    0.0715,
    0.3196,
    -0.1037
   ],
   [
    0.3026,
    0.3928,
    -0.1825
   ],
   [
    0.392,
    0.2688,
    -0.1965
   ],
   [
    0.4446,
    0.0731,
    -0.2159
   ]
  ],
  [
   [
    0.0691,
    0.3107,
    0.0053
   ],
   [
    0.2616,
    0.3426,
    0.0877
   ],
   [
    0.3634,
    0.0142,
    0.1821
   ]
  ],
  [
   [
    0.0483,
    0.3148,
    0.0214
   ],
   [
    0.1613,
    0.3853,
    0.2474
   ],
   [
    0.2611,
    0.0977,
    0.4255
   ]
  ]
 ],
 "blue-crab": [
  [
   [
    0.2575,
    0.2385,
    -0.0902
   ],
   [
    0.4091,
    0.2717,
    -0.0975
   ],
   [
    0.4761,
    0.2114,
    -0.0271
   ],
   [
    0.3522,
    0.0087,
    -0.1318
   ]
  ],
  [
   [
    0.2856,
    0.2151,
    0.0032
   ],
   [
    0.4088,
    0.2765,
    0.0435
   ],
   [
    0.486,
    0.1208,
    0.0932
   ],
   [
    0.3277,
    0.0027,
    0.0383
   ]
  ],
  [
   [
    0.2598,
    0.191,
    0.0956
   ],
   [
    0.3539,
    0.1786,
    0.1735
   ],
   [
    0.4256,
    0.0195,
    0.233
   ]
  ],
  [
   [
    0.1667,
    0.1564,
    0.1933
   ],
   [
    0.2055,
    0.1084,
    0.295
   ],
   [
    0.3266,
    0.0977,
    0.4442
   ]
  ]
 ]
};

/** Two-link IK in source coordinates. Returns the reachable knee and foot;
 * the original bend plane is retained instead of flipping at straight legs. */
export function groundLegIK(T,hip,knee,foot,target,out={knee:new T.Vector3(),foot:new T.Vector3()}){
 const a=hip.distanceTo(knee),b=knee.distanceTo(foot),direction=target.clone().sub(hip);
 const distance=clamp(direction.length(),Math.abs(a-b)+1e-5,a+b-1e-5);direction.normalize();
 const along=(a*a-b*b+distance*distance)/(2*distance),height=Math.sqrt(Math.max(0,a*a-along*along));
 const bend=knee.clone().sub(hip).addScaledVector(direction,-knee.clone().sub(hip).dot(direction));
 if(bend.lengthSq()<1e-10)bend.set(0,1,0).addScaledVector(direction,-direction.y);bend.normalize();
 out.knee.copy(hip).addScaledVector(direction,along).addScaledVector(bend,height);
 out.foot.copy(hip).addScaledVector(direction,distance);return out;
}

function segmentDistance(T,p,a,b){const delta=b.clone().sub(a),t=clamp(p.clone().sub(a).dot(delta)/Math.max(1e-9,delta.lengthSq()),0,1);return {distance:p.distanceTo(a.clone().addScaledVector(delta,t)),t};}

function makeSkin(T,mesh,joints,weightAt){
 const geometry=mesh.geometry.clone(),count=geometry.attributes.position.count;
 const indices=new Uint16Array(count*4),weights=new Float32Array(count*4),point=new T.Vector3();
 for(let i=0;i<count;i++){
  point.fromBufferAttribute(geometry.attributes.position,i);const selected=weightAt(point).filter(([joint,w])=>w>1e-7).sort((a,b)=>b[1]-a[1]).slice(0,4);
  const total=selected.reduce((sum,v)=>sum+v[1],0)||1;
  selected.forEach(([joint,w],k)=>{indices[i*4+k]=joint;weights[i*4+k]=w/total;});
 }
 geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
 const skin=new T.SkinnedMesh(geometry,mesh.material);skin.name=mesh.name;skin.position.copy(mesh.position);skin.quaternion.copy(mesh.quaternion);skin.scale.copy(mesh.scale);skin.userData={...mesh.userData,reefGroundSkinned:true};
 skin.frustumCulled=false;skin.castShadow=mesh.castShadow;skin.receiveShadow=mesh.receiveShadow;
 const bones=joints.map((joint,i)=>{const bone=new T.Bone();bone.name=joint.name;bone.position.copy(joint.pivot);if(joint.parent!==null)bone.position.sub(joints[joint.parent].pivot);return bone;});
 joints.forEach((joint,i)=>{if(joint.parent===null)skin.add(bones[i]);else bones[joint.parent].add(bones[i]);});
 mesh.parent.add(skin);mesh.parent.remove(mesh);skin.updateMatrixWorld(true);const skeleton=new T.Skeleton(bones);skin.bind(skeleton);return {skin,bones,skeleton};
}

export function createReefGroundPose({THREE:T,object,profile,cardId,seed=.5}={}){
 if(!T||!object||!['crab','moray'].includes(profile))return null;
 const sources=[];object.traverse(mesh=>{if(mesh.isMesh&&!mesh.isSkinnedMesh)sources.push(mesh);});if(!sources.length)return null;
 const limbs=[],joints=[{name:'Ground_body',parent:null,pivot:new T.Vector3()}];
 if(profile==='crab'){
  const anatomy=CRAB_LEGS[cardId];if(!anatomy)return null;
  for(const side of [-1,1])for(let i=0;i<anatomy.length;i++){
   const points=anatomy[i].map(p=>new T.Vector3(p[0]*side,p[1],p[2])),base=joints.length;
   for(let k=0;k<points.length;k++)joints.push({name:`Ground_leg_${side<0?'L':'R'}_${i}_${k}`,parent:k?base+k-1:0,pivot:points[k]});
   limbs.push({points,base,side,index:i,reach:points[0].distanceTo(points[1])+points[1].distanceTo(points.at(-1))});
  }
 }else{
  // Tail is the root. Each successively more anterior joint may raise/turn
  // without moving the buried tail or translating the entire animal.
  for(const z of [.43,.28,.10,-.08,-.25,-.37,-.405])joints.push({name:'Ground_moray_'+joints.length,parent:joints.length===1?0:joints.length-1,pivot:new T.Vector3(0,.045,z)});
  joints.push({name:'Ground_moray_jaw',parent:7,pivot:new T.Vector3(0,.057,-.405)});
 }
 const weightAt=profile==='crab'?p=>{
  let best=null;
  for(const limb of limbs){
   if(p.x*limb.side<0)continue;
   for(let part=0;part<limb.points.length-1;part++){
    const hit=segmentDistance(T,p,limb.points[part],limb.points[part+1]);
    if(!best||hit.distance<best.distance)best={...hit,limb,part};
   }
  }
  const width=cardId==='arrow-crab'?.027:.047;
  if(!best||(cardId!=='arrow-crab'&&best.distance>width))return [[0,1]];
  const {limb,part,t}=best,fromRoot=p.distanceTo(limb.points[0]);
  let influence=(cardId==='arrow-crab'?1:1-smooth(width*.58,width,best.distance))*smooth(.012,cardId==='arrow-crab'?.085:.065,fromRoot);
  if(cardId==='arrow-crab'){
   // Every vertex on a long leg must follow that limb. A narrow distance
   // falloff leaves the bent calf's surface behind and tears its triangles.
   if(p.z<-.19&&Math.abs(p.x)<.19&&p.y<.31)return [[0,1]];
   influence*=smooth(.09,.13,Math.abs(p.x));
  }
  // The wide blue carapace sits above the walking chain and remains rigid.
  if(cardId==='blue-crab')influence*=1-smooth(.315,.365,p.y);
  const blend=smooth(.34,.76,t),joint=limb.base+part;
  return [[0,1-influence],[joint,influence*(1-blend)],[joint+1,influence*blend]];
 }:p=>{
  let weights=[[7,1]];
  if(p.z>=joints[1].pivot.z)weights=[[1,1]];
  else for(let i=1;i<7;i++)if(p.z<=joints[i].pivot.z&&p.z>=joints[i+1].pivot.z){const t=smooth(joints[i].pivot.z,joints[i+1].pivot.z,p.z);weights=[[i,1-t],[i+1,t]];break;}
  // The source has separate upper/lower lip surfaces. This sloping seam
  // follows the lower mandible from the actual cheek hinge to the snout.
  // The skull, eyes and upper jaw stay on the rigid anterior head joint.
  const seam=.055+(-.402-p.z)*.1023;
  const jaw=(1-smooth(-.425,-.385,p.z))*(1-smooth(seam-.002,seam+.002,p.y));
  return [...weights.map(([joint,w])=>[joint,w*(1-jaw)]),[8,jaw]];
 };
 const skins=sources.map(mesh=>makeSkin(T,mesh,joints,weightAt));
 const stats={profile,cardId,bones:joints.length,phase:'resting',stridePhase:seed*TAU,speedBodyLengths:0,headRise:0,jawOpen:0,jawAngle:0};
 const direction=new T.Vector3(1,0,0),target=new T.Vector3(),q=new T.Quaternion(),inv=new T.Quaternion(),restA=new T.Vector3(),restB=new T.Vector3(),desiredA=new T.Vector3(),desiredB=new T.Vector3(),ik={knee:new T.Vector3(),foot:new T.Vector3()};
 let phase=seed*TAU,breathPhase=seed*TAU,activity=0,clock=0,head=0,initialized=false,disposed=false;
 return {stats,update(pose={}){
  if(disposed||(!pose.moving&&initialized))return stats;
  const dt=pose.moving?clamp(Number.isFinite(pose.delta)?pose.delta:0,0,.08):0,speed=Math.max(0,Number.isFinite(pose.speedBodyLengths)?pose.speedBodyLengths:0);
  clock+=dt;activity+=(Math.min(1,speed/.055)-activity)*(1-Math.exp(-dt*9));
  if(!initialized){activity=Math.min(1,speed/.055);head=pose.headRise??0;}
  phase=(phase+dt*speed/(.12/.65)*TAU)%TAU;
  if(pose.localVelocity?.lengthSq?.()>1e-9)direction.copy(pose.localVelocity).setY(0).normalize();
  if(profile==='crab')for(const limb of limbs){
   const cycle=((phase/TAU+(limb.index%2)*.5+(limb.side<0?.5:0))%1+1)%1;
   const swing=cycle>.65,u=swing?(cycle-.65)/.35:cycle/.65;
   const fore=swing?-.06+.12*(u*u*u*(10+u*(-15+6*u))):.06-.12*u;
   const lift=swing?.046*Math.sin(Math.PI*u)**2:0;
   target.copy(limb.points.at(-1)).addScaledVector(direction,fore*activity);target.y=clamp(pose.footHeight?.(target.x,target.z)??0,-.08,.22)+lift*activity+.002;
   // A few source feet are held up. Plant them by bringing the foot inward
   // within the true two-link reach, without stretching the authored limbs.
   const hip=limb.points[0],dy=hip.y-target.y,maxHorizontal=Math.sqrt(Math.max(.0001,(limb.reach-.002)**2-dy*dy));
   const dx=target.x-hip.x,dz=target.z-hip.z,horizontal=Math.hypot(dx,dz);
   if(horizontal>maxHorizontal){target.x=hip.x+dx*maxHorizontal/horizontal;target.z=hip.z+dz*maxHorizontal/horizontal;}
   groundLegIK(T,limb.points[0],limb.points[1],limb.points.at(-1),target,ik);restA.subVectors(limb.points[1],limb.points[0]).normalize();restB.subVectors(limb.points.at(-1),limb.points[1]).normalize();
   desiredA.subVectors(ik.knee,limb.points[0]).normalize();desiredB.subVectors(ik.foot,ik.knee).normalize();
   q.setFromUnitVectors(restA,desiredA);inv.copy(q).invert();
   for(const {bones} of skins){bones[limb.base].quaternion.copy(q);bones[limb.base+1].quaternion.setFromUnitVectors(restB,desiredB).premultiply(inv);}
  }else{
   const desired=clamp(Number.isFinite(pose.headRise)?pose.headRise:0,0,.30);head+=(desired-head)*(1-Math.exp(-dt*2.2));
   // The fitted anterior chain has about .27 body lengths of effective
   // lifting leverage; using whole-body length would barely raise the head.
   const liftAngle=clamp(head/.27,0,.85),peek=Math.sin(clock*.31+seed*5)*.035;
    // Raise the neck first, then counter-flex behind the skull so the jaw
    // looks forward across the reef while the trunk remains in shelter.
    const distribution=[0,.025,.13,.33,.24,-.26,-.27];
   breathPhase=(breathPhase+dt*TAU*(.20+.022*Math.sin(clock*.11+seed*7)))%TAU;
   const opening=(1-Math.cos(breathPhase))*.5,amplitude=.23+.018*Math.sin(clock*.17+seed*4),jawAngle=.10-amplitude*opening;
   for(const {bones} of skins){
    for(let i=1;i<=7;i++)bones[i].rotation.set(liftAngle*distribution[i-1],peek*distribution[i-1],0);
    bones[8].rotation.set(jawAngle,0,0);
   }
   stats.jawOpen=opening;stats.jawAngle=jawAngle;
  }
  stats.phase=pose.phase??'resting';stats.stridePhase=phase;stats.speedBodyLengths=speed;stats.headRise=head;initialized=true;return stats;
 },dispose(){if(disposed)return;disposed=true;for(const {skin,skeleton} of skins){skeleton.dispose();skin.geometry.dispose();}}};
}
