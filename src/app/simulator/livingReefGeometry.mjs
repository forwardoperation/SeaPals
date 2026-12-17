import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { reefHash } from "./livingReefState.mjs";
import { installSchoolSwim, sampleSchoolSpine, schoolSwimProfile } from "./livingReefSwim.mjs";

const ease=(low,high,value)=>{const t=Math.max(0,Math.min(1,(value-low)/(high-low)));return t*t*(3-2*t);};

/** Conservative fin regions for normalized static Tripo fish. Procedural
 * geometry below supplies authored masks instead of guessing from its shape. */
export function annotateSchoolGeometry(geometry,{bodyLength=2,profile='tang',force=false}={}) {
  schoolSwimProfile(profile);
  if(!(bodyLength>0)||!Number.isFinite(bodyLength))throw new Error('School geometry bodyLength must be positive');
  if(geometry.hasAttribute('reefFin')&&!force)return geometry;
  const position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal'),values=new Float32Array(position.count*4);
  const deepBody=['tang','damselfish','butterflyfish'].includes(profile);
  const streamlined=['herring','barracuda','wrasse','grunt'].includes(profile);
  for(let i=0;i<position.count;i++) {
    const p=position.getZ(i)/bodyLength+.5,x=Math.abs(position.getX(i))/bodyLength,y=position.getY(i)/bodyLength;
    // On a streamlined herring, a lateral body surface is not a pectoral fin.
    // Require an outward, near-horizontal fin normal in its ventral gill band.
    const herringFin=streamlined&&normal?ease(.55,.90,Math.abs(normal.getY(i)))*ease(.035,.075,x)*ease(.24,.32,p)*(1-ease(.52,.62,p))*(1-ease(.01,.055,y))*(1-ease(.10,.16,Math.abs(y))):0;
    const pectoral=deepBody?ease(.085,.13,x)*ease(.24,.34,p)*(1-ease(.60,.70,p))*(1-ease(.10,.17,Math.abs(y))):
      profile==='boxfish'?ease(.155,.205,x)*ease(.30,.41,p)*(1-ease(.58,.64,p))*(1-ease(.08,.135,Math.abs(y))):herringFin;
    const caudal=ease(.74,.84,p);
    const median=deepBody?Math.sign(y)*ease(.17,.27,Math.abs(y))*ease(.23,.36,p)*(1-ease(.70,.82,p)):
      profile==='boxfish'?Math.sign(y)*ease(.10,.16,Math.abs(y))*ease(.58,.68,p)*(1-ease(.76,.82,p)):
      streamlined?Math.sign(y)*ease(.095,.17,Math.abs(y))*ease(.36,.45,p)*(1-ease(.68,.78,p)):0;
    values.set([pectoral,caudal,median,0],i*4);
  }
  geometry.setAttribute('reefFin',new T.Float32BufferAttribute(values,4));return geometry;
}

/** A streamlined body, an actual caudal fan, and separate flexible fin tips.
 * Both alternatives remain one instanced draw; the krill form has swimmerets. */
export function createSchoolFishGeometry({bodyLength=.45,profile='baitfish'}={}) {
  schoolSwimProfile(profile);
  if(!(bodyLength>0)||!Number.isFinite(bodyLength))throw new Error('School geometry bodyLength must be positive');
  const parts=[],krill=profile==='krill';
  const body=new T.SphereGeometry(1,8,6);
  body.scale(krill?.075:.12,krill?.075:.095,.38);body.translate(0,0,-.09);body.scale(bodyLength,bodyLength,bodyLength);
  body.setAttribute('reefFin',new T.Float32BufferAttribute(new Float32Array(body.attributes.position.count*4),4));
  parts.push(body);
  function blade(points,masks) {
    const positions=[],uv=[],weights=[];
    // Separate vertices retain useful normals on both faces of each thin fin.
    for(const face of [[0,1,2],[0,2,3],[2,1,0],[3,2,0]])for(const i of face){positions.push(...points[i].map(v=>v*bodyLength));uv.push(i===1||i===2?1:0,i>=2?1:0);weights.push(...masks[i]);}
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setAttribute('reefFin',new T.Float32BufferAttribute(weights,4));geo.setIndex(Array.from({length:positions.length/3},(_,i)=>i));geo.computeVertexNormals();parts.push(geo);
  }
  const zero=[0,0,0,0];
  if(krill){
    for(let i=0;i<6;i++)for(const side of [-1,1]){
      const z=-.18+i*.072;
      blade([[side*.035,-.035,z],[side*.16,-.12,z+.045],[side*.115,-.10,z+.085],[side*.045,-.04,z+.035]],
        [zero,[0,0,0,1],[0,0,0,.8],zero]);
    }
    blade([[0,0,.27],[-.13,-.01,.49],[0,.012,.44],[.13,-.01,.49]],[zero,[0,1,0,0],[0,1,0,0],[0,1,0,0]]);
  }else{
    for(const side of [-1,1])blade([[side*.045,-.015,-.12],[side*.235,-.035,.06],[side*.16,-.025,.14],[side*.055,-.015,-.04]],
      [zero,[1,0,0,0],[.8,0,0,0],zero]);
    blade([[0,.06,-.12],[0,.22,.065],[0,.13,.20],[0,.055,.12]],[zero,[0,0,1,0],[0,0,.7,0],zero]);
    blade([[0,-.045,.02],[0,-.16,.14],[0,-.10,.25],[0,-.04,.16]],[zero,[0,0,-1,0],[0,0,-.7,0],zero]);
    // Two lobes meet at a narrow peduncle; unlike a cone, the fan reads as a
    // caudal fin when its stroke turns it toward the top-down camera.
    blade([[0,0,.27],[0,.18,.50],[0,.02,.43],[0,0,.34]],[zero,[0,1,0,0],[0,1,0,0],[0,.4,0,0]]);
    blade([[0,0,.27],[0,0,.34],[0,-.02,.43],[0,-.18,.50]],[zero,[0,.4,0,0],[0,1,0,0],[0,1,0,0]]);
  }
  const result=mergeGeometries(parts);parts.forEach(part=>part.dispose());result.computeBoundingBox();result.computeBoundingSphere();
  result.userData.reefSwimProfile=profile;result.userData.bodyLength=bodyLength;return result;
}

const palettes = ["#d89058", "#e5b975", "#a56c98", "#487f85", "#84b8a5", "#e9a28e"];
export function coralGeometry(form, seed = .5) {
  const parts = [];
  const add = (geo, x, y, z, sx, sy, sz, rotation = 0) => {
    geo.scale(sx, sy, sz); geo.rotateZ(rotation); geo.translate(x, y, z); parts.push(geo);
  };
  const r = i => reefHash(`${seed}:${i}`);
  if (form === "boulder") {
    add(new T.SphereGeometry(1, 16, 10), 0, .36, 0, 1, .75, .9);
    for (let i = 0; i < 32; i++) {
      const a = i * 2.4, d = Math.sqrt(r(i)) * .85;
      add(new T.SphereGeometry(1, 5, 4), Math.cos(a) * d, .5 + Math.sqrt(1 - d * d) * .52, Math.sin(a) * d, .15, .14, .15);
    }
  } else if (form === "plate") {
    for (let i = 0; i < 7; i++) add(new T.CylinderGeometry(1,.8,.09,14), Math.sin(i * 2.4) * .35, .15 + i * .14, Math.cos(i * 2.4) * .3, .8 - i * .065, 1, .62 - i * .035, (r(i) - .5) * .3);
  } else {
    const count = form === "pillar" ? 10 : form === "fan" ? 18 : 15;
    for (let i = 0; i < count; i++) {
      const a = i * 2.4, d = Math.sqrt(r(i)) * .7, h = .45 + r(i + 50) * 1.2;
      const x = Math.cos(a) * d, z = form === "fan" ? (r(i) - .5) * .12 : Math.sin(a) * d;
      const tilt = (r(i + 30) - .5) * .65;
      add(new T.CylinderGeometry(.045, .095, 1, 6), x, h / 2, z, 1, h, 1, tilt);
      add(new T.SphereGeometry(.075, 6, 4), x - Math.sin(tilt) * h / 2, h, z, 1, 1, 1);
      if (form !== "pillar") for (let j = 0; j < 2; j++) add(new T.CylinderGeometry(.025,.05,.5,5), x + (j ? .13 : -.13), h * .65, z, 1, 1, 1, j ? -.65 : .65);
    }
  }
  const geo = mergeGeometries(parts); parts.forEach(g => g.dispose());
  return geo;
}

export function makeCoral(form, seed, material) {
  const mesh = new T.Mesh(coralGeometry(form, seed), material ?? new T.MeshStandardMaterial({ color: palettes[Math.floor(seed * palettes.length) % palettes.length], roughness: .87 }));
  mesh.userData.baseColor = mesh.material.color.clone();
  return mesh;
}

const sphere = new T.SphereGeometry(1, 18, 12);
function ellipsoid(parent, material, scale, position) {
  const m = new T.Mesh(sphere.clone(), material); m.scale.set(...scale); m.position.set(...position); parent.add(m); return m;
}
function fin(parent, material, points) {
  const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(points.flat(), 3));
  geo.setIndex([0,1,2, 0,2,3]); geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material); parent.add(mesh); return mesh;
}

/** Lightweight placeholders until a species' authored model is present in the manifest. */
export function makeCreature(species, seed = .5) {
  const group = new T.Group();
  group.userData.species=species;group.userData.seed=seed;
  const color = species === "whale" ? "#426d83" : species === "shark" ? "#548587" : species === "ray" ? "#35536a" : species === "turtle" ? "#728f65" : species === "jelly" ? "#9ed9ed" : seed > .5 ? "#edc25c" : "#8cbcc5";
  const mat = new T.MeshStandardMaterial({ color, roughness: .5, side: T.DoubleSide, ...(species === "jelly" ? { transparent:true, opacity:.65, emissive:"#397dab", emissiveIntensity:.8 } : {}) });
  group.userData.material = mat;
  if (species === "jelly") {
    group.userData.bell=ellipsoid(group,mat,[.45,.22,.45],[0,0,0]);
    for(let i=0;i<6;i++) ellipsoid(group,mat,[.018,.018,.65],[Math.sin(i)*.25,-.1,.65]);
    return group;
  }
  if (species === "ray") {
    ellipsoid(group, mat, [.55,.12,.7],[0,0,0]);
    group.userData.pairedFins=[fin(group, mat, [[0,0,-.65],[1.6,-.05,.35],[.4,.03,.55],[0,0,.8]]),
      fin(group, mat, [[0,0,-.65],[-1.6,-.05,.35],[-.4,.03,.55],[0,0,.8]])];
    ellipsoid(group,mat,[.035,.025,1],[0,0,1.15]);
    return group;
  }
  const whale = species === "whale", shark = species === "shark", turtle = species === "turtle";
  if(!whale&&!shark&&!turtle){
    const geometry=createSchoolFishGeometry({bodyLength:2}),mesh=new T.Mesh(geometry,mat);group.add(mesh);
    group.userData.swimController=installSchoolSwim(mat,{bodyLength:2});return group;
  }
  ellipsoid(group,mat,[whale ? .43 : turtle ? .5 : .23,whale ? .3 : .19, turtle ? .6 : 1],[0,0,0]);
  ellipsoid(group,mat,[whale ? .32 : .16,whale ? .2 : .14,.34],[0,-.01,-.79]);
  const tail = new T.Group(); tail.position.z = turtle ? .55 : .72; group.add(tail); group.userData.tail = tail;
  ellipsoid(tail,mat,[.11,.11,.49],[0,0,.15]);
  if (whale || turtle) {
    fin(tail,mat, [[0,0,.48],[.7,.02,.85],[.23,.04,.88],[0,0,.63]]);
    fin(tail,mat, [[0,0,.48],[-.7,.02,.85],[-.23,.04,.88],[0,0,.63]]);
  } else {
    fin(tail,mat, [[0,0,.38],[0,.48,.9],[0,.05,.7],[0,-.3,.88]]);
    fin(group,mat, [[0,0,-.15],[0,.5,.3],[0,.1,.55],[0,0,.45]]);
  }
  group.userData.pairedFins=[fin(group,mat, [[.12,0,-.35],[whale ? .85 : .6,-.05,.15],[.48,-.03,.4],[.1,0,.1]]),
    fin(group,mat, [[-.12,0,-.35],[whale ? -.85 : -.6,-.05,.15],[-.48,-.03,.4],[-.1,0,.1]])];
  if (whale) {
    const ridge = new T.MeshStandardMaterial({ color:"#89a3ac",roughness:.55 });
    for (let i=0;i<5;i++) ellipsoid(group,ridge,[.012,.008,.35],[(i-2)*.045,.285,-.26]);
  }
  if (shark) group.scale.set(.9,.9,1.15);
  return group;
}

/** Updates only an unrigged placeholder's local articulation. Its parent owns
 * travel/orientation. Use the motion pose's frozen swimTime when paused. */
export function updateFallbackCreature(group,pose={}) {
  const data=group.userData;if(data.authored)return;
  const species=data.species,effort=Math.max(0,Math.min(1,Number.isFinite(pose.effort)?pose.effort:.5)),turn=Math.max(-.5,Math.min(.5,Number(pose.steering)||0));
  const rate=species==='whale'?.31:species==='ray'?.62:species==='turtle'?.68:species==='shark'?1.03:1.8;
  const phase=Number.isFinite(pose.phase)?pose.phase:(Number(pose.swimTime)||0)*Math.PI*2*rate+(data.seed??.5)*Math.PI*2;
  if(data.swimController)data.swimController.uniforms.reefSwimSingle.value=[phase,effort,data.seed??.5,turn];
  if(data.tail){
    const tail=sampleSchoolSpine(.85,{bodyLength:2,phase,effort,steering:turn});
    data.tail.rotation[species==='whale'?'x':'y']=species==='whale'?Math.sin(phase-1.1)*(.10+.16*effort):species==='turtle'?Math.sin(phase)*.035:tail.tailAngle;
  }
  data.pairedFins?.forEach((mesh,i)=>{
    const side=i?-1:1,a=phase+side*.25;
    mesh.rotation.z=species==='ray'?side*Math.sin(a)*(.12+.14*effort):species==='turtle'?side*Math.sin(a+.22*Math.sin(a))*.48:side*.025*Math.sin(a)+turn*.10;
    mesh.rotation.y=species==='turtle'?side*Math.cos(a-.6)*.20:side*.025*Math.cos(a-.45);
  });
  if(data.bell){const pulse=.5+.5*Math.sin(phase);data.bell.scale.set(.45*(1-.12*pulse),.22*(.92+.22*pulse),.45*(1-.12*pulse));}
}

export function disposeTree(tree) {
  const geometries = new Set(), materials = new Set(), textures = new Set(), skeletons = new Set();
  tree.traverse(obj => {
    if(obj.isInstancedMesh)obj.dispose();
    if(obj.geometry) geometries.add(obj.geometry);
    if(obj.isSkinnedMesh) skeletons.add(obj.skeleton);
    for(const m of [obj.material].flat().filter(Boolean)) { materials.add(m); for(const value of Object.values(m)) if(value?.isTexture) textures.add(value); }
  });
  geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose()); textures.forEach(t=>{t.dispose(); t.source?.data?.close?.();});
  skeletons.forEach(skeleton=>skeleton.dispose());
}
