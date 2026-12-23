import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilterToolbar, clearSearchQueryAndFocus } from '../components/FilterToolbar';
import { WallpaperGrid } from '../components/WallpaperGrid';
import type { WallpaperFilterState } from '../types/wallpaper';

const noop = () => {};

function makeFilters(patch: Partial<WallpaperFilterState> = {}): WallpaperFilterState {
  return {
    searchQuery: '',
    deviceType: 'all',
    orientation: 'all',
    selectedTag: null,
    tab: 'explore',
    sortBy: 'newest',
    ...patch,
  };
}

function renderToolbar(
  filters: WallpaperFilterState,
  resultCount: number,
  favoritesCount = 0
): string {
  return renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [{ tag: 'minimal', count: 3 }],
      resultCount,
      favoritesCount,
      isSignedIn: true,
      defaultSheetOpen: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    })
  );
}

test('FW-08 #wallpaper-search suppresses native browser search cancel and decoration controls', () => {
  const markup = renderToolbar(makeFilters(), 12);
  const inputMatch = markup.match(/<input[^>]*id="wallpaper-search"[^>]*>/);
  assert.ok(inputMatch, 'Expected #wallpaper-search input in FilterToolbar markup');

  const decodedInputTag = inputMatch[0].replaceAll('&amp;', '&');
  assert.match(decodedInputTag, /type="search"/);
  assert.ok(decodedInputTag.includes('[&::-webkit-search-cancel-button]:appearance-none'));
  assert.ok(decodedInputTag.includes('[&::-webkit-search-cancel-button]:hidden'));
  assert.ok(decodedInputTag.includes('[&::-webkit-search-decoration]:hidden'));
  assert.ok(decodedInputTag.includes('[&::-ms-clear]:hidden'));
});

test('FW-08 Clear search query button appears only when searchQuery is non-empty', () => {
  const emptyMarkup = renderToolbar(makeFilters({ searchQuery: '' }), 12);
  assert.doesNotMatch(emptyMarkup, /aria-label="Clear search query"/);
  assert.match(emptyMarkup, />\/<\/kbd>/);

  for (const query of ['mountain', '   ']) {
    const activeMarkup = renderToolbar(makeFilters({ searchQuery: query }), 12);
    assert.match(activeMarkup, /aria-label="Clear search query"/);
    assert.doesNotMatch(activeMarkup, />\/<\/kbd>/);
  }
});

test('FW-08 clearSearchQueryAndFocus clears only searchQuery, preserves other filters, and restores focus', () => {
  let state: WallpaperFilterState = makeFilters({
    searchQuery: 'alpine',
    orientation: 'portrait',
    deviceType: 'camera',
    selectedTag: 'minimal',
    sortBy: 'popular',
  });
  let focusCalls = 0;

  clearSearchQueryAndFocus(
    (patch) => {
      state = { ...state, ...patch };
    },
    {
      focus: () => {
        focusCalls += 1;
      },
    }
  );

  assert.equal(state.searchQuery, '');
  assert.equal(state.orientation, 'portrait');
  assert.equal(state.deviceType, 'camera');
  assert.equal(state.selectedTag, 'minimal');
  assert.equal(state.sortBy, 'popular');
  assert.equal(focusCalls, 1);

  // Null/undefined input ref edge cases must not throw and must still clear searchQuery
  let patchCount = 0;
  clearSearchQueryAndFocus(() => {
    patchCount += 1;
  }, null);
  clearSearchQueryAndFocus(() => {
    patchCount += 1;
  }, undefined);
  assert.equal(patchCount, 2);
});

test('FW-08 avoids duplicate reset buttons when Explore has 0 results and active filters', () => {
  const activeFilters = makeFilters({
    tab: 'explore',
    searchQuery: 'nonexistent',
    orientation: 'landscape',
    selectedTag: 'minimal',
  });

  const toolbarMarkup = renderToolbar(activeFilters, 0);
  assert.doesNotMatch(toolbarMarkup, /aria-label="Reset all filters"/);
  assert.doesNotMatch(toolbarMarkup, />Reset all<\/button>/);
  assert.doesNotMatch(toolbarMarkup, />Reset filters<\/button>/);

  const gridMarkup = renderToStaticMarkup(
    createElement(WallpaperGrid, {
      wallpapers: [],
      totalCount: 10,
      loading: false,
      activeTab: 'explore',
      favoriteIds: new Set<string>(),
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onClearFilters: noop,
      onOpenUpload: noop,
      onSwitchToExplore: noop,
    })
  );

  assert.match(gridMarkup, /No wallpapers match your filters/);
  assert.match(gridMarkup, />Reset all filters<\/button>/);
  assert.doesNotMatch(gridMarkup, />Reset Filters<\/button>/);
});

test('FW-08 FilterToolbar shows Reset all when resultCount > 0 or non-explore tab has active filters', () => {
  const inactiveMarkup = renderToolbar(makeFilters({ tab: 'explore' }), 12);
  assert.doesNotMatch(inactiveMarkup, /aria-label="Reset all filters"/);
  assert.doesNotMatch(inactiveMarkup, />Reset all<\/button>/);

  for (const count of [1, 12]) {
    const activeExploreMarkup = renderToolbar(
      makeFilters({ tab: 'explore', selectedTag: 'minimal' }),
      count
    );
    assert.match(activeExploreMarkup, /aria-label="Reset all filters"/);
    assert.match(activeExploreMarkup, />Reset all<\/button>/);
  }

  const uploadsZeroMarkup = renderToolbar(
    makeFilters({ tab: 'uploads', searchQuery: 'sunset' }),
    0
  );
  assert.match(uploadsZeroMarkup, /aria-label="Reset all filters"/);
  assert.match(uploadsZeroMarkup, />Reset all<\/button>/);

  const favoritesZeroMarkup = renderToolbar(
    makeFilters({ tab: 'favorites', orientation: 'portrait' }),
    0,
    10
  );
  assert.match(favoritesZeroMarkup, /aria-label="Reset all filters"/);
  assert.match(favoritesZeroMarkup, />Reset all<\/button>/);
});
