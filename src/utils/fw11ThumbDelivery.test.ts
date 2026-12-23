import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  getWallpaperPreviewUrl as getWebPreviewUrl,
  getWallpaperDetailUrl as getWebDetailUrl,
} from './wallpaperUrls.js';
import {
  getWallpaperPreviewUrl as getMobilePreviewUrl,
  getWallpaperDetailUrl as getMobileDetailUrl,
} from '../../mobile/src/utils/wallpaperUrls.js';
import {
  repairWallpaperPreviews,
  type RepairableWallpaperRecord,
} from '../../api/_lib/previewRepair.js';

const BLOB_HOST = 'https://demo.public.blob.vercel-storage.com';
const API_BASE = 'https://freewalls.vercel.app';

test('FW-11 web & mobile parity: healthy records use stored derivatives directly without /api/thumb', () => {
  const healthyJpg = {
    imageUrl: `${BLOB_HOST}/wallpapers/u1/alpine.jpg`,
    thumbnailUrl: `${BLOB_HOST}/wallpapers/u1/thumb-1.webp`,
    previewUrl: `${BLOB_HOST}/wallpapers/u1/preview-1.webp`,
  };
  const healthyHeic = {
    imageUrl: `${BLOB_HOST}/wallpapers/u1/sunset.heic`,
    thumbnailUrl: `${BLOB_HOST}/wallpapers/u1/thumb-2.webp`,
    previewUrl: `${BLOB_HOST}/wallpapers/u1/preview-2.webp`,
  };

  // Grid preview: both web and mobile use thumbnailUrl directly, never /api/thumb
  assert.equal(getWebPreviewUrl(healthyJpg), healthyJpg.thumbnailUrl);
  assert.equal(getMobilePreviewUrl(healthyJpg, API_BASE), healthyJpg.thumbnailUrl);
  assert.equal(getWebPreviewUrl(healthyHeic), healthyHeic.thumbnailUrl);
  assert.equal(getMobilePreviewUrl(healthyHeic, API_BASE), healthyHeic.thumbnailUrl);
  assert.equal(getWebPreviewUrl(healthyJpg).includes('/api/thumb'), false);
  assert.equal(getMobilePreviewUrl(healthyJpg, API_BASE).includes('/api/thumb'), false);

  // Detail view: JPEG uses original imageUrl; HEIC uses stored previewUrl without /api/thumb
  assert.equal(getWebDetailUrl(healthyJpg), healthyJpg.imageUrl);
  assert.equal(getMobileDetailUrl(healthyJpg, API_BASE), healthyJpg.imageUrl);
  assert.equal(getWebDetailUrl(healthyHeic), healthyHeic.previewUrl);
  assert.equal(getMobileDetailUrl(healthyHeic, API_BASE), healthyHeic.previewUrl);
  assert.equal(getWebDetailUrl(healthyHeic).includes('/api/thumb'), false);
  assert.equal(getMobileDetailUrl(healthyHeic, API_BASE).includes('/api/thumb'), false);

  // Missing thumbnailUrl falls back to stored previewUrl without /api/thumb
  const previewOnly = { ...healthyJpg, thumbnailUrl: '   ' };
  assert.equal(getWebPreviewUrl(previewOnly), healthyJpg.previewUrl);
  assert.equal(getMobilePreviewUrl(previewOnly, API_BASE), healthyJpg.previewUrl);
});

test('FW-11 web & mobile parity: legacy records without derivatives fall back to /api/thumb cleanly', () => {
  const legacyJpg = { imageUrl: `${BLOB_HOST}/wallpapers/u1/legacy.jpg` };
  const legacyHeic = { imageUrl: `${BLOB_HOST}/wallpapers/u1/legacy.heic` };

  const expectedJpgThumb = `/api/thumb?url=${encodeURIComponent(legacyJpg.imageUrl)}&w=720`;
  const expectedHeicThumb = `/api/thumb?url=${encodeURIComponent(legacyHeic.imageUrl)}&w=720`;
  const expectedHeicDetail = `/api/thumb?url=${encodeURIComponent(legacyHeic.imageUrl)}&w=2400`;

  assert.equal(getWebPreviewUrl(legacyJpg), expectedJpgThumb);
  assert.equal(getMobilePreviewUrl(legacyJpg, API_BASE), `${API_BASE}${expectedJpgThumb}`);

  assert.equal(getWebPreviewUrl(legacyHeic), expectedHeicThumb);
  assert.equal(getMobilePreviewUrl(legacyHeic, API_BASE), `${API_BASE}${expectedHeicThumb}`);

  assert.equal(getWebDetailUrl(legacyJpg), legacyJpg.imageUrl);
  assert.equal(getMobileDetailUrl(legacyJpg, API_BASE), legacyJpg.imageUrl);
  assert.equal(getWebDetailUrl(legacyHeic), expectedHeicDetail);
});

test('FW-11 edge cases: empty, whitespace, malformed, unsafe, and encoded HEIC URLs', () => {
  const blobHeicEncoded = `${BLOB_HOST}/wallpapers/u1/photo%2EHEIC?v=1`;
  const validPreview = `${BLOB_HOST}/wallpapers/u1/preview-ok.webp`;

  // Malformed/unsafe thumbnailUrl must be ignored on both web and mobile
  for (const bad of ['', '   ', 'javascript:alert(1)', 'not-a-url', 'https://user:pass@example.com/a.webp', blobHeicEncoded]) {
    const item = { imageUrl: blobHeicEncoded, thumbnailUrl: bad, previewUrl: validPreview };
    assert.equal(getWebPreviewUrl(item), validPreview);
    assert.equal(getMobilePreviewUrl(item, API_BASE), validPreview);
  }

  // Encoded HEIC detail falls back to stored previewUrl on both web and mobile
  assert.equal(
    getWebDetailUrl({ imageUrl: blobHeicEncoded, previewUrl: validPreview }),
    validPreview,
  );
  assert.equal(
    getMobileDetailUrl({ imageUrl: blobHeicEncoded, previewUrl: validPreview }, API_BASE),
    validPreview,
  );

  // Directory-only blob URL without filename should not be treated as a valid blob file
  const dirOnly = { imageUrl: `${BLOB_HOST}/wallpapers/` };
  assert.equal(getWebPreviewUrl(dirOnly).includes('/api/thumb'), false);
  assert.equal(getMobilePreviewUrl(dirOnly, API_BASE).includes('/api/thumb'), false);

  // Empty/nullish inputs return empty string safely
  assert.equal(getWebPreviewUrl({ imageUrl: '   ' }), '');
  assert.equal(getMobilePreviewUrl({ imageUrl: '   ' }, '   '), '');
});

test('FW-11 previewRepair: dry-run is default, idempotent, skips healthy records, and never mutates', async () => {
  let adapterCalls = 0;
  const healthy: RepairableWallpaperRecord = {
    id: 'w-healthy',
    uploaderUid: 'u1',
    imageUrl: `${BLOB_HOST}/wallpapers/u1/a.jpg`,
    thumbnailUrl: `  ${BLOB_HOST}/wallpapers/u1/thumb-a.webp  `,
    previewUrl: `${BLOB_HOST}/wallpapers/u1/preview-a.webp`,
  };
  const missingBoth: RepairableWallpaperRecord = {
    id: 'w-legacy',
    uploaderUid: 'u1',
    imageUrl: `${BLOB_HOST}/wallpapers/u1/b.heic`,
  };
  const staleCopyOfOriginal: RepairableWallpaperRecord = {
    id: 'w-stale',
    uploaderUid: 'u1',
    imageUrl: `${BLOB_HOST}/wallpapers/u1/c.jpg`,
    thumbnailUrl: `${BLOB_HOST}/wallpapers/u1/c.jpg`,
    previewUrl: '   ',
  };
  const malformedList = [
    healthy,
    missingBoth,
    staleCopyOfOriginal,
    null as unknown as RepairableWallpaperRecord,
    { id: 123 as unknown as string, uploaderUid: 'u1', imageUrl: `${BLOB_HOST}/wallpapers/u1/x.jpg` },
    { id: 'w-wrong-owner', uploaderUid: 'u2', imageUrl: `${BLOB_HOST}/wallpapers/u1/x.jpg` },
  ];

  const adapters = {
    fetchSourceBytes: async () => { adapterCalls++; return new Uint8Array([1]); },
    uploadDerivative: async () => { adapterCalls++; return `${BLOB_HOST}/wallpapers/u1/x.webp`; },
    persistPreviews: async () => { adapterCalls++; },
  };

  // Default (no options) and explicit dryRun: true must behave identically and perform zero I/O
  const run1 = await repairWallpaperPreviews(malformedList);
  const run2 = await repairWallpaperPreviews(malformedList, { dryRun: true, ...adapters });
  assert.deepEqual(run1, run2);
  assert.deepEqual(
    run1.map((o) => [o.id, o.status]),
    [
      ['w-healthy', 'skipped'],
      ['w-legacy', 'dry-run'],
      ['w-stale', 'dry-run'],
      ['', 'skipped'],
      ['', 'skipped'],
      ['w-wrong-owner', 'skipped'],
    ],
  );
  assert.equal(adapterCalls, 0);
});

test('FW-11 previewRepair: replacing a photo mints fresh derivative URLs and subsequent runs skip', async () => {
  const samplePng = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 30, g: 120, b: 200 } },
  }).png().toBuffer();

  const record: RepairableWallpaperRecord = {
    id: 'w-replace',
    uploaderUid: 'u1',
    imageUrl: `${BLOB_HOST}/wallpapers/u1/photo-v1.jpg`,
  };

  const repairOptions = {
    dryRun: false,
    fetchSourceBytes: async () => new Uint8Array(samplePng),
    uploadDerivative: async ({ pathname }: { pathname: string }) => `${BLOB_HOST}/${pathname}`,
    persistPreviews: async (target: RepairableWallpaperRecord, urls: { thumbnailUrl: string; previewUrl: string }) => {
      target.thumbnailUrl = urls.thumbnailUrl;
      target.previewUrl = urls.previewUrl;
    },
  };

  const first = await repairWallpaperPreviews([record], repairOptions);
  assert.equal(first[0].status, 'repaired');
  const v1Thumb = record.thumbnailUrl!;
  const v1Preview = record.previewUrl!;
  assert.match(v1Thumb, /\/wallpapers\/u1\/thumb-[0-9a-f-]+\.webp$/);
  assert.match(v1Preview, /\/wallpapers\/u1\/preview-[0-9a-f-]+\.webp$/);

  // Re-running dry-run or live repair on the now-healthy record skips it idempotently
  assert.equal((await repairWallpaperPreviews([record]))[0].status, 'skipped');
  assert.equal((await repairWallpaperPreviews([record], repairOptions))[0].status, 'skipped');

  // Simulating photo replacement (new imageUrl, cleared derivatives) generates brand new URLs
  record.imageUrl = `${BLOB_HOST}/wallpapers/u1/photo-v2.jpg`;
  record.thumbnailUrl = '';
  record.previewUrl = '';
  const second = await repairWallpaperPreviews([record], repairOptions);
  assert.equal(second[0].status, 'repaired');
  assert.notEqual(record.thumbnailUrl, v1Thumb);
  assert.notEqual(record.previewUrl, v1Preview);

  // Empty source bytes fail closed without persisting
  const emptySource: RepairableWallpaperRecord = {
    id: 'w-empty',
    uploaderUid: 'u1',
    imageUrl: `${BLOB_HOST}/wallpapers/u1/empty.jpg`,
  };
  const failed = await repairWallpaperPreviews([emptySource], {
    ...repairOptions,
    fetchSourceBytes: async () => new Uint8Array(0),
  });
  assert.equal(failed[0].status, 'failed');
  assert.match(failed[0].reason || '', /Empty wallpaper source/);
});

test('FW-11 api/_lib/previewRepair.ts uses explicit .js suffixes on all relative imports (M-0001)', () => {
  const source = fs.readFileSync(path.resolve('api/_lib/previewRepair.ts'), 'utf8');
  const relativeImports = [...source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(relativeImports.length > 0);
  for (const spec of relativeImports) {
    assert.match(spec, /\.js$/, `Expected .js extension on relative import: ${spec}`);
  }
});
