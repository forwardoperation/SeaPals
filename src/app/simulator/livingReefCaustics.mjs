import { waterSwell } from './livingReefWeather.mjs';

// The same moving light field is projected onto the captured reef and local
// creatures/coral. Texture data comes from the user's Unreal light material.
export const reefCausticShader = `
uniform sampler2D reefCausticMap;
uniform float reefCausticReady, reefCausticTime, reefCausticStrength, reefCausticScale;
uniform vec2 reefSwellOffset;
uniform float reefSwellCompression;
float reefWaterCaustic(vec3 world) {
  world.xz = world.xz * reefSwellCompression + reefSwellOffset;
  // The original light's local Z/Y projection, converted from Unreal X/Y/Z
  // to client X/Z/Y. The sun, shadows and caustics now share one basis.
  vec2 uv=vec2(dot(world,vec3(-.585606,.669131,-.457526)),
    dot(world,vec3(.615661,0.,-.788011)))*reefCausticScale;
  // Long crossing swells bend the light cells locally. Three texture samples
  // remain sufficient; the field now focuses and unfurls instead of only
  // translating three rigid sheets over the reef.
  vec2 warp=vec2(sin(uv.y*5.7+reefCausticTime*.43)+.45*sin(uv.x*9.1-reefCausticTime*.29),
    cos(uv.x*6.3-reefCausticTime*.37)+.40*sin(uv.y*8.4+reefCausticTime*.23))*.022;
  uv+=warp;
  // A single initialized result also avoids a spurious uninitialized-return
  // diagnostic when WebKit translates the texture branch to HLSL.
  float focus=0.0;
  if(reefCausticReady>.5){
    // Retain M_Caustics' three panners and cas=20 product, with a small
    // differential refraction between layers. Bound peaks for mobile exposure.
    float a=texture2D(reefCausticMap,uv+reefCausticTime*vec2(.012,.0134)).r;
    float b=texture2D(reefCausticMap,uv-warp*.42+reefCausticTime*vec2(.048,0.0)).r;
    float c=texture2D(reefCausticMap,uv+warp*.37+reefCausticTime*vec2(0.0,-.04)).r;
    focus=min(a*b*c*20.0,1.75);
  }else{
    vec2 q=world.xz*1.35+vec2(reefCausticTime*.08,reefCausticTime*.06);
    focus=pow(1.0-abs(sin(q.x+sin(q.y))*sin(q.y+cos(q.x*.7))),14.0);
  }
  return focus;
}`;

export function makeCausticUniforms() {
  return {reefCausticMap:{value:null},reefCausticReady:{value:0},reefCausticTime:{value:0},reefCausticStrength:{value:1},reefCausticScale:{value:1/10.24},reefSwellOffset:{value:[0,0]},reefSwellCompression:{value:1}};
}

export function updateCausticSwell(uniforms, theme, clock) {
  const swell = waterSwell(theme, clock);
  uniforms.reefSwellOffset.value[0] = swell.x;
  uniforms.reefSwellOffset.value[1] = swell.z;
  uniforms.reefSwellCompression.value = swell.compression;
}

export function causticStrength(theme={},arena='reef') {
  if(arena==='deep'||theme.id==='midnight')return .08;
  if(theme.storm)return .36;
  if(theme.id==='murky-water')return .25;
  if(theme.id==='bleak-overcast'||theme.id==='algae-bloom')return .38;
  return Math.max(.25,Math.min(1.45,(theme.brightness??2.2)/2.2));
}

export function createReefCaustics({THREE:T}) {
  const uniforms=makeCausticUniforms();
  const loader=new T.TextureLoader();
  let disposed=false,texture=null,requestedUrl=null;
  return {
    uniforms,
    load(url,onLoaded=()=>{}) {
      if(!url||requestedUrl===url||disposed)return;
      requestedUrl=url;
      loader.load(url,loaded=>{
        if(disposed||requestedUrl!==url){loaded.dispose();return;}
        texture?.dispose();texture=loaded;
        texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;
        texture.needsUpdate=true;uniforms.reefCausticMap.value=texture;uniforms.reefCausticReady.value=1;
        onLoaded();
      },undefined,()=>{requestedUrl=null;});
    },
    applyMaterial(material) {
      if(!material?.isMeshStandardMaterial||material.userData.reefCaustics||/cornea/i.test(material.name))return;
      material.userData.reefCaustics=true;
      const originalCompile=material.onBeforeCompile;
      const originalCacheKey=material.customProgramCacheKey();
      material.onBeforeCompile=function(shader,renderer){
        originalCompile.call(this,shader,renderer);
        Object.assign(shader.uniforms,uniforms);
        shader.vertexShader=`varying vec3 vReefCausticWorld;\n${shader.vertexShader}`.replace('#include <project_vertex>',`#include <project_vertex>
vec4 reefLightWorld=vec4(transformed,1.0);
#ifdef USE_BATCHING
reefLightWorld=batchingMatrix*reefLightWorld;
#endif
#ifdef USE_INSTANCING
reefLightWorld=instanceMatrix*reefLightWorld;
#endif
vReefCausticWorld=(modelMatrix*reefLightWorld).xyz;`);
        shader.fragmentShader=`varying vec3 vReefCausticWorld;\n${reefCausticShader}\n${shader.fragmentShader}`.replace('#include <opaque_fragment>',`
float reefLight=reefWaterCaustic(vReefCausticWorld)*smoothstep(.05,.8,normal.z);
outgoingLight*=1.0+reefCausticStrength*(reefLight*1.35-.07);
#include <opaque_fragment>`);
      };
      material.customProgramCacheKey=()=>`${originalCacheKey}|reef-water-caustics-v4`;
      material.needsUpdate=true;
    },
    setProjection() { uniforms.reefCausticScale.value=1/10.24; },
    update(theme,clock,arena) { uniforms.reefCausticTime.value=clock;uniforms.reefCausticStrength.value=causticStrength(theme,arena);updateCausticSwell(uniforms,theme,clock); },
    dispose() { disposed=true;texture?.dispose();texture=null;uniforms.reefCausticMap.value=null;uniforms.reefCausticReady.value=0; },
  };
}
