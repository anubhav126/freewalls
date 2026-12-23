import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { PhotographerProfileView } from '../components/PhotographerProfileView';
import { WallpaperCard } from '../components/WallpaperCard';
import {
  INITIAL_VISIBLE_COUNT,
  WallpaperGrid,
  computeLoadMoreTransition,
  findWallpaperTrigger,
  getWallpaperGridClassName,
  resolveNextVisibleCount,
  restoreFocusAfterLoadMore,
  sanitizeVisibleCount,
  triggerLoadMoreBatch,
} from '../components/WallpaperGrid';
import type { WallpaperItem } from '../types/wallpaper';
import { summarizePhotographerProfile } from './photographerProfile';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const noop = () => {};

function makeWallpaper(index: number, overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  const isPortrait = index % 2 === 0;
  return {
    id: `card-${index}`,
    uploaderUid: 'uid-task10',
    uploaderName: `Photographer ${index}`,
    uploaderPhotoUrl: '',
    title: `Wallpaper ${index}`,
    description: '',
    deviceType: isPortrait ? 'phone' : 'camera',
    deviceModel: isPortrait ? 'Pixel 9 Pro' : 'Sony A7 IV',
    shutterSpeed: '1/250s',
    iso: '100',
    aperture: 'f/2.8',
    focalLength: '35mm',
    captureSettings: '35mm · f/2.8 · 1/250s · ISO 100',
    tags: ['nature'],
    imageUrl: `https://photos.example.test/wallpapers/card-${index}.jpg`,
    thumbnailUrl: `https://photos.example.test/wallpapers/card-${index}-thumb.webp`,
    previewUrl: `https://photos.example.test/wallpapers/card-${index}-preview.webp`,
    width: isPortrait ? 1080 : 3840,
    height: isPortrait ? 1920 : 2160,
    fileSizeBytes: 2_000_000,
    orientation: isPortrait ? 'portrait' : 'landscape',
    visibility: 'public',
    status: 'published',
    favoritesCount: 10 - (index % 5),
    downloadsCount: index,
    createdAtMs: 1_700_000_000_000 - index * 1000,
    source: 'firestore',
    ...overrides,
  };
}

function renderGrid(
  wallpapers: WallpaperItem[],
  overrides: Partial<Parameters<typeof WallpaperGrid>[0]> = {},
): string {
  return renderToStaticMarkup(
    createElement(WallpaperGrid, {
      wallpapers,
      totalCount: wallpapers.length,
      loading: false,
      activeTab: 'explore',
      favoriteIds: new Set<string>(),
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onClearFilters: noop,
      onOpenUpload: noop,
      onSwitchToExplore: noop,
      ...overrides,
    }),
  );
}

test('Task 10 WallpaperGrid renders mixed portrait/landscape cards in exact array order without column-first grouping', () => {
  const mixed = [
    makeWallpaper(0, { width: 1080, height: 1920, orientation: 'portrait' }),
    makeWallpaper(1, { width: 3840, height: 2160, orientation: 'landscape' }),
    makeWallpaper(2, { width: 1200, height: 2400, orientation: 'portrait' }),
    makeWallpaper(3, { width: 2000, height: 2000, orientation: 'landscape' }),
    makeWallpaper(4, { width: 4096, height: 1700, orientation: 'landscape' }),
    makeWallpaper(5, { width: 900, height: 1600, orientation: 'portrait' }),
    makeWallpaper(6, { width: 0, height: 0, orientation: 'landscape' }),
    makeWallpaper(7, { width: 1440, height: 2560, orientation: 'portrait' }),
    makeWallpaper(8, { width: 2560, height: 1440, orientation: 'landscape' }),
  ];

  const html = renderGrid(mixed);

  assert.match(html, /data-testid="wallpaper-grid"[^>]*class="grid grid-cols-3 gap-6 items-start min-w-0"/);
  assert.ok(html.includes('data-testid="wallpaper-grid" class="grid grid-cols-3 gap-6 items-start min-w-0"><article'));

  const triggerMatches = Array.from(html.matchAll(/data-wallpaper-trigger="(card-\d+)"/g)).map(
    (match) => match[1],
  );
  assert.deepEqual(
    triggerMatches,
    mixed.map((item) => item.id),
  );

  // First row (columnCount === 3) uses eager/high priority; later cards use lazy/auto
  const imgMatches = Array.from(html.matchAll(/<img[^>]*>/g)).map((match) => match[0]);
  assert.equal(imgMatches.length, 9);
  for (let i = 0; i < 3; i++) {
    assert.ok(imgMatches[i].includes('loading="eager"'), `Expected card-${i} to load eagerly`);
    assert.ok(imgMatches[i].includes('fetchPriority="high"'), `Expected card-${i} to have high priority`);
  }
  for (let i = 3; i < 9; i++) {
    assert.ok(imgMatches[i].includes('loading="lazy"'), `Expected card-${i} to load lazily`);
    assert.ok(imgMatches[i].includes('fetchPriority="auto"'), `Expected card-${i} to have auto priority`);
  }

  assert.equal(getWallpaperGridClassName(3), 'grid grid-cols-3 gap-6 items-start min-w-0');
  assert.equal(getWallpaperGridClassName(2), 'grid grid-cols-2 gap-6 items-start min-w-0');
  assert.equal(getWallpaperGridClassName(1), 'grid grid-cols-1 gap-6 items-start min-w-0');
  assert.equal(getWallpaperGridClassName(0), 'grid grid-cols-3 gap-6 items-start min-w-0');
  assert.equal(getWallpaperGridClassName(-1), 'grid grid-cols-3 gap-6 items-start min-w-0');
  assert.equal(getWallpaperGridClassName(Number.NaN), 'grid grid-cols-3 gap-6 items-start min-w-0');

  const gridSource = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'components', 'WallpaperGrid.tsx'),
    'utf8',
  );
  assert.ok(!gridSource.includes('masonryBlocks'));
  assert.ok(!gridSource.includes('shortestCol'));
});

test('Task 10 Load more button renders outside aria-hidden only when items exceed visible count', () => {
  assert.equal(INITIAL_VISIBLE_COUNT, 18);

  const emptyHtml = renderGrid([]);
  assert.doesNotMatch(emptyHtml, /data-testid="gallery-load-more"/);

  const singleHtml = renderGrid([makeWallpaper(0)]);
  assert.doesNotMatch(singleHtml, /data-testid="gallery-load-more"/);

  const exactHtml = renderGrid(Array.from({ length: 18 }, (_, i) => makeWallpaper(i)));
  assert.doesNotMatch(exactHtml, /data-testid="gallery-load-more"/);

  const nineteenHtml = renderGrid(Array.from({ length: 19 }, (_, i) => makeWallpaper(i)));
  assert.match(nineteenHtml, /data-testid="gallery-load-more"/);
  assert.ok(nineteenHtml.includes('Load more (1 remaining)'));
  assert.ok(!nineteenHtml.includes('data-wallpaper-trigger="card-18"'));

  const buttonMatch = nineteenHtml.match(/<button[^>]*data-testid="gallery-load-more"[^>]*>/);
  assert.ok(buttonMatch, 'Expected Load more button');
  assert.ok(buttonMatch[0].includes('type="button"'));
  assert.ok(buttonMatch[0].includes('min-h-11'));
  assert.ok(buttonMatch[0].includes('focus-visible:ring-2'));
  assert.ok(buttonMatch[0].includes('focus-visible:ring-blue-600'));
  assert.ok(buttonMatch[0].includes('dark:focus-visible:ring-blue-400'));
  assert.ok(buttonMatch[0].includes('focus-visible:ring-offset-2'));

  // Load more button must sit alongside (never inside) the aria-hidden="true" sentinel
  const buttonIndex = nineteenHtml.indexOf('data-testid="gallery-load-more"');
  const sentinelIndex = nineteenHtml.indexOf('<div aria-hidden="true" class="h-6 w-full"></div>');
  assert.ok(buttonIndex > -1 && sentinelIndex > buttonIndex);
  assert.match(
    nineteenHtml,
    /<div class="mt-8 flex flex-col items-center"><button[^>]*data-testid="gallery-load-more"[^>]*>Load more \(1 remaining\)<\/button><div aria-hidden="true" class="h-6 w-full"><\/div><\/div>/,
  );

  // Offline cached fallback with > 18 items still keeps Load more available
  const offlineHtml = renderGrid(
    Array.from({ length: 25 }, (_, i) => makeWallpaper(i)),
    { loadStatus: 'offline', onRetryLoad: noop },
  );
  assert.ok(offlineHtml.includes('Showing cached photos while offline.'));
  assert.ok(offlineHtml.includes('Load more (7 remaining)'));
});

test('Task 10 initialVisibleCount sanitizes boundary inputs (undefined, 0, -5, NaN, 36)', () => {
  assert.equal(sanitizeVisibleCount(undefined), 18);
  assert.equal(sanitizeVisibleCount(null as unknown as number), 18);
  assert.equal(sanitizeVisibleCount(0), 18);
  assert.equal(sanitizeVisibleCount(-5), 18);
  assert.equal(sanitizeVisibleCount(Number.NaN), 18);
  assert.equal(sanitizeVisibleCount(Number.POSITIVE_INFINITY), 18);
  assert.equal(sanitizeVisibleCount(Number.NEGATIVE_INFINITY), 18);
  assert.equal(sanitizeVisibleCount(1), 18);
  assert.equal(sanitizeVisibleCount(17), 18);
  assert.equal(sanitizeVisibleCount(18), 18);
  assert.equal(sanitizeVisibleCount(36), 36);
  assert.equal(sanitizeVisibleCount(36.9), 36);

  const fortyItems = Array.from({ length: 40 }, (_, i) => makeWallpaper(i));

  for (const invalidCount of [undefined, 0, -5, Number.NaN]) {
    const html = renderGrid(fortyItems, { initialVisibleCount: invalidCount });
    const cards = Array.from(html.matchAll(/data-testid="wallpaper-card"/g));
    assert.equal(cards.length, 18, `Expected 18 cards for initialVisibleCount=${String(invalidCount)}`);
    assert.ok(html.includes('Load more (22 remaining)'));
  }

  const restoredHtml = renderGrid(fortyItems, { initialVisibleCount: 36 });
  const restoredCards = Array.from(restoredHtml.matchAll(/data-testid="wallpaper-card"/g));
  assert.equal(restoredCards.length, 36);
  assert.ok(restoredHtml.includes('data-wallpaper-trigger="card-35"'));
  assert.ok(!restoredHtml.includes('data-wallpaper-trigger="card-36"'));
  assert.ok(restoredHtml.includes('Load more (4 remaining)'));

  const exactRestoredHtml = renderGrid(fortyItems.slice(0, 36), { initialVisibleCount: 36 });
  assert.doesNotMatch(exactRestoredHtml, /data-testid="gallery-load-more"/);
});

test('Task 10 computeLoadMoreTransition, findWallpaperTrigger, and restoreFocusAfterLoadMore handle final-batch focus handoff safely', () => {
  assert.deepEqual(computeLoadMoreTransition(18, 25), {
    currentVisible: 18,
    nextCount: 25,
    firstNewIndex: 18,
    isFinalBatch: true,
  });
  assert.deepEqual(computeLoadMoreTransition(18, 36), {
    currentVisible: 18,
    nextCount: 36,
    firstNewIndex: 18,
    isFinalBatch: true,
  });
  assert.deepEqual(computeLoadMoreTransition(18, 37), {
    currentVisible: 18,
    nextCount: 36,
    firstNewIndex: 18,
    isFinalBatch: false,
  });
  assert.deepEqual(computeLoadMoreTransition(36, 37), {
    currentVisible: 36,
    nextCount: 37,
    firstNewIndex: 36,
    isFinalBatch: true,
  });
  assert.deepEqual(computeLoadMoreTransition(0, 25), {
    currentVisible: 18,
    nextCount: 25,
    firstNewIndex: 18,
    isFinalBatch: true,
  });
  assert.deepEqual(computeLoadMoreTransition(18, 0), {
    currentVisible: 0,
    nextCount: 0,
    firstNewIndex: 0,
    isFinalBatch: true,
  });
  assert.deepEqual(computeLoadMoreTransition(Number.NaN, Number.NaN, 0), {
    currentVisible: 0,
    nextCount: 0,
    firstNewIndex: 0,
    isFinalBatch: true,
  });

  // Minimal DOM fixture testing special-character IDs and focus rules
  const specialId = 'wp/"quote&id=19';
  let focusedId: string | null = null;
  const triggerEl = {
    getAttribute: (name: string) => (name === 'data-wallpaper-trigger' ? specialId : null),
    focus: () => {
      focusedId = specialId;
    },
  } as unknown as HTMLElement;
  const container = {
    querySelectorAll: () => [triggerEl],
  } as unknown as ParentNode;

  assert.equal(findWallpaperTrigger(null, specialId), null);
  assert.equal(findWallpaperTrigger(container, ''), null);
  assert.equal(findWallpaperTrigger(container, 'missing-id'), null);
  assert.equal(findWallpaperTrigger(container, specialId), triggerEl);

  const body = { isConnected: true } as unknown as Element;
  const loadMoreButton = { isConnected: false } as unknown as Element;
  const unrelatedInput = { isConnected: true } as unknown as Element;

  // Focus dropped to document.body after button unmount -> restores onto first new trigger
  focusedId = null;
  assert.equal(
    restoreFocusAfterLoadMore({
      container,
      firstNewWallpaperId: specialId,
      loadMoreButton,
      doc: { activeElement: body, body },
    }),
    true,
  );
  assert.equal(focusedId, specialId);

  // Focus still on detached/button element -> restores onto first new trigger
  focusedId = null;
  assert.equal(
    restoreFocusAfterLoadMore({
      container,
      firstNewWallpaperId: specialId,
      loadMoreButton,
      doc: { activeElement: loadMoreButton, body },
    }),
    true,
  );
  assert.equal(focusedId, specialId);

  // Focus moved into an unrelated connected element (e.g. search or dialog) -> does not steal focus
  focusedId = null;
  assert.equal(
    restoreFocusAfterLoadMore({
      container,
      firstNewWallpaperId: specialId,
      loadMoreButton,
      doc: { activeElement: unrelatedInput, body },
    }),
    false,
  );
  assert.equal(focusedId, null);

  // Missing container / empty ID / missing trigger -> returns false safely
  assert.equal(
    restoreFocusAfterLoadMore({
      container: null,
      firstNewWallpaperId: specialId,
      loadMoreButton,
      doc: { activeElement: body, body },
    }),
    false,
  );
  assert.equal(
    restoreFocusAfterLoadMore({
      container,
      firstNewWallpaperId: 'does-not-exist',
      loadMoreButton,
      doc: { activeElement: body, body },
    }),
    false,
  );
});

test('Task 10 WallpaperCard renders single data-wallpaper-trigger, pointer-fine hover gating, and 44px tap targets', () => {
  const publishedHtml = renderToStaticMarkup(
    createElement(WallpaperCard, {
      wallpaper: makeWallpaper(0, { id: 'wp-pub' }),
      isFavorited: false,
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
    }),
  );

  const triggerMatches = Array.from(
    publishedHtml.matchAll(/data-wallpaper-trigger="([^"]+)"/g),
  );
  assert.equal(triggerMatches.length, 1);
  assert.equal(triggerMatches[0][1], 'wp-pub');
  assert.match(publishedHtml, /<a[^>]*data-wallpaper-trigger="wp-pub"/);

  // Both scrim and quick-action wrapper remain visible on touch/coarse devices and gate hover hiding on fine pointers
  assert.ok(!publishedHtml.includes('sm:opacity-0'));
  assert.ok(!publishedHtml.includes('sm:group-hover:opacity-100'));
  const gatedMatches = publishedHtml.match(
    /opacity-100 \[@media\(hover:hover\)_and_\(pointer:fine\)\]:opacity-0 \[@media\(hover:hover\)_and_\(pointer:fine\)\]:group-hover:opacity-100 \[@media\(hover:hover\)_and_\(pointer:fine\)\]:group-focus-within:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100/g,
  );
  assert.equal(gatedMatches?.length, 2);

  // Favorite & download tap targets stay 44x44px
  const tapTargets = publishedHtml.match(/\bw-11 h-11\b/g);
  assert.equal(tapTargets?.length, 2);

  // Processing & failed states keep data-wallpaper-trigger on primary button trigger
  for (const status of ['processing', 'failed'] as const) {
    const statusHtml = renderToStaticMarkup(
      createElement(WallpaperCard, {
        wallpaper: makeWallpaper(1, { id: `wp-${status}`, status }),
        isFavorited: false,
        onOpenDetail: noop,
        onToggleFavorite: noop,
        onTrackDownload: noop,
      }),
    );
    assert.match(statusHtml, new RegExp(`<button[^>]*data-wallpaper-trigger="wp-${status}"`));
  }
});

test('Task 10 PhotographerProfileView provides #gallery-results tabIndex=-1 fallback focus anchor', () => {
  const item = makeWallpaper(0, { id: 'prof-1', uploaderUid: 'uid-prof', uploaderName: 'Mira' });
  const populated = summarizePhotographerProfile([item], 'uid-prof');
  const populatedHtml = renderToStaticMarkup(
    createElement(PhotographerProfileView, {
      profile: populated,
      favoriteIds: new Set<string>(),
      onBackToGallery: noop,
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
    }),
  );
  assert.match(populatedHtml, /<section[^>]*id="gallery-results"[^>]*tabindex="-1"/i);
  assert.ok(populatedHtml.includes('data-wallpaper-trigger="prof-1"'));

  const emptyProfile = summarizePhotographerProfile([], 'uid-missing');
  const emptyHtml = renderToStaticMarkup(
    createElement(PhotographerProfileView, {
      profile: emptyProfile,
      favoriteIds: new Set<string>(),
      onBackToGallery: noop,
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
    }),
  );
  assert.match(emptyHtml, /<section[^>]*id="gallery-results"[^>]*tabindex="-1"/i);

  const customIdHtml = renderToStaticMarkup(
    createElement(PhotographerProfileView, {
      resultsId: '   ',
      profile: emptyProfile,
      favoriteIds: new Set<string>(),
      onBackToGallery: noop,
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
    }),
  );
  assert.match(customIdHtml, /<section[^>]*id="gallery-results"[^>]*tabindex="-1"/i);
});

test('Task 10 resolveNextVisibleCount preserves restored count across cache hydration and reapplies on popstate', () => {
  // Cache-to-live hydration (30 -> 80) or Favorites hydration (0 -> 45): filterKey & restoreRevision unchanged -> keeps 54
  assert.equal(
    resolveNextVisibleCount({
      prevVisibleCount: 54,
      sanitizedInitialVisibleCount: 54,
      filterKeyChanged: false,
      restoreChanged: false,
    }),
    54,
  );

  // User changed filter/orientation/tag without popstate -> resets cleanly to 18
  assert.equal(
    resolveNextVisibleCount({
      prevVisibleCount: 54,
      sanitizedInitialVisibleCount: 54,
      filterKeyChanged: true,
      restoreChanged: false,
    }),
    INITIAL_VISIBLE_COUNT,
  );

  // Browser popstate back to gallery with saved visibleCount: 54 (even alongside filterKey switch) -> restores 54
  assert.equal(
    resolveNextVisibleCount({
      prevVisibleCount: 18,
      sanitizedInitialVisibleCount: 54,
      filterKeyChanged: true,
      restoreChanged: true,
    }),
    54,
  );

  // Even if background grid had been clamped/changed earlier, bump of restoreRevision reapplies saved count
  assert.equal(
    resolveNextVisibleCount({
      prevVisibleCount: 18,
      sanitizedInitialVisibleCount: 36,
      filterKeyChanged: false,
      restoreChanged: true,
    }),
    36,
  );
});

test('Task 10 triggerLoadMoreBatch rescues focus on IntersectionObserver final batch when Load more held focus', () => {
  const wallpapers = Array.from({ length: 24 }, (_, idx) => makeWallpaper(idx));
  const loadMoreButton = { id: 'load-more-btn', focus: () => {} } as unknown as Element;
  const body = { id: 'body' } as unknown as Element;
  const searchInput = { id: 'search-input', isConnected: true } as unknown as Element;
  let focusedId: string | null = null;

  const firstNewTrigger = {
    getAttribute: (k: string) => (k === 'data-wallpaper-trigger' ? 'card-18' : null),
    focus: () => {
      focusedId = 'card-18';
    },
  } as unknown as HTMLElement;
  const gridContainer = {
    querySelectorAll: () => [firstNewTrigger],
  } as unknown as ParentNode;

  // Case 1: IntersectionObserver triggers final batch while Load more holds keyboard focus -> rescues focus to card-18
  const queuedFrames: Array<() => void> = [];
  let appliedCount = 0;
  focusedId = null;
  triggerLoadMoreBatch({
    currentVisibleCount: 18,
    wallpapers,
    triggerSource: 'observer',
    loadMoreButton,
    gridContainer,
    doc: { activeElement: loadMoreButton, body },
    scheduleFrame: (cb) => {
      queuedFrames.push(cb);
      return queuedFrames.length;
    },
    applyVisibleCount: (nextCount) => {
      appliedCount = nextCount;
    },
  });
  assert.equal(appliedCount, 24);
  assert.equal(queuedFrames.length, 1);
  // Simulate Load more unmounting -> activeElement drops to body before rAF runs
  queuedFrames[0]();
  assert.equal(focusedId, 'card-18');

  // Case 2: IntersectionObserver triggers final batch while focus is elsewhere (searchInput) -> advances without stealing focus
  queuedFrames.length = 0;
  appliedCount = 0;
  focusedId = null;
  triggerLoadMoreBatch({
    currentVisibleCount: 18,
    wallpapers,
    triggerSource: 'observer',
    loadMoreButton,
    gridContainer,
    doc: { activeElement: searchInput, body },
    scheduleFrame: (cb) => {
      queuedFrames.push(cb);
      return queuedFrames.length;
    },
    applyVisibleCount: (nextCount) => {
      appliedCount = nextCount;
    },
  });
  assert.equal(appliedCount, 24);
  assert.equal(queuedFrames.length, 0);
  assert.equal(focusedId, null);

  // Case 3: Non-final batch via button click (50 total: 18 -> 36) keeps Load more mounted -> no focus jump
  const largeSet = Array.from({ length: 50 }, (_, idx) => makeWallpaper(idx));
  queuedFrames.length = 0;
  appliedCount = 0;
  triggerLoadMoreBatch({
    currentVisibleCount: 18,
    wallpapers: largeSet,
    triggerSource: 'button',
    loadMoreButton,
    gridContainer,
    doc: { activeElement: loadMoreButton, body },
    scheduleFrame: (cb) => {
      queuedFrames.push(cb);
      return queuedFrames.length;
    },
    applyVisibleCount: (nextCount) => {
      appliedCount = nextCount;
    },
  });
  assert.equal(appliedCount, 36);
  assert.equal(queuedFrames.length, 0);

  // Case 4: Empty or already-loaded array no-ops safely
  appliedCount = 0;
  assert.equal(
    triggerLoadMoreBatch({
      currentVisibleCount: 24,
      wallpapers,
      triggerSource: 'observer',
      loadMoreButton,
      gridContainer,
      applyVisibleCount: (nextCount) => {
        appliedCount = nextCount;
      },
    }),
    null,
  );
  assert.equal(appliedCount, 0);
});
