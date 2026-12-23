import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRicherExifDetails,
  computeAspectRatio,
  deriveImageFormat,
} from './exifDetails';
import {
  TAG_FOCAL_LENGTH_35MM,
  extractExifFocalLength35mm,
  parseExifFromBuffer,
} from './exifParser';

function buildSyntheticJpegWithExif35mm(options: {
  littleEndian: boolean;
  make: string;
  model: string;
  focalNum: number;
  focalDen: number;
  focalLength35mm?: number;
  focal35mmType?: 3 | 4;
}): ArrayBuffer {
  const {
    littleEndian,
    make,
    model,
    focalNum,
    focalDen,
    focalLength35mm,
    focal35mmType = 3,
  } = options;

  const buf = new ArrayBuffer(512);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // JPEG SOI + APP1
  view.setUint16(0, 0xffd8, false);
  view.setUint16(2, 0xffe1, false);
  view.setUint16(4, 400, false);

  // "Exif\0\0"
  bytes.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);

  const tiffStart = 12;
  // Byte order: 'II' (0x4949) or 'MM' (0x4D4D)
  view.setUint16(tiffStart, littleEndian ? 0x4949 : 0x4d4d, false);
  view.setUint16(tiffStart + 2, 0x002a, littleEndian);
  view.setUint32(tiffStart + 4, 8, littleEndian); // IFD0 at tiffStart + 8

  const ifd0 = tiffStart + 8;
  view.setUint16(ifd0, 3, littleEndian); // 3 entries: Make, Model, ExifIFD

  let dataCursor = 180; // relative to tiffStart
  const writeAscii = (text: string) => {
    const rel = dataCursor;
    for (let i = 0; i < text.length; i++) {
      bytes[tiffStart + rel + i] = text.charCodeAt(i);
    }
    bytes[tiffStart + rel + text.length] = 0;
    dataCursor += text.length + 1;
    return { rel, length: text.length + 1 };
  };

  const makeLoc = writeAscii(make);
  const modelLoc = writeAscii(model);
  const exifIfdRel = 90;

  // IFD0 Entry 0: Make (0x010F)
  view.setUint16(ifd0 + 2, 0x010f, littleEndian);
  view.setUint16(ifd0 + 4, 2, littleEndian);
  view.setUint32(ifd0 + 6, makeLoc.length, littleEndian);
  view.setUint32(ifd0 + 10, makeLoc.rel, littleEndian);

  // IFD0 Entry 1: Model (0x0110)
  view.setUint16(ifd0 + 14, 0x0110, littleEndian);
  view.setUint16(ifd0 + 16, 2, littleEndian);
  view.setUint32(ifd0 + 18, modelLoc.length, littleEndian);
  view.setUint32(ifd0 + 22, modelLoc.rel, littleEndian);

  // IFD0 Entry 2: ExifIFD pointer (0x8769)
  view.setUint16(ifd0 + 26, 0x8769, littleEndian);
  view.setUint16(ifd0 + 28, 4, littleEndian);
  view.setUint32(ifd0 + 30, 1, littleEndian);
  view.setUint32(ifd0 + 34, exifIfdRel, littleEndian);

  // Exif SubIFD
  const exifIfd = tiffStart + exifIfdRel;
  const has35mm = typeof focalLength35mm === 'number';
  view.setUint16(exifIfd, has35mm ? 2 : 1, littleEndian);

  const focalRel = dataCursor;
  view.setUint32(tiffStart + focalRel, focalNum, littleEndian);
  view.setUint32(tiffStart + focalRel + 4, focalDen, littleEndian);
  dataCursor += 8;

  // Entry 0: FocalLength (0x920A), RATIONAL (5)
  view.setUint16(exifIfd + 2, 0x920a, littleEndian);
  view.setUint16(exifIfd + 4, 5, littleEndian);
  view.setUint32(exifIfd + 6, 1, littleEndian);
  view.setUint32(exifIfd + 10, focalRel, littleEndian);

  // Entry 1: FocalLengthIn35mmFilm (0xA405)
  if (has35mm) {
    view.setUint16(exifIfd + 14, TAG_FOCAL_LENGTH_35MM, littleEndian);
    view.setUint16(exifIfd + 16, focal35mmType, littleEndian);
    view.setUint32(exifIfd + 18, 1, littleEndian);
    if (focal35mmType === 3) {
      view.setUint16(exifIfd + 22, focalLength35mm, littleEndian);
    } else {
      view.setUint32(exifIfd + 22, focalLength35mm, littleEndian);
    }
  }

  return buf;
}

test('R2 aspectRatio handles landscape, portrait, rotated portrait, square, and invalid dimensions', () => {
  assert.equal(computeAspectRatio(4032, 3024, 'landscape'), '4:3');
  assert.equal(computeAspectRatio(3024, 4032, 'portrait'), '3:4');
  // Rotated portrait where raw sensor dimensions are landscape but orientation is portrait
  assert.equal(computeAspectRatio(4032, 3024, 'portrait'), '3:4');
  assert.equal(computeAspectRatio(3024, 4032, 'landscape'), '4:3');
  assert.equal(computeAspectRatio(3840, 2160), '16:9');
  assert.equal(computeAspectRatio(1080, 1080, 'square'), '1:1');

  assert.equal(computeAspectRatio(0, 3024), '—');
  assert.equal(computeAspectRatio(4032, -1), '—');
  assert.equal(computeAspectRatio(Number.NaN, 3024), '—');
  assert.equal(computeAspectRatio(4032, Number.POSITIVE_INFINITY), '—');
  assert.equal(computeAspectRatio(undefined, undefined), '—');
});

test('R2 deriveImageFormat cleanly extracts supported formats and falls back to Original', () => {
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/photo.JPG?v=2#hero'), 'JPEG');
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/photo.jpeg'), 'JPEG');
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/midnight.HEIC'), 'HEIC');
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/midnight.heif'), 'HEIC');
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/alpha.png'), 'PNG');
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/modern.webp'), 'WebP');
  assert.equal(deriveImageFormat('https://cdn.example.com/wallpapers/nextgen.avif'), 'AVIF');
  assert.equal(deriveImageFormat('data:image/webp;base64,AAAA'), 'WebP');
  assert.equal(deriveImageFormat('not a valid url'), 'Original');
  assert.equal(deriveImageFormat('   '), 'Original');
  assert.equal(deriveImageFormat(undefined), 'Original');
});

test('R2 EXIF 0xA405 extracts 35mm equivalent in both Little Endian and Big Endian buffers', () => {
  const leBuffer = buildSyntheticJpegWithExif35mm({
    littleEndian: true,
    make: 'Apple',
    model: 'iPhone 16 Pro',
    focalNum: 686,
    focalDen: 100,
    focalLength35mm: 24,
  });
  const beBuffer = buildSyntheticJpegWithExif35mm({
    littleEndian: false,
    make: 'SONY',
    model: 'ILCE-7RM5',
    focalNum: 35,
    focalDen: 1,
    focalLength35mm: 35,
  });

  const leParsed = parseExifFromBuffer(leBuffer);
  assert.equal(leParsed.focalLength35mm, '24mm');
  assert.equal(extractExifFocalLength35mm(leBuffer), '24mm');

  const beParsed = parseExifFromBuffer(beBuffer);
  assert.equal(beParsed.focalLength35mm, '35mm');
  assert.equal(extractExifFocalLength35mm(beBuffer), '35mm');

  // Boundary checks: 0 means unknown -> null; 2000 -> valid; >2000 -> null
  const zeroBuffer = buildSyntheticJpegWithExif35mm({
    littleEndian: true,
    make: 'Canon',
    model: 'EOS R5',
    focalNum: 50,
    focalDen: 1,
    focalLength35mm: 0,
  });
  assert.equal(extractExifFocalLength35mm(zeroBuffer), null);

  const maxBuffer = buildSyntheticJpegWithExif35mm({
    littleEndian: true,
    make: 'Canon',
    model: 'EOS R5',
    focalNum: 1200,
    focalDen: 1,
    focalLength35mm: 2000,
  });
  assert.equal(extractExifFocalLength35mm(maxBuffer), '2000mm');

  const overMaxBuffer = buildSyntheticJpegWithExif35mm({
    littleEndian: true,
    make: 'Canon',
    model: 'EOS R5',
    focalNum: 1200,
    focalDen: 1,
    focalLength35mm: 2001,
  });
  assert.equal(extractExifFocalLength35mm(overMaxBuffer), null);
});

test('R2 EXIF 0xA405 and parser handle corrupt and empty buffers gracefully', () => {
  assert.equal(extractExifFocalLength35mm(new ArrayBuffer(0)), null);
  assert.equal(extractExifFocalLength35mm(new ArrayBuffer(12)), null);

  const corrupt = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x05, 0x00, 0x00]).buffer;
  assert.equal(extractExifFocalLength35mm(corrupt), null);
  assert.equal(parseExifFromBuffer(corrupt).foundAny, false);
});

test('R2 buildRicherExifDetails populates verified 35mm equivalents and never guesses for unknown cameras', () => {
  // 1. Explicit EXIF 0xA405 verified
  const fromExifTag = buildRicherExifDetails({
    imageUrl: 'https://cdn.example.com/shot.heic',
    width: 3024,
    height: 4032,
    orientation: 'portrait',
    deviceType: 'phone',
    deviceModel: 'iPhone 16 Pro',
    focalLength: '6.86mm',
    focalLength35mm: '24mm',
  });
  assert.deepEqual(fromExifTag, {
    format: 'HEIC',
    aspectRatio: '3:4',
    rawFocalLength: '6.86mm',
    equivalent35mm: '24mm',
    isEquivalentVerified: true,
    hasLocationFields: false,
  });

  // 2. Verified full-frame body (1x) without 0xA405
  const fullFrame = buildRicherExifDetails({
    imageUrl: 'https://cdn.example.com/landscape.jpg',
    width: 4032,
    height: 3024,
    orientation: 'landscape',
    deviceType: 'camera',
    deviceModel: 'SONY ILCE-7RM5',
    focalLength: '50mm',
  });
  assert.equal(fullFrame.format, 'JPEG');
  assert.equal(fullFrame.aspectRatio, '4:3');
  assert.equal(fullFrame.rawFocalLength, '50mm');
  assert.equal(fullFrame.equivalent35mm, '50mm');
  assert.equal(fullFrame.isEquivalentVerified, true);

  // 3. Verified phone main-sensor crop table match without 0xA405
  const verifiedPhone = buildRicherExifDetails({
    imageUrl: 'https://cdn.example.com/phone.webp',
    width: 3024,
    height: 4032,
    deviceType: 'phone',
    deviceModel: 'iPhone 16 Pro',
    focalLength: '6.86mm',
  });
  assert.equal(verifiedPhone.format, 'WebP');
  assert.equal(verifiedPhone.rawFocalLength, '6.86mm');
  assert.equal(verifiedPhone.equivalent35mm, '24mm');
  assert.equal(verifiedPhone.isEquivalentVerified, true);

  // 4. Unknown camera keeps rawFocalLength visible and sets equivalent35mm to null
  const unknownCamera = buildRicherExifDetails({
    imageUrl: 'https://cdn.example.com/unknown.png',
    width: 4000,
    height: 3000,
    deviceType: 'camera',
    deviceModel: 'Acme PocketCam X1',
    focalLength: '18mm',
    focalLength35mm: null,
  });
  assert.equal(unknownCamera.format, 'PNG');
  assert.equal(unknownCamera.aspectRatio, '4:3');
  assert.equal(unknownCamera.rawFocalLength, '18mm');
  assert.equal(unknownCamera.equivalent35mm, null);
  assert.equal(unknownCamera.isEquivalentVerified, false);

  // 5. APS-C or unverified phone lens without 0xA405 also never guesses
  const apscCamera = buildRicherExifDetails({
    deviceModel: 'Fujifilm X-T5',
    focalLength: '23mm',
  });
  assert.equal(apscCamera.rawFocalLength, '23mm');
  assert.equal(apscCamera.equivalent35mm, null);
  assert.equal(apscCamera.isEquivalentVerified, false);
});

test('R2 buildRicherExifDetails exposes zero GPS or location fields', () => {
  const details = buildRicherExifDetails({
    imageUrl: 'https://cdn.example.com/shot.avif',
    width: 4032,
    height: 3024,
    deviceModel: 'Canon EOS R5',
    focalLength: '35mm',
    focalLength35mm: 35,
  });

  assert.equal(details.hasLocationFields, false);
  const keys = Object.keys(details).filter((key) => key !== 'hasLocationFields');
  for (const key of keys) {
    assert.doesNotMatch(key, /gps|lat|lon|lng|location|altitude|coords/i);
  }
});
