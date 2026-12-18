import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { makeCoral, coralGeometry, makeCreature, disposeTree, updateFallbackCreature } from "./livingReefGeometry.mjs";
import { bakeSchoolClip, bindSchoolClip } from "./livingReefClipSchool.mjs";
import { reefHash, reefCoralSway, REEF_SCHOOL_CAPACITY } from "./livingReefState.mjs";
import { createReefBackdrop } from "./livingReefBackdrop.mjs";
import { createReefCaustics } from "./livingReefCaustics.mjs";
import { createReefLighting } from "./livingReefLighting.mjs";
import { createReefAtmosphere } from "./livingReefAtmosphere.mjs";
import { reefViewport, REEF_SUN_TO_LIGHT } from "./livingReefCalibration.mjs";
import { stormLightning } from "./livingReefWeather.mjs";
import { createReefMotion } from "./livingReefMotion.mjs";
import { createReefSharkPose } from "./livingReefSharkPose.mjs";
import { createWhalePose } from "./livingReefWhalePose.mjs";
import { createReefWildlifeEffects } from "./livingReefWildlifeEffects.mjs";
import { createReefTransition } from "./livingReefTransition.mjs";
import { createReefCameras } from "./livingReefCamera.mjs";
import { createReefSurface } from "./livingReefSurface.mjs";
import { createReefPlatform } from "./livingReefPlatform.mjs";
import { createReefCameraNet, createReefNetContactSampler } from "./livingReefCameraNet.mjs";
import { createCoralGrowth, coralGrowthTransform, measureCoralBase } from "./livingReefCoralGrowth.mjs";
import { resolveReefModel, reefAssetCoverage } from "./livingReefAssets.mjs";
import { createAuthoredFishSwim } from "./livingReefAuthoredSwim.mjs";
import { createAuthoredJellySwim } from "./livingReefJelly.mjs";
import { createReefFishPose, createReefClipSteering } from "./livingReefFishPose.mjs";
import { createReefRayPose } from "./livingReefRayPose.mjs";
import { createCetaceanPose } from "./livingReefCetaceanPose.mjs";
import { habitatAdded, habitatLight, reefPopulation } from "./livingReefEcology.mjs";
import { coralSlotDimensions, coralSlotPlacement, coralSlotYaw } from "./livingReefLedge.mjs";
import { createReefGroundPose, groundStroke, placeGroundLife, updateGroundLife, createMorayCrevice, groundHabitatSites } from "./livingReefGround.mjs";
import { createColonySite } from "./livingReefContacts.mjs";
import { swimmerScale } from "./livingReefScale.mjs";
import { createEntranceGate } from "./livingReefEntrance.mjs";
import { createReefModelCache } from "./livingReefModelCache.mjs";

import { createStrikeDirector, leaseStrikeActor, deferStrikeRelease } from './livingReefStrike.mjs';
import { platformLanes } from './livingReefPassage.mjs';

const TAU = Math.PI * 2;
const ASSET_MANIFEST = "/models/reef/manifest.json";
const color = value => new T.Color(value);
const viewMode = state => state.cameraView==='platform'?(state.arena==='reef'?'platform':'surface'):state.cameraView==='surface'?'surface':'top-down';
const sceneKey = state => `${state.arena}:${state.theme.id}:${viewMode(state)}`;
const schoolNames = { fish:'yellow-tang', herring:'tripo-herring', 'blue-tang-school':'blue-tang' };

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
  const bloom = document.createElement('div');
  Object.assign(bloom.style,{position:'absolute',inset:'-20%',pointerEvents:'none',opacity:'0',
    background:'radial-gradient(ellipse closest-side at 50% 54%,#fffefa 0%,#fffbd2 22%,#bffff1 45%,#6de9fc 61%,#bcffffaa 69%,#eaffffdf 70%,#6be7fd66 72%,transparent 100%)'});
  bloom.setAttribute('aria-hidden','true');host.appendChild(bloom);
  let celebration = -Infinity;
  const revealActors=new Set(),revealSchools=new Set();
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
  let state = reefPopulation(initial), requestedState=state, stopped = false, lost = false, clock = 0, previousFrame = 0, previousTransitionFrame=0, frame = 0, dirty = true, previousMoving;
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
      for(const record of creatures.values()){record.born=clock;record.arrival=false;}
      for(const record of corals.values())record.born=clock;
      for(const record of ambientPredators){record.born=clock;record.active=false;}
    }
    syncModels();dirty=true;
  },onError:()=>{if(!stopped)onStatus('fallback');}});
  const creatures = new Map(), corals = new Map();
  // The online projection removes the prey in one layout commit and posts
  // the public roll in the next. Let that roll borrow the exact last pose
  // before the next rendered frame. Detached actors never rejoin the board.
  const departed = new Map();
  const strikeParticipants = { get: id => creatures.get(id) ?? departed.get(id) };
  function releaseDeparted() {
    if (!departed.size) return;
    for (const record of departed.values()) releaseVisual(record.visual);
    departed.clear();
    if (!stopped) pruneModels();
  }
  const colonySites = [], anemones = [], coralSurfaces = new Map();
  let ledgeHeight;
  const platformFloor = (x,z) => {
    const grid=platformDefinition?.netContactGrid;
    if(!grid||!ledgeHeight)return .22;
    return ledgeHeight(T.MathUtils.clamp(x,grid.minX,grid.maxX),T.MathUtils.clamp(z,grid.minZ,grid.maxZ));
  };
  const definitionsByUrl = new Map(), warmingModels = new Set();
  const environmentCorals=[];
  const schools = new Map(), schoolRoots = new Map();
  let activeSchools = [];
  const newPlays = new Set();
  const entrance = createEntranceGate(active => requestedState.onEntryActive?.(active));
  let modelDefinitions = [];
  // Assets are decoded during preparation; no remote decoder or runtime WASM is needed.
  const loader = new GLTFLoader();
  const templates = createReefModelCache({
    concurrency: 2,
    idleLimit: 2,
    load: url => loader.loadAsync(url),
    dispose: gltf => disposeTree(gltf.scene),
    needed: url => neededModelUrls().has(url),
    onReady(gltf, url) {
      const definition = definitionsByUrl.get(url);
      try {
        if (state.schools.some(school => school.key === definition.key)) prepareSchool(gltf, definition);
        if (definition.key === 'jellyfish') wildlifeEffects.setJellyModel(gltf.scene, definition.anatomy);
        syncModels();
      } catch {
        // A partially attached actor may already share this template. Keep its
        // ownership intact and return to the card board if scene setup fails.
        onStatus('fallback');
      } finally {
        pruneModels(); dirty = true;
      }
    },
  });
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

  const ambientPredators=Array.from({length:3},(_,i)=>{
    const group=new T.Group();group.visible=false;life.add(group);
    return {group,visual:null,asset:null,seed:reefHash(`murky-predator-${i}`),born:0,entry:{id:`murky-predator-${i}`,cardId:'reef-shark',species:'shark',large:true,seed:reefHash(`murky-predator-${i}`)}};
  });

  const resolveDefinition = entry => resolveReefModel(modelDefinitions,entry,{allowGeneric:!state.requireBaked});
  const dimensionsForCoral = entry => coralSlotDimensions(entry,{
    view:viewMode(state),width:worldWidth,depth:worldDepth,definitions:modelDefinitions,habitat:state.coralHabitat,
  });
  const assignedModelReady = (entry,record) => {
    const definition=resolveDefinition(entry);
    if(!definition)return !state.requireBaked;
    return !!record.visual.userData.authored&&(record.asset===definition.url||record.asset===definition.lod?.url);
  };

  function prepareModel(gltf, definition, isCoral = false, seed = .5, cardId = definition.key) {
    const wrapper=new T.Group(); const object=cloneSkeleton(gltf.scene); wrapper.add(object);
    const groundController = ['crab','moray'].includes(definition.groundProfile)
      ? createReefGroundPose({THREE:T,object,profile:definition.groundProfile,cardId,seed}) : null;
    object.traverse(mesh=>{
      if(!mesh.isMesh)return;
      mesh.castShadow=false;mesh.receiveShadow=false;
      const cloneMaterial=material=>{
        const copy=material.clone();
        // Tripo's packed material maps often assign substantial metallic
        // response to scales and skin. This scene has no reflected sky probe.
        if(!isCoral&&'metalness' in copy)copy.metalness=Math.min(.06,copy.metalness);
        // Compensate for the very low linear reflectance of the navy scans.
        if(['blue-tang','blue-tang-school','french-angelfish'].includes(definition.key))copy.color?.multiplyScalar(2.35);
        if(['searealm-giant-phantom-jelly','searealm-gulper-eel'].includes(definition.key))copy.color?.multiplyScalar(1.6);
        // A tiny eye shell does not warrant a second full-scene transmission
        // pass on a phone. Keep the source model intact and show its iris.
        if(/cornea/i.test(copy.name)&&copy.transmission){copy.transmission=0;copy.transparent=true;copy.opacity=.12;copy.depthWrite=false;}
        if(copy.color)copy.userData.reefBaseColor=copy.color.clone();caustics.applyMaterial(copy);atmosphere.applyMaterial(copy,{bleachable:isCoral,creature:!isCoral});
        if(definition.groundProfile&&!groundController&&definition.swimRig!=='searealm-clip')groundStroke(copy,definition.groundProfile,seed,reefTime);
        return copy;
      };
      mesh.material=Array.isArray(mesh.material)?mesh.material.map(cloneMaterial):cloneMaterial(mesh.material);
    });
    if(definition.rotation) object.rotation.set(...definition.rotation);
    object.updateMatrixWorld(true);
    // Cloned skinned meshes need their current bone matrices before bounds are
    // measured; otherwise normalization can stretch the shark across the view.
    object.traverse(mesh=>{if(mesh.isSkinnedMesh)mesh.skeleton.update();});
    const box=new T.Box3().setFromObject(object), size=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3());
    if(isCoral||definition.groundProfile)center.y=box.min.y;
    const scale=2/Math.max(size.x,size.y,size.z,.001);
    object.position.sub(center); wrapper.scale.setScalar(scale);
    const container=new T.Group();container.add(wrapper);
    const poseController=definition.key==='shark'||definition.swimRig==='moorea-shark'?createReefSharkPose({THREE:T,object,seed}):
      definition.key==='whale'?createWhalePose({THREE:T,object,seed}):
      definition.swimRig==='reef-fish-v1'?createReefFishPose({THREE:T,object,seed,profile:definition.swimProfile}):
      definition.swimRig==='reef-ray-v1'?createReefRayPose({THREE:T,object,seed}):
      definition.swimRig==='cetacean'?createCetaceanPose({THREE:T,object,seed,profile:definition.swimProfile}):
      definition.key==='jellyfish'?createAuthoredJellySwim({THREE:T,object,seed,anatomy:definition.anatomy}):
      definition.vertexSwim?createAuthoredFishSwim({THREE:T,object,seed,profile:definition.vertexSwim}):null;
    const mixers=[];
    if(!poseController&&gltf.animations?.length){const mixer=new T.AnimationMixer(object);mixer.clipAction(gltf.animations[0]).play();mixers.push(mixer);}
    if(mixers.length&&['cleaner-wrasse','lionfish'].includes(definition.key)){
      container.userData.clipSteering=createReefClipSteering(T,object);
    }
    container.userData.poseController=poseController;
    container.userData.groundController=groundController;
    container.userData.mixers=mixers;container.userData.authored=true;
    container.userData.reefAssetUrl=definition.url;
    return container;
  }

  function neededModelUrls() {
    const urls = new Set(warmingModels);
    const include = definition => {
      if (definition?.url) urls.add(definition.url);
      if (definition?.lod?.url) urls.add(definition.lod.url);
    };
    for (const snapshot of [state, requestedState]) {
      for (const entry of [...snapshot.snapshot.corals, ...snapshot.snapshot.creatures]) include(resolveDefinition(entry));
      for (const school of snapshot.schools) include(modelDefinitions.find(definition => definition.key === school.key));
      if (snapshot.theme.sharks) include(modelDefinitions.find(definition => definition.key === 'shark'));
      if (snapshot.theme.jelly) include(modelDefinitions.find(definition => definition.key === 'jellyfish'));
    }
    return urls;
  }

  function pruneModels() {
    const retained = new Set(warmingModels);
    // Active board clones and temporary strike actors share their template's
    // geometry/textures. Detached prey also needs one frame to join a strike.
    scene.traverse(object => { if (object.userData.reefAssetUrl) retained.add(object.userData.reefAssetUrl); });
    for (const record of departed.values()) if (record.asset) retained.add(record.asset);
    for (const root of schoolRoots.values()) retained.add(root.userData.reefAssetUrl);
    // The weather layer holds its own jelly clones even between conditions.
    if (wildlifeEffects.jellySource === 'authored') {
      const jelly = modelDefinitions.find(definition => definition.key === 'jellyfish');
      if (jelly) retained.add(jelly.url);
    }
    templates.prune(retained);
  }

  function loadDefinition(definition) {
    if(!definition?.url)return false;
    const {url}=definition;
    definitionsByUrl.set(url,definition);
    return templates.request(url).then(Boolean);
  }

  function replaceAuthored(entry, record) {
    if(state.requireBaked&&!bakedReady)return;
    let definition=resolveDefinition(entry);
    // Keep a whale crossing close to the camera at full detail. Mid-distance
    // animals use the prepared LOD, with the same rig/clip and silhouette.
    const projectedMetres=entry.stage===undefined?(definition?.groundProfile?1:2*swimmerScale(entry,viewMode(state),worldWidth)):dimensionsForCoral(entry).diameter;
    const projectedPixels=viewMode(state)!=='top-down'?cameras.projectedPixels(record.group.position,projectedMetres):projectedMetres*host.clientWidth/worldWidth;
    if(definition?.lod?.url && entry.species!=="whale" && projectedPixels<(definition.lod.maxProjectedPixels??220)) definition={...definition,...definition.lod};
    if(!definition || record.asset===definition.url)return;
    const template=templates.get(definition.url);
    if(!template){loadDefinition(definition);return;}
    const firstAuthored=!record.visual.userData.authored;
    record.group.remove(record.visual); releaseVisual(record.visual);
    record.visual=prepareModel(template,definition,entry.stage!==undefined,entry.seed,entry.cardId);record.asset=definition.url;
    record.group.add(record.visual);
    if(firstAuthored){record.born=clock;motion.resetCreature(record.group);record.growth?.restart(clock);}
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
    record.baseSize=measureCoralBase(record.visual);
  }

  function releaseVisual(visual) {
    // A resolved attack may remove its victim from the board while its live
    // model is still in the cutaway. Its temporary owner releases it once.
    if(deferStrikeRelease(visual))return;
    if(visual.userData.reefReleased)return;
    visual.userData.reefReleased=true;
    visual.userData.poseController?.dispose();
    visual.userData.swimController?.dispose();
    for(const mixer of visual.userData.mixers??[]){mixer.stopAllAction();mixer.uncacheRoot(mixer.getRoot());}
    if(!visual.userData.authored){disposeTree(visual);return;}
    visual.userData.groundController?.dispose();
    // Clones own their materials; their geometry and textures belong to the cache.
    const materials=new Set(),skeletons=new Set();
    visual.traverse(obj=>{if(obj.isSkinnedMesh)skeletons.add(obj.skeleton);for(const m of [obj.material].flat().filter(Boolean))materials.add(m);});
    materials.forEach(m=>m.dispose());skeletons.forEach(skeleton=>skeleton.dispose());
  }

  const strike=createStrikeDirector({THREE:T,life,host,release:releaseVisual,scatter:(...args)=>motion.scatter(...args),
    ledgeFloor:(x,z)=>viewMode(state)==='platform'?platformFloor(x,z):null,
    createActor(entry,original){
      const leased=leaseStrikeActor({THREE:T,record:original,release:releaseVisual,isCurrent:()=>creatures.get(entry.id)===original});
      if(leased){
        if(departed.get(entry.id)===original)departed.delete(entry.id);
        return leased;
      }
      let definition=resolveDefinition(entry);
      if(!definition)return null;
      if(!templates.has(definition.url)&&definition.lod?.url)definition={...definition,...definition.lod};
      const template=templates.get(definition.url);
      if(!template)return null;
      const group=new T.Group(),visual=prepareModel(template,definition,false,entry.seed,entry.cardId);
      group.add(visual);
      return {group,visual,span:creatures.get(entry.id)?.ground?.span??2*swimmerScale(entry,viewMode(state),worldWidth)};
    }});

  function syncModels() {
    const players=state.snapshot.creatures.filter(entry=>entry.side!=='habitat');
    const coverage=reefAssetCoverage({...state.snapshot,creatures:players},modelDefinitions);
    host.dataset.reefMissingModels=coverage.missing.join(',');
    for(const entry of state.snapshot.corals){
      let record=corals.get(entry.id);
      if(!record){
        const group=new T.Group(), visual=state.requireBaked?new T.Group():makeCoral(entry.form,entry.seed);group.add(visual);reef.add(group);
        visual.traverse(obj=>{for(const material of [obj.material].flat().filter(Boolean)){caustics.applyMaterial(material);atmosphere.applyMaterial(material,{bleachable:true});}});
        // Face the broad side of the elkhorn fan toward the ledge camera.
        group.rotation.y=coralSlotYaw(entry);
        record={group,visual,born:clock,stage:entry.stage,growth:createCoralGrowth({dimensions:dimensionsForCoral(entry),clock,seed:entry.seed})};group.updateMatrixWorld(true);measureCoral(record);corals.set(entry.id,record);
      }
      record.growth.setTarget(dimensionsForCoral(entry),clock);
      // The two cameras use different physical scales. Change scale under
      // the camera fade rather than growing through the neighbouring slots.
      if(record.view && record.view!==viewMode(state))record.growth.sample(clock,{immediate:true});
      record.view=viewMode(state);
      record.stage=entry.stage;record.entry=entry;replaceAuthored(entry,record);
    }
    for(const [id,record] of corals)if(!state.snapshot.corals.some(e=>e.id===id)){reef.remove(record.group);releaseVisual(record.visual);corals.delete(id);}
    for(const entry of state.snapshot.creatures){
      if(entry.side==='habitat'&&!resolveDefinition(entry))continue;
      let record=creatures.get(entry.id);
      if(!record){
        const group=new T.Group(),visual=state.requireBaked?new T.Group():makeCreature(entry.species,entry.seed);
        visual.traverse(obj=>{for(const material of [obj.material].flat().filter(Boolean)){caustics.applyMaterial(material);atmosphere.applyMaterial(material,{creature:true});}});
        group.add(visual);life.add(group);
        record={group,visual,born:clock,entry,arrival:newPlays.delete(entry.id)};
        creatures.set(entry.id,record);
      }
      record.entry=entry;record.groundProfile=resolveDefinition(entry)?.groundProfile;replaceAuthored(entry,record);
      if(record.groundProfile==='moray')record.crevice??=createMorayCrevice({THREE:T,scene:life});
    }
    for(const [id,record] of creatures)if(!state.snapshot.creatures.some(e=>e.id===id)){
      motion.resetCreature(record.group);record.crevice?.dispose();life.remove(record.group);
      creatures.delete(id);
      if(deferStrikeRelease(record.visual))continue;
      if(departed.has(id))releaseVisual(departed.get(id).visual);
      departed.set(id,record);
    }
    host.dataset.reefAnimatedCards=[...creatures.values()]
      .filter(r=>r.visual.userData.mixers?.length&&assignedModelReady(r.entry,r))
      .map(r=>r.entry.cardId).join(',');
    activeSchools=[];
    for(const key of schools.keys())if(!state.schools.some(school=>school.key===key))releaseSchool(key);
    for(const request of state.schools){
      const {key}=request;
      let meshes=schools.get(key);
      if(!meshes){
        const definition=modelDefinitions.find(definition=>definition.key===key);
        const cached=definition&&templates.get(definition.url);
        if(cached){prepareSchool(cached,definition);meshes=schools.get(key);}
        else{loadDefinition(definition);continue;}
      }
      for(const part of meshes)part.visible=true;
      const krill=key==='searealm-krill-bloom',bait=key.startsWith('searealm-')||key==='herring';
      activeSchools.push({...request,meshes,seed:reefHash(key),profile:krill?'krill':bait?'herring':'tang',
        clipDuration:meshes[0].userData.clipDuration,
        schooling:true,bodyLength:2,scaleMin:krill?.085:bait?.14:.15,scaleMax:krill?.137:bait?.232:.23});
    }
    if(state.theme.jelly&&wildlifeEffects.jellySource!=='authored')loadDefinition(modelDefinitions.find(definition=>definition.key==='jellyfish'));
    positionCorals();
    anchorCorals();
    syncAmbientPredators();
    pruneModels();
  }

  function positionCorals() {
    if(viewMode(state)==='platform'&&platformFrame)return;
    for(const {group,entry} of corals.values()){
      const anchor=coralSlotPlacement(entry,{view:'top-down',width:worldWidth,depth:worldDepth});
      if(!anchor)continue;
      group.position.fromArray(anchor.position);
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
    bakedFrames=manifest.environment?.baked??null;
    bakedArenas=manifest.environment?.arenas??null;
    platformDefinition=manifest.environment?.platform??null;
    if(platformDefinition?.netContactGrid){
      // Net knot corrections are specific to cord contacts. Walkers follow
      // the continuous bilinear terrain across each step.
      ledgeHeight=createReefNetContactSampler({...platformDefinition.netContactGrid,corrections:[]});
    }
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
        host.dataset.bakedFrame=next.url;resize();dirty=true;onStatus(lost?'fallback':'ready');return true;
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
      bakedFrame=next;bakedReady=true;host.dataset.bakedFrame=next.url;caustics.setProjection(next);resize();dirty=true;onStatus(lost?"fallback":"ready");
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
      const mixer=normalized.userData.mixers[0];
      const animated=definition.school&&mesh.isSkinnedMesh&&mixer;
      const geometry=animated?bakeSchoolClip(T,normalized,mesh,mixer,gltf.animations[0].duration):
        mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const part=new T.InstancedMesh(geometry,mesh.material,REEF_SCHOOL_CAPACITY);part.instanceMatrix.setUsage(T.DynamicDrawUsage);pieces.push(part);life.add(part);
      if(animated){
        part.userData.clipDuration=gltf.animations[0].duration;
        part.userData.setClipPhase=bindSchoolClip(part);
      }
    });
    for(const mixer of normalized.userData.mixers){mixer.stopAllAction();mixer.uncacheRoot(mixer.getRoot());}
    normalized.userData.mixers=[];
    schools.set(definition.key,pieces);
    schoolRoots.set(definition.key,normalized);dirty=true;
  }

  function releaseSchool(key) {
    const pieces=schools.get(key);
    if(!pieces)return;
    motion.releaseFlock(key);
    schools.delete(key);
    const root=schoolRoots.get(key);
    schoolRoots.delete(key);
    const geometries=new Set();
    for(const part of pieces){part.removeFromParent();part.dispose();geometries.add(part.geometry);}
    for(const geometry of geometries)geometry.dispose();
    if(root)releaseVisual(root);
  }

  function anchorCorals() {
    plantColonies();
    const platform=viewMode(state)==='platform'&&!!platformFrame;
    colonySites.length=0;
    for(const record of corals.values()){
      if(platform&&!record.group.userData.platformAnchored)continue;
      if(state.requireBaked&&!resolveDefinition(record.entry))continue;
      const site=record.contact??=createColonySite(record,coralSurfaces);
      const {x,y,z}=record.group.position, {cardId,form}=record.entry;
      const target=dimensionsForCoral(record.entry);
      Object.assign(site,{x,y,z,cardId,form,targetRadius:target.diameter*.5,targetHeight:target.height});
      colonySites.push(site);
    }
    const context={camera,platform,corals:colonySites,anemones,width:worldWidth,depth:worldDepth,
      overhead:viewMode(state)==='top-down'&&state.arena!=='open-ocean',floor:platform?platformFloor:sampleFloor};
    motion.setReefSites(context);
    const grounded=[...creatures.values()].filter(record=>record.groundProfile);
    if(grounded.length)placeGroundLife(T,grounded,context);
  }

  function plantColonies() {
    if(viewMode(state)==='platform'&&platformFrame){
      cameraNets.configure({camera,calibration:platformFrame,contactGrid:platformDefinition.netContactGrid});
      for(const record of corals.values()){
        const {group,entry}=record;
        const anchor=coralSlotPlacement(entry,{view:'platform',width:worldWidth,depth:worldDepth,floor:platformFloor});
        group.userData.platformAnchored=!!anchor;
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
        // Keep the search within this slot's unused border, even on a very
        // narrow split-screen viewport with all neighbouring types present.
        const margin=Math.min(.83,worldWidth*.016,worldDepth*.014);
        for(let i=0;i<16;i++){
          const radius=(.2+.8*Math.sqrt(i/15))*margin,angle=i*2.39996;
          const nx=origin.x+Math.cos(angle)*radius,nz=origin.z+Math.sin(angle)*radius;
          const ny=backdrop.heightAt(nx,nz,worldWidth,worldDepth),candidate=ny+radius*.08;
          if(candidate<score){x=nx;z=nz;y=ny;score=candidate;}
        }
        group.position.set(x,y-.015,z);group.userData.reefGroundY=y-.015;
      }
      return;
    }
    if(!environment){
      for(const {group} of corals.values()){group.position.y=floor.position.y;group.userData.reefGroundY=floor.position.y;}
      return;
    }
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
        creatures:platformLanes(laneWidth),
        school:{center:[0,0,-10],width:15,depth:8,heightOffset:-4.7}});
    }else motion.setRouteProfile(null);
    const nearSchool=viewMode(state)==='surface'?cameras.frustumAtHeight(9.5):null;
    motion.setSchoolBounds(nearSchool?{...nearSchool,width:nearSchool.width*.9,depth:nearSchool.depth*.9}:null);
    wildlifeEffects.resize(worldWidth,worldDepth);wildlifeEffects.setCamera(camera,viewMode(state));wildlifeEffects.refreshTerrain();
    fitEnvironment();
    if(bakedReady)syncModels();
    else {positionCorals();anchorCorals();}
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
    releaseDeparted();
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
    const bloomAge=clock-celebration;
    const awaitingReveal=moving&&bloomAge<.50&&state.thriving;
    if(!awaitingReveal){revealActors.clear();revealSchools.clear();}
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
    ambient.groundColor.set(lookingUp||platformView?'#408caf':'#3b584c');surfaceFill.visible=lookingUp||platformView;
    // The platform looks into the sun. A broad, cool bounce from the shelf
    // keeps the camera-facing skin readable without adding a shadow pass.
    if(platformView){
      surfaceFill.position.copy(camera.position);
      camera.getWorldDirection(surfaceFill.target.position).multiplyScalar(12).add(camera.position);
    }else if(lookingUp){surfaceFill.position.set(0,1,4);surfaceFill.target.position.set(0,14,0);}
    surfaceFill.intensity=state.arena==='deep'?.35:platformView?Math.min(1.22,theme.brightness*.53):.8;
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
      const dimensions=record.growth.sample(clock,{immediate:reduced()||state.paused});
      const growth=coralGrowthTransform(dimensions,record.baseSize);
      record.group.position.y=record.group.userData.reefGroundY??0;
      record.group.visible=dimensions.height>0&&(!platformView||record.group.userData.platformAnchored)&&assignedModelReady(record.entry,record);
      if(record.contact){
        record.contact.radius=record.group.visible?dimensions.diameter*.5:0;
        record.contact.height=record.group.visible?dimensions.height:0;
      }
      record.visual.scale.set(growth.scaleX,growth.scaleY,growth.scaleZ);
      record.visual.position.y=growth.offsetY;
      const sway=reefCoralSway(record.entry.form,theme,clock,record.born);
      record.group.rotation.x=sway.x;record.group.rotation.z=sway.z;
      record.visual.traverse(obj=>{for(const m of [obj.material].flat().filter(Boolean)){
        const original=m.userData.reefBaseColor??obj.userData.baseColor;
        if(original&&m.color)m.color.copy(original).lerp(coralTint,theme.bleach ? .95 : 0);
      }});
    }
    life.visible=!theme.hideCreatures;
    // Finish ground placement first, even if a clownfish card preceded its host.
    for(const record of creatures.values()){
      if(!record.groundProfile)continue;
      const {entry,group,visual}=record;
      if(strike.owns(entry.id))continue;
      record.groundPose=updateGroundLife(record,reduced()?Infinity:clock-record.born,!reduced());
      if(group.visible&&record.groundPose){
        visual.userData.groundController?.update(record.groundPose);
        for(const mixer of visual.userData.mixers??[])mixer.setTime(clock-record.born+(entry.seed??.5)*7);
      }
      if(!assignedModelReady(entry,record)||revealActors.has(entry.id))group.visible=false;
      record.crevice?.update(record);
    }
    groundHabitatSites(creatures.values(),{out:anemones});
    for(const record of creatures.values()){
      if(record.groundProfile)continue;
      const {entry,group,visual}=record, age=clock-record.born;
      if(strike.owns(entry.id))continue;
      if(revealActors.has(entry.id)){group.visible=false;continue;}
      const scale=swimmerScale(entry,viewMode(state),worldWidth);
      const controller=visual.userData.poseController;
      const pose=motion.updateCreature(group,entry,{age,scale,articulated:!!controller,
        arrivalCamera:record.arrival?camera:null,settled:!record.arrival,gaitGlide:controller?.stats?.glide,
        onPlayEntrance:record.arrival&&state.presentOnPlay?.(entry.cardId)});
      record.pose=pose;
      // Tie the bow wave to the first visible pass, including a slow whale
      // above the near plane. Loading a mesh alone must never scare the reef.
      if(record.arrival&&!record.alarmed&&pose.arriving&&pose.arrivalVisible&&
        pose.arrivalNoseDistance>=pose.arrivalGateThreshold&&assignedModelReady(entry,record)){
        record.alarmed=true;
        motion.scatter(entry.id,{length:pose.bodyLength,species:entry.species,cardId:entry.cardId});
      }
      const strikeReturning=strike.rejoining(entry.id);
      if(!strikeReturning){controller?.update(pose);updateFallbackCreature(visual,pose);}
      if(!assignedModelReady(entry,record))group.visible=false;
      if(group.visible&&!theme.hideCreatures&&!strikeReturning){
        visual.userData.clipSteering?.restore();
        for(const mixer of visual.userData.mixers??[])mixer.setTime(pose.swimTime);
        visual.userData.clipSteering?.apply(pose.fishTurn,pose);
      }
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
    if(!moving||theme.hideCreatures)entrance.clear();
    else entrance.frame(creatures,assignedModelReady,clock);
    if(!moving||theme.hideCreatures)strike.clear();
    strike.update(clock,delta,creatures);
    const schoolFish=motion.updateFlocks(activeSchools);
    for(const flock of activeSchools)for(const part of flock.meshes)part.visible=!revealSchools.has(flock.key);
    const light=moving&&state.thriving?habitatLight(bloomAge):0;
    bloom.style.opacity=String(light);
    if(light>0)bloom.style.transform='scale('+(.08+2.38*Math.min(1,bloomAge/.58)+bloomAge*.24)+')';
    host.dataset.habitatLight=light.toFixed(3);
    host.dataset.habitatActive=String(state.thriving);
    host.dataset.coralHabitat=String(state.coralHabitat);
    host.dataset.arrivals=String([...creatures.values()].filter(r=>r.pose?.arriving&&r.group.visible).length);
    renderer.render(scene,camera);
    renderCount++;if(elapsed>0){frameTotal+=elapsed*1000;frameSamples++;frameMax=Math.max(frameMax,elapsed*1000);}
    host.dataset.renderFrame=String(renderCount);host.dataset.shadowFrame=String(shadowFrameCount);
    if(now-lastMetrics>500){host.dataset.frameMs=String(frameSamples?frameTotal/frameSamples:0);host.dataset.worstFrameMs=String(frameMax);lastMetrics=now;frameTotal=0;frameSamples=0;frameMax=0;}
    host.dataset.loadedModels=String(templates.size);host.dataset.environment=platformView?'unreal-platform':lookingUp?"underwater-surface":useBaked?"unreal-bake":environment?"moorea":"procedural";
    host.dataset.platformCorals=String(platformView?[...corals.values()].filter(record=>record.group.visible).length:0);
    host.dataset.cameraView=viewMode(state);host.dataset.cameraProjection=camera.isPerspectiveCamera?'perspective':'orthographic';
    host.dataset.visibleCreatures=String(theme.hideCreatures?0:[...creatures.values()].filter(r=>r.group.visible).length+schoolFish+theme.sharks+(theme.jelly??0));
    host.dataset.causticSource=caustics.uniforms.reefCausticReady.value?"unreal-texture":"analytic";
    host.dataset.shadowCasters='0';
    host.dataset.sceneCondition=theme.id;host.dataset.sceneArena=state.arena;
    host.dataset.murkyPredators=String(ambientPredators.filter(record=>record.group.visible&&record.visual).length);
    host.dataset.lightning=stormLight.toFixed(3);
    host.dataset.jellies=String(wildlifeEffects.activeJellies);
    host.dataset.jellySource=wildlifeEffects.jellySource;
    host.dataset.fishingNet=String(platformView?cameraNets.visible:wildlifeEffects.activeNet);
    host.dataset.fishingNets=String(platformView?cameraNets.activeNets:wildlifeEffects.activeNets);
    host.dataset.schoolFish=String(schoolFish);host.dataset.sediment=String(waterLighting.activeSediment);
    host.dataset.schoolGait=activeSchools.map(group=>group.profile).join(',');
    host.dataset.schoolModel=activeSchools.map(group=>schoolNames[group.key]??group.key.slice('searealm-'.length)).join(',');
    if(renderCount%30===1){
      host.dataset.reefColonies=JSON.stringify(colonySites.map(({id,cardId,x,y,z,radius,height})=>({id,cardId,x,y,z,radius,height})));
      host.dataset.groundLife=JSON.stringify([...creatures.values()].filter(r=>r.groundPose&&r.group.visible).map(r=>({
        card:r.entry.cardId,phase:r.groundPose.phase,target:r.groundPose.targetCoralId,
        x:r.group.position.x,y:r.group.position.y,z:r.group.position.z,span:r.group.scale.x*2,
      })));
      const activePoses=[...creatures.values(),...ambientPredators].filter(record=>record.visual?.userData.poseController);
      host.dataset.articulatedCreatures=String(activePoses.length);
      host.dataset.swimStrokes=JSON.stringify(activePoses.map(record=>({species:record.entry.species,...record.visual.userData.poseController.stats})));
      host.dataset.scattering=String([...creatures.values()].filter(r=>r.pose?.scattering).length);
      host.dataset.waterColumn=JSON.stringify([...creatures.values(),...ambientPredators].filter(record=>record.pose&&record.group.visible&&!theme.hideCreatures).map(record=>({id:record.entry.id,card:record.entry.cardId,species:record.entry.species,home:record.pose.forageTerritory,shelter:record.pose.forageShelter,behaviour:record.pose.hunting??record.pose.foragePhase,x:record.group.position.x,y:record.group.position.y,z:record.group.position.z,pitch:record.pose.pitch,heading:record.pose.heading,bodyLength:record.pose.bodyLength,collision:record.pose.collision,avoidanceRisk:record.pose.avoidanceRisk,ascentPhase:record.pose.ascentPhase})));
      host.dataset.avoidance=JSON.stringify(motion.stats);
    }
    host.dataset.triangles=String(renderer.info.render.triangles);
    host.dataset.drawCalls=String(renderer.info.render.calls);
  }
  syncModels();frame=requestAnimationFrame(render);
  return {
    update(next){
      const copied=reefPopulation(next),changed=sceneKey(requestedState)!==sceneKey(copied);
      if(bakedReady&&!reduced()&&!copied.reducedMotion&&!copied.paused&&!requestedState.paused){
        if(!copied.coralHabitat&&habitatAdded(requestedState,copied)){
          celebration=clock;
          for(const entry of copied.snapshot.creatures){
            if(entry.side==='habitat'&&!requestedState.snapshot.creatures.some(old=>old.id===entry.id))revealActors.add(entry.id);
          }
          for(const group of copied.schools){
            if(!requestedState.schools.some(old=>old.key===group.key))revealSchools.add(group.key);
          }
        }
        for(const entry of copied.snapshot.creatures){
          if(entry.side!=='habitat'&&!requestedState.snapshot.creatures.some(old=>old.id===entry.id))newPlays.add(entry.id);
        }
      }
      if(!copied.thriving||copied.paused||copied.reducedMotion)celebration=-Infinity;
      for(const id of newPlays)if(!copied.snapshot.creatures.some(entry=>entry.id===id))newPlays.delete(id);
      entrance.sync(newPlays,copied.snapshot.creatures,
        bakedReady&&!lost&&!document.hidden&&!changed&&!transition.active&&!copied.paused&&
        !copied.reducedMotion&&!motionQuery.matches&&!copied.theme.hideCreatures&&!copied.strike,
        entry=>{
          if(!copied.presentOnPlay?.(entry.cardId))return false;
          const definition=resolveDefinition(entry);
          return Boolean(definition?.url&&!definition.groundProfile);
        },clock);
      strike.sync(copied.strike,copied.onStrikeActive,camera,strikeParticipants,clock,
        bakedReady&&!changed&&!transition.active&&!copied.paused&&!copied.reducedMotion&&!motionQuery.matches&&!copied.theme.hideCreatures);
      requestedState=copied;
      if(copied.theme.jelly)loadDefinition(modelDefinitions.find(definition=>definition.key==='jellyfish'));
      if(changed&&bakedReady){transition.request();dirty=true;return;}
      if(transition.active&&sceneKey(state)!==sceneKey(copied)){dirty=true;return;}
      const arenaChanged=state.arena!==copied.arena,cameraChanged=viewMode(state)!==viewMode(copied);state=copied;
      if(cameraChanged)resize();
      if(arenaChanged||cameraChanged)selectBakedFrame();syncModels();dirty=true;
    },
    // A standalone replay can warm its two actors without playing cards or
    // spawning their schools. A match never waits for an asset download.
    async prepareStrike({attacker,prey}){
      if(stopped||!bakedReady||state.paused||reduced()||state.theme.hideCreatures||transition.active)return false;
      const definitions=[attacker,prey].map(resolveDefinition);
      for(const definition of definitions)if(definition?.url)warmingModels.add(definition.url);
      try{
        const ready=await Promise.all(definitions.map(loadDefinition));
        return !stopped&&ready.every(Boolean);
      }finally{
        for(const definition of definitions)if(definition?.url)warmingModels.delete(definition.url);
        if(!stopped)pruneModels();
      }
    },
    skipEntrance(){entrance.clear();},
    skipStrike(){strike.finish();dirty=true;},
    dispose(){
      if(stopped)return;
      stopped=true;strike.clear();releaseDeparted();cancelAnimationFrame(frame);resizeObserver.disconnect();intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange",wake);motionQuery.removeEventListener("change",wake);
      renderer.domElement.removeEventListener("webglcontextlost",contextLost);renderer.domElement.removeEventListener("webglcontextrestored",contextRestored);
      for(const record of [...corals.values(),...creatures.values(),...ambientPredators]){
        record.crevice?.dispose();
        if(record.visual)releaseVisual(record.visual);
        record.group.removeFromParent();
      }
      for(const key of schools.keys())releaseSchool(key);
      bloom.remove();
      transition.dispose();veil.remove();cameraNets.dispose();wildlifeEffects.dispose();motion.dispose();surface.dispose();platform.dispose();waterLighting.dispose();caustics.dispose();backdrop.dispose();if(!decoParts.length)decoMat.dispose();templates.dispose();disposeTree(scene);
      renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();
    },
  };
}
