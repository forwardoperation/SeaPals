import {stormLightning} from './livingReefWeather.mjs';
import {validatePlatformCalibration} from './livingReefCamera.mjs';
import {reefCausticShader,makeCausticUniforms} from './livingReefCaustics.mjs';
import {REEF_SUN_TO_LIGHT} from './livingReefCalibration.mjs';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const conditionAmount=value=>typeof value==='number'?Number.isFinite(value)?clamp(value,0,1):0:value?1:0;
export function platformWaterState(theme={}) {
  const id=theme.id,night=id==='midnight',storm=!!theme.storm;
  const cloudy=id==='bleak-overcast',murky=id==='murky-water'||id==='algae-bloom';
  return {
    sunlight:night||storm?0:cloudy?.16:murky?.32:clamp((theme.brightness??2.2)/2.2,.35,1.4),
    waves:storm?2.8:id==='undertow'?1.65:.55,
    night:night?1:0,
    tintAmount:id==='red-tide'?.90:id==='murky-water'?.78:id==='algae-bloom'?.65:night?.88:cloudy||storm?.62:0,
    brightness:night?.12:storm?.38:cloudy?.66:murky?.8:1,
  };
}

// Forward depth from the bake is sufficient to recover a world point and to
// project the source sun. Both use the *uncropped* source projection.
export function platformSunUv(frame) {
  const {forward:f,up:u,verticalFovDeg}=frame.camera;
  const r=[f[1]*u[2]-f[2]*u[1],f[2]*u[0]-f[0]*u[2],f[0]*u[1]-f[1]*u[0]];
  const dot=a=>a.reduce((sum,n,i)=>sum+n*REEF_SUN_TO_LIGHT[i],0);
  const tangent=Math.tan(verticalFovDeg*Math.PI/360),depth=dot(f);
  return [.5+dot(r)/(2*depth*tangent*frame.width/frame.height),.5+dot(u)/(2*depth*tangent)];
}

// The fixed camera has a colour capture and matching camera-forward depth.
// A single opaque draw restores terrain occlusion without shipping the source
// terrain mesh. Colour and depth always share the same cover crop.
export function platformCrop(sourceAspect, viewportAspect) {
  return [Math.min(1,viewportAspect/sourceAspect),Math.min(1,sourceAspect/viewportAspect)];
}
export function platformDepthBuffer(metres,near,far) {
  if(!(metres>near)||metres>=far)return metres<=near?0:1;
  return far/(far-near)-far*near/((far-near)*metres);
}
export function createReefPlatform({THREE:T,scene,causticUniforms=makeCausticUniforms()}) {
  const loader=new T.TextureLoader(),cache=new Map();
  let disposed=false,serial=0,shown=false,aspect=1,sourceAspect=1,frame=null,initialized=false;
  const uniforms={...causticUniforms,image:{value:null},depthMap:{value:null},crop:{value:new T.Vector2(1,1)},depthRange:{value:new T.Vector2(.1,300)},clip:{value:new T.Vector2(.15,300)},time:{value:0},tint:{value:new T.Color()},tintAmount:{value:0},brightness:{value:1},lightning:{value:0},sunlight:{value:1},waves:{value:.55},night:{value:0},proceduralSurface:{value:0},sunUv:{value:new T.Vector2(.39,.75)},tangents:{value:new T.Vector2(1,1.25)},eye:{value:new T.Vector3()},forward:{value:new T.Vector3()},right:{value:new T.Vector3()},up:{value:new T.Vector3()}};
  Object.assign(uniforms,{coralMask:{value:null},coralMaskReady:{value:0},coralBleach:{value:0},coralDisease:{value:0}});
  const material=new T.ShaderMaterial({uniforms,depthTest:true,depthWrite:true,toneMapped:false,fog:false,
    vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,1.,1.);}`,
    fragmentShader:`
      varying vec2 vUv;
      uniform sampler2D image,depthMap,coralMask;
      uniform vec2 crop,depthRange,clip,sunUv,tangents;
      uniform vec3 tint,eye,forward,right,up;
      uniform float time,tintAmount,brightness,lightning,sunlight,waves,night,proceduralSurface;
      uniform float coralMaskReady,coralBleach,coralDisease;
      ${reefCausticShader}
      // Crossing wave trains have different wavelengths, directions and phase
      // speeds. Their analytic slopes drive refraction, sun breakup and shafts.
      vec3 wavesAt(vec2 p){
        vec3 sum=vec3(0.);
        vec2 d=vec2(.94,.34);float k=4.7;float a=dot(p,d)*k-time*.57;
        sum+=vec3(sin(a),d*k*cos(a))*.065;
        d=vec2(-.57,.82);k=8.3;a=dot(p,d)*k-time*.81;
        sum+=vec3(sin(a),d*k*cos(a))*.029;
        d=vec2(.37,.93);k=15.6;a=dot(p,d)*k-time*1.07;
        sum+=vec3(sin(a),d*k*cos(a))*.012;
        d=vec2(-.91,.42);k=27.1;a=dot(p,d)*k-time*1.39;
        sum+=vec3(sin(a),d*k*cos(a))*.004;
        return sum;
      }
      float shaft(vec2 q,float direction,float spread,float phase){
        float angle=atan(q.y,q.x);
        float dance=sin(time*.37+phase)*.035+sin(time*.19+phase*2.)*.045;
        float gap=atan(sin(angle-direction-dance),cos(angle-direction-dance));
        float opening=.52+.48*sin(time*.29+phase);
        return exp(-.5*gap*gap/(spread*spread))*opening*exp(-length(q)*.72);
      }
      void main(){
        vec2 uv=(vUv-.5)*crop+.5;
        vec3 packed=texture2D(depthMap,uv).rgb;
        float code=floor(packed.r*255.+.5)*256.+floor(packed.g*255.+.5);
        float metres=mix(depthRange.x,depthRange.y,code/65534.);
        bool terrain=code<65534.5 && packed.b>.5 && metres<clip.y;
        gl_FragDepth=terrain?clamp(clip.y/(clip.y-clip.x)-clip.y*clip.x/((clip.y-clip.x)*max(metres,clip.x)),0.,1.):1.;
        vec2 angular=(uv-.5)*2.*tangents;
        vec3 viewRay=forward+right*angular.x+up*angular.y;
        vec3 wave=wavesAt(angular*1.2+reefSwellOffset*.012);
        vec2 ripples=vec2(sin(angular.x*71.+angular.y*36.-time*1.7),
          sin(angular.y*59.-angular.x*27.+time*1.31));
        vec2 refracted=angular+(wave.yz*.045+ripples*.012)*waves;
        // Never distort terrain UVs: depth and planted coral stay registered.
        vec2 waterUv=clamp(uv+wave.yz*.008*waves,vec2(.002),vec2(.998));
        // Refraction cannot drag a foreground rock into a sky-depth pixel.
        if(!terrain&&texture2D(depthMap,waterUv).b>.5)waterUv=uv;
        vec3 base=texture2D(image,terrain?uv:waterUv).rgb;
        float lum=dot(base,vec3(.2126,.7152,.0722));
        vec3 colored=tint*lum/max(dot(tint,vec3(.2126,.7152,.0722)),.02);
        base=mix(base,colored,tintAmount)*brightness;
        // Source primitive-stencil coverage separates living coral from bare
        // limestone and dead rubble. Never infer this from the blue colour.
        if(terrain&&coralMaskReady>.5&&(coralBleach>0.||coralDisease>0.)){
          float coverage=texture2D(coralMask,uv).r;
          vec3 pale=vec3(.82,.87,.90)*(.20+.72*sqrt(max(lum,0.)));
          vec3 brown=vec3(.28,.13,.052)*(.40+sqrt(max(lum,0.)));
          float visibility=exp(-metres*.028);
          base=mix(base,pale,coverage*coralBleach*visibility);
          base=mix(base,brown,coverage*coralDisease*visibility);
        }
        // Wave-driven shade and caustic focus move over the actual rock relief.
        // No extra shadow render and no creature shadows are needed.
        if(terrain){
          vec3 world=eye+viewRay*metres;
          float focus=reefWaterCaustic(world);
          vec3 broadWave=wavesAt(world.xz*.55+reefSwellOffset*.17);
          float shade=clamp(.65+dot(broadWave.yz,vec2(.55,.75)),.25,1.);
          base*=1.+reefCausticStrength*(focus*.72-.23+(shade-.65)*.55);
          base+=vec3(.035,.054,.068)*focus*reefCausticStrength;
        }else{
          // Subtle changing surface facets become broader, faster-looking
          // swells in storm weather. Depth/occlusion remain unmodified.
          float slope=dot(wave.yz,vec2(-.6,.9))*waves;
          float crest=.5+.5*slope/(1.+abs(slope));
          float surface=smoothstep(-.05,.65,normalize(viewRay).y);
          base*=1.+surface*(crest-.5)*(.22+waves*.07);
          base+=vec3(.014,.040,.055)*pow(crest,5.)*surface*brightness*(1.-night*.92);
        }
        if(proceduralSurface>.5){
          // One warped angular coordinate anchors both disk and every shaft.
          vec2 q=refracted-(sunUv-.5)*2.*tangents;
          float distance=length(q);
          float halo=exp(-distance*distance/.045);
          float disk=1.-smoothstep(.021,.031,distance);
          float rays=shaft(q,-1.57,.075,.7)+shaft(q,-2.07,.13,2.8)*.8
            +shaft(q,-.99,.11,4.4)*.65+shaft(q,-2.65,.10,6.2)*.4
            +shaft(q,-.43,.08,8.4)*.3;
          rays*=smoothstep(.018,.12,distance);
          float path=terrain?1.-exp(-metres*.12):1.;
          base+=vec3(.36,.66,.86)*rays*sunlight*.30*path;
          if(!terrain)base+=vec3(.78,.91,1.)*(disk*1.1+halo*.17)*sunlight;
        }
        base=base*(1.+lightning*.72)+vec3(.22,.39,.58)*lightning*.30;
        gl_FragColor=vec4(max(base,vec3(0.)),1.);
        #include <colorspace_fragment>
      }`});
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material);
  mesh.name='UnrealReefPlatform';mesh.frustumCulled=false;mesh.renderOrder=-1000;mesh.visible=false;scene.add(mesh);
  function load(url,data){
    if(cache.has(url))return cache.get(url).promise;
    const entry={texture:null,promise:null};
    entry.promise=new Promise(resolve=>loader.load(url,texture=>{
      if(disposed){texture.dispose();resolve(null);return;}
      texture.colorSpace=data?T.NoColorSpace:T.SRGBColorSpace;
      texture.minFilter=texture.magFilter=data===true?T.NearestFilter:T.LinearFilter;
      texture.generateMipmaps=false;texture.needsUpdate=true;entry.texture=texture;resolve(texture);
    },undefined,()=>{cache.delete(url);resolve(null);}));cache.set(url,entry);return entry.promise;
  }
  function resize(){uniforms.crop.value.fromArray(platformCrop(sourceAspect,aspect));}
  return {
    async setFrame(next){
      if(disposed)return false;
      const request=++serial;
      if(!next?.url||!next.depth?.url)return false;
      try{validatePlatformCalibration(next);}catch{return false;}
      if(!Number.isFinite(next.depth.minMeters)||!Number.isFinite(next.depth.maxMeters)||next.depth.minMeters<=0||next.depth.maxMeters<=next.depth.minMeters)return false;
      const [colour,depth,mask]=await Promise.all([load(next.url,false),load(next.depth.url,true),next.coralMask?.url?load(next.coralMask.url,'mask'):null]);
      if(disposed||request!==serial||!colour||!depth||(next.coralMask?.url&&!mask))return false;
      frame=next;sourceAspect=next.width/next.height;
      uniforms.image.value=colour;uniforms.depthMap.value=depth;
      uniforms.coralMask.value=mask;uniforms.coralMaskReady.value=mask?1:0;
      uniforms.depthRange.value.set(next.depth.minMeters,next.depth.maxMeters);
      uniforms.clip.value.set(next.camera.near,next.camera.far);
      uniforms.eye.value.fromArray(next.camera.position);uniforms.forward.value.fromArray(next.camera.forward);uniforms.up.value.fromArray(next.camera.up);
      uniforms.right.value.crossVectors(uniforms.forward.value,uniforms.up.value).normalize();
      const tangent=Math.tan(next.camera.verticalFovDeg*Math.PI/360);
      uniforms.tangents.value.set(tangent*sourceAspect,tangent);uniforms.sunUv.value.fromArray(platformSunUv(next));
      uniforms.proceduralSurface.value=next.proceduralSurface?1:0;
      resize();mesh.visible=shown;return true;
    },
    resize(width,height){if(disposed||!(width>0)||!(height>0))return;aspect=width/height;resize();},
    update({theme={},clock=0,moving=false}={}){
      if(disposed)return;
      if(Number.isFinite(clock)&&(moving||!initialized))uniforms.time.value=clock;
      initialized=true;uniforms.tint.value.set(theme.water??'#1069ad');
      const water=platformWaterState(theme);
      uniforms.coralBleach.value=conditionAmount(theme.bleach);uniforms.coralDisease.value=conditionAmount(theme.disease);
      for(const key of ['tintAmount','brightness','sunlight','waves','night'])uniforms[key].value=water[key];
      uniforms.lightning.value=stormLightning(uniforms.time.value,moving,!!theme.storm);
    },
    set visible(value){shown=!!value;mesh.visible=shown&&!!frame&&!disposed;},
    get visible(){return mesh.visible;},
    dispose(){if(disposed)return;disposed=true;serial++;scene.remove(mesh);mesh.geometry.dispose();material.dispose();for(const e of cache.values())e.texture?.dispose();cache.clear();},
  };
}
