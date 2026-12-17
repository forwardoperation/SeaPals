import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReefAtmosphere, creatureOpticalHeight, surfaceWaterTransmission } from './livingReefAtmosphere.mjs';
import { createReefCaustics } from './livingReefCaustics.mjs';
import { installSchoolSwim } from './livingReefSwim.mjs';

test('layered fog and coherent swell compose on native, skinned and instanced material shader hooks', () => {
  const atmosphere=createReefAtmosphere({THREE}),caustics=createReefCaustics({THREE});
  const material=new THREE.MeshStandardMaterial();
  material.customProgramCacheKey=()=>'existing-motion-v1';
  caustics.applyMaterial(material);atmosphere.applyMaterial(material);
  assert.equal(material.customProgramCacheKey(),'existing-motion-v1|reef-water-caustics-v4|reef-height-atmosphere-v5|bleach:0');
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
  material.onBeforeCompile(shader,null);
  assert.ok(shader.vertexShader.includes('instanceMatrix * reefFogPosition'));
  assert.ok(shader.vertexShader.includes('instanceMatrix*reefLightWorld'));
  assert.ok(shader.fragmentShader.includes('reefWaterAtmosphere(gl_FragColor.rgb, vReefFogWorld)'));
  assert.ok(shader.fragmentShader.includes('world.xz * reefSwellCompression + reefSwellOffset'));
  for(const name of ['reefFloorMist','reefFogUpperColor','reefSwellOffset','reefSwellCompression'])assert.ok(shader.uniforms[name]);
  caustics.update({id:'undertow'},2,'reef');
  assert.ok(shader.uniforms.reefSwellOffset.value[0]>1);
  atmosphere.update({id:'clear-water'},'reef');
  assert.ok(shader.uniforms.reefFogUpperColor.value.g>shader.uniforms.reefFogColor.value.g);
  atmosphere.update({id:'clear-water'},'open-ocean');
  assert.equal(shader.uniforms.reefFloorMist.value,0);
  material.dispose();caustics.dispose();
});

test('surface water preserves nearby fish detail while distant animals lose red contrast before blue', () => {
  assert.deepEqual(surfaceWaterTransmission(0),[1,1,1]);
  assert.deepEqual(surfaceWaterTransmission(-1),[1,1,1]);
  const near=surfaceWaterTransmission(7-2.4),far=surfaceWaterTransmission(38-2.4);
  assert.ok(near[0]>.85&&near[2]>.96,'Near-bottom fish keep most material contrast');
  assert.ok(far[0]<.25&&far[2]>.65&&far[2]<.8,'The surface whale becomes blue but keeps substantial silhouette detail');
  for(let channel=0;channel<3;channel++)assert.ok(far[channel]<near[channel]);
  assert.ok(far[0]<far[1]&&far[1]<far[2]);
  const offAxis=surfaceWaterTransmission(Math.hypot(30,7-2.4));
  assert.ok(offAxis[2]<near[2],'Low animals far to the side also attenuate by real camera distance');
  const murky=surfaceWaterTransmission(38-2.4,.060,[1.1,.95,1.3]);
  assert.ok(murky[1]<far[1]&&murky[1]>murky[2],'Murky distance is denser and retains its green colour ordering');
});

test('camera flips share uniforms without recompilation and preserve all calibrated top-down parameters', () => {
  const atmosphere=createReefAtmosphere({THREE}),material=new THREE.MeshStandardMaterial();
  atmosphere.applyMaterial(material,{creature:true});
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
  material.onBeforeCompile(shader,null);
  const legacyNames=['reefFogColor','reefFogUpperColor','reefAbsorption','reefFogDensity','reefFogFalloff','reefWaterCameraHeight','reefFloorMist','reefCoralBleach'];
  const snapshot=()=>legacyNames.map(name=>{const value=atmosphere.uniforms[name].value;return value.toArray?.()??value;});
  atmosphere.update({id:'clear-water'},'reef');
  const baseline=snapshot(),version=material.version,key=material.customProgramCacheKey();
  const camera=new THREE.Vector3(3,2.4,-7),sharedPosition=shader.uniforms.reefViewCameraPosition;
  atmosphere.update({id:'clear-water'},'reef',{cameraView:'surface',cameraPosition:camera});
  assert.equal(shader.uniforms.reefCameraView.value,1);
  assert.deepEqual(sharedPosition.value.toArray(),[3,2.4,-7]);
  assert.notEqual(sharedPosition.value,camera,'The caller cannot mutate shared uniforms accidentally');
  assert.deepEqual(snapshot(),baseline,'Bottom view adds a distance law without changing legacy fog tuning');
  atmosphere.update({id:'clear-water'},'reef',{cameraView:'surface',cameraPosition:{x:NaN,y:4,z:5}});
  assert.deepEqual(sharedPosition.value.toArray(),[3,2.4,-7],'Invalid positions keep the last finite camera');
  atmosphere.update({id:'clear-water'},'reef');
  assert.equal(shader.uniforms.reefCameraView.value,0,'The two-argument API remains top-down');
  assert.deepEqual(snapshot(),baseline);assert.equal(material.version,version);assert.equal(material.customProgramCacheKey(),key);
  assert.equal(shader.uniforms.reefViewCameraPosition,sharedPosition);material.dispose();
});

test('surface distance uses undeformed world-height range while sharing caustic and swim hooks in either order', () => {
  for(const swimFirst of [false,true]){
    const atmosphere=createReefAtmosphere({THREE}),caustics=createReefCaustics({THREE}),material=new THREE.MeshStandardMaterial();
    let swim;
    if(swimFirst)swim=installSchoolSwim(material,{profile:'herring',bodyLength:2});
    caustics.applyMaterial(material);atmosphere.applyMaterial(material,{creature:true});
    if(!swimFirst)swim=installSchoolSwim(material,{profile:'herring',bodyLength:2});
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader,null);
    assert.ok(shader.vertexShader.includes('reefLocalStroke(reefSwimPosition,objectNormal,reefStrokeTangent,reefStroke)'));
    assert.ok(shader.vertexShader.includes('vReefFogWorld = (modelMatrix * reefFogPosition).xyz'));
    assert.ok(shader.fragmentShader.includes('if (reefCameraView < .5) {\nfloat reefOpticalUpper'));
    assert.ok(shader.fragmentShader.includes('vec3 viewPath = world - reefViewCameraPosition'));
    assert.ok(shader.fragmentShader.includes('world.xz * reefSwellCompression + reefSwellOffset'));
    atmosphere.update({id:'murky-water',water:'#316e4b'},'reef',{cameraView:'surface',cameraPosition:new THREE.Vector3(0,2.4,0)});
    assert.equal(shader.uniforms.reefDistanceFogDensity,atmosphere.uniforms.reefDistanceFogDensity);
    assert.equal(shader.uniforms.reefDistanceFogDensity.value,.060);
    assert.ok(shader.uniforms.reefSwimBody&&shader.uniforms.reefSwellOffset);
    swim.dispose();caustics.dispose();material.dispose();
  }
});

test('coral-only bleaching keeps creature programs separate and clears the condition without recompilation', () => {
  const atmosphere=createReefAtmosphere({THREE});
  const coral=new THREE.MeshStandardMaterial(),creature=new THREE.MeshStandardMaterial();
  atmosphere.applyMaterial(coral,{bleachable:true});
  atmosphere.applyMaterial(creature);
  const compile=material=>{
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader,null);return shader;
  };
  const coralShader=compile(coral),creatureShader=compile(creature);
  assert.notEqual(coral.customProgramCacheKey(),creature.customProgramCacheKey());
  assert.ok(coralShader.fragmentShader.includes('reefPaleCoral'));
  assert.ok(!creatureShader.fragmentShader.includes('reefPaleCoral'));
  assert.ok(coralShader.fragmentShader.includes('reefBrownCoral'));
  assert.ok(!creatureShader.fragmentShader.includes('reefBrownCoral'));
  assert.ok(!creatureShader.fragmentShader.includes('uniform float reefCoralBleach'));
  const materialVersion=coral.version;
  atmosphere.update({bleach:true});
  assert.equal(coralShader.uniforms.reefCoralBleach.value,1);
  atmosphere.update({bleach:.4});
  assert.equal(coralShader.uniforms.reefCoralBleach.value,.4);
  atmosphere.update({id:'clear-water'});
  assert.equal(coralShader.uniforms.reefCoralBleach.value,0);
  assert.equal(coral.version,materialVersion);
  atmosphere.update({disease:.6});assert.equal(coralShader.uniforms.reefCoralDisease.value,.6);
  atmosphere.update({id:'clear-water'});assert.equal(coralShader.uniforms.reefCoralDisease.value,0);
  assert.equal(coral.version,materialVersion);
  atmosphere.update({bleach:NaN});
  assert.equal(coralShader.uniforms.reefCoralBleach.value,0);
  coral.dispose();creature.dispose();
});

test('upper-water animals retain continuous water absorption without altering the calibrated floor', () => {
  for(const height of [-12,0,3.73,6,10])assert.equal(creatureOpticalHeight(height),height);
  let previous=10;
  for(let height=10.01;height<=45;height+=.1){
    const optical=creatureOpticalHeight(height);
    assert.ok(optical>previous&&optical<13.80320930480957-.35);
    previous=optical;
  }
  assert.ok(Math.abs((creatureOpticalHeight(10.00001)-10)/.00001-1)<.00001);
  assert.ok(creatureOpticalHeight(34)>creatureOpticalHeight(22));
  const atmosphere=createReefAtmosphere({THREE});
  const coral=new THREE.MeshStandardMaterial(),animal=new THREE.MeshStandardMaterial();
  atmosphere.applyMaterial(coral,{bleachable:true});atmosphere.applyMaterial(animal,{creature:true});
  const compile=material=>{
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader,null);return shader.fragmentShader;
  };
  assert.ok(!compile(coral).includes('reefOpticalWorld'));
  assert.ok(compile(animal).includes('reefWaterAtmosphere(gl_FragColor.rgb, reefOpticalWorld)'));
  assert.notEqual(coral.customProgramCacheKey(),animal.customProgramCacheKey());
  coral.dispose();animal.dispose();
});
