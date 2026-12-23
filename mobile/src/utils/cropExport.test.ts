import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLockedCropPlan,
  getOrderedCropPresets,
  resolveOrientationAdjustedDimensions,
} from './cropExport';

test('crop plan resolves portrait orientation, offset, and target dimensions', () => {
  const plan = computeLockedCropPlan({
    sourceWidth: 4000,
    sourceHeight: 3000,
    orientation: 'portrait',
    presetId: '9:19.5',
    offsetX: 1,
    offsetY: 0,
  });

  assert.ok(plan);
  assert.deepEqual(
    { width: plan.sourceWidth, height: plan.sourceHeight },
    { width: 3000, height: 4000 },
  );
  assert.equal(plan.cropRect.sw, 1846);
  assert.equal(plan.cropRect.sh, 4000);
  assert.equal(plan.cropRect.sx, 1154);
  assert.equal(plan.cropRect.sy, 0);
  assert.equal(plan.exportWidth, 1846);
  assert.equal(plan.exportHeight, 4000);
  assert.equal(plan.isOrientationMatch, true);
});

test('crop plan clamps malformed offsets and rejects invalid dimensions/presets', () => {
  const plan = computeLockedCropPlan({
    sourceWidth: 4000,
    sourceHeight: 3000,
    presetId: '16:9',
    offsetX: Number.NaN,
    offsetY: Infinity,
  });
  assert.ok(plan);
  assert.equal(plan.offsetX, 0.5);
  assert.equal(plan.offsetY, 0.5);

  assert.equal(
    computeLockedCropPlan({
      sourceWidth: 0,
      sourceHeight: 3000,
      presetId: '16:9',
    }),
    null,
  );
  assert.equal(
    computeLockedCropPlan({
      sourceWidth: 4000,
      sourceHeight: 3000,
      presetId: 'unsupported',
    }),
    null,
  );
});

test('orientation adjustment and preset ordering handle square and unknown inputs', () => {
  assert.deepEqual(resolveOrientationAdjustedDimensions(4000, 3000, 'portrait'), {
    width: 3000,
    height: 4000,
  });
  assert.equal(resolveOrientationAdjustedDimensions(-1, 3000, 'portrait'), null);
  assert.equal(resolveOrientationAdjustedDimensions(4000, Number.NaN), null);

  const portraitPresets = getOrderedCropPresets('portrait');
  assert.equal(portraitPresets[0].id, '9:19.5');
  assert.equal(portraitPresets[0].isOrientationMatch, true);
  assert.equal(portraitPresets.slice(1).every((preset) => !preset.isOrientationMatch), true);
});
