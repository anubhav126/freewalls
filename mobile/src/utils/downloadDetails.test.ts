import test from 'node:test';
import assert from 'node:assert/strict';
import type { WallpaperItem } from '../types/wallpaper';
import { computeLockedCropPlan } from './cropExport';
import {
  buildDownloadVariantOptions,
  estimateJpegCopyBytes,
} from './downloadDetails';

function wallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'wallpaper-1',
    uploaderUid: 'uid',
    uploaderName: 'Photographer',
    uploaderPhotoUrl: '',
    title: 'Test',
    description: '',
    deviceType: 'phone',
    deviceModel: 'iPhone',
    shutterSpeed: '',
    iso: '',
    aperture: '',
    focalLength: '',
    captureSettings: '',
    tags: [],
    imageUrl: 'https://cdn.example.com/photo.heic',
    width: 4000,
    height: 3000,
    fileSizeBytes: 2_700_000,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs: 1,
    ...overrides,
  };
}

test('download details distinguish exact original bytes and estimated JPEG/crop sizes', () => {
  const cropPlan = computeLockedCropPlan({
    sourceWidth: 4000,
    sourceHeight: 3000,
    orientation: 'landscape',
    presetId: '16:9',
  });
  assert.ok(cropPlan);

  const variants = buildDownloadVariantOptions({
    wallpaper: wallpaper(),
    jpegConversionAvailable: true,
    cropPlan,
  });

  assert.equal(variants.original.format, 'HEIC');
  assert.equal(variants.original.sizeText, '2.6 MB');
  assert.equal(variants.original.sizePrecisionLabel, 'Exact size');
  assert.equal(variants.jpeg.available, true);
  assert.equal(variants.jpeg.sizePrecisionLabel, 'Est. size');
  assert.equal(variants.crop.available, true);
  assert.equal(variants.crop.format, 'JPEG');
  assert.equal(variants.crop.dimensions, '4000 × 2250');
  assert.equal(variants.crop.sizePrecisionLabel, 'Est. size');
});

test('download details handle missing dimensions and malformed URLs cleanly', () => {
  const variants = buildDownloadVariantOptions({
    wallpaper: wallpaper({
      imageUrl: 'https://cdn.example.com/%E0%A4%A',
      width: 0,
      height: Number.NaN,
      fileSizeBytes: -1,
    }),
  });

  assert.equal(variants.original.format, 'ORIGINAL');
  assert.equal(variants.original.dimensions, 'Original');
  assert.equal(variants.original.sizeText, '—');
  assert.equal(variants.original.sizePrecisionLabel, 'Size unknown');
  assert.equal(variants.jpeg.available, false);
  assert.equal(variants.crop.available, false);
});

test('JPEG byte estimates stay bounded for zero, maximum, and oversized inputs', () => {
  assert.equal(estimateJpegCopyBytes(0, 0), 0);
  assert.equal(estimateJpegCopyBytes(1, 1), 1024);
  assert.equal(estimateJpegCopyBytes(100_000, 100_000), 80 * 1024 * 1024);
  assert.equal(estimateJpegCopyBytes(4000, 3000, -1), 2_640_000);
});
