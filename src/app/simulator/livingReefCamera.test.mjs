import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createReefCameras, validatePlatformCalibration } from './livingReefCamera.mjs';

const near = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test('default camera matches the existing top-down projection and resize', () => {
  const rig = createReefCameras({THREE:T});
  assert.equal(rig.mode, 'top-down'); assert.equal(rig.current, rig.topDown);
  const previous = new T.OrthographicCamera(-16, 16, 24, -24, .1, 100);
  previous.position.set(0,50,0); previous.up.set(0,0,-1); previous.lookAt(0,0,0); previous.updateMatrixWorld(true);
  assert.deepEqual(rig.current.matrixWorld.elements, previous.matrixWorld.elements);
  assert.deepEqual(rig.current.projectionMatrix.elements, previous.projectionMatrix.elements);
  rig.resize({worldWidth:27,worldDepth:48,aspect:27/48,viewportHeight:844});
  const footprint=rig.frustumAtHeight(10);
  for(const [key,value] of Object.entries({x:0,z:0,width:27,depth:48}))near(footprint[key],value);
  near(rig.projectedPixels(new T.Vector3(0,10,0), .45), .45*844/48);
});

test('surface view uses the requested camera and an entirely visible guide box', () => {
  const rig = createReefCameras({THREE:T});
  for (const aspect of [.5625,.75,16/9]) {
    rig.resize({worldWidth:27,worldDepth:27/aspect,aspect,viewportHeight:844});
    rig.setMode('surface');
    assert.equal(rig.current.fov,76); near(rig.current.position.y,2.4);
    for (const height of [7,9.5,12,18,30,39]) {
      const box = rig.frustumAtHeight(height);
      assert.ok(box && Object.values(box).every(Number.isFinite));
      for (const x of [box.x-box.width/2,box.x+box.width/2]) for (const z of [box.z-box.depth/2,box.z+box.depth/2]) {
        const point = new T.Vector3(x,height,z).project(rig.current);
        assert.ok(Math.abs(point.x)<=1.000001 && Math.abs(point.y)<=1.000001 && Math.abs(point.z)<=1.000001);
      }
    }
  }
  rig.resize({worldWidth:27,worldDepth:48,aspect:.5625,viewportHeight:844});
  const box=rig.frustumAtHeight(9.5);
  near(box.z,-2.559461918638817,1e-8);
  assert.ok(box.width>5.4&&box.width<5.5);assert.ok(box.depth>11.9&&box.depth<12);
});

test('surface projection makes nearby schools larger and rejects invalid planes', () => {
  const rig=createReefCameras({THREE:T});rig.resize({worldWidth:27,worldDepth:48,viewportHeight:844});rig.setMode('surface');
  const pointAt=y=>new T.Vector3(0,y,-6*(y-2.4)/27.6);
  const close=rig.projectedPixels(pointAt(7),.45),middle=rig.projectedPixels(pointAt(10),.45),far=rig.projectedPixels(pointAt(12),.45);
  assert.ok(close>51&&close<53);assert.ok(middle>31&&middle<32);assert.ok(far>24&&far<26);
  assert.ok(close>middle&&middle>far);
  assert.equal(rig.frustumAtHeight(2.4),null);assert.equal(rig.frustumAtHeight(-2),null);assert.equal(rig.frustumAtHeight(500),null);
  assert.equal(rig.projectedPixels(new T.Vector3(0,0,0),.45),0);
  assert.equal(rig.projectedPixels(new T.Vector3(0,2.5,0),1),Infinity);
});

test('camera changes preserve the world and top-down projection', () => {
  const rig=createReefCameras({THREE:T});rig.resize({worldWidth:50,worldDepth:28.125,aspect:16/9,viewportHeight:900});
  const projection=rig.topDown.projectionMatrix.elements.slice(),position=rig.topDown.position.toArray();
  for(let i=0;i<5;i++){rig.setMode('surface');rig.frustumAtHeight(9.5);rig.setMode('top-down');}
  assert.deepEqual(rig.topDown.projectionMatrix.elements,projection);assert.deepEqual(rig.topDown.position.toArray(),position);
  assert.throws(()=>rig.setMode('unknown'),RangeError);assert.throws(()=>rig.resize({worldWidth:0,worldDepth:20}),RangeError);
});

const platformCalibration=()=>({version:1,coordinateSystem:'three-y-up-meters',width:800,height:1000,
  sceneOriginUnrealCm:[20700,-49000,-1680.320930480957],camera:{
    position:[4.32436860878337,.443138885287792,-3.81150298493674],
    forward:[.5682210497586252,.29570974596774996,.7679066250208384],
    up:[-.17589489159283256,.9552778378322699,-.2377083079281187],
    verticalFovDeg:2*Math.atan(Math.tan(Math.PI/4)/.8)*180/Math.PI,near:.15,far:300,
  }});

test('external platform calibration preserves the measured pose and exact source-image cover crop',()=>{
  const rig=createReefCameras({THREE:T}),metadata=platformCalibration();
  rig.resize({worldWidth:28,worldDepth:48,aspect:.8,viewportHeight:1000});rig.setPlatformCalibration(metadata);rig.setMode('platform');
  const forward=new T.Vector3();rig.current.getWorldDirection(forward);
  assert.ok(forward.distanceTo(new T.Vector3().fromArray(metadata.camera.forward))<1e-12);
  assert.deepEqual(rig.current.position.toArray(),metadata.camera.position);
  const sourceCamera=rig.current.clone();sourceCamera.updateMatrixWorld(true);
  const world=new T.Vector3(.25,.20,.5).unproject(sourceCamera);
  for(const aspect of [.5,.8,16/9]){
    rig.resize({worldWidth:28,worldDepth:48,aspect,viewportHeight:900});
    const crop=rig.current.view,projected=world.clone().project(rig.current);
    near(projected.x,.25*800/crop.width);near(projected.y,.20*1000/crop.height);
    near(crop.offsetX,(800-crop.width)/2);near(crop.offsetY,(1000-crop.height)/2);
  }
  const saved=rig.current.position.toArray();metadata.camera.position[0]=999;
  assert.deepEqual(rig.current.position.toArray(),saved,'Caller mutations cannot move the calibrated camera');
});

test('platform calibration rejects bad metadata before mutating a valid camera or selected mode',()=>{
  const rig=createReefCameras({THREE:T});
  assert.throws(()=>rig.setMode('platform'),/calibration/);assert.equal(rig.mode,'top-down');
  rig.setPlatformCalibration(platformCalibration());rig.setMode('platform');
  const position=rig.current.position.toArray(),projection=rig.current.projectionMatrix.elements.slice();
  for(const mutate of [m=>{m.camera.position[0]=NaN;},m=>{m.camera.forward=[0,0,0];},m=>{m.camera.up=m.camera.forward.slice();},m=>{m.camera.verticalFovDeg=180;},m=>{m.camera.near=400;},m=>{m.width=0;},m=>{m.coordinateSystem='unreal-centimetres';}]){
    const invalid=platformCalibration();mutate(invalid);assert.throws(()=>rig.setPlatformCalibration(invalid));
    assert.equal(rig.mode,'platform');assert.deepEqual(rig.current.position.toArray(),position);assert.deepEqual(rig.current.projectionMatrix.elements,projection);
  }
  assert.deepEqual(validatePlatformCalibration(platformCalibration()).sceneOriginUnrealCm,platformCalibration().sceneOriginUnrealCm);
  rig.setPlatformCalibration(null);assert.equal(rig.hasPlatformCalibration,false);assert.equal(rig.mode,'top-down');
});

test('camera-facing water rectangles stay valid when the platform view straddles the horizon',()=>{
  const rig=createReefCameras({THREE:T});rig.setPlatformCalibration(platformCalibration());
  rig.resize({worldWidth:28,worldDepth:48,aspect:.8,viewportHeight:1000});rig.setMode('platform');
  assert.equal(rig.frustumAtHeight(9.5),null,'A height plane cannot cover both above- and below-horizon rays');
  const rect={left:-.8,right:.8,bottom:-.25,top:.85},box=rig.frustumAtViewDepth(30,'platform',rect);
  const expected=[[rect.left,rect.bottom],[rect.right,rect.bottom],[rect.right,rect.top],[rect.left,rect.top]];
  for(let i=0;i<4;i++){
    const point=new T.Vector3().fromArray(box.corners[i]),projected=point.clone().project(rig.current);
    near(projected.x,expected[i][0]);near(projected.y,expected[i][1]);
    near(point.sub(rig.current.position).dot(new T.Vector3().fromArray(box.forward)),30);
  }
  assert.ok(box.width>0&&box.height>0);assert.equal(rig.frustumAtViewDepth(400),null);
  assert.throws(()=>rig.frustumAtViewDepth(30,'platform',{left:1,right:-1,bottom:-1,top:1}),RangeError);
});
