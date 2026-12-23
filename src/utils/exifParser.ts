import type { DeviceType, ParsedExifMetadata } from '../types/wallpaper';

const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_EXIF_IFD_POINTER = 0x8769;
const TAG_EXPOSURE_TIME = 0x829a;
const TAG_FNUMBER = 0x829d;
const TAG_ISO_SPEED = 0x8827;
const TAG_FOCAL_LENGTH = 0x920a;
const TAG_LENS_MODEL = 0xa434;
export const TAG_FOCAL_LENGTH_35MM = 0xa405;

export interface ParsedExifMetadataWith35mm extends ParsedExifMetadata {
  focalLength35mm?: string | null;
}

const PHONE_KEYWORDS = [
  'iphone',
  'apple',
  'pixel',
  'google',
  'samsung',
  'galaxy',
  'sm-',
  'oneplus',
  'xiaomi',
  'redmi',
  'poco',
  'huawei',
  'honor',
  'oppo',
  'vivo',
  'realme',
  'nothing',
  'motorola',
  'moto ',
  'xperia',
  'asus',
  'zenfone',
  'rog phone',
];

const CAMERA_KEYWORDS = [
  'sony',
  'ilce',
  'dsc-',
  'canon',
  'eos',
  'nikon',
  'fujifilm',
  'fuji',
  'leica',
  'hasselblad',
  'olympus',
  'om digital',
  'panasonic',
  'lumix',
  'pentax',
  'ricoh',
  'sigma',
  'phase one',
  'gopro',
  'dji',
];

const EMPTY_EXIF: ParsedExifMetadataWith35mm = {
  make: null,
  model: null,
  deviceModel: null,
  deviceType: null,
  shutterSpeed: null,
  iso: null,
  aperture: null,
  focalLength: null,
  focalLength35mm: null,
  lensModel: null,
  foundAny: false,
};

export function inferDeviceTypeFromExif(
  make: string | null,
  model: string | null,
): DeviceType | null {
  const combined = `${make ?? ''} ${model ?? ''}`.toLowerCase().trim();
  if (!combined) return null;

  // Check phone identifiers first (handles Sony Xperia vs Sony ILCE cameras)
  for (const kw of PHONE_KEYWORDS) {
    if (combined.includes(kw)) return 'phone';
  }
  for (const kw of CAMERA_KEYWORDS) {
    if (combined.includes(kw)) return 'camera';
  }
  return null;
}

export function formatDeviceName(make: string | null, model: string | null): string | null {
  const cleanMake = (make ?? '').replace(/\0/g, '').trim();
  const cleanModel = (model ?? '').replace(/\0/g, '').trim();

  if (!cleanMake && !cleanModel) return null;
  if (!cleanMake) return cleanModel.slice(0, 80);
  if (!cleanModel) return cleanMake.slice(0, 80);

  // Normalize verbose manufacturer suffixes like "NIKON CORPORATION" or "LEICA CAMERA AG"
  const shortMake = cleanMake
    .replace(/\s+(corporation|corp\.?|inc\.?|co\.?,?\s*ltd\.?|camera\s+ag|imaging\s+corp\.?)$/i, '')
    .trim();

  // If model already starts with or includes make (e.g. "iPhone 16 Pro" with make "Apple", or "NIKON Z 8" with make "NIKON")
  if (cleanModel.toLowerCase().startsWith('iphone') || cleanModel.toLowerCase().startsWith('pixel')) {
    return cleanModel.slice(0, 80);
  }
  if (cleanModel.toLowerCase().includes(shortMake.toLowerCase())) {
    return cleanModel.slice(0, 80);
  }

  return `${shortMake} ${cleanModel}`.slice(0, 80);
}

export function formatExposureTime(numerator: number, denominator: number): string | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0 || numerator <= 0) {
    return null;
  }
  const seconds = numerator / denominator;
  if (seconds >= 1) {
    const rounded = Number(seconds.toFixed(1));
    return `${rounded}s`;
  }
  const reciprocal = Math.round(1 / seconds);
  if (reciprocal <= 1) return '1s';
  return `1/${reciprocal}s`;
}

export function formatAperture(numerator: number, denominator: number): string | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0 || numerator <= 0) {
    return null;
  }
  const val = numerator / denominator;
  const formatted = val >= 10 ? Math.round(val).toString() : Number(val.toFixed(1)).toString();
  return `f/${formatted}`;
}

export function formatFocalLength(numerator: number, denominator: number): string | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0 || numerator <= 0) {
    return null;
  }
  const mm = Math.round(numerator / denominator);
  if (mm <= 0) return null;
  return `${mm}mm`;
}

export function formatFocalLength35mm(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0 || value > 2000) {
    return null;
  }
  const mm = Math.round(value);
  if (mm <= 0 || mm > 2000) return null;
  return `${mm}mm`;
}

export function formatIso(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  return `ISO ${Math.round(value)}`;
}

export function buildCaptureSettingsSummary(fields: {
  focalLength?: string | null;
  aperture?: string | null;
  shutterSpeed?: string | null;
  iso?: string | null;
}): string {
  return [fields.focalLength, fields.aperture, fields.shutterSpeed, fields.iso]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' · ')
    .slice(0, 100);
}

function readAscii(view: DataView, offset: number, length: number): string {
  const max = Math.min(offset + length, view.byteLength);
  let out = '';
  for (let i = offset; i < max; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function getValueOffset(
  view: DataView,
  entryOffset: number,
  tiffStart: number,
  byteLength: number,
  littleEndian: boolean,
): number | null {
  if (byteLength <= 4) {
    return entryOffset + 8;
  }
  if (entryOffset + 12 > view.byteLength) return null;
  const relOffset = view.getUint32(entryOffset + 8, littleEndian);
  const absOffset = tiffStart + relOffset;
  if (absOffset < tiffStart || absOffset + byteLength > view.byteLength) {
    return null;
  }
  return absOffset;
}

function parseTiffExifBlock(view: DataView, tiffStart: number): ParsedExifMetadataWith35mm {
  if (tiffStart + 8 > view.byteLength) return { ...EMPTY_EXIF };

  const byteOrder = view.getUint16(tiffStart, false);
  let littleEndian: boolean;
  if (byteOrder === 0x4949) {
    littleEndian = true; // 'II' Intel
  } else if (byteOrder === 0x4d4d) {
    littleEndian = false; // 'MM' Motorola
  } else {
    return { ...EMPTY_EXIF };
  }

  // Verify TIFF magic number 0x002A
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) {
    return { ...EMPTY_EXIF };
  }

  const firstIfdRel = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Offset = tiffStart + firstIfdRel;
  if (ifd0Offset + 2 > view.byteLength) return { ...EMPTY_EXIF };

  let make: string | null = null;
  let model: string | null = null;
  let exifIfdOffset: number | null = null;

  const ifd0Count = view.getUint16(ifd0Offset, littleEndian);
  for (let i = 0; i < ifd0Count; i++) {
    const entryOffset = ifd0Offset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);

    if (tag === TAG_MAKE && type === 2 && count > 0) {
      const valOff = getValueOffset(view, entryOffset, tiffStart, count, littleEndian);
      if (valOff !== null) make = readAscii(view, valOff, count) || null;
    } else if (tag === TAG_MODEL && type === 2 && count > 0) {
      const valOff = getValueOffset(view, entryOffset, tiffStart, count, littleEndian);
      if (valOff !== null) model = readAscii(view, valOff, count) || null;
    } else if (tag === TAG_EXIF_IFD_POINTER && (type === 4 || type === 3)) {
      const rel =
        type === 4
          ? view.getUint32(entryOffset + 8, littleEndian)
          : view.getUint16(entryOffset + 8, littleEndian);
      exifIfdOffset = tiffStart + rel;
    }
  }

  let shutterSpeed: string | null = null;
  let aperture: string | null = null;
  let iso: string | null = null;
  let focalLength: string | null = null;
  let focalLength35mm: string | null = null;
  let lensModel: string | null = null;

  if (exifIfdOffset !== null && exifIfdOffset + 2 <= view.byteLength) {
    const exifCount = view.getUint16(exifIfdOffset, littleEndian);
    for (let i = 0; i < exifCount; i++) {
      const entryOffset = exifIfdOffset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;

      const tag = view.getUint16(entryOffset, littleEndian);
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);

      if (tag === TAG_EXPOSURE_TIME && type === 5 && count >= 1) {
        const valOff = getValueOffset(view, entryOffset, tiffStart, 8, littleEndian);
        if (valOff !== null) {
          const num = view.getUint32(valOff, littleEndian);
          const den = view.getUint32(valOff + 4, littleEndian);
          shutterSpeed = formatExposureTime(num, den);
        }
      } else if (tag === TAG_FNUMBER && type === 5 && count >= 1) {
        const valOff = getValueOffset(view, entryOffset, tiffStart, 8, littleEndian);
        if (valOff !== null) {
          const num = view.getUint32(valOff, littleEndian);
          const den = view.getUint32(valOff + 4, littleEndian);
          aperture = formatAperture(num, den);
        }
      } else if (tag === TAG_ISO_SPEED && (type === 3 || type === 4) && count >= 1) {
        if (type === 3) {
          const valOff = getValueOffset(view, entryOffset, tiffStart, count * 2, littleEndian);
          if (valOff !== null) {
            iso = formatIso(view.getUint16(valOff, littleEndian));
          }
        } else {
          const valOff = getValueOffset(view, entryOffset, tiffStart, count * 4, littleEndian);
          if (valOff !== null) {
            iso = formatIso(view.getUint32(valOff, littleEndian));
          }
        }
      } else if (tag === TAG_FOCAL_LENGTH && type === 5 && count >= 1) {
        const valOff = getValueOffset(view, entryOffset, tiffStart, 8, littleEndian);
        if (valOff !== null) {
          const num = view.getUint32(valOff, littleEndian);
          const den = view.getUint32(valOff + 4, littleEndian);
          focalLength = formatFocalLength(num, den);
        }
      } else if (tag === TAG_LENS_MODEL && type === 2 && count > 0) {
        const valOff = getValueOffset(view, entryOffset, tiffStart, count, littleEndian);
        if (valOff !== null) lensModel = readAscii(view, valOff, count) || null;
      } else if (tag === TAG_FOCAL_LENGTH_35MM && (type === 3 || type === 4) && count >= 1) {
        if (type === 3) {
          const valOff = getValueOffset(view, entryOffset, tiffStart, count * 2, littleEndian);
          if (valOff !== null) {
            focalLength35mm = formatFocalLength35mm(view.getUint16(valOff, littleEndian));
          }
        } else {
          const valOff = getValueOffset(view, entryOffset, tiffStart, count * 4, littleEndian);
          if (valOff !== null) {
            focalLength35mm = formatFocalLength35mm(view.getUint32(valOff, littleEndian));
          }
        }
      }
    }
  }

  const deviceModel = formatDeviceName(make, model);
  const deviceType = inferDeviceTypeFromExif(make, model);
  const foundAny = Boolean(
    deviceModel || shutterSpeed || iso || aperture || focalLength || focalLength35mm,
  );

  return {
    make,
    model,
    deviceModel,
    deviceType,
    shutterSpeed,
    iso,
    aperture,
    focalLength,
    focalLength35mm,
    lensModel,
    foundAny,
  };
}

function findTiffInJpeg(view: DataView): DataView | null {
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
    return null;
  }

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);

    // Start of Scan or End of Image -> stop searching metadata segments
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    const segmentLength = view.getUint16(offset + 2, false);
    if (segmentLength < 2 || offset + 2 + segmentLength > view.byteLength) break;

    // APP1 marker (0xE1) with "Exif\0\0" header
    if (marker === 0xe1 && segmentLength >= 14) {
      const header = readAscii(view, offset + 4, 4);
      if (
        header === 'Exif' &&
        view.getUint8(offset + 8) === 0 &&
        view.getUint8(offset + 9) === 0
      ) {
        return new DataView(view.buffer, view.byteOffset + offset + 10, segmentLength - 8);
      }
    }

    offset += 2 + segmentLength;
  }

  return null;
}

function findTiffInPng(view: DataView): DataView | null {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    view.byteLength < 16 ||
    view.getUint32(0, false) !== 0x89504e47 ||
    view.getUint32(4, false) !== 0x0d0a1a0a
  ) {
    return null;
  }

  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const chunkLength = view.getUint32(offset, false);
    const chunkType = readAscii(view, offset + 4, 4);
    if (chunkType === 'eXIf' && offset + 8 + chunkLength <= view.byteLength) {
      return new DataView(view.buffer, view.byteOffset + offset + 8, chunkLength);
    }
    if (chunkType === 'IEND') break;
    offset += 12 + chunkLength;
  }

  return null;
}

function findTiffInWebp(view: DataView): DataView | null {
  if (
    view.byteLength < 20 ||
    readAscii(view, 0, 4) !== 'RIFF' ||
    readAscii(view, 8, 4) !== 'WEBP'
  ) {
    return null;
  }

  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'EXIF' && offset + 8 + chunkSize <= view.byteLength) {
      const dataStart = offset + 8;
      const headerLength =
        chunkSize >= 6 &&
        readAscii(view, dataStart, 4) === 'Exif' &&
        view.getUint16(dataStart + 4) === 0
          ? 6
          : 0;
      return new DataView(view.buffer, view.byteOffset + dataStart + headerLength, chunkSize - headerLength);
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  return null;
}

export function parseExifFromBuffer(buffer: ArrayBuffer): ParsedExifMetadataWith35mm {
  if (!buffer || buffer.byteLength < 12) {
    return { ...EMPTY_EXIF };
  }

  const view = new DataView(buffer);
  const tiff = findTiffInJpeg(view) ?? findTiffInPng(view) ?? findTiffInWebp(view);
  return tiff ? parseTiffExifBlock(tiff, 0) : { ...EMPTY_EXIF };
}

/**
 * Extracts only the verified 35mm-equivalent focal length (EXIF tag 0xA405)
 * from a JPEG, PNG, or WebP buffer without estimating or guessing.
 */
export function extractExifFocalLength35mm(buffer: ArrayBuffer): string | null {
  return parseExifFromBuffer(buffer).focalLength35mm ?? null;
}

export function parseFocalLength35mmInt(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const match = /^\s*(\d+)\s*(?:mm)?\s*$/i.exec(value);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : null;
}

export async function parseExifFromFile(file: File): Promise<ParsedExifMetadataWith35mm> {
  // Only need up to the first 512 KB for EXIF headers (fast even on 25 MB RAW/JPEG files)
  const sliceSize = Math.min(file.size, 512 * 1024);
  const buffer = await file.slice(0, sliceSize).arrayBuffer();
  return parseExifFromBuffer(buffer);
}

export function getReplacementCaptureMetadata(exif?: ParsedExifMetadata | null) {
  const deviceModel = (exif?.deviceModel ?? '').trim().slice(0, 80);
  const fields = {
    shutterSpeed: (exif?.shutterSpeed ?? '').trim().slice(0, 32),
    iso: (exif?.iso ?? '').trim().slice(0, 24),
    aperture: (exif?.aperture ?? '').trim().slice(0, 24),
    focalLength: (exif?.focalLength ?? '').trim().slice(0, 24),
  };
  return {
    // Firestore requires camera or phone. Use camera as the schema fallback.
    deviceType: exif?.deviceType ?? ('camera' as const),
    deviceModel: deviceModel.length >= 2 ? deviceModel : 'Unknown device',
    ...fields,
    captureSettings: buildCaptureSettingsSummary(fields).slice(0, 100),
    focalLength35mm: parseFocalLength35mmInt(exif?.focalLength35mm) ?? undefined,
  };
}
