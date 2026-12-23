import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCountLabel,
  formatDetailEyebrow,
  formatDownloadActionLabel,
  formatProfileStatsSummary,
  getResolutionTierLabel,
  inferImageFormatLabel,
} from './phase3Display';

test('getResolutionTierLabel classifies bounds and rejects invalid or non-finite dimensions', () => {
  assert.equal(getResolutionTierLabel(6000, 4000), '5K+');
  assert.equal(getResolutionTierLabel(3840, 2160), '4K');
  assert.equal(getResolutionTierLabel(2160, 3840), '4K');
  assert.equal(getResolutionTierLabel(2560, 1440), 'QHD');
  assert.equal(getResolutionTierLabel(1920, 1080), 'FULL HD');
  assert.equal(getResolutionTierLabel(1280, 720), 'HD');
  assert.equal(getResolutionTierLabel(1, 1), 'HD');

  for (const [w, h] of [
    [0, 2160],
    [3840, 0],
    [-1920, 1080],
    [Number.NaN, 1080],
    [1920, Number.POSITIVE_INFINITY],
    [Number.NEGATIVE_INFINITY, 1080],
  ]) {
    assert.equal(getResolutionTierLabel(w, h), null);
  }
});

test('formatDetailEyebrow formats valid orientations and falls back safely without Free forever copy', () => {
  assert.equal(formatDetailEyebrow('portrait', 2160, 3840), 'PORTRAIT · 4K');
  assert.equal(formatDetailEyebrow('landscape', 1920, 1080), 'LANDSCAPE · FULL HD');
  assert.equal(formatDetailEyebrow('square', 1200, 1200), 'SQUARE · HD');
  assert.equal(formatDetailEyebrow('portrait', 0, 0), 'PORTRAIT');
  assert.equal(formatDetailEyebrow('', 3840, 2160), 'WALLPAPER · 4K');
  assert.equal(formatDetailEyebrow(null, Number.NaN, 100), 'WALLPAPER');
  assert.doesNotMatch(formatDetailEyebrow('portrait', 3840, 2160), /free forever/i);
});

test('inferImageFormatLabel handles uppercase, queries, fragments, data URIs, and malformed percent encodings', () => {
  assert.equal(inferImageFormatLabel('https://cdn.example.com/photo.jpg'), 'JPEG');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/PHOTO.JPEG?download=1#top'), 'JPEG');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/IMG_001.HEIC?token=abc'), 'HEIC');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/frame.heif#hash'), 'HEIC');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/shot.PNG'), 'PNG');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/shot.webp'), 'WEBP');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/shot.avif'), 'AVIF');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/scan.tiff'), 'TIFF');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/raw.dng'), 'DNG');

  // Encoded filename and malformed percent encoding must not throw
  assert.equal(inferImageFormatLabel('/api/uploads/caf%C3%A9%20shot.heic'), 'HEIC');
  assert.equal(inferImageFormatLabel('https://cdn.example.com/%E0%A4%A/shot.webp?v=2#frag'), 'WEBP');

  // Data URIs
  assert.equal(inferImageFormatLabel('data:image/jpeg;base64,/9j/4AAQ'), 'JPEG');
  assert.equal(inferImageFormatLabel('data:image/heic;base64,AAAA'), 'HEIC');
  assert.equal(inferImageFormatLabel('data:image/bmp;base64,AAAA'), null);

  // Unknown, missing extension, empty, whitespace, null/undefined
  assert.equal(inferImageFormatLabel('https://cdn.example.com/no-extension?a=1'), null);
  assert.equal(inferImageFormatLabel('https://cdn.example.com/file.unknownext'), null);
  assert.equal(inferImageFormatLabel(''), null);
  assert.equal(inferImageFormatLabel('   \t\n  '), null);
  assert.equal(inferImageFormatLabel(null), null);
  assert.equal(inferImageFormatLabel(undefined), null);
});

test('formatDownloadActionLabel combines known format and size cleanly across missing edge cases', () => {
  assert.equal(
    formatDownloadActionLabel('https://cdn.example.com/a.heic', 2_700_000),
    'Download · HEIC · 2.6 MB',
  );
  assert.equal(
    formatDownloadActionLabel('https://cdn.example.com/a.jpg', 512_000),
    'Download · JPEG · 500 KB',
  );
  assert.equal(
    formatDownloadActionLabel('https://cdn.example.com/a.png', 0),
    'Download · PNG',
  );
  assert.equal(
    formatDownloadActionLabel('https://cdn.example.com/no-ext', 1_048_576),
    'Download · 1.0 MB',
  );
  assert.equal(
    formatDownloadActionLabel('   ', Number.NaN),
    'Download',
  );
  assert.equal(
    formatDownloadActionLabel('', -100),
    'Download',
  );
});

test('formatCountLabel and formatProfileStatsSummary handle 0, 1, 2, negative, NaN, and Infinity cleanly', () => {
  assert.equal(formatCountLabel(0, 'upload'), '0 uploads');
  assert.equal(formatCountLabel(1, 'upload'), '1 upload');
  assert.equal(formatCountLabel(2, 'upload'), '2 uploads');
  assert.equal(formatCountLabel(-5, 'download'), '0 downloads');
  assert.equal(formatCountLabel(Number.NaN, 'wallpaper'), '0 wallpapers');
  assert.equal(formatCountLabel(Number.POSITIVE_INFINITY, 'wallpaper'), '0 wallpapers');

  assert.equal(
    formatProfileStatsSummary(1, 0, 1),
    '1 upload · 0 downloads · 1 saved',
  );
  assert.equal(
    formatProfileStatsSummary(2, 1, 5),
    '2 uploads · 1 download · 5 saved',
  );
  assert.equal(
    formatProfileStatsSummary(-3, Number.NaN, -1),
    '0 uploads · 0 downloads · 0 saved',
  );
});
