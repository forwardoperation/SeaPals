import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Matrix4, Vector3, Quaternion } from 'three';

const sourceBytes = await readFile('artifacts/reef-calibration/source-calibration.json');
const source = JSON.parse(sourceBytes);
const component = new Map(source.components.map(c => [c.key, c]));
const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b), offset = (sorted.length-1)*p;
  const lo = Math.floor(offset), hi = Math.ceil(offset);
  return sorted[lo] + (sorted[hi]-sorted[lo])*(offset-lo);
};
const stats = values => {
  let min=Infinity,max=-Infinity;
  for(const value of values){min=Math.min(min,value);max=Math.max(max,value);}
  return {min:values.length?min:null,p10:percentile(values,.1),median:percentile(values,.5),p90:percentile(values,.9),max:values.length?max:null};
};
const measure = rows => ({ count: rows.length,
  intrinsicHorizontalSpanCm: stats(rows.map(p=>p.intrinsicHorizontalSpanCm)),
  worldHorizontalAabbDiameterCm: stats(rows.map(p=>p.horizontalAabbDiameterCm)),
  worldHeightCm: stats(rows.map(p=>p.worldHeightCm)),
  baseWorldZCm: stats(rows.map(p=>p.worldMinCm[2])) });
const groups = {};
for (const key of ['branchingcolonies','massivecoral','foregroundbranching','plates','rubble_encrusting']) {
  const rows = source.placements.filter(p=>component.get(p.componentKey).tags.includes(key));
  groups[key] = measure(rows);
}

// The existing source GLB includes the complete, unreduced sand geometry. Read
// its original vertex positions directly, without loading textures or Blender.
const glb = await readFile('artifacts/living-reef/moorea-source.glb');
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20,20+jsonLength).toString('utf8'));
const binStart = 20+jsonLength+8;
const ground = [];
const groundMeshes = [];
const point = new Vector3();
const walk = (id, parent) => {
  const node = gltf.nodes[id];
  const local = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(new Vector3().fromArray(node.translation??[0,0,0]), new Quaternion().fromArray(node.rotation??[0,0,0,1]), new Vector3().fromArray(node.scale??[1,1,1]));
  const world = parent.clone().multiply(local);
  const mesh = gltf.meshes?.[node.mesh];
  if (mesh && /Sand_Grooves/i.test((node.name??'')+' '+(mesh.name??''))) {
    groundMeshes.push(node.name??mesh.name);
    for (const primitive of mesh.primitives) {
      const accessor = gltf.accessors[primitive.attributes.POSITION], view = gltf.bufferViews[accessor.bufferView];
      if (accessor.componentType !== 5126) throw new Error('Unexpected source position format');
      const offset = binStart+(view.byteOffset??0)+(accessor.byteOffset??0), stride=view.byteStride??12;
      for (let i=0;i<accessor.count;i++) {
        const k=offset+i*stride;
        point.set(glb.readFloatLE(k),glb.readFloatLE(k+4),glb.readFloatLE(k+8)).applyMatrix4(world);
        ground.push(point.y*100);
      }
    }
  }
  for (const child of node.children??[]) walk(child,world);
};
for (const id of gltf.scenes[gltf.scene??0].nodes) walk(id,new Matrix4());
if (!ground.length) throw new Error('Original sand geometry missing');
const floorReferenceCm = percentile(ground,.5);
if (floorReferenceCm < -1900 || floorReferenceCm > -1400) throw new Error('Unexpected source sand coordinate conversion');
const mapDirection = vector => [vector[0],vector[2],vector[1]];
const light = source.directionalLights[0];
const frames = {};
for (const prefix of ['moorea','deep']) {
  const bake=JSON.parse(await readFile(`public/models/reef/${prefix}-bake.json`,'utf8'));
  for (const [orientation,frame] of Object.entries(bake.frames)) {
    const camera=frame.camera;
    const inFrame = p=>Math.abs(p.positionCm[0]-camera.centerCm[0])<=camera.orthoWidthCm/2 && Math.abs(p.positionCm[1]-camera.centerCm[1])<=camera.orthoHeightCm/2;
    frames[`${prefix}-${orientation}`]={ camera, widthMeters:camera.orthoWidthCm/100,heightMeters:camera.orthoHeightCm/100,
      cameraHeightMeters:(camera.centerCm[2]-floorReferenceCm)/100,
      groups:Object.fromEntries(['branchingcolonies','massivecoral','plates'].map(key=>[key,measure(source.placements.filter(p=>component.get(p.componentKey).tags.includes(key)&&inFrame(p)))])) };
  }
}
const recommendations = {};
for(const [cardId,group,scope] of [
  ['staghorn-coral','branchingcolonies','Saved Pocillopora branching-colony growth form; not an exact Acropora species model'],
  ['brain-coral','massivecoral','Saved Porites massive-colony growth form; not an exact brain-coral species model'],
]) {
  const d=groups[group].intrinsicHorizontalSpanCm.median/100,h=groups[group].worldHeightCm.median/100;
  recommendations[cardId]={sourceGroup:group,mappingScope:scope,targetDiameterMeters:d,referenceHeightMeters:h,
    stageScaleMultipliers:[.9,1,1.1],stageDiameterMeters:[d*.9,d,d*1.1],stageReferenceHeightMeters:[h*.9,h,h*1.1],
    rule:'Normalize GLB horizontal bounding span, then apply these physical metres uniformly. Preserve model proportions; source height is a reference, not permission to stretch a different species. No additional random scale outside the ±10% stage envelope.'};
}
const result={sourceMap:source.sourceMap,sourceAssetsSaved:false,sourceCalibrationSha256:createHash('sha256').update(sourceBytes).digest('hex'),
  sourcePlacementCount:source.placements.length,floorReferenceCm,
  floorReference:{method:'Median of all original source Sand_Grooves vertex world heights from the complete unreduced Unreal GLB export',meshes:groundMeshes,vertexCount:ground.length,rangeCm:stats(ground),sourceExportSha256:createHash('sha256').update(glb).digest('hex')},
  coordinates:{units:'metres',formula:'clientX=(UE_X-centerX)/100; clientY=(UE_Z-floorReferenceCm)/100; clientZ=(UE_Y-centerY)/100',screenRightUnreal:[1,0,0],screenUpUnreal:[0,-1,0],screenDownClient:[0,0,1],note:'This is the requested top-down presentation mapping. Do not reuse the earlier UE_Y -> negative client_Z conversion for light or placement vectors.'},
  sunlight:{actor:light.actor,locationCm:light.locationCm,propagationDirectionWorld:light.propagationDirectionWorld,surfaceToLightDirectionWorld:light.surfaceToLightDirectionWorld,lightRightWorld:light.lightRightWorld,lightUpWorld:light.lightUpWorld,properties:light.properties,propagationDirectionClient:mapDirection(light.propagationDirectionWorld),surfaceToLightDirectionClient:mapDirection(light.surfaceToLightDirectionWorld),shadowTravelScreen:'upper-left',threePlacement:'light.position = light.target.position + surfaceToLightDirectionClient * chosenDistance'},
  sourceCoralGroups:groups,cardRecommendations:recommendations,frames,
  fog:{source:source.fog,water:source.water,postProcessVolumes:source.postProcessVolumes.map(({actor,enabled,weight,blendables})=>({actor,enabled,weight,blendables})),
    nearFadeInterpretation:'UE scales each volumetric integration slice by saturate(accumulatedDepth/2000cm). This is not a hard 20m cutoff. At the ~13.8m camera-to-sand distance, endpoint weight is ~0.69 and the mean slice weight is substantially lower.',
    suggestedClientCalibration:{waterLevelMeters:-floorReferenceCm/100,referenceCameraHeightMeters:(-300-floorReferenceCm)/100,physicalUnit:'metres',useHeightMask:true,
      note:'Apply fog by camera-to-surface path and height below the waterline, not image vignette or fixed RGB tint. A shorter near-fade is an intentional presentation adjustment, not the saved Unreal setting.'}},
  boundsMethod:source.method,diameterMethod:'Use intrinsic horizontal span to avoid 20–35% AABB inflation from rotated rectangular source bounds; world AABB distributions are included for auditing.'};
await writeFile('public/models/reef/moorea-calibration.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({floorReferenceCm,coral:recommendations,sunlight:result.sunlight.surfaceToLightDirectionClient},null,2));
