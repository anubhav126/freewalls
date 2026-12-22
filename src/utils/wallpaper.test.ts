import test from 'node:test';
import assert from 'node:assert/strict';
import type { WallpaperItem } from '../types/wallpaper';
import {
  buildDownloadFilename,
  buildDownloadUrl,
  deriveOrientation,
  extractPopularTags,
  filterWallpapers,
  formatFileSize,
  normalizeTag,
  parseTagInput,
} from './wallpaperFilters';

import { hasValidationErrors, validateUploadForm } from './wallpaperValidation';
import {
  AnalyzeImageHttpError,
  analyzeImageWithGemini,
  sanitizeVisionTags,
  sanitizeVisionTitle,
  validateAnalyzeImageInput,
} from '../../api/_lib/imageVision';
import { POST as analyzeImagePost, handleAnalyzeImageRequest } from '../../api/analyze-image';
import { getPreviewUrlForSeo } from '../../api/_lib/publicWallpapers.js';
import { GET as thumbGet, parseThumbRequest } from '../../api/thumb';
import {
  getWallpaperDetailUrl,
  getWallpaperPreviewUrl,
  isHeicVercelBlobUrl,
} from './wallpaperUrls';
import {
  buildWallpaperMetaDescription,
  getGallerySeoCopy,
  normalizeSeoTagSlug,
} from '../data/seoContent';
import {
  buildCaptureSettingsSummary,
  formatAperture,
  formatDeviceName,
  formatExposureTime,
  formatFocalLength,
  formatIso,
  inferDeviceTypeFromExif,
  parseExifFromBuffer,
} from './exifParser';
import {
  analyzeCanvasPixels,
  analyzeWebWallpaperImage,
  buildSmartWebFallback,
  buildVisualMoodFromStats,
  extractDescriptiveFilenameTitle,
  sanitizeTags,
  sanitizeTitle,
} from '../lib/imageAnalysis';

const TEST_WALLPAPERS: WallpaperItem[] = [
  {
    id: 'w-alpine',
    uploaderUid: 'u1',
    uploaderName: 'Elena Rossi',
    uploaderPhotoUrl: '',
    title: 'Dolomites Above the Mist',
    description: 'Dawn light over the Dolomites.',
    deviceType: 'camera',
    deviceModel: 'Sony A7R V',
    shutterSpeed: '1/250s',
    iso: 'ISO 100',
    aperture: 'f/5.6',
    focalLength: '35mm',
    captureSettings: '35mm · f/5.6 · 1/250s · ISO 100',
    tags: ['mountains', 'nature', 'minimal'],
    imageUrl: '/api/uploads/11111111-1111-1111-1111-111111111111.jpg',
    width: 3840,
    height: 2160,
    fileSizeBytes: 3200000,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 14,
    downloadsCount: 89,
    createdAtMs: 3000,
    source: 'firestore',
  },
  {
    id: 'w-kyoto',
    uploaderUid: 'u2',
    uploaderName: 'Kenji Takahashi',
    uploaderPhotoUrl: '',
    title: 'Rain Over Pontocho Alley',
    description: 'Evening rain in Kyoto.',
    deviceType: 'phone',
    deviceModel: 'iPhone 16 Pro',
    shutterSpeed: '1/60s',
    iso: 'ISO 640',
    aperture: 'f/1.8',
    focalLength: '24mm',
    captureSettings: '24mm · f/1.8 · 1/60s · ISO 640',
    tags: ['street', 'night', 'rain'],
    imageUrl: '/api/uploads/22222222-2222-2222-2222-222222222222.jpg',
    width: 1290,
    height: 2796,
    fileSizeBytes: 2400000,
    orientation: 'portrait',
    visibility: 'public',
    favoritesCount: 28,
    downloadsCount: 140,
    createdAtMs: 2000,
    source: 'firestore',
  },
  {
    id: 'w-leica',
    uploaderUid: 'u3',
    uploaderName: 'Claire Moreau',
    uploaderPhotoUrl: '',
    title: 'Travertine Shadows, 4 PM',
    description: 'Architectural sunlight.',
    deviceType: 'camera',
    deviceModel: 'Leica Q3',
    shutterSpeed: '1/500s',
    iso: 'ISO 100',
    aperture: 'f/8',
    focalLength: '28mm',
    captureSettings: '28mm · f/8 · 1/500s · ISO 100',
    tags: ['architecture', 'minimal'],
    imageUrl: '/api/uploads/33333333-3333-3333-3333-333333333333.jpg',
    width: 2400,
    height: 1800,
    fileSizeBytes: 2900000,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 17,
    downloadsCount: 96,
    createdAtMs: 1000,
    source: 'firestore',
  },
];

/**
 * Helper to build a real binary JPEG with an APP1 Exif\0\0 TIFF IFD0 + ExifSubIFD
 * so we can verify actual binary EXIF parsing (both little-endian and big-endian).
 */
function buildSyntheticJpegWithExif(options: {
  littleEndian: boolean;
  make: string;
  model: string;
  exposureNum: number;
  exposureDen: number;
  fNumberNum: number;
  fNumberDen: number;
  iso: number;
  focalNum: number;
  focalDen: number;
}): ArrayBuffer {
  const { littleEndian, make, model, exposureNum, exposureDen, fNumberNum, fNumberDen, iso, focalNum, focalDen } =
    options;

  const buf = new ArrayBuffer(512);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // JPEG SOI
  view.setUint16(0, 0xffd8, false);
  // APP1 marker
  view.setUint16(2, 0xffe1, false);
  // Segment length (filled below)
  view.setUint16(4, 480, false);
  // "Exif\0\0"
  bytes.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);

  const tiffStart = 12;
  // Byte order: II (0x4949) or MM (0x4D4D)
  view.setUint16(tiffStart, littleEndian ? 0x4949 : 0x4d4d, false);
  view.setUint16(tiffStart + 2, 0x002a, littleEndian);
  view.setUint32(tiffStart + 4, 8, littleEndian); // IFD0 offset relative to tiffStart

  // IFD0 at tiffStart + 8 (3 entries: Make, Model, ExifIFDPointer)
  const ifd0 = tiffStart + 8;
  view.setUint16(ifd0, 3, littleEndian);

  let dataCursor = 200; // relative to tiffStart
  const writeAsciiAt = (str: string) => {
    const start = dataCursor;
    for (let i = 0; i < str.length; i++) {
      bytes[tiffStart + dataCursor + i] = str.charCodeAt(i);
    }
    bytes[tiffStart + dataCursor + str.length] = 0;
    dataCursor += str.length + 1;
    return { offset: start, length: str.length + 1 };
  };

  const makeLoc = writeAsciiAt(make);
  const modelLoc = writeAsciiAt(model);

  const exifIfdRel = 100; // relative to tiffStart

  // Entry 0: Make (0x010F), ASCII (2)
  view.setUint16(ifd0 + 2, 0x010f, littleEndian);
  view.setUint16(ifd0 + 4, 2, littleEndian);
  view.setUint32(ifd0 + 6, makeLoc.length, littleEndian);
  view.setUint32(ifd0 + 10, makeLoc.offset, littleEndian);

  // Entry 1: Model (0x0110), ASCII (2)
  view.setUint16(ifd0 + 14, 0x0110, littleEndian);
  view.setUint16(ifd0 + 16, 2, littleEndian);
  view.setUint32(ifd0 + 18, modelLoc.length, littleEndian);
  view.setUint32(ifd0 + 22, modelLoc.offset, littleEndian);

  // Entry 2: ExifIFD pointer (0x8769), LONG (4)
  view.setUint16(ifd0 + 26, 0x8769, littleEndian);
  view.setUint16(ifd0 + 28, 4, littleEndian);
  view.setUint32(ifd0 + 30, 1, littleEndian);
  view.setUint32(ifd0 + 34, exifIfdRel, littleEndian);

  // Exif SubIFD at tiffStart + 100 (4 entries: ExposureTime, FNumber, ISO, FocalLength)
  const exifIfd = tiffStart + exifIfdRel;
  view.setUint16(exifIfd, 4, littleEndian);

  const writeRational = (num: number, den: number) => {
    const rel = dataCursor;
    view.setUint32(tiffStart + rel, num, littleEndian);
    view.setUint32(tiffStart + rel + 4, den, littleEndian);
    dataCursor += 8;
    return rel;
  };

  const expRel = writeRational(exposureNum, exposureDen);
  const fRel = writeRational(fNumberNum, fNumberDen);
  const focalRel = writeRational(focalNum, focalDen);

  // Entry 0: ExposureTime (0x829A), RATIONAL (5)
  view.setUint16(exifIfd + 2, 0x829a, littleEndian);
  view.setUint16(exifIfd + 4, 5, littleEndian);
  view.setUint32(exifIfd + 6, 1, littleEndian);
  view.setUint32(exifIfd + 10, expRel, littleEndian);

  // Entry 1: FNumber (0x829D), RATIONAL (5)
  view.setUint16(exifIfd + 14, 0x829d, littleEndian);
  view.setUint16(exifIfd + 16, 5, littleEndian);
  view.setUint32(exifIfd + 18, 1, littleEndian);
  view.setUint32(exifIfd + 22, fRel, littleEndian);

  // Entry 2: ISOSpeedRatings (0x8827), SHORT (3) inline
  view.setUint16(exifIfd + 26, 0x8827, littleEndian);
  view.setUint16(exifIfd + 28, 3, littleEndian);
  view.setUint32(exifIfd + 30, 1, littleEndian);
  view.setUint16(exifIfd + 34, iso, littleEndian);

  // Entry 3: FocalLength (0x920A), RATIONAL (5)
  view.setUint16(exifIfd + 38, 0x920a, littleEndian);
  view.setUint16(exifIfd + 40, 5, littleEndian);
  view.setUint32(exifIfd + 42, 1, littleEndian);
  view.setUint32(exifIfd + 46, focalRel, littleEndian);

  return buf;
}

test('EXIF parser extracts camera, shutter speed, ISO, aperture, and focal length (Little Endian)', () => {
  const jpeg = buildSyntheticJpegWithExif({
    littleEndian: true,
    make: 'SONY',
    model: 'ILCE-7RM5',
    exposureNum: 1,
    exposureDen: 500,
    fNumberNum: 28,
    fNumberDen: 10,
    iso: 100,
    focalNum: 35,
    focalDen: 1,
  });

  const parsed = parseExifFromBuffer(jpeg);
  assert.equal(parsed.foundAny, true);
  assert.equal(parsed.deviceType, 'camera');
  assert.equal(parsed.deviceModel, 'SONY ILCE-7RM5');
  assert.equal(parsed.shutterSpeed, '1/500s');
  assert.equal(parsed.aperture, 'f/2.8');
  assert.equal(parsed.iso, 'ISO 100');
  assert.equal(parsed.focalLength, '35mm');
});

test('EXIF parser extracts phone metadata and long exposures (Big Endian)', () => {
  const jpeg = buildSyntheticJpegWithExif({
    littleEndian: false,
    make: 'Apple',
    model: 'iPhone 16 Pro',
    exposureNum: 25,
    exposureDen: 10,
    fNumberNum: 18,
    fNumberDen: 10,
    iso: 800,
    focalNum: 24,
    focalDen: 1,
  });

  const parsed = parseExifFromBuffer(jpeg);
  assert.equal(parsed.foundAny, true);
  assert.equal(parsed.deviceType, 'phone');
  assert.equal(parsed.deviceModel, 'iPhone 16 Pro');
  assert.equal(parsed.shutterSpeed, '2.5s');
  assert.equal(parsed.aperture, 'f/1.8');
  assert.equal(parsed.iso, 'ISO 800');
  assert.equal(parsed.focalLength, '24mm');
});

test('EXIF parser handles non-EXIF buffers gracefully', () => {
  const empty = parseExifFromBuffer(new ArrayBuffer(32));
  assert.equal(empty.foundAny, false);
  assert.equal(empty.deviceModel, null);
  assert.equal(empty.shutterSpeed, null);
  assert.equal(empty.iso, null);
});

test('EXIF helper formatters classify camera vs phone and format settings', () => {
  assert.equal(inferDeviceTypeFromExif('Google', 'Pixel 9 Pro'), 'phone');
  assert.equal(inferDeviceTypeFromExif('Sony', 'Xperia 1 VI'), 'phone');
  assert.equal(inferDeviceTypeFromExif('LEICA CAMERA AG', 'Q3'), 'camera');
  assert.equal(formatDeviceName('LEICA CAMERA AG', 'Q3'), 'LEICA Q3');
  assert.equal(formatExposureTime(1, 250), '1/250s');
  assert.equal(formatAperture(56, 10), 'f/5.6');
  assert.equal(formatFocalLength(55, 1), '55mm');
  assert.equal(formatIso(400), 'ISO 400');
  assert.equal(
    buildCaptureSettingsSummary({
      focalLength: '35mm',
      aperture: 'f/2.8',
      shutterSpeed: '1/250s',
      iso: 'ISO 100',
    }),
    '35mm · f/2.8 · 1/250s · ISO 100',
  );
});

test('tag normalization and parsing enforce bounds and deduplication', () => {
  assert.equal(normalizeTag('  #Golden Hour!! '), 'golden-hour');
  assert.deepEqual(parseTagInput('Nature, #minimal, nature, Night Sky', [], 8), [
    'nature',
    'minimal',
    'night-sky',
  ]);
  const capped = parseTagInput('a,b,c,d,e,f,g,h,i,j', [], 8);
  assert.equal(capped.length, 8);
});

test('wallpaper filtering supports search, camera/phone, landscape/portrait, tags, and favorites', () => {
  const favs = new Set<string>(['w-kyoto']);

  // Landscape vs Portrait support
  const landscapes = filterWallpapers(
    TEST_WALLPAPERS,
    {
      searchQuery: '',
      deviceType: 'all',
      orientation: 'landscape',
      selectedTag: null,
      tab: 'explore',
      sortBy: 'newest',
    },
    favs,
    null,
  );
  assert.equal(landscapes.length, 2);
  assert.ok(landscapes.every((w) => w.orientation === 'landscape'));

  const portraits = filterWallpapers(
    TEST_WALLPAPERS,
    {
      searchQuery: '',
      deviceType: 'all',
      orientation: 'portrait',
      selectedTag: null,
      tab: 'explore',
      sortBy: 'newest',
    },
    favs,
    null,
  );
  assert.equal(portraits.length, 1);
  assert.ok(portraits.every((w) => w.orientation === 'portrait'));

  // Phone filter
  const phones = filterWallpapers(
    TEST_WALLPAPERS,
    {
      searchQuery: '',
      deviceType: 'phone',
      orientation: 'all',
      selectedTag: null,
      tab: 'explore',
      sortBy: 'newest',
    },
    favs,
    null,
  );
  assert.equal(phones.length, 1);
  assert.ok(phones.every((w) => w.deviceType === 'phone'));

  // Search by photographer or camera
  const leicaSearch = filterWallpapers(
    TEST_WALLPAPERS,
    {
      searchQuery: 'Leica',
      deviceType: 'all',
      orientation: 'all',
      selectedTag: null,
      tab: 'explore',
      sortBy: 'newest',
    },
    favs,
    null,
  );
  assert.equal(leicaSearch.length, 1);
  assert.equal(leicaSearch[0].id, 'w-leica');

  // Favorites tab
  const onlyFavs = filterWallpapers(
    TEST_WALLPAPERS,
    {
      searchQuery: '',
      deviceType: 'all',
      orientation: 'all',
      selectedTag: null,
      tab: 'favorites',
      sortBy: 'newest',
    },
    favs,
    null,
  );
  assert.equal(onlyFavs.length, 1);
  assert.equal(onlyFavs[0].id, 'w-kyoto');
});

test('orientation, file size, popular tags, and download URLs compute accurately', () => {
  assert.equal(deriveOrientation(3840, 2160), 'landscape');
  assert.equal(deriveOrientation(1290, 2796), 'portrait');
  assert.equal(deriveOrientation(2000, 2000), 'square');
  assert.equal(formatFileSize(512 * 1024), '512 KB');
  assert.equal(formatFileSize(4.5 * 1024 * 1024), '4.5 MB');

  const tags = extractPopularTags(TEST_WALLPAPERS, 5);
  assert.equal(tags[0].tag, 'minimal');
  assert.equal(tags[0].count, 2);

  const sample = TEST_WALLPAPERS[0];
  assert.equal(
    buildDownloadFilename(sample.title, sample.deviceModel, sample.imageUrl),
    'dolomites-above-the-mist-sony-a7r-v.jpg',
  );
  assert.ok(
    buildDownloadUrl(sample).startsWith(
      '/api/uploads/11111111-1111-1111-1111-111111111111.jpg?download=1&name=',
    ),
  );

  const vercelBlobUrl =
    'https://abc123def.public.blob.vercel-storage.com/wallpapers/user123/spiti-aBcD1234.webp';
  assert.equal(
    buildDownloadFilename('Spiti Valley Dawn', 'iPhone 13 Pro', vercelBlobUrl),
    'spiti-valley-dawn-iphone-13-pro.webp',
  );
  assert.equal(buildDownloadUrl({ ...sample, imageUrl: vercelBlobUrl }), vercelBlobUrl);

  const cloudUrl =
    'https://firebasestorage.googleapis.com/v0/b/gen-lang-client-0290408139.firebasestorage.app/o/wallpapers%2Fuser123%2Fphoto-id.png?alt=media&token=abc-123';
  assert.equal(
    buildDownloadFilename('Spiti Valley Dawn', 'iPhone 13 Pro', cloudUrl),
    'spiti-valley-dawn-iphone-13-pro.png',
  );
  assert.equal(buildDownloadUrl({ ...sample, imageUrl: cloudUrl }), cloudUrl);
});

test('upload form validation rejects missing required fields and accepts valid submissions', () => {
  const invalid = validateUploadForm({
    title: '',
    description: '',
    deviceType: 'camera',
    deviceModel: '',
    shutterSpeed: '',
    iso: '',
    aperture: '',
    focalLength: '',
    captureSettings: '',
    tags: [],
    hasFile: false,
    fileSizeBytes: 0,
    width: 0,
    height: 0,
  });
  assert.equal(hasValidationErrors(invalid), true);
  assert.ok(invalid.file);
  assert.ok(invalid.title);
  assert.ok(invalid.deviceModel);
  assert.ok(invalid.tags);

  const valid = validateUploadForm({
    title: 'Alpine Sunrise',
    description: 'Shot above the clouds.',
    deviceType: 'camera',
    deviceModel: 'Sony A7R V',
    shutterSpeed: '1/250s',
    iso: 'ISO 100',
    aperture: 'f/5.6',
    focalLength: '35mm',
    captureSettings: '35mm · f/5.6 · 1/250s · ISO 100',
    tags: ['nature', 'mountains'],
    hasFile: true,
    fileSizeBytes: 4_200_000,
    width: 6000,
    height: 4000,
  });
  assert.equal(hasValidationErrors(valid), false);
});

test('SEO gallery copy aligns H1 keywords with subheading and enforces strict bounds & edge cases', () => {
  for (const params of [
    {},
    undefined,
    null as unknown as Record<string, never>,
    { orientation: 'landscape' as const },
    { orientation: 'portrait' as const },
    { selectedTag: 'minimal-nature' },
    { selectedTag: '   ' },
    { selectedTag: '---' },
    { selectedTag: '100%' },
    { selectedTag: 'a'.repeat(32) },
    { selectedTag: 'very-long-community-photography-tag-exceeding-limit-60-chars' },
  ]) {
    const copy = getGallerySeoCopy(params);
    assert.ok(copy.description.length <= 145, `description too long: ${copy.description.length}`);
    assert.ok(copy.title.length <= 68, `title too long: ${copy.title.length}`);
    assert.ok(copy.heading.trim().length > 0);
    const words = copy.heading
      .toLowerCase()
      .replace(/[^a-z0-9-\s]/g, '')
      .split(/\s+/)
      .filter(Boolean);
    const subLower = copy.subheading.toLowerCase();
    for (const w of words) {
      assert.ok(subLower.includes(w), `subheading missing H1 word "${w}" for ${copy.canonicalPath}`);
    }
  }

  // Punctuation/hyphen-only tags normalize to empty and fall back cleanly
  assert.equal(normalizeSeoTagSlug('---'), '');
  assert.equal(getGallerySeoCopy({ selectedTag: '---' }).canonicalPath, '/');

  // Surrogate-pair emoji near truncation cap must never produce lone UTF-16 surrogates
  const hasLoneSurrogate = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = s.charCodeAt(i + 1);
        if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
        i += 1;
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        return true;
      }
    }
    return false;
  };

  const emojiDesc = buildWallpaperMetaDescription({
    title: `${'A'.repeat(92)} 😀 ${'B'.repeat(25)}`,
    width: 3840,
    height: 2160,
    tier: '4K',
    uploaderName: 'Bob',
    deviceModel: 'Canon',
    captureSettings: '35mm · f/5.6',
  });
  assert.ok(emojiDesc.length <= 145, `emoji description too long: ${emojiDesc.length}`);
  assert.equal(hasLoneSurrogate(emojiDesc), false, 'must not split UTF-16 surrogate pairs');

  // Empty/whitespace/zero bounds degrade gracefully
  const emptyDesc = buildWallpaperMetaDescription({
    title: '   ',
    width: 0,
    height: 0,
    tier: '',
    uploaderName: '',
    deviceModel: '',
    captureSettings: '   ',
  });
  assert.ok(emptyDesc.includes('Untitled'));
  assert.ok(!emptyDesc.includes('0×0'));
  assert.ok(!emptyDesc.includes('EXIF:'));
});

const EMPTY_PARSED_EXIF = {
  make: null,
  model: null,
  deviceModel: null,
  deviceType: null,
  shutterSpeed: null,
  iso: null,
  aperture: null,
  focalLength: null,
  lensModel: null,
  foundAny: false,
} as const;

function makeSolidRgbaGrid(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const offset = i * 4;
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
    data[offset + 3] = a;
  }
  return data;
}

test('extractDescriptiveFilenameTitle rejects hashes, UUIDs, camera/social prefixes, and opaque tokens', () => {
  const rejectedFilenames = [
    // Hex & SHA hashes
    '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0.jpg',
    '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0 (1).jpg',
    'd41d8cd98f00b204e9800998ecf8427e.png', // MD5 32
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.webp', // SHA256 64
    'deadbeefcafe.jpg', // 12+ pure hex without digits
    'a1b2c3d4.jpg', // 8+ pure hex with digits
    '0136-3b0f-24dc-b28c.jpg', // hyphenated hex with digits
    // UUIDs
    '550e8400-e29b-41d4-a716-446655440000.jpg',
    'photo-550e8400-e29b-41d4-a716-446655440000.png',
    // Camera / Screenshot / Social / Internal prefixes
    'IMG_20250101_123456.jpg',
    'IMG0042.HEIC',
    'DSC_0042.JPG',
    'DSCF1234.jpg',
    '_DSC0099.jpg',
    'PXL_20240812_182345123.PORTRAIT.jpg',
    'MVIMG_20231010_141200.jpg',
    'Screenshot 2025-03-14 at 10.22.15.png',
    'Screen_Shot_2024-01-01_at_12.00.00.png',
    'WhatsApp Image 2025-02-14 at 18.30.00.jpeg',
    'Signal-2025-02-14-183000.jpg',
    'Telegram_12345.jpg',
    'Snapchat-987654321.jpg',
    'clean-01363b0f24dcb28c.jpg',
    'clean-sunset.jpg',
    'thumb-alpine-lake.webp',
    // Single >= 12-char alphanumeric tokens containing digits
    'a1b2c3d4e5f6.jpg',
    'wallpaper1234.jpg',
    // Empty, generic, numeric, and path-wrapped hashes
    '',
    '   ',
    '.jpg',
    '---.png',
    '20250412_183045.jpg',
    'photo.jpg',
    'untitled.png',
    'C:\\Users\\alice\\Pictures\\01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0.jpg',
    '/tmp/uploads/01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0_original.jpg',
  ];

  for (const name of rejectedFilenames) {
    assert.equal(extractDescriptiveFilenameTitle(name), null, `expected null for "${name}"`);
  }
  assert.equal(extractDescriptiveFilenameTitle(null), null);
  assert.equal(extractDescriptiveFilenameTitle(undefined), null);

  // Valid descriptive filenames (including >=12-char pure letters with no digits)
  assert.equal(extractDescriptiveFilenameTitle('Dolomites_Sunrise.jpg'), 'Dolomites Sunrise');
  assert.equal(extractDescriptiveFilenameTitle('/var/tmp/kyoto-rain-alley.heic'), 'Kyoto Rain Alley');
  assert.equal(
    extractDescriptiveFilenameTitle('C:\\Users\\alice\\Pictures\\2025-04-12_Alpine_Mist.jpg'),
    'Alpine Mist',
  );
  assert.equal(extractDescriptiveFilenameTitle('Architecture.jpg'), 'Architecture');
});

test('sanitizeTitle and sanitizeTags reject hashes/coordinates and preserve surrogate pairs', () => {
  assert.equal(sanitizeTitle('01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0'), '');
  assert.equal(sanitizeTitle('550e8400-e29b-41d4-a716-446655440000'), '');
  assert.equal(sanitizeTitle('IMG_20250101_120000'), '');
  assert.equal(sanitizeTitle('45.1234, -122.5678'), '');
  assert.equal(sanitizeTitle('Signal Tower at Dusk'), 'Signal Tower at Dusk');

  // Surrogate-pair emoji right at 100 UTF-16 code unit boundary must not split
  const emojiTitle = `${'A'.repeat(99)}🌅`;
  const truncated = sanitizeTitle(emojiTitle);
  assert.ok(truncated.length <= 100);
  assert.equal(truncated, 'A'.repeat(99));

  const phraseTitle = `${'Sunrise Over Mountain '.repeat(4)}${'Ridge Glow '.slice(0, 11)}🌅`;
  assert.equal(phraseTitle.length, 101);
  const truncatedPhrase = sanitizeTitle(phraseTitle);
  assert.ok(truncatedPhrase.length <= 100);
  assert.equal(truncatedPhrase.endsWith('\uD83C'), false);

  // Multi-word titles with digits or hex letters must survive (M-0007 / M-0008)
  assert.equal(sanitizeTitle('Cafe 2025'), 'Cafe 2025');
  assert.equal(sanitizeTitle('A Decade 1999'), 'A Decade 1999');
  assert.equal(sanitizeTitle('Bad Deed 2'), 'Bad Deed 2');
  assert.equal(sanitizeTitle('Dead Beef Cafe 2025'), 'Dead Beef Cafe 2025');
  assert.equal(sanitizeTitle('0136 3b0f 24dc b28c'), '');
  assert.equal(sanitizeTitle('Wallpaper 01363b0f24dcb28c'), '');

  assert.deepEqual(
    sanitizeTags([
      'Night',
      'night',
      '12345',
      '45.1234, -122.5678',
      '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0',
      'Golden Hour',
    ]),
    ['night', 'golden-hour'],
  );
});

test('64x64 pixel analyzer and visual mood fallback classify colors, brightness, and edge cases', () => {
  assert.equal(analyzeCanvasPixels(new Uint8ClampedArray(0), 0, 0), null);
  assert.equal(analyzeCanvasPixels(makeSolidRgbaGrid(4, 4, 255, 0, 0, 0), 4, 4), null);

  // Dark warm scene
  const darkWarmStats = analyzeCanvasPixels(makeSolidRgbaGrid(64, 64, 42, 18, 6), 64, 64);
  assert.ok(darkWarmStats);
  const darkMood = buildVisualMoodFromStats(darkWarmStats, 'portrait');
  assert.equal(darkMood.title, 'Midnight Amber Glow');
  assert.ok(darkMood.tags.includes('night'));
  assert.ok(darkMood.tags.includes('portrait'));

  // Monochrome mid-tone scene
  const monoStats = analyzeCanvasPixels(makeSolidRgbaGrid(64, 64, 128, 128, 128), 64, 64);
  assert.ok(monoStats);
  const monoMood = buildVisualMoodFromStats(monoStats, 'landscape');
  assert.equal(monoMood.title, 'Muted Monochrome Frame');
  assert.ok(monoMood.tags.includes('monochrome'));

  // Golden mid-tone scene
  const goldStats = analyzeCanvasPixels(makeSolidRgbaGrid(64, 64, 210, 150, 45), 64, 64);
  assert.ok(goldStats);
  const goldMood = buildVisualMoodFromStats(goldStats, 'landscape');
  assert.equal(goldMood.title, 'Golden Hour Warmth');
  assert.ok(goldMood.tags.includes('golden-hour'));

  // Fallback with SHA1 filename uses visual mood instead of hash
  const fallbackWithVisual = buildSmartWebFallback({
    fileName: '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0.jpg',
    width: 1290,
    height: 2796,
    parsedExif: { ...EMPTY_PARSED_EXIF },
    visualStats: darkWarmStats,
  });
  assert.equal(fallbackWithVisual.title, 'Midnight Amber Glow');
  assert.equal(fallbackWithVisual.source, 'visual-mood');

  // Fallback with zero dimensions, empty EXIF, null visualStats never returns hash
  const fallbackNoVisual = buildSmartWebFallback({
    fileName: '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0.jpg',
    width: 0,
    height: 0,
    parsedExif: { ...EMPTY_PARSED_EXIF },
    visualStats: null,
  });
  assert.equal(fallbackNoVisual.source, 'smart-exif');
  assert.ok(fallbackNoVisual.title.length >= 2);
  assert.ok(!fallbackNoVisual.title.includes('01363b0f'));
});

test('analyzeWebWallpaperImage calls /api/analyze-image when authenticated and falls back cleanly on errors', async () => {
  const originalFetch = globalThis.fetch;
  const sampleDataUrl =
    'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const shaFile = new File(
    [new Uint8Array([1, 2, 3, 4])],
    '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0.jpg',
    { type: 'image/jpeg' },
  );

  try {
    // 1. Unauthenticated: must NOT call /api/analyze-image and must not emit hash title
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('should not fetch when signed out');
    }) as typeof fetch;

    const signedOutResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 1290,
      height: 2796,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: null,
    });
    assert.equal(fetchCalls, 0);
    assert.equal(signedOutResult.source, 'smart-exif');
    assert.ok(!signedOutResult.title.includes('01363b0f'));

    // 2. Authenticated: sends Bearer token and parses AI Vision JSON
    const captured: {
      auth: string | null;
      body: { imageBase64?: string; mimeType?: string } | null;
    } = { auth: null, body: null };
    globalThis.fetch = (async (
      _input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      fetchCalls += 1;
      const headers = init?.headers as Record<string, string> | undefined;
      captured.auth = headers?.Authorization ?? null;
      captured.body = JSON.parse(String(init?.body ?? '{}')) as {
        imageBase64?: string;
        mimeType?: string;
      };
      return new Response(
        JSON.stringify({
          title: 'Alpine Dawn Ridge',
          tags: ['Mountains', 'minimal'],
          source: 'ai-vision',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const mockUser = {
      uid: 'u-test-1',
      getIdToken: async () => 'firebase-id-token-123',
    } as unknown as Parameters<typeof analyzeWebWallpaperImage>[0]['user'];

    const aiResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 3840,
      height: 2160,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: mockUser,
    });
    assert.equal(fetchCalls, 1);
    assert.equal(captured.auth, 'Bearer firebase-id-token-123');
    assert.equal(captured.body?.mimeType, 'image/jpeg');
    assert.ok(Boolean(captured.body?.imageBase64));
    assert.equal(aiResult.source, 'ai-vision');
    assert.equal(aiResult.title, 'Alpine Dawn Ridge');
    assert.deepEqual(aiResult.tags, ['mountains', 'minimal']);

    // 3. 401 triggers token force-refresh retry once
    const refreshArgs: boolean[] = [];
    let attemptNum = 0;
    globalThis.fetch = (async (
      _input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      attemptNum += 1;
      const headers = init?.headers as Record<string, string> | undefined;
      if (attemptNum === 1) {
        return new Response(JSON.stringify({ error: 'expired' }), { status: 401 });
      }
      assert.equal(headers?.Authorization, 'Bearer refreshed-token');
      return new Response(
        JSON.stringify({
          title: 'Kyoto Rain Reflections',
          tags: ['street', 'night'],
          source: 'ai-vision',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const refreshUser = {
      uid: 'u-test-2',
      getIdToken: async (force?: boolean) => {
        refreshArgs.push(Boolean(force));
        return force ? 'refreshed-token' : 'stale-token';
      },
    } as unknown as Parameters<typeof analyzeWebWallpaperImage>[0]['user'];

    const retryResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 1290,
      height: 2796,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: refreshUser,
    });
    assert.deepEqual(refreshArgs, [false, true]);
    assert.equal(retryResult.source, 'ai-vision');
    assert.equal(retryResult.title, 'Kyoto Rain Reflections');

    // 4. Server 503 or hex-hash AI response falls back cleanly without throwing or returning hash
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          title: '01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0',
          tags: ['minimal'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const hashBlockedResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 1290,
      height: 2796,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: mockUser,
    });
    assert.equal(hashBlockedResult.source, 'smart-exif');
    assert.ok(!hashBlockedResult.title.includes('01363b0f'));

    // 5. Server 503 error or token retrieval failure falls back cleanly
    globalThis.fetch = (async () => {
      return new Response(JSON.stringify({ error: 'GEMINI_API_KEY not configured' }), { status: 503 });
    }) as typeof fetch;
    const serverDownResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 3840,
      height: 2160,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: mockUser,
    });
    assert.equal(serverDownResult.source, 'smart-exif');
    assert.equal(serverDownResult.title, 'Minimalist Horizon Frame');

    const failingTokenUser = {
      uid: 'u-test-3',
      getIdToken: async () => {
        throw new Error('token expired offline');
      },
    } as unknown as Parameters<typeof analyzeWebWallpaperImage>[0]['user'];
    const tokenFailResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 1290,
      height: 2796,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: failingTokenUser,
    });
    assert.equal(tokenFailResult.source, 'smart-exif');
    assert.equal(tokenFailResult.title, 'Editorial Vertical Frame');

    // 6. Pre-aborted signal skips network fetch
    let abortedFetchCount = 0;
    globalThis.fetch = (async () => {
      abortedFetchCount += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    const abortedResult = await analyzeWebWallpaperImage({
      file: shaFile,
      previewUrl: sampleDataUrl,
      width: 1290,
      height: 2796,
      parsedExif: { ...EMPTY_PARSED_EXIF },
      user: mockUser,
      signal: abortCtrl.signal,
    });
    assert.equal(abortedFetchCount, 0);
    assert.equal(abortedResult.source, 'smart-exif');
    assert.ok(!abortedResult.title.includes('01363b0f'));

    // 7. Browser <canvas> 64x64 visual mood fallback path when AI is unavailable or user is signed out
    const g = globalThis as unknown as {
      document?: unknown;
      Image?: unknown;
    };
    const origDocument = g.document;
    const origImage = g.Image;
    try {
      const goldenGrid = makeSolidRgbaGrid(64, 64, 210, 150, 45);
      g.Image = class FakeImage {
        naturalWidth = 2400;
        naturalHeight = 1350;
        decoding = 'async';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_val: string) {
          queueMicrotask(() => this.onload?.());
        }
      };
      g.document = {
        createElement: (tag: string) => {
          assert.equal(tag, 'canvas');
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              drawImage: () => undefined,
              getImageData: (_x: number, _y: number, w: number, h: number) => {
                assert.equal(w, 64);
                assert.equal(h, 64);
                return { data: goldenGrid };
              },
            }),
            toDataURL: () => sampleDataUrl,
          };
        },
      };

      const canvasMoodResult = await analyzeWebWallpaperImage({
        file: shaFile,
        previewUrl: 'blob:http://localhost/fake-preview',
        width: 2400,
        height: 1350,
        parsedExif: { ...EMPTY_PARSED_EXIF },
        user: null,
      });
      assert.equal(canvasMoodResult.source, 'visual-mood');
      assert.equal(canvasMoodResult.title, 'Golden Hour Warmth');
      assert.ok(canvasMoodResult.tags.includes('golden-hour'));
      assert.ok(canvasMoodResult.tags.includes('landscape'));
    } finally {
      g.document = origDocument;
      g.Image = origImage;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('imageVision backend sanitizers, tag truncation, payload validation, and Gemini handling enforce all bounds', async () => {
  // Multi-word titles with digits or hex letters pass; spaced or embedded hashes fail
  assert.equal(sanitizeVisionTitle('Tokyo Neon Lights 2025'), 'Tokyo Neon Lights 2025');
  assert.equal(sanitizeVisionTitle('4K Mountain Sunrise'), '4K Mountain Sunrise');
  assert.equal(sanitizeVisionTitle('Dead Beef Cafe'), 'Dead Beef Cafe');
  assert.equal(sanitizeVisionTitle('Cafe 2025'), 'Cafe 2025');
  assert.equal(sanitizeVisionTitle('A Decade 1999'), 'A Decade 1999');
  assert.equal(sanitizeVisionTitle('Bad Deed 2'), 'Bad Deed 2');
  assert.equal(sanitizeVisionTitle('Dead Beef Cafe 2025'), 'Dead Beef Cafe 2025');
  assert.equal(sanitizeVisionTitle('0136 3b0f 24dc b28c'), '');
  assert.equal(sanitizeVisionTitle('01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0'), '');
  assert.equal(sanitizeVisionTitle('550e8400-e29b-41d4-a716-446655440000'), '');

  // Astral emoji UTF-16 limit and trailing hyphen after 32-char tag clamp
  const emojiLong = sanitizeVisionTitle(`${'A'.repeat(99)}🌄🌄`);
  assert.ok(emojiLong.length <= 100);
  assert.ok(!/[\uD800-\uDBFF]$/.test(emojiLong));
  assert.deepEqual(sanitizeVisionTags([`${'z'.repeat(31)}-bcdef`]), ['z'.repeat(31)]);

  // Payload validation bounds (empty, array, oversize, malformed base64, data URI mismatch, unsupported mime, HEIF valid)
  assert.throws(() => validateAnalyzeImageInput([]), AnalyzeImageHttpError);
  assert.throws(() => validateAnalyzeImageInput({ imageBase64: '   ' }), /empty/i);
  assert.throws(
    () => validateAnalyzeImageInput({ imageBase64: 'A'.repeat(2_500_004), mimeType: 'image/jpeg' }),
    (err: unknown) => err instanceof AnalyzeImageHttpError && err.status === 413,
  );
  assert.throws(
    () => validateAnalyzeImageInput({ imageBase64: 'not*valid*base64', mimeType: 'image/jpeg' }),
    (err: unknown) => err instanceof AnalyzeImageHttpError && err.status === 400,
  );
  assert.throws(
    () => validateAnalyzeImageInput({ imageBase64: 'AAA', mimeType: 'image/jpeg' }),
    (err: unknown) => err instanceof AnalyzeImageHttpError && err.status === 400,
  );
  assert.throws(
    () =>
      validateAnalyzeImageInput({
        imageBase64: 'data:image/png;base64,AAAA',
        mimeType: 'image/jpeg',
      }),
    (err: unknown) => err instanceof AnalyzeImageHttpError && err.status === 400,
  );
  assert.throws(
    () => validateAnalyzeImageInput({ imageBase64: 'AAAA', mimeType: 'image/gif' }),
    (err: unknown) => err instanceof AnalyzeImageHttpError && err.status === 400,
  );
  const heifValidated = validateAnalyzeImageInput({
    imageBase64: 'data:image/heif;base64,AAAA',
    mimeType: 'image/heif',
  });
  assert.equal(heifValidated.mimeType, 'image/heif');

  // Gemini fallback retries next model when primary fails
  let callCount = 0;
  const result = await analyzeImageWithGemini(
    { imageBase64: 'AAAA', mimeType: 'image/jpeg' },
    {
      apiKey: 'test-key',
      fetchImpl: (async () => {
        callCount += 1;
        if (callCount === 1) {
          return new Response('rate limited', { status: 429 });
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: 'internal reasoning', thought: true },
                    { text: JSON.stringify({ title: '4K Mountain Sunrise', tags: ['nature', 'dawn'] }) },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
    },
  );
  assert.equal(callCount, 2);
  assert.equal(result.title, '4K Mountain Sunrise');
  assert.deepEqual(result.tags, ['nature', 'dawn']);

  // Endpoint auth, Content-Length/body 413, malformed JSON 400, and /api/thumb clamping bounds
  const unauthRes = await analyzeImagePost(
    new Request('https://freewalls.vercel.app/api/analyze-image', {
      method: 'POST',
      body: JSON.stringify({ imageBase64: 'AAAA' }),
    }),
  );
  assert.equal(unauthRes.status, 401);

  const passAuth = async () => 'uid-test';
  const tooLargeHeaderRes = await handleAnalyzeImageRequest(
    new Request('https://freewalls.vercel.app/api/analyze-image', {
      method: 'POST',
      headers: { 'content-length': '3500001' },
      body: '{}',
    }),
    { verifyUser: passAuth },
  );
  assert.equal(tooLargeHeaderRes.status, 413);

  const tooLargeBodyRes = await handleAnalyzeImageRequest(
    new Request('https://freewalls.vercel.app/api/analyze-image', {
      method: 'POST',
      body: 'x'.repeat(3_500_001),
    }),
    { verifyUser: passAuth },
  );
  assert.equal(tooLargeBodyRes.status, 413);

  const badJsonRes = await handleAnalyzeImageRequest(
    new Request('https://freewalls.vercel.app/api/analyze-image', {
      method: 'POST',
      body: '{not-valid-json',
    }),
    { verifyUser: passAuth },
  );
  assert.equal(badJsonRes.status, 400);

  const oversizePayloadRes = await handleAnalyzeImageRequest(
    new Request('https://freewalls.vercel.app/api/analyze-image', {
      method: 'POST',
      body: JSON.stringify({ imageBase64: 'A'.repeat(2_500_004), mimeType: 'image/jpeg' }),
    }),
    { verifyUser: passAuth },
  );
  assert.equal(oversizePayloadRes.status, 413);

  const badThumbUrl = await thumbGet(
    new Request('https://freewalls.vercel.app/api/thumb?url=https://example.com/a.jpg&w=2400'),
  );
  assert.equal(badThumbUrl.status, 400);

  const missingPathPrefixThumb = await thumbGet(
    new Request(
      'https://freewalls.vercel.app/api/thumb?url=https://demo.public.blob.vercel-storage.com/other/a.heic&w=2400',
    ),
  );
  assert.equal(missingPathPrefixThumb.status, 400);

  const blobHeic = 'https://demo.public.blob.vercel-storage.com/wallpapers/alpine.heic';
  const clampedHigh = parseThumbRequest(
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}&w=5000`,
  );
  assert.equal(clampedHigh.width, 2400);
  assert.equal(clampedHigh.quality, 92);

  const exact2400 = parseThumbRequest(
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}&w=2400`,
  );
  assert.equal(exact2400.width, 2400);
  assert.equal(exact2400.quality, 92);

  const midWidth = parseThumbRequest(
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}&w=1000`,
  );
  assert.equal(midWidth.width, 1000);
  assert.equal(midWidth.quality, 88);

  const clampedLow = parseThumbRequest(
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}&w=100`,
  );
  assert.equal(clampedLow.width, 320);
  assert.equal(clampedLow.quality, 78);

  const invalidWidth = parseThumbRequest(
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}&w=abc`,
  );
  assert.equal(invalidWidth.width, 720);
  assert.equal(invalidWidth.quality, 78);

  const omittedWidth = parseThumbRequest(
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}`,
  );
  assert.equal(omittedWidth.width, 720);
  assert.equal(omittedWidth.quality, 78);
});

test('getWallpaperDetailUrl and getWallpaperPreviewUrl handle HEIC proxying, malformed encodings, and empty fallbacks', () => {
  const heicBlob = 'https://demo.public.blob.vercel-storage.com/wallpapers/img.heic';
  const heifBlob = 'https://demo.public.blob.vercel-storage.com/wallpapers/img.HEIF';
  const jpgBlob = 'https://demo.public.blob.vercel-storage.com/wallpapers/img.jpg';
  const externalHeic = 'https://cdn.example.com/wallpapers/img.heic';
  const nonWallpaperBlobHeic = 'https://demo.public.blob.vercel-storage.com/other/img.heic';
  const badPercentHeic = 'https://demo.public.blob.vercel-storage.com/wallpapers/%E0%A4%A_bad.heic';

  assert.equal(isHeicVercelBlobUrl(heicBlob), true);
  assert.equal(isHeicVercelBlobUrl(heifBlob), true);
  assert.equal(isHeicVercelBlobUrl(badPercentHeic), true);
  assert.equal(isHeicVercelBlobUrl(jpgBlob), false);
  assert.equal(isHeicVercelBlobUrl(externalHeic), false);
  assert.equal(isHeicVercelBlobUrl(nonWallpaperBlobHeic), false);

  assert.equal(
    getWallpaperDetailUrl({ imageUrl: heicBlob, thumbnailUrl: '/thumb.webp' }),
    `/api/thumb?url=${encodeURIComponent(heicBlob)}&w=2400`,
  );
  assert.equal(
    getWallpaperDetailUrl({ imageUrl: badPercentHeic, thumbnailUrl: '' }),
    `/api/thumb?url=${encodeURIComponent(badPercentHeic)}&w=2400`,
  );
  assert.equal(
    getWallpaperDetailUrl({ imageUrl: jpgBlob, thumbnailUrl: '/thumb.webp' }),
    jpgBlob,
  );
  assert.equal(
    getWallpaperDetailUrl({ imageUrl: externalHeic, thumbnailUrl: '/thumb.webp' }),
    '/thumb.webp',
  );
  assert.equal(getWallpaperDetailUrl({ imageUrl: externalHeic }), '');
  assert.equal(
    getWallpaperDetailUrl({ imageUrl: '   ', thumbnailUrl: ' /thumb.webp ' }),
    '/thumb.webp',
  );
  assert.equal(getWallpaperDetailUrl({ imageUrl: '', thumbnailUrl: '' }), '');
  assert.equal(
    getWallpaperPreviewUrl({ imageUrl: jpgBlob, thumbnailUrl: '' }),
    `/api/thumb?url=${encodeURIComponent(jpgBlob)}&w=720`,
  );
});

test('SSR uses the stored size for each surface and never advertises raw HEIC as the preview', () => {
  const origin = 'https://freewalls.vercel.app';
  const imageUrl = 'https://demo.public.blob.vercel-storage.com/wallpapers/midnight.heic';
  const thumb = '/api/uploads/thumb-id.webp';
  const preview = '/api/uploads/preview-id.webp';
  const record = { imageUrl, thumbnailUrl: thumb, previewUrl: preview };
  assert.equal(getPreviewUrlForSeo(record, origin), thumb);
  assert.equal(getPreviewUrlForSeo(record, origin, 960), preview);
  assert.equal(getPreviewUrlForSeo({ ...record, thumbnailUrl: imageUrl }, origin), preview);
  assert.equal(getPreviewUrlForSeo({ imageUrl, thumbnailUrl: imageUrl }, origin),
    origin + '/api/thumb?url=' + encodeURIComponent(imageUrl) + '&w=720');
  assert.equal(getPreviewUrlForSeo({ imageUrl: '/api/uploads/missing.heic' }, origin), '');
});
