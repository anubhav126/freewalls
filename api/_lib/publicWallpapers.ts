import {
  isWallpaperPubliclyEligible,
  type PublicationState,
} from '../../src/utils/wallpaperEligibility.js';
import {
  COLOR_TONES,
  type ColorTone,
  type PaletteSwatch,
} from '../../src/utils/paletteExtraction.js';
import { isBrowserRenderablePreviewUrl } from '../../src/utils/wallpaperUrls.js';

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0290408139';
const FIRESTORE_DATABASE_ID =
  process.env.FIREBASE_FIRESTORE_DATABASE_ID || 'ai-studio-f3941efd-d52a-40fd-8176-31f02959906f';

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;
const CACHE_TTL_MS = 60_000;

export interface SeoWallpaper {
  id: string;
  uploaderUid: string;
  uploaderName: string;
  uploaderPhotoUrl: string;
  title: string;
  description: string;
  deviceType: 'camera' | 'phone';
  deviceModel: string;
  shutterSpeed: string;
  iso: string;
  aperture: string;
  focalLength: string;
  focalLength35mm?: number;
  captureSettings: string;
  tags: string[];
  imageUrl: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  status?: PublicationState;
  width: number;
  height: number;
  fileSizeBytes: number;
  orientation: 'landscape' | 'portrait' | 'square';
  visibility: 'public' | 'private';
  favoritesCount: number;
  downloadsCount: number;
  dominantColors?: PaletteSwatch[];
  tones?: ColorTone[];
  primaryColor?: string;
  createdAtMs: number;
  updatedAtIso?: string;
  source: 'firestore';
}

interface FirestoreFieldValue {
  stringValue?: string;
  integerValue?: string | number;
  doubleValue?: number;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreFieldValue[] };
  mapValue?: { fields?: Record<string, FirestoreFieldValue> };
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreFieldValue>;
  updateTime?: string;
}

let cachedFeed: { items: SeoWallpaper[]; fetchedAt: number } | null = null;
let inflightFeed: Promise<SeoWallpaper[]> | null = null;

function readString(fields: Record<string, FirestoreFieldValue>, key: string): string {
  const val = fields[key]?.stringValue;
  return typeof val === 'string' ? val : '';
}

function readNumber(fields: Record<string, FirestoreFieldValue>, key: string, fallback = 0): number {
  const field = fields[key];
  if (!field) return fallback;
  if (typeof field.doubleValue === 'number' && Number.isFinite(field.doubleValue)) {
    return field.doubleValue;
  }
  if (field.integerValue !== undefined) {
    const parsed = Number(field.integerValue);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function readTimestampMs(fields: Record<string, FirestoreFieldValue>, key: string): number {
  const raw = fields[key]?.timestampValue;
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return readNumber(fields, key, Date.now());
}

function readTags(fields: Record<string, FirestoreFieldValue>): string[] {
  const values = fields.tags?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue.trim() : ''))
    .filter(Boolean);
}

const VALID_COLOR_TONES = new Set<string>(COLOR_TONES.filter((t) => t !== 'all'));

function readPaletteFields(fields: Record<string, FirestoreFieldValue>): {
  dominantColors?: PaletteSwatch[];
  tones?: ColorTone[];
  primaryColor?: string;
} {
  const rawPrimary = readString(fields, 'primaryColor');
  const primaryColor = /^#[0-9a-fA-F]{6}$/.test(rawPrimary) ? rawPrimary.toUpperCase() : undefined;

  const rawToneValues = fields.tones?.arrayValue?.values;
  const tones = Array.isArray(rawToneValues)
    ? rawToneValues
        .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue.trim().toLowerCase() : ''))
        .filter((t): t is ColorTone => VALID_COLOR_TONES.has(t))
    : undefined;

  const rawSwatches = fields.dominantColors?.arrayValue?.values;
  const dominantColors = Array.isArray(rawSwatches)
    ? rawSwatches
        .map((entry) => {
          const swatchFields = entry?.mapValue?.fields;
          if (!swatchFields) return null;
          const hex = readString(swatchFields, 'hex');
          const label = readString(swatchFields, 'label');
          const ratio = readNumber(swatchFields, 'ratio', 0);
          if (!/^#[0-9a-fA-F]{6}$/.test(hex) || !label) return null;
          return { hex: hex.toUpperCase(), label, ratio };
        })
        .filter((s): s is PaletteSwatch => s !== null)
    : undefined;

  return {
    ...(dominantColors && dominantColors.length > 0 ? { dominantColors } : {}),
    ...(tones && tones.length > 0 ? { tones } : {}),
    ...(primaryColor ? { primaryColor } : {}),
  };
}

function parseDoc(doc: FirestoreDocument): SeoWallpaper | null {
  if (!doc.name || !doc.fields) return null;
  const id = doc.name.split('/').pop() || '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;

  const fields = doc.fields;
  const title = readString(fields, 'title');
  const imageUrl = readString(fields, 'imageUrl');
  const uploaderName = readString(fields, 'uploaderName');
  const deviceModel = readString(fields, 'deviceModel');
  if (!title || !imageUrl || !uploaderName || !deviceModel) return null;

  const visibility = readString(fields, 'visibility') === 'private' ? 'private' : 'public';
  const rawStatus = readString(fields, 'status');
  const status: PublicationState | undefined =
    rawStatus === 'processing' ||
    rawStatus === 'ready' ||
    rawStatus === 'published' ||
    rawStatus === 'failed'
      ? rawStatus
      : undefined;

  if (rawStatus && !status) {
    return null;
  }

  const rawThumb = readString(fields, 'thumbnailUrl');
  const rawPreview = readString(fields, 'previewUrl');

  if (
    !isWallpaperPubliclyEligible({
      visibility,
      status,
      imageUrl,
      thumbnailUrl: rawThumb || undefined,
      previewUrl: rawPreview || undefined,
    })
  ) {
    return null;
  }
  const rawOrientation = readString(fields, 'orientation');
  const orientation =
    rawOrientation === 'portrait' || rawOrientation === 'square' ? rawOrientation : 'landscape';

  const shutterSpeed = readString(fields, 'shutterSpeed');
  const iso = readString(fields, 'iso');
  const aperture = readString(fields, 'aperture');
  const focalLength = readString(fields, 'focalLength');
  const focalLength35mm = readNumber(fields, 'focalLength35mm');
  const captureSettings =
    readString(fields, 'captureSettings') ||
    [focalLength, aperture, shutterSpeed, iso].filter(Boolean).join(' · ');

  return {
    id,
    uploaderUid: readString(fields, 'uploaderUid'),
    uploaderName,
    uploaderPhotoUrl: readString(fields, 'uploaderPhotoUrl'),
    title,
    description: readString(fields, 'description'),
    deviceType: readString(fields, 'deviceType') === 'phone' ? 'phone' : 'camera',
    deviceModel,
    shutterSpeed,
    iso,
    aperture,
    focalLength,
    focalLength35mm:
      Number.isInteger(focalLength35mm) && focalLength35mm >= 1 && focalLength35mm <= 65535
        ? focalLength35mm
        : undefined,
    captureSettings,
    tags: readTags(fields),
    imageUrl,
    thumbnailUrl: rawThumb || undefined,
    previewUrl: rawPreview || undefined,
    status,
    width: readNumber(fields, 'width', 1920),
    height: readNumber(fields, 'height', 1080),
    fileSizeBytes: readNumber(fields, 'fileSizeBytes', 0),
    orientation,
    visibility,
    favoritesCount: readNumber(fields, 'favoritesCount', 0),
    downloadsCount: readNumber(fields, 'downloadsCount', 0),
    ...readPaletteFields(fields),
    createdAtMs: readTimestampMs(fields, 'createdAt'),
    updatedAtIso: fields.updatedAt?.timestampValue || doc.updateTime,
    source: 'firestore',
  };
}

export async function fetchPublicWallpapersForSeo(): Promise<SeoWallpaper[]> {
  if (cachedFeed && Date.now() - cachedFeed.fetchedAt < CACHE_TTL_MS) {
    return cachedFeed.items;
  }
  if (inflightFeed) return inflightFeed;

  inflightFeed = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const pageSize = 120;
    const maxPages = 8;
    const byId = new Map<string, SeoWallpaper>();
    let lastDocName: string | null = null;

    try {
      for (let page = 0; page < maxPages; page += 1) {
        const structuredQuery: Record<string, unknown> = {
          from: [{ collectionId: 'wallpapers' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'visibility' },
              op: 'EQUAL',
              value: { stringValue: 'public' },
            },
          },
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          limit: pageSize,
        };
        if (lastDocName) {
          structuredQuery.startAt = {
            values: [{ referenceValue: lastDocName }],
            before: false,
          };
        }

        const res = await fetch(`${FIRESTORE_BASE}:runQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ structuredQuery }),
        });
        if (!res.ok) {
          if (page === 0) return cachedFeed?.items ?? [];
          break;
        }

        const rows = (await res.json()) as { document?: FirestoreDocument }[];
        let rawCount = 0;
        let nextCursor: string | null = null;
        for (const row of rows) {
          if (!row.document) continue;
          rawCount += 1;
          if (row.document.name) nextCursor = row.document.name;
          const parsed = parseDoc(row.document);
          if (parsed) byId.set(parsed.id, parsed);
        }

        if (rawCount < pageSize || !nextCursor || nextCursor === lastDocName) {
          break;
        }
        lastDocName = nextCursor;
      }

      const items = Array.from(byId.values()).sort(
        (a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id),
      );
      cachedFeed = { items, fetchedAt: Date.now() };
      return items;
    } catch {
      if (byId.size > 0) {
        const partial = Array.from(byId.values()).sort(
          (a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id),
        );
        cachedFeed = { items: partial, fetchedAt: Date.now() };
        return partial;
      }
      return cachedFeed?.items ?? [];
    } finally {
      clearTimeout(timer);
      inflightFeed = null;
    }
  })();

  return inflightFeed;
}

export async function fetchPhotographerWallpapers(uid: string): Promise<SeoWallpaper[]> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${FIRESTORE_BASE}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'wallpapers' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'visibility' },
                    op: 'EQUAL',
                    value: { stringValue: 'public' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'uploaderUid' },
                    op: 'EQUAL',
                    value: { stringValue: uid },
                  },
                },
              ],
            },
          },
        },
      }),
    });
    if (!response.ok) throw new Error('Could not load photographer collection');
    const rows = (await response.json()) as { document?: FirestoreDocument }[];
    return rows
      .flatMap(({ document }) => {
        const wallpaper = document ? parseDoc(document) : null;
        return wallpaper?.uploaderUid === uid ? [wallpaper] : [];
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id));
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPublicWallpaperByIdForSeo(id: string): Promise<SeoWallpaper | null> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;

  if (cachedFeed && Date.now() - cachedFeed.fetchedAt < CACHE_TTL_MS) {
    const hit = cachedFeed.items.find((item) => item.id === id);
    if (hit) return hit;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${FIRESTORE_BASE}/wallpapers/${encodeURIComponent(id)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as FirestoreDocument;
    return parseDoc(doc);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function getPreviewUrlForSeo(
  wallpaper: Pick<SeoWallpaper, 'thumbnailUrl' | 'imageUrl' | 'previewUrl'>,
  origin: string,
  width = 720,
): string {
  const candidates = width > 720
    ? [wallpaper.previewUrl, wallpaper.thumbnailUrl]
    : [wallpaper.thumbnailUrl, wallpaper.previewUrl];
  for (const url of candidates) {
    if (url && isBrowserRenderablePreviewUrl(url)) return url.trim();
  }
  if (
    wallpaper.imageUrl &&
    /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\//i.test(
      wallpaper.imageUrl,
    )
  ) {
    return `${origin}/api/thumb?url=${encodeURIComponent(wallpaper.imageUrl)}&w=${width}`;
  }
  return isBrowserRenderablePreviewUrl(wallpaper.imageUrl) ? wallpaper.imageUrl : '';
}

export function getResolutionTierLabel(width: number, height: number): string {
  const longEdge = Math.max(width, height);
  if (longEdge >= 5000) return '5K+';
  if (longEdge >= 3600) return '4K';
  if (longEdge >= 2400) return 'QHD';
  if (longEdge >= 1600) return 'Full HD';
  return 'HD';
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
