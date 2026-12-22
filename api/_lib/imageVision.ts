export const MAX_ANALYZE_IMAGE_BASE64_CHARS = 2_500_000;

export type AllowedVisionMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/heic'
  | 'image/heif';

export const ALLOWED_VISION_MIME_TYPES = new Set<AllowedVisionMimeType>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export const GEMINI_VISION_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'] as const;

const SUGGESTED_VISION_TAGS = [
  'minimal',
  'nature',
  'architecture',
  'street',
  'night',
  'mountains',
  'ocean',
  'desert',
  'monochrome',
  'botanical',
  'golden-hour',
  'dark',
] as const;

const TITLE_MIN_CHARS = 2;
const TITLE_MAX_CHARS = 100;
const TAG_MAX_CHARS = 32;
const TAGS_MAX_COUNT = 8;
const DEFAULT_GEMINI_TIMEOUT_MS = 10_000;

const VISION_PROMPT = [
  'Analyze this photograph/wallpaper and respond with strict JSON containing exactly two keys: "title" and "tags".',
  '"title": A concise, evocative 2 to 5 word photography title describing the actual visual subject and mood (Title Case, no quotes, no trailing punctuation, max 60 characters). Never output filenames, hashes, hex strings, camera codes, GPS coordinates, street addresses, or exact city/location names.',
  `"tags": An array of 4 to 6 lowercase single-word or hyphenated tags accurately describing what is in the image, lighting, colors, and style (never include coordinates, addresses, or hex hashes). When applicable, prefer tags from: ${SUGGESTED_VISION_TAGS.join(', ')}.`,
].join(' ');

export interface AnalyzeImageRequestPayload {
  imageBase64: string;
  mimeType: AllowedVisionMimeType;
}

export interface AnalyzeImageResult {
  title: string;
  tags: string[];
  source: 'ai-vision';
}

export interface AnalyzeImageOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class AnalyzeImageHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AnalyzeImageHttpError';
    this.status = status;
  }
}

function truncateCodePoints(str: string, maxUnits: number): string {
  if (maxUnits <= 0 || !str) return '';
  if (str.length <= maxUnits) return str;
  let out = '';
  for (const cp of Array.from(str)) {
    if (out.length + cp.length > maxUnits) break;
    out += cp;
  }
  return out.trim();
}

function normalizeTag(raw: string): string {
  return truncateCodePoints(
    raw
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, ''),
    TAG_MAX_CHARS,
  ).replace(/^-+|-+$/g, '');
}

/**
 * Strips decimal GPS pairs, DMS coordinates, and numbered street addresses
 * while preserving evocative photography wording such as "Empty Street at Dusk".
 */
export function stripLocationAndAddresses(val: string): string {
  return val
    .replace(
      /\b(?:lat(?:itude)?|lon(?:gitude)?)\s*[:=]?\s*[-+]?\d{1,3}(?:\.\d+)?(?:\s*°\s*[NS])?(?:[\s,;]+(?:lon(?:gitude)?|lng)\s*[:=]?\s*[-+]?\d{1,3}(?:\.\d+)?(?:\s*°\s*[EW])?)?/gi,
      '',
    )
    .replace(
      /[-+]?\d{1,3}\.\d{3,}\s*°?\s*[NS]?\s*[,;\s]\s*[-+]?\d{1,3}\.\d{3,}\s*°?\s*[EW]?/gi,
      '',
    )
    .replace(/\b\d{1,3}°\s*\d{1,2}['′]\s*[\d.]+["″]?\s*[NSEW]\b/gi, '')
    .replace(
      /\b\d{1,5}\s+(?:[A-Za-z0-9.'-]+\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Parkway|Pkwy|Highway|Hwy|Terrace|Ter|Trail|Trl)\b\.?(?:\s*,?\s*[A-Za-z\s]{2,25}(?:,\s*[A-Z]{2})?(?:\s+\d{5}(?:-\d{4})?)?)?/gi,
      '',
    )
    .replace(/\bP\.?\s*O\.?\s*Box\s+\d+\b/gi, '')
    .replace(/\b(?:gps|coordinates?)\s*[:=]\s*[^,;]+/gi, '')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s\-–—:|/]+|[,\s\-–—:|/]+$/g, '')
    .replace(/\b(?:at|in|near|from|on)\s*$/i, '')
    .trim();
}

/**
 * Returns true if the candidate string is a hex/SHA hash, UUID, camera/social
 * file code, or opaque alphanumeric identifier rather than a descriptive title.
 */
export function isHashOrNonDescriptiveTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed) return true;

  const hasSpaces = /\s/.test(trimmed);
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  if (!hasSpaces) {
    const compactNoSpaces = trimmed.replace(/[-_]+/g, '');
    if (
      /^(?:0x)?[0-9a-f]{16,}$/i.test(compactNoSpaces) &&
      (/\d/.test(compactNoSpaces) || compactNoSpaces.length >= 24)
    ) {
      return true;
    }
    if (
      /^[0-9a-f]{8,15}$/i.test(compactNoSpaces) &&
      /\d/.test(compactNoSpaces) &&
      /[a-f]/i.test(compactNoSpaces) &&
      !/^[a-z]+[-_]?\d{1,4}$/i.test(trimmed)
    ) {
      return true;
    }
  } else {
    const joined = tokens.join('');
    // Reject only when EVERY whitespace-separated token is a hex+digit group (e.g. "0136 3b0f 24dc b28c")
    if (
      tokens.length >= 2 &&
      tokens.every((tok) => /^[0-9a-f]+$/i.test(tok) && /\d/.test(tok)) &&
      /[a-f]/i.test(joined) &&
      joined.length >= 12
    ) {
      return true;
    }
  }
  if (
    /^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (
    /^(?:img|dsc|pxl|mvimg|vid|rpreplay)[_ -]*[a-z0-9_-]*\d+[a-z0-9_-]*$/i.test(
      trimmed,
    ) ||
    /^(?:screenshot|screen[_ -]?shot)(?:[_ -]+\d.*)?$/i.test(trimmed) ||
    /^(?:whatsapp|signal|telegram|snapchat)(?:[_ -]+(?:image|photo|video))?(?:[_ -]*\d.*)?$/i.test(
      trimmed,
    ) ||
    /^(?:photo|image)[_ -]*\d+[a-z0-9_-]*$/i.test(trimmed) ||
    /^(?:clean|thumb)-[0-9a-f-]{8,}$/i.test(trimmed)
  ) {
    return true;
  }

  if (tokens.length === 1) {
    const single = tokens[0];
    if (/^[a-zA-Z0-9]{12,}$/.test(single) && /\d/.test(single)) {
      return true;
    }
  }

  for (const tok of tokens) {
    const cleanTok = tok.replace(/[^a-zA-Z0-9-]/g, '');
    if (/^(?:0x)?[0-9a-f]{12,}$/i.test(cleanTok)) return true;
    if (/^\d{6,}$/.test(cleanTok)) return true;
    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        cleanTok,
      )
    ) {
      return true;
    }
    for (const part of cleanTok.split('-')) {
      if (part.length >= 12 && /\d/.test(part) && /[a-z]/i.test(part)) {
        return true;
      }
      if (/^(?:0x)?[0-9a-f]{12,}$/i.test(part)) {
        return true;
      }
    }
  }

  return !/[a-zA-Z]/.test(trimmed);
}

export function sanitizeVisionTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = truncateCodePoints(
    stripLocationAndAddresses(raw)
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/[.!?]+$/, '')
      .replace(/\s+/g, ' ')
      .trim(),
    TITLE_MAX_CHARS,
  );
  if (Array.from(cleaned).length < TITLE_MIN_CHARS) return '';
  if (isHashOrNonDescriptiveTitle(cleaned)) return '';
  return cleaned;
}

export function sanitizeVisionTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const stripped = stripLocationAndAddresses(item);
    if (!stripped || /^\d+(\.\d+)?$/.test(stripped)) continue;
    if (isHashOrNonDescriptiveTitle(stripped)) continue;

    const clean = normalizeTag(stripped);
    if (!clean || /^\d+$/.test(clean) || seen.has(clean)) continue;
    if (isHashOrNonDescriptiveTitle(clean)) continue;

    seen.add(clean);
    out.push(clean);
    if (out.length >= TAGS_MAX_COUNT) break;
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

function isAllowedMime(value: string): value is AllowedVisionMimeType {
  return ALLOWED_VISION_MIME_TYPES.has(value as AllowedVisionMimeType);
}

export function validateAnalyzeImageInput(rawBody: unknown): AnalyzeImageRequestPayload {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new AnalyzeImageHttpError(400, 'Request body must be a JSON object.');
  }

  const record = rawBody as Record<string, unknown>;
  const rawBase64 = record.imageBase64;
  const rawMimeType = record.mimeType;

  if (typeof rawBase64 !== 'string') {
    throw new AnalyzeImageHttpError(400, 'Missing imageBase64 string.');
  }

  if (rawBase64.length > MAX_ANALYZE_IMAGE_BASE64_CHARS) {
    throw new AnalyzeImageHttpError(
      413,
      'Image payload exceeds the 2,500,000 character limit.',
    );
  }

  let trimmedBase64 = rawBase64.trim();
  if (!trimmedBase64) {
    throw new AnalyzeImageHttpError(400, 'Image payload cannot be empty.');
  }

  if (rawMimeType !== undefined && typeof rawMimeType !== 'string') {
    throw new AnalyzeImageHttpError(400, 'Invalid mimeType value.');
  }

  let dataUriMime: AllowedVisionMimeType | null = null;
  if (trimmedBase64.toLowerCase().startsWith('data:')) {
    const dataUriMatch = trimmedBase64.match(/^data:([^;,]+);base64,([\s\S]*)$/i);
    if (!dataUriMatch) {
      throw new AnalyzeImageHttpError(400, 'Malformed base64 data URI.');
    }
    const candidateMime = dataUriMatch[1].trim().toLowerCase();
    if (!isAllowedMime(candidateMime)) {
      throw new AnalyzeImageHttpError(
        400,
        'Unsupported mimeType. Allowed: image/jpeg, image/png, image/webp, image/heic.',
      );
    }
    dataUriMime = candidateMime;
    trimmedBase64 = dataUriMatch[2].trim();
  }

  let mimeType: AllowedVisionMimeType = dataUriMime ?? 'image/jpeg';
  if (rawMimeType !== undefined) {
    const normalizedMime = rawMimeType.trim().toLowerCase();
    if (!isAllowedMime(normalizedMime)) {
      throw new AnalyzeImageHttpError(
        400,
        'Unsupported mimeType. Allowed: image/jpeg, image/png, image/webp, image/heic.',
      );
    }
    if (dataUriMime && dataUriMime !== normalizedMime) {
      throw new AnalyzeImageHttpError(
        400,
        'Data URI mimeType does not match mimeType field.',
      );
    }
    mimeType = normalizedMime;
  }

  const compactBase64 = trimmedBase64.replace(/\s+/g, '');
  if (!compactBase64) {
    throw new AnalyzeImageHttpError(400, 'Image payload cannot be empty.');
  }

  if (compactBase64.length > MAX_ANALYZE_IMAGE_BASE64_CHARS) {
    throw new AnalyzeImageHttpError(
      413,
      'Image payload exceeds the 2,500,000 character limit.',
    );
  }

  // Linear-time standard base64 validation without regex backtracking
  if (
    compactBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(compactBase64)
  ) {
    throw new AnalyzeImageHttpError(400, 'Invalid base64 image payload.');
  }

  return {
    imageBase64: compactBase64,
    mimeType,
  };
}

interface GeminiResponsePart {
  text?: string;
  thought?: boolean;
}

interface GeminiGenerateContentResponse {
  candidates?: {
    content?: {
      parts?: GeminiResponsePart[];
    };
  }[];
}

function extractModelText(json: GeminiGenerateContentResponse): string | null {
  const parts = json.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;
  const nonThought = parts.find(
    (p) => !p.thought && typeof p.text === 'string' && p.text.trim().length > 0,
  );
  if (nonThought?.text) return nonThought.text;
  const fallbackPart = parts.find(
    (p) => typeof p.text === 'string' && p.text.trim().length > 0,
  );
  return fallbackPart?.text ?? null;
}

export async function analyzeImageWithGemini(
  input: AnalyzeImageRequestPayload,
  options?: AnalyzeImageOptions,
): Promise<AnalyzeImageResult> {
  const apiKey = (options?.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new AnalyzeImageHttpError(
      503,
      'Gemini Vision analysis is not configured on this server (missing GEMINI_API_KEY).',
    );
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS;
  let sawRejectedOutput = false;

  for (const model of GEMINI_VISION_MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: VISION_PROMPT },
                  {
                    inlineData: {
                      mimeType: input.mimeType,
                      data: input.imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.35,
              maxOutputTokens: 512,
              ...(model.startsWith('gemini-2.5-')
                ? { thinkingConfig: { thinkingBudget: 0 } }
                : {}),
            },
          }),
        },
      );

      if (!res.ok) {
        continue;
      }

      const json = (await res.json()) as GeminiGenerateContentResponse;
      const rawText = extractModelText(json);
      if (!rawText) {
        sawRejectedOutput = true;
        continue;
      }

      const parsed = parseJsonFromModelText(rawText);
      if (!parsed) {
        sawRejectedOutput = true;
        continue;
      }

      const title = sanitizeVisionTitle(parsed.title);
      const tags = sanitizeVisionTags(parsed.tags);
      if (!title || tags.length < 1) {
        sawRejectedOutput = true;
        continue;
      }

      return {
        title,
        tags,
        source: 'ai-vision',
      };
    } catch {
      // Network error or timeout on primary model -> fall back to next model
    } finally {
      clearTimeout(timer);
    }
  }

  if (sawRejectedOutput) {
    throw new AnalyzeImageHttpError(
      422,
      'Could not detect a descriptive title from this image.',
    );
  }

  throw new AnalyzeImageHttpError(
    502,
    'AI vision analysis service is temporarily unavailable.',
  );
}

export async function analyzeImagePayload(
  rawBody: unknown,
  options?: AnalyzeImageOptions,
): Promise<AnalyzeImageResult> {
  const input = validateAnalyzeImageInput(rawBody);
  const apiKey = (options?.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new AnalyzeImageHttpError(
      503,
      'Gemini Vision analysis is not configured on this server (missing GEMINI_API_KEY).',
    );
  }
  return analyzeImageWithGemini(input, { ...options, apiKey });
}
