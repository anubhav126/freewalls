import assert from 'node:assert/strict';
import test from 'node:test';
import {
  executeGuestFavoriteMerge,
  formatGuestMergeNotice,
  planGuestFavoriteMerge,
} from './guestFavoritesSync';

test('mobile guest favorites merge deduplicates cloud items, handles offline & retries cleanly', async () => {
  const plan = planGuestFavoriteMerge({
    guestIds: ['g1', 'dup'],
    cloudIds: ['dup', 'c1'],
  });
  assert.deepEqual(plan.mergedIds, ['dup', 'c1', 'g1']);
  assert.deepEqual(plan.toSyncIds, ['g1']);
  assert.deepEqual(plan.alreadyInCloudIds, ['dup']);

  const firstAttempt = await executeGuestFavoriteMerge({
    guestIds: ['g1', 'dup', 'gone'],
    cloudIds: ['dup'],
    syncOne: async (id) => (id === 'gone' ? 'unavailable' : 'offline'),
  });
  assert.equal(firstAttempt.status, 'offline');
  assert.deepEqual(firstAttempt.pendingRetryIds, ['g1']);
  assert.deepEqual(firstAttempt.mergedIds, ['dup', 'g1']);
  assert.match(formatGuestMergeNotice(firstAttempt) ?? '', /back online/);

  const retryAttempt = await executeGuestFavoriteMerge({
    guestIds: firstAttempt.pendingRetryIds,
    cloudIds: ['dup'],
    syncOne: async () => 'synced',
  });
  assert.equal(retryAttempt.status, 'synced');
  assert.deepEqual(retryAttempt.pendingRetryIds, []);
  assert.equal(formatGuestMergeNotice(retryAttempt), 'Merged 1 local favorite into your account');
});
