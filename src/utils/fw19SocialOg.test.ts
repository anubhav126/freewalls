import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CANONICAL_ORIGIN } from '../data/seoContent';
import { getWallpaperPreviewUrl } from '../lib/firebase';
import type { WallpaperFilterState, WallpaperItem } from '../types/wallpaper';
import { syncDocumentSeo } from './seo';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const EXPECTED_DEFAULT_OG_IMAGE = `${CANONICAL_ORIGIN}/og-default.png`;

interface MockElement {
  tagName: string;
  attributes: Record<string, string>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | undefined;
}

function createMockDocument() {
  const elements: MockElement[] = [];

  const makeElement = (tagName: string): MockElement => ({
    tagName,
    attributes: {},
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
    getAttribute(name: string) {
      return this.attributes[name];
    },
  });

  const head = {
    appendChild(el: MockElement) {
      elements.push(el);
      return el;
    },
    querySelector(selector: string): MockElement | null {
      const metaMatch = selector.match(/^meta\[(name|property)="([^"]+)"\]$/);
      if (metaMatch) {
        const [, attr, value] = metaMatch;
        return (
          elements.find((el) => el.tagName === 'meta' && el.attributes[attr] === value) ?? null
        );
      }
      const linkMatch = selector.match(/^link\[rel="([^"]+)"\]$/);
      if (linkMatch) {
        const [, rel] = linkMatch;
        return (
          elements.find((el) => el.tagName === 'link' && el.attributes.rel === rel) ?? null
        );
      }
      return null;
    },
  };

  const doc = {
    title: '',
    head,
    createElement(tagName: string) {
      return makeElement(tagName);
    },
  };

  const getMeta = (attr: 'name' | 'property', value: string): string | undefined =>
    head.querySelector(`meta[${attr}="${value}"]`)?.getAttribute('content');

  return { doc, getMeta };
}

function withMockDocument(fn: (ctx: ReturnType<typeof createMockDocument>) => void): void {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const ctx = createMockDocument();
  Object.defineProperty(globalThis, 'document', {
    value: ctx.doc,
    configurable: true,
    writable: true,
  });
  try {
    fn(ctx);
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'document', prevDescriptor);
    } else {
      delete (globalThis as { document?: unknown }).document;
    }
  }
}

function makeWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'wall-portrait-1',
    uploaderUid: 'user-1',
    uploaderName: 'Aarav',
    uploaderPhotoUrl: '',
    title: 'Misty Alpine Ridge',
    description: 'Shot at dawn',
    deviceType: 'phone',
    deviceModel: 'iPhone 16 Pro',
    shutterSpeed: '1/500s',
    iso: '64',
    aperture: 'f/1.8',
    focalLength: '24mm',
    captureSettings: '24mm · f/1.8 · 1/500s · ISO 64',
    tags: ['nature', 'mountains'],
    imageUrl: 'https://example.com/wall-portrait-1.jpg',
    previewUrl: 'https://example.com/wall-portrait-1-preview.jpg',
    width: 1536,
    height: 2048,
    fileSizeBytes: 2_400_000,
    orientation: 'portrait',
    visibility: 'public',
    favoritesCount: 12,
    downloadsCount: 45,
    createdAtMs: 1_700_000_000_000,
    source: 'firestore',
    ...overrides,
  };
}

function makeFilters(overrides: Partial<WallpaperFilterState> = {}): WallpaperFilterState {
  return {
    searchQuery: '',
    deviceType: 'all',
    orientation: 'all',
    selectedTag: null,
    tab: 'explore',
    sortBy: 'newest',
    ...overrides,
  };
}

test('syncDocumentSeo always emits 1200x630 og-default.png on home, desktop, phone, tag, legal, and personal tabs even with a portrait leadWallpaper', () => {
  const portraitLead = makeWallpaper({ id: 'lead-portrait', width: 1536, height: 2048, orientation: 'portrait' });

  withMockDocument(({ getMeta }) => {
    const cases: Array<{
      label: string;
      filters: WallpaperFilterState;
      legalDoc?: 'privacy' | 'terms' | null;
    }> = [
      { label: 'home (/)', filters: makeFilters() },
      { label: 'desktop (/desktop)', filters: makeFilters({ orientation: 'landscape' }) },
      { label: 'phone (/phone)', filters: makeFilters({ orientation: 'portrait' }) },
      { label: 'tag (/tag/nature)', filters: makeFilters({ selectedTag: 'nature' }) },
      { label: 'favorites', filters: makeFilters({ tab: 'favorites' }) },
      { label: 'uploads', filters: makeFilters({ tab: 'uploads' }) },
      { label: 'privacy (/privacy)', filters: makeFilters(), legalDoc: 'privacy' },
      { label: 'terms (/terms)', filters: makeFilters(), legalDoc: 'terms' },
    ];

    for (const c of cases) {
      syncDocumentSeo({
        selectedWallpaper: null,
        filters: c.filters,
        legalDoc: c.legalDoc ?? null,
        leadWallpaper: portraitLead,
      });

      assert.equal(
        getMeta('property', 'og:image'),
        EXPECTED_DEFAULT_OG_IMAGE,
        `${c.label}: og:image must be ${EXPECTED_DEFAULT_OG_IMAGE}`,
      );
      assert.equal(
        getMeta('name', 'twitter:image'),
        EXPECTED_DEFAULT_OG_IMAGE,
        `${c.label}: twitter:image must be ${EXPECTED_DEFAULT_OG_IMAGE}`,
      );
      assert.equal(
        getMeta('property', 'og:image:width'),
        '1200',
        `${c.label}: og:image:width must be 1200`,
      );
      assert.equal(
        getMeta('property', 'og:image:height'),
        '630',
        `${c.label}: og:image:height must be 630`,
      );
    }
  });
});

test('syncDocumentSeo emits wallpaper preview URL and dimensions on /wallpaper/:id detail and resets to 1200x630 when returning home', () => {
  const portraitDetail = makeWallpaper({
    id: 'detail-portrait',
    width: 1536,
    height: 2048,
    orientation: 'portrait',
    previewUrl: 'https://cdn.example.com/detail-portrait-preview.webp',
  });
  const invalidDimsDetail = makeWallpaper({
    id: 'detail-invalid-dims',
    width: 0,
    height: Number.NaN,
    orientation: 'landscape',
    previewUrl: 'https://cdn.example.com/detail-invalid-preview.webp',
  });

  withMockDocument(({ getMeta }) => {
    syncDocumentSeo({
      selectedWallpaper: portraitDetail,
      filters: makeFilters(),
      leadWallpaper: portraitDetail,
    });

    const expectedPreview = getWallpaperPreviewUrl(portraitDetail);
    assert.equal(getMeta('property', 'og:image'), expectedPreview);
    assert.equal(getMeta('name', 'twitter:image'), expectedPreview);
    assert.equal(getMeta('property', 'og:image:width'), '1536');
    assert.equal(getMeta('property', 'og:image:height'), '2048');

    // Invalid dimensions on detail fall back safely to 1200x630
    syncDocumentSeo({
      selectedWallpaper: invalidDimsDetail,
      filters: makeFilters(),
    });
    assert.equal(getMeta('property', 'og:image'), getWallpaperPreviewUrl(invalidDimsDetail));
    assert.equal(getMeta('property', 'og:image:width'), '1200');
    assert.equal(getMeta('property', 'og:image:height'), '630');

    // Navigating back to home resets OG image and dimensions to 1200x630 og-default.png
    syncDocumentSeo({
      selectedWallpaper: null,
      filters: makeFilters(),
      leadWallpaper: portraitDetail,
    });
    assert.equal(getMeta('property', 'og:image'), EXPECTED_DEFAULT_OG_IMAGE);
    assert.equal(getMeta('name', 'twitter:image'), EXPECTED_DEFAULT_OG_IMAGE);
    assert.equal(getMeta('property', 'og:image:width'), '1200');
    assert.equal(getMeta('property', 'og:image:height'), '630');
  });
});

test('api/render.ts uses 1200x630 og-default.png without leadItem for gallery SSR while keeping detail SSR photo-specific', () => {
  const renderSource = fs.readFileSync(path.join(REPO_ROOT, 'api', 'render.ts'), 'utf8');

  assert.equal(
    /\bleadItem\b/.test(renderSource),
    false,
    'api/render.ts must not reference leadItem for gallery OG metadata',
  );

  // Gallery headTags block
  const galleryMarker = '// Handle /, /desktop, /phone, /tag/:tag';
  const galleryIdx = renderSource.indexOf(galleryMarker);
  assert.notEqual(galleryIdx, -1, 'Expected gallery SSR route comment in api/render.ts');
  const gallerySlice = renderSource.slice(galleryIdx);

  assert.match(gallerySlice, /imageUrl:\s*`\$\{canonicalOrigin\}\/og-default\.png`/);
  assert.match(gallerySlice, /imageWidth:\s*1200/);
  assert.match(gallerySlice, /imageHeight:\s*630/);
  assert.match(
    gallerySlice,
    /imageAlt:\s*'Free Walls — Original Full-Resolution Wallpapers'/,
  );

  // Detail SSR block still uses photo-specific preview & dimensions
  const detailSlice = renderSource.slice(0, galleryIdx);
  assert.match(detailSlice, /ogType:\s*'article'/);
  assert.match(detailSlice, /imageUrl:\s*previewUrl/);
  assert.match(detailSlice, /imageWidth:\s*wallpaper\.width/);
  assert.match(detailSlice, /imageHeight:\s*wallpaper\.height/);
});

test('public/og-default.png PNG header confirms 1200x630 landscape dimensions', () => {
  const pngPath = path.join(REPO_ROOT, 'public', 'og-default.png');
  const buf = fs.readFileSync(pngPath);

  assert.ok(buf.length >= 24, 'public/og-default.png must be at least 24 bytes');
  assert.deepEqual(
    buf.subarray(0, 8),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'public/og-default.png must have a valid PNG signature',
  );
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR', 'First PNG chunk must be IHDR');

  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, 1200, 'public/og-default.png width must be 1200');
  assert.equal(height, 630, 'public/og-default.png height must be 630');
});
