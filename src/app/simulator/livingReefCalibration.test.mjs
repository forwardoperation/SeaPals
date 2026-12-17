import test from 'node:test';
import assert from 'node:assert/strict';
import { coralDimensions, reefViewport, REEF_CORAL_METRES, REEF_SUN_TO_LIGHT } from './livingReefCalibration.mjs';

test('base size stays calibrated, mature colonies stand out, and a habitat enlarges every stage equally', () => {
  for (const [form, source] of Object.entries(REEF_CORAL_METRES)) {
    const stages = [0,1,2].map(stage => coralDimensions(form,stage));
    for (const dimension of ['diameter', 'height']) {
      assert.ok(Math.abs(stages[0][dimension] / source[dimension] - .9) < 1e-6);
      assert.ok(stages[1][dimension] > stages[0][dimension] * 1.2);
      assert.ok(stages[2][dimension] > stages[1][dimension] * 1.35);
      stages.forEach((size,stage)=>assert.ok(Math.abs(coralDimensions(form,stage,null,true)[dimension]/size[dimension]-1.15)<1e-6));
    }
    assert.deepEqual(coralDimensions(form,8),stages[2]);
    assert.deepEqual(coralDimensions(form,-1),stages[0]);
  }
});

test('physical coral proportions survive orientation changes and source cover cropping', () => {
  const portrait = {width:1080,height:1920,camera:{orthoWidthCm:2800}};
  const landscape = {width:1920,height:1080,camera:{orthoWidthCm:5000}};
  assert.ok(Math.abs(reefViewport(portrait, .5625).width - 28 / 1.02) < 1e-10);
  assert.ok(Math.abs(reefViewport(landscape, 16/9).width - 50 / 1.02) < 1e-10);
  assert.ok(Math.abs(reefViewport(portrait, 1).depth - 28 / 1.02) < 1e-10);
  assert.ok(REEF_SUN_TO_LIGHT.every(value => value > 0), 'Source sun is screen lower-right; shadows travel upper-left');
});
