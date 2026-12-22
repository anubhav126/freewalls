import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handleThumbRequest } from '../../api/thumb.js';
import { generateCleanDerivatives } from '../../api/_lib/thumbnailer.js';
import { sanitizeAndVerifyImage, verifyNoLocationMetadata } from '../../api/_lib/locationSanitizer.js';
import { repairWallpaperPreviews, type RepairableWallpaperRecord } from '../../api/_lib/previewRepair.js';
import {
  appendRetryParam, getFallbackOriginalViewerUrl, getWallpaperDetailUrl, getWallpaperPreviewUrl,
  isBrowserRenderablePreviewUrl, isHeicUrl,
} from './wallpaperUrls.js';

// Synthetic solid red 32x16 HEVC picture, encoded with pillow-heif.
const heic = Buffer.from('AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAXxtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoAABAAAAAAAAADYAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/GlwcnAAAADcaXBjbwAAAHVodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQApQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqrprm4CGgwIAAAAyAAAADAIRiAAEABkQBwXPBiQAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAABAAAAAQAAAAChjbGFwAAAAIAAAAAEAAAAQAAAAAf///+AAAAAC////0AAAAAIAAAAQcGl4aQAAAAADCAgIAAAAGGlwbWEAAAAAAAAAAQABBYECAwWEAAAAPm1kYXQAAAAyKAGvDMhamNBJAqrP/+HAj//pCdv/6VTKNeA3C36A8WGgn9nUDbdnTjpfz0COD+ARIxg=', 'base64');
const base = 'https://test.public.blob.vercel-storage.com/wallpapers/owner/';
const imageUrl = base + 'clean-photo.heic';
const request = (width = 720) => new Request('https://example.test/api/thumb?url=' + encodeURIComponent(imageUrl) + '&w=' + width);

test('HEVC upload and proxy produce WebP pixels with no private metadata', async () => {
  const clean = sanitizeAndVerifyImage(heic);
  const pair = await generateCleanDerivatives(clean.buffer);
  const response = await handleThumbRequest(request(), {
    fetchImpl: async () => new Response(heic, { headers: { 'Content-Type': 'image/heif' } }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.match(response.headers.get('cache-control')!, /immutable/);
  for (const bytes of [pair.thumbnail.buffer, pair.preview.buffer, Buffer.from(await response.arrayBuffer())]) {
    assert.equal(verifyNoLocationMetadata(bytes).mime, 'image/webp');
    const metadata = await sharp(bytes).metadata();
    assert.deepEqual([metadata.width, metadata.height, metadata.exif, metadata.xmp, metadata.iptc],
      [32, 16, undefined, undefined, undefined]);
    const pixel = await sharp(bytes).removeAlpha().raw().toBuffer();
    assert.ok(pixel[0] > 220 && pixel[1] < 25 && pixel[2] < 25);
  }
});

test('derivatives rotate EXIF, preserve aspect ratio, cap size and strip metadata', async () => {
  const jpeg = await sharp({ create: { width: 2600, height: 1300, channels: 3, background: 'blue' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const { thumbnail, preview } = await generateCleanDerivatives(jpeg);
  assert.deepEqual([thumbnail.width, thumbnail.height], [360, 720]);
  assert.deepEqual([preview.width, preview.height], [1200, 2400]);
  assert.equal((await sharp(preview.buffer).metadata()).exif, undefined);
});

test('proxy coalesces concurrent resizes, not different widths or later retries', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response(heic); };
  const [a, b, c] = await Promise.all([720, 720, 2400].map(width => handleThumbRequest(request(width), { fetchImpl })));
  assert.equal(calls, 2);
  assert.deepEqual(await a.arrayBuffer(), await b.arrayBuffer());
  assert.equal(c.status, 200);
  assert.equal((await handleThumbRequest(request(), { fetchImpl })).status, 200);
  assert.equal(calls, 3);
});

test('proxy rejects unauthorized sources, unsupported types, truncation, oversized payloads and network errors', async () => {
  const bad = new Request('https://example.test/api/thumb?url=' + encodeURIComponent('https://user@' + imageUrl.slice(8)));
  assert.equal((await handleThumbRequest(bad)).status, 400);
  const cases: [number, typeof fetch][] = [
    [415, async () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })],
    [415, async () => new Response(heic, { headers: { 'Content-Type': 'image/jpeg' } })],
    [422, async () => new Response(null)],
    [422, async () => new Response(heic.subarray(0, 1), { headers: { 'Content-Type': 'image/heic' } })],
    [413, async () => new Response(heic, { headers: { 'Content-Length': String(30 * 1024 * 1024 + 1) } })],
    [502, async () => new Response(null, { status: 404 })],
    [502, async () => { throw new Error('offline'); }],
    [504, async (_, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))],
  ];
  for (const [expected, fetchImpl] of cases) {
    const response = await handleThumbRequest(request(), { fetchImpl, timeoutMs: 10 });
    assert.equal(response.status, expected);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('repair is dry by default, respects ownership, preserves healthy derivatives and persists only complete pairs', async () => {
  const record: RepairableWallpaperRecord = { id: 'id', uploaderUid: 'owner', imageUrl };
  const uploaded: string[] = [];
  let reads = 0;
  const adapters = {
    fetchSourceBytes: async () => { reads++; return heic; },
    uploadDerivative: async ({ pathname }: { pathname: string }) => {
      uploaded.push(pathname);
      return 'https://test.public.blob.vercel-storage.com/' + pathname;
    },
    persistPreviews: async (_: RepairableWallpaperRecord, urls: { thumbnailUrl: string; previewUrl: string }) => {
      Object.assign(record, urls);
    },
  };
  const records = [record, record, { ...record, id: 'wrong', uploaderUid: 'other' }, { ...record, id: ' ' }];
  assert.deepEqual((await repairWallpaperPreviews(records, adapters)).map(o => o.status), ['dry-run','skipped','skipped','skipped']);
  assert.equal(reads, 0);
  const options = { ...adapters, dryRun: false };
  assert.equal((await repairWallpaperPreviews(records, options))[0].status, 'repaired');
  assert.equal((await repairWallpaperPreviews(records, options))[0].status, 'skipped');
  assert.equal(reads, 1);
  assert.equal(uploaded.length, 2);
  assert.match(record.thumbnailUrl!, /thumb-.*\.webp$/);
  const thumbnailUrl = record.thumbnailUrl;
  record.previewUrl = imageUrl;
  assert.equal((await repairWallpaperPreviews([record], { ...options,
    uploadDerivative: async () => { throw new Error('offline'); },
  }))[0].status, 'failed');
  assert.equal(record.previewUrl, imageUrl);
  assert.equal((await repairWallpaperPreviews([record], options))[0].status, 'repaired');
  assert.equal(record.thumbnailUrl, thumbnailUrl);
  assert.equal(uploaded.length, 3);
});

test('HEIC URLs never become raw fallback sources; stored derivatives and manual retry are preferred', () => {
  const previewUrl = base + 'preview-photo.webp';
  const thumbnailUrl = base + 'thumb-photo.webp';
  assert.equal(getWallpaperDetailUrl({ imageUrl, previewUrl, thumbnailUrl }), previewUrl);
  assert.equal(getWallpaperDetailUrl({ imageUrl: base + 'clean.jpg', previewUrl }), base + 'clean.jpg');
  assert.equal(getWallpaperPreviewUrl({ imageUrl, previewUrl, thumbnailUrl }), thumbnailUrl);
  assert.equal(getWallpaperPreviewUrl({ imageUrl, previewUrl, thumbnailUrl: imageUrl }), previewUrl);
  assert.equal(getFallbackOriginalViewerUrl({ imageUrl }), '');
  assert.equal(getWallpaperPreviewUrl({ imageUrl: 'https://other.test/a.heic' }), '');
  assert.equal(isHeicUrl('https://other.test/raw%2EHEIF?x=2'), true);
  assert.equal(isHeicUrl(getWallpaperDetailUrl({ imageUrl })), false);
  for (const value of ['', '  ', 'javascript:alert(1)', 'data:image/heic;base64,AA', null, undefined]) {
    assert.equal(isBrowserRenderablePreviewUrl(value as string), false);
  }
  assert.equal(appendRetryParam('/api/thumb?w=720&retry=1#photo', 2), '/api/thumb?w=720&retry=2#photo');
});
