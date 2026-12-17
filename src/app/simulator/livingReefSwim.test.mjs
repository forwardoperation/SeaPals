import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {installSchoolSwim,sampleSchoolSpine,SCHOOL_SWIM_PROFILES} from './livingReefSwim.mjs';
import {annotateSchoolGeometry,createSchoolFishGeometry,makeCreature,updateFallbackCreature,disposeTree} from './livingReefGeometry.mjs';

test('gaits hold the head and its tangent steady while the rear body carries a traveling wave',()=>{
  for(const profile of Object.keys(SCHOOL_SWIM_PROFILES))for(let phase=0;phase<Math.PI*2;phase+=.17){
    for(const z of [-1,-.8,-.6]){
      const pose=sampleSchoolSpine(z,{profile,phase,effort:1,steering:.2});
      assert.ok(pose.x===0);assert.ok(pose.slope===0);
    }
    const rear=sampleSchoolSpine(.7,{profile,phase,effort:1});
    assert.ok(Number.isFinite(rear.x)&&Number.isFinite(rear.slope)&&Number.isFinite(rear.tailAngle));
  }
  const peak=profile=>Math.max(...Array.from({length:128},(_,i)=>Math.abs(sampleSchoolSpine(.7,{profile,phase:i/128*Math.PI*2,effort:1}).x)));
  assert.ok(peak('baitfish')>peak('tang')*2,'Tang propulsion must not inherit the baitfish body wave');
  assert.ok(peak('tang')>peak('krill')*2,'Krill trunk remains mostly rigid');
  const first=sampleSchoolSpine(.1,{phase:1.1}),second=sampleSchoolSpine(.6,{phase:1.1});
  assert.notEqual(Math.sign(first.x),Math.sign(second.x),'A body wave travels down the spine instead of one rigid pendulum');
});

test('turn curvature leaves the posterior body behind the nose path and scales with effort',()=>{
  const z=.65,p=z/2+.5,phase=p*SCHOOL_SWIM_PROFILES.baitfish.waveNumber;
  // Positive right-handed Y yaw turns a -Z-forward nose toward -X; the
  // posterior stays toward +X, trailing the path the head has just left.
  const left=sampleSchoolSpine(z,{phase,steering:.2}),right=sampleSchoolSpine(z,{phase,steering:-.2});
  assert.ok(left.x>0);assert.ok(right.x<0);assert.ok(Math.abs(left.x+right.x)<1e-12);
  const step=.00001,before=sampleSchoolSpine(z-step,{phase,steering:.2}),after=sampleSchoolSpine(z+step,{phase,steering:.2});
  assert.ok(Math.abs((after.x-before.x)/(2*step)-left.slope)<1e-6,'Normal correction uses the same turning derivative');
  const low=sampleSchoolSpine(.8,{phase:0,effort:0}),high=sampleSchoolSpine(.8,{phase:0,effort:1});
  assert.ok(Math.abs(high.x)>Math.abs(low.x)*3);
  assert.deepEqual(high,sampleSchoolSpine(.8,{phase:0,effort:1}),'Frozen motion inputs produce an identical pose');
});

test('school geometry supplies bounded explicit fin masks and usable normals for both faces',()=>{
  for(const profile of ['baitfish','krill']){
    const geometry=createSchoolFishGeometry({bodyLength:.45,profile}),position=geometry.getAttribute('position'),fins=geometry.getAttribute('reefFin'),normal=geometry.getAttribute('normal');
    assert.equal(fins.count,position.count);assert.ok(geometry.index.count/3<=140);
    assert.ok(position.count<230,'Indexed body avoids repeating vertex deformation for every triangle');
    const types=new Set();
    for(let i=0;i<position.count;i++){
      for(let j=0;j<4;j++)assert.ok(Number.isFinite(fins.array[i*4+j]));
      assert.ok(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))>.95,'No cancelled normals on double-sided fins');
      if(fins.getX(i)>0)types.add('pectoral');if(fins.getY(i)>0)types.add('tail');if(fins.getW(i)>0)types.add('appendage');
      if(position.getZ(i)<-.45*.3)assert.deepEqual(Array.from(fins.array.slice(i*4,i*4+4)),[0,0,0,0]);
    }
    assert.ok(types.has('tail'));assert.ok(types.has(profile==='krill'?'appendage':'pectoral'));
    geometry.dispose();
  }
});

test('tang annotation isolates outer pectoral/median fins and leaves nose vertices unmarked',()=>{
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,-1,.25,0,-.10,0,.54,.10,0,0,.95],3));
  annotateSchoolGeometry(geometry,{bodyLength:2,profile:'tang'});
  const fins=geometry.getAttribute('reefFin');assert.deepEqual(Array.from(fins.array.slice(0,4)),[0,0,0,0]);
  assert.ok(fins.getX(1)>.8);assert.ok(fins.getZ(2)>.8);assert.equal(fins.getY(3),1);
  annotateSchoolGeometry(geometry,{bodyLength:2,profile:'tang'});assert.equal(geometry.getAttribute('reefFin'),fins);
  geometry.dispose();
});

test('herring fin annotation preserves native position, normal and UV buffers and rejects body-side normals',()=>{
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,-1,.15,-.08,-.2,.15,-.08,-.2,0,.36,.05,0,0,.95],3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute([0,0,-1,0,1,0,1,0,0,1,0,0,1,0,0],3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute([0,0,.2,.3,.4,.5,.6,.7,.8,.9],2));
  const original={position:geometry.attributes.position,normal:geometry.attributes.normal,uv:geometry.attributes.uv};
  annotateSchoolGeometry(geometry,{bodyLength:2,profile:'herring'});
  for(const key of Object.keys(original))assert.equal(geometry.attributes[key],original[key]);
  const fins=geometry.getAttribute('reefFin');assert.deepEqual(Array.from(fins.array.slice(0,4)),[0,0,0,0]);
  assert.ok(fins.getX(1)>.8,'Horizontal pectoral blade is eligible');assert.equal(fins.getX(2),0,'Same position with a body-side normal must not flap');
  assert.ok(fins.getZ(3)>.8);assert.equal(fins.getY(4),1);
  assert.ok(SCHOOL_SWIM_PROFILES.herring.pectoral<SCHOOL_SWIM_PROFILES.tang.pectoral/4);
  geometry.dispose();
});

test('swim hook composes with lighting, reuses clock, changes profiles without stacking, and restores on disposal',()=>{
  const material=new T.MeshStandardMaterial(),clock={value:2};
  const previous=shader=>{shader.uniforms.original={value:1};shader.vertexShader='// lighting hook\n'+shader.vertexShader;};
  material.onBeforeCompile=previous;material.customProgramCacheKey=()=> 'lighting-key';
  const controller=installSchoolSwim(material,{profile:'tang',uniforms:{reefSwimClock:clock}});
  assert.equal(controller.uniforms.reefSwimClock,clock);
  const same=installSchoolSwim(material,{profile:'krill',bodyLength:.45});assert.equal(same,controller);
  assert.equal(controller.uniforms.reefSwimLength.value,.45);assert.equal(controller.uniforms.reefSwimFins.value[0],0);assert.ok(controller.uniforms.reefSwimFins.value[3]>0);
  const profileValues=[controller.uniforms.reefSwimBody.value,controller.uniforms.reefSwimFins.value,controller.uniforms.reefSwimTail.value];
  controller.setProfile('krill');assert.equal(controller.uniforms.reefSwimBody.value,profileValues[0]);assert.equal(controller.uniforms.reefSwimFins.value,profileValues[1]);assert.equal(controller.uniforms.reefSwimTail.value,profileValues[2]);
  const shader={uniforms:{},vertexShader:'#include <beginnormal_vertex>\n#include <begin_vertex>'};material.onBeforeCompile(shader,null);
  assert.ok(shader.uniforms.original);assert.ok(shader.vertexShader.includes('// lighting hook'));
  assert.equal((shader.vertexShader.match(/void reefLocalStroke/g)??[]).length,1);
  assert.ok(shader.vertexShader.includes('n.z-=body.y*n.x;tangent.x+=body.y*tangent.z'));
  assert.ok(material.customProgramCacheKey().startsWith('lighting-key|'));
  controller.dispose();controller.dispose();assert.equal(material.onBeforeCompile,previous);assert.equal(material.customProgramCacheKey(),'lighting-key');
  material.dispose();
});

test('fallback articulation is species-specific, freezes with its pose, and never changes the travel transform',()=>{
  for(const species of ['fish','shark','whale','ray','turtle','jelly']){
    const group=makeCreature(species,.4);group.position.set(2,5,8);group.rotation.y=.7;group.updateMatrix();const before=group.matrix.clone();
    const pose={swimTime:2.3,effort:.7,steering:.1};updateFallbackCreature(group,pose);group.updateMatrix();assert.deepEqual(group.matrix.elements,before.elements);
    const rotations=group.children.map(child=>child.rotation.toArray());updateFallbackCreature(group,pose);assert.deepEqual(group.children.map(child=>child.rotation.toArray()),rotations);
    if(species==='whale'){assert.notEqual(group.userData.tail.rotation.x,0);assert.equal(group.userData.tail.rotation.y,0);}
    if(species==='shark'){assert.notEqual(group.userData.tail.rotation.y,0);assert.equal(group.userData.tail.rotation.x,0);}
    if(species==='fish')assert.ok(group.userData.swimController.uniforms.reefSwimSingle.value[0]>0);
    disposeTree(group);
  }
});
