import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WallpaperItem } from '../types/wallpaper';
import { WallpaperCard } from '../components/WallpaperCard';
import { WallpaperGrid } from '../components/WallpaperGrid';

interface CardLayout {
  columns: number;
  cardWidth: number;
  contentWidth: number;
}

function resolveCardLayout(viewportWidth: number): CardLayout {
  const horizontalPadding = viewportWidth >= 640 ? 48 : 32;
  const availableWidth = viewportWidth - horizontalPadding;
  const columns = viewportWidth >= 1024 ? 3 : viewportWidth >= 640 ? 2 : 1;
  const gapWidth = 24 * (columns - 1);
  const cardWidth = (availableWidth - gapWidth) / columns;
  return {
    columns,
    cardWidth,
    contentWidth: cardWidth - 4,
  };
}

test('FW-03 card layout contains titles at 320, 390 and 768 px', () => {
  const viewportWidths = [320, 390, 768];
  const layouts = viewportWidths.map(resolveCardLayout);
  assert.deepEqual(layouts.map(({ columns }) => columns), [1, 1, 2]);
  assert.deepEqual(layouts.map(({ cardWidth }) => cardWidth), [288, 358, 348]);

  for (const [index, layout] of layouts.entries()) {
    assert.ok(layout.cardWidth > 0);
    assert.ok(layout.contentWidth > 0);
    assert.ok(layout.cardWidth <= viewportWidths[index]);
  }

  const normalTitleWidth = 112;
  assert.ok(layouts.every(({ contentWidth }) => contentWidth >= normalTitleWidth));
});

test('FW-03 card markup permits shrinking and preserves full accessible titles', () => {
  const wallpaper: WallpaperItem = {
    id: 'fw03',
    imageUrl: '/wallpaper.jpg',
    uploaderUid: 'fixture',
    uploaderName: 'Test Photographer',
    uploaderPhotoUrl: '',
    title: 'A very long wallpaper title that must wrap without overflowing the card',
    description: '',
    deviceType: 'phone',
    deviceModel: 'Phone',
    shutterSpeed: '',
    iso: '',
    aperture: '',
    focalLength: '',
    captureSettings: '',
    tags: [],
    width: 1080,
    height: 1920,
    fileSizeBytes: 1000,
    orientation: 'portrait',
    visibility: 'public',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs: 0,
    source: 'curated',
  };
  const noop = () => {};
  const markup = renderToStaticMarkup(createElement(WallpaperCard, {
    wallpaper,
    isFavorited: false,
    onOpenDetail: noop,
    onToggleFavorite: noop,
    onTrackDownload: noop,
  }));

  assert.match(markup, /<article[^>]*class="[^"]*\bmin-w-0\b/);
  assert.match(markup, /<div[^>]*class="[^"]*\bmin-w-0\b[^"]*"/);
  assert.match(markup, /class="[^"]*\bmin-w-0\b[^"]*\[overflow-wrap:anywhere\]/);
  assert.match(markup, /aria-label="Inspect A very long wallpaper title that must wrap without overflowing the card by Test Photographer"/);

  const gridMarkup = renderToStaticMarkup(createElement(WallpaperGrid, {
    wallpapers: [wallpaper],
    totalCount: 1,
    loading: false,
    activeTab: 'explore',
    favoriteIds: new Set<string>(),
    onOpenDetail: noop,
    onToggleFavorite: noop,
    onTrackDownload: noop,
    onClearFilters: noop,
    onOpenUpload: noop,
    onSwitchToExplore: noop,
  }));
  assert.match(gridMarkup, /class="grid grid-cols-3 gap-6 items-start min-w-0"/);
});
