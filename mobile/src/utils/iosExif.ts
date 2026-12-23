import type { DeviceType, ParsedExifMetadata } from '../types/wallpaper';

import { formatRawFocalLength, normalizeFocalLength35mm } from './photoDetails';

const PHONE_KEYWORDS = [
  'iphone',
  'pixel',
  'galaxy',
  'sm-s',
  'sm-g',
  'sm-f',
  'sm-a',
  'oneplus',
  'xiaomi',
  'redmi',
  'poco',
  'huawei',
  'honor',
  'oppo',
  'vivo',
  'realme',
  'nothing phone',
  'xperia',
  'motorola',
  'moto g',
  'moto edge',
  'asus zenfone',
  'rog phone',
];

const CAMERA_BRANDS = [
  'sony',
  'canon',
  'nikon',
  'fujifilm',
  'fuji',
  'leica',
  'ricoh',
  'hasselblad',
  'olympus',
  'om digital',
  'panasonic',
  'lumix',
  'pentax',
  'sigma',
  'phase one',
  'dji',
  'gopro',
];

export function inferDeviceTypeFromExif(make: string | null, model: string | null): DeviceType | null {
  const combined = `${make ?? ''} ${model ?? ''}`.trim().toLowerCase();
  if (!combined) return null;

  for (const kw of PHONE_KEYWORDS) {
    if (combined.includes(kw)) return 'phone';
  }
  if (combined.includes('apple') && !combined.includes('mac')) {
    return 'phone';
  }
  for (const brand of CAMERA_BRANDS) {
    if (combined.includes(brand)) return 'camera';
  }
  return null;
}

export function formatDeviceName(make: string | null, model: string | null): string | null {
  const cleanMake = (make ?? '')
    .replace(/\b(corporation|corp\.?|co\.?,?\s*ltd\.?|inc\.?|imaging|camera\s+ag)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanModel = (model ?? '').replace(/\s+/g, ' ').trim();

  if (!cleanMake && !cleanModel) return null;
  if (!cleanModel) return cleanMake;
  if (!cleanMake) return cleanModel;

  if (cleanModel.toLowerCase().startsWith(cleanMake.toLowerCase())) {
    return cleanModel;
  }
  if (cleanMake.toLowerCase() === 'apple' && cleanModel.toLowerCase().includes('iphone')) {
    return cleanModel;
  }
  return `${cleanMake} ${cleanModel}`;
}

export function formatShutterSeconds(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds >= 1) {
    const rounded = Number(seconds.toFixed(1));
    return `${rounded}s`;
  }
  const denom = Math.round(1 / seconds);
  if (denom <= 1) return '1s';
  return `1/${denom}s`;
}

export function formatApertureNumber(fNumber: number): string | null {
  if (!Number.isFinite(fNumber) || fNumber <= 0) return null;
  const rounded = Number(fNumber.toFixed(1));
  return `f/${rounded}`;
}

export function formatFocalLengthNumber(mm: number): string | null {
  return formatRawFocalLength(mm);
}

export function formatIsoNumber(iso: number): string | null {
  if (!Number.isFinite(iso) || iso <= 0) return null;
  return `ISO ${Math.round(iso)}`;
}

export function buildCaptureSettingsSummary(fields: {
  focalLength?: string | null;
  aperture?: string | null;
  shutterSpeed?: string | null;
  iso?: string | null;
}): string {
  return [fields.focalLength, fields.aperture, fields.shutterSpeed, fields.iso]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}

function toFiniteNumber(value: unknown): number | null {
  const scalar = Array.isArray(value) ? value[0] : value;
  if (typeof scalar === 'number' && Number.isFinite(scalar)) return scalar;
  if (typeof scalar === 'string' && scalar.trim()) {
    const parsed = Number(scalar);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toCleanString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

/**
 * Normalizes the native EXIF dictionary returned by `expo-image-picker` on iOS
 * (which may include flat keys as well as nested `{Exif}` / `{TIFF}` dictionaries).
 */
export function parseNativeIosExif(
  rawExif: Record<string, unknown> | null | undefined,
): ParsedExifMetadata {
  if (!rawExif || typeof rawExif !== 'object') {
    return {
      deviceType: null,
      deviceModel: null,
      shutterSpeed: null,
      iso: null,
      aperture: null,
      focalLength: null,
      focalLength35mm: null,
      foundAny: false,
    };
  }

  const nestedTiff =
    rawExif['{TIFF}'] && typeof rawExif['{TIFF}'] === 'object'
      ? (rawExif['{TIFF}'] as Record<string, unknown>)
      : {};
  const nestedExif =
    rawExif['{Exif}'] && typeof rawExif['{Exif}'] === 'object'
      ? (rawExif['{Exif}'] as Record<string, unknown>)
      : {};

  const make = toCleanString(rawExif.Make ?? nestedTiff.Make);
  const model = toCleanString(rawExif.Model ?? nestedTiff.Model);

  const exposureVal = toFiniteNumber(rawExif.ExposureTime ?? nestedExif.ExposureTime);
  const fNumberVal = toFiniteNumber(rawExif.FNumber ?? nestedExif.FNumber);
  const isoVal = toFiniteNumber(
    rawExif.ISOSpeedRatings ??
      rawExif.PhotographicSensitivity ??
      nestedExif.ISOSpeedRatings ??
      nestedExif.PhotographicSensitivity,
  );
  const focalLength35mm = normalizeFocalLength35mm(toFiniteNumber(
    rawExif.FocalLenIn35mmFilm ?? rawExif.FocalLengthIn35mmFilm ??
      nestedExif.FocalLenIn35mmFilm ?? nestedExif.FocalLengthIn35mmFilm,
  ));
  const focalRaw = toFiniteNumber(rawExif.FocalLength ?? nestedExif.FocalLength);

  const deviceModel = formatDeviceName(make, model);
  const deviceType = inferDeviceTypeFromExif(make, model);
  const shutterSpeed = exposureVal !== null ? formatShutterSeconds(exposureVal) : null;
  const aperture = fNumberVal !== null ? formatApertureNumber(fNumberVal) : null;
  const iso = isoVal !== null ? formatIsoNumber(isoVal) : null;
  const focalLength = focalRaw === null ? null : formatFocalLengthNumber(focalRaw);
  const foundAny = Boolean(deviceModel || shutterSpeed || iso || aperture || focalLength || focalLength35mm);

  return {
    deviceType,
    deviceModel,
    shutterSpeed,
    iso,
    aperture,
    focalLength,
    focalLength35mm,
    foundAny,
  };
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
    focalLength35mm: normalizeFocalLength35mm(exif?.focalLength35mm) ?? undefined,
  };
}
