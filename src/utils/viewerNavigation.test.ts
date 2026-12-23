import assert from 'node:assert/strict';
import test from 'node:test';
import type { WallpaperFilterState } from '../types/wallpaper';
import { parseLocationToRouteState } from './seo';
import {
  buildViewerHistoryStep,
  getViewerCloseDepth,
  mergeInitialRouteStateWithHistory,
  resolveGalleryReturnFocusTarget,
  resolveUnavailableCloseAction,
  resolveViewerCloseTransition,
  resolveWallpaperSelectionStatus,
  sanitizeSavedFilterState,
  serializeFilterResetKey,
} from './viewerNavigation';

const DEFAULT_FILTERS: WallpaperFilterState = {
  searchQuery: '',
  deviceType: 'all',
  orientation: 'all',
  selectedTag: null,
  colorTone: 'all',
  tab: 'explore',
  sortBy: 'newest',
};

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

test('buildViewerHistoryStep carries valid positive visibleCount and sanitizes invalid scrollY/visibleCount', () => {
  const withValidCount = buildViewerHistoryStep({
    currentState: null,
    mode: 'push',
    filters: BASE_FILTERS,
    scrollY: 920,
    visibleCount: 54,
    prevWallpaperId: null,
    nextWallpaperId: 'wall-9',
    prevPhotographerUid: null,
    nextPhotographerUid: null,
  });
  assert.equal(withValidCount.replaceBaseState?.freewallsGallery?.visibleCount, 54);
  assert.equal(withValidCount.nextState.freewallsGallery?.visibleCount, 54);
  assert.equal(withValidCount.nextState.freewallsGallery?.scrollY, 920);

  for (const badVisibleCount of [0, -18, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const step = buildViewerHistoryStep({
      currentState: null,
      mode: 'push',
      filters: BASE_FILTERS,
      scrollY: -40,
      visibleCount: badVisibleCount,
      prevWallpaperId: null,
      nextWallpaperId: 'wall-1',
      prevPhotographerUid: null,
      nextPhotographerUid: null,
    });
    assert.equal(step.replaceBaseState?.freewallsGallery?.scrollY, 0);
    assert.equal(step.nextState.freewallsGallery?.scrollY, 0);
    assert.equal('visibleCount' in (step.replaceBaseState?.freewallsGallery ?? {}), false);
    assert.equal('visibleCount' in (step.nextState.freewallsGallery ?? {}), false);
  }
});

test('sanitizeSavedFilterState rejects null, primitives, arrays, invalid enums, and extra poisoned keys', () => {
  const fallbackSnapshot = { ...DEFAULT_FILTERS };
  for (const invalid of [null, undefined, 'explore', 42, true, ['explore']]) {
    assert.deepEqual(sanitizeSavedFilterState(invalid, DEFAULT_FILTERS), DEFAULT_FILTERS);
  }
  assert.deepEqual(DEFAULT_FILTERS, fallbackSnapshot);

  const poisoned = {
    tab: 'admin',
    orientation: 'square',
    deviceType: 'tablet',
    sortBy: 'random',
    colorTone: 'neon',
    searchQuery: ['bad'],
    selectedTag: { bad: true },
    extraInjectedKey: 'evil',
  };
  const sanitized = sanitizeSavedFilterState(poisoned, BASE_FILTERS);
  assert.deepEqual(sanitized, BASE_FILTERS);
  assert.equal('extraInjectedKey' in sanitized, false);

  // Mixed valid & invalid fields: valid fields preserved, invalid fields fall back independently
  const mixed = sanitizeSavedFilterState(
    {
      tab: 'favorites',
      orientation: 'portrait',
      deviceType: 'invalid-device',
      sortBy: 'popular',
      colorTone: '  WARM ',
      searchQuery: '  misty ridge  ',
      selectedTag: ' Pine Trees!! ',
    },
    DEFAULT_FILTERS,
  );
  assert.deepEqual(mixed, {
    tab: 'favorites',
    orientation: 'portrait',
    deviceType: 'all',
    sortBy: 'popular',
    colorTone: 'warm',
    searchQuery: 'misty ridge',
    selectedTag: 'pine-trees',
  });

  // Punctuation-only tag falls back while whitespace-only tag clears to null
  assert.equal(
    sanitizeSavedFilterState({ selectedTag: '@@@' }, { ...DEFAULT_FILTERS, selectedTag: 'nature' })
      .selectedTag,
    'nature',
  );
  assert.equal(
    sanitizeSavedFilterState({ selectedTag: '   ' }, { ...DEFAULT_FILTERS, selectedTag: 'nature' })
      .selectedTag,
    null,
  );
});

test('mergeInitialRouteStateWithHistory ignores gallery history on legal and photographer routes', () => {
  const historyState = {
    freewallsGallery: {
      filters: { ...BASE_FILTERS, tab: 'favorites', sortBy: 'popular' },
      scrollY: 840,
      visibleCount: 54,
      viewerDepth: 1,
    },
  };

  for (const pathname of ['/privacy', '/terms', '/photographer/artist-7']) {
    const parsed = parseLocationToRouteState(pathname, '');
    const merged = mergeInitialRouteStateWithHistory({
      parsed,
      historyState,
      defaultFilters: DEFAULT_FILTERS,
    });
    assert.deepEqual(merged, {
      filters: DEFAULT_FILTERS,
      initialScrollY: null,
      initialVisibleCount: null,
    });
  }
});

test('mergeInitialRouteStateWithHistory preserves saved gallery filters and visibleCount on /wallpaper/:id reload', () => {
  const savedFilters: WallpaperFilterState = {
    tab: 'explore',
    orientation: 'landscape',
    selectedTag: null,
    searchQuery: 'alpine',
    colorTone: 'cool',
    deviceType: 'camera',
    sortBy: 'popular',
  };
  const historyState = {
    freewallsGallery: {
      filters: savedFilters,
      scrollY: 640,
      visibleCount: 36,
      viewerDepth: 1,
    },
  };

  const onDetailReload = mergeInitialRouteStateWithHistory({
    parsed: parseLocationToRouteState('/wallpaper/wall-42', ''),
    historyState,
    defaultFilters: DEFAULT_FILTERS,
  });
  assert.deepEqual(onDetailReload, {
    filters: savedFilters,
    initialScrollY: null,
    initialVisibleCount: 36,
  });

  // Explicit ?q= on URL overrides saved searchQuery
  const withExplicitQuery = mergeInitialRouteStateWithHistory({
    parsed: parseLocationToRouteState('/wallpaper/wall-42', '?q=ocean'),
    historyState,
    defaultFilters: DEFAULT_FILTERS,
  });
  assert.equal(withExplicitQuery.filters.searchQuery, 'ocean');
  assert.equal(withExplicitQuery.filters.orientation, 'landscape');
  assert.equal(withExplicitQuery.filters.sortBy, 'popular');

  // Direct /wallpaper/:id load without history.state falls back to default explore state
  const withoutHistory = mergeInitialRouteStateWithHistory({
    parsed: parseLocationToRouteState('/wallpaper/wall-42', ''),
    historyState: null,
    defaultFilters: DEFAULT_FILTERS,
  });
  assert.deepEqual(withoutHistory, {
    filters: DEFAULT_FILTERS,
    initialScrollY: null,
    initialVisibleCount: null,
  });
});

test('mergeInitialRouteStateWithHistory restores non-URL state on matching routes and drops stale scroll on conflicting URLs', () => {
  // 1. Reload on /desktop?q=alpine preserves sortBy, deviceType, scrollY, visibleCount
  const desktopHistory = {
    freewallsGallery: {
      filters: {
        tab: 'explore',
        orientation: 'landscape',
        selectedTag: null,
        searchQuery: 'alpine',
        colorTone: 'all',
        deviceType: 'camera',
        sortBy: 'downloads',
      },
      scrollY: 512,
      visibleCount: 54,
    },
  };
  assert.deepEqual(
    mergeInitialRouteStateWithHistory({
      parsed: parseLocationToRouteState('/desktop', '?q=alpine'),
      historyState: desktopHistory,
      defaultFilters: DEFAULT_FILTERS,
    }),
    {
      filters: {
        tab: 'explore',
        orientation: 'landscape',
        selectedTag: null,
        searchQuery: 'alpine',
        colorTone: 'all',
        deviceType: 'camera',
        sortBy: 'downloads',
      },
      initialScrollY: 512,
      initialVisibleCount: 54,
    },
  );

  // 2. Conflicting URL edit (/desktop -> /phone) drops stale scrollY & visibleCount and enforces URL
  assert.deepEqual(
    mergeInitialRouteStateWithHistory({
      parsed: parseLocationToRouteState('/phone', ''),
      historyState: desktopHistory,
      defaultFilters: DEFAULT_FILTERS,
    }),
    {
      filters: {
        ...DEFAULT_FILTERS,
        orientation: 'portrait',
      },
      initialScrollY: null,
      initialVisibleCount: null,
    },
  );

  // Conflicting query edit (/desktop?q=alpine -> /desktop?q=desert) drops stale scroll & visibleCount
  assert.deepEqual(
    mergeInitialRouteStateWithHistory({
      parsed: parseLocationToRouteState('/desktop', '?q=desert'),
      historyState: desktopHistory,
      defaultFilters: DEFAULT_FILTERS,
    }),
    {
      filters: {
        ...DEFAULT_FILTERS,
        orientation: 'landscape',
        searchQuery: 'desert',
      },
      initialScrollY: null,
      initialVisibleCount: null,
    },
  );

  // 3. Reload on / restores Favorites and My Uploads tabs cleanly
  for (const tab of ['favorites', 'uploads'] as const) {
    const tabHistory = {
      freewallsGallery: {
        filters: {
          ...DEFAULT_FILTERS,
          tab,
          deviceType: 'phone',
          sortBy: 'popular',
        },
        scrollY: 0,
        visibleCount: 36,
      },
    };
    assert.deepEqual(
      mergeInitialRouteStateWithHistory({
        parsed: parseLocationToRouteState('/', ''),
        historyState: tabHistory,
        defaultFilters: DEFAULT_FILTERS,
      }),
      {
        filters: {
          ...DEFAULT_FILTERS,
          tab,
          deviceType: 'phone',
          sortBy: 'popular',
        },
        initialScrollY: 0,
        initialVisibleCount: 36,
      },
    );

    // Editing URL to /?q=alpine while Favorites/Uploads was saved switches back to explore cleanly
    assert.deepEqual(
      mergeInitialRouteStateWithHistory({
        parsed: parseLocationToRouteState('/', '?q=alpine'),
        historyState: tabHistory,
        defaultFilters: DEFAULT_FILTERS,
      }),
      {
        filters: {
          ...DEFAULT_FILTERS,
          tab: 'explore',
          searchQuery: 'alpine',
        },
        initialScrollY: null,
        initialVisibleCount: null,
      },
    );
  }

  // 4. Poisoned scrollY / visibleCount on matching route are nulled out safely
  const poisonedNumbers = {
    freewallsGallery: {
      filters: { ...DEFAULT_FILTERS, orientation: 'landscape', sortBy: 'popular' },
      scrollY: -25,
      visibleCount: 1.5,
    },
  };
  const sanitizedNumbers = mergeInitialRouteStateWithHistory({
    parsed: parseLocationToRouteState('/desktop', ''),
    historyState: poisonedNumbers,
    defaultFilters: DEFAULT_FILTERS,
  });
  assert.equal(sanitizedNumbers.filters.sortBy, 'popular');
  assert.equal(sanitizedNumbers.initialScrollY, null);
  assert.equal(sanitizedNumbers.initialVisibleCount, null);

  const nanNumbers = {
    freewallsGallery: {
      filters: { ...DEFAULT_FILTERS, selectedTag: 'nature' },
      scrollY: Number.NaN,
      visibleCount: Number.NaN,
    },
  };
  const sanitizedNan = mergeInitialRouteStateWithHistory({
    parsed: parseLocationToRouteState('/tag/nature', ''),
    historyState: nanNumbers,
    defaultFilters: DEFAULT_FILTERS,
  });
  assert.equal(sanitizedNan.filters.selectedTag, 'nature');
  assert.equal(sanitizedNan.initialScrollY, null);
  assert.equal(sanitizedNan.initialVisibleCount, null);
});

test('resolveWallpaperSelectionStatus handles none, ready, loading, offline, and not-found states deterministically', () => {
  for (const emptyId of [null, '', '   ']) {
    assert.equal(
      resolveWallpaperSelectionStatus({
        selectedWallpaperId: emptyId,
        inFeedOrOwn: false,
        directPhotoId: null,
        directFetchState: 'not-found',
        publicFeedStatus: 'ready',
      }),
      'none',
    );
  }

  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-1',
      inFeedOrOwn: true,
      directPhotoId: null,
      directFetchState: 'idle',
      publicFeedStatus: 'loading',
    }),
    'ready',
  );

  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-2',
      inFeedOrOwn: false,
      directPhotoId: 'wall-2',
      directFetchState: 'loaded',
      publicFeedStatus: 'ready',
    }),
    'ready',
  );

  // Never mark not-found while public feed or direct fetch is still loading
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-missing',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'not-found',
      publicFeedStatus: 'loading',
    }),
    'loading',
  );
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-missing',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'loading',
      publicFeedStatus: 'ready',
    }),
    'loading',
  );

  // Confirmed not-found once loading finishes
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-missing',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'not-found',
      publicFeedStatus: 'ready',
    }),
    'not-found',
  );
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-missing',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'not-found',
      publicFeedStatus: 'offline',
    }),
    'not-found',
  );

  // Offline when direct fetch or feed is offline (and not confirmed not-found)
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-off',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'offline',
      publicFeedStatus: 'ready',
    }),
    'offline',
  );
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-off',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'idle',
      publicFeedStatus: 'offline',
    }),
    'offline',
  );

  // Non-offline network/permission failure stays 'error' (never misclassified as not-found)
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-err',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'error',
      publicFeedStatus: 'failed',
    }),
    'error',
  );

  // Retrying from offline/error keeps the modal mounted via stickyRecoveryStatus until resolved
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-off',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'loading',
      publicFeedStatus: 'loading',
      stickyRecoveryStatus: 'offline',
    }),
    'offline',
  );
  assert.equal(
    resolveWallpaperSelectionStatus({
      selectedWallpaperId: 'wall-err',
      inFeedOrOwn: false,
      directPhotoId: null,
      directFetchState: 'loading',
      publicFeedStatus: 'ready',
      stickyRecoveryStatus: 'error',
    }),
    'error',
  );
});

test('serializeFilterResetKey produces distinct canonical keys for every filter dimension', () => {
  const baseKey = serializeFilterResetKey(DEFAULT_FILTERS);
  assert.notEqual(
    serializeFilterResetKey({ ...DEFAULT_FILTERS, orientation: 'landscape' }),
    baseKey,
  );
  assert.notEqual(
    serializeFilterResetKey({ ...DEFAULT_FILTERS, selectedTag: 'minimal' }),
    baseKey,
  );
  assert.notEqual(
    serializeFilterResetKey({ ...DEFAULT_FILTERS, colorTone: 'warm' }),
    baseKey,
  );
  assert.notEqual(
    serializeFilterResetKey({ ...DEFAULT_FILTERS, sortBy: 'popular' }),
    baseKey,
  );
  assert.notEqual(
    serializeFilterResetKey({ ...DEFAULT_FILTERS, searchQuery: 'alpine' }),
    baseKey,
  );
  assert.equal(
    serializeFilterResetKey({ ...DEFAULT_FILTERS, searchQuery: '  alpine  ' }),
    serializeFilterResetKey({ ...DEFAULT_FILTERS, searchQuery: 'alpine' }),
  );
});

test('resolveUnavailableCloseAction avoids Back-button traps on direct entry and unwinds viewer stack when depth > 0', () => {
  assert.deepEqual(resolveUnavailableCloseAction({ historyState: null }), {
    action: 'replace-gallery',
  });
  assert.deepEqual(
    resolveUnavailableCloseAction({ historyState: { freewallsGallery: { viewerDepth: 0 } } }),
    { action: 'replace-gallery' },
  );
  assert.deepEqual(
    resolveUnavailableCloseAction({ historyState: { freewallsGallery: { viewerDepth: -1 } } }),
    { action: 'replace-gallery' },
  );
  assert.deepEqual(
    resolveUnavailableCloseAction({ historyState: { freewallsGallery: { viewerDepth: 1 } } }),
    { action: 'history-go', delta: -1 },
  );
  assert.deepEqual(
    resolveUnavailableCloseAction({ historyState: { freewallsGallery: { viewerDepth: 2 } } }),
    { action: 'history-go', delta: -2 },
  );
});

test('resolveGalleryReturnFocusTarget handles opener, card trigger, fallback, and selector-unsafe IDs safely', () => {
  const opener = { id: 'opener-btn' } as unknown as HTMLElement;
  const detachedOpener = { id: 'detached-btn' } as unknown as HTMLElement;
  const cardTrigger = { id: 'card-trigger' } as unknown as HTMLElement;
  const fallbackEl = { id: 'gallery-results' } as unknown as HTMLElement;
  const focusable = new Set<HTMLElement>([opener, cardTrigger, fallbackEl]);

  const canFocusElement = (el: HTMLElement | null | undefined) =>
    Boolean(el && focusable.has(el));

  // 1. Connected focusable opener wins even when doc is null
  assert.equal(
    resolveGalleryReturnFocusTarget({
      doc: null,
      opener,
      wallpaperId: 'wall-1',
      canFocusElement,
    }),
    opener,
  );

  // 2. Detached opener falls back to matching card trigger in DOM
  const docWithCard: Pick<Document, 'querySelector'> = {
    querySelector: ((selector: string) => {
      if (selector === '[data-wallpaper-trigger="wall-1"]') return cardTrigger;
      if (selector === '#gallery-results') return fallbackEl;
      return null;
    }) as Document['querySelector'],
  };
  assert.equal(
    resolveGalleryReturnFocusTarget({
      doc: docWithCard,
      opener: detachedOpener,
      wallpaperId: 'wall-1',
      canFocusElement,
    }),
    cardTrigger,
  );

  // 3. Detached opener + vanished card falls back to #gallery-results
  assert.equal(
    resolveGalleryReturnFocusTarget({
      doc: docWithCard,
      opener: detachedOpener,
      wallpaperId: 'vanished-id',
      canFocusElement,
    }),
    fallbackEl,
  );

  // 4. Selector-unsafe IDs ("a]b", 'a"b', newlines) & whitespace never throw
  const strictDoc: Pick<Document, 'querySelector'> = {
    querySelector: ((selector: string) => {
      if (selector === '#gallery-results') return fallbackEl;
      if (/[^\\][\]"\n]/.test(selector.replace(/^\[data-wallpaper-trigger="|"]$/g, ''))) {
        throw new SyntaxError(`Unescaped selector: ${selector}`);
      }
      if (selector.includes('a\\]b')) {
        throw new SyntaxError('Strict mock rejects brackets');
      }
      return null;
    }) as Document['querySelector'],
  };

  for (const unsafeId of ['a]b', 'a"b', 'a\\b', 'line1\nline2', '   ', '', null, undefined]) {
    assert.equal(
      resolveGalleryReturnFocusTarget({
        doc: strictDoc,
        opener: detachedOpener,
        wallpaperId: unsafeId,
        canFocusElement,
      }),
      fallbackEl,
    );
  }

  // 5. Escaped selector matches card when querySelector supports CSS escaping
  const escapedCard = { id: 'escaped-card' } as unknown as HTMLElement;
  focusable.add(escapedCard);
  const escapingDoc: Pick<Document, 'querySelector'> = {
    querySelector: ((selector: string) => {
      if (selector === '[data-wallpaper-trigger="a\\]b"]') return escapedCard;
      if (selector === '#gallery-results') return fallbackEl;
      return null;
    }) as Document['querySelector'],
  };
  assert.equal(
    resolveGalleryReturnFocusTarget({
      doc: escapingDoc,
      opener: detachedOpener,
      wallpaperId: 'a]b',
      canFocusElement,
    }),
    escapedCard,
  );

  // 6. Null doc with detached opener returns null cleanly
  assert.equal(
    resolveGalleryReturnFocusTarget({
      doc: null,
      opener: detachedOpener,
      wallpaperId: 'wall-1',
      canFocusElement,
    }),
    null,
  );
});
