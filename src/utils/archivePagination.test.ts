import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilterToolbar } from '../components/FilterToolbar';
import { WallpaperGrid } from '../components/WallpaperGrid';
import type { WallpaperFilterState, WallpaperItem } from '../types/wallpaper';
import {
  PUBLIC_ARCHIVE_PAGE_SIZE,
  appendArchivePage,
  applyInitialArchivePage,
  compareWallpapersNewestFirst,
  dedupeAndSortWallpapers,
  formatArchiveResultsCount,
  hasMoreArchiveFromRawCount,
  type ArchivePageResult,
} from './archivePagination';

const noop = () => {};

function makePhoto(id: string, createdAtMs = 1_700_000_000_000): WallpaperItem {
  return {
    id,
    uploaderUid: 'uid-test',
    uploaderName: 'Photographer',
    uploaderPhotoUrl: '',
    title: `Photo ${id}`,
    description: '',
    deviceType: 'camera',
    deviceModel: 'Sony A7 IV',
    shutterSpeed: '1/250s',
    iso: '100',
    aperture: 'f/2.8',
    focalLength: '35mm',
    captureSettings: '35mm · f/2.8 · 1/250s · ISO 100',
    tags: ['nature'],
    imageUrl: `https://example.test/${id}.jpg`,
    width: 3840,
    height: 2160,
    fileSizeBytes: 1_500_000,
    orientation: 'landscape',
    visibility: 'public',
    status: 'published',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs,
    source: 'firestore',
  };
}

test('Task 11 compareWallpapersNewestFirst and dedupeAndSortWallpapers break equal timestamps deterministically', () => {
  const equalTime = 1_700_000_123_456;
  const items = [
    makePhoto('id-c', equalTime),
    makePhoto('id-a', equalTime),
    makePhoto('id-b', equalTime),
    makePhoto('id-newer', equalTime + 5000),
    makePhoto('id-a', equalTime), // duplicate should keep latest entry cleanly without duplicating
  ];

  const sorted = dedupeAndSortWallpapers(items);
  assert.deepEqual(
    sorted.map((w) => w.id),
    ['id-newer', 'id-a', 'id-b', 'id-c'],
  );
  assert.ok(compareWallpapersNewestFirst(makePhoto('a', equalTime), makePhoto('b', equalTime)) < 0);
});

test('Task 11 multi-page archive pagination beyond 80 records reaches all items with zero duplicates or missing records', () => {
  const equalTs = 1_700_000_000_000;
  // Build 125 eligible records, some with equal timestamps spanning across the 80-item page boundary
  const catalog = Array.from({ length: 125 }, (_, i) => {
    const id = `wp-${String(i).padStart(3, '0')}`;
    const ts = i >= 75 && i <= 85 ? equalTs : equalTs - i * 1000;
    return makePhoto(id, ts);
  });

  const page1Items = catalog.slice(0, PUBLIC_ARCHIVE_PAGE_SIZE);
  const page1: ArchivePageResult<string> = {
    items: page1Items,
    rawCount: PUBLIC_ARCHIVE_PAGE_SIZE,
    cursor: page1Items[page1Items.length - 1].id,
    hasMore: hasMoreArchiveFromRawCount(PUBLIC_ARCHIVE_PAGE_SIZE),
    fromCache: false,
  };

  const state1 = applyInitialArchivePage(page1);
  assert.equal(state1.items.length, 80);
  assert.equal(state1.hasMore, true);
  assert.equal(state1.cursor, 'wp-079');
  assert.equal(state1.pagesLoaded, 1);

  // Page 2 has an overlapping boundary item (e.g., retry or concurrent write shift) and 5 skipped invalid raw docs
  const page2Items = catalog.slice(79, 125); // overlaps wp-079 intentionally to prove dedupe
  const page2: ArchivePageResult<string> = {
    items: page2Items,
    rawCount: page2Items.length,
    cursor: null,
    hasMore: hasMoreArchiveFromRawCount(page2Items.length),
    fromCache: false,
  };

  const state2 = appendArchivePage(state1, page2);
  assert.equal(state2.items.length, 125);
  assert.equal(state2.hasMore, false);
  assert.equal(state2.cursor, null);
  assert.equal(state2.pagesLoaded, 2);

  // Every catalog ID present once and only once
  const resultIds = new Set(state2.items.map((w) => w.id));
  assert.equal(resultIds.size, 125);
  for (const item of catalog) {
    assert.ok(resultIds.has(item.id), `Missing ${item.id}`);
  }
});

test('Task 11 initial SSR seed items outside page 1 cursor are preserved when archive has > 80 items and replaced when <= 80', () => {
  const ssrOnlyRecent = makePhoto('z-newest-ssr', 1_800_000_000_000);
  const page1Item = makePhoto('a-page1', 1_700_000_000_000);

  // > 80 archive: SSR item past document-ID cursor stays visible
  const largeState = applyInitialArchivePage(
    {
      items: [page1Item],
      rawCount: 80,
      cursor: 'm-cursor',
      hasMore: true,
      fromCache: false,
    },
    { ssrSeedItems: [ssrOnlyRecent] },
  );
  assert.deepEqual(
    largeState.items.map((w) => w.id),
    ['z-newest-ssr', 'a-page1'],
  );

  // <= 80 archive: exhaustive authoritative page drops deleted/stale SSR/cache items
  const smallState = applyInitialArchivePage(
    {
      items: [page1Item],
      rawCount: 1,
      cursor: null,
      hasMore: false,
      fromCache: false,
    },
    { ssrSeedItems: [ssrOnlyRecent] },
  );
  assert.deepEqual(
    smallState.items.map((w) => w.id),
    ['a-page1'],
  );
});

test('Task 11 offline cached page 1 preserves previously loaded items cleanly and rawCount controls hasMore', () => {
  const existing = [makePhoto('wp-old', 1_600_000_000_000)];
  const cachedPage = applyInitialArchivePage(
    {
      items: [makePhoto('wp-cached', 1_700_000_000_000)],
      rawCount: 1,
      cursor: null,
      hasMore: false,
      fromCache: true,
    },
    { previousItems: existing },
  );
  assert.deepEqual(
    cachedPage.items.map((w) => w.id),
    ['wp-cached', 'wp-old'],
  );

  // Even if 30 docs in a page of 80 were filtered out by public eligibility, rawCount=80 keeps hasMore=true
  assert.equal(hasMoreArchiveFromRawCount(80, 80), true);
  assert.equal(hasMoreArchiveFromRawCount(79, 80), false);
  assert.equal(hasMoreArchiveFromRawCount(0, 80), false);
});

test('Task 11 formatArchiveResultsCount communicates unfiltered and filtered counts across archive pages', () => {
  assert.equal(
    formatArchiveResultsCount({
      resultCount: 42,
      loadedArchiveCount: 42,
      hasMoreArchive: false,
      isFiltered: false,
    }),
    '42 wallpapers',
  );
  assert.equal(
    formatArchiveResultsCount({
      resultCount: 1,
      loadedArchiveCount: 1,
      hasMoreArchive: false,
      isFiltered: true,
    }),
    '1 wallpaper',
  );
  assert.equal(
    formatArchiveResultsCount({
      resultCount: 80,
      loadedArchiveCount: 80,
      hasMoreArchive: true,
      isFiltered: false,
    }),
    '80+ wallpapers',
  );
  assert.equal(
    formatArchiveResultsCount({
      resultCount: 5,
      loadedArchiveCount: 160,
      hasMoreArchive: true,
      isFiltered: true,
    }),
    '5 matching (160+ loaded)',
  );
});

test('Task 11 WallpaperGrid & FilterToolbar render archive load-more, retry, empty-filter fetch, and 80+ count states', () => {
  const filters: WallpaperFilterState = {
    searchQuery: '',
    deviceType: 'all',
    orientation: 'all',
    selectedTag: null,
    tab: 'explore',
    sortBy: 'newest',
    colorTone: 'all',
  };

  const toolbarArchiveMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [],
      resultCount: 80,
      favoritesCount: 0,
      hasMoreArchive: true,
      loadedArchiveCount: 80,
      isSignedIn: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );
  assert.ok(toolbarArchiveMarkup.includes('80+ wallpapers'));

  const toolbarFilteredMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters: { ...filters, searchQuery: 'alpine' },
      popularTags: [],
      resultCount: 3,
      favoritesCount: 0,
      hasMoreArchive: true,
      loadedArchiveCount: 160,
      isSignedIn: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );
  assert.ok(toolbarFilteredMarkup.includes('3 matching (160+ loaded)'));

  const items = Array.from({ length: 10 }, (_, idx) => makePhoto(`wp-${idx}`));
  const gridRetryMarkup = renderToStaticMarkup(
    createElement(WallpaperGrid, {
      wallpapers: items,
      totalCount: items.length,
      loading: false,
      activeTab: 'explore',
      favoriteIds: new Set<string>(),
      hasMoreArchive: true,
      loadingMoreArchive: false,
      loadMoreArchiveError: 'offline',
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onClearFilters: noop,
      onOpenUpload: noop,
      onSwitchToExplore: noop,
      onLoadMoreArchive: noop,
      onRetryLoadMoreArchive: noop,
    }),
  );
  assert.ok(gridRetryMarkup.includes('data-testid="archive-load-error"'));
  assert.ok(gridRetryMarkup.includes('Retry page load'));

  const gridFilteredEmptyMarkup = renderToStaticMarkup(
    createElement(WallpaperGrid, {
      wallpapers: [],
      totalCount: 80,
      loading: false,
      activeTab: 'explore',
      favoriteIds: new Set<string>(),
      hasMoreArchive: true,
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onClearFilters: noop,
      onOpenUpload: noop,
      onSwitchToExplore: noop,
      onLoadMoreArchive: noop,
    }),
  );
  assert.ok(gridFilteredEmptyMarkup.includes('No wallpapers match your filters'));
  assert.ok(gridFilteredEmptyMarkup.includes('Load more from archive'));
});
