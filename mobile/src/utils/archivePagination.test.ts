import assert from 'node:assert/strict';
import test from 'node:test';
import type { WallpaperItem } from '../types/wallpaper';
import {
  PUBLIC_ARCHIVE_PAGE_SIZE,
  appendArchivePage,
  applyInitialArchivePage,
  dedupeAndSortWallpapers,
  formatArchiveResultsCount,
  hasMoreArchiveFromRawCount,
  type ArchivePageResult,
} from './archivePagination';

function makePhoto(id: string, createdAtMs = 1_700_000_000_000): WallpaperItem {
  return {
    id,
    uploaderUid: 'uid-mobile',
    uploaderName: 'Photographer',
    uploaderPhotoUrl: '',
    title: `Mobile ${id}`,
    description: '',
    deviceType: 'phone',
    deviceModel: 'iPhone 16 Pro',
    shutterSpeed: '1/250s',
    iso: '64',
    aperture: 'f/1.78',
    focalLength: '24mm',
    captureSettings: '24mm · f/1.78 · 1/250s · ISO 64',
    tags: ['street'],
    imageUrl: `https://example.test/${id}.jpg`,
    width: 1290,
    height: 2796,
    fileSizeBytes: 2_000_000,
    orientation: 'portrait',
    visibility: 'public',
    status: 'published',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs,
  };
}

test('mobile archive pagination reaches beyond 80 records with deterministic equal-timestamp ordering and no duplicates', () => {
  const equalTs = 1_700_000_000_000;
  const catalog = Array.from({ length: 110 }, (_, idx) => {
    const id = `mob-${String(idx).padStart(3, '0')}`;
    return makePhoto(id, idx >= 75 && idx <= 85 ? equalTs : equalTs - idx * 1000);
  });

  const p1: ArchivePageResult<string> = {
    items: catalog.slice(0, PUBLIC_ARCHIVE_PAGE_SIZE),
    rawCount: PUBLIC_ARCHIVE_PAGE_SIZE,
    cursor: 'mob-079',
    hasMore: hasMoreArchiveFromRawCount(PUBLIC_ARCHIVE_PAGE_SIZE),
  };

  const state1 = applyInitialArchivePage(p1);
  assert.equal(state1.items.length, 80);
  assert.equal(state1.hasMore, true);

  const p2: ArchivePageResult<string> = {
    items: catalog.slice(79), // overlap boundary record intentionally
    rawCount: 31,
    cursor: null,
    hasMore: hasMoreArchiveFromRawCount(31),
  };
  const state2 = appendArchivePage(state1, p2);
  assert.equal(state2.items.length, 110);
  assert.equal(state2.hasMore, false);
  assert.equal(state2.pagesLoaded, 2);

  const tieBroken = dedupeAndSortWallpapers([
    makePhoto('b', equalTs),
    makePhoto('a', equalTs),
    makePhoto('b', equalTs),
  ]);
  assert.deepEqual(
    tieBroken.map((w) => w.id),
    ['a', 'b'],
  );

  assert.equal(
    formatArchiveResultsCount({
      resultCount: 4,
      loadedArchiveCount: 80,
      hasMoreArchive: true,
      isFiltered: true,
    }),
    '4 matching (80+ loaded)',
  );
});
