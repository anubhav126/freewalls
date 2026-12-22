import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import {
  WallpaperDetailModal,
  getDownloadInfo,
} from '../components/WallpaperDetailModal';
import type { WallpaperItem } from '../types/wallpaper';

const heicFixture: WallpaperItem = {
  id: 'fw05-heic',
  uploaderUid: 'fixture',
  uploaderName: 'Fixture Photographer',
  uploaderPhotoUrl: '',
  title: 'Midnight Frame',
  description: '',
  deviceType: 'phone',
  deviceModel: 'Fixture Phone',
  shutterSpeed: '1/120',
  iso: '100',
  aperture: 'f/1.8',
  focalLength: '24mm',
  captureSettings: '',
  tags: [],
  imageUrl: 'https://photos.example.test/wallpapers/midnight.HEIC',
  width: 4284,
  height: 5712,
  fileSizeBytes: 2_700_000,
  orientation: 'portrait',
  visibility: 'public',
  favoritesCount: 0,
  downloadsCount: 0,
  createdAtMs: 0,
  source: 'curated',
};

test('FW-05 download info uses fixture dimensions, HEIC format and size', () => {
  const info = getDownloadInfo(heicFixture, false);
  assert.equal(info.dimensions, '4284 × 5712');
  assert.equal(info.format, 'HEIC');
  assert.equal(info.size, '2.6 MB');
  assert.equal(info.label, 'Download original · HEIC · 2.6 MB');
  assert.equal(info.jpegCopyAvailable, false);

  const jpegInfo = getDownloadInfo({ ...heicFixture, imageUrl: '.../photo.jpeg' }, true);
  assert.equal(jpegInfo.format, 'JPEG');
  assert.equal(jpegInfo.label, 'Download original · JPEG · 2.6 MB');
  assert.equal(jpegInfo.jpegCopyLabel, 'Download JPEG copy');
  assert.equal(
    jpegInfo.jpegCopyAvailable,
    false,
  );
  assert.equal(getDownloadInfo({ ...heicFixture, imageUrl: '.../photo.heic' }, true).jpegCopyAvailable, true);
});

test('FW-05 download info handles empty and malformed values', () => {
  const info = getDownloadInfo({
    imageUrl: 'not a url',
    width: 0,
    height: -1,
    fileSizeBytes: Number.NaN,
  });
  assert.equal(info.format, 'ORIGINAL');
  assert.equal(info.dimensions, 'Original');
  assert.equal(info.size, '—');
  assert.equal(info.label, 'Download original · ORIGINAL · —');
});

test('FW-05 390x844 dialog keeps download info visible and shorter-height content reachable', () => {
  const html = renderToStaticMarkup(createElement(WallpaperDetailModal, {
    wallpaper: heicFixture,
    isFavorited: false,
    canDelete: false,
    deleting: false,
    onClose: () => {},
    onToggleFavorite: () => {},
    onTrackDownload: () => {},
    onSelectTag: () => {},
    onDelete: () => {},
  }));

  assert.match(
    html,
    /data-testid="detail-panel"[^>]*class="[^"]*max-h-\[92vh\][^"]*overflow-y-auto/,
  );
  assert.match(
    html,
    /data-testid="download-info"[^>]*class="[^"]*sticky[^"]*bottom-0/,
  );
  assert.match(html, /data-testid="download-dimensions"[^>]*>4284 × 5712<\/span>/);
  assert.match(html, /data-testid="download-original"[^>]*>[\s\S]*Download original · HEIC · 2\.6 MB/);
  assert.ok(html.includes('href="' + heicFixture.imageUrl + '"'));
  assert.ok(!html.includes('data-testid="download-jpeg-copy"'));
});

test('FW-05 contains long detail titles in heading and parent', () => {
  const longTitle = 'A'.repeat(240);
  const html = renderToStaticMarkup(createElement(WallpaperDetailModal, {
    wallpaper: { ...heicFixture, title: longTitle },
    isFavorited: false,
    canDelete: false,
    deleting: false,
    onClose: () => {},
    onToggleFavorite: () => {},
    onTrackDownload: () => {},
    onSelectTag: () => {},
    onDelete: () => {},
  }));

  assert.match(html, /<div class="lg:pr-24 space-y-2 min-w-0">/);
  assert.match(
    html,
    /<h2[^>]*class="[^"]*min-w-0[^"]*\[overflow-wrap:anywhere\][^"]*"/,
  );
});
