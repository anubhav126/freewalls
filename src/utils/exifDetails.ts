export type ExifImageFormat = 'JPEG' | 'HEIC' | 'PNG' | 'WebP' | 'AVIF' | 'Original';

export interface RicherExifDetailsInput {
  imageUrl?: string;
  width?: number;
  height?: number;
  orientation?: string;
  deviceType?: string;
  deviceModel?: string;
  shutterSpeed?: string;
  iso?: string;
  aperture?: string;
  focalLength?: string;
  focalLength35mm?: string | number | null;
}

export interface RicherExifDetails {
  format: ExifImageFormat;
  aspectRatio: string;
  rawFocalLength: string | null;
  equivalent35mm: string | null;
  isEquivalentVerified: boolean;
  hasLocationFields: false;
}

interface VerifiedPhoneMainSensorSpec {
  pattern: RegExp;
  physicalFocalLengthMm: number;
  toleranceMm: number;
  equivalent35mm: number;
}

const FULL_FRAME_BODY_PATTERNS: RegExp[] = [
  /\bilce-(?:7|9|1)\b/i,
  /\bilce-(?:7[a-z0-9]*|9[a-z0-9]*|1[a-z0-9]*)\b/i,
  /\bdsc-rx1[a-z0-9]*\b/i,
  /\beos\s*(?:r1|r3|r5|r6|r8|rp|5d|6d|1d\s*x)\b/i,
  /\beos-1d\s*x\b/i,
  /\beos\s+r(?:\s|$)/i,
  /\bnikon\s+z\s*(?:5|6|7|8|9|f)(?:\s*(?:ii|iii))?\b/i,
  /\bz\s*(?:5|6|7|8|9|f)(?:\s*(?:ii|iii))?\b/i,
  /\b(?:d850|d780|d750|d610|d5|d6)\b/i,
  /\b(?:leica\s*)?(?:m10|m11|q2|q3|sl2|sl3)(?:\s|$|-)/i,
  /\b(?:dc-s1|dc-s5|lumix\s+s1|lumix\s+s5)[a-z0-9]*\b/i,
  /\bsigma\s+fp(?:\s*l)?\b/i,
];

const VERIFIED_PHONE_MAIN_SENSORS: VerifiedPhoneMainSensorSpec[] = [
  {
    pattern: /\biphone\s*(?:14|15|16)\s*pro(?:\s*max)?\b/i,
    physicalFocalLengthMm: 6.86,
    toleranceMm: 0.15,
    equivalent35mm: 24,
  },
  {
    pattern: /\biphone\s*(?:15|16)(?:\s*plus)?\b/i,
    physicalFocalLengthMm: 5.96,
    toleranceMm: 0.15,
    equivalent35mm: 26,
  },
  {
    pattern: /\biphone\s*13\s*pro(?:\s*max)?\b/i,
    physicalFocalLengthMm: 5.7,
    toleranceMm: 0.15,
    equivalent35mm: 26,
  },
  {
    pattern: /\bpixel\s*(?:8|9)\s*pro(?:\s*xl)?\b/i,
    physicalFocalLengthMm: 6.9,
    toleranceMm: 0.15,
    equivalent35mm: 24,
  },
  {
    pattern: /\bgalaxy\s*s2[34]\s*ultra\b/i,
    physicalFocalLengthMm: 6.3,
    toleranceMm: 0.15,
    equivalent35mm: 23,
  },
];

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const temp = y;
    y = x % y;
    x = temp;
  }
  return x || 1;
}

function parsePositiveFocalLengthMm(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 && value <= 2000 ? value : null;
  }
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*$/i.exec(trimmed);
  if (!match) return null;

  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 2000) {
    return null;
  }
  return parsed;
}

function isKnownFullFrameBody(deviceModel: string | undefined): boolean {
  if (!deviceModel) return false;
  const normalized = deviceModel.trim();
  if (!normalized) return false;
  return FULL_FRAME_BODY_PATTERNS.some((pattern) => pattern.test(normalized));
}

function matchVerifiedPhoneMainSensor(
  deviceModel: string | undefined,
  rawMm: number,
): number | null {
  if (!deviceModel) return null;
  const normalized = deviceModel.trim();
  if (!normalized) return null;

  for (const spec of VERIFIED_PHONE_MAIN_SENSORS) {
    if (
      spec.pattern.test(normalized) &&
      Math.abs(rawMm - spec.physicalFocalLengthMm) <= spec.toleranceMm
    ) {
      return spec.equivalent35mm;
    }
  }
  return null;
}

/**
 * Derives a clean display format label from an image URL or data URI.
 */
export function deriveImageFormat(imageUrl?: string): ExifImageFormat {
  const trimmed = (imageUrl ?? '').trim();
  if (!trimmed) return 'Original';

  if (trimmed.toLowerCase().startsWith('data:image/')) {
    const mimeSubtype = trimmed.slice(11).split(/[;,]/)[0].toLowerCase();
    if (mimeSubtype === 'jpeg' || mimeSubtype === 'jpg') return 'JPEG';
    if (mimeSubtype === 'heic' || mimeSubtype === 'heif') return 'HEIC';
    if (mimeSubtype === 'png') return 'PNG';
    if (mimeSubtype === 'webp') return 'WebP';
    if (mimeSubtype === 'avif') return 'AVIF';
    return 'Original';
  }

  let pathname = trimmed;
  try {
    pathname = new URL(trimmed).pathname;
  } catch {
    pathname = trimmed.split(/[?#]/)[0];
  }

  const cleanPath = pathname.split(/[?#]/)[0].toLowerCase();
  if (cleanPath.endsWith('.jpg') || cleanPath.endsWith('.jpeg')) return 'JPEG';
  if (cleanPath.endsWith('.heic') || cleanPath.endsWith('.heif')) return 'HEIC';
  if (cleanPath.endsWith('.png')) return 'PNG';
  if (cleanPath.endsWith('.webp')) return 'WebP';
  if (cleanPath.endsWith('.avif')) return 'AVIF';
  return 'Original';
}

/**
 * Computes an orientation-aware reduced aspect ratio (e.g. "4:3" or "3:4").
 */
export function computeAspectRatio(
  width?: number,
  height?: number,
  orientation?: string,
): string {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return '—';
  }

  let effectiveW = Math.round(width);
  let effectiveH = Math.round(height);
  if (effectiveW <= 0 || effectiveH <= 0) {
    return '—';
  }

  const normalizedOrientation = (orientation ?? '').trim().toLowerCase();
  if (normalizedOrientation === 'portrait' && effectiveW > effectiveH) {
    [effectiveW, effectiveH] = [effectiveH, effectiveW];
  } else if (normalizedOrientation === 'landscape' && effectiveH > effectiveW) {
    [effectiveW, effectiveH] = [effectiveH, effectiveW];
  }

  const divisor = gcd(effectiveW, effectiveH);
  return `${effectiveW / divisor}:${effectiveH / divisor}`;
}

/**
 * Builds richer verified EXIF details without guessing 35mm equivalents
 * or exposing any GPS/location fields.
 */
export function buildRicherExifDetails(input: RicherExifDetailsInput): RicherExifDetails {
  const format = deriveImageFormat(input.imageUrl);
  const aspectRatio = computeAspectRatio(input.width, input.height, input.orientation);

  const trimmedFocal = (input.focalLength ?? '').trim();
  const rawFocalLength = trimmedFocal && trimmedFocal !== '—' ? trimmedFocal : null;

  let equivalent35mm: string | null = null;
  let isEquivalentVerified = false;

  const verifiedTagMm = parsePositiveFocalLengthMm(input.focalLength35mm);
  if (verifiedTagMm !== null) {
    equivalent35mm = `${Math.round(verifiedTagMm)}mm`;
    isEquivalentVerified = true;
  } else {
    const rawMm = parsePositiveFocalLengthMm(rawFocalLength);
    if (rawMm !== null) {
      if (isKnownFullFrameBody(input.deviceModel)) {
        equivalent35mm = `${Math.round(rawMm)}mm`;
        isEquivalentVerified = true;
      } else {
        const phoneEq = matchVerifiedPhoneMainSensor(input.deviceModel, rawMm);
        if (phoneEq !== null) {
          equivalent35mm = `${phoneEq}mm`;
          isEquivalentVerified = true;
        }
      }
    }
  }

  return {
    format,
    aspectRatio,
    rawFocalLength,
    equivalent35mm,
    isEquivalentVerified,
    hasLocationFields: false,
  };
}
