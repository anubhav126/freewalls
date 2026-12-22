import test from 'node:test';
import assert from 'node:assert/strict';
import { getWallpaperDetailUrl, getWallpaperPreviewUrl } from './wallpaperUrls';

test('mobile getWallpaperPreviewUrl prioritizes stored thumbnailUrl and proxies Vercel Blob originals', () => {
  const blobHeic = 'https://demo.public.blob.vercel-storage.com/wallpapers/sunset.heic';
  const externalJpg = 'https://cdn.example.com/wallpapers/sunset.jpg';

  assert.equal(
    getWallpaperPreviewUrl(
      { thumbnailUrl: 'https://cdn.example.com/thumb.webp', imageUrl: blobHeic },
      'https://freewalls.vercel.app/',
    ),
    'https://cdn.example.com/thumb.webp',
  );

  // Whitespace-only thumbnailUrl falls back cleanly to /api/thumb?w=720
  assert.equal(
    getWallpaperPreviewUrl(
      { thumbnailUrl: '   ', imageUrl: blobHeic },
      'https://freewalls.vercel.app/',
    ),
    `https://freewalls.vercel.app/api/thumb?url=${encodeURIComponent(blobHeic)}&w=720`,
  );

  // Non-Vercel-Blob URLs return directly without proxy rewrite
  assert.equal(
    getWallpaperPreviewUrl({ thumbnailUrl: '', imageUrl: externalJpg }, 'https://freewalls.vercel.app'),
    externalJpg,
  );
  assert.equal(
    getWallpaperPreviewUrl({ thumbnailUrl: '', imageUrl: '   ' }, 'https://freewalls.vercel.app'),
    '',
  );
});

test('mobile getWallpaperDetailUrl returns full-res imageUrl and falls back on empty or whitespace URLs', () => {
  const blobHeic = 'https://demo.public.blob.vercel-storage.com/wallpapers/sunset.heic';
  const blobJpg = 'https://demo.public.blob.vercel-storage.com/wallpapers/ridge.jpg';
  const thumbUrl = 'https://demo.public.blob.vercel-storage.com/wallpapers/thumb-ridge.webp';

  assert.equal(
    getWallpaperDetailUrl(
      { imageUrl: ` ${blobHeic} `, thumbnailUrl: thumbUrl },
      'https://freewalls.vercel.app',
    ),
    blobHeic,
  );
  assert.equal(
    getWallpaperDetailUrl(
      { imageUrl: blobJpg, thumbnailUrl: thumbUrl },
      'https://freewalls.vercel.app',
    ),
    blobJpg,
  );
  assert.equal(
    getWallpaperDetailUrl(
      { imageUrl: '   ', thumbnailUrl: thumbUrl },
      'https://freewalls.vercel.app',
    ),
    thumbUrl,
  );
  assert.equal(
    getWallpaperDetailUrl(
      { imageUrl: '', thumbnailUrl: '   ' },
      'https://freewalls.vercel.app',
    ),
    '',
  );
});

test('mobile uses the stored HEIC preview without replacing the original for JPEG', () => {
  const item = {
    imageUrl: 'https://example.com/image.HEIF?version=2',
    thumbnailUrl: 'https://example.com/thumb.webp',
    previewUrl: 'https://example.com/preview.webp',
  };
  assert.equal(getWallpaperPreviewUrl(item), item.thumbnailUrl);
  assert.equal(getWallpaperPreviewUrl({ ...item, thumbnailUrl: '' }), item.previewUrl);
  assert.equal(getWallpaperDetailUrl(item), item.previewUrl);
  assert.equal(getWallpaperDetailUrl({ ...item, previewUrl: '  ' }), item.imageUrl);
  assert.equal(getWallpaperDetailUrl({ ...item, imageUrl: '/clean.jpg' }), '/clean.jpg');
});
