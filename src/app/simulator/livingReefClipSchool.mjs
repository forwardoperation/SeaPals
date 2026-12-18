// Sample one glTF rig at load time. Every member of its school then blends
// adjacent poses on the GPU, sharing one mesh and material for the whole flock.
export function bakeSchoolClip(T, model, mesh, mixer, duration, frames = 12) {
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  geometry.deleteAttribute('skinIndex');
  geometry.deleteAttribute('skinWeight');
  const point = new T.Vector3();
  const positions = [], normals = [];
  const scratch = geometry.clone();
  const oldTime = mixer.time;
  for (let frame = 0; frame < frames; frame++) {
    mixer.setTime(duration * frame / frames);
    model.updateMatrixWorld(true);
    mesh.skeleton.update();
    const pose = geometry.attributes.position.clone();
    for (let i = 0; i < pose.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      pose.setXYZ(i, point.x, point.y, point.z);
    }
    scratch.setAttribute('position', pose);
    scratch.computeVertexNormals();
    normals.push(scratch.attributes.normal.clone());
    positions.push(pose);
  }
  scratch.dispose();
  mixer.setTime(oldTime);
  model.updateMatrixWorld(true);
  mesh.skeleton.update();
  geometry.morphAttributes.position = positions;
  geometry.morphAttributes.normal = normals;
  geometry.morphTargetsRelative = false;
  return geometry;
}

// Allocate the entire morph texture before the first density change. Three
// allocates according to the active count on the first setMorphAt call.
export function bindSchoolClip(part) {
  const frames = part.geometry.morphAttributes.position.length;
  const weights = new Float32Array(frames);
  const proxy = {morphTargetInfluences: weights};
  const count = part.count;
  part.count = part.instanceMatrix.count;
  part.setMorphAt(0, proxy);
  part.count = count;
  part.frustumCulled = false;
  return (i, phase) => {
    const tick = phase / (2 * Math.PI) * frames;
    const left = Math.floor(tick), fraction = tick - left;
    weights.fill(0);
    weights[left % frames] = 1 - fraction;
    weights[(left + 1) % frames] = fraction;
    part.setMorphAt(i, proxy);
  };
}
