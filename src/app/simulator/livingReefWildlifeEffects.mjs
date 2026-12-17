import { makeAtmosphereUniforms, reefAtmosphereShader } from './livingReefAtmosphere.mjs';
import { createAuthoredJellyMeshes } from './livingReefJelly.mjs';

const TAU = Math.PI * 2;
const MAX_JELLIES = 18;
const NET_COUNT = 2;
const hash = value => { const x = Math.sin(value * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// Shared with the shader layout below. Sampling only the settled footprints
// keeps terrain work out of the animation loop.
function netFootprint(index, u, v, width, depth) {
  const angle = index ? -.28 : .08, spanX = index ? .51 : .68, spanZ = index ? .34 : .37;
  const cx = index ? -.24 : .18, cz = index ? .24 : -.30;
  const x = (u - .5) * spanX * width, z = (v - .5) * spanZ * depth;
  return [cx * width + Math.cos(angle) * x - Math.sin(angle) * z,
    cz * depth + Math.sin(angle) * x + Math.cos(angle) * z];
}

// Three instanced draws: a translucent sculpted bell, four oral ribbons, and
// fine marginal tentacles. No transmission buffer, texture downloads or shadows.
function bellGeometry(T) {
  const positions = [], uv = [], indices = [], sides = 48, rings = 12;
  for (let ring = 0; ring <= rings; ring++) for (let side = 0; side <= sides; side++) {
    const r = ring / rings, a = side / sides * TAU;
    const edge = 1 + .024 * Math.sin(a * 24) * Math.pow(r, 7);
    positions.push(Math.cos(a) * r * edge, .5 * Math.sqrt(Math.max(0, 1 - r * r)), Math.sin(a) * r * edge);
    uv.push(Math.cos(a) * r * .5 + .5, Math.sin(a) * r * .5 + .5);
    if (ring < rings && side < sides) {
      const i = ring * (sides + 1) + side;
      indices.push(i, i + sides + 1, i + 1, i + 1, i + sides + 1, i + sides + 2);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

// Coordinates encode ribbon side, distance from bell and strand index. The
// vertex shader bends the entire strip; it is not a collection of rigid rods.
function ribbons(T, strands, segments) {
  const positions = [], uv = [], indices = [];
  for (let strand = 0; strand < strands; strand++) {
    const offset = positions.length / 3;
    for (let step = 0; step <= segments; step++) for (const side of [-1, 1]) {
      positions.push(side, step / segments, strand);
      uv.push((side + 1) / 2, step / segments);
    }
    for (let step = 0; step < segments; step++) {
      const i = offset + step * 2;
      indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

const common = `
uniform vec2 worldSize, netGrid;
uniform float time, current, deep, entranceTime;
varying vec3 vWorld;
varying vec2 vUv;
varying float vEntrance;
${reefAtmosphereShader}
`;
const jellyTransform = `
attribute vec4 jellyPlacement;
attribute float jellyPhase;
varying float vPhase;
vec3 jellyPlace(vec3 local) {
  // The scene transition already fades this field in. Start with a populated
  // water column instead of sending every jelly on the same sideways commute.
  vEntrance = 1.0;
  float phase = time * 1.65 + jellyPhase;
  float angle = jellyPhase * .37 + sin(time * .09 + jellyPhase) * .16;
  local.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * local.xz;
  vec3 center = vec3(jellyPlacement.x * worldSize.x, jellyPlacement.y, jellyPlacement.z * worldSize.y);
  center.x += sin(time * .105 + jellyPhase) * .58;
  center.z += cos(time * .083 + jellyPhase * 1.7) * .65;
  center.y += sin(phase - .55) * .12 + sin(time * .23 + jellyPhase) * .25;
  return center + local * jellyPlacement.w;
}
vec3 jellyWorld(vec3 local) {
  float contraction=pow(.5+.5*sin(time*1.65+jellyPhase),2.0);
  local.xz*=1.0-.14*contraction;
  local.y*=.86+.25*contraction;
  return jellyPlace(local);
}
`;
const netTransform = `
attribute float netIndex;
attribute vec2 netGround;
vec3 netAt(vec2 p) {
  float arrival = smoothstep(0.0, 6.2, max(0.0, entranceTime - netIndex * 1.05));
  vEntrance = smoothstep(0.0, .12, arrival);
  float sag = sin(p.x * 3.141593);
  float wave = sin(p.x * 8.0 + p.y * 5.3 - time * .39) * sin(p.y * 3.141593);
  float angle = mix(.08,-.28,netIndex);
  vec2 span = mix(vec2(.68,.37),vec2(.51,.34),netIndex) * worldSize;
  vec2 center = mix(vec2(.18,-.30),vec2(-.24,.24),netIndex) * worldSize;
  vec2 footprint = (p-.5)*span;
  footprint = vec2(cos(angle)*footprint.x-sin(angle)*footprint.y,sin(angle)*footprint.x+cos(angle)*footprint.y);
  vec3 point = vec3(center.x+footprint.x, mix(netGround.x,netGround.y,netIndex)+.14, center.y+footprint.y);
  // Raised float line, slack centre and weighted lower edge rest on the
  // sampled terrain. The residual billow is centimetres, not hovering cloth.
  point.y += (1.0-p.y)*.24 + sag*sin(p.y*3.141593)*.15;
  point.y += wave * (.035 + current * .012);
  point.y += (1.0-arrival) * (9.0 + sag*1.7 - p.y*1.2);
  point.x += (1.0-arrival)*mix(-.20,.52,netIndex)*worldSize.x;
  point.z -= (1.0-arrival)*mix(.64,.28,netIndex)*worldSize.y;
  point.x += wave * .025;
  point.z += sin(time*.27+p.x*6.0+netIndex)*p.y*.035;
  return point;
}
`;

export function createReefWildlifeEffects({ THREE: T, scene, atmosphereUniforms, heightAt } = {}) {
  let disposed = false, initialized = false, activation = null, enteredAt = 0;
  let terrainHeightAt = heightAt;
  const terrainAttributes = [];
  const uniforms = {
    ...makeAtmosphereUniforms(T), ...(atmosphereUniforms ?? {}),
    worldSize: { value: new T.Vector2(32, 48) }, netGrid: { value: new T.Vector2(57, 38) },
    time: { value: 0 }, current: { value: .16 }, deep: { value: 0 },
    entranceTime: { value: 30 },
  };
  const group = new T.Group(); group.name = 'ReefWildlifeEffects'; scene.add(group);
  const jellyGroup = new T.Group(); jellyGroup.name = 'MoonJellyField'; group.add(jellyGroup);
  const netGroup = new T.Group(); netGroup.name = 'SettlingFishingNets'; group.add(netGroup);
  function material(vertex, fragment, { transparent = true, side = T.DoubleSide } = {}) {
    return new T.ShaderMaterial({
      uniforms, transparent, side, depthWrite: !transparent, depthTest: true,
      toneMapped: false, fog: false, forceSinglePass: true,
      vertexShader: `${common}\n${vertex}`,
      fragmentShader: `${common}\n${fragment}`,
    });
  }
  const bellMaterial = material(`${jellyTransform}
    void main() {
      vUv = uv; vPhase = jellyPhase;
      vec3 p = position;
      p.y += sin(atan(p.z,p.x+.00001)*24.0 + time*.8 + jellyPhase) * .016 * pow(length(p.xz), 5.0);
      vWorld = jellyWorld(p);
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld,1.0);
    }`, `
    varying float vPhase;
    float horseshoe(vec2 p, float angle) {
      p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * p;
      vec2 q = (p - vec2(.31,0.0)) / vec2(.16,.115);
      float ring = 1.0 - smoothstep(.16,.32,abs(length(q)-1.0));
      return ring * smoothstep(-.95,-.45,q.x);
    }
    void main() {
      vec2 p = (vUv-.5)*2.0; float r = length(p), angle = atan(p.y,p.x+.00001);
      float rim = exp(-pow((r-.925)/.045,2.0));
      float canal = 1.0-smoothstep(.018,.064,abs(sin(angle*8.0 + sin(r*15.0)*.065)));
      canal *= smoothstep(.36,.57,r)*(1.0-smoothstep(.91,.99,r));
      float gonads = 0.0;
      for(int i=0;i<4;i++) gonads += horseshoe(p,float(i)*1.5707963+.785398);
      float pearl = pow(max(0.0,1.0-r*r),2.0);
      float tissue = exp(-pow(r/.48,4.0));
      float mottling = .5+.5*sin(p.x*41.0+sin(p.y*29.0)+vPhase);
      // A broad lit shoulder and shaded opposite side give the clear bell
      // volume; its translucent centre is not merely an outlined circle.
      vec3 bellNormal=normalize(vec3(p.x*.5,sqrt(max(.018,1.0-r*r)),p.y*.5));
      float rotation=vPhase*.37+sin(time*.09+vPhase)*.16;
      bellNormal.xz=mat2(cos(rotation),-sin(rotation),sin(rotation),cos(rotation))*bellNormal.xz;
      vec3 sun=normalize(vec3(.527,.743,.412));
      float diffuse=max(0.0,dot(bellNormal,sun));
      float sheen=pow(max(0.0,dot(bellNormal,normalize(sun+vec3(0.0,1.0,0.0)))),12.0);
      vec3 radiance = mix(vec3(.43,.73,.82),vec3(.83,.94,.96),rim*.75+canal*.26);
      radiance *= .52+.48*diffuse;
      radiance = mix(radiance,vec3(.78,.58,.68),tissue*.16);
      radiance = mix(radiance,vec3(.65,.39,.62),min(.85,gonads*.85));
      radiance += sheen*.10 + pearl*.035 + mottling*.013;
      float opacity = .12 + pearl*.13 + tissue*.05 + rim*.32 + canal*.19 + gonads*.42;
      gl_FragColor = vec4(reefWaterAtmosphere(radiance,vWorld),opacity*vEntrance);
      #include <colorspace_fragment>
    }`);
  const armsMaterial = material(`${jellyTransform}
    void main() {
      float t=position.y, arm=position.z, angle=arm*1.5707963+jellyPhase*.12;
      float phase=time*1.65+jellyPhase-t*3.5;
      vec2 direction=vec2(cos(angle),sin(angle));
      vec2 center=direction*(.22+t*.13)+vec2(1.04,.32)*t*t;
      center+=vec2(sin(t*8.0-phase),cos(t*6.0-phase*.8))*.12*t;
      float width=(.125*(1.0-t)+.014)*(1.0+.35*sin(t*45.0+phase));
      center+=vec2(-direction.y,direction.x)*position.x*width;
      vUv=uv;vPhase=jellyPhase;
      vWorld=jellyWorld(vec3(center.x,-.10-t*1.75+sin(t*15.0+phase)*.07,center.y));
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
    }`, `
    varying float vPhase;
    void main() {
      float edge=1.0-smoothstep(.58,1.0,abs(vUv.x-.5)*2.0);
      float fold=.5+.5*sin(vUv.y*65.0+vUv.x*9.0+vPhase);
      vec3 tint=mix(vec3(.55,.67,.79),vec3(.9,.82,.9),fold*.55);
      gl_FragColor=vec4(reefWaterAtmosphere(tint,vWorld),edge*(.25+fold*.24)*(1.0-vUv.y*.65)*vEntrance);
      #include <colorspace_fragment>
    }`);
  const tentacleMaterial = material(`${jellyTransform}
    void main() {
      float t=position.y, strand=position.z, angle=strand*.34906585;
      float lengthScale=1.7+.65*sin(strand*2.3+jellyPhase);
      vec2 center=vec2(cos(angle),sin(angle))*.92;
      center+=vec2(1.1,.35)*t*t+vec2(sin(t*8.0-time*.9+strand),cos(t*7.0-time*.8+strand))*.16*t;
      center.x+=position.x*.012*(1.0-t*.8);
      vUv=uv;vPhase=jellyPhase;
      vWorld=jellyWorld(vec3(center.x,-.04-t*lengthScale,center.y));
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
    }`, `
    varying float vPhase;
    void main() {
      float edge=1.0-smoothstep(.25,1.0,abs(vUv.x-.5)*2.0);
      gl_FragColor=vec4(reefWaterAtmosphere(vec3(.61,.82,.9),vWorld),edge*.43*(1.0-vUv.y*.78)*vEntrance);
      #include <colorspace_fragment>
    }`);
  const placements = new Float32Array(MAX_JELLIES * 4), phases = new Float32Array(MAX_JELLIES);
  for (let i = 0; i < MAX_JELLIES; i++) {
    placements.set([((i*.618033989+.12)%1-.5)*.91, 5.2+hash(i+8)*5.5, ((i*.414213562+.31)%1-.5)*.87, .42+hash(i+29)*.74], i*4);
    phases[i] = i*2.399963;
  }
  const originalPlacements=placements.slice();
  const identity = new T.Matrix4();
  function jellyMesh(geometry, mat, name) {
    geometry.setAttribute('jellyPlacement',new T.InstancedBufferAttribute(placements,4));
    geometry.setAttribute('jellyPhase',new T.InstancedBufferAttribute(phases,1));
    const mesh=new T.InstancedMesh(geometry,mat,MAX_JELLIES);mesh.name=name;
    for(let i=0;i<MAX_JELLIES;i++)mesh.setMatrixAt(i,identity);
    mesh.frustumCulled=false;jellyGroup.add(mesh);return mesh;
  }
  const jellyMeshes = [
    jellyMesh(bellGeometry(T),bellMaterial,'MoonJellyBells'),
    jellyMesh(ribbons(T,4,24),armsMaterial,'MoonJellyOralArms'),
    jellyMesh(ribbons(T,18,16),tentacleMaterial,'MoonJellyTentacles'),
  ];
  let authoredJellies=null,jellyTemplate=null,jellyCount=0,jellyCamera=null,jellyCameraView='top-down';
  function refreshJellyPlacement(){
    placements.set(originalPlacements);
    if(jellyCamera){
      jellyCamera.updateMatrixWorld(true);
      const ray=new T.Vector3(),center=new T.Vector3(),eye=new T.Vector3();jellyCamera.getWorldPosition(eye);
      const {x:width,y:depth}=uniforms.worldSize.value;
      for(let i=0;i<MAX_JELLIES;i++){
        // Spread the field through the calibrated open-water frustum, not the
        // old top-down XZ rectangle. Heights are world-up; bodies stay upright.
        const vertical=(i*.414213562+.31)%1;
        const x=(((i*.618033989+.12)%1)-.5)*1.52,y=jellyCameraView==='surface'?(vertical-.5)*1.36:.03+vertical*.57;
        ray.set(x,y,.5).unproject(jellyCamera).sub(eye);
        if(!(ray.y>1e-6))continue;
        // Looking straight up needs more stand-off: long native tentacles
        // must not sweep across the low camera or fill the view with strands.
        const height=jellyCameraView==='surface'?Math.max(18,eye.y+14)+hash(i+8)*10
          :Math.max(8,eye.y+4)+hash(i+8)*4.2;
        center.copy(eye).addScaledVector(ray,(height-eye.y)/ray.y);
        if(!center.toArray().every(Number.isFinite))continue;
        placements[i*4]=center.x/width;placements[i*4+1]=center.y;placements[i*4+2]=center.z/depth;
      }
    }
    for(const mesh of [...jellyMeshes,...(authoredJellies?.meshes??[])])mesh.geometry.attributes.jellyPlacement.needsUpdate=true;
  }
  function setCamera(camera,view='top-down'){
    if(disposed)return;
    jellyCameraView=view;
    jellyCamera=(view==='platform'||view==='surface')&&camera?.isPerspectiveCamera?camera:null;
    refreshJellyPlacement();
  }
  function setJellyModel(template,anatomy={}) {
    if(disposed||template===jellyTemplate)return false;
    if(template===null){
      authoredJellies?.dispose();authoredJellies=null;jellyTemplate=null;
      jellyMeshes.forEach(mesh=>{mesh.visible=true;});return true;
    }
    const next=createAuthoredJellyMeshes({THREE:T,template,placements,phases,uniforms,placementShader:jellyTransform,anatomy});
    if(!next)return false;
    authoredJellies?.dispose();authoredJellies=next;jellyTemplate=template;
    for(const mesh of next.meshes){mesh.count=jellyCount;jellyGroup.add(mesh);}
    jellyMeshes.forEach(mesh=>{mesh.visible=false;});return true;
  }
  // Render rear tissue before the bell. Transparent parts never write depth.
  jellyMeshes[0].renderOrder=9;jellyMeshes[1].renderOrder=8;jellyMeshes[2].renderOrder=8;

  function attachTerrain(geometry, coordinates, instanced = false) {
    const Attribute = instanced ? T.InstancedBufferAttribute : T.Float32BufferAttribute;
    const attribute = new Attribute(new Float32Array(coordinates.length * 2), 2);
    geometry.setAttribute('netGround', attribute);
    terrainAttributes.push({ attribute, coordinates });
  }
  function netMesh(geometry, mat, name, coordinates) {
    geometry.setAttribute('netIndex', new T.InstancedBufferAttribute(new Float32Array([0, 1]), 1));
    attachTerrain(geometry, coordinates);
    const mesh = new T.InstancedMesh(geometry, mat, NET_COUNT);
    for(let i=0;i<NET_COUNT;i++)mesh.setMatrixAt(i,identity);
    mesh.name=name;mesh.frustumCulled=false;netGroup.add(mesh);return mesh;
  }
  function refreshTerrain(nextHeightAt) {
    if(disposed)return;
    if(typeof nextHeightAt === 'function')terrainHeightAt=nextHeightAt;
    const {x:width,y:depth}=uniforms.worldSize.value;
    for(const {attribute,coordinates} of terrainAttributes) {
      for(let i=0;i<coordinates.length;i++) for(let netIndex=0;netIndex<NET_COUNT;netIndex++) {
        const [x,z]=netFootprint(netIndex,coordinates[i][0],coordinates[i][1],width,depth);
        const y=typeof terrainHeightAt==='function'?terrainHeightAt(x,z):0;
        attribute.array[i*2+netIndex]=Number.isFinite(y)?y:0;
      }
      attribute.needsUpdate=true;
    }
  }

  const netMaterial = material(`${netTransform}
    void main(){vUv=uv;vWorld=netAt(uv);gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);}`, `
    void main(){
      vec2 diagonal=vec2(vUv.x*netGrid.x+vUv.y*netGrid.y,vUv.x*netGrid.x-vUv.y*netGrid.y);
      vec2 distanceToCord=abs(fract(diagonal+.5)-.5);
      float d=min(distanceToCord.x,distanceToCord.y), aa=max(fwidth(d),.001);
      float opacity=1.0-smoothstep(.025-aa,.025+aa,d);
      if(opacity<.015)discard;
      float roundness=sqrt(max(0.0,1.0-pow(min(1.0,d/.028),2.0)));
      float fibre=.90+.10*sin((diagonal.x+diagonal.y)*39.0);
      float knots=1.0-smoothstep(.035,.085,length(distanceToCord));
      vec3 tint=mix(vec3(.065,.13,.125),vec3(.35,.43,.37),roundness)*fibre;
      tint=mix(tint,vec3(.22,.28,.23),knots*.6);
      gl_FragColor=vec4(reefWaterAtmosphere(tint,vWorld),opacity*.86*vEntrance);
      #include <colorspace_fragment>
    }`);
  const clothGeometry=new T.PlaneGeometry(1,1,72,44),clothUv=clothGeometry.attributes.uv;
  netMesh(clothGeometry,netMaterial,'WovenDiamondNet',Array.from({length:clothUv.count},(_,i)=>[clothUv.getX(i),clothUv.getY(i)]));

  const ropePositions=[],ropeUV=[],ropeIndices=[];
  for(let edge=0;edge<2;edge++) {
    const offset=ropePositions.length/3;
    for(let step=0;step<=80;step++)for(let radial=0;radial<=6;radial++){
      ropePositions.push(step/80,radial/6*TAU,edge);ropeUV.push(step/80,radial/6);
      if(step<80&&radial<6){const i=offset+step*7+radial;ropeIndices.push(i,i+7,i+1,i+1,i+7,i+8);}
    }
  }
  const ropeGeometry=new T.BufferGeometry();ropeGeometry.setAttribute('position',new T.Float32BufferAttribute(ropePositions,3));ropeGeometry.setAttribute('uv',new T.Float32BufferAttribute(ropeUV,2));ropeGeometry.setIndex(ropeIndices);
  const ropeMaterial=material(`${netTransform}
    varying float vRound;
    void main(){
      vUv=uv;float radius=mix(.055,.039,position.z);vRound=sin(position.y);
      vWorld=netAt(vec2(position.x,position.z))+vec3(0.0,sin(position.y)*radius,cos(position.y)*radius);
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
    }`, `
    varying float vRound;
    void main(){
      float twist=.88+.12*sin(vUv.x*900.0+vUv.y*24.0);
      vec3 tint=mix(vec3(.12,.17,.135),vec3(.43,.48,.33),vRound*.5+.5)*twist;
      gl_FragColor=vec4(reefWaterAtmosphere(tint,vWorld),vEntrance);
      #include <colorspace_fragment>
    }`);
  netMesh(ropeGeometry,ropeMaterial,'CurvedFloatAndLeadLines',Array.from({length:ropeGeometry.attributes.position.count},(_,i)=>[ropeGeometry.attributes.position.getX(i),ropeGeometry.attributes.position.getZ(i)]));

  const sphere = new T.SphereGeometry(1,12,8);
  function beads(count, edge, weights) {
    const total=count*NET_COUNT,geo=sphere.clone(),layout=new Float32Array(total*2),netIndices=new Float32Array(total),coordinates=[];
    for(let netIndex=0;netIndex<NET_COUNT;netIndex++)for(let i=0;i<count;i++) {
      const index=netIndex*count+i,uv=[(i+.5)/count,edge];
      layout.set(uv,index*2);netIndices[index]=netIndex;coordinates.push(uv);
    }
    geo.setAttribute('beadPlacement',new T.InstancedBufferAttribute(layout,2));
    geo.setAttribute('netIndex',new T.InstancedBufferAttribute(netIndices,1));
    attachTerrain(geo,coordinates,true);
    const mat=material(`${netTransform}
      attribute vec2 beadPlacement;varying vec3 vNormal;varying vec3 vLocal;varying float vSeed;
      void main(){
        vUv=uv;vNormal=normal;vLocal=position;vSeed=beadPlacement.x;
        vec3 size=${weights?'vec3(.075,.075,.10)':'vec3(.17,.20,.29)'};
        vWorld=netAt(beadPlacement)+position*size+vec3(0.0,${weights?'-0.035':'.13'},0.0);
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
      }`, `
      varying vec3 vNormal;varying vec3 vLocal;varying float vSeed;
      void main(){
        float lit=.44+.56*max(0.0,dot(normalize(vNormal),normalize(vec3(.6,1.0,.5))));
        float wear=smoothstep(.05,.72,sin(vLocal.x*19.0+vSeed*41.0)*sin(vLocal.z*26.0+vLocal.y*13.0));
        vec3 tint=${weights?'mix(vec3(.055,.085,.09),vec3(.17,.22,.20),wear)':'mix(vec3(.66,.28,.095),vec3(.41,.40,.25),wear*.63)'};
        ${weights?'':'tint=mix(tint,vec3(.61,.64,.48),smoothstep(.72,.90,abs(vLocal.z))*.7);'}
        gl_FragColor=vec4(reefWaterAtmosphere(tint*lit,vWorld),vEntrance);
        #include <colorspace_fragment>
      }`);
    const mesh=new T.InstancedMesh(geo,mat,total);for(let i=0;i<total;i++)mesh.setMatrixAt(i,identity);
    mesh.name=weights?'NetLeadWeights':'WeatheredNetFloats';mesh.frustumCulled=false;netGroup.add(mesh);return mesh;
  }
  beads(8,0,false);beads(15,1,true);sphere.dispose();
  refreshTerrain();
  group.traverse(object=>{object.castShadow=false;object.receiveShadow=false;});
  jellyGroup.visible=false;netGroup.visible=false;
  return {
    get activeJellies(){return jellyGroup.visible?jellyCount:0;},
    get jellySource(){return authoredJellies?'authored':'procedural';},
    setJellyModel,setCamera,
    get activeNet(){return netGroup.visible;},
    get activeNets(){return netGroup.visible?NET_COUNT:0;},
    get drawCalls(){return (jellyGroup.visible?(authoredJellies?.drawCalls??3):0)+(netGroup.visible?4:0);},
    resize(width,depth){
      if(disposed||!Number.isFinite(width)||!Number.isFinite(depth)||width<=0||depth<=0)return;
      uniforms.worldSize.value.set(width,depth);uniforms.netGrid.value.set(Math.max(16,width*.68/.48),Math.max(16,depth*.37/.48));
      refreshJellyPlacement();
      refreshTerrain();
    },
    refreshTerrain,
    reset(){if(!disposed)activation=null;},
    update({theme={},clock=0,moving=false,reducedMotion=false,arena='reef',enableNets=true}={}){
      if(disposed)return;
      if((!initialized||moving)&&Number.isFinite(clock))uniforms.time.value=clock;
      initialized=true;uniforms.current.value=Math.min(4,Math.max(0,Number(theme.current)||.16));uniforms.deep.value=arena==='deep'?1:0;
      const hidden=Boolean(theme.hideCreatures)||theme.id==='red-tide';
      const count=hidden?0:Math.min(MAX_JELLIES,Math.max(0,Math.floor(Number(theme.jelly)||0)));
      const nextActivation=`${arena}:${theme.id??''}:${count}:${!hidden&&Boolean(theme.nets||theme.id==='fishing-nets')}`;
      if(nextActivation!==activation){activation=nextActivation;enteredAt=uniforms.time.value;uniforms.entranceTime.value=moving&&!reducedMotion?0:30;}
      else if(reducedMotion)uniforms.entranceTime.value=30;
      else if(moving)uniforms.entranceTime.value=Math.max(uniforms.entranceTime.value,uniforms.time.value-enteredAt);
      jellyCount=count;jellyGroup.visible=count>0;jellyMeshes.forEach(mesh=>{mesh.count=count;});
      authoredJellies?.meshes.forEach(mesh=>{mesh.count=count;});
      netGroup.visible=enableNets&&!hidden&&Boolean(theme.nets||theme.id==='fishing-nets');
    },
    dispose(){
      if(disposed)return;disposed=true;jellyGroup.visible=false;netGroup.visible=false;group.removeFromParent();
      authoredJellies?.dispose();authoredJellies=null;jellyTemplate=null;
      const geometries=new Set(),materials=new Set();
      group.traverse(object=>{if(object.geometry)geometries.add(object.geometry);if(object.material)materials.add(object.material);if(object.isInstancedMesh)object.dispose();});
      geometries.forEach(geometry=>geometry.dispose());materials.forEach(mat=>mat.dispose());
    },
  };
}
