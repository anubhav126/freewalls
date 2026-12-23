import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CAPTURED_WITH_OPTIONS,
  FilterToolbar,
  ORIENTATION_OPTIONS,
  RESET_SHEET_FILTERS,
  SORT_OPTIONS,
  getSheetFilterChipLabels,
  resolveRadioGroupNavigation,
} from '../components/FilterToolbar';
import type { SortOption, WallpaperFilterState } from '../types/wallpaper';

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
  filters: WallpaperFilterState = makeFilters(),
  defaultSheetOpen = true
): string {
  return renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [{ tag: 'minimal', count: 3 }],
      resultCount: 12,
      favoritesCount: 0,
      isSignedIn: false,
      defaultSheetOpen,
      onChangeFilters: () => {},
      onClearFilters: () => {},
    })
  );
}

test('FW-06 option definitions use unambiguous labels', () => {
  assert.deepEqual(
    SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
    [
      { value: 'newest', label: 'Newest' },
      { value: 'popular', label: 'Most Favorited' },
      { value: 'downloads', label: 'Most Downloaded' },
    ]
  );

  assert.deepEqual(
    CAPTURED_WITH_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
    [
      { value: 'all', label: 'All' },
      { value: 'camera', label: 'Camera' },
      { value: 'phone', label: 'Phone' },
    ]
  );

  assert.deepEqual(
    ORIENTATION_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
    [
      { value: 'all', label: 'All' },
      { value: 'portrait', label: 'Portrait' },
      { value: 'landscape', label: 'Landscape' },
    ]
  );

  for (const option of ORIENTATION_OPTIONS) {
    assert.notEqual(option.label, 'Phone');
    assert.notEqual(option.label, 'Desktop');
  }
});

test('FW-06 renders labeled radiogroups, ARIA radio semantics, and single-row desktop sort layout', () => {
  const html = renderToolbar(
    makeFilters({
      sortBy: 'popular',
      deviceType: 'camera',
      orientation: 'landscape',
    })
  );

  // Heading elements + aria-labelledby wiring for all 3 radiogroups
  const groupMatches = [...html.matchAll(/<h3 id="([^"]+)"[^>]*>([^<]+)<\/h3><div role="radiogroup" aria-labelledby="([^"]+)"/g)];
  assert.equal(groupMatches.length, 3);
  assert.deepEqual(
    groupMatches.map((m) => ({ headingId: m[1], label: m[2], labelledBy: m[3] })),
    [
      { headingId: groupMatches[0][1], label: 'Sort by', labelledBy: groupMatches[0][1] },
      { headingId: groupMatches[1][1], label: 'Captured with', labelledBy: groupMatches[1][1] },
      { headingId: groupMatches[2][1], label: 'Orientation', labelledBy: groupMatches[2][1] },
    ]
  );

  // No ambiguous labels anywhere in the dialog or active chips
  assert.equal(html.includes('Shot on'), false);
  assert.equal(html.includes('Screen Ratio'), false);
  assert.equal(html.includes('Ratio:'), false);
  assert.equal(html.includes('Desktop'), false);

  // All 9 radio buttons have role="radio", aria-checked, and roving tabindex
  const radioButtons = [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((m) => m[0]);
  assert.equal(radioButtons.length, 9);

  const checkedCount = radioButtons.filter(
    (tag) => tag.includes('aria-checked="true"') && tag.includes('tabindex="0"')
  ).length;
  const uncheckedCount = radioButtons.filter(
    (tag) => tag.includes('aria-checked="false"') && tag.includes('tabindex="-1"')
  ).length;
  assert.equal(checkedCount, 3);
  assert.equal(uncheckedCount, 6);

  // Single-row desktop sort classes + wrap support
  assert.ok(html.includes('sm:w-[440px]'));
  assert.ok(html.includes('flex-wrap'));
  assert.ok(html.includes('whitespace-nowrap'));
});

test('FW-06 roving tabIndex falls back to first option when filter value is unknown', () => {
  const html = renderToolbar(makeFilters({ sortBy: 'unknown' as SortOption }));
  const radioButtons = [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((m) => m[0]);
  assert.equal(radioButtons.length, 9);
  assert.ok(radioButtons[0].includes('tabindex="0"'));
  assert.ok(radioButtons[0].includes('aria-checked="false"'));
  assert.ok(radioButtons[1].includes('tabindex="-1"'));
  assert.ok(radioButtons[2].includes('tabindex="-1"'));
});

test('FW-06 resolveRadioGroupNavigation cycles and wraps arrow keys while ignoring modifiers', () => {
  // Forward wrapping
  assert.deepEqual(resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'ArrowRight' }), {
    nextIndex: 1,
    nextValue: 'popular',
  });
  assert.deepEqual(resolveRadioGroupNavigation(SORT_OPTIONS, 'downloads', { key: 'ArrowRight' }), {
    nextIndex: 0,
    nextValue: 'newest',
  });
  assert.deepEqual(resolveRadioGroupNavigation(ORIENTATION_OPTIONS, 'landscape', { key: 'ArrowDown' }), {
    nextIndex: 0,
    nextValue: 'all',
  });

  // Backward wrapping
  assert.deepEqual(resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'ArrowLeft' }), {
    nextIndex: 2,
    nextValue: 'downloads',
  });
  assert.deepEqual(resolveRadioGroupNavigation(CAPTURED_WITH_OPTIONS, 'all', { key: 'ArrowUp' }), {
    nextIndex: 2,
    nextValue: 'phone',
  });

  // Modified keys ignored
  assert.equal(
    resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'ArrowRight', ctrlKey: true }),
    null
  );
  assert.equal(
    resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'ArrowRight', metaKey: true }),
    null
  );
  assert.equal(
    resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'ArrowLeft', altKey: true }),
    null
  );
  assert.equal(
    resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'ArrowDown', shiftKey: true }),
    null
  );

  // Non-navigation keys and edge cases
  assert.equal(resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: 'Enter' }), null);
  assert.equal(resolveRadioGroupNavigation(SORT_OPTIONS, 'newest', { key: '' }), null);
  assert.equal(resolveRadioGroupNavigation([], 'newest', { key: 'ArrowRight' }), null);
  assert.deepEqual(
    resolveRadioGroupNavigation(SORT_OPTIONS, 'invalid' as SortOption, { key: 'ArrowRight' }),
    { nextIndex: 1, nextValue: 'popular' }
  );
});

test('FW-06 active filter chips and Reset state use unambiguous labels and clear all 3 groups', () => {
  assert.deepEqual(RESET_SHEET_FILTERS, {
    sortBy: 'newest',
    deviceType: 'all',
    orientation: 'all',
  });

  assert.deepEqual(getSheetFilterChipLabels(RESET_SHEET_FILTERS), {
    sort: undefined,
    deviceType: undefined,
    orientation: undefined,
  });

  assert.deepEqual(
    getSheetFilterChipLabels({
      sortBy: 'downloads',
      deviceType: 'phone',
      orientation: 'portrait',
    }),
    {
      sort: 'Sort: Most Downloaded',
      deviceType: 'Captured with: Phone',
      orientation: 'Orientation: Portrait',
    }
  );

  const activeHtml = renderToolbar(
    makeFilters({
      sortBy: 'popular',
      deviceType: 'camera',
      orientation: 'portrait',
    }),
    false
  );
  assert.ok(activeHtml.includes('Sort: Most Favorited'));
  assert.ok(activeHtml.includes('Captured with: Camera'));
  assert.ok(activeHtml.includes('Orientation: Portrait'));
  assert.equal(activeHtml.includes('Shot on:'), false);
  assert.equal(activeHtml.includes('Ratio:'), false);

  const landscapeHtml = renderToolbar(makeFilters({ orientation: 'landscape' }), false);
  assert.ok(landscapeHtml.includes('Orientation: Landscape'));

  const defaultSheetHtml = renderToolbar(makeFilters(), true);
  assert.equal(defaultSheetHtml.includes('>Reset<'), false);

  const filteredSheetHtml = renderToolbar(makeFilters({ orientation: 'portrait' }), true);
  assert.ok(filteredSheetHtml.includes('>Reset<'));
});
