import type { User } from 'firebase/auth';
import { SUGGESTED_TAGS } from '../data/suggestions';
import type { ParsedExifMetadata } from '../types/wallpaper';
import { deriveOrientation, normalizeTag } from '../utils/wallpaperFilters';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';

const GEMINI_API_KEY = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GEMINI_API_KEY || ''
).trim();

export interface AnalyzeWebImageInput {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  parsedExif: ParsedExifMetadata;
  user: User | null;
}

export interface WebImageAnalysisResult {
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

async function createCanvasThumbnailBase64(previewUrl: string): Promise<string | null> {
  try {
    const img = new Image();
    img.src = previewUrl;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('load failed'));
    });

    const maxDim = 512;
    const w = img.naturalWidth || 512;
    const h = img.naturalHeight || 512;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    const idx = dataUrl.indexOf(',');
    return idx >= 0 ? dataUrl.slice(idx + 1) : null;
  } catch {
    return null;
  }
}

async function analyzeWithGeminiDirect(base64: string): Promise<WebImageAnalysisResult | null> {
  if (!GEMINI_API_KEY) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);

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
                { inlineData: { mimeType: 'image/jpeg', data: base64 } },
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
      candidates?: { content?: { parts?: { text?: string }[] } }[];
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
    window.clearTimeout(timer);
  }
}

function extractDescriptiveFilenameTitle(fileName?: string | null): string | null {
  if (!fileName) return null;
  const stem = stripCoordinateText(fileName.replace(/\.[^.]+$/, '').trim());
  if (!stem) return null;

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
}): WebImageAnalysisResult {
  const tags: string[] = [];
  const orientation = deriveOrientation(input.width, input.height);

  let title = extractDescriptiveFilenameTitle(input.fileName);

  const isoNum = input.parsedExif.iso
    ? Number(input.parsedExif.iso.replace(/[^0-9]/g, ''))
    : null;
  const isLowLight = Boolean(isoNum && isoNum >= 1200);
  const shutterSeconds = parseShutterSeconds(input.parsedExif.shutterSpeed);

  if (shutterSeconds !== null && shutterSeconds >= 0.4) {
    tags.push('long-exposure');
    if (!title) title = isLowLight ? 'Night Long Exposure' : 'Motion Light Study';
  }

  if (isLowLight) {
    tags.push('night');
    if (!title) title = 'Night Ambient Study';
  }

  const focalNum = input.parsedExif.focalLength
    ? Number(input.parsedExif.focalLength.replace(/[^0-9.]/g, ''))
    : null;
  if (focalNum && focalNum > 0) {
    if (focalNum <= 20) {
      tags.push('wide-angle');
      if (!title) title = orientation === 'landscape' ? 'Wide Horizon Frame' : 'Vertical Wide Frame';
    } else if (focalNum >= 70) {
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

export async function analyzeWebWallpaperImage(
  input: AnalyzeWebImageInput,
): Promise<WebImageAnalysisResult> {
  if (GEMINI_API_KEY) {
    const base64 = await createCanvasThumbnailBase64(input.previewUrl);
    if (base64) {
      const aiResult = await analyzeWithGeminiDirect(base64);
      if (aiResult) return aiResult;
    }
  }

  return buildSmartWebFallback({
    fileName: input.file.name,
    width: input.width,
    height: input.height,
    parsedExif: input.parsedExif,
  });
}
