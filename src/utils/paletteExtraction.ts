export const COLOR_TONES = [
  'all',
  'dark',
  'light',
  'warm',
  'cool',
  'vibrant',
  'pastel',
  'monochrome',
] as const;

export type ColorTone = Exclude<(typeof COLOR_TONES)[number], 'all'>;
export type ColorToneFilter = (typeof COLOR_TONES)[number];

export interface PaletteSwatch {
  hex: string;
  label: string;
  ratio: number;
}

export interface ExtractedPalette {
  dominantColors: PaletteSwatch[];
  tones: ColorTone[];
  primaryColor: string;
}

export interface PaletteBackfillRecord {
  id?: string;
  tones?: readonly string[];
  dominantColors?: readonly { hex?: string; label?: string; ratio?: number }[];
  primaryColor?: string;
  pixels?: Uint8ClampedArray | Uint8Array | null;
  width?: number;
  height?: number;
}

export interface BackfillPaletteOptions<T extends PaletteBackfillRecord> {
  dryRun?: boolean;
  resolvePixels?: (record: T) => {
    pixels: Uint8ClampedArray | Uint8Array | null | undefined;
    width: number;
    height: number;
  } | null | undefined;
  onUpdate?: (id: string, palette: ExtractedPalette) => void;
}

export interface BackfillPaletteUpdate {
  id: string;
  palette: ExtractedPalette;
}

export interface BackfillPaletteResult {
  dryRun: boolean;
  total: number;
  skipped: number;
  updated: number;
  failed: number;
  updates: BackfillPaletteUpdate[];
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface HslColor {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
  chroma: number; // 0..1
}

interface QuantBucket {
  key: number;
  sumR: number;
  sumG: number;
  sumB: number;
  count: number;
}

const MAX_SAMPLED_PIXELS = 4096;
const MAX_DOMINANT_SWATCHES = 5;
const MIN_OPAQUE_ALPHA = 16;

const VALID_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_TONE_SET = new Set<string>(COLOR_TONES.filter((t) => t !== 'all'));

export function normalizeColorToneFilter(raw: unknown): ColorToneFilter {
  const tone = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_TONE_SET.has(tone) ? (tone as ColorTone) : 'all';
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function toHexByte(value: number): string {
  return clampByte(value).toString(16).padStart(2, '0').toUpperCase();
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function parseHexToRgb(hex: string | undefined | null): RgbColor | null {
  if (typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  if (!VALID_HEX_RE.test(trimmed)) return null;
  const r = Number.parseInt(trimmed.slice(1, 3), 16);
  const g = Number.parseInt(trimmed.slice(3, 5), 16);
  const b = Number.parseInt(trimmed.slice(5, 7), 16);
  return { r, g, b };
}

function srgbChannelToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function computeRelativeLuminance(r: number, g: number, b: number): number {
  const rLin = srgbChannelToLinear(r);
  const gLin = srgbChannelToLinear(g);
  const bLin = srgbChannelToLinear(b);
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const chroma = max - min;
  const l = (max + min) / 2;

  if (chroma === 0) {
    return { h: 0, s: 0, l, chroma: 0 };
  }

  const s = l > 0.5 ? chroma / (2 - max - min) : chroma / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / chroma + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / chroma + 2) * 60;
  } else {
    h = ((rn - gn) / chroma + 4) * 60;
  }

  return { h, s, l, chroma };
}

function describeRgbColor(r: number, g: number, b: number): string {
  const { h, s, l, chroma } = rgbToHsl(r, g, b);

  if (chroma < 0.1) {
    if (l < 0.16) return 'Obsidian';
    if (l < 0.35) return 'Charcoal';
    if (l < 0.65) return 'Slate Gray';
    if (l < 0.85) return 'Silver';
    return 'Snow';
  }

  if (h >= 345 || h < 15) {
    return l > 0.7 ? 'Blush' : l < 0.32 ? 'Burgundy' : 'Crimson';
  }
  if (h < 38) {
    return l > 0.7 ? 'Peach' : l < 0.32 ? 'Rust' : 'Coral';
  }
  if (h < 65) {
    return l > 0.72 ? 'Cream' : l < 0.35 ? 'Olive' : 'Amber';
  }
  if (h < 155) {
    return l > 0.7 ? 'Mint' : l < 0.3 ? 'Forest' : 'Emerald';
  }
  if (h < 195) {
    return l > 0.7 ? 'Ice' : l < 0.3 ? 'Deep Teal' : 'Teal';
  }
  if (h < 245) {
    return l > 0.72 ? 'Sky' : l < 0.3 ? 'Midnight' : s > 0.65 ? 'Cobalt' : 'Slate Blue';
  }
  if (h < 290) {
    return l > 0.72 ? 'Lavender' : l < 0.3 ? 'Indigo' : 'Violet';
  }
  return l > 0.72 ? 'Rose' : l < 0.3 ? 'Plum' : 'Magenta';
}

function isWarmHue(hue: number): boolean {
  return hue >= 330 || hue < 75;
}

function isCoolHue(hue: number): boolean {
  return hue >= 140 && hue < 290;
}

/**
 * Classifies weighted RGB swatches into semantic color tones:
 * - `dark`: weighted mean relative luminance < 0.18
 * - `light`: weighted mean relative luminance >= 0.58
 * - `monochrome`: weighted mean chroma < 0.12 (low saturation across the palette)
 * - `warm`: non-monochrome with >= 55% of chromatic weight in warm hues (330..360 or 0..75 deg)
 * - `cool`: non-monochrome with >= 55% of chromatic weight in cool hues (140..290 deg)
 * - `vibrant`: non-monochrome with weighted mean saturation >= 0.60 and lightness in [0.25, 0.72]
 * - `pastel`: non-monochrome with weighted mean lightness >= 0.68, saturation >= 0.18, and chroma <= 0.45
 */
function classifyTonesFromWeightedColors(
  entries: readonly { r: number; g: number; b: number; weight: number }[]
): ColorTone[] {
  let totalWeight = 0;
  let weightedLuminance = 0;
  let weightedChroma = 0;
  let weightedSaturation = 0;
  let weightedLightness = 0;
  let chromaticWeight = 0;
  let warmWeight = 0;
  let coolWeight = 0;

  for (const entry of entries) {
    if (!Number.isFinite(entry.weight) || entry.weight <= 0) continue;
    const lum = computeRelativeLuminance(entry.r, entry.g, entry.b);
    const hsl = rgbToHsl(entry.r, entry.g, entry.b);

    totalWeight += entry.weight;
    weightedLuminance += lum * entry.weight;
    weightedChroma += hsl.chroma * entry.weight;
    weightedSaturation += hsl.s * entry.weight;
    weightedLightness += hsl.l * entry.weight;

    if (hsl.chroma >= 0.1) {
      chromaticWeight += entry.weight;
      if (isWarmHue(hsl.h)) warmWeight += entry.weight;
      if (isCoolHue(hsl.h)) coolWeight += entry.weight;
    }
  }

  if (totalWeight <= 0) return [];

  const meanLum = weightedLuminance / totalWeight;
  const meanChroma = weightedChroma / totalWeight;
  const meanSat = weightedSaturation / totalWeight;
  const meanLightness = weightedLightness / totalWeight;

  const tones: ColorTone[] = [];

  if (meanLum < 0.18) {
    tones.push('dark');
  } else if (meanLum >= 0.58) {
    tones.push('light');
  }

  if (meanChroma < 0.12 || chromaticWeight === 0) {
    tones.push('monochrome');
    return tones;
  }

  if (warmWeight / chromaticWeight >= 0.55) {
    tones.push('warm');
  } else if (coolWeight / chromaticWeight >= 0.55) {
    tones.push('cool');
  }

  if (meanSat >= 0.6 && meanLightness >= 0.25 && meanLightness <= 0.72) {
    tones.push('vibrant');
  } else if (meanLightness >= 0.68 && meanSat >= 0.18 && meanChroma <= 0.45) {
    tones.push('pastel');
  }

  return tones;
}

/**
 * Extracts a deterministic dominant color palette and tone classification from an RGBA pixel buffer.
 * Returns `null` on invalid, empty, mismatched, or fully transparent buffers without throwing,
 * ensuring upload publication is never blocked by palette extraction failures.
 */
export function extractPaletteFromPixels(
  pixels: Uint8ClampedArray | Uint8Array | null | undefined,
  width: number,
  height: number
): ExtractedPalette | null {
  try {
    if (!(pixels instanceof Uint8ClampedArray || pixels instanceof Uint8Array)) {
      return null;
    }
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width <= 0 ||
      height <= 0
    ) {
      return null;
    }

    const totalPixels = width * height;
    if (!Number.isSafeInteger(totalPixels) || !Number.isSafeInteger(totalPixels * 4)) {
      return null;
    }
    if (pixels.length !== totalPixels * 4) {
      return null;
    }

    const step = Math.max(1, Math.floor(totalPixels / MAX_SAMPLED_PIXELS));
    const buckets = new Map<number, QuantBucket>();
    let sampledCount = 0;

    for (let pixelIndex = 0; pixelIndex < totalPixels; pixelIndex += step) {
      const offset = pixelIndex * 4;
      const a = pixels[offset + 3];
      if (a < MIN_OPAQUE_ALPHA) continue;

      const r = pixels[offset];
      const g = pixels[offset + 1];
      const b = pixels[offset + 2];
      // 4-bit per channel quantization (4096 deterministic buckets)
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const existing = buckets.get(key);
      if (existing) {
        existing.sumR += r;
        existing.sumG += g;
        existing.sumB += b;
        existing.count += 1;
      } else {
        buckets.set(key, { key, sumR: r, sumG: g, sumB: b, count: 1 });
      }
      sampledCount += 1;
    }

    if (sampledCount === 0 || buckets.size === 0) {
      return null;
    }

    const sortedBuckets = Array.from(buckets.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.key - b.key;
    });

    const topBuckets = sortedBuckets.slice(0, MAX_DOMINANT_SWATCHES);
    const dominantColors: PaletteSwatch[] = [];
    const weightedEntries: { r: number; g: number; b: number; weight: number }[] = [];

    for (const bucket of topBuckets) {
      const avgR = clampByte(bucket.sumR / bucket.count);
      const avgG = clampByte(bucket.sumG / bucket.count);
      const avgB = clampByte(bucket.sumB / bucket.count);
      const ratio = Math.round((bucket.count / sampledCount) * 1000) / 1000;
      dominantColors.push({
        hex: rgbToHex(avgR, avgG, avgB),
        label: describeRgbColor(avgR, avgG, avgB),
        ratio,
      });
      weightedEntries.push({ r: avgR, g: avgG, b: avgB, weight: bucket.count });
    }

    if (dominantColors.length === 0) {
      return null;
    }

    const tones = classifyTonesFromWeightedColors(weightedEntries);

    return {
      dominantColors,
      tones,
      primaryColor: dominantColors[0].hex,
    };
  } catch {
    return null;
  }
}

/**
 * Checks whether a wallpaper-like item matches the active color/tone filter.
 * Derives tones from `dominantColors` if `tones` is absent, and returns `false`
 * cleanly when a specific tone is active on an item without palette metadata.
 */
export function matchesColorToneFilter(
  item: { tones?: readonly string[]; dominantColors?: readonly { hex?: string }[] } | null | undefined,
  tone: ColorToneFilter
): boolean {
  if (tone === 'all') return true;
  if (!item) return false;

  if (Array.isArray(item.tones) && item.tones.length > 0) {
    return item.tones.some(
      (entry) => typeof entry === 'string' && entry.trim().toLowerCase() === tone
    );
  }

  if (Array.isArray(item.dominantColors) && item.dominantColors.length > 0) {
    const weightedEntries: { r: number; g: number; b: number; weight: number }[] = [];
    for (let i = 0; i < item.dominantColors.length; i += 1) {
      const swatch = item.dominantColors[i];
      const rgb = parseHexToRgb(swatch?.hex);
      if (!rgb) continue;
      // Use descending positional weight when ratio is not provided
      weightedEntries.push({
        ...rgb,
        weight: item.dominantColors.length - i,
      });
    }
    if (weightedEntries.length === 0) return false;
    const derivedTones = classifyTonesFromWeightedColors(weightedEntries);
    return derivedTones.includes(tone);
  }

  return false;
}

export function hasValidWallpaperPalette(record: PaletteBackfillRecord): boolean {
  const hasValidTones =
    Array.isArray(record.tones) &&
    record.tones.length > 0 &&
    record.tones.every((tone) => typeof tone === 'string' && VALID_TONE_SET.has(tone));
  const hasValidSwatches =
    Array.isArray(record.dominantColors) &&
    record.dominantColors.some((swatch) => parseHexToRgb(swatch?.hex) !== null);
  return hasValidTones && hasValidSwatches;
}

/**
 * Idempotently computes palette backfill updates for wallpaper records missing valid palette data.
 * Defaults to `dryRun = true` so callers must explicitly opt in before applying updates.
 */
export function backfillWallpaperPalettes<T extends PaletteBackfillRecord>(
  records: readonly T[] | null | undefined,
  options?: BackfillPaletteOptions<T>
): BackfillPaletteResult {
  const dryRun = options?.dryRun ?? true;
  if (!Array.isArray(records) || records.length === 0) {
    return {
      dryRun,
      total: 0,
      skipped: 0,
      updated: 0,
      failed: 0,
      updates: [],
    };
  }

  let skipped = 0;
  let updated = 0;
  let failed = 0;
  const updates: BackfillPaletteUpdate[] = [];

  for (const record of records) {
    if (!record || typeof record !== 'object') {
      failed += 1;
      continue;
    }

    if (hasValidWallpaperPalette(record)) {
      skipped += 1;
      continue;
    }

    const resolved = options?.resolvePixels
      ? options.resolvePixels(record)
      : {
          pixels: record.pixels,
          width: record.width ?? 0,
          height: record.height ?? 0,
        };

    const palette = resolved
      ? extractPaletteFromPixels(resolved.pixels, resolved.width, resolved.height)
      : null;

    if (!palette) {
      failed += 1;
      continue;
    }

    const id = typeof record.id === 'string' ? record.id : '';
    updates.push({ id, palette });
    updated += 1;

    if (!dryRun) {
      options?.onUpdate?.(id, palette);
    }
  }

  return {
    dryRun,
    total: records.length,
    skipped,
    updated,
    failed,
    updates,
  };
}

/**
 * Loads an image URL into a bounded 64x64 HTML canvas in the browser and extracts its palette.
 * Returns `null` on SSR, non-browser environments, load/CORS errors, or timeouts so upload
 * publication is never blocked.
 */
export async function extractPaletteFromImageUrl(
  imageUrl: string
): Promise<ExtractedPalette | null> {
  try {
    if (
      typeof imageUrl !== 'string' ||
      !imageUrl.trim() ||
      typeof document === 'undefined' ||
      typeof Image === 'undefined'
    ) {
      return null;
    }

    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      let settled = false;
      const finish = (result: HTMLImageElement | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        el.onload = null;
        el.onerror = null;
        resolve(result);
      };
      const timer = setTimeout(() => {
        finish(null);
        el.removeAttribute('src');
      }, 1500);
      el.onload = () => finish(el);
      el.onerror = () => finish(null);
      el.src = imageUrl;
    });

    if (!img || !img.naturalWidth || !img.naturalHeight) {
      return null;
    }

    const targetWidth = Math.max(1, Math.min(64, img.naturalWidth));
    const targetHeight = Math.max(1, Math.min(64, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    return extractPaletteFromPixels(imageData.data, targetWidth, targetHeight);
  } catch {
    return null;
  }
}
