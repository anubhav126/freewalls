import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WallpaperGrid } from '../components/WallpaperGrid';
import type { WallpaperItem } from '../types/wallpaper';
import { favoriteGalleryStatus, readWithDeadline, shouldApplyGallerySnapshot } from './galleryLoad';

test('a cache-only empty result preserves prior photos, but an authoritative empty result clears them', () => {
  assert.equal(shouldApplyGallerySnapshot({ items: [], fromCache: true }), false);
  assert.equal(shouldApplyGallerySnapshot({ items: [], fromCache: false }), true);
  assert.equal(shouldApplyGallerySnapshot({ items: ['cached'], fromCache: true }), true);
  assert.equal(shouldApplyGallerySnapshot({ items: ['authoritative'], fromCache: false }), true);
});

test('favorites status depends on its own load and on the gallery only when photos are needed', () => {
  assert.equal(favoriteGalleryStatus('failed', 'ready', 0), 'ready');
  assert.equal(favoriteGalleryStatus('loading', 'ready', 1), 'loading');
  assert.equal(favoriteGalleryStatus('ready', 'loading', 0), 'loading');
  assert.equal(favoriteGalleryStatus('ready', 'failed', 0), 'failed');
  assert.equal(favoriteGalleryStatus('ready', 'offline', 1), 'offline');
  assert.equal(favoriteGalleryStatus('offline', 'ready', 1), 'offline');
  assert.equal(favoriteGalleryStatus('failed', 'ready', 1), 'failed');
  assert.equal(favoriteGalleryStatus('ready', 'ready', 1), 'ready');
});

test('gallery reads surface timeouts and discard completion after a canceled request', async () => {
  const slow = new AbortController();
  await assert.rejects(readWithDeadline(() => new Promise(() => {}), slow.signal, 2), /timed out/);

  const canceled = new AbortController();
  let complete!: (items: string[]) => void;
  const underlying = new Promise<string[]>((resolve) => { complete = resolve; });
  const read = readWithDeadline(() => underlying, canceled.signal);
  canceled.abort(new Error('stale request'));
  complete(['late']);
  await assert.rejects(read, /stale request/);
  await assert.rejects(readWithDeadline(async () => assert.fail('cancelled read was started'), canceled.signal), /stale request/);
  assert.deepEqual(await readWithDeadline(async () => ['photo'], slow.signal), ['photo']);
});

type GridProps = Parameters<typeof WallpaperGrid>[0];
const photo: WallpaperItem = {
  id: 'one',
  title: 'Autumn at the lake',
  description: '',
  uploaderName: 'Photographer',
  uploaderUid: 'author',
  uploaderPhotoUrl: '',
  imageUrl: '/api/uploads/photo.jpg',
  deviceType: 'camera',
  deviceModel: 'Camera',
  captureSettings: '',
  focalLength: '',
  shutterSpeed: '',
  iso: '',
  aperture: '',
  tags: ['lake'],
  favoritesCount: 0,
  downloadsCount: 0,
  width: 1920,
  height: 1080,
  fileSizeBytes: 100,
  createdAtMs: 0,
  orientation: 'landscape',
  visibility: 'public',
  source: 'firestore',
};

function grid(overrides: Partial<GridProps>) {
  const noAction = () => {};
  return renderToStaticMarkup(createElement(WallpaperGrid, {
    wallpapers: [],
    totalCount: 0,
    activeTab: 'explore',
    loading: false,
    favoriteIds: new Set<string>(),
    onOpenDetail: noAction,
    onToggleFavorite: noAction,
    onTrackDownload: noAction,
    onClearFilters: noAction,
    onOpenUpload: noAction,
    onSwitchToExplore: noAction,
    onRetryLoad: noAction,
    ...overrides,
  }));
}

test('gallery loading, server empty, and filtered-empty states use distinct messages', () => {
  assert.match(grid({ loadStatus: 'loading' }), /aria-busy="true"/);
  assert.match(grid({ loadStatus: 'ready' }), /No wallpapers uploaded yet/);
  assert.match(grid({ loadStatus: 'ready', totalCount: 2 }), /No wallpapers match your filters/);
  assert.match(grid({ activeTab: 'favorites', totalCount: 2 }), /No wallpapers match your filters/);
  assert.match(grid({ activeTab: 'uploads', totalCount: 2 }), /No wallpapers match your filters/);
});

test('failures and offline results leave existing cards interactive and expose retry for each collection', () => {
  const failed = grid({ loadStatus: 'failed' });
  assert.match(failed, /Could not load wallpapers/);
  assert.match(failed, /Try again/);
  assert.doesNotMatch(failed, /No wallpapers uploaded yet/);

  const offline = grid({ loadStatus: 'offline', wallpapers: [photo], totalCount: 1 });
  assert.match(offline, /Showing cached photos while offline/);
  assert.match(offline, /Autumn at the lake/);
  assert.match(offline, /Try again/);

  const favorites = grid({ loadStatus: 'failed', activeTab: 'favorites' });
  assert.match(favorites, /Could not load favorites/);
  assert.doesNotMatch(favorites, /No favorites yet/);

  const uploads = grid({ loadStatus: 'offline', activeTab: 'uploads' });
  assert.match(uploads, /No cached photos/);
  assert.doesNotMatch(uploads, /not uploaded a wallpaper/);
  assert.match(grid({ activeTab: 'favorites', hasSavedFavorites: true }), /Saved photos are unavailable/);
});
