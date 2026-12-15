import test from 'node:test';
import assert from 'node:assert/strict';
import { CURATED_WALLPAPERS } from '../data/curatedWallpapers';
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
  buildCaptureSettingsSummary,
  formatAperture,
  formatDeviceName,
  formatExposureTime,
  formatFocalLength,
  formatIso,
  inferDeviceTypeFromExif,
  parseExifFromBuffer,
} from './exifParser';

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
  const favs = new Set<string>(['curated-tokyo-rain']);

  // Landscape vs Portrait support
  const landscapes = filterWallpapers(
    CURATED_WALLPAPERS,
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
  assert.equal(landscapes.length, 3);
  assert.ok(landscapes.every((w) => w.orientation === 'landscape'));

  const portraits = filterWallpapers(
    CURATED_WALLPAPERS,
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
  assert.equal(portraits.length, 3);
  assert.ok(portraits.every((w) => w.orientation === 'portrait'));

  // Phone filter
  const phones = filterWallpapers(
    CURATED_WALLPAPERS,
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
  assert.equal(phones.length, 2);
  assert.ok(phones.every((w) => w.deviceType === 'phone'));

  // Search by photographer or camera
  const leicaSearch = filterWallpapers(
    CURATED_WALLPAPERS,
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
  assert.equal(leicaSearch[0].id, 'curated-brutalist-light');

  // Favorites tab
  const onlyFavs = filterWallpapers(
    CURATED_WALLPAPERS,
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
  assert.equal(onlyFavs[0].id, 'curated-tokyo-rain');
});

test('orientation, file size, popular tags, and download URLs compute accurately', () => {
  assert.equal(deriveOrientation(3840, 2160), 'landscape');
  assert.equal(deriveOrientation(1290, 2796), 'portrait');
  assert.equal(deriveOrientation(2000, 2000), 'square');
  assert.equal(formatFileSize(512 * 1024), '512 KB');
  assert.equal(formatFileSize(4.5 * 1024 * 1024), '4.5 MB');

  const tags = extractPopularTags(CURATED_WALLPAPERS, 5);
  assert.equal(tags[0].tag, 'minimal');
  assert.equal(tags[0].count, 4);
  assert.equal(tags[1].tag, 'nature');
  assert.equal(tags[1].count, 4);

  const sample = CURATED_WALLPAPERS[0];
  assert.equal(
    buildDownloadFilename(sample.title, sample.deviceModel, sample.imageUrl),
    'dolomites-above-the-mist-sony-a7r-v.jpg',
  );
  assert.ok(buildDownloadUrl(sample).startsWith('/api/download-curated/wallpaper_alpine_mist_'));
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
