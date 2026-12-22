import type { User } from 'firebase/auth';
import { SUGGESTED_TAGS } from '../data/suggestions';
import type { Orientation, ParsedExifMetadata } from '../types/wallpaper';
import { deriveOrientation, normalizeTag } from '../utils/wallpaperFilters';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';

const GEMINI_API_KEY = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GEMINI_API_KEY || ''
).trim();

const MAX_ANALYZE_BASE64_CHARS = 2_500_000;
const MAX_RAW_FILE_FALLBACK_BYTES = 1_800_000;
const VISION_TIMEOUT_MS = 15_000;

const ALLOWED_VISION_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
]);

export type WebImageAnalysisSource = 'ai-vision' | 'visual-mood' | 'smart-exif';

export interface CanvasVisualStats {
  avgLuminance: number;
  luminanceStdDev: number;
  avgSaturation: number;
  avgWarmth: number;
  dominantHue:
    | 'monochrome'
    | 'gold'
    | 'crimson'
    | 'emerald'
    | 'teal'
    | 'cobalt'
    | 'violet'
    | 'neutral';
  darkRatio: number;
  brightRatio: number;
  topBottomContrast: number;
}

export interface AnalyzeWebImageInput {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  parsedExif: ParsedExifMetadata;
  user: User | null;
  signal?: AbortSignal;
}

export interface WebImageAnalysisResult {
  title: string;
  tags: string[];
  source: WebImageAnalysisSource;
  visualStats?: CanvasVisualStats | null;
}

const VISION_PROMPT = [
  'Analyze this photograph/wallpaper and respond with strict JSON containing exactly two keys: "title" and "tags".',
  '"title": A concise, evocative 2 to 5 word photography title describing the actual visual subject and mood (Title Case, no quotes, no trailing punctuation, max 60 characters). Never include GPS coordinates, street addresses, or exact city/location names.',
  `"tags": An array of 4 to 6 lowercase single-word or hyphenated tags accurately describing what is in the image, lighting, colors, and style (never include coordinates or addresses). When applicable, prefer tags from: ${SUGGESTED_TAGS.join(', ')}.`,
].join(' ');

const FILENAME_GENERATED_PREFIX_RE =
  /^(?:_?(?:img|dsc[fn]?|pxl|mvimg|vid|rpreplay)(?:[_-\s]|\d|$)|(?:screenshot|screen[_ -]?shot|whatsapp|signal|telegram|snapchat)(?:[_ -]|\d|$)|(?:clean|thumb)[_-]|(?:photo|image|picture|pic|wallpaper|untitled|download)[_-]?\d+(?:[_ -]|$))/i;

const TITLE_OPAQUE_PREFIX_RE =
  /^(?:_?(?:img|dsc[fn]?|pxl|mvimg|vid|rpreplay)[_-]?\d+|(?:screenshot|screen[_ -]?shot)[_-]?\d+|whatsapp[_ -]image|signal[_ -]\d+|telegram[_ -]\d+|snapchat[_ -]\d+)/i;

const UUID_ANYWHERE_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const UUID_PREFIX_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

function hasEmbeddedHexHash(value: string): boolean {
  const regex = /(?:^|[^0-9a-f])([0-9a-f]{24,})(?=$|[^0-9a-f])/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(value)) !== null) {
    const hex = match[1];
    if (/\d/.test(hex)) return true;
    if (hex.length >= 32 && new Set(hex.toLowerCase()).size > 2) return true;
  }
  return false;
}

const GENERIC_FILENAME_WORDS = new Set([
  'image',
  'img',
  'photo',
  'pic',
  'picture',
  'wallpaper',
  'thumb',
  'thumbnail',
  'clean',
  'untitled',
  'download',
  'downloads',
  'screenshot',
  'camera',
  'phone',
  'file',
  'export',
  'copy',
  'edited',
  'final',
  'new',
  'media',
  'attachment',
  'at',
  'from',
  'edit',
  'my',
  'raw',
  'full',
  'orig',
  'original',
  'cropped',
  'resized',
  'compressed',
  'hdr',
]);

function stripCoordinateText(val: string): string {
  return val
    .replace(/[-+]?\d{1,3}\.\d{3,}\s*[,;\s]\s*[-+]?\d{1,3}\.\d{3,}/g, '')
    .replace(/\b\d{1,3}°\s*\d{1,2}['′]\s*[\d.]+["″]?\s*[NSEW]\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Truncates text without exceeding UTF-16 code-unit bounds or splitting surrogate pairs.
 */
function truncateCodeUnitSafe(value: string, maxUnits: number): string {
  if (maxUnits <= 0 || !value) return '';
  if (value.length <= maxUnits) return value;
  let out = '';
  for (const ch of value) {
    if (out.length + ch.length > maxUnits) break;
    out += ch;
  }
  return out.trimEnd();
}

/**
 * Detects opaque hashes, UUIDs, pure digits, and single >=12-char alphanumeric+digit tokens.
 */
function isOpaqueToken(token: string): boolean {
  const clean = token.trim();
  if (!clean) return true;
  if (/^\d+$/.test(clean)) return true;
  if (/^[0-9a-f]{12,}$/i.test(clean)) return true;
  if (/^[0-9a-f]{8,}$/i.test(clean) && /\d/.test(clean)) return true;
  if (/^[a-z0-9]{12,}$/i.test(clean) && /\d/.test(clean)) return true;
  return false;
}

/**
 * Rejects hashes, UUIDs, and generated IDs that should never appear in a wallpaper title.
 */
export function isOpaqueHashOrTitle(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (UUID_ANYWHERE_RE.test(trimmed) || UUID_PREFIX_RE.test(trimmed)) return true;
  if (hasEmbeddedHexHash(trimmed)) return true;
  if (TITLE_OPAQUE_PREFIX_RE.test(trimmed)) return true;

  const hasSpaces = /\s/.test(trimmed);
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  if (!hasSpaces) {
    const compactNoSpaces = trimmed.replace(/[-_]+/g, '');
    if (
      /^[0-9a-f]{16,}$/i.test(compactNoSpaces) &&
      (/\d/.test(compactNoSpaces) || compactNoSpaces.length >= 24)
    ) {
      return true;
    }
    const alnumOnly = trimmed.replace(/[^a-zA-Z0-9]/g, '');
    if (
      isOpaqueToken(trimmed) ||
      (alnumOnly.length >= 12 && /\d/.test(alnumOnly) && /^[a-z0-9]+$/i.test(alnumOnly))
    ) {
      return true;
    }
  } else {
    const joined = tokens.join('');
    // Reject only when every whitespace token is a hex+digit group (never rejecting e.g. "Dead Beef Cafe 2025")
    if (
      tokens.length >= 2 &&
      tokens.every((tok) => /^[0-9a-f]+$/i.test(tok) && /\d/.test(tok)) &&
      /[a-f]/i.test(joined) &&
      joined.length >= 12
    ) {
      return true;
    }
    if (
      tokens.some((tok) => {
        const cleanTok = tok.replace(/[^a-zA-Z0-9]/g, '');
        if (!cleanTok || /^\d{1,5}$/.test(cleanTok)) return false;
        return isOpaqueToken(cleanTok);
      })
    ) {
      return true;
    }
  }

  return !/[a-zA-Z]/.test(trimmed);
}

export function sanitizeTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = stripCoordinateText(raw)
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || isOpaqueHashOrTitle(cleaned)) {
    return '';
  }

  return truncateCodeUnitSafe(cleaned, WALLPAPER_CONSTRAINTS.titleMax);
}

export function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const stripped = stripCoordinateText(item);
    if (!stripped || /^\d+(\.\d+)?$/.test(stripped)) continue;
    if (isOpaqueHashOrTitle(stripped)) continue;
    const clean = normalizeTag(stripped);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= WALLPAPER_CONSTRAINTS.tagsMax) break;
  }
  return out;
}

function parseJsonFromModelText(text: string): { title?: unknown; tags?: unknown } | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as { title?: unknown; tags?: unknown };
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as { title?: unknown; tags?: unknown };
    } catch {
      return null;
    }
  }
}

/**
 * Computes luminance, saturation, warmth, and hue dominance from RGBA pixel data.
 */
export function analyzeCanvasPixels(
  data: ArrayLike<number>,
  width: number,
  height: number,
): CanvasVisualStats | null {
  if (!data || width <= 0 || height <= 0 || data.length < 4) {
    return null;
  }

  const totalPixels = Math.min(width * height, Math.floor(data.length / 4));
  if (totalPixels <= 0) return null;

  let count = 0;
  let lumSum = 0;
  let lumSqSum = 0;
  let satSum = 0;
  let warmthSum = 0;
  let darkCount = 0;
  let brightCount = 0;
  let topLumSum = 0;
  let topCount = 0;
  let bottomLumSum = 0;
  let bottomCount = 0;

  const hueWeights = {
    gold: 0,
    crimson: 0,
    emerald: 0,
    teal: 0,
    cobalt: 0,
    violet: 0,
  };

  const midRow = Math.floor(height / 2);

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 4;
    const a = data[offset + 3];
    if (a < 16) continue;

    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];

    const rNorm = r / 255;
    const gNorm = g / 255;
    const bNorm = b / 255;

    const lum = 0.2126 * rNorm + 0.7152 * gNorm + 0.0722 * bNorm;
    const max = Math.max(rNorm, gNorm, bNorm);
    const min = Math.min(rNorm, gNorm, bNorm);
    const delta = max - min;
    const sat = max > 0 ? delta / max : 0;
    const warmth = rNorm - bNorm;

    count += 1;
    lumSum += lum;
    lumSqSum += lum * lum;
    satSum += sat;
    warmthSum += warmth;

    if (lum < 0.16) darkCount += 1;
    if (lum > 0.84) brightCount += 1;

    const row = Math.floor(i / width);
    if (row < midRow) {
      topLumSum += lum;
      topCount += 1;
    } else {
      bottomLumSum += lum;
      bottomCount += 1;
    }

    if (sat >= 0.14 && max >= 0.08 && delta > 0) {
      let hueDeg = 0;
      if (max === rNorm) {
        hueDeg = 60 * (((gNorm - bNorm) / delta) % 6);
      } else if (max === gNorm) {
        hueDeg = 60 * ((bNorm - rNorm) / delta + 2);
      } else {
        hueDeg = 60 * ((rNorm - gNorm) / delta + 4);
      }
      if (hueDeg < 0) hueDeg += 360;

      const weight = sat * (0.4 + 0.6 * max);
      if (hueDeg >= 18 && hueDeg < 55) {
        hueWeights.gold += weight;
      } else if (hueDeg >= 55 && hueDeg < 155) {
        hueWeights.emerald += weight;
      } else if (hueDeg >= 155 && hueDeg < 205) {
        hueWeights.teal += weight;
      } else if (hueDeg >= 205 && hueDeg < 260) {
        hueWeights.cobalt += weight;
      } else if (hueDeg >= 260 && hueDeg < 335) {
        hueWeights.violet += weight;
      } else {
        hueWeights.crimson += weight;
      }
    }
  }

  if (count === 0) return null;

  const avgLuminance = lumSum / count;
  const variance = Math.max(0, lumSqSum / count - avgLuminance * avgLuminance);
  const luminanceStdDev = Math.sqrt(variance);
  const avgSaturation = satSum / count;
  const avgWarmth = warmthSum / count;

  let dominantHue: CanvasVisualStats['dominantHue'] = 'neutral';
  if (avgSaturation < 0.09) {
    dominantHue = 'monochrome';
  } else {
    let bestHue: keyof typeof hueWeights | null = null;
    let bestWeight = 0;
    for (const [hue, weight] of Object.entries(hueWeights) as [keyof typeof hueWeights, number][]) {
      if (weight > bestWeight) {
        bestWeight = weight;
        bestHue = hue;
      }
    }
    if (bestHue && bestWeight > count * 0.02) {
      dominantHue = bestHue;
    }
  }

  const topAvg = topCount > 0 ? topLumSum / topCount : avgLuminance;
  const bottomAvg = bottomCount > 0 ? bottomLumSum / bottomCount : avgLuminance;

  return {
    avgLuminance,
    luminanceStdDev,
    avgSaturation,
    avgWarmth,
    dominantHue,
    darkRatio: darkCount / count,
    brightRatio: brightCount / count,
    topBottomContrast: topAvg - bottomAvg,
  };
}

/**
 * Translates 64x64 visual stats into evocative title and mood tags.
 */
export function buildVisualMoodFromStats(
  stats: CanvasVisualStats,
  orientation: Orientation,
  parsedExif?: ParsedExifMetadata,
): { title: string; tags: string[] } {
  const tags: string[] = [];
  let title = '';

  if (stats.dominantHue === 'monochrome' || stats.avgSaturation < 0.09) {
    tags.push('monochrome', 'minimal');
    if (stats.avgLuminance < 0.26) {
      tags.push('dark');
      title = 'Noir Monochrome Study';
    } else if (stats.avgLuminance > 0.72) {
      title = 'High Key Minimalist Study';
    } else if (stats.luminanceStdDev >= 0.22) {
      title = 'Silver Gelatin Shadows';
    } else {
      title = 'Muted Monochrome Frame';
    }
  } else if (stats.avgLuminance < 0.26) {
    tags.push('night', 'dark');
    if (stats.avgWarmth > 0.1 || stats.dominantHue === 'gold' || stats.dominantHue === 'crimson') {
      title = 'Midnight Amber Glow';
    } else if (stats.avgWarmth < -0.06 || stats.dominantHue === 'cobalt' || stats.dominantHue === 'teal') {
      title = 'Deep Nocturne Blue';
    } else if (stats.dominantHue === 'violet') {
      title = 'Twilight Violet Haze';
    } else {
      tags.push('minimal');
      title = 'Shadow & Quiet Light';
    }
  } else if (stats.avgLuminance > 0.74) {
    tags.push('minimal');
    if (stats.avgSaturation < 0.22) {
      title = 'Soft Overcast Minimalism';
    } else if (stats.avgWarmth > 0.08 || stats.dominantHue === 'gold') {
      tags.push('golden-hour');
      title = 'Sunlit Warm Minimalism';
    } else if (stats.avgWarmth < -0.06 || stats.dominantHue === 'cobalt' || stats.dominantHue === 'teal') {
      title = 'Airy Pale Horizon';
    } else {
      title = 'Luminous Daylight Frame';
    }
  } else {
    switch (stats.dominantHue) {
      case 'gold':
        tags.push('golden-hour', 'minimal');
        title = stats.avgSaturation >= 0.35 ? 'Golden Hour Warmth' : 'Warm Amber Horizon';
        break;
      case 'crimson':
        tags.push('golden-hour', stats.avgLuminance < 0.42 ? 'dark' : 'minimal');
        title = 'Crimson Dusk Glow';
        break;
      case 'emerald':
        tags.push('nature', 'botanical');
        title = 'Verdant Foliage Study';
        break;
      case 'teal':
        tags.push('ocean', 'minimal');
        title = 'Coastal Teal Calm';
        break;
      case 'cobalt':
        tags.push('minimal', stats.avgLuminance < 0.42 ? 'dark' : 'nature');
        title = stats.topBottomContrast > 0.12 ? 'Azure Sky Horizon' : 'Cobalt Twilight Mood';
        break;
      case 'violet':
        tags.push('night', 'minimal');
        title = 'Dusk Violet Atmosphere';
        break;
      default:
        if (stats.avgWarmth > 0.05) {
          tags.push('minimal', 'nature');
          title = 'Warm Earth & Stone';
        } else if (stats.avgWarmth < -0.05) {
          tags.push('minimal');
          title = 'Slate & Mist Study';
        } else {
          tags.push('minimal');
          title = 'Balanced Tonal Study';
        }
        break;
    }
  }

  if (orientation === 'portrait') tags.push('portrait');
  else if (orientation === 'landscape') tags.push('landscape');

  if (parsedExif?.deviceType === 'phone') tags.push('mobile-shot');
  else if (parsedExif?.deviceType === 'camera') tags.push('photography');

  const normalized = sanitizeTags(tags);
  return {
    title: sanitizeTitle(title) || 'Balanced Tonal Study',
    tags: normalized.length > 0 ? normalized : ['minimal'],
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function parseDataUrl(dataUrl: string): { base64: string; mimeType: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const normalizedMime = match[1].toLowerCase() === 'image/heif' ? 'image/heic' : match[1].toLowerCase();
  if (!ALLOWED_VISION_MIME_TYPES.has(normalizedMime)) return null;
  if (!match[2] || match[2].length > MAX_ANALYZE_BASE64_CHARS) return null;
  return { mimeType: normalizedMime, base64: match[2] };
}

function normalizeRawVisionMime(file: File): string | null {
  const rawType = (file.type || '').toLowerCase().trim();
  if (rawType === 'image/heif') return 'image/heic';
  if (ALLOWED_VISION_MIME_TYPES.has(rawType)) return rawType;
  const lowerName = (file.name || '').toLowerCase();
  if (lowerName.endsWith('.heic') || lowerName.endsWith('.heif')) return 'image/heic';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return null;
}

async function readRawFileBase64Fallback(
  file: File,
  previewUrl: string,
): Promise<{ base64: string | null; mimeType: string | null }> {
  const fromDataUrl = parseDataUrl(previewUrl);
  if (fromDataUrl) return fromDataUrl;

  const mimeType = normalizeRawVisionMime(file);
  if (!mimeType || file.size <= 0 || file.size > MAX_RAW_FILE_FALLBACK_BYTES) {
    return { base64: null, mimeType: null };
  }
  try {
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    if (!base64 || base64.length > MAX_ANALYZE_BASE64_CHARS) {
      return { base64: null, mimeType: null };
    }
    return { base64, mimeType };
  } catch {
    return { base64: null, mimeType: null };
  }
}

async function extractCanvasVisualAndBase64(
  previewUrl: string,
  file: File,
  signal?: AbortSignal,
): Promise<{
  base64: string | null;
  mimeType: string | null;
  visualStats: CanvasVisualStats | null;
}> {
  if (signal?.aborted) {
    return { base64: null, mimeType: null, visualStats: null };
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const raw = await readRawFileBase64Fallback(file, previewUrl);
    return { ...raw, visualStats: null };
  }

  try {
    const img = new Image();
    img.decoding = 'async';

    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error('aborted'));
        return;
      }
      const timeoutId = globalThis.setTimeout(() => {
        cleanup();
        reject(new Error('image load timeout'));
      }, 8000);

      const onAbort = () => {
        cleanup();
        reject(new Error('aborted'));
      };
      const onLoad = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('load failed'));
      };
      const cleanup = () => {
        globalThis.clearTimeout(timeoutId);
        img.onload = null;
        img.onerror = null;
        signal?.removeEventListener('abort', onAbort);
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      img.onload = onLoad;
      img.onerror = onError;
      img.src = previewUrl;
    });

    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (w <= 0 || h <= 0) {
      const raw = await readRawFileBase64Fallback(file, previewUrl);
      return { ...raw, visualStats: null };
    }

    // 1. Fast 64x64 visual mood sampling
    let visualStats: CanvasVisualStats | null = null;
    try {
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = 64;
      sampleCanvas.height = 64;
      const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
      if (sampleCtx) {
        sampleCtx.drawImage(img, 0, 0, 64, 64);
        const imageData = sampleCtx.getImageData(0, 0, 64, 64);
        visualStats = analyzeCanvasPixels(imageData.data, 64, 64);
      }
    } catch {
      visualStats = null;
    }

    // 2. Resized JPEG payload for AI vision (bounded under 2.5M base64 chars)
    const encodePass = (maxDim: number, quality: number): { base64: string; mimeType: string } | null => {
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      return parseDataUrl(dataUrl);
    };

    const encoded = encodePass(512, 0.72) ?? encodePass(384, 0.55);

    return {
      base64: encoded?.base64 ?? null,
      mimeType: encoded?.mimeType ?? null,
      visualStats,
    };
  } catch {
    if (signal?.aborted) {
      return { base64: null, mimeType: null, visualStats: null };
    }
    const raw = await readRawFileBase64Fallback(file, previewUrl);
    return { ...raw, visualStats: null };
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  parentSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), VISION_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();

  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  try {
    return await globalThis.fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

async function analyzeViaServerApi(
  base64: string,
  mimeType: string,
  user: User,
  visualStats: CanvasVisualStats | null,
  parentSignal?: AbortSignal,
): Promise<WebImageAnalysisResult | null> {
  if (!base64 || base64.length > MAX_ANALYZE_BASE64_CHARS || parentSignal?.aborted) {
    return null;
  }

  const attempt = async (forceRefresh: boolean): Promise<{ status: number; result: WebImageAnalysisResult | null }> => {
    let idToken = '';
    try {
      idToken = (await user.getIdToken(forceRefresh))?.trim() ?? '';
    } catch {
      return { status: 0, result: null };
    }
    if (!idToken || parentSignal?.aborted) {
      return { status: 0, result: null };
    }

    try {
      const res = await fetchWithTimeout(
        '/api/analyze-image',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
          }),
        },
        parentSignal,
      );

      if (!res.ok) {
        return { status: res.status, result: null };
      }

      const json = (await res.json()) as { title?: unknown; tags?: unknown };
      const title = sanitizeTitle(json?.title);
      const tags = sanitizeTags(json?.tags);
      if (title.length < WALLPAPER_CONSTRAINTS.titleMin || tags.length < 1) {
        return { status: res.status, result: null };
      }

      return {
        status: res.status,
        result: { title, tags, source: 'ai-vision', visualStats },
      };
    } catch {
      return { status: 0, result: null };
    }
  };

  const first = await attempt(false);
  if (first.result) return first.result;
  if (first.status === 401 && !parentSignal?.aborted) {
    const refreshed = await attempt(true);
    return refreshed.result;
  }
  return null;
}

async function analyzeWithGeminiDirect(
  base64: string,
  mimeType: string,
  visualStats: CanvasVisualStats | null,
  parentSignal?: AbortSignal,
): Promise<WebImageAnalysisResult | null> {
  if (!GEMINI_API_KEY || !base64 || base64.length > MAX_ANALYZE_BASE64_CHARS || parentSignal?.aborted) {
    return null;
  }

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const model of models) {
    if (parentSignal?.aborted) return null;
    try {
      const res = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: VISION_PROMPT },
                  { inlineData: { mimeType, data: base64 } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.35,
              maxOutputTokens: 256,
            },
          }),
        },
        parentSignal,
      );

      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;

      const parsed = parseJsonFromModelText(rawText);
      if (!parsed) continue;

      const title = sanitizeTitle(parsed.title);
      const tags = sanitizeTags(parsed.tags);
      if (title.length < WALLPAPER_CONSTRAINTS.titleMin || tags.length < 1) {
        continue;
      }

      return { title, tags, source: 'ai-vision', visualStats };
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Extracts a clean Title Case name from descriptive filenames while rejecting hashes,
 * UUIDs, camera/screenshot/social prefixes, and opaque alphanumeric tokens.
 */
export function extractDescriptiveFilenameTitle(fileName?: string | null): string | null {
  if (!fileName) return null;
  const baseName = fileName.split(/[\\/]/).pop()?.trim() ?? '';
  if (!baseName) return null;

  const stem = stripCoordinateText(baseName.replace(/\.[^.]+$/, '').trim());
  if (!stem) return null;

  if (
    FILENAME_GENERATED_PREFIX_RE.test(stem) ||
    UUID_ANYWHERE_RE.test(stem) ||
    UUID_PREFIX_RE.test(stem) ||
    hasEmbeddedHexHash(stem)
  ) {
    return null;
  }

  const compact = stem.replace(/[-_\s]/g, '');
  if (
    /^[0-9a-f]{12,}$/i.test(stem) ||
    (/^[0-9a-f]{16,}$/i.test(compact) && /\d/.test(compact)) ||
    (/^[a-z0-9]{12,}$/i.test(stem) && /\d/.test(stem))
  ) {
    return null;
  }

  const rawTokens = stem
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  const hadOpaqueToken = rawTokens.some((token) => isOpaqueToken(token) && token.length >= 8);
  const words = rawTokens
    .filter((w) => w.length > 1 && !isOpaqueToken(w))
    .slice(0, 5);

  if (words.length < 1) return null;

  if (words.length === 1 && GENERIC_FILENAME_WORDS.has(words[0].toLowerCase())) {
    return null;
  }
  if (hadOpaqueToken && words.every((w) => GENERIC_FILENAME_WORDS.has(w.toLowerCase()) || w.length <= 2)) {
    return null;
  }

  const formatted = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');

  return truncateCodeUnitSafe(formatted, WALLPAPER_CONSTRAINTS.titleMax);
}

function parseShutterSeconds(raw?: string | null): number | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/s$/i, '');
  if (clean.includes('/')) {
    const [num, den] = clean.split('/').map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
    return null;
  }
  const val = Number(clean);
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function buildSmartWebFallback(input: {
  fileName?: string | null;
  width: number;
  height: number;
  parsedExif: ParsedExifMetadata;
  visualStats?: CanvasVisualStats | null;
}): WebImageAnalysisResult {
  const tags: string[] = [];
  const orientation = deriveOrientation(input.width, input.height);

  const descriptiveTitle = extractDescriptiveFilenameTitle(input.fileName);
  let title = descriptiveTitle;

  const isoNum = input.parsedExif.iso
    ? Number(input.parsedExif.iso.replace(/[^0-9]/g, ''))
    : null;
  const isLowLight = Boolean(isoNum && isoNum >= 1200);
  const shutterSeconds = parseShutterSeconds(input.parsedExif.shutterSpeed);

  if (shutterSeconds !== null && shutterSeconds >= 0.4) {
    tags.push('long-exposure');
    if (!title && !input.visualStats) {
      title = isLowLight ? 'Night Long Exposure' : 'Motion Light Study';
    }
  }

  if (isLowLight) {
    tags.push('night');
    if (!title && !input.visualStats) {
      title = 'Night Ambient Study';
    }
  }

  const focalNum = input.parsedExif.focalLength
    ? Number(input.parsedExif.focalLength.replace(/[^0-9.]/g, ''))
    : null;
  if (focalNum && focalNum > 0) {
    if (focalNum <= 20) {
      tags.push('wide-angle');
      if (!title && !input.visualStats) {
        title = orientation === 'landscape' ? 'Wide Horizon Frame' : 'Vertical Wide Frame';
      }
    } else if (focalNum >= 70) {
      tags.push('telephoto');
      if (!title && !input.visualStats) {
        title = 'Telephoto Detail Study';
      }
    }
  }

  const visualMood = input.visualStats
    ? buildVisualMoodFromStats(input.visualStats, orientation, input.parsedExif)
    : null;

  if (visualMood) {
    tags.push(...visualMood.tags);
    if (!title) {
      title = visualMood.title;
    }
  }

  if (!title) {
    if (input.parsedExif.deviceModel) {
      title =
        orientation === 'portrait'
          ? `Vertical Frame · ${input.parsedExif.deviceModel}`
          : `Widescreen · ${input.parsedExif.deviceModel}`;
    } else {
      title = orientation === 'portrait' ? 'Editorial Vertical Frame' : 'Minimalist Horizon Frame';
    }
  }

  if (orientation === 'portrait') tags.push('portrait');
  else if (orientation === 'landscape') tags.push('landscape');
  else tags.push('minimal');

  if (input.parsedExif.deviceType === 'phone') {
    tags.push('mobile-shot');
  } else {
    tags.push('photography');
  }

  if (tags.length < 3) {
    tags.push('minimal');
  }

  const normalized = sanitizeTags(tags);
  const usedVisualTitle = Boolean(visualMood && !descriptiveTitle);

  return {
    title: sanitizeTitle(title) || 'Minimalist Horizon Frame',
    tags: normalized.length > 0 ? normalized : ['minimal'],
    source: usedVisualTitle ? 'visual-mood' : 'smart-exif',
    visualStats: input.visualStats ?? null,
  };
}

export async function analyzeWebWallpaperImage(
  input: AnalyzeWebImageInput,
): Promise<WebImageAnalysisResult> {
  const { base64, mimeType, visualStats } = await extractCanvasVisualAndBase64(
    input.previewUrl,
    input.file,
    input.signal,
  );

  if (base64 && mimeType && !input.signal?.aborted) {
    if (input.user) {
      const serverResult = await analyzeViaServerApi(
        base64,
        mimeType,
        input.user,
        visualStats,
        input.signal,
      );
      if (serverResult) return serverResult;
    }

    if (GEMINI_API_KEY && !input.signal?.aborted) {
      const aiResult = await analyzeWithGeminiDirect(
        base64,
        mimeType,
        visualStats,
        input.signal,
      );
      if (aiResult) return aiResult;
    }
  }

  return buildSmartWebFallback({
    fileName: input.file.name,
    width: input.width,
    height: input.height,
    parsedExif: input.parsedExif,
    visualStats,
  });
}
