import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilterToolbar } from '../components/FilterToolbar';
import type { WallpaperFilterState } from '../types/wallpaper';
import {
  executeGuestFavoriteMerge,
  formatGuestMergeNotice,
  planGuestFavoriteMerge,
  sanitizeFavoriteIdList,
} from './guestFavoritesSync';

const noop = () => {};

test('Task 12 sanitizeFavoriteIdList strips duplicates, blanks, and invalid document IDs', () => {
  assert.deepEqual(
    sanitizeFavoriteIdList([' a ', 'b', 'a', '', '   ', '../bad', 42, null, 'valid_id-1']),
    ['a', 'b', 'valid_id-1'],
  );
});

test('Task 12 planGuestFavoriteMerge handles empty cloud, empty guest, and overlapping duplicates cleanly', () => {
  // Empty cloud state: all local guest saves schedule for upload
  const emptyCloud = planGuestFavoriteMerge({
    guestIds: ['w1', 'w2', 'w1'],
    cloudIds: [],
  });
  assert.deepEqual(emptyCloud.mergedIds, ['w1', 'w2']);
  assert.deepEqual(emptyCloud.toSyncIds, ['w1', 'w2']);
  assert.deepEqual(emptyCloud.alreadyInCloudIds, []);

  // Overlapping duplicates: cloud saves are preserved and duplicates are NOT re-uploaded
  const overlap = planGuestFavoriteMerge({
    guestIds: ['w2', 'w3'],
    cloudIds: ['w1', 'w2'],
  });
  assert.deepEqual(overlap.mergedIds, ['w1', 'w2', 'w3']);
  assert.deepEqual(overlap.toSyncIds, ['w3']);
  assert.deepEqual(overlap.alreadyInCloudIds, ['w2']);

  // Empty guest state: zero uploads
  const emptyGuest = planGuestFavoriteMerge({
    guestIds: [],
    cloudIds: ['w1'],
  });
  assert.deepEqual(emptyGuest.mergedIds, ['w1']);
  assert.deepEqual(emptyGuest.toSyncIds, []);
});

test('Task 12 executeGuestFavoriteMerge keeps pending saves on offline/failure, retries cleanly, and ignores deleted photos', async () => {
  // Offline check preserves all toSyncIds without partial writes
  const offlineOutcome = await executeGuestFavoriteMerge({
    guestIds: ['w1', 'w2'],
    cloudIds: ['w1'],
    isOnline: () => false,
    syncOne: async () => assert.fail('should not attempt network write when offline'),
  });
  assert.equal(offlineOutcome.status, 'offline');
  assert.deepEqual(offlineOutcome.mergedIds, ['w1', 'w2']);
  assert.deepEqual(offlineOutcome.pendingRetryIds, ['w2']);
  assert.match(formatGuestMergeNotice(offlineOutcome) ?? '', /back online/);

  // Partial failure + unavailable photo + duplicate handling
  const writeAttempts: string[] = [];
  const partialOutcome = await executeGuestFavoriteMerge({
    guestIds: ['dup-cloud', 'new-ok', 'deleted-wall', 'flaky-wall'],
    cloudIds: ['dup-cloud'],
    isOnline: () => true,
    syncOne: async (id) => {
      writeAttempts.push(id);
      if (id === 'new-ok') return 'synced';
      if (id === 'deleted-wall') return 'unavailable';
      return 'failed';
    },
  });

  // Must never write dup-cloud again!
  assert.deepEqual(writeAttempts, ['new-ok', 'deleted-wall', 'flaky-wall']);
  assert.equal(partialOutcome.status, 'partial-error');
  assert.deepEqual(partialOutcome.syncedNewIds, ['new-ok']);
  assert.deepEqual(partialOutcome.alreadyInCloudIds, ['dup-cloud']);
  assert.deepEqual(partialOutcome.unavailableIds, ['deleted-wall']);
  assert.deepEqual(partialOutcome.pendingRetryIds, ['flaky-wall']);
  assert.deepEqual(partialOutcome.mergedIds, ['dup-cloud', 'new-ok', 'flaky-wall']);
  assert.match(formatGuestMergeNotice(partialOutcome) ?? '', /Could not sync 1 local favorite/);

  // Retry of pendingRetryIds succeeds cleanly and clears pending queue
  const retryOutcome = await executeGuestFavoriteMerge({
    guestIds: partialOutcome.pendingRetryIds,
    cloudIds: ['dup-cloud', 'new-ok'],
    syncOne: async (id) => (id === 'flaky-wall' ? 'synced' : 'already-synced'),
  });
  assert.equal(retryOutcome.status, 'synced');
  assert.deepEqual(retryOutcome.pendingRetryIds, []);
  assert.deepEqual(retryOutcome.mergedIds, ['dup-cloud', 'new-ok', 'flaky-wall']);
  assert.equal(
    formatGuestMergeNotice(retryOutcome),
    'Merged 1 local favorite into your account.',
  );
});

test('Task 12 FilterToolbar explains guest Favorites merge policy, shows filters at 1 item, and offers Retry sync', () => {
  const favoritesFilters: WallpaperFilterState = {
    searchQuery: '',
    deviceType: 'all',
    orientation: 'all',
    selectedTag: null,
    tab: 'favorites',
    sortBy: 'newest',
    colorTone: 'all',
  };

  // Guest with 1 favorite sees device policy + Sign in to sync + Clear local + search controls
  const guestMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters: favoritesFilters,
      popularTags: [],
      resultCount: 1,
      favoritesCount: 1,
      favoritesSyncStatus: 'guest',
      pendingGuestFavoritesCount: 1,
      isSignedIn: false,
      onChangeFilters: noop,
      onClearFilters: noop,
      onSignIn: noop,
      onClearGuestFavorites: noop,
    }),
  );
  assert.ok(guestMarkup.includes('data-testid="favorites-sync-banner"'));
  assert.ok(guestMarkup.includes('Saved on this device'));
  assert.ok(guestMarkup.includes('merge and sync your local favorites across devices'));
  assert.ok(guestMarkup.includes('Sign in to sync'));
  assert.ok(guestMarkup.includes('Clear local'));
  assert.ok(guestMarkup.includes('id="wallpaper-search"'));
  assert.ok(guestMarkup.includes('placeholder="Search wallpapers…"'));

  // Signed-in user with pending local favorites offline/partial-error gets Retry sync
  const retryMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters: favoritesFilters,
      popularTags: [],
      resultCount: 2,
      favoritesCount: 2,
      favoritesSyncStatus: 'offline',
      pendingGuestFavoritesCount: 1,
      favoritesSyncMessage: '1 local favorite stays on this device until back online.',
      isSignedIn: true,
      onChangeFilters: noop,
      onClearFilters: noop,
      onRetryFavoritesSync: noop,
    }),
  );
  assert.ok(retryMarkup.includes('1 local favorite stays on this device until back online.'));
  assert.ok(retryMarkup.includes('Retry sync'));

  // Signed-in synced user gets Synced to your account notice
  const syncedMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters: favoritesFilters,
      popularTags: [],
      resultCount: 1,
      favoritesCount: 1,
      favoritesSyncStatus: 'synced',
      pendingGuestFavoritesCount: 0,
      isSignedIn: true,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );
  assert.ok(syncedMarkup.includes('Synced to your account'));
});
