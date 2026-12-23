import assert from 'node:assert/strict';
import test from 'node:test';
import type { WallpaperItem } from '../types/wallpaper';
import { getReplacementCaptureMetadata } from './iosExif';
import {
  formatPhotoAspectRatio,
  formatRawFocalLength,
  getOriginalPhotoFormat,
  normalizeFocalLength35mm,
} from './photoDetails';
import { selectRelatedWallpapers } from './relatedWallpapers';

function makeMobileWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'w-base',
    uploaderUid: 'artist-1',
    uploaderName: 'Aarav',
    uploaderPhotoUrl: '',
    title: 'Mountain Dawn',
    description: '',
    deviceType: 'camera',
    deviceModel: 'Sony ILCE-7RM5',
    shutterSpeed: '1/250s',
    iso: 'ISO 100',
    aperture: 'f/2.8',
    focalLength: '35mm',
    focalLength35mm: 35,
    captureSettings: '35mm · f/2.8 · 1/250s · ISO 100',
    tags: ['mountains', 'dawn'],
    imageUrl: 'https://proj.public.blob.vercel-storage.com/wallpapers/artist-1/clean-base.jpg',
    thumbnailUrl: 'https://proj.public.blob.vercel-storage.com/wallpapers/artist-1/thumb-base.webp',
    previewUrl: 'https://proj.public.blob.vercel-storage.com/wallpapers/artist-1/preview-base.webp',
    status: 'published',
    width: 3840,
    height: 2160,
    fileSizeBytes: 2_000_000,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 5,
    downloadsCount: 12,
    createdAtMs: 1000,
    ...overrides,
  };
}

test('photoDetails handles boundary numeric values, format labels, and decoded aspect flips', () => {
  assert.equal(normalizeFocalLength35mm(0), null);
  assert.equal(normalizeFocalLength35mm(-5), null);
  assert.equal(normalizeFocalLength35mm(65536), null);
  assert.equal(normalizeFocalLength35mm(24.5), null);
  assert.equal(normalizeFocalLength35mm(1), 1);
  assert.equal(normalizeFocalLength35mm(65535), 65535);

  assert.equal(formatRawFocalLength(0), null);
  assert.equal(formatRawFocalLength(Number.NaN), null);
  assert.equal(formatRawFocalLength(6.8604), '6.86mm');

  assert.equal(formatPhotoAspectRatio({ width: 0, height: 1080 }), null);
  assert.equal(formatPhotoAspectRatio({ width: 3840, height: 2160 }), '16:9');
  assert.equal(
    formatPhotoAspectRatio({ width: 4032, height: 3024 }, { width: 720, height: 960 }),
    '3:4',
  );

  assert.equal(getOriginalPhotoFormat('https://cdn.test/img.JPG?w=1#hash'), 'JPEG');
  assert.equal(getOriginalPhotoFormat('https://cdn.test/img.HEIC'), 'HEIC');
  assert.equal(getOriginalPhotoFormat('https://cdn.test/img.svg'), null);
  assert.equal(getOriginalPhotoFormat(''), null);
});

test('getReplacementCaptureMetadata resets EXIF fields cleanly on EXIF-less replacement', () => {
  const emptyReplacement = getReplacementCaptureMetadata(null);
  assert.equal(emptyReplacement.deviceType, 'camera');
  assert.equal(emptyReplacement.deviceModel, 'Unknown device');
  assert.equal(emptyReplacement.shutterSpeed, '');
  assert.equal(emptyReplacement.iso, '');
  assert.equal(emptyReplacement.aperture, '');
  assert.equal(emptyReplacement.focalLength, '');
  assert.equal(emptyReplacement.focalLength35mm, undefined);
  assert.equal(emptyReplacement.captureSettings, '');
});

test('selectRelatedWallpapers excludes current/private/processing items and ranks by shared tags + author', () => {
  const current = makeMobileWallpaper({ id: 'cur', uploaderUid: 'u1', tags: ['alpine', 'snow'] });
  const twoTagsSameUser = makeMobileWallpaper({
    id: 'best',
    uploaderUid: 'u1',
    tags: ['alpine', 'snow'],
  });
  const oneTagOtherUser = makeMobileWallpaper({
    id: 'tag-hit',
    uploaderUid: 'u2',
    tags: ['alpine'],
  });
  const privateItem = makeMobileWallpaper({
    id: 'priv',
    visibility: 'private',
    tags: ['alpine', 'snow'],
  });
  const processingItem = makeMobileWallpaper({
    id: 'proc',
    status: 'processing',
    tags: ['alpine', 'snow'],
  });
  const unrelated = makeMobileWallpaper({
    id: 'other',
    uploaderUid: 'u9',
    tags: ['neon'],
  });

  const ranked = selectRelatedWallpapers(
    [current, oneTagOtherUser, privateItem, processingItem, unrelated, twoTagsSameUser],
    current,
    4,
  );
  assert.deepEqual(
    ranked.map((w) => w.id),
    ['best', 'tag-hit'],
  );
  assert.deepEqual(selectRelatedWallpapers([], current, 4), []);
  assert.deepEqual(selectRelatedWallpapers([twoTagsSameUser], current, 0), []);
  assert.deepEqual(selectRelatedWallpapers([twoTagsSameUser], current, Number.NaN), []);
});
