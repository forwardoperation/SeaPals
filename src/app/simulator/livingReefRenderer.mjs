import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { makeCoral, coralGeometry, makeCreature, disposeTree, createSchoolFishGeometry, updateFallbackCreature } from "./livingReefGeometry.mjs";
import { reefHash, reefCoralSway, REEF_SCHOOL_CAPACITY } from "./livingReefState.mjs";
import { createReefBackdrop } from "./livingReefBackdrop.mjs";
import { createReefCaustics } from "./livingReefCaustics.mjs";
import { createReefLighting } from "./livingReefLighting.mjs";
import { createReefAtmosphere } from "./livingReefAtmosphere.mjs";
import { coralDimensions, reefViewport, REEF_SUN_TO_LIGHT } from "./livingReefCalibration.mjs";
import { stormLightning } from "./livingReefWeather.mjs";
import { createReefMotion } from "./livingReefMotion.mjs";
import { createReefSharkPose } from "./livingReefSharkPose.mjs";
import { createWhalePose } from "./livingReefWhalePose.mjs";
import { createReefWildlifeEffects } from "./livingReefWildlifeEffects.mjs";
import { createReefTransition } from "./livingReefTransition.mjs";
import { createReefCameras } from "./livingReefCamera.mjs";
import { createReefSurface } from "./livingReefSurface.mjs";
import { createReefPlatform } from "./livingReefPlatform.mjs";
import { createReefCameraNet } from "./livingReefCameraNet.mjs";

const TAU = Math.PI * 2;
const ASSET_MANIFEST = "/models/reef/manifest.json";
const color = value => new T.Color(value);
const viewMode = state => state.cameraView==='platform'?(state.arena==='reef'?'platform':'surface'):state.cameraView==='surface'?'surface':'top-down';
const sceneKey = state => `${state.arena}:${state.theme.id}:${viewMode(state)}`;
const copyState = state => ({...state,snapshot:{corals:state.snapshot.corals.map(entry=>({...entry})),creatures:state.snapshot.creatures.map(entry=>({...entry}))}});

export function createLivingReefRenderer(host, initial, onStatus = () => {}) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled=false;
  host.appendChild(renderer.domElement);
  Object.assign(renderer.domElement.style,{position:"absolute",inset:"0"});
  const veil=document.createElement('div');
  Object.assign(veil.style,{position:'absolute',inset:'0',background:'#04162c',opacity:'0',pointerEvents:'none',zIndex:'1'});
  veil.setAttribute('aria-hidden','true');host.appendChild(veil);
  const scene = new T.Scene();
  let worldWidth = 32, worldDepth = 48;
  const caustics=createReefCaustics({THREE:T});
  const atmosphere=createReefAtmosphere({THREE:T});
  const backdrop=createReefBackdrop({THREE:T,scene,causticUniforms:caustics.uniforms,atmosphereUniforms:atmosphere.uniforms});
  const waterLighting=createReefLighting({THREE:T,scene});
  const surface=createReefSurface({THREE:T,scene});
  const platform=createReefPlatform({THREE:T,scene,causticUniforms:caustics.uniforms});
  const sampleFloor=(x,z)=>backdrop.heightAt(x,z,worldWidth,worldDepth);
  const motion=createReefMotion({THREE:T,capacity:REEF_SCHOOL_CAPACITY,sampleFloor});
  const wildlifeEffects=createReefWildlifeEffects({THREE:T,scene,atmosphereUniforms:atmosphere.uniforms,heightAt:sampleFloor});
  const cameraNets=createReefCameraNet({THREE:T,scene,atmosphereUniforms:atmosphere.uniforms});
  scene.background = color(initial.theme.water);
  scene.fog = new T.FogExp2(initial.theme.water, .018);
  const cameras=createReefCameras({THREE:T});
  let camera=cameras.current;
  const ambient = new T.HemisphereLight("#c8e4e5", "#3b584c", 1.15); scene.add(ambient);
  const sun = new T.DirectionalLight("#dbffed", 2.7); sun.position.fromArray(REEF_SUN_TO_LIGHT).multiplyScalar(45); scene.add(sun);
  sun.castShadow=false;
  const surfaceFill=new T.DirectionalLight('#9bd6e4',.8);
  surfaceFill.position.set(0,1,4);surfaceFill.target.position.set(0,14,0);
  surfaceFill.visible=false;scene.add(surfaceFill,surfaceFill.target);
  const seabed = new T.Group(), reef = new T.Group(), life = new T.Group();
  scene.add(seabed, reef, life);
  let state = copyState(initial), requestedState=state, stopped = false, lost = false, clock = 0, previousFrame = 0, previousTransitionFrame=0, frame = 0, dirty = true, previousMoving;
  let renderCount=0,shadowFrameCount=0,lastMetrics=0,frameTotal=0,frameSamples=0,frameMax=0;
  let sunlightBase=initial.theme.brightness;
  let visible = true, environment = null, environmentBounds=null;
  let bakedFrames=null,bakedArenas=null,bakedFrame=null,requestedFrame=null,bakedReady=false,frameLoad=null;
  let platformDefinition=null,platformFrame=null;
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = () => requestedState.reducedMotion || motionQuery.matches;
  const transition=createReefTransition({commit:async()=>{
    const next=requestedState,arenaChanged=state.arena!==next.arena,cameraChanged=viewMode(state)!==viewMode(next);
    state=next;dirty=true;
    if(arenaChanged||cameraChanged)await selectBakedFrame();
    // A rotation during loading may replace the requested capture. Hold the
    // opaque fade until that newer image/depth/camera tuple is ready too.
    let settledLoad;
    while(frameLoad&&settledLoad!==frameLoad){settledLoad=frameLoad;await settledLoad;}
    if(cameraChanged)resize();
    if(stopped)return;
    if(arenaChanged||cameraChanged){
      motion.reset();wildlifeEffects.reset();cameraNets.reset();
      for(const record of creatures.values())record.born=clock;
      for(const record of corals.values())record.born=clock;
      for(const record of ambientPredators){record.born=clock;record.active=false;}
    }
    syncModels();anchorCorals();dirty=true;
  },onError:()=>{if(!stopped)onStatus('fallback');}});
  const creatures = new Map(), corals = new Map();
  const templates = new Map(), pendingLoads = new Set(), retired = new T.Group();
  const environmentCorals=[];
  let tropicalSchool=null,herringSchool=null;
  let modelDefinitions = [];
  // Assets are decoded during preparation; no remote decoder or runtime WASM is needed.
  const loader = new GLTFLoader();
  const reefTime={value:0}, reefSunlight={value:1};

  const floorMaterial = new T.ShaderMaterial({
    uniforms: { time: { value: 0 }, sand: { value: color(initial.theme.floor) }, water: { value: color(initial.theme.water) }, sunlight: { value: 1 } },
    vertexShader: `varying vec2 vWorld; void main(){vec4 world=modelMatrix*vec4(position,1.);vWorld=world.xz;gl_Position=projectionMatrix*viewMatrix*world;}`,
    fragmentShader: `varying vec2 vWorld; uniform float time; uniform vec3 sand; uniform vec3 water; uniform float sunlight;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      void main(){vec2 p=vWorld; float noise=hash(floor(p*16.));
      float dune=sin(p.x*.47+sin(p.y*.23)*2.)*.035+sin(p.y*1.7+p.x*.2)*.018;
      vec2 q=p*1.55+vec2(time*.07,time*.04); float caustic=pow(1.-abs(sin(q.x+sin(q.y*1.3))*sin(q.y+cos(q.x*.7))),22.);
      float shadow=smoothstep(2.,16.,length(p*vec2(1.,.62)))*.14;
      vec3 base=max(vec3(.003),mix(sand,water,.48)*(1.-shadow)+dune*.22+(noise-.5)*.008);
      gl_FragColor=vec4(base+vec3(.045,.065,.055)*caustic*sunlight,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const floor = new T.Mesh(new T.PlaneGeometry(180,180), floorMaterial); floor.rotation.x=-Math.PI/2; floor.position.y=-.65; seabed.add(floor);

  // A low-detail, locally generated reef keeps the scene usable before assets load.
  const decorative = new T.Group(); reef.add(decorative);
  const decoParts = [], palette = ["#dcb789","#a3b6a4","#947b9f","#7eaeaa","#c6977e"];
  for(let i=0;i<(initial.requireBaked?0:115);i++) {
    const seed=reefHash(`reef:${i}`), angle=i*2.39996, distance=7+Math.sqrt(seed)*17;
    const geo=coralGeometry(["branch","boulder","plate","fan"][i%4],seed);
    const scale=.3+reefHash(`size:${i}`)*.85;
    geo.scale(scale,scale,scale); geo.rotateY(angle); geo.translate(Math.cos(angle)*distance,.03,Math.sin(angle)*distance*1.5);
    const colors=new Float32Array(geo.attributes.position.count*3), c=color(palette[i%palette.length]);
    for(let j=0;j<colors.length;j+=3) c.toArray(colors,j);
    geo.setAttribute("color",new T.BufferAttribute(colors,3)); decoParts.push(geo);
  }
  const decoMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.95});
  if(decoParts.length)decorative.add(new T.Mesh(mergeGeometries(decoParts),decoMat)); decoParts.forEach(g=>g.dispose());

  const fishGeometry=createSchoolFishGeometry({bodyLength:.45,profile:'baitfish'});
  const krillGeometry=createSchoolFishGeometry({bodyLength:.45,profile:'krill'});
  const fishMaterial=new T.MeshStandardMaterial({color:"#c5e3d4",metalness:.3,roughness:.45});
  atmosphere.applyMaterial(fishMaterial,{creature:true});
  const school=new T.InstancedMesh(fishGeometry,fishMaterial,REEF_SCHOOL_CAPACITY); school.instanceMatrix.setUsage(T.DynamicDrawUsage); life.add(school);
  const ambientPredators=Array.from({length:3},(_,i)=>{
    const group=new T.Group();group.visible=false;life.add(group);
    return {group,visual:null,asset:null,seed:reefHash(`murky-predator-${i}`),born:0,entry:{id:`murky-predator-${i}`,cardId:'reef-shark',species:'shark',large:true,seed:reefHash(`murky-predator-${i}`)}};
  });

  const resolveDefinition = entry => modelDefinitions.find(d=>d.cardIds?.includes(entry.cardId))
    ?? modelDefinitions.find(d=>d.generic===true&&(d.key===entry.species||d.key===entry.form));

  function prepareModel(gltf, definition, isCoral = false, seed = .5) {
    const wrapper=new T.Group(); const object=cloneSkeleton(gltf.scene); wrapper.add(object);
    object.traverse(mesh=>{
      if(!mesh.isMesh)return;
      mesh.castShadow=false;mesh.receiveShadow=false;
      const cloneMaterial=material=>{
        const copy=material.clone();
        // A tiny eye shell does not warrant a second full-scene transmission
        // pass on a phone. Keep the source model intact and show its iris.
        if(/cornea/i.test(copy.name)&&copy.transmission){copy.transmission=0;copy.transparent=true;copy.opacity=.12;copy.depthWrite=false;}
        if(copy.color)copy.userData.reefBaseColor=copy.color.clone();caustics.applyMaterial(copy);atmosphere.applyMaterial(copy,{bleachable:isCoral,creature:!isCoral});return copy;
      };
      mesh.material=Array.isArray(mesh.material)?mesh.material.map(cloneMaterial):cloneMaterial(mesh.material);
    });
    if(definition.rotation) object.rotation.set(...definition.rotation);
    object.updateMatrixWorld(true);
    // Cloned skinned meshes need their current bone matrices before bounds are
    // measured; otherwise normalization can stretch the shark across the view.
    object.traverse(mesh=>{if(mesh.isSkinnedMesh)mesh.skeleton.update();});
    const box=new T.Box3().setFromObject(object), size=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3());
    if(isCoral)center.y=box.min.y;
    const scale=2/Math.max(size.x,size.y,size.z,.001);
    object.position.sub(center); wrapper.scale.setScalar(scale);
    const container=new T.Group();container.add(wrapper);
    const poseController=definition.key==='shark'?createReefSharkPose({THREE:T,object,seed}):
      definition.key==='whale'?createWhalePose({THREE:T,object}):null;
    const mixers=[];
    if(!poseController&&gltf.animations?.length){const mixer=new T.AnimationMixer(object);mixer.clipAction(gltf.animations[0]).play();mixers.push(mixer);}
    container.userData.poseController=poseController;
    container.userData.mixers=mixers;container.userData.authored=true;
    return container;
  }

  function loadDefinition(definition) {
    if(!definition?.url || templates.has(definition.url) || pendingLoads.has(definition.url))return;
    pendingLoads.add(definition.url);
    loader.load(definition.url,gltf=>{
      pendingLoads.delete(definition.url);
      if(stopped){disposeTree(gltf.scene);return;}
      templates.set(definition.url,gltf);syncModels();dirty=true;
      if(definition.key==="fish"||definition.key==="herring")prepareSchool(gltf,definition);
    },undefined,()=>{pendingLoads.delete(definition.url);});
  }

  function replaceAuthored(entry, record) {
    if(state.requireBaked&&!bakedReady)return;
    let definition=resolveDefinition(entry);
    // Keep a whale crossing close to the camera at full detail. Mid-distance
    // animals use the prepared LOD, with the same rig/clip and silhouette.
    const projectedMetres=entry.stage===undefined?(entry.large?6.6:4.8):coralDimensions(entry.form,entry.stage).diameter;
    const projectedPixels=viewMode(state)!=='top-down'?cameras.projectedPixels(record.group.position,projectedMetres):projectedMetres*host.clientWidth/worldWidth;
    if(definition?.lod?.url && entry.species!=="whale" && projectedPixels<(definition.lod.maxProjectedPixels??220)) definition={...definition,...definition.lod};
    if(!definition || record.asset===definition.url)return;
    const template=templates.get(definition.url);
    if(!template){loadDefinition(definition);return;}
    const firstAuthored=!record.visual.userData.authored;
    record.group.remove(record.visual); releaseVisual(record.visual);
    record.visual=prepareModel(template,definition,entry.stage!==undefined,entry.seed);record.asset=definition.url;
    record.group.add(record.visual);
    if(firstAuthored){record.born=clock;motion.resetCreature(record.group);}
    if(entry.stage!==undefined)measureCoral(record);
  }

  function syncAmbientPredators() {
    if(!state.theme.sharks||!bakedReady)return;
    const source=modelDefinitions.find(item=>item.key==='shark');
    if(!source)return;
    const definition={...source,...source.lod};
    const template=templates.get(definition.url);
    if(!template){loadDefinition(definition);return;}
    for(const record of ambientPredators){
      if(record.asset===definition.url)continue;
      if(record.visual){record.group.remove(record.visual);releaseVisual(record.visual);}
      record.visual=prepareModel(template,definition,false,record.seed);record.asset=definition.url;
      record.visual.traverse(mesh=>{
        if(!mesh.isMesh)return;
        for(const material of [mesh.material].flat()){
          material.color?.multiplyScalar(.34);
          if('roughness' in material)material.roughness=.85;
        }
      });
      record.group.add(record.visual);
    }
  }

  function measureCoral(record) {
    record.visual.scale.setScalar(1);record.visual.updateMatrixWorld(true);
    // Measure in the visual's own space, independent of its parent growth.
    const inverse=new T.Matrix4().copy(record.group.matrixWorld).invert();
    const box=new T.Box3(),point=new T.Vector3();
    record.visual.traverse(mesh=>{
      if(!mesh.isMesh)return;
      mesh.geometry.computeBoundingBox();
      const bounds=mesh.geometry.boundingBox,transform=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld);
      for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])box.expandByPoint(point.set(x,y,z).applyMatrix4(transform));
    });
    const size=box.getSize(new T.Vector3());
    record.baseSize={diameter:Math.max(size.x,size.z,.001),height:Math.max(size.y,.001)};
  }

  function releaseVisual(visual) {
    visual.userData.poseController?.dispose();
    visual.userData.swimController?.dispose();
    for(const mixer of visual.userData.mixers??[]){mixer.stopAllAction();mixer.uncacheRoot(mixer.getRoot());}
    if(!visual.userData.authored){disposeTree(visual);return;}
    // Clones own their materials; their geometry and textures belong to the cache.
    const materials=new Set(),skeletons=new Set();
    visual.traverse(obj=>{if(obj.isSkinnedMesh)skeletons.add(obj.skeleton);for(const m of [obj.material].flat().filter(Boolean))materials.add(m);});
    materials.forEach(m=>m.dispose());skeletons.forEach(skeleton=>skeleton.dispose());
  }

  function syncModels() {
    for(const entry of state.snapshot.corals){
      let record=corals.get(entry.id);
      if(!record){
        const group=new T.Group(), visual=makeCoral(entry.form,entry.seed);group.add(visual);reef.add(group);
        visual.traverse(obj=>{for(const material of [obj.material].flat().filter(Boolean)){caustics.applyMaterial(material);atmosphere.applyMaterial(material,{bleachable:true});}});
        group.rotation.y=entry.seed*TAU;
        record={group,visual,born:clock,stage:entry.stage};group.updateMatrixWorld(true);measureCoral(record);corals.set(entry.id,record);
      }
      record.stage=entry.stage;record.entry=entry;replaceAuthored(entry,record);
    }
    for(const [id,record] of corals)if(!state.snapshot.corals.some(e=>e.id===id)){reef.remove(record.group);releaseVisual(record.visual);corals.delete(id);}
    for(const entry of state.snapshot.creatures){
      let record=creatures.get(entry.id);
      if(!record){const group=new T.Group(),visual=makeCreature(entry.species,entry.seed);visual.traverse(obj=>{for(const material of [obj.material].flat().filter(Boolean)){caustics.applyMaterial(material);atmosphere.applyMaterial(material,{creature:true});}});group.add(visual);life.add(group);record={group,visual,born:clock,entry};creatures.set(entry.id,record);}
      record.entry=entry;replaceAuthored(entry,record);
    }
    for(const [id,record] of creatures)if(!state.snapshot.creatures.some(e=>e.id===id)){motion.resetCreature(record.group);life.remove(record.group);releaseVisual(record.visual);creatures.delete(id);}
    if(state.theme.school&&!state.theme.krill&&!herringSchool)loadDefinition(modelDefinitions.find(definition=>definition.key==='herring'));
    positionCorals();
    anchorCorals();
    syncAmbientPredators();
  }

  function positionCorals() {
    if(viewMode(state)==='platform'&&platformFrame){anchorCorals();return;}
    const halfWidth=Math.max(1,worldWidth/2-2.5),halfDepth=Math.max(2,worldDepth/2-2.5);
    for(const {group,entry} of corals.values()){
      group.position.x=(reefHash(`${entry.id}:x`)*2-1)*halfWidth;
      group.position.z=(entry.side==="player"?1:-1)*(1.8+entry.seed*(halfDepth-1.8));
      group.userData.reefFloorOrigin={x:group.position.x,z:group.position.z};
    }
  }

  function applyEnvironmentMaterials(root) {
    root.traverse(obj=>{
      if(/WebReef_|Moorea_HeroScan_/i.test(obj.name)&&!obj.parent?.userData.reefSway){
        obj.userData.reefSway=true;environmentCorals.push({object:obj,x:obj.rotation.x,z:obj.rotation.z,seed:reefHash(obj.name)*TAU});
      }
      if(!obj.isMesh)return;
      obj.castShadow=false;obj.receiveShadow=false;
      // Exported scene materials are retained. Record original tint for conditions.
      for(const material of [obj.material].flat())if(material?.color){
        material.userData.reefBaseColor=material.color.clone();
        material.onBeforeCompile=shader=>{
          shader.uniforms.reefTime=reefTime;shader.uniforms.reefSunlight=reefSunlight;
          shader.vertexShader=`varying vec3 vReefWorld;\n${shader.vertexShader}`.replace("#include <project_vertex>","#include <project_vertex>\nvReefWorld=(modelMatrix*vec4(transformed,1.0)).xyz;");
          shader.fragmentShader=`varying vec3 vReefWorld; uniform float reefTime; uniform float reefSunlight;\n${shader.fragmentShader}`.replace("#include <opaque_fragment>",`vec2 reefQ=vReefWorld.xz*1.55+vec2(reefTime*.09,reefTime*.06);
            float reefCaustic=pow(1.-abs(sin(reefQ.x+sin(reefQ.y*1.3))*sin(reefQ.y+cos(reefQ.x*.7))),22.);
            outgoingLight+=vec3(.07,.09,.065)*reefCaustic*reefSunlight;
            #include <opaque_fragment>`);
        };
        material.customProgramCacheKey=()=>"living-reef-caustics-v1";
      }
    });
  }

  fetch(ASSET_MANIFEST).then(response=>response.ok?response.json():null).then(manifest=>{
    if(stopped)return;
    if(!manifest){onStatus("fallback");return;}
    modelDefinitions=Array.isArray(manifest.models)?manifest.models:Object.entries(manifest.models??{}).map(([key,value])=>({key,...value}));
    caustics.load(manifest.lighting?.caustics?.url,()=>{dirty=true;});
    syncModels();
    loadDefinition(modelDefinitions.find(d=>d.key==="fish"));
    bakedFrames=manifest.environment?.baked??null;
    bakedArenas=manifest.environment?.arenas??null;
    platformDefinition=manifest.environment?.platform??null;
    if(bakedFrames){selectBakedFrame();return;}
    if(state.requireBaked){onStatus("unconfigured");return;}
    onStatus("ready");
    if(manifest.environment?.url)loader.load(manifest.environment.url,gltf=>{
      if(stopped){disposeTree(gltf.scene);return;}
      environment=gltf.scene;applyEnvironmentMaterials(environment);reef.add(environment);decorative.visible=false;
      environmentBounds=new T.Box3().setFromObject(environment);fitEnvironment();
      anchorCorals();dirty=true;
    },undefined,()=>{});
  }).catch(()=>{if(!stopped)onStatus("fallback");});

  function selectBakedFrame() {
    if(viewMode(state)==='platform'&&platformDefinition){
      const rect=host.getBoundingClientRect(),aspect=rect.width/rect.height,frames=platformDefinition.frames;
      const next=aspect>1.1?frames.landscape:aspect<.65?frames.portrait:frames.source;
      if(requestedFrame===next)return frameLoad??Promise.resolve(bakedReady);
      requestedFrame=next;if(!bakedReady)onStatus('loading');
      frameLoad=platform.setFrame(next).then(ready=>{
        if(stopped||requestedFrame!==next)return false;
        if(!ready){requestedFrame=null;onStatus('fallback');return false;}
        platformFrame=next;cameras.setPlatformCalibration(next);bakedReady=true;
        host.dataset.bakedFrame=next.url;resize();dirty=true;onStatus('ready');return true;
      });return frameLoad;
    }
    if(!bakedFrames)return Promise.resolve(false);
    const rect=host.getBoundingClientRect();
    const frames=state.arena==="reef"?bakedFrames:bakedArenas?.[state.arena];
    if(!frames){bakedReady=false;requestedFrame=null;backdrop.visible=false;onStatus("unconfigured");return Promise.resolve(false);}
    const next=(rect.width>rect.height?frames.landscape:frames.portrait)??frames.portrait??frames.landscape;
    if(!next?.url)return Promise.resolve(false);
    if(requestedFrame===next)return frameLoad??Promise.resolve(bakedReady);
    // Keep the last valid frame visible during arena/orientation changes so
    // exploring the ocean does not unexpectedly restore the card interface.
    requestedFrame=next;if(!bakedReady)onStatus("loading");
    frameLoad=backdrop.setFrame(next).then(ready=>{
      if(stopped||requestedFrame!==next)return false;
      if(!ready){bakedReady=false;requestedFrame=null;onStatus("fallback");return false;}
      bakedFrame=next;bakedReady=true;host.dataset.bakedFrame=next.url;caustics.setProjection(next);resize();dirty=true;onStatus("ready");
      return true;
    });
    return frameLoad;
  }

  function fitEnvironment() {
    if(!environmentBounds)return;
    const size=environmentBounds.getSize(new T.Vector3());
    const fit=Math.max(worldWidth/size.x,worldDepth/size.z)*1.06;
    environment.scale.setScalar(fit);floor.position.y=environmentBounds.min.y*fit-.1;
  }

  function prepareSchool(gltf,definition) {
    const normalized=prepareModel(gltf,definition);normalized.updateMatrixWorld(true);
    const pieces=[];
    normalized.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const part=new T.InstancedMesh(geometry,mesh.material,REEF_SCHOOL_CAPACITY);part.instanceMatrix.setUsage(T.DynamicDrawUsage);pieces.push(part);life.add(part);
    });
    if(definition.key==='herring')herringSchool=pieces;else tropicalSchool=pieces;
    retired.add(normalized);dirty=true;
  }

  function anchorCorals() {
    if(viewMode(state)==='platform'&&platformFrame){
      cameraNets.configure({camera,calibration:platformFrame,contactGrid:platformDefinition.netContactGrid});
      const anchors=platformDefinition.anchors??[];
      const candidates=anchors.filter(anchor=>{
        const p=new T.Vector3().fromArray(anchor.position).project(camera);
        return Math.abs(p.x)<.84&&p.y>-.80&&p.y<.05&&p.z>-1&&p.z<1;
      });
      let index=0;
      for(const {group} of corals.values()){
        const anchor=candidates[index++];group.userData.platformAnchored=!!anchor;
        if(!anchor)continue;
        group.position.fromArray(anchor.position);group.position.y-=.008;
        group.userData.reefGroundY=group.position.y;
      }
      return;
    }
    if(bakedReady){
      for(const {group} of corals.values()){
        const origin=group.userData.reefFloorOrigin??group.position;
        let x=origin.x,z=origin.z,y=backdrop.heightAt(x,z,worldWidth,worldDepth),score=y;
        // Source height includes existing colonies. Seek a nearby low surface
        // instead of stacking a new coral on top of a captured coral crown.
        for(let i=0;i<16;i++){
          const radius=.18+Math.sqrt(i/15)*.65,angle=i*2.39996;
          const nx=origin.x+Math.cos(angle)*radius,nz=origin.z+Math.sin(angle)*radius;
          const ny=backdrop.heightAt(nx,nz,worldWidth,worldDepth),candidate=ny+radius*.08;
          if(candidate<score){x=nx;z=nz;y=ny;score=candidate;}
        }
        group.position.set(x,y-.015,z);group.userData.reefGroundY=y-.015;
      }
      return;
    }
    if(!environment)return;
    environment.updateMatrixWorld(true);
    const ground=[];environment.traverse(mesh=>{if(mesh.isMesh&&/Sand|Limestone|Substrate|Carbonate|Bank|Ledge/i.test(mesh.name))ground.push(mesh);});
    if(!ground.length)return;
    const ray=new T.Raycaster();ray.ray.direction.set(0,-1,0);
    for(const {group} of corals.values()){
      ray.ray.origin.set(group.position.x,30,group.position.z);
      const intersection=ray.intersectObjects(ground,false)[0];if(intersection){group.position.y=intersection.point.y;group.userData.reefGroundY=intersection.point.y;}
    }
  }

  function resize() {
    const {width,height}=host.getBoundingClientRect();if(!width||!height)return;
    const aspect=width/height;
    const halfHeight=bakedFrame?reefViewport(bakedFrame,aspect).depth/2:Math.max(19,16/aspect);
    worldWidth=halfHeight*aspect*2;worldDepth=halfHeight*2;
    cameras.resize({worldWidth,worldDepth,aspect,viewportHeight:height});
    cameras.setMode(viewMode(state)==='platform'&&!cameras.hasPlatformCalibration?'top-down':viewMode(state));camera=cameras.current;
    renderer.setSize(width,height,false);dirty=true;
    backdrop.resize(worldWidth,worldDepth);
    surface.resize(width,height);
    platform.resize(width,height);
    waterLighting.resize(worldWidth,worldDepth);
    motion.resize(worldWidth,worldDepth);
    if(viewMode(state)==='platform'&&platformFrame){
      const f=new T.Vector3().fromArray(platformFrame.camera.forward),yaw=Math.atan2(-f.x,-f.z);
      const laneWidth=distance=>cameras.frustumAtViewDepth(distance,'platform').width*1.06;
      motion.setRouteProfile({origin:[camera.position.x,0,camera.position.z],yaw,
        creatures:{shark:{center:[0,0,-30],width:laneWidth(40),depth:18,speed:1.9,sideEntriesOnly:true},whale:{center:[0,0,-62],width:laneWidth(80),depth:14,speed:2.4},default:{center:[0,0,-12],width:laneWidth(18),depth:8,speed:.7,sideEntriesOnly:true}},
        school:{center:[0,0,-10],width:15,depth:8,heightOffset:-4.7}});
    }else motion.setRouteProfile(null);
    const nearSchool=viewMode(state)==='surface'?cameras.frustumAtHeight(9.5):null;
    motion.setSchoolBounds(nearSchool?{...nearSchool,width:nearSchool.width*.9,depth:nearSchool.depth*.9}:null);
    wildlifeEffects.resize(worldWidth,worldDepth);wildlifeEffects.refreshTerrain();
    fitEnvironment();positionCorals();anchorCorals();
    if(bakedReady)syncModels();
    selectBakedFrame();
  }
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(host);resize();
  const intersectionObserver=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting!==false;if(visible)dirty=true;});intersectionObserver.observe(host);
  const contextLost=event=>{event.preventDefault();lost=true;onStatus("fallback");};
  const contextRestored=()=>{lost=false;dirty=true;onStatus(state.requireBaked&&!bakedReady?"fallback":"ready");};
  renderer.domElement.addEventListener("webglcontextlost",contextLost);renderer.domElement.addEventListener("webglcontextrestored",contextRestored);
  const wake=()=>{dirty=true;previousFrame=0;};document.addEventListener("visibilitychange",wake);motionQuery.addEventListener("change",wake);

  function render(now) {
    if(stopped)return;
    frame=requestAnimationFrame(render);
    const transitionDelta=previousTransitionFrame?(now-previousTransitionFrame)/1000:0;previousTransitionFrame=now;
    const wasTransitioning=transition.active;
    const fadeOpacity=transition.update(transitionDelta,reduced());
    veil.style.opacity=String(fadeOpacity);
    host.dataset.transition=transition.phase;
    if(wasTransitioning||transition.active)dirty=true;
    if(lost||document.hidden||!visible||(state.requireBaked&&!bakedReady)){previousFrame=0;return;}
    // Media-query changes can reach rAF before their change event. Repaint the
    // transition once so pausing during lightning cannot freeze a bright frame.
    const moving=!reduced()&&!state.paused;
    if(moving!==previousMoving){dirty=true;previousFrame=0;previousMoving=moving;}
    // Follow every 60 Hz refresh. The small tolerance avoids alternating 30/20
    // FPS caused by comparing a nominal 33.3 ms interval with a hard 32 ms gate.
    // ProMotion displays render on every second refresh rather than at 120 FPS.
    if(now-previousFrame<1000/60-1&&!dirty)return;
    const elapsed=previousFrame?(now-previousFrame)/1000:0;
    const delta=Math.min(elapsed,.08);previousFrame=now;
    if(!moving&&!dirty)return;
    dirty=false;if(moving)clock+=delta;
    const theme=state.theme, blend=moving?Math.min(1,delta*1.5):1;
    const lookingUp=viewMode(state)==='surface',platformView=viewMode(state)==='platform',useBaked=bakedReady&&!lookingUp&&!platformView;
    if(useBaked||lookingUp||platformView){scene.background=null;renderer.setClearColor(0,0);}else{if(!scene.background)scene.background=color(theme.water);scene.background.lerp(color(theme.water),blend);}
    backdrop.visible=useBaked;backdrop.update({theme,clock,moving,arena:state.arena});
    surface.visible=lookingUp;surface.update({theme,clock,moving,arena:state.arena});
    platform.visible=platformView;platform.update({theme,clock,moving});
    caustics.update(theme,clock,state.arena);waterLighting.visible=!lookingUp&&!platformView;waterLighting.update({theme,clock,moving,arena:state.arena});
    if(lookingUp)caustics.uniforms.reefCausticStrength.value*=.08;
    atmosphere.update(theme,state.arena,{cameraView:viewMode(state),cameraPosition:camera.position});
    motion.update({theme,clock,delta,moving,arena:state.arena});
    wildlifeEffects.update({theme,clock,moving,reducedMotion:reduced(),arena:state.arena,enableNets:!platformView});
    cameraNets.visible=platformView;cameraNets.update({theme,clock,moving,reducedMotion:reduced()});
    if(useBaked||lookingUp||platformView)scene.fog=null;
    else {scene.fog??=new T.FogExp2(theme.water,.018);scene.fog.color.set(theme.water);scene.fog.density=theme.fog;}
    floorMaterial.uniforms.time.value=clock;floorMaterial.uniforms.sand.value.lerp(color(theme.floor),blend);floorMaterial.uniforms.water.value.set(theme.water);
    floorMaterial.uniforms.sunlight.value=theme.brightness/3;
    reefTime.value=clock;reefSunlight.value=theme.brightness/3;
    // A quick lightning attack must not pass through the slow weather fade.
    // The shared envelope keeps background, shafts and animals in sync.
    const stormLight=stormLightning(clock,moving,!!theme.storm);
    sunlightBase=T.MathUtils.lerp(sunlightBase,theme.brightness,blend);
    sun.intensity=(theme.id==='midnight'?0:sunlightBase)+stormLight*4.2;
    sun.color.lerp(color(theme.light),blend);ambient.intensity=theme.id==='midnight'?.42:lookingUp?(state.arena==='deep'?1.0:1.8):platformView?1.65:state.arena==="deep"?.65:1.15;
    ambient.groundColor.set(lookingUp||platformView?'#408caf':'#3b584c');surfaceFill.visible=lookingUp;
    surfaceFill.intensity=state.arena==='deep'?.35:.8;
    floor.visible=!lookingUp&&!platformView&&!useBaked&&state.arena!=="open-ocean";reef.visible=!lookingUp&&state.arena!=="open-ocean";
    decorative.visible=!platformView&&!useBaked&&!environment;
    if(environment){environment.visible=state.arena==="reef";decorative.visible=state.arena==="deep";}
    const coralTint=color(theme.coral);
    decoMat.color.copy(coralTint);
    if(decoMat.vertexColors!==!theme.bleach){decoMat.vertexColors=!theme.bleach;decoMat.needsUpdate=true;}
    decorative.rotation.z=0;
    if(environment)environment.traverse(obj=>{if(obj.isMesh)for(const m of [obj.material].flat()){if(!m?.userData.reefBaseColor)continue;m.color.copy(m.userData.reefBaseColor).lerp(coralTint,theme.bleach?.9:theme.disease?.65:0);}});
    for(const item of environmentCorals){item.object.rotation.x=item.x;item.object.rotation.z=item.z;}
    for(const record of corals.values()){
      const dimensions=coralDimensions(record.entry.form,record.stage);
      const arrival=reduced()||state.paused?1:Math.min(1,Math.max(0,(clock-record.born)/(2.1+record.entry.seed)));
      const settled=arrival*arrival*(3-2*arrival);
      record.group.scale.setScalar(.85+.15*settled);
      record.group.position.y=(record.group.userData.reefGroundY??0)+(1-settled)*5;
      record.group.visible=arrival>0&&(!platformView||record.group.userData.platformAnchored)&&(!resolveDefinition(record.entry)||record.visual.userData.authored);
      record.visual.scale.set(dimensions.diameter/record.baseSize.diameter,dimensions.height/record.baseSize.height,dimensions.diameter/record.baseSize.diameter);
      const sway=reefCoralSway(record.entry.form,theme,clock,record.born);
      record.group.rotation.x=sway.x;record.group.rotation.z=sway.z;
      record.visual.traverse(obj=>{for(const m of [obj.material].flat().filter(Boolean)){
        const original=m.userData.reefBaseColor??obj.userData.baseColor;
        if(original&&m.color)m.color.copy(original).lerp(coralTint,theme.bleach ? .95 : 0);
      }});
    }
    life.visible=!theme.hideCreatures;
    for(const record of creatures.values()){
      const {entry,group,visual}=record, age=clock-record.born, whale=entry.species==="whale";
      // The captured reef uses an orthographic camera: moving the whale upward
      // changes occlusion/fog but not its projected size. Enlarge its close pass
      // as well so the higher surface lane reads as closer to the viewer.
      const scale=whale?(platformView?15:worldWidth*.56):entry.large?3.3:entry.species==="shark"?2.4:.55+entry.seed*.25;
      const controller=visual.userData.poseController;
      const pose=motion.updateCreature(group,entry,{age,scale,articulated:!!controller});
      record.pose=pose;
      controller?.update(pose);
      updateFallbackCreature(visual,pose);
      if(resolveDefinition(entry)&&!visual.userData.authored)group.visible=false;
      for(const mixer of visual.userData.mixers??[])if(group.visible&&!theme.hideCreatures)mixer.setTime(pose.swimTime);
    }
    ambientPredators.forEach((record,i)=>{
      const {group,visual,seed}=record;
      const active=!!visual&&i<theme.sharks&&!theme.hideCreatures;
      if(active&&!record.active){record.born=clock;motion.resetCreature(group);}
      if(!active&&record.active)motion.resetCreature(group);
      record.active=active;group.visible=active;
      if(!group.visible)return;
      const controller=visual.userData.poseController;
      const pose=motion.updateCreature(group,record.entry,{age:clock-record.born,scale:2+seed*.8,ambient:true,articulated:!!controller});
      record.pose=pose;
      controller?.update(pose);
      for(const mixer of visual.userData.mixers??[])mixer.setTime(pose.swimTime);
    });
    const useTropical=!!tropicalSchool&&!theme.school;
    const useHerring=!!herringSchool&&!!theme.school&&!theme.krill;
    school.geometry=theme.krill?krillGeometry:fishGeometry;
    school.visible=!useTropical&&!useHerring;
    for(const part of tropicalSchool??[])part.visible=useTropical;
    for(const part of herringSchool??[])part.visible=useHerring;
    fishMaterial.color.set(theme.krill?"#efb394":state.arena==="deep"?"#54b7df":"#c3dcd4");
    const schoolProfile=useTropical?'tang':useHerring?'herring':theme.krill?'krill':'baitfish';
    const schoolFish=motion.updateSchool(useTropical?tropicalSchool:useHerring?herringSchool:[school],{count:theme.hideCreatures?0:theme.fish,bodyLength:useTropical||useHerring?2:.45,scaleMin:useTropical?.15:useHerring?.18:theme.krill?.5:.8,scaleMax:useTropical?.23:useHerring?.315:theme.krill?.7:1.4,schooling:theme.school,krill:theme.krill,profile:schoolProfile});
    renderer.render(scene,camera);
    renderCount++;if(elapsed>0){frameTotal+=elapsed*1000;frameSamples++;frameMax=Math.max(frameMax,elapsed*1000);}
    host.dataset.renderFrame=String(renderCount);host.dataset.shadowFrame=String(shadowFrameCount);
    if(now-lastMetrics>500){host.dataset.frameMs=String(frameSamples?frameTotal/frameSamples:0);host.dataset.worstFrameMs=String(frameMax);lastMetrics=now;frameTotal=0;frameSamples=0;frameMax=0;}
    host.dataset.loadedModels=String(templates.size);host.dataset.environment=platformView?'unreal-platform':lookingUp?"underwater-surface":useBaked?"unreal-bake":environment?"moorea":"procedural";
    host.dataset.platformCorals=String(platformView?[...corals.values()].filter(record=>record.group.visible).length:0);
    host.dataset.cameraView=viewMode(state);host.dataset.cameraProjection=camera.isPerspectiveCamera?'perspective':'orthographic';
    host.dataset.visibleCreatures=String(theme.hideCreatures?0:creatures.size+theme.fish+theme.sharks+(theme.jelly??0));
    host.dataset.causticSource=caustics.uniforms.reefCausticReady.value?"unreal-texture":"analytic";
    host.dataset.shadowCasters='0';
    host.dataset.sceneCondition=theme.id;host.dataset.sceneArena=state.arena;
    host.dataset.murkyPredators=String(ambientPredators.filter(record=>record.group.visible&&record.visual).length);
    host.dataset.lightning=stormLight.toFixed(3);
    host.dataset.jellies=String(wildlifeEffects.activeJellies);
    host.dataset.fishingNet=String(platformView?cameraNets.visible:wildlifeEffects.activeNet);
    host.dataset.fishingNets=String(platformView?cameraNets.activeNets:wildlifeEffects.activeNets);
    host.dataset.schoolFish=String(schoolFish);host.dataset.sediment=String(waterLighting.activeSediment);
    host.dataset.schoolGait=schoolProfile;
    host.dataset.schoolModel=useHerring?'tripo-herring':useTropical?'yellow-tang':theme.krill?'procedural-krill':'procedural-baitfish';
    if(renderCount%30===1){
      const activePoses=[...creatures.values(),...ambientPredators].filter(record=>record.visual?.userData.poseController);
      host.dataset.articulatedCreatures=String(activePoses.length);
      host.dataset.swimStrokes=JSON.stringify(activePoses.map(record=>({species:record.entry.species,...record.visual.userData.poseController.stats})));
      host.dataset.waterColumn=JSON.stringify([...creatures.values(),...ambientPredators].filter(record=>record.pose&&record.group.visible&&!theme.hideCreatures).map(record=>({id:record.entry.id,species:record.entry.species,x:record.group.position.x,y:record.group.position.y,z:record.group.position.z,pitch:record.pose.pitch,heading:record.pose.heading,bodyLength:record.pose.bodyLength,collision:record.pose.collision,avoidanceRisk:record.pose.avoidanceRisk,ascentPhase:record.pose.ascentPhase})));
      host.dataset.avoidance=JSON.stringify(motion.stats);
    }
    host.dataset.triangles=String(renderer.info.render.triangles);
    host.dataset.drawCalls=String(renderer.info.render.calls);
  }
  syncModels();frame=requestAnimationFrame(render);
  return {
    update(next){
      const copied=copyState(next),changed=sceneKey(requestedState)!==sceneKey(copied);
      requestedState=copied;
      if(changed&&bakedReady){transition.request();dirty=true;return;}
      if(transition.active&&sceneKey(state)!==sceneKey(copied)){dirty=true;return;}
      const arenaChanged=state.arena!==copied.arena,cameraChanged=viewMode(state)!==viewMode(copied);state=copied;
      if(cameraChanged)resize();
      if(arenaChanged||cameraChanged)selectBakedFrame();syncModels();anchorCorals();dirty=true;
    },
    dispose(){
      stopped=true;cancelAnimationFrame(frame);resizeObserver.disconnect();intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange",wake);motionQuery.removeEventListener("change",wake);
      renderer.domElement.removeEventListener("webglcontextlost",contextLost);renderer.domElement.removeEventListener("webglcontextrestored",contextRestored);
      for(const record of [...creatures.values(),...ambientPredators])record.visual?.userData.poseController?.dispose();
      (school.geometry===fishGeometry?krillGeometry:fishGeometry).dispose();
      transition.dispose();veil.remove();cameraNets.dispose();wildlifeEffects.dispose();motion.dispose();surface.dispose();platform.dispose();waterLighting.dispose();caustics.dispose();backdrop.dispose();if(!decoParts.length)decoMat.dispose();scene.add(retired);for(const gltf of templates.values())scene.add(gltf.scene);disposeTree(scene);
      renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();
    },
  };
}
