import assert from 'node:assert/strict';
import test from 'node:test';
import { WALLPAPER_CONSTRAINTS } from '../types/wallpaper';
import {
  MAX_BATCH_UPLOADS,
  computeBatchSummary,
  formatBatchFailureSummary,
  formatDiscardPrompt,
  formatPublishedAlertContent,
  isSupportedMobileAsset,
  nextActiveIndexAfterRemove,
  planBatchAddition,
  shouldAutoCloseAfterBatch,
  validateMobileBatchAsset,
} from './batchUpload';

test('planBatchAddition enforces MAX_BATCH_UPLOADS = 5 and handles boundary counts', () => {
  assert.equal(MAX_BATCH_UPLOADS, 5);

  assert.deepEqual(planBatchAddition({ currentCount: 0, incomingCount: 0 }), {
    acceptedCount: 0,
    rejectedCount: 0,
    remainingSlots: 5,
    notice: null,
  });

  assert.deepEqual(planBatchAddition({ currentCount: 0, incomingCount: 5 }), {
    acceptedCount: 5,
    rejectedCount: 0,
    remainingSlots: 0,
    notice: null,
  });

  const overCap = planBatchAddition({ currentCount: 0, incomingCount: 7 });
  assert.equal(overCap.acceptedCount, 5);
  assert.equal(overCap.rejectedCount, 2);
  assert.equal(overCap.remainingSlots, 0);
  assert.equal(
    overCap.notice,
    'Maximum 5 wallpapers per upload. Added 5 photos; 2 extra photos were skipped.',
  );

  const partial = planBatchAddition({ currentCount: 4, incomingCount: 2 });
  assert.equal(partial.acceptedCount, 1);
  assert.equal(partial.rejectedCount, 1);
  assert.equal(
    partial.notice,
    'Maximum 5 wallpapers per upload. Added 1 photo; 1 extra photo was skipped.',
  );

  const full = planBatchAddition({ currentCount: 5, incomingCount: 1 });
  assert.equal(full.acceptedCount, 0);
  assert.equal(full.rejectedCount, 1);
  assert.match(full.notice ?? '', /up to 5 wallpapers at once/i);

  const retryMode = planBatchAddition({ currentCount: 1, incomingCount: 2, max: 1 });
  assert.equal(retryMode.acceptedCount, 0);
  assert.equal(retryMode.rejectedCount, 2);
  assert.equal(retryMode.notice, 'Only 1 wallpaper can be selected for retry.');
});

test('nextActiveIndexAfterRemove preserves sensible selection after removing any slot', () => {
  assert.equal(nextActiveIndexAfterRemove(0, 0, 1), -1);
  assert.equal(nextActiveIndexAfterRemove(3, 1, 5), 2);
  assert.equal(nextActiveIndexAfterRemove(1, 3, 5), 1);
  assert.equal(nextActiveIndexAfterRemove(4, 4, 5), 3);
  assert.equal(nextActiveIndexAfterRemove(0, 0, 4), 0);
});

test('isSupportedMobileAsset and validateMobileBatchAsset validate mime, extension fallback, and 25 MB cap', () => {
  assert.equal(
    isSupportedMobileAsset({ mimeType: 'image/heic', fileName: 'IMG_1024.HEIC' }),
    true,
  );
  assert.equal(
    isSupportedMobileAsset({ mimeType: '', fileName: '', uri: 'file:///var/tmp/photo.webp?v=1' }),
    true,
  );
  assert.equal(
    isSupportedMobileAsset({ mimeType: 'image/gif', fileName: 'loop.gif', uri: 'file:///loop.gif' }),
    false,
  );

  assert.equal(
    validateMobileBatchAsset({
      mimeType: 'image/jpeg',
      fileName: 'alpine.jpg',
      fileSizeBytes: WALLPAPER_CONSTRAINTS.maxFileSizeBytes,
    }),
    null,
  );

  assert.match(
    validateMobileBatchAsset({
      mimeType: 'image/jpeg',
      fileName: 'huge.jpg',
      fileSizeBytes: WALLPAPER_CONSTRAINTS.maxFileSizeBytes + 1,
    }) ?? '',
    /25 MB/,
  );

  assert.match(
    validateMobileBatchAsset({
      mimeType: 'image/jpeg',
      fileName: 'empty.jpg',
      fileSizeBytes: 0,
    }) ?? '',
    /empty|could not be read/i,
  );

  assert.match(
    validateMobileBatchAsset({
      mimeType: 'image/svg+xml',
      fileName: 'vector.svg',
      fileSizeBytes: 1024,
    }) ?? '',
    /JPEG, HEIC, PNG, and WebP/,
  );
});

test('computeBatchSummary reflects single, batch, processing, and partial-failure retry labels', () => {
  assert.equal(computeBatchSummary([]).publishButtonLabel, 'Publish');
  assert.equal(computeBatchSummary([{ stage: 'idle' }]).publishButtonLabel, 'Publish');
  assert.equal(
    computeBatchSummary([{ stage: 'idle' }, { stage: 'idle' }, { stage: 'idle' }]).publishButtonLabel,
    'Publish 3 wallpapers',
  );

  const singleUploading = computeBatchSummary([{ stage: 'uploading', progress: 42 }]);
  assert.equal(singleUploading.isBusy, true);
  assert.equal(singleUploading.publishButtonLabel, 'Uploading... 42%');

  const batchActive = computeBatchSummary([
    { stage: 'published', progress: 100 },
    { stage: 'processing', progress: 90 },
    { stage: 'idle', progress: 0 },
  ]);
  assert.equal(batchActive.isBusy, true);
  assert.equal(batchActive.activeUploadNumber, 2);
  assert.equal(batchActive.publishButtonLabel, 'Processing 2 of 3...');
  assert.equal(batchActive.overallProgress, 63);

  const partialFailure = computeBatchSummary([
    { stage: 'published', progress: 100 },
    { stage: 'failed', progress: 0 },
    { stage: 'idle', progress: 0 },
  ]);
  assert.equal(partialFailure.isBusy, false);
  assert.equal(partialFailure.publishButtonLabel, 'Retry 2 remaining');

  const singleFailure = computeBatchSummary([
    { stage: 'published', progress: 100 },
    { stage: 'failed', progress: 0 },
  ]);
  assert.equal(singleFailure.publishButtonLabel, 'Retry');
});

test('shouldAutoCloseAfterBatch and alert/prompt formatters handle 0, 1, and multi-photo states', () => {
  assert.equal(shouldAutoCloseAfterBatch([]), false);
  assert.equal(shouldAutoCloseAfterBatch([{ stage: 'published' }]), true);
  assert.equal(
    shouldAutoCloseAfterBatch([{ stage: 'published' }, { stage: 'failed' }]),
    false,
  );

  assert.deepEqual(formatPublishedAlertContent([{ id: 'w-1', title: 'Misty Peaks' }]), {
    title: 'Photo published',
    message: 'Misty Peaks',
    viewWallpaperId: 'w-1',
  });
  assert.deepEqual(
    formatPublishedAlertContent([
      { id: 'w-1', title: 'A' },
      { id: 'w-2', title: 'B' },
      { id: 'w-3', title: 'C' },
    ]),
    {
      title: '3 wallpapers published',
      message: 'Your photos are now live in Explore.',
      viewWallpaperId: null,
    },
  );

  assert.deepEqual(formatDiscardPrompt(1), {
    title: 'Discard photo?',
    message: 'Your selected photo and edits will be discarded.',
  });
  assert.deepEqual(formatDiscardPrompt(4), {
    title: 'Discard 4 photos?',
    message: 'Your 4 selected photos and edits will be discarded.',
  });

  assert.equal(formatBatchFailureSummary(1, 0, 1), null);
  assert.equal(
    formatBatchFailureSummary(4, 2, 1),
    '2 of 4 published. Review the highlighted photo and retry.',
  );
  assert.equal(
    formatBatchFailureSummary(3, 0, 2),
    '2 photos could not be published. Review and retry.',
  );
});
