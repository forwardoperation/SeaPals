const MODES = new Set(['top-down', 'surface', 'platform']);
const positive = value => Number.isFinite(value) && value > 0;

export function validatePlatformCalibration(metadata) {
  if (metadata?.version !== 1 || metadata.coordinateSystem !== 'three-y-up-meters') {
    throw new TypeError('Platform calibration requires version1 and three-y-up-meters coordinates');
  }
  const vector = (value, name) => {
    if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) throw new TypeError(`Platform ${name} must contain three finite numbers`);
    return value.slice();
  };
  const camera = metadata.camera ?? {};
  const position = vector(camera.position, 'camera position'),forward = vector(camera.forward, 'camera forward'),up = vector(camera.up, 'camera up');
  const norm = value => Math.hypot(...value);
  const forwardLength=norm(forward),upLength=norm(up);
  if(forwardLength<1e-8||upLength<1e-8)throw new RangeError('Platform camera directions cannot be zero');
  for(let i=0;i<3;i++){forward[i]/=forwardLength;up[i]/=upLength;}
  if(Math.abs(forward.reduce((sum,value,i)=>sum+value*up[i],0))>.001)throw new RangeError('Platform camera forward and up must be perpendicular');
  const near=camera.near??.15,far=camera.far??300;
  if(!positive(metadata.width)||!positive(metadata.height)||!positive(camera.verticalFovDeg)||camera.verticalFovDeg>=179||!positive(near)||!positive(far)||far<=near){
    throw new RangeError('Platform image size, vertical FOV and clipping distances are invalid');
  }
  const sceneOriginUnrealCm=metadata.sceneOriginUnrealCm===undefined?undefined:vector(metadata.sceneOriginUnrealCm,'scene origin');
  return {version:1,coordinateSystem:'three-y-up-meters',width:metadata.width,height:metadata.height,
    ...(sceneOriginUnrealCm?{sceneOriginUnrealCm}:{}),camera:{position,forward,up,verticalFovDeg:camera.verticalFovDeg,near,far}};
}

/**
 * Two presentation cameras over the same world. Switching does not move any
 * creatures or alter the calibrated top-down world dimensions.
 */
export function createReefCameras({ THREE: T }) {
  const topDown = new T.OrthographicCamera(-16, 16, 24, -24, .1, 100);
  topDown.position.set(0, 50, 0);
  topDown.up.set(0, 0, -1);
  topDown.lookAt(0, 0, 0);
  topDown.updateMatrixWorld(true);

  const surface = new T.PerspectiveCamera(76, 2 / 3, .15, 120);
  surface.position.set(0, 2.4, 0);
  surface.up.set(0, 0, -1);
  surface.lookAt(0, 30, -6);
  surface.updateMatrixWorld(true);

  const platform = new T.PerspectiveCamera(76, 1, .15, 300);
  let platformCalibration=null,viewportAspect=2/3;
  function updatePlatformProjection(){
    if(!platformCalibration)return;
    const {width,height}=platformCalibration;
    const sourceAspect=width/height;
    const cropWidth=sourceAspect>viewportAspect?height*viewportAspect:width;
    const cropHeight=sourceAspect>viewportAspect?height:width/viewportAspect;
    platform.setViewOffset(width,height,(width-cropWidth)/2,(height-cropHeight)/2,cropWidth,cropHeight);
    platform.updateProjectionMatrix();platform.updateMatrixWorld(true);
  }

  let mode = 'top-down', viewportHeight = 0;
  const origin = new T.Vector3(), direction = new T.Vector3(), viewPoint = new T.Vector3();
  const corners = Array.from({length: 4}, () => new T.Vector3());
  const ndcCorners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const cameraFor = next => {
    if(next==='platform'){
      if(!platformCalibration)throw new Error('Platform camera requires a valid calibration');
      return platform;
    }
    return next === 'surface' ? surface : topDown;
  };

  function validateMode(next) {
    if (!MODES.has(next)) throw new RangeError(`Unknown reef camera mode: ${next}`);
    return next;
  }

  return {
    topDown,
    surface,
    platform,
    get hasPlatformCalibration(){return !!platformCalibration;},
    get current() { return cameraFor(mode); },
    get mode() { return mode; },
    setMode(next) {
      validateMode(next);const camera = cameraFor(next);mode=next;camera.updateMatrixWorld(true);
      return camera;
    },
    setPlatformCalibration(metadata){
      if(metadata===null){platformCalibration=null;if(mode==='platform')mode='top-down';return null;}
      const next=validatePlatformCalibration(metadata);
      platformCalibration=next;
      platform.position.fromArray(next.camera.position);platform.up.fromArray(next.camera.up);
      platform.lookAt(new T.Vector3().fromArray(next.camera.position).add(new T.Vector3().fromArray(next.camera.forward)));
      platform.fov=next.camera.verticalFovDeg;platform.near=next.camera.near;platform.far=next.camera.far;
      updatePlatformProjection();return platform;
    },
    resize({ worldWidth, worldDepth, aspect = worldWidth / worldDepth, viewportHeight: height } = {}) {
      if (!positive(worldWidth) || !positive(worldDepth) || !positive(aspect)) {
        throw new RangeError('Reef camera dimensions and aspect must be positive and finite');
      }
      topDown.left = -worldWidth / 2; topDown.right = worldWidth / 2;
      topDown.top = worldDepth / 2; topDown.bottom = -worldDepth / 2;
      topDown.updateProjectionMatrix();
      surface.aspect = aspect; surface.updateProjectionMatrix();
      viewportAspect=aspect;updatePlatformProjection();
      if (positive(height)) viewportHeight = height;
      topDown.updateMatrixWorld(true); surface.updateMatrixWorld(true);
    },

    /** Camera-facing plane, valid even when a low camera straddles the horizon. */
    frustumAtViewDepth(distance, requestedMode = mode, rect = {left:-1,right:1,bottom:-1,top:1}) {
      validateMode(requestedMode);const camera=cameraFor(requestedMode);camera.updateMatrixWorld(true);
      if(!Number.isFinite(distance)||distance<camera.near||distance>camera.far)return null;
      const values=[rect.left,rect.right,rect.bottom,rect.top];
      if(!values.every(Number.isFinite)||rect.left>=rect.right||rect.bottom>=rect.top||values.some(value=>Math.abs(value)>1))throw new RangeError('View rectangle must be ordered and inside normalized device coordinates');
      const forward=new T.Vector3();camera.getWorldDirection(forward);
      const points=[[rect.left,rect.bottom],[rect.right,rect.bottom],[rect.right,rect.top],[rect.left,rect.top]].map(([x,y])=>{
        const point=new T.Vector3(x,y,0).unproject(camera);
        const currentDepth=point.clone().sub(camera.position).dot(forward);
        return camera.isPerspectiveCamera?point.sub(camera.position).multiplyScalar(distance/currentDepth).add(camera.position):point.addScaledVector(forward,distance-currentDepth);
      });
      const center=points.reduce((sum,point)=>sum.add(point),new T.Vector3()).multiplyScalar(.25);
      return {center:center.toArray(),corners:points.map(point=>point.toArray()),width:points[0].distanceTo(points[1]),height:points[0].distanceTo(points[3]),forward:forward.toArray()};
    },

    /**
     * An inscribed X/Z box at the given world Y. The perspective intersection
     * is a trapezoid: using its widest AABB would put guides outside the view
     * near its narrow edge. This uses the smaller edge width instead. Applying
     * a .75 inset is a useful school-guide region; steer toward it continuously.
     * Null means the plane is behind the camera or outside near/far coverage.
     */
    frustumAtHeight(y, requestedMode = mode) {
      validateMode(requestedMode);
      if (!Number.isFinite(y)) return null;
      const camera = cameraFor(requestedMode); camera.updateMatrixWorld(true);
      for (let i = 0; i < 4; i++) {
        const [x, z] = ndcCorners[i];
        if (camera.isPerspectiveCamera) {
          origin.copy(camera.position);
          direction.set(x, z, .5).unproject(camera).sub(origin).normalize();
        } else {
          origin.set(x, z, -1).unproject(camera);
          camera.getWorldDirection(direction);
        }
        if (Math.abs(direction.y) < 1e-8) return null;
        const distance = (y - origin.y) / direction.y;
        if (!(distance >= 0) || !Number.isFinite(distance)) return null;
        corners[i].copy(origin).addScaledVector(direction, distance);
        viewPoint.copy(corners[i]).applyMatrix4(camera.matrixWorldInverse);
        const cameraDepth = -viewPoint.z;
        if (cameraDepth < camera.near - 1e-6 || cameraDepth > camera.far + 1e-6) return null;
      }
      const minX = Math.min(...corners.map(point => point.x));
      const maxX = Math.max(...corners.map(point => point.x));
      const minZ = Math.min(...corners.map(point => point.z));
      const maxZ = Math.max(...corners.map(point => point.z));
      const width = Math.min(Math.abs(corners[1].x - corners[0].x), Math.abs(corners[2].x - corners[3].x));
      return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, width, depth: maxZ - minZ };
    },

    /**
     * Conservative sphere diameter in CSS pixels for model LOD selection.
     * Pass the object's actual world centre, not an unpositioned new Group.
     * Infinity means the sphere crosses the near plane: retain full detail.
     * Entirely clipped/behind-camera spheres return zero.
     */
    projectedPixels(worldPoint, diameter, height = viewportHeight) {
      if (!worldPoint || !positive(diameter) || !positive(height)) return 0;
      const camera = cameraFor(mode); camera.updateMatrixWorld(true);
      viewPoint.copy(worldPoint).applyMatrix4(camera.matrixWorldInverse);
      if (![viewPoint.x, viewPoint.y, viewPoint.z].every(Number.isFinite)) return 0;
      const depth = -viewPoint.z, radius = diameter / 2;
      if (depth + radius <= camera.near || depth - radius >= camera.far) return 0;
      if (camera.isOrthographicCamera) {
        return diameter * height * camera.zoom / (camera.top - camera.bottom);
      }
      if (depth - radius <= camera.near) return Infinity;
      // Tangents from the eye to the bounding sphere give a conservative span
      // even off-axis or close to the lens. The usual diameter/depth estimate
      // underestimates large animals at those positions.
      const denominator = depth * depth - radius * radius;
      const span = offset => 2 * radius * Math.sqrt(Math.max(0, depth * depth + offset * offset - radius * radius)) / denominator;
      const slopeSpan = Math.max(span(viewPoint.x), span(viewPoint.y));
      return height * camera.projectionMatrix.elements[5] * slopeSpan / 2;
    },
  };
}
