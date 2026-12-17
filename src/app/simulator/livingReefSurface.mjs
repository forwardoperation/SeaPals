import { stormLightning, waterSwell } from './livingReefWeather.mjs';

const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

/** Looking up through water: one opaque draw, no textures or render targets. */
export function createReefSurface({THREE:T,scene}) {
  let disposed=false,initialized=false;
  const uniforms={
    aspect:{value:1},resolution:{value:new T.Vector2(1,1)},time:{value:0},
    deepColor:{value:new T.Color('#03205c')},rimColor:{value:new T.Color('#0878b7')},
    windowColor:{value:new T.Color('#32c9c5')},sunColor:{value:new T.Color('#e5fff0')},
    sunlight:{value:1},murk:{value:0},night:{value:0},storm:{value:0},
    lightning:{value:0},swell:{value:new T.Vector3(0,0,1)},drift:{value:.22},
  };
  const geometry=new T.PlaneGeometry(2,2);
  const material=new T.ShaderMaterial({
    uniforms,transparent:false,depthWrite:false,depthTest:false,toneMapped:false,fog:false,
    vertexShader:`
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=vec4(position.xy,1.0,1.0);}
    `,
    fragmentShader:`
      precision highp float;
      varying vec2 vUv;
      uniform float aspect,time,sunlight,murk,night,storm,lightning,drift;
      uniform vec2 resolution;
      uniform vec3 deepColor,rimColor,windowColor,sunColor,swell;

      float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      vec3 waterNoise(vec2 p){
        vec2 cell=floor(p),f=fract(p),u=f*f*(3.0-2.0*f),du=6.0*f*(1.0-f);
        float a=hash21(cell),b=hash21(cell+vec2(1.0,0.0));
        float c=hash21(cell+vec2(0.0,1.0)),d=hash21(cell+vec2(1.0,1.0));
        float cross=a-b-c+d;
        return vec3(a+(b-a)*u.x+(c-a)*u.y+cross*u.x*u.y,
          du.x*((b-a)+cross*u.y),du.y*((c-a)+cross*u.x));
      }
      vec3 waterFacets(vec2 p){
        vec3 result=vec3(0.0);float weight=.54;
        mat2 rotation=mat2(1.63,1.16,-1.16,1.63),basis=mat2(1.0);
        // Four fixed octaves carry analytic derivatives. Rotated domains
        // remove an axis-aligned grid without finite-difference resampling.
        for(int octave=0;octave<4;octave++){
          float layer=float(octave);
          // Independent velocities make the interference evolve locally;
          // they do not merely pan a fixed noise photograph under the sun.
          vec2 flow=vec2(.17+layer*.053,-.11+layer*.071)*time;
          vec3 n=waterNoise(p+flow);
          result.x+=weight*n.x;
          result.yz+=weight*vec2(dot(n.yz,basis[0]),dot(n.yz,basis[1]));
          p=rotation*p+vec2(13.7,7.9);basis=rotation*basis;weight*=.47;
        }
        return result;
      }
      float angularGap(float a,float b){return atan(sin(a-b),cos(a-b));}
      float lightFan(vec2 q,float angle,float spread,float phase){
        float opening=.24+.76*pow(.5+.5*sin(time*.24+phase),1.4);
        float sway=sin(time*.14+phase)*.065;
        float across=angularGap(atan(q.y,q.x),angle+sway);
        float distance=length(q);
        float split=spread*(.31+.13*sin(time*.29+phase));
        float inner=(across-split)/(spread*.35),outer=(across+split)/(spread*.52);
        float filament=.36+.40*exp(-.5*inner*inner)+.24*exp(-.5*outer*outer);
        return exp(-.5*across*across/(spread*spread))*opening*filament
          *smoothstep(.06,.3,distance)*exp(-distance*(.7+murk*1.3));
      }
      float suspendedGrain(vec2 p,float layer){
        // Sparse, slightly asymmetric grains, never bubbles or a screen grid.
        vec2 q=p*(27.0+layer*12.0)+vec2(time*.015,-time*.022)*(1.0+layer*.3);
        vec2 cell=floor(q),local=fract(q);
        float seed=hash21(cell+layer*41.0);
        vec2 center=vec2(hash21(cell+2.7),hash21(cell+19.2))*.72+.14;
        float size=mix(.016,.046,hash21(cell+8.4));
        float aa=max(.007,(27.0+layer*12.0)/max(resolution.y,1.0));
        vec2 d=abs(local-center)*vec2(1.0,.7+seed*.6);
        float fleck=1.0-smoothstep(size,size+aa,d.x+d.y*.8);
        return fleck*step(.987-layer*.002,seed)*(.35+.65*seed);
      }
      void main(){
        // Height-based screen coordinates keep ripple scale and sun circular
        // in both portrait and landscape. The surface is tilted with the view.
        vec2 p=(vUv-.5)*vec2(aspect,1.0);
        vec3 view=normalize(vec3(p.x*1.56,1.0,(p.y-.10)*1.56));
        float up=view.y*.978+view.z*.208;
        vec2 surfacePoint=view.xz/max(up,.24);
        surfacePoint=surfacePoint*swell.z+swell.xy*.018;
        float flow=time*(.095+storm*.045);
        vec2 warp=vec2(sin(surfacePoint.y*3.7+flow*.7)+sin(surfacePoint.x*2.1-flow*.4),
          cos(surfacePoint.x*3.1-flow*.6)+sin(surfacePoint.y*2.5+flow*.5))*.15;
        vec2 q=surfacePoint+warp+vec2(flow*.27,-flow*.18);
        vec3 facets=waterFacets(q*4.3);
        vec2 longSlope=vec2(.10,.035)*cos(dot(q,vec2(7.2,2.1))-flow)
          +vec2(-.045,.085)*cos(dot(q,vec2(-3.8,10.4))+flow*.7);
        vec2 slope=facets.yz*(.20+storm*.10)+longSlope;
        vec3 normal=normalize(vec3(-slope.x,1.0,-slope.y));
        float incidence=dot(view,normal);
        float window=smoothstep(.63,.77,incidence);
        // Light above the surface refracts through the moving wave normals.
        // Broken glints follow those normals instead of drawing bright lines
        // on a ceiling or repeating a caustic texture.
        vec3 transmitted=refract(view,-normal,1.333);
        vec3 sunDirection=normalize(vec3(.19,1.0,.36));
        float sunAlignment=max(0.0,dot(transmitted,sunDirection));
        float sunGlints=pow(sunAlignment,190.0);
        float glintHalo=pow(sunAlignment,25.0);
        float cloud=.79+.13*sin(q.x*2.1+q.y*1.3+flow*.31)
          +.08*sin(q.y*3.9-q.x*.7-flow*.24);
        vec2 sunPosition=vec2(.10,.27);
        vec2 towardSun=p-sunPosition;
        float sunDistance=dot(towardSun,towardSun);
        float halo=exp(-sunDistance/(.075+murk*.09));
        float crest=clamp(.5+dot(slope,vec2(-.8,1.15)),0.0,1.0);
        vec3 reflection=mix(deepColor*.48,rimColor*.62,.18+facets.x*.58);
        reflection+=rimColor*pow(crest,4.0)*.20;
        vec3 sky=mix(rimColor*.58,windowColor,.22+facets.x*.45);
        sky*=.64+crest*.58;
        vec3 color=mix(reflection,sky,window);
        color+=windowColor*pow(crest,7.0)*window*.20*sunlight;
        color+=sunColor*(halo*.075+glintHalo*.22+sunGlints*1.15)
          *window*sunlight*(1.0-murk*.65)*cloud;

        vec2 ray=p-sunPosition;
        float fans=lightFan(ray,-1.63,.13,.8)*.9
          +lightFan(ray,-2.18,.20,2.9)*.7
          +lightFan(ray,-.96,.15,4.7)*.65;
        // Wide, fading shafts suggest a lit water column without ray marching.
        color+=mix(windowColor,sunColor,.48)*fans*.42*sunlight*(1.0-night*.75);
        float grain=suspendedGrain(p+swell.xy*.009,0.0)
          +suspendedGrain(p*.83-swell.xy*.006,1.0)*.45;
        color+=mix(rimColor,sunColor,.38)*grain*drift*(.28+halo*.8);
        float vignette=smoothstep(.45,1.2,length((vUv-.5)*vec2(.8,1.0)));
        color*=1.0-vignette*.19;
        // Isolated shared storm strikes have a sharp attack and decay; no
        // shader-generated flicker, and reduced motion always sets this to0.
        color+=vec3(.62,.82,1.0)*lightning*(.12+window*.34+halo*.20);
        gl_FragColor=vec4(max(color,vec3(0.0)),1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='UnderwaterSurfaceBackdrop';mesh.frustumCulled=false;mesh.renderOrder=-1000;mesh.visible=false;
  scene.add(mesh);
  return {
    get visible(){return !disposed&&mesh.visible;},
    set visible(value){if(!disposed)mesh.visible=!!value;},
    resize(width,height){
      if(disposed||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return;
      uniforms.aspect.value=width/height;uniforms.resolution.value.set(width,height);
    },
    update({theme={},clock=0,moving=false,arena='reef'}={}){
      if(disposed)return;
      if(Number.isFinite(clock)&&(moving||!initialized))uniforms.time.value=clock;
      initialized=true;
      const id=theme.id??'clear-water',deep=arena==='deep',night=deep||id==='midnight';
      const storm=!!theme.storm,murky=id==='murky-water'||id==='algae-bloom',red=id==='red-tide';
      uniforms.deepColor.value.set(red?'#260b16':murky?'#052b29':night?'#01071b':'#03205c');
      uniforms.rimColor.value.set(red?'#a23923':murky?'#1a7065':night?'#07345f':'#0878b7');
      uniforms.windowColor.value.set(red?'#e98656':murky?'#8bbd7c':night?'#237695':'#32c9c5');
      uniforms.sunColor.value.set(theme.light??'#e5fff0');
      if(storm){
        uniforms.deepColor.value.set('#020e25');uniforms.rimColor.value.set('#103b52');
        uniforms.windowColor.value.set('#397d84');
      }else if(arena==='open-ocean'&&!red&&!murky&&!night){
        uniforms.deepColor.value.set('#02164b');uniforms.rimColor.value.set('#066aa8');
      }
      const brightness=Number.isFinite(theme.brightness)?theme.brightness:2.2;
      uniforms.sunlight.value=night||storm?0:clamp(brightness/2.2,.35,1.5);
      uniforms.murk.value=murky?.9:storm?.7:clamp(((theme.fog??.008)-.008)*14,0,.7);
      uniforms.night.value=night?1:0;uniforms.storm.value=storm?1:0;
      uniforms.drift.value=night?.12:clamp((theme.particles??.25)*.5,.12,.4);
      const swell=waterSwell(theme,uniforms.time.value);
      uniforms.swell.value.set(swell.x,swell.z,swell.compression);
      uniforms.lightning.value=stormLightning(uniforms.time.value,moving,storm);
    },
    dispose(){
      if(disposed)return;disposed=true;scene.remove(mesh);geometry.dispose();material.dispose();
    },
  };
}
