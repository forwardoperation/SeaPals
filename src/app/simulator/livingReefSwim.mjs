// Presentation-only gait profiles. Coordinates are Y-up, -Z-forward, with a
// centred body. Motion supplies a continuous stroke phase and actual effort.
export const SCHOOL_SWIM_PROFILES = Object.freeze({
  baitfish: Object.freeze({ bodyStart:.28, amplitude:.027, waveNumber:5.8, tailAngle:.24, tailHinge:.77, pectoral:.065, feather:.08, medianFin:.035, appendage:0 }),
  herring: Object.freeze({ bodyStart:.27, amplitude:.024, waveNumber:5.9, tailAngle:.26, tailHinge:.78, pectoral:.04, feather:.045, medianFin:.025, appendage:0 }),
  barracuda: Object.freeze({ bodyStart:.28, amplitude:.019, waveNumber:5.5, tailAngle:.20, tailHinge:.80, pectoral:.022, feather:.026, medianFin:.02, appendage:0 }),
  tang: Object.freeze({ bodyStart:.43, amplitude:.008, waveNumber:4.7, tailAngle:.11, tailHinge:.77, pectoral:.36, feather:.32, medianFin:.07, appendage:0 }),
  wrasse: Object.freeze({ bodyStart:.36, amplitude:.014, waveNumber:4.9, tailAngle:.17, tailHinge:.79, pectoral:.32, feather:.31, medianFin:.05, appendage:0 }),
  grunt: Object.freeze({ bodyStart:.30, amplitude:.022, waveNumber:5.7, tailAngle:.21, tailHinge:.76, pectoral:.09, feather:.12, medianFin:.043, appendage:0 }),
  damselfish: Object.freeze({ bodyStart:.37, amplitude:.016, waveNumber:5.3, tailAngle:.22, tailHinge:.76, pectoral:.23, feather:.20, medianFin:.065, appendage:0 }),
  butterflyfish: Object.freeze({ bodyStart:.51, amplitude:.008, waveNumber:4.5, tailAngle:.12, tailHinge:.81, pectoral:.33, feather:.29, medianFin:.082, appendage:0 }),
  boxfish: Object.freeze({ bodyStart:.72, amplitude:.003, waveNumber:4.1, tailAngle:.13, tailHinge:.82, pectoral:.29, feather:.28, medianFin:.079, appendage:0 }),
  krill: Object.freeze({ bodyStart:.58, amplitude:.0025, waveNumber:5.3, tailAngle:.035, tailHinge:.84, pectoral:0, feather:0, medianFin:0, appendage:.32 }),
});

const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
const installed=new WeakMap();
export function schoolSwimProfile(profile='baitfish') {
  if(!Object.hasOwn(SCHOOL_SWIM_PROFILES,profile))throw new Error(`Unknown reef swim profile: ${profile}`);
  return SCHOOL_SWIM_PROFILES[profile];
}

// Also used by articulated fallback creatures, so their downstream body/tail
// phase and turning response follow the same stable-head convention.
export function sampleSchoolSpine(z,{bodyLength=2,profile='baitfish',phase=0,effort=.5,steering=0}={}) {
  const gait=schoolSwimProfile(profile),p=clamp(z/bodyLength+.5,0,1);
  const t=clamp((p-gait.bodyStart)/(1-gait.bodyStart),0,1),s=t*t*(3-2*t);
  const envelope=s*s,derivative=2*s*6*t*(1-t)/(1-gait.bodyStart);
  const wave=phase-p*gait.waveNumber,drive=.22+.78*clamp(effort,0,1);
  const turn=clamp(steering,-.5,.5),turnT=clamp((p-.24)/.76,0,1),turnS=turnT*turnT*(3-2*turnT);
  const x=bodyLength*(gait.amplitude*drive*envelope*Math.sin(wave)+turn*.24*turnS*turnS);
  const slope=gait.amplitude*drive*(derivative*Math.sin(wave)-envelope*gait.waveNumber*Math.cos(wave))+turn*.48*turnS*6*turnT*(1-turnT)/.76;
  const tailAngle=gait.tailAngle*(.28+.72*clamp(effort,0,1))*Math.sin(phase-gait.tailHinge*gait.waveNumber-.38)+turn*.34;
  return {x,slope,tailAngle,tailHingeZ:(gait.tailHinge-.5)*bodyLength};
}

const declarations=`
uniform float reefSwimClock,reefSwimLength;
uniform vec4 reefSwimBody,reefSwimFins,reefSwimTail,reefSwimSingle;
attribute vec4 reefFin;
#ifdef USE_INSTANCING
attribute vec4 reefSwim;
#endif
vec3 reefRotateY(vec3 p,float a){float s=sin(a),c=cos(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
vec3 reefRotateZ(vec3 p,float a){float s=sin(a),c=cos(a);return vec3(c*p.x-s*p.y,s*p.x+c*p.y,p.z);}
vec2 reefSpine(float z,float phase,float effort,float steering){
  float p=clamp(z/reefSwimLength+.5,0.,1.);
  float t=clamp((p-reefSwimBody.x)/(1.-reefSwimBody.x),0.,1.);
  float s=t*t*(3.-2.*t),envelope=s*s;
  float derivative=2.*s*6.*t*(1.-t)/(1.-reefSwimBody.x);
  float wave=phase-p*reefSwimBody.z,drive=.22+.78*clamp(effort,0.,1.);
  float u=clamp((p-.24)/.76,0.,1.),turnS=u*u*(3.-2.*u),turn=clamp(steering,-.5,.5);
  float shift=reefSwimLength*(reefSwimBody.y*drive*envelope*sin(wave)+turn*.24*turnS*turnS);
  float slope=reefSwimBody.y*drive*(derivative*sin(wave)-envelope*reefSwimBody.z*cos(wave))
    +turn*.48*turnS*6.*u*(1.-u)/.76;
  return vec2(shift,slope);
}
// A local fin has a power sweep and a differently phased, feathered recovery.
// Its distal weight creates a flexible fan; body vertices have zero fin weight.
void reefLocalStroke(inout vec3 p,inout vec3 n,inout vec3 tangent,vec4 stroke){
  float phase=stroke.x,effort=clamp(stroke.y,0.,1.),turn=clamp(stroke.w,-.5,.5);
  float side=p.x<0.?-1.:1.,a=phase+side*(.35+.27*turn);
  float beat=sin(a+.23*sin(a-.72)),power=(.45+.55*effort)*(1.+side*turn*.7);
  float sweep=side*reefSwimFins.x*beat*power*reefFin.x;
  float feather=side*reefSwimFins.y*cos(a-.55)*power*reefFin.x;
  vec3 root=vec3(side*reefSwimLength*.045,-reefSwimLength*.015,-reefSwimLength*.09);
  p=root+reefRotateY(reefRotateZ(p-root,sweep),feather);
  n=reefRotateY(reefRotateZ(n,sweep),feather);
  tangent=reefRotateY(reefRotateZ(tangent,sweep),feather);
  // Dorsal/anal fin edges ripple downstream, without flexing the trunk.
  float median=reefSwimFins.z*reefFin.z*sin(phase-(p.z/reefSwimLength+.5)*5.4);
  p.x+=reefSwimLength*median*.16;
  n=reefRotateZ(n,-median);tangent=reefRotateZ(tangent,-median);
  // Krill's paired appendages beat in a front-to-back sequence. Its body stays
  // substantially rigid instead of inheriting a fish's caudal propulsion.
  float appendage=reefSwimFins.w*reefFin.w*sin(phase*1.65-(p.z/reefSwimLength+.5)*9.);
  p.z+=reefSwimLength*appendage*.12;p.y+=reefSwimLength*abs(appendage)*.065;
  n=reefRotateY(n,side*appendage*.25);tangent=reefRotateY(tangent,side*appendage*.25);
  // The caudal fan rotates about its peduncle rather than shearing sideways.
  float tailAngle=(reefSwimTail.x*(.28+.72*effort)*sin(phase-reefSwimTail.y*reefSwimBody.z-.38)+turn*.34)*reefFin.y;
  vec3 pivot=vec3(0.,0.,(reefSwimTail.y-.5)*reefSwimLength);
  p=pivot+reefRotateY(p-pivot,tailAngle);n=reefRotateY(n,tailAngle);tangent=reefRotateY(tangent,tailAngle);
  vec2 body=reefSpine(p.z,phase,effort,turn);
  p.x+=body.x;
  n.z-=body.y*n.x;tangent.x+=body.y*tangent.z;
}
`;

/** Installs one vertex-deformation pass; no extra draws, textures or GPU pass.
 * `reefSwim` is instance [phase, effort, stable seed, right-handed +Y yaw].
 * `reefFin` is vertex [pectoral span, caudal mask, signed median fin, appendage].
 * Supply one shared `uniforms.reefSwimClock` object to freeze non-instanced use.
 */
export function installSchoolSwim(material,{bodyLength=2,profile='baitfish',uniforms={}}={}) {
  if(!material?.isMeshStandardMaterial)return null;
  if(!(bodyLength>0)||!Number.isFinite(bodyLength))throw new Error('Reef swim bodyLength must be finite and positive');
  if(installed.has(material)){
    const existing=installed.get(material);existing.uniforms.reefSwimLength.value=bodyLength;existing.setProfile(profile);return existing;
  }
  const prior=material.onBeforeCompile,priorKey=material.customProgramCacheKey;
  const key=priorKey.call(material),values={
    reefSwimClock:uniforms.reefSwimClock??{value:0},reefSwimLength:{value:bodyLength},
    reefSwimSingle:{value:[0,.5,0,0]},
    reefSwimBody:{value:[0,0,0,0]},reefSwimFins:{value:[0,0,0,0]},reefSwimTail:{value:[0,0,0,0]},
  };
  let disposed=false,currentProfile=null;
  function setProfile(next){
    if(disposed||next===currentProfile)return;
    const gait=schoolSwimProfile(next);
    currentProfile=next;
    values.reefSwimBody.value=[gait.bodyStart,gait.amplitude,gait.waveNumber,0];
    values.reefSwimFins.value=[gait.pectoral,gait.feather,gait.medianFin,gait.appendage];
    values.reefSwimTail.value=[gait.tailAngle,gait.tailHinge,0,0];
  }
  setProfile(profile);
  const hook=function(shader,renderer){
    prior.call(this,shader,renderer);Object.assign(shader.uniforms,values);
    shader.vertexShader=declarations+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
#ifdef USE_INSTANCING
vec4 reefStroke=reefSwim;
#else
vec4 reefStroke=reefSwimSingle;reefStroke.x+=reefSwimClock*10.;
#endif
vec3 reefSwimPosition=position;
#ifdef USE_TANGENT
vec3 reefStrokeTangent=objectTangent;
#else
vec3 reefStrokeTangent=vec3(1.,0.,0.);
#endif
reefLocalStroke(reefSwimPosition,objectNormal,reefStrokeTangent,reefStroke);
#ifdef USE_TANGENT
objectTangent=reefStrokeTangent;
#endif`);
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed=reefSwimPosition;');
  };
  material.onBeforeCompile=hook;
  const cacheKey=()=>`${key}|reef-profiled-swim-v3`;
  material.customProgramCacheKey=cacheKey;material.needsUpdate=true;
  const controller={uniforms:values,setProfile,dispose(){
    if(disposed)return;disposed=true;
    if(material.onBeforeCompile===hook)material.onBeforeCompile=prior;
    if(material.customProgramCacheKey===cacheKey)material.customProgramCacheKey=priorKey;
    installed.delete(material);delete material.userData.reefSchoolSwim;material.needsUpdate=true;
  }};
  installed.set(material,controller);material.userData.reefSchoolSwim=true;return controller;
}
