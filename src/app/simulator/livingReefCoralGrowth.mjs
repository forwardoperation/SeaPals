import {Box3,Matrix4,Vector3} from 'three';
import {coralDimensions} from './livingReefCalibration.mjs';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const ease=value=>value*value*value*(value*(value*6-15)+10);
const copy=({diameter,height})=>({diameter:Math.max(0,diameter),height:Math.max(0,height)});

/** Reserve the full Stage 2 crown plus the non-stacking habitat bonus before
 * the first colony grows. Distinct authored stage meshes can have different
 * proportions, so keep the largest width and height across all variants.
 */
export function maximumCoralGrowth(form, authoredVariants = []) {
  const dimensions=(authoredVariants.length?authoredVariants:[null])
    .map(source=>coralDimensions(form,2,source,true));
  return {diameter:Math.max(...dimensions.map(d=>d.diameter)),height:Math.max(...dimensions.map(d=>d.height))};
}

/** One uniform fit for every stage in a permanent slot. Never enlarge a
 * calibrated coral or recompute its scale from currently occupied neighbours.
 */
export function fitCoralGrowth(dimensions, maximum, limits = {}) {
  const ratio=(limit,value)=>Number.isFinite(limit)&&limit>=0&&value>0?limit/value:1;
  const scale=Math.max(0,Math.min(1,ratio(limits.diameter,maximum.diameter),ratio(limits.height,maximum.height)));
  return {diameter:dimensions.diameter*scale,height:dimensions.height*scale};
}

/** Measure the actual surface, including authored child rotations/pivots.
 * Bounding-box corners can sit below a rotated mesh's lowest vertex, leaving a
 * gap. This runs only when a model/LOD arrives, never during the render loop.
 */
export function measureCoralBase(visual) {
  const savedScale=visual.scale.clone();
  visual.scale.setScalar(1);
  visual.updateWorldMatrix(true,true);
  const inverse=new Matrix4().copy(visual.matrixWorld).invert();
  const box=new Box3(),point=new Vector3(),transform=new Matrix4();
  visual.traverse(mesh=>{
    if(!mesh.isMesh||!mesh.geometry?.attributes.position)return;
    if(mesh.isSkinnedMesh)mesh.skeleton.update();
    transform.multiplyMatrices(inverse,mesh.matrixWorld);
    for(let i=0;i<mesh.geometry.attributes.position.count;i++){
      mesh.getVertexPosition(i,point).applyMatrix4(transform);
      box.expandByPoint(point);
    }
  });
  visual.scale.copy(savedScale);visual.updateWorldMatrix(true,true);
  // Production deliberately uses an empty Group while an owned model loads.
  if(box.isEmpty())return {diameter:1,height:1,minY:0};
  const size=box.getSize(point);
  return {diameter:Math.max(size.x,size.z,.001),height:Math.max(size.y,.001),minY:box.min.y};
}

/** Growth changes size around the source base, never the ground anchor. */
export function coralGrowthTransform(dimensions,base) {
  const x=dimensions.diameter/base.diameter,y=dimensions.height/base.height;
  return {scaleX:x,scaleY:y,scaleZ:x,offsetY:-base.minY*y};
}

/** Absolute scene-clock sampling keeps growth deterministic and pause-safe.
 * Stage changes start from the currently displayed size. Finishing for reduced
 * motion persists, so enabling animation cannot rewind an established colony.
 */
export function createCoralGrowth({dimensions,clock=0,seed=.5}) {
  const entranceSeconds=2.1+clamp(Number(seed)||0,0,1);
  let from={diameter:0,height:0},target=copy(dimensions),start=clock,duration=entranceSeconds;
  function sample(time,{immediate=false}={}) {
    if(immediate){from=copy(target);duration=0;start=time;}
    const progress=duration?clamp(((Number.isFinite(time)?time:start)-start)/duration,0,1):1;
    const t=ease(progress);
    return {diameter:from.diameter+(target.diameter-from.diameter)*t,
      height:from.height+(target.height-from.height)*t,progress};
  }
  return {
    sample,
    setTarget(dimensions,time) {
      const next=copy(dimensions);
      if(next.diameter===target.diameter&&next.height===target.height)return false;
      from=sample(time);target=next;start=time;duration=.9;return true;
    },
    restart(time){from={diameter:0,height:0};start=time;duration=entranceSeconds;},
  };
}
