import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilterToolbar, computeTagScrollState } from '../components/FilterToolbar';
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
  popularTags: { tag: string; count: number }[] = [
    { tag: 'minimal', count: 5 },
    { tag: 'landscape', count: 3 },
  ]
): string {
  return renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters: makeFilters(),
      popularTags,
      resultCount: 12,
      favoritesCount: 0,
      isSignedIn: true,
      defaultSheetOpen: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    })
  );
}

test('FW-13 computeTagScrollState handles no overflow and 2px subpixel tolerance', () => {
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 320, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 280, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 322, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
});

test('FW-13 computeTagScrollState handles start, mid, and end of overflow within 2px tolerance', () => {
  // Start of overflow (just above 2px tolerance and larger overflow)
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 323, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: true, hasOverflow: true }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 600, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: true, hasOverflow: true }
  );

  // Mid-scroll (including 3px remaining, just outside 2px tolerance)
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 600, clientWidth: 320, scrollLeft: 120 }),
    { canScrollRight: true, hasOverflow: true }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 600, clientWidth: 320, scrollLeft: 277 }),
    { canScrollRight: true, hasOverflow: true }
  );

  // End of overflow (within 2px tolerance: 2px, 1px, 0px, and overscroll)
  for (const scrollLeft of [278, 279, 280, 290]) {
    assert.deepEqual(
      computeTagScrollState({ scrollWidth: 600, clientWidth: 320, scrollLeft }),
      { canScrollRight: false, hasOverflow: true }
    );
  }
});

test('FW-13 computeTagScrollState handles null, undefined, zero, negative, and non-finite inputs', () => {
  assert.deepEqual(computeTagScrollState(null), { canScrollRight: false, hasOverflow: false });
  assert.deepEqual(computeTagScrollState(undefined), { canScrollRight: false, hasOverflow: false });
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 0, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 320, clientWidth: 0, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: -10, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: Number.NaN, clientWidth: 320, scrollLeft: 0 }),
    { canScrollRight: false, hasOverflow: false }
  );
  assert.deepEqual(
    computeTagScrollState({ scrollWidth: 500, clientWidth: 320, scrollLeft: -20 }),
    { canScrollRight: true, hasOverflow: true }
  );
});

test('FW-13 FilterToolbar uses narrow search placeholder and preserves accessible label', () => {
  const markup = renderToolbar();
  const inputMatch = markup.match(/<input[^>]*id="wallpaper-search"[^>]*>/);
  assert.ok(inputMatch, 'Expected #wallpaper-search input in FilterToolbar markup');
  assert.match(inputMatch[0], /placeholder="Search wallpapers…"/);
  assert.doesNotMatch(inputMatch[0], /Search wallpapers, cameras, tags/);

  assert.match(markup, /<label[^>]*for="wallpaper-search"[^>]*>Search wallpapers<\/label>/);
});

test('FW-13 FilterToolbar renders tag strip with focus-visible:ring-2 on all tag links', () => {
  const markup = renderToolbar([
    { tag: 'minimal', count: 5 },
    { tag: 'nature', count: 4 },
    { tag: 'amoled', count: 2 },
  ]);

  assert.match(markup, /role="group"[^>]*aria-label="Filter by tag"/);

  const tagLinks = markup.match(/<a\s+[^>]*href="(?:\/|\/tag\/[^"]+)"[^>]*>/g) ?? [];
  assert.equal(tagLinks.length, 4, 'Expected All tags link plus 3 tag chip links');
  for (const linkTag of tagLinks) {
    assert.ok(linkTag.includes('focus-visible:ring-2'), `Missing focus-visible:ring-2 in ${linkTag}`);
    assert.ok(
      linkTag.includes('dark:focus-visible:ring-blue-400'),
      `Missing dark mode focus ring in ${linkTag}`
    );
  }
});
