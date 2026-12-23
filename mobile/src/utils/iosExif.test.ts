import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCaptureSettingsSummary, parseNativeIosExif } from './iosExif';
import { formatPhotoAspectRatio, getOriginalPhotoFormat } from './photoDetails';
import { deriveOrientation, filterWallpapers, parseTagInput } from './wallpaperFilters';
import type { WallpaperItem } from '../types/wallpaper';

test('parseNativeIosExif extracts iPhone EXIF metadata including 35mm focal length and ISO array', () => {
  const parsed = parseNativeIosExif({
    Make: 'Apple',
    Model: 'iPhone 16 Pro',
    ExposureTime: 0.004,
    FNumber: 1.78,
    ISOSpeedRatings: [80],
    FocalLength: 6.765,
    FocalLenIn35mmFilm: 24,
  });

  assert.equal(parsed.foundAny, true);
  assert.equal(parsed.deviceType, 'phone');
  assert.equal(parsed.deviceModel, 'iPhone 16 Pro');
  assert.equal(parsed.shutterSpeed, '1/250s');
  assert.equal(parsed.aperture, 'f/1.8');
  assert.equal(parsed.iso, 'ISO 80');
  assert.equal(parsed.focalLength, '6.765mm');
  assert.equal(parsed.focalLength35mm, 24);
  assert.equal(
    buildCaptureSettingsSummary(parsed),
    '6.765mm · f/1.8 · 1/250s · ISO 80',
  );
});

test('parseNativeIosExif reads nested iOS {TIFF} and {Exif} camera dictionaries', () => {
  const parsed = parseNativeIosExif({
    '{TIFF}': { Make: 'SONY', Model: 'ILCE-7RM5' },
    '{Exif}': {
      ExposureTime: 2.5,
      FNumber: 5.6,
      PhotographicSensitivity: 100,
      FocalLength: 35,
    },
  });

  assert.equal(parsed.foundAny, true);
  assert.equal(parsed.deviceType, 'camera');
  assert.equal(parsed.deviceModel, 'SONY ILCE-7RM5');
  assert.equal(parsed.shutterSpeed, '2.5s');
  assert.equal(parsed.aperture, 'f/5.6');
  assert.equal(parsed.iso, 'ISO 100');
  assert.equal(parsed.focalLength, '35mm');
});

test('mobile tag parsing, orientation, and filtering work accurately', () => {
  assert.deepEqual(parseTagInput('Nature, #Minimal, nature'), ['nature', 'minimal']);
  assert.equal(deriveOrientation(3024, 4032), 'portrait');
  assert.equal(deriveOrientation(4032, 3024), 'landscape');

  const sample: WallpaperItem[] = [
    {
      id: '1',
      uploaderUid: 'u1',
      uploaderName: 'Anubhav',
      uploaderPhotoUrl: '',
      title: 'Spiti Mountain',
      description: '',
      deviceType: 'phone',
      deviceModel: 'iPhone 13 Pro',
      shutterSpeed: '1/1000s',
      iso: 'ISO 50',
      aperture: 'f/1.5',
      focalLength: '26mm',
      captureSettings: '26mm · f/1.5 · 1/1000s · ISO 50',
      tags: ['nature'],
      imageUrl: 'https://abc.public.blob.vercel-storage.com/wallpapers/u1/spiti.jpg',
      width: 3024,
      height: 4032,
      fileSizeBytes: 2400000,
      orientation: 'portrait',
      visibility: 'public',
      favoritesCount: 1,
      downloadsCount: 0,
      createdAtMs: 1000,
    },
  ];

  const found = filterWallpapers(
    sample,
    {
      searchQuery: 'spiti',
      deviceType: 'phone',
      orientation: 'portrait',
      selectedTag: 'nature',
      tab: 'explore',
      sortBy: 'newest',
    },
    new Set(),
    null,
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].id, '1');

  const desktopOnly = filterWallpapers(
    sample,
    {
      searchQuery: '',
      deviceType: 'all',
      orientation: 'landscape',
      selectedTag: null,
      tab: 'explore',
      sortBy: 'newest',
    },
    new Set(),
    null,
  );
  assert.equal(desktopOnly.length, 0);

  const wideItem: WallpaperItem = {
    ...sample[0],
    id: '2',
    width: 3840,
    height: 2160,
    orientation: 'landscape',
  };
  const desktopFound = filterWallpapers(
    [...sample, wideItem],
    {
      searchQuery: '',
      deviceType: 'all',
      orientation: 'landscape',
      selectedTag: null,
      tab: 'explore',
      sortBy: 'newest',
    },
    new Set(),
    null,
  );
  assert.deepEqual(
    desktopFound.map((w) => w.id),
    ['2'],
  );
});

test('native EXIF keeps equivalent-only values separate and rejects unknown equivalents', () => {
  const parsed = parseNativeIosExif({ '{Exif}': { FocalLengthIn35mmFilm: '24' } });
  assert.equal(parsed.focalLength, null);
  assert.equal(parsed.focalLength35mm, 24);
  assert.equal(parsed.foundAny, true);

  for (const malformed of [undefined, null, '', '  ', -1, 0, 1.2, 65536, Infinity, {}, [[35]]]) {
    const fallback = parseNativeIosExif({ FocalLength: 35, FocalLenIn35mmFilm: malformed });
    assert.equal(fallback.focalLength, '35mm');
    assert.equal(fallback.focalLength35mm, null);
  }
  assert.equal(parseNativeIosExif(null).foundAny, false);
});

test('native photo details use the original format and respect decoded orientation', () => {
  assert.equal(getOriginalPhotoFormat('https://example.test/photo.HEIF?ext=.jpg'), 'HEIF');
  assert.equal(getOriginalPhotoFormat('data:image/jpeg;base64,abcd'), 'JPEG');
  assert.equal(getOriginalPhotoFormat('https://example.test/no-extension'), null);
  assert.equal(formatPhotoAspectRatio({ width: 4032, height: 3024 }, { width: 720, height: 960 }), '3:4');
  assert.equal(formatPhotoAspectRatio({ width: 4032, height: 3024 }, { width: 956, height: 717 }), '4:3');
  assert.equal(formatPhotoAspectRatio({ width: 0, height: 0 }), null);
});
