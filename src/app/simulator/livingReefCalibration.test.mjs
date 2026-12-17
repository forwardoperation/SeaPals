import test from 'node:test';
import assert from 'node:assert/strict';
import { coralDimensions, reefViewport, REEF_CORAL_METRES, REEF_SUN_TO_LIGHT } from './livingReefCalibration.mjs';

test('all growth stages stay within ten percent of measured Unreal colony dimensions', () => {
  for (const form of ['branch', 'boulder']) for (const stage of [-1, 0, 1, 2, 5]) {
    const actual = coralDimensions(form, stage), source = REEF_CORAL_METRES[form];
    for (const dimension of ['diameter', 'height']) assert.ok(Math.abs(actual[dimension] / source[dimension] - 1) <= .10000001);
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
