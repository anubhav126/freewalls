import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSearchRouteUrl,
  parseLocationToRouteState,
  resolveHistoryNavigationMode,
} from './seo';

test('buildSearchRouteUrl builds shareable ?q= URLs for home, desktop, phone, and tag routes', () => {
  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'all',
        selectedTag: null,
        searchQuery: 'coorg',
      },
    }),
    '/?q=coorg',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'landscape',
        selectedTag: null,
        searchQuery: 'mist',
      },
    }),
    '/desktop?q=mist',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'portrait',
        selectedTag: null,
        searchQuery: 'amoled',
      },
    }),
    '/phone?q=amoled',
  );

  const tagUrl = buildSearchRouteUrl({
    filters: {
      tab: 'explore',
      orientation: 'all',
      selectedTag: 'nature',
      searchQuery: 'pine tree',
    },
  });
  assert.equal(tagUrl, '/tag/nature?q=pine+tree');

  const [pathname, rawSearch = ''] = tagUrl.split('?');
  const parsed = parseLocationToRouteState(pathname, `?${rawSearch}`);
  assert.equal(parsed.selectedTag, 'nature');
  assert.equal(parsed.searchQuery, 'pine tree');
  assert.equal(parsed.wallpaperId, null);
  assert.equal(parsed.legalDoc, null);
});

test('buildSearchRouteUrl removes ?q= when searchQuery is empty or whitespace-only', () => {
  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'landscape',
        selectedTag: null,
        searchQuery: '',
      },
      currentSearch: '?q=mist',
    }),
    '/desktop',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'landscape',
        selectedTag: null,
        searchQuery: '   \t  ',
      },
      currentSearch: '?q=mist',
    }),
    '/desktop',
  );
});

test('buildSearchRouteUrl drops ?q= on wallpaper detail while Back to /?q=coorg restores searchQuery', () => {
  const detailUrl = buildSearchRouteUrl({
    filters: {
      tab: 'explore',
      orientation: 'all',
      selectedTag: null,
      searchQuery: 'coorg',
    },
    selectedWallpaperId: 'wp-123',
    currentSearch: '?q=coorg&utm_source=x',
  });
  assert.equal(detailUrl, '/wallpaper/wp-123');

  const galleryUrl = buildSearchRouteUrl({
    filters: {
      tab: 'explore',
      orientation: 'all',
      selectedTag: null,
      searchQuery: 'coorg',
    },
  });
  assert.equal(galleryUrl, '/?q=coorg');

  const [pathname, rawSearch = ''] = galleryUrl.split('?');
  const restored = parseLocationToRouteState(pathname, `?${rawSearch}`);
  assert.equal(restored.searchQuery, 'coorg');
  assert.equal(restored.wallpaperId, null);
});

test('buildSearchRouteUrl preserves unrelated query parameters while stripping legacy w and stale q', () => {
  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'all',
        selectedTag: null,
        searchQuery: 'coorg',
      },
      currentSearch: '?utm_source=x&w=legacy123&q=old',
    }),
    '/?utm_source=x&q=coorg',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'landscape',
        selectedTag: null,
        searchQuery: '   ',
      },
      currentSearch: '?utm_source=x&w=legacy123&q=old',
    }),
    '/desktop?utm_source=x',
  );
});

test('buildSearchRouteUrl handles legal docs, non-explore tabs, and empty wallpaper ids', () => {
  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'all',
        selectedTag: null,
        searchQuery: 'coorg',
      },
      legalDoc: 'privacy',
      selectedWallpaperId: 'wp-123',
      currentSearch: '?utm_source=x',
    }),
    '/privacy',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'all',
        selectedTag: null,
        searchQuery: 'coorg',
      },
      legalDoc: 'terms',
    }),
    '/terms',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'favorites',
        orientation: 'landscape',
        selectedTag: 'nature',
        searchQuery: 'coorg',
      },
      currentSearch: '?q=old',
    }),
    '/',
  );

  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'all',
        selectedTag: null,
        searchQuery: 'coorg',
      },
      selectedWallpaperId: '   ',
    }),
    '/?q=coorg',
  );
});

test('resolveHistoryNavigationMode returns none when currentFullUrl equals targetFullUrl', () => {
  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/?q=coorg',
      targetFullUrl: '/?q=coorg',
      prevPathname: '/',
      nextPathname: '/',
      prevWallpaperId: null,
      nextWallpaperId: null,
      prevLegalDoc: null,
      nextLegalDoc: null,
    }),
    'none',
  );
});

test('resolveHistoryNavigationMode returns replace while typing or clearing ?q= on the same path', () => {
  const keystrokePairs: Array<[string, string]> = [
    ['/', '/?q=c'],
    ['/?q=c', '/?q=co'],
    ['/?q=co', '/?q=coo'],
    ['/?q=coo', '/?q=coorg'],
    ['/?q=coorg', '/'],
  ];

  for (const [currentFullUrl, targetFullUrl] of keystrokePairs) {
    assert.equal(
      resolveHistoryNavigationMode({
        currentFullUrl,
        targetFullUrl,
        prevPathname: '/',
        nextPathname: '/',
        prevWallpaperId: null,
        nextWallpaperId: null,
        prevLegalDoc: null,
        nextLegalDoc: null,
      }),
      'replace',
    );
  }

  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/desktop?q=mist',
      targetFullUrl: '/desktop',
      prevPathname: '/desktop',
      nextPathname: '/desktop',
      prevWallpaperId: null,
      nextWallpaperId: null,
      prevLegalDoc: null,
      nextLegalDoc: null,
    }),
    'replace',
  );
});

test('resolveHistoryNavigationMode returns push when opening a wallpaper, switching routes, or opening legal docs', () => {
  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/?q=coorg',
      targetFullUrl: '/wallpaper/wp-123',
      prevPathname: '/',
      nextPathname: '/wallpaper/wp-123',
      prevWallpaperId: null,
      nextWallpaperId: 'wp-123',
      prevLegalDoc: null,
      nextLegalDoc: null,
    }),
    'push',
  );

  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/wallpaper/wp-123',
      targetFullUrl: '/?q=coorg',
      prevPathname: '/wallpaper/wp-123',
      nextPathname: '/',
      prevWallpaperId: 'wp-123',
      nextWallpaperId: null,
      prevLegalDoc: null,
      nextLegalDoc: null,
    }),
    'push',
  );

  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/',
      targetFullUrl: '/desktop',
      prevPathname: '/',
      nextPathname: '/desktop',
      prevWallpaperId: null,
      nextWallpaperId: null,
      prevLegalDoc: null,
      nextLegalDoc: null,
    }),
    'push',
  );

  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/',
      targetFullUrl: '/tag/nature',
      prevPathname: '/',
      nextPathname: '/tag/nature',
      prevWallpaperId: null,
      nextWallpaperId: null,
      prevLegalDoc: null,
      nextLegalDoc: null,
    }),
    'push',
  );

  assert.equal(
    resolveHistoryNavigationMode({
      currentFullUrl: '/',
      targetFullUrl: '/privacy',
      prevPathname: '/',
      nextPathname: '/privacy',
      prevWallpaperId: null,
      nextWallpaperId: null,
      prevLegalDoc: null,
      nextLegalDoc: 'privacy',
    }),
    'push',
  );
});
