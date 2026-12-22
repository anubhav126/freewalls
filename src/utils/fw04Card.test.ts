import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WallpaperCard, getCardDimensionDetails } from '../components/WallpaperCard';
import type { WallpaperItem } from '../types/wallpaper';

const fixtures = [
  {
    name: 'standard 4:3 image',
    width: 2048,
    height: 1536,
    dimensions: '2048 × 1536',
    aspectRatio: '4:3',
    cropMessage: 'Crop to 16:9 for native UHD',
  },
  {
    name: 'native UHD',
    width: 3840,
    height: 2160,
    dimensions: '3840 × 2160',
    aspectRatio: '16:9',
    cropMessage: '',
  },
  {
    name: 'ultrawide image',
    width: 4096,
    height: 1700,
    dimensions: '4096 × 1700',
    aspectRatio: '1024:425',
    cropMessage: 'Crop to 16:9 for native UHD',
  },
] as const;

function wallpaperFixture(width: number, height: number): WallpaperItem {
  return {
    id: 'fw04-fixture',
    uploaderUid: 'fixture',
    uploaderName: 'FW-04',
    uploaderPhotoUrl: '',
    title: 'FW-04 card dimensions',
    description: '',
    deviceType: 'camera',
    deviceModel: 'Fixture',
    shutterSpeed: '',
    iso: '',
    aperture: '',
    focalLength: '',
    captureSettings: '',
    tags: [],
    imageUrl: '/api/uploads/fw04-fixture.jpg',
    width,
    height,
    fileSizeBytes: 1,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs: 0,
    source: 'curated',
  };
}

test('FW-04 card metadata shows exact dimensions, exact ratio and crop needs', () => {
  for (const fixture of fixtures) {
    const details = getCardDimensionDetails(fixture.width, fixture.height);
    assert.equal(details.dimensions, fixture.dimensions, fixture.name);
    assert.equal(details.aspectRatio, fixture.aspectRatio, fixture.name);
    assert.equal(details.cropMessage, fixture.cropMessage, fixture.name);

    const html = renderToStaticMarkup(createElement(WallpaperCard, {
      wallpaper: wallpaperFixture(fixture.width, fixture.height),
      isFavorited: false,
      onOpenDetail: () => {},
      onToggleFavorite: () => {},
      onTrackDownload: () => {},
    }));
    assert.match(html, new RegExp(fixture.dimensions.replace(' × ', '.*')));
    assert.ok(html.includes(fixture.aspectRatio));
    if (fixture.cropMessage) {
      assert.ok(html.includes(fixture.cropMessage));
    } else {
      assert.ok(!html.includes('Crop to 16:9'));
    }
  }
});

test('FW-04 card metadata safely handles malformed and zero dimensions', () => {
  const malformed = [
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1.5,
    'bad' as unknown as number,
  ];
  for (const value of malformed) {
    assert.deepEqual(getCardDimensionDetails(value, 2160), {
      dimensions: 'Dimensions unavailable',
      aspectRatio: '',
      cropMessage: '',
    });
    assert.deepEqual(getCardDimensionDetails(3840, value), {
      dimensions: 'Dimensions unavailable',
      aspectRatio: '',
      cropMessage: '',
    });
  }

  const html = renderToStaticMarkup(createElement(WallpaperCard, {
    wallpaper: wallpaperFixture(0, 0),
    isFavorited: false,
    onOpenDetail: () => {},
    onToggleFavorite: () => {},
    onTrackDownload: () => {},
  }));
  assert.ok(html.includes('Dimensions unavailable'));
  assert.ok(!html.includes('Crop to 16:9'));
});
