import assert from 'node:assert/strict';
import test from 'node:test';
import type { WallpaperFilterState } from '../types/wallpaper';
import {
  buildViewerHistoryStep,
  getViewerCloseDepth,
  resolveViewerCloseTransition,
} from './viewerNavigation';

const BASE_FILTERS: WallpaperFilterState = {
  searchQuery: 'alpine',
  deviceType: 'camera',
  orientation: 'landscape',
  selectedTag: null,
  colorTone: 'cool',
  tab: 'explore',
  sortBy: 'newest',
};

test('getViewerCloseDepth validates positive integer depths and ignores malformed states', () => {
  assert.equal(getViewerCloseDepth(null), 0);
  assert.equal(getViewerCloseDepth(undefined), 0);
  assert.equal(getViewerCloseDepth({}), 0);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: 0 } }), 0);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: -2 } }), 0);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: 1.5 } }), 0);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: Number.NaN } }), 0);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: '2' } }), 0);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: 1 } }), 1);
  assert.equal(getViewerCloseDepth({ freewallsGallery: { viewerDepth: 3 } }), 3);
});

test('sequential gallery -> profile -> back -> reopen at new scroll -> related photos unwinds cleanly (M-0012/M-0015)', () => {
  // 1. Navigate from gallery (scrollY: 180) into a photographer profile -> captures base scrollY: 180
  const toProfile = buildViewerHistoryStep({
    currentState: null,
    mode: 'push',
    filters: BASE_FILTERS,
    scrollY: 180,
    prevWallpaperId: null,
    nextWallpaperId: null,
    prevPhotographerUid: null,
    nextPhotographerUid: 'artist-1',
  });
  assert.equal(toProfile.replaceBaseState?.freewallsGallery?.scrollY, 180);
  assert.equal(toProfile.replaceBaseState?.freewallsGallery?.viewerDepth, 0);
  assert.equal(toProfile.nextState.freewallsGallery?.viewerDepth, 0);

  // 2. After Back from profile, user scrolls gallery to 640 and opens wallpaper-1
  const openFirstViewer = buildViewerHistoryStep({
    currentState: toProfile.replaceBaseState,
    mode: 'push',
    filters: BASE_FILTERS,
    scrollY: 640,
    prevWallpaperId: null,
    nextWallpaperId: 'wall-1',
    prevPhotographerUid: null,
    nextPhotographerUid: null,
  });
  assert.equal(openFirstViewer.replaceBaseState?.freewallsGallery?.scrollY, 640);
  assert.equal(openFirstViewer.replaceBaseState?.freewallsGallery?.viewerDepth, 0);
  assert.equal(openFirstViewer.nextState.freewallsGallery?.viewerDepth, 1);

  // 3. Navigate deeper to a related wallpaper -> depth increments to 2 without overwriting base 640
  const openRelated = buildViewerHistoryStep({
    currentState: openFirstViewer.nextState,
    mode: 'push',
    filters: BASE_FILTERS,
    scrollY: 640,
    prevWallpaperId: 'wall-1',
    nextWallpaperId: 'wall-2',
    prevPhotographerUid: null,
    nextPhotographerUid: null,
  });
  assert.equal(openRelated.replaceBaseState, null);
  assert.equal(openRelated.nextState.freewallsGallery?.viewerDepth, 2);

  // 4. Close via X / Escape / Backdrop -> unwinds by -2 back to base entry (scrollY: 640, depth: 0)
  assert.deepEqual(
    resolveViewerCloseTransition({
      historyState: openRelated.nextState,
      suppressHistoryUnwind: false,
    }),
    { action: 'history-go', delta: -2 },
  );
});

test('navigating from viewer via tag, query, photographer, or terms suppresses history.go unwind race', () => {
  const viewerState = { freewallsGallery: { filters: BASE_FILTERS, scrollY: 420, viewerDepth: 2 } };
  assert.deepEqual(
    resolveViewerCloseTransition({
      historyState: viewerState,
      suppressHistoryUnwind: true,
    }),
    { action: 'clear-selection' },
  );

  // Deep-linked direct wallpaper entry (depth: 0) clears selection without history.go(-0)
  assert.deepEqual(
    resolveViewerCloseTransition({
      historyState: null,
      suppressHistoryUnwind: false,
    }),
    { action: 'clear-selection' },
  );
});
