import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {assertMatchingProjection,encodeUnrealBakes} from './encode-unreal-bakes.mjs';

const sourceMap='/Game/CinematicReef/Maps/Moorea_ForeReef';
const camera={projection:'orthographic',centerCm:[20700,-49000,-300],orthoWidthCm:2800,orthoHeightCm:5600,aspect:.5,pitch:-90,yaw:-90,roll:0,fStop:8,screenRightWorldAxis:'+X',screenUpWorldAxis:'-Y',screenRightVector:[1,0,0],screenUpVector:[0,-1,0]};
async function fixture(t,arena='reef') {
  const temporary=path.resolve(os.tmpdir()),root=await mkdtemp(path.join(temporary,'reef-bake-test-'));
  t.after(async()=>{
    assert.equal(path.dirname(path.resolve(root)),temporary);
    assert.match(path.basename(root),/^reef-bake-test-/);
    await rm(root,{recursive:true,force:true});
  });
  const output=path.join(root,'public/models/reef');await mkdir(output,{recursive:true});
  const prefix=arena==='reef'?'moorea':arena,frames={},jobs=[],calibrationFrames={};
  for(const orientation of ['portrait','landscape']) {
    const width=orientation==='portrait'?16:32,height=orientation==='portrait'?32:16;
    const view={...structuredClone(camera),orthoHeightCm:2800*height/width,aspect:width/height};
    const heightField={url:`/models/reef/${prefix}-${orientation}-height.png`,minHeightMeters:-1,maxHeightMeters:3,width:8,height:8,sha256:'height-does-not-change'};
    frames[orientation]={url:`/models/reef/${prefix}-${orientation}.webp`,width,height,camera:view,heightField,calibration:{reference:'retained-frame-calibration'},sourceSha256:'old-image'};
    calibrationFrames[`${prefix}-${orientation}`]={camera:view,heightField:{...heightField,camera:view}};
    const directory=path.join(root,orientation);await mkdir(directory);
    await sharp({create:{width,height,channels:3,background:'#37677b'}}).png().toFile(path.join(directory,'00024.png'));
    await writeFile(path.join(output,`${prefix}-${orientation}.webp`),'old-colour-image');
    jobs.push({name:`${orientation}-environment-realtime`,outputDirectory:directory,camera:{...structuredClone(view),fStop:5.6}});
  }
  const calibration={sourceMap,frames:calibrationFrames,sourceCalibrationSha256:'untouched-geometry-calibration'};
  const manifest={environment:{source:'existing-source',calibration:{metadata:'/models/reef/calibration.json'},customEnvironmentMetadata:'keep',baked:arena==='reef'?frames:{untouchedReef:true},arenas:{deep:arena==='deep'?{...frames,metadata:'/models/reef/deep-bake.json',customArenaMetadata:'keep'}:{untouchedDeep:true}}}};
  const metadata={sourceMap,calibration:{provenance:'keep'},frames:structuredClone(frames),sourceInstanceCount:7691};
  metadata.frames.portrait.metadataOnlyField='keep-in-manifest-and-bake';
  const report={status:'complete',sourceMap,savedPcgInstanceCount:7691,jobs,coralFloorBlend:{pack:'Fateloom Coral Material Pack 1',mode:'irregular material blend',geometryChanged:false}};
  const manifestPath=path.join(output,'manifest.json'),metadataPath=path.join(output,`${prefix}-bake.json`),calibrationPath=path.join(output,'calibration.json'),reportPath=path.join(root,'report.json');
  await Promise.all([[manifestPath,manifest],[metadataPath,metadata],[calibrationPath,calibration],[reportPath,report]].map(([filename,value])=>writeFile(filename,JSON.stringify(value))));
  return {root,arena,prefix,output,frames,manifest,metadata,report,reportPath,manifestPath,metadataPath,calibrationPath};
}

for(const arena of ['reef','deep'])test(`${arena} material rebake preserves height fields, calibration and unrelated arena metadata`,async t=>{
  const f=await fixture(t,arena),calibrationBefore=await readFile(f.calibrationPath);
  const result=await encodeUnrealBakes({root:f.root,reportPath:f.reportPath,arena});
  const manifest=JSON.parse(await readFile(f.manifestPath)),metadata=JSON.parse(await readFile(f.metadataPath));
  const frames=arena==='reef'?manifest.environment.baked:manifest.environment.arenas.deep;
  for(const orientation of ['portrait','landscape']) {
    assert.deepEqual(frames[orientation].heightField,f.frames[orientation].heightField);
    assert.deepEqual(frames[orientation].calibration,f.frames[orientation].calibration);
    assert.deepEqual(metadata.frames[orientation],frames[orientation]);
    assert.equal(result[orientation].camera.fStop,5.6);
    assert.match(result[orientation].sourceSha256,/^[a-f0-9]{64}$/);
    assert.equal((await sharp(await readFile(path.join(f.output,`${f.prefix}-${orientation}.webp`))).metadata()).format,'webp');
  }
  assert.equal(frames.portrait.metadataOnlyField,'keep-in-manifest-and-bake');
  assert.deepEqual(manifest.environment.calibration,f.manifest.environment.calibration);
  assert.equal(manifest.environment.customEnvironmentMetadata,'keep');
  assert.deepEqual(metadata.calibration,f.metadata.calibration);
  assert.deepEqual(metadata.coralFloorBlend,f.report.coralFloorBlend);
  assert.deepEqual(await readFile(f.calibrationPath),calibrationBefore);
  if(arena==='reef')assert.deepEqual(manifest.environment.arenas,f.manifest.environment.arenas);
  else {assert.deepEqual(manifest.environment.baked,f.manifest.environment.baked);assert.equal(manifest.environment.arenas.deep.customArenaMetadata,'keep');}
});

test('a landscape projection mismatch leaves both colour images and metadata untouched',async t=>{
  const f=await fixture(t),files=[f.manifestPath,f.metadataPath,f.calibrationPath,...['portrait','landscape'].map(view=>path.join(f.output,`moorea-${view}.webp`))];
  const before=await Promise.all(files.map(file=>readFile(file)));
  f.report.jobs[1].camera.centerCm[0]+=100;
  await writeFile(f.reportPath,JSON.stringify(f.report));
  await assert.rejects(encodeUnrealBakes({root:f.root,reportPath:f.reportPath}),/Cannot preserve heightField\/calibration for reef landscape: camera\.centerCm\[0\]/);
  for(let i=0;i<files.length;i++)assert.deepEqual(await readFile(files[i]),before[i]);
});

test('projection comparison rejects extent, rotation, axes, missing fields and nonfinite numbers but allows capture exposure changes',()=>{
  assert.doesNotThrow(()=>assertMatchingProjection(camera,{...structuredClone(camera),fStop:2.8,screenRightVector:[1+1e-12,0,0]},'test'));
  const changes=[next=>{next.orthoWidthCm+=1;},next=>{next.pitch=-89;},next=>{next.screenUpVector=[0,1,0];},next=>{delete next.centerCm;},next=>{next.aspect=NaN;},next=>{next.projection='perspective';}];
  for(const change of changes){const next=structuredClone(camera);change(next);assert.throws(()=>assertMatchingProjection(camera,next,'test'),/Cannot preserve heightField\/calibration/);}
});
