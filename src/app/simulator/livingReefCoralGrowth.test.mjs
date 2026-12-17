import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {createCoralGrowth,coralGrowthTransform,measureCoralBase,maximumCoralGrowth,fitCoralGrowth} from './livingReefCoralGrowth.mjs';
import {coralDimensions} from './livingReefCalibration.mjs';
import {makeCoral} from './livingReefGeometry.mjs';

const close=(actual,expected,epsilon=1e-7)=>assert.ok(Math.abs(actual-expected)<epsilon,`${actual} != ${expected}`);

// Read only POSITION data from the shipped, uncompressed Tripo GLBs. Textures
// and WebGL are not needed to test the actual asset's contact with the ground.
function sourceCoral(filename) {
  const buffer=fs.readFileSync(new URL(`../../../public/models/reef/${filename}`,import.meta.url));
  const jsonLength=buffer.readUInt32LE(12),gltf=JSON.parse(buffer.subarray(20,20+jsonLength).toString());
  const binaryOffset=28+jsonLength,root=new T.Group();
  assert.equal(gltf.nodes.length,1,'These source fixtures have one root mesh');
  for(const primitive of gltf.meshes[gltf.nodes[0].mesh].primitives){
    const accessor=gltf.accessors[primitive.attributes.POSITION],view=gltf.bufferViews[accessor.bufferView];
    assert.equal(accessor.componentType,5126);assert.equal(accessor.type,'VEC3');
    const positions=new Float32Array(accessor.count*3),stride=view.byteStride??12;
    for(let i=0;i<accessor.count;i++)for(let j=0;j<3;j++)positions[i*3+j]=buffer.readFloatLE(binaryOffset+(view.byteOffset??0)+(accessor.byteOffset??0)+i*stride+j*4);
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.BufferAttribute(positions,3));
    root.add(new T.Mesh(geometry));
  }
  return root;
}

function applyGrowth(group,visual,ground,base,dimensions) {
  const pose=coralGrowthTransform(dimensions,base);
  group.position.y=ground;group.scale.setScalar(1);
  visual.scale.set(pose.scaleX,pose.scaleY,pose.scaleZ);visual.position.y=pose.offsetY;
  group.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(visual,true);
  close(bounds.min.y,ground);close(bounds.max.y,ground+dimensions.height);
  return bounds;
}

test('actual Tripo coral vertices emerge from the calibrated ground and stages keep the same base',()=>{
  for(const [filename,form] of [['brain-coral.glb','boulder'],['staghorn-coral.glb','branch']]){
    const visual=sourceCoral(filename),group=new T.Group();group.add(visual);group.rotation.y=.63;
    const base=measureCoralBase(visual),growth=createCoralGrowth({dimensions:coralDimensions(form,0),clock:10,seed:.5});
    for(const ground of [-1.38,.093,4.7]){
      let previousTop=ground;
      for(let i=0;i<=156;i++){
        const dimensions=growth.sample(10+i/60),bounds=applyGrowth(group,visual,ground,base,dimensions);
        assert.ok(bounds.max.y>=previousTop-1e-8);previousTop=bounds.max.y;
      }
    }
    const ground=.093;
    growth.setTarget(coralDimensions(form,1),13);
    let lastHeight=0;
    for(let i=0;i<=54;i++){
      const dimensions=growth.sample(13+i/60);assert.ok(dimensions.height>=lastHeight);lastHeight=dimensions.height;
      applyGrowth(group,visual,ground,base,dimensions);
    }
    close(lastHeight,coralDimensions(form,1).height);
    growth.setTarget(coralDimensions(form,2),14);
    applyGrowth(group,visual,ground,base,growth.sample(15));
    close(growth.sample(15).height,coralDimensions(form,2).height);
  }
});

test('authored child transforms and fallback shapes use the lowest surface vertex, not a guessed pivot',()=>{
  const visual=new T.Group(),mesh=new T.Mesh(new T.CylinderGeometry(.3,.8,1.9,7));
  mesh.position.set(.2,3.6,-.1);mesh.rotation.z=.48;mesh.scale.set(1.2,.8,.9);visual.add(mesh);
  const root=new T.Group();root.position.set(100,-30,200);root.rotation.set(.2,.4,-.1);root.scale.setScalar(2);root.add(visual);
  const base=measureCoralBase(visual);assert.ok(base.minY>2);
  visual.scale.setScalar(0);
  const remeasured=measureCoralBase(visual);
  close(remeasured.minY,base.minY);close(remeasured.height,base.height);assert.equal(visual.scale.x,0);
  root.position.set(0,0,0);root.rotation.set(0,.8,0);root.scale.setScalar(1);
  for(const height of [.001,.2,.8])applyGrowth(root,visual,-.27,base,{diameter:.6,height});
  for(const form of ['branch','boulder','plate','pillar','fan','soft']){
    const coral=makeCoral(form,.27),group=new T.Group();group.add(coral);
    const measured=measureCoralBase(coral);
    applyGrowth(group,coral,-.65,measured,{diameter:.65,height:.4});
  }
});

test('stage interruption is continuous, scene-clock pause is exact, and reduced motion cannot rewind growth',()=>{
  const growth=createCoralGrowth({dimensions:{diameter:.6,height:.5},clock:0,seed:.2});
  const before=growth.sample(.9);
  growth.setTarget({diameter:.7,height:.6},.9);
  const after=growth.sample(.9);close(before.height,after.height);close(before.diameter,after.diameter);
  const paused=growth.sample(1.1);for(let i=0;i<120;i++)assert.deepEqual(growth.sample(1.1),paused);
  assert.equal(growth.setTarget({diameter:.7,height:.6},1.1),false);
  const settled=growth.sample(1.1,{immediate:true});
  close(settled.height,.6);assert.deepEqual(growth.sample(1.2),settled);
  growth.setTarget({diameter:.8,height:.7},2);
  close(growth.sample(2).height,.6);close(growth.sample(3).height,.7);
});

test('growth has zero endpoint velocity, is frame-rate independent, and handles empty production placeholders',()=>{
  const dimensions={diameter:.6,height:.5},duration=2.6;
  const growth=createCoralGrowth({dimensions,clock:0,seed:.5});
  assert.ok(growth.sample(.001).height/.001<1e-6);
  assert.ok((.5-growth.sample(duration-.001).height)/.001<1e-6);
  for(const fps of [30,60,120]){
    const animated=createCoralGrowth({dimensions,clock:0,seed:.5});
    for(let i=0;i<=fps*3;i++)animated.sample(i/fps);
    assert.deepEqual(animated.sample(3),growth.sample(3));
  }
  const empty=measureCoralBase(new T.Group());assert.deepEqual(empty,{diameter:1,height:1,minY:0});
  assert.ok(Object.values(coralGrowthTransform({diameter:0,height:0},empty)).every(Number.isFinite));
});

test('owned coral proportions survive all stages using the calibrated Unreal baseline',()=>{
  const pillar={diameter:.5966164268079373,height:1.1489};
  for(const stage of [0,1,2]){
    const dimensions=coralDimensions('pillar',stage,pillar);
    close(dimensions.height/dimensions.diameter,pillar.height/pillar.diameter);
    close(dimensions.diameter,pillar.diameter*[.9,1.12,1.58][stage]);
  }
  assert.deepEqual(coralDimensions('branch',1,{diameter:NaN,height:1}),coralDimensions('branch',1));
  close(coralDimensions('boulder',1).diameter,.5107761737519808*1.12);
});

test('a permanent slot reserves the largest owned variant at stage two with habitat and preserves stage proportions',()=>{
  const variants=[{diameter:.5,height:.4},{diameter:.55,height:.8}],maximum=maximumCoralGrowth('branch',variants);
  close(maximum.diameter,.55*1.58*1.15);close(maximum.height,.8*1.58*1.15);
  const limits={diameter:maximum.diameter*.7,height:maximum.height*.5};
  for(const source of variants)for(const stage of [0,1,2])for(const habitat of [false,true]){
    const dimensions=coralDimensions('branch',stage,source,habitat),fitted=fitCoralGrowth(dimensions,maximum,limits);
    close(fitted.diameter,dimensions.diameter*.5);close(fitted.height,dimensions.height*.5);
    assert.ok(fitted.diameter<=limits.diameter&&fitted.height<=limits.height);
  }
  const normal=coralDimensions('branch',0);assert.deepEqual(fitCoralGrowth(normal,maximum,{diameter:100,height:100}),normal);
});
