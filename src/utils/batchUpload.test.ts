import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_BATCH_UPLOADS,
  computeBatchSummary,
  formatDiscardPrompt,
  formatPublishedNotice,
  isSupportedImageFile,
  nextActiveIndexAfterRemove,
  planBatchAddition,
  shouldAutoCloseAfterBatch,
  validateBatchFile,
} from './batchUpload';

test('MAX_BATCH_UPLOADS is capped at 5', () => {
  assert.equal(MAX_BATCH_UPLOADS, 5);
});

test('planBatchAddition enforces the 5-wallpaper cap across boundary inputs', () => {
  assert.deepEqual(planBatchAddition({ currentCount: 0, incomingCount: 0 }), {
    acceptedCount: 0,
    rejectedCount: 0,
    remainingSlots: 5,
    notice: null,
  });

  assert.deepEqual(planBatchAddition({ currentCount: 0, incomingCount: 3 }), {
    acceptedCount: 3,
    rejectedCount: 0,
    remainingSlots: 2,
    notice: null,
  });

  assert.deepEqual(planBatchAddition({ currentCount: 0, incomingCount: 5 }), {
    acceptedCount: 5,
    rejectedCount: 0,
    remainingSlots: 0,
    notice: null,
  });

  const overflow = planBatchAddition({ currentCount: 0, incomingCount: 7 });
  assert.equal(overflow.acceptedCount, 5);
  assert.equal(overflow.rejectedCount, 2);
  assert.equal(overflow.remainingSlots, 0);
  assert.match(overflow.notice ?? '', /Maximum 5 wallpapers per upload/);
  assert.match(overflow.notice ?? '', /Added 5 photos/);
  assert.match(overflow.notice ?? '', /2 extra files were skipped/);

  const partial = planBatchAddition({ currentCount: 4, incomingCount: 2 });
  assert.equal(partial.acceptedCount, 1);
  assert.equal(partial.rejectedCount, 1);
  assert.match(partial.notice ?? '', /Added 1 photo; 1 extra file was skipped/);

  const full = planBatchAddition({ currentCount: 5, incomingCount: 2 });
  assert.equal(full.acceptedCount, 0);
  assert.equal(full.rejectedCount, 2);
  assert.match(full.notice ?? '', /up to 5 wallpapers at once/);

  const retrySingle = planBatchAddition({ currentCount: 0, incomingCount: 3, max: 1 });
  assert.equal(retrySingle.acceptedCount, 1);
  assert.equal(retrySingle.rejectedCount, 2);
  assert.match(retrySingle.notice ?? '', /Maximum 1 wallpaper per upload/);

  const retryFull = planBatchAddition({ currentCount: 1, incomingCount: 1, max: 1 });
  assert.equal(retryFull.acceptedCount, 0);
  assert.equal(retryFull.notice, 'Only 1 wallpaper can be selected for retry.');
});

test('planBatchAddition handles negative and non-finite inputs safely', () => {
  const res = planBatchAddition({ currentCount: -2, incomingCount: Number.NaN });
  assert.equal(res.acceptedCount, 0);
  assert.equal(res.rejectedCount, 0);
  assert.equal(res.remainingSlots, 5);
});

test('nextActiveIndexAfterRemove preserves sensible selection', () => {
  assert.equal(nextActiveIndexAfterRemove(0, 0, 1), -1);
  assert.equal(nextActiveIndexAfterRemove(0, 0, 3), 0);
  assert.equal(nextActiveIndexAfterRemove(2, 2, 3), 1);
  assert.equal(nextActiveIndexAfterRemove(2, 0, 3), 1);
  assert.equal(nextActiveIndexAfterRemove(0, 2, 3), 0);
  assert.equal(nextActiveIndexAfterRemove(1, 1, 3), 1);
});

test('validateBatchFile checks format, empty files, and 25 MB limit', () => {
  assert.equal(isSupportedImageFile({ name: 'a.jpg', type: 'image/jpeg' }), true);
  assert.equal(isSupportedImageFile({ name: 'b.HEIC', type: '' }), true);
  assert.equal(isSupportedImageFile({ name: 'c.pdf', type: 'application/pdf' }), false);

  assert.equal(validateBatchFile({ name: 'good.png', type: 'image/png', size: 1024 }), null);
  assert.match(
    validateBatchFile({ name: 'bad.txt', type: 'text/plain', size: 100 }) ?? '',
    /Unsupported format/,
  );
  assert.match(
    validateBatchFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }) ?? '',
    /non-empty/,
  );
  assert.match(
    validateBatchFile({ name: 'huge.jpg', type: 'image/jpeg', size: 26 * 1024 * 1024 }) ?? '',
    /smaller than 25 MB/,
  );
});

test('computeBatchSummary reflects single, multi, busy, partial-failure, and complete states', () => {
  const singleIdle = computeBatchSummary([{ stage: 'idle' }]);
  assert.equal(singleIdle.publishButtonLabel, 'Publish');
  assert.equal(singleIdle.isBusy, false);
  assert.equal(singleIdle.allPublished, false);

  const multiIdle = computeBatchSummary([{ stage: 'idle' }, { stage: 'idle' }, { stage: 'idle' }]);
  assert.equal(multiIdle.publishButtonLabel, 'Publish 3 wallpapers');
  assert.equal(multiIdle.overallProgress, 0);

  const multiBusy = computeBatchSummary([
    { stage: 'published' },
    { stage: 'uploading', progress: 50 },
    { stage: 'idle' },
  ]);
  assert.equal(multiBusy.isBusy, true);
  assert.equal(multiBusy.activeUploadNumber, 2);
  assert.equal(multiBusy.overallProgress, 50);
  assert.equal(multiBusy.publishButtonLabel, 'Uploading 2 of 3...');

  const multiProcessing = computeBatchSummary([
    { stage: 'published' },
    { stage: 'processing', progress: 60 },
  ]);
  assert.equal(multiProcessing.publishButtonLabel, 'Processing 2 of 2...');
  assert.equal(multiProcessing.overallProgress, 93);

  const partialFailure = computeBatchSummary([
    { stage: 'published' },
    { stage: 'failed' },
    { stage: 'idle' },
  ]);
  assert.equal(partialFailure.publishedCount, 1);
  assert.equal(partialFailure.failedCount, 1);
  assert.equal(partialFailure.pendingCount, 1);
  assert.equal(partialFailure.publishButtonLabel, 'Retry 2 remaining');
  assert.equal(shouldAutoCloseAfterBatch([
    { stage: 'published' },
    { stage: 'failed' },
    { stage: 'idle' },
  ]), false);

  const singleRetry = computeBatchSummary([{ stage: 'published' }, { stage: 'failed' }]);
  assert.equal(singleRetry.publishButtonLabel, 'Retry');

  const done = computeBatchSummary([{ stage: 'published' }, { stage: 'published' }]);
  assert.equal(done.allPublished, true);
  assert.equal(done.overallProgress, 100);
  assert.equal(shouldAutoCloseAfterBatch([{ stage: 'published' }, { stage: 'published' }]), true);
  assert.equal(shouldAutoCloseAfterBatch([]), false);
});

test('formatPublishedNotice and formatDiscardPrompt handle singular and plural counts', () => {
  assert.equal(formatPublishedNotice([]), '');
  assert.equal(formatPublishedNotice([{ title: 'Alpine Dawn' }]), 'Published Alpine Dawn');
  assert.equal(
    formatPublishedNotice([{ title: 'A' }, { title: 'B' }, { title: 'C' }]),
    'Published 3 wallpapers',
  );
  assert.equal(formatDiscardPrompt(1), 'Discard your selected photo and edits?');
  assert.equal(formatDiscardPrompt(4), 'Discard your 4 selected photos and edits?');
});
