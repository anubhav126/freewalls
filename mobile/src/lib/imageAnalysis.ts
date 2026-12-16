import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import type { User } from 'firebase/auth';
import {
  SUGGESTED_TAGS,
  WALLPAPER_CONSTRAINTS,
  type ParsedExifMetadata,
} from '../types/wallpaper';
import { deriveOrientation, normalizeTag } from '../utils/wallpaperFilters';

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://freewalls.vercel.app'
).replace(/\/+$/, '');

const GEMINI_API_KEY = (process.env.EXPO_PUBLIC_GEMINI_API_KEY || '').trim();

export interface AnalyzeImageInput {
  uri: string;
  width: number;
  height: number;
  fileName?: string | null;
  rawExif?: Record<string, unknown> | null;
  parsedExif: ParsedExifMetadata;
  user: User | null;
}

export interface ImageAnalysisResult {
  title: string;
  tags: string[];
  source: 'ai-vision' | 'smart-exif';
}

const VISION_PROMPT = [
  'Analyze this photograph/wallpaper and respond with strict JSON containing exactly two keys: "title" and "tags".',
  '"title": A concise, evocative 2 to 5 word photography title describing the actual visual subject and mood (Title Case, no quotes, no trailing punctuation, max 60 characters). Never include GPS coordinates, street addresses, or exact city/location names.',
  `"tags": An array of 4 to 6 lowercase single-word or hyphenated tags accurately describing what is in the image, lighting, colors, and style (never include coordinates or addresses). When applicable, prefer tags from: ${SUGGESTED_TAGS.join(', ')}.`,
].join(' ');

function stripCoordinateText(val: string): string {
  return val
    .replace(/[-+]?\d{1,3}\.\d{3,}\s*[,;\s]\s*[-+]?\d{1,3}\.\d{3,}/g, '')
    .replace(/\b\d{1,3}°\s*\d{1,2}['′]\s*[\d.]+["″]?\s*[NSEW]\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return stripCoordinateText(raw)
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, WALLPAPER_CONSTRAINTS.titleMax);
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const stripped = stripCoordinateText(item);
    if (!stripped || /^\d+(\.\d+)?$/.test(stripped)) continue;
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

async function createThumbnailBase64(uri: string, width: number, height: number): Promise<string | null> {
  let savedUri: string | null = null;
  try {
    const context = ImageManipulator.manipulate(uri);
    if (width >= height) {
      context.resize({ width: 512 });
    } else {
      context.resize({ height: 512 });
    }
    const imageRef = await context.renderAsync();
    const result = await imageRef.saveAsync({
      format: SaveFormat.JPEG,
      compress: 0.65,
      base64: true,
    });
    savedUri = result.uri;
    return result.base64 ?? null;
  } catch {
    return null;
  } finally {
    if (savedUri) {
      void FileSystem.deleteAsync(savedUri, { idempotent: true }).catch(() => {});
    }
  }
}

async function analyzeWithGeminiDirect(base64: string): Promise<ImageAnalysisResult | null> {
  if (!GEMINI_API_KEY) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: VISION_PROMPT },
                {
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: base64,
                  },
                },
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
    );

    if (!res.ok) return null;

    const json = (await res.json()) as {
      candidates?: {
        content?: { parts?: { text?: string }[] };
      }[];
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const parsed = parseJsonFromModelText(rawText);
    if (!parsed) return null;

    const title = sanitizeTitle(parsed.title);
    const tags = sanitizeTags(parsed.tags);
    if (title.length < WALLPAPER_CONSTRAINTS.titleMin || tags.length < 1) {
      return null;
    }

    return { title, tags, source: 'ai-vision' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function analyzeWithBackendEndpoint(
  base64: string,
  user: User | null,
): Promise<ImageAnalysisResult | null> {
  if (!user) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const idToken = await user.getIdToken();
    const res = await fetch(`${API_BASE_URL}/api/analyze-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        imageBase64: base64,
        mimeType: 'image/jpeg',
      }),
    });

    if (!res.ok) return null;

    const json = (await res.json()) as { title?: unknown; tags?: unknown };
    const title = sanitizeTitle(json.title);
    const tags = sanitizeTags(json.tags);
    if (title.length < WALLPAPER_CONSTRAINTS.titleMin || tags.length < 1) {
      return null;
    }

    return { title, tags, source: 'ai-vision' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractDescriptiveFilenameTitle(fileName?: string | null): string | null {
  if (!fileName) return null;
  const stem = stripCoordinateText(fileName.replace(/\.[^.]+$/, '').trim());
  if (!stem) return null;

  // Ignore standard phone/camera/UUID auto-generated filenames
  if (
    /^(img|dsc|pxl|mvimg|vid|screenshot|screen_shot|photo|image|rpreplay)[_-]?\d+/i.test(stem) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(stem) ||
    /^\d{6,}$/.test(stem)
  ) {
    return null;
  }

  const words = stem
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 1 && !/^\d+$/.test(w))
    .slice(0, 5);

  if (words.length < 1) return null;
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
    .slice(0, WALLPAPER_CONSTRAINTS.titleMax);
}

function extractCaptureHour(rawExif?: Record<string, unknown> | null): number | null {
  if (!rawExif) return null;
  const nestedExif =
    rawExif['{Exif}'] && typeof rawExif['{Exif}'] === 'object'
      ? (rawExif['{Exif}'] as Record<string, unknown>)
      : {};
  const rawDate = rawExif.DateTimeOriginal ?? nestedExif.DateTimeOriginal;
  if (typeof rawDate !== 'string') return null;

  const match = rawDate.match(/\b(\d{2}):(\d{2}):\d{2}\b/);
  if (!match) return null;
  const hour = Number(match[1]);
  return Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : null;
}

function parseNumericExif(rawExif: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!rawExif) return null;
  const nestedExif =
    rawExif['{Exif}'] && typeof rawExif['{Exif}'] === 'object'
      ? (rawExif['{Exif}'] as Record<string, unknown>)
      : {};
  const val = rawExif[key] ?? nestedExif[key];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (Array.isArray(val) && typeof val[0] === 'number' && Number.isFinite(val[0])) return val[0];
  return null;
}

export function buildSmartExifFallback(input: AnalyzeImageInput): ImageAnalysisResult {
  const tags: string[] = [];
  const orientation = deriveOrientation(input.width, input.height);
  const hour = extractCaptureHour(input.rawExif);
  const exposure = parseNumericExif(input.rawExif, 'ExposureTime');
  const isoVal =
    parseNumericExif(input.rawExif, 'ISOSpeedRatings') ??
    parseNumericExif(input.rawExif, 'PhotographicSensitivity');
  const brightness = parseNumericExif(input.rawExif, 'BrightnessValue');
  const focal = parseNumericExif(input.rawExif, 'FocalLenIn35mmFilm') ??
    parseNumericExif(input.rawExif, 'FocalLength');

  let title = extractDescriptiveFilenameTitle(input.fileName);

  const isLowLight =
    (isoVal !== null && isoVal >= 1200) ||
    (brightness !== null && brightness < 0.5) ||
    (hour !== null && (hour >= 21 || hour < 5));

  if (exposure !== null && exposure >= 0.4) {
    if (!title) title = isLowLight ? 'Night Long Exposure' : 'Motion Light Study';
    tags.push('long-exposure');
  }

  if (hour !== null) {
    if (hour >= 5 && hour <= 7) {
      if (!title) title = 'Early Morning Light';
      tags.push('golden-hour', 'morning');
    } else if (hour >= 17 && hour <= 19) {
      if (!title) title = 'Golden Hour Horizon';
      tags.push('golden-hour', 'sunset');
    } else if (hour === 20) {
      if (!title) title = 'Blue Hour Dusk';
      tags.push('dusk', 'minimal');
    } else if (hour >= 21 || hour < 5) {
      if (!title) title = 'Midnight Frame';
      tags.push('night');
    }
  }

  if (isLowLight && !tags.includes('night')) {
    tags.push('night');
  }

  if (focal !== null) {
    if (focal <= 20) {
      tags.push('wide-angle');
      if (!title) title = orientation === 'landscape' ? 'Wide Horizon Frame' : 'Vertical Wide Frame';
    } else if (focal >= 70) {
      tags.push('telephoto');
      if (!title) title = 'Telephoto Detail Study';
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
  return {
    title: sanitizeTitle(title) || 'Untitled Wallpaper',
    tags: normalized.length > 0 ? normalized : ['minimal'],
    source: 'smart-exif',
  };
}

/**
 * Sees the image via multimodal AI Vision (when Gemini API or `/api/analyze-image`
 * is configured) to auto-generate a descriptive title and tags, gracefully falling
 * back to EXIF & scene heuristics when offline or unconfigured.
 */
export async function analyzeWallpaperImage(
  input: AnalyzeImageInput,
): Promise<ImageAnalysisResult> {
  const base64 = await createThumbnailBase64(input.uri, input.width, input.height);

  if (base64) {
    const direct = await analyzeWithGeminiDirect(base64);
    if (direct) return direct;

    const backend = await analyzeWithBackendEndpoint(base64, input.user);
    if (backend) return backend;
  }

  return buildSmartExifFallback(input);
}
