import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createReefCameraNet,createReefNetContactSampler} from './livingReefCameraNet.mjs';
import {makeAtmosphereUniforms} from './livingReefAtmosphere.mjs';
import {REEF_SUN_TO_LIGHT} from './livingReefCalibration.mjs';

function setup(){
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(102.6803834918,.8,.1,300);
  camera.position.set(4.3243686088,.4431388853,-3.8115029849);
  camera.up.set(-.1758948916,.9552778378,-.2377083079);
  camera.lookAt(camera.position.clone().add(new THREE.Vector3(.5682210498,.295709746,.767906625)));
  camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  const atmosphereUniforms=makeAtmosphereUniforms(THREE);
  const effect=createReefCameraNet({THREE,scene,atmosphereUniforms});
  assert.equal(effect.configure({camera,heightAt:(x,z)=>.2+.025*Math.sin(x*7)+.018*Math.cos(z*5)}),true);
  return {scene,camera,effect,atmosphereUniforms};
}
const theme={id:'fishing-nets',nets:true,current:.16};

test('both nets enter above the captured view, descend under world gravity and settle in front of the lens',()=>{
  const {camera,effect}=setup();
  effect.update({theme,clock:1,moving:true});
  const starts=[];
  for(let i=0;i<2;i++)for(let u=0;u<=1;u+=.25)for(let v=0;v<=1;v+=.25){
    const p=effect.samplePoint(i,u,v);starts.push([i,u,v,p.y]);
    assert.ok(p.clone().project(camera).y>1.10,'Entry must originate above the visible top edge');
  }
  effect.update({theme,clock:7,moving:true});
  for(const [i,u,v,y]of starts)assert.ok(effect.samplePoint(i,u,v).y<y,'Each point sinks in world Y');
  effect.update({theme,clock:18,moving:true});
  const forward=new THREE.Vector3();camera.getWorldDirection(forward);
  for(const [i,u,v]of starts){
    const p=effect.samplePoint(i,u,v),depth=p.clone().sub(camera.position).dot(forward);
    assert.ok(depth>.25,'No net point crosses the near plane or lens');
    assert.ok(p.y<camera.position.y&&p.y>camera.position.y-.32,'Resting net lies on the foreground contact plane');
  }
  assert.equal(effect.activeNets,2);assert.equal(effect.drawCalls,2);effect.dispose();
});

test('pause, resume, reduced motion, condition removal and reset remain deterministic',()=>{
  const {effect}=setup();
  effect.update({theme,clock:10,moving:true});effect.update({theme,clock:13,moving:true});
  const before=effect.samplePoint(0,.5,.5).toArray();
  effect.update({theme,clock:99,moving:false});assert.deepEqual(effect.samplePoint(0,.5,.5).toArray(),before);
  effect.update({theme,clock:100,moving:true});assert.deepEqual(effect.samplePoint(0,.5,.5).toArray(),before);
  effect.update({theme,clock:101,moving:true});assert.notDeepEqual(effect.samplePoint(0,.5,.5).toArray(),before);
  effect.update({theme,clock:102,moving:true,reducedMotion:true});const still=effect.samplePoint(0,.5,.5).toArray();
  effect.update({theme,clock:300,moving:true,reducedMotion:true});assert.deepEqual(effect.samplePoint(0,.5,.5).toArray(),still);
  effect.visible=false;assert.equal(effect.drawCalls,0);effect.visible=true;assert.equal(effect.drawCalls,2);
  effect.update({theme:{id:'clear-water'},clock:301,moving:true});assert.equal(effect.activeNets,0);
  effect.update({theme,clock:302,moving:false});assert.ok(effect.samplePoint(0,.5,.5).y<.4432,'Paused activation is immediately settled');
  effect.update({theme:{...theme,id:'red-tide'},clock:303,moving:true});assert.equal(effect.visible,false);
  effect.reset();effect.update({theme,clock:400,moving:true});assert.ok(effect.samplePoint(0,.5,.5).y>5);
  effect.dispose();
});

test('contact is sampled only on configuration; animated geometry stays fixed and draw budget is bounded',()=>{
  const {scene,camera,effect,atmosphereUniforms}=setup();let calls=0;
  effect.configure({camera,heightAt:()=>{calls++;return .2;}});const initialCalls=calls;
  const meshes=[];scene.traverse(o=>{if(o.isMesh)meshes.push(o);});assert.equal(meshes.length,2);
  const versions=meshes.map(m=>m.geometry.attributes.netRest.version);
  let triangles=0;
  for(const m of meshes){
    assert.equal(m.castShadow,false);assert.equal(m.receiveShadow,false);
    assert.equal(m.material.uniforms.reefFogDensity,atmosphereUniforms.reefFogDensity);
    assert.deepEqual(m.material.uniforms.netSunToLight.value.toArray(),REEF_SUN_TO_LIGHT);
    assert.equal(m.material.uniforms.netContactClearance.value,.001);
    assert.equal(m.material.uniforms.netKnotRadius.value,.0055);
    assert.equal(m.material.forceSinglePass,true);assert.equal(m.material.depthWrite,false);
    triangles+=(m.geometry.index?.count??m.geometry.attributes.position.count)/3*(m.isInstancedMesh?m.count:1);
    for(const value of m.geometry.attributes.netRest.array)assert.ok(Number.isFinite(value));
    for(let i=0;i<m.geometry.attributes.netRest.count;i++)assert.ok(Math.abs(m.geometry.attributes.netRest.getY(i)-.2)<1e-7,'Vertex buffers retain the actual terrain contact, without a blanket lift');
  }
  assert.ok(triangles<30000,`Two nets unexpectedly use ${triangles} triangles`);
  effect.update({theme,clock:1,moving:true});effect.update({theme,clock:20,moving:true});
  assert.equal(calls,initialCalls);assert.deepEqual(meshes.map(m=>m.geometry.attributes.netRest.version),versions);
  const point=effect.samplePoint(0,.5,.5);assert.ok(point.y>=.2027&&point.y<=.2047);
  assert.ok(Math.abs(effect.samplePoint(0,0,0).y-.2-.0027-.001)<1e-9,'CPU sample represents a thin cord with 1mm underside clearance');
  assert.deepEqual([...new Set(scene.getObjectByName('CameraNetCords').geometry.attributes.netRadius.array)].map(n=>Number(n.toFixed(4))).sort(),[.0027,.006,.007,.009]);
  effect.dispose();
});

test('configuration respects a rotated camera frame and all owned resources release once',()=>{
  const {scene,camera,effect}=setup();camera.rotateY(.35);camera.updateMatrixWorld(true);
  assert.equal(effect.configure({camera,heightAt:()=>.2}),true);assert.equal(effect.configure({camera:new THREE.OrthographicCamera()}),false);
  const resources=new Set();scene.traverse(o=>{if(o.geometry)resources.add(o.geometry);if(o.material)resources.add(o.material);if(o.isInstancedMesh)resources.add(o);});
  const counts=new Map();for(const r of resources){counts.set(r,0);r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));}
  effect.dispose();effect.dispose();effect.update({theme,clock:50,moving:true});assert.equal(effect.configure({camera}),false);
  assert.equal(effect.visible,false);assert.equal(scene.children.length,0);for(const n of counts.values())assert.equal(n,1);
});

test('contact grids decode exact axes and refuse mismatched origins or invented extrapolation',()=>{
  const raw=Buffer.alloc(8);[0,21845,43690,65535].forEach((v,i)=>raw.writeUInt16LE(v,i*2));
  const grid={version:1,coordinateSystem:'three-y-up-meters',sceneOriginUnrealCm:[100,200,300],
    encoding:'uint16-le-base64',rowOrder:'increasing-world-z',width:2,height:2,minX:0,maxX:2,minZ:0,maxZ:2,
    minHeightMeters:.1,maxHeightMeters:.4,data:raw.toString('base64')};
  const sample=createReefNetContactSampler(grid,[100,200,300]);
  assert.ok(Math.abs(sample(0,0)-.1)<1e-7);assert.ok(Math.abs(sample(2,0)-.2)<1e-7);
  assert.ok(Math.abs(sample(0,2)-.3)<1e-7);assert.ok(Math.abs(sample(1,1)-.25)<1e-7);
  assert.ok(Number.isNaN(sample(-.01,1)));assert.ok(Number.isNaN(sample(1,2.01)));
  assert.throws(()=>createReefNetContactSampler(grid,[101,200,300]),/origin/);
  assert.throws(()=>createReefNetContactSampler({...grid,data:''}),/length/);
  const measured=createReefNetContactSampler({...grid,correctionRadiusMeters:.0035,corrections:[[1,1,.275,.2,1,-.3]]});
  assert.ok(Math.abs(measured(1,1)-.275)<1e-10);
  assert.ok(Math.abs(measured(1.001,1)-.2748)<1e-10,'Sharp-edge contact retains its measured source triangle normal');
  assert.ok(Math.abs(measured(1.02,1)-sample(1.02,1))<1e-10,'Corrections stay local to measured rope contacts');
});

test('nets wait for real contact data and resting cords do not slide across terrain',()=>{
  const {camera,effect}=setup();
  assert.equal(effect.configure({camera}),false);
  effect.update({theme,clock:1,moving:true});assert.equal(effect.visible,false);
  const ground=(x,z)=>.15+.06*Math.sin(x*4)*Math.cos(z*3);
  assert.equal(effect.configure({camera,heightAt:ground}),true);
  effect.update({theme,clock:20,moving:true});const p=effect.samplePoint(0,.35,.7);
  assert.ok(Math.abs(p.y-ground(p.x,p.z)-.0037)<=.00101);
  effect.update({theme,clock:28,moving:true});const q=effect.samplePoint(0,.35,.7);
  assert.equal(q.x,p.x);assert.equal(q.z,p.z);assert.ok(Math.abs(q.y-p.y)<=.002);
  assert.equal(effect.configure({camera,heightAt:()=>NaN}),false);assert.equal(effect.visible,false);
  effect.dispose();
});
