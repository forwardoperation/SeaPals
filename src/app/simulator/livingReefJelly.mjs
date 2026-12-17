import { reefAtmosphereShader } from './livingReefAtmosphere.mjs';

const clamp=(value,lo,hi)=>Math.max(lo,Math.min(hi,value));
const smooth=value=>{const t=clamp(value,0,1);return t*t*(3-2*t);};

// The source is upright, with its bell above the rim and its real tentacles
// below it. This reference also makes the GPU deformation testable without
// substituting a simplified shape for the artist's mesh.
export function sampleJellyDeformation(position,{time=0,phase=0,radius=1,tailLength=3}={}) {
  const [x,y,z]=position,pulse=Math.pow(.5+.5*Math.sin(time*1.65+phase),2);
  const bell=smooth((y/radius+.12)/.18),t=clamp(-y/tailLength,0,1);
  const radial=1-.13*pulse*bell;
  return [x*radial+radius*.48*t*t*Math.sin(time*.9+phase-t*3.5),
    y*(1+.20*pulse*bell),
    z*radial+radius*.32*t*t*Math.sin(time*.73+phase*1.3-t*4.4)];
}

const deformShader=`
uniform vec2 jellyAnatomy;
uniform float jellyRim;
// A contraction changes the native bell's width and height. Below the rim a
// travelling wave grows along the actual tentacles; their roots remain joined.
void reefJellyDeform(inout vec3 p,inout vec3 n,inout vec3 tangent){
  p.y-=jellyRim;
  float radius=jellyAnatomy.x,tailLength=jellyAnatomy.y;
#ifdef JELLY_FIELD
  float pulse=pow(.5+.5*sin(time*1.65+jellyPhase),2.0);
#else
  float pulse=pow(.5+.5*sin(time*2.65+jellyPhase),2.0)*1.65;
#endif
  float q=clamp((p.y/radius+.12)/.18,0.0,1.0);
  float bell=q*q*(3.0-2.0*q),bellSlope=6.0*q*(1.0-q)/(.18*radius);
  float t=clamp(-p.y/tailLength,0.0,1.0);
  float dt=p.y<0.0&&p.y>-tailLength?-1.0/tailLength:0.0;
  float radial=1.0-.13*pulse*bell,radialSlope=-.13*pulse*bellSlope;
  float vertical=1.0+.20*pulse*bell;
  float dy=vertical+p.y*.20*pulse*bellSlope;
  float waveX=time*.9+jellyPhase-t*3.5,waveZ=time*.73+jellyPhase*1.3-t*4.4;
  float dx=radius*.48*t*t*sin(waveX),dz=radius*.32*t*t*sin(waveZ);
  float bx=radialSlope*p.x+radius*.48*dt*(2.0*t*sin(waveX)-3.5*t*t*cos(waveX));
  float bz=radialSlope*p.z+radius*.32*dt*(2.0*t*sin(waveZ)-4.4*t*t*cos(waveZ));
  // Inverse-transpose of this triangular deformation Jacobian keeps the
  // native normal map and bell highlights attached while the mesh pulses.
  n=vec3(n.x/radial,(n.y-bx*n.x/radial-bz*n.z/radial)/dy,n.z/radial);
  tangent=vec3(radial*tangent.x+bx*tangent.y,dy*tangent.y,radial*tangent.z+bz*tangent.y);
  p=vec3(p.x*radial+dx,p.y*vertical+jellyRim,p.z*radial+dz);
#ifdef JELLY_FIELD
  float yaw=jellyPhase*.37+sin(time*.09+jellyPhase)*.16;
  mat2 turn=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw));
  n.xz=turn*n.xz;tangent.xz=turn*tangent.xz;
#endif
}
`;

function installMaterial(material,{uniforms,placementShader,radius,tailLength}) {
  const prior=material.onBeforeCompile,key=material.customProgramCacheKey();
  // Source textures stay cache-owned. These instances own only their cloned
  // material, so replacing a condition asset cannot dispose the loader cache.
  // Allow the brief entrance fade, but retain the source's settled opacity and
  // depth surface. The authored closed bell contains overlapping interior
  // triangles; forcing glass-like alpha produces visible triangle patches.
  material.transparent=true;material.depthWrite=true;material.forceSinglePass=true;
  if('transmission' in material)material.transmission=0;
  if('roughness' in material)material.roughness=Math.max(.28,material.roughness);
  material.userData.reefAuthoredJelly=true;
  material.onBeforeCompile=function(shader,renderer){
    prior.call(this,shader,renderer);
    Object.assign(shader.uniforms,uniforms,{jellyAnatomy:{value:[radius,tailLength]},jellyRim:{value:0}});
    shader.vertexShader=`#define JELLY_FIELD\nuniform float time, entranceTime;\nuniform vec2 worldSize;\nvarying float vEntrance;\nvarying vec3 vJellyWorld;\n${placementShader}\n${deformShader}\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
vec3 reefJellyPosition=position;
#ifdef USE_TANGENT
vec3 reefJellyTangent=objectTangent;
#else
vec3 reefJellyTangent=vec3(1.0,0.0,0.0);
#endif
reefJellyDeform(reefJellyPosition,objectNormal,reefJellyTangent);
#ifdef USE_TANGENT
objectTangent=reefJellyTangent;
#endif`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
transformed=jellyPlace(reefJellyPosition);vJellyWorld=transformed;`);
    shader.fragmentShader=`varying float vEntrance;\nvarying vec3 vJellyWorld;\n${reefAtmosphereShader}\n${shader.fragmentShader}`
      .replace('#include <opaque_fragment>',`diffuseColor.a*=vEntrance;if(diffuseColor.a<.01)discard;\n#include <opaque_fragment>`)
      .replace('#include <colorspace_fragment>',`gl_FragColor.rgb=reefWaterAtmosphere(gl_FragColor.rgb,vJellyWorld);\n#include <colorspace_fragment>`);
  };
  material.customProgramCacheKey=()=>`${key}|reef-authored-jelly-v1`;
  material.needsUpdate=true;
}

/** Played Box Jellyfish uses a stronger, lift-synchronised pulse before the world
 * transform. The current owned GLB has identity mesh transforms and native
 * +Y anatomy. This hook composes with the renderer's existing fog and caustics.
 * No geometry or cache-owned texture needs cloning for uniform-only motion.
 */
export function createAuthoredJellySwim({THREE:T,object,seed=.5,anatomy={}}={}) {
  const {bellRimY=.78,bellRadius=.14204,minY=.00034174}=anatomy;
  if(!T||!object?.isObject3D||![bellRimY,bellRadius,minY].every(Number.isFinite)||bellRadius<=0||bellRimY<=minY)return null;
  const materials=new Set();
  object.traverse(mesh=>{if(mesh.isMesh&&!mesh.isSkinnedMesh)for(const material of [mesh.material].flat())if(material?.isMeshStandardMaterial)materials.add(material);});
  if(!materials.size)return null;
  const values={time:{value:0},jellyPhase:{value:(Number.isFinite(seed)?seed:.5)*Math.PI*2},
    jellyRim:{value:bellRimY},jellyAnatomy:{value:[bellRadius,bellRimY-minY]}};
  const restore=[];
  for(const material of materials){
    const prior=material.onBeforeCompile,priorKey=material.customProgramCacheKey,key=priorKey.call(material);
    const saved={transparent:material.transparent,depthWrite:material.depthWrite,forceSinglePass:material.forceSinglePass,
      opacity:material.opacity,side:material.side,transmission:material.transmission};
    material.forceSinglePass=true;if('transmission' in material)material.transmission=0;
    const hook=function(shader,renderer){
      prior.call(this,shader,renderer);Object.assign(shader.uniforms,values);
      shader.vertexShader=`uniform float time,jellyPhase;\n${deformShader}\n${shader.vertexShader}`
        .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
vec3 reefJellyPosition=position;
#ifdef USE_TANGENT
vec3 reefJellyTangent=objectTangent;
#else
vec3 reefJellyTangent=vec3(1.0,0.0,0.0);
#endif
reefJellyDeform(reefJellyPosition,objectNormal,reefJellyTangent);
#ifdef USE_TANGENT
objectTangent=reefJellyTangent;
#endif`)
        .replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed=reefJellyPosition;');
    };
    const cacheKey=()=>`${key}|reef-single-authored-jelly-v1`;
    material.onBeforeCompile=hook;material.customProgramCacheKey=cacheKey;material.needsUpdate=true;
    restore.push(()=>{
      if(material.onBeforeCompile===hook)material.onBeforeCompile=prior;
      if(material.customProgramCacheKey===cacheKey)material.customProgramCacheKey=priorKey;
      for(const [name,value] of Object.entries(saved))if(value!==undefined)material[name]=value;
      material.needsUpdate=true;
    });
  }
  let disposed=false,initialized=false;
  return {uniforms:values,update({time,swimTime,moving=false}={}){
    if(disposed)return;
    const next=Number.isFinite(time)?time:swimTime;
    if((!initialized||moving)&&Number.isFinite(next))values.time.value=next;
    initialized=true;
  },dispose(){if(disposed)return;disposed=true;restore.forEach(fn=>fn());}};
}

/** Copy static source parts into GPU-instanced native meshes. The template and
 * its textures remain owned by the renderer's loader cache. Geometry transforms
 * are baked before normalising the bell, so no source-axis guess is required.
 */
export function createAuthoredJellyMeshes({THREE:T,template,placements,phases,uniforms,placementShader,anatomy={}}) {
  if(!template?.isObject3D)return null;
  template.updateWorldMatrix(true,true);
  const sources=[];
  template.traverse(object=>{if(object.isMesh)sources.push(object);});
  if(!sources.length||sources.length>4||sources.some(object=>object.isSkinnedMesh||object.geometry?.morphAttributes?.position?.length))return null;
  const box=new T.Box3().setFromObject(template),size=box.getSize(new T.Vector3());
  if(![...box.min.toArray(),...box.max.toArray()].every(Number.isFinite)||Math.min(size.x,size.y,size.z)<=0)return null;
  const bellRadius=anatomy.bellRadius??Math.max(size.x,size.z)*.5;
  const bellRimY=anatomy.bellRimY??box.max.y-Math.min(size.x,size.z)*.28;
  if(!Number.isFinite(bellRadius)||bellRadius<=0||!Number.isFinite(bellRimY)||bellRimY<=box.min.y||bellRimY>=box.max.y)return null;
  const scale=1/bellRadius,tailLength=(bellRimY-box.min.y)*scale;
  const center=box.getCenter(new T.Vector3());
  if(anatomy.bellCenterXZ!==undefined){
    if(!Array.isArray(anatomy.bellCenterXZ)||anatomy.bellCenterXZ.length!==2||!anatomy.bellCenterXZ.every(Number.isFinite))return null;
    [center.x,center.z]=anatomy.bellCenterXZ;
  }
  const normalize=new T.Matrix4().makeScale(scale,scale,scale)
    .multiply(new T.Matrix4().makeTranslation(-center.x,-bellRimY,-center.z));
  const meshes=[],identity=new T.Matrix4(),resources=new Set();
  const dispose=()=>{for(const mesh of meshes){mesh.removeFromParent();mesh.dispose();}for(const resource of resources)resource.dispose();};
  try {
    for(const source of sources){
      const geometry=source.geometry.clone();resources.add(geometry);
      geometry.applyMatrix4(new T.Matrix4().multiplyMatrices(normalize,source.matrixWorld));
      if(!geometry.attributes.normal)geometry.computeVertexNormals();
      geometry.setAttribute('jellyPlacement',new T.InstancedBufferAttribute(placements,4));
      geometry.setAttribute('jellyPhase',new T.InstancedBufferAttribute(phases,1));
      const materials=[source.material].flat().map(original=>{
        if(!original?.isMeshStandardMaterial)throw new Error('Authored jelly requires a standard glTF material');
        const material=original.clone();resources.add(material);
        installMaterial(material,{uniforms,placementShader,radius:1,tailLength});return material;
      });
      const mesh=new T.InstancedMesh(geometry,Array.isArray(source.material)?materials:materials[0],phases.length);
      mesh.name=`AuthoredJelly:${source.name||meshes.length}`;mesh.frustumCulled=false;mesh.renderOrder=9;
      mesh.castShadow=false;mesh.receiveShadow=false;
      for(let i=0;i<phases.length;i++)mesh.setMatrixAt(i,identity);
      meshes.push(mesh);
    }
  } catch(error){dispose();throw error;}
  let disposed=false;
  return {meshes,drawCalls:meshes.reduce((sum,mesh)=>sum+(Array.isArray(mesh.material)?mesh.geometry.groups.length:1),0),
    dispose(){if(disposed)return;disposed=true;dispose();}};
}
