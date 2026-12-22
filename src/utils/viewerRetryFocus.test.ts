import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WallpaperItem } from '../types/wallpaper';
import { WallpaperGrid } from '../components/WallpaperGrid';
import { WallpaperDetailModal, resolveViewerKeyShortcut } from '../components/WallpaperDetailModal';
import { initialMediaState, resolveViewerMedia, viewerSources } from './viewerMedia';

const heic = {
  id: 'midnight',
  imageUrl: 'https://photos.public.blob.vercel-storage.com/wallpapers/portrait.HEIC',
};
const stored = {
  ...heic,
  thumbnailUrl: '/thumb.webp',
  previewUrl: '/preview.webp',
};
const start = initialMediaState(heic.id);

test('HEIC card and detail request only browser-compatible images, not the original', () => {
  const card = viewerSources(heic, 'card');
  assert.equal(card.urls.length, 1);
  assert.match(card.urls[0], /^\/api\/thumb\?.*w=720$/);
  const detail = viewerSources(heic, 'detail');
  assert.equal(detail.urls.length, 2);
  assert.match(detail.urls[0], /^\/api\/thumb\?.*w=2400$/);
  assert.equal(detail.thumbnail, card.urls[0]);
  assert.deepEqual(viewerSources(stored, 'detail').urls, ['/preview.webp', '/thumb.webp']);
  assert.deepEqual(viewerSources(stored, 'card').urls, ['/thumb.webp', '/preview.webp']);
  for (const imageUrl of ['', '  ', 'javascript:bad()', '/portrait.%68eif', 'data:image/heic;base64,AAA']) {
    assert.deepEqual(viewerSources({ ...heic, imageUrl }, 'card').urls, []);
    assert.deepEqual(viewerSources({ ...heic, imageUrl }, 'detail').urls, []);
  }
  assert.deepEqual(viewerSources(null, 'detail').urls, []);
});

test('failed upgrade keeps the exact working preview through manual retry', () => {
  const sources = viewerSources(stored, 'detail');
  const first = resolveViewerMedia(sources, start);
  assert.equal(first.displaySrc, stored.thumbnailUrl);
  assert.equal(first.preload, stored.previewUrl);
  const failed = resolveViewerMedia(sources, {
    ...start, loaded: [stored.thumbnailUrl], failed: [stored.previewUrl],
  });
  assert.equal(failed.displaySrc, stored.thumbnailUrl);
  assert.equal(failed.fallback, true);
  assert.equal(failed.preload, '');
  const retry = { ...start, attempt: 1, retained: stored.thumbnailUrl, loaded: [stored.thumbnailUrl] };
  const pending = resolveViewerMedia(sources, retry);
  assert.equal(pending.displaySrc, stored.thumbnailUrl);
  assert.equal(pending.preload, '/preview.webp?retry=1');
  const ready = resolveViewerMedia(sources, { ...retry, loaded: [pending.preload] });
  assert.equal(ready.displaySrc, pending.preload);
  assert.equal(ready.preload, '');
  assert.equal(ready.loading, false);
});

test('a failed thumbnail does not interrupt the detail load; exhausted sources wait for manual retry', () => {
  const sources = viewerSources(stored, 'detail');
  const loading = resolveViewerMedia(sources, { ...start, failed: [stored.thumbnailUrl] });
  assert.equal(loading.displaySrc, stored.previewUrl);
  assert.equal(loading.preload, '');
  for (const surface of ['detail', 'card'] as const) {
    const options = viewerSources(heic, surface);
    const failed = resolveViewerMedia(options, { ...start, failed: options.urls });
    assert.equal(failed.displaySrc, '');
    assert.equal(failed.preload, '');
    assert.equal(failed.loading, false);
    const retry = resolveViewerMedia(options, { ...start, attempt: 1 });
    assert.match(retry.displaySrc, /&retry=1$/);
  }
  const jpg = { ...stored, imageUrl: '/image.jpg', previewUrl: '/image.jpg' };
  const card = viewerSources(jpg, 'card');
  assert.deepEqual(card.urls, ['/thumb.webp', '/image.jpg']);
  assert.equal(resolveViewerMedia(card, { ...start, failed: [jpg.thumbnailUrl] }).displaySrc, '/image.jpg');
});

test('viewer shortcuts respect editable controls, modifiers, boundaries and the lightbox', () => {
  const options = { lightboxOpen: false, hasPrev: true, hasNext: true };
  const right = { key: 'ArrowRight', target: null };
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    const target = { tagName } as unknown as EventTarget;
    assert.equal(resolveViewerKeyShortcut({ ...right, target }, options), null);
  }
  for (const flag of ['defaultPrevented', 'altKey', 'metaKey', 'ctrlKey', 'shiftKey']) {
    assert.equal(resolveViewerKeyShortcut({ ...right, [flag]: true }, options), null);
  }
  assert.equal(resolveViewerKeyShortcut(right, { ...options, hasNext: false }), null);
  assert.equal(resolveViewerKeyShortcut(right, options)?.type, 'next');
  assert.equal(resolveViewerKeyShortcut({ ...right, key: 'ArrowLeft' }, options)?.type, 'prev');
  assert.equal(resolveViewerKeyShortcut({ ...right, key: 'Escape' }, options), null);
  const plus = { ...right, key: '+' };
  assert.equal(resolveViewerKeyShortcut(plus, options), null);
  assert.equal(resolveViewerKeyShortcut(plus, { ...options, lightboxOpen: true })?.type, 'zoom-in');
});

test('rendered gallery and viewer keep originals downloadable but never render raw HEIC', () => {
  const wallpaper: WallpaperItem = {
    ...heic,
    uploaderUid: 'fixture', uploaderName: 'Test', uploaderPhotoUrl: '',
    title: 'Midnight Frame', description: '', deviceType: 'phone', deviceModel: 'Phone',
    shutterSpeed: '', iso: '', aperture: '', focalLength: '', captureSettings: '', tags: [],
    width: 4284, height: 5712, fileSizeBytes: 2700000, orientation: 'portrait',
    visibility: 'public', favoritesCount: 0, downloadsCount: 0, createdAtMs: 0, source: 'curated',
  };
  const noop = () => {};
  const actions = { onTrackDownload: noop, onToggleFavorite: noop };
  const gallery = (wallpapers: WallpaperItem[], loading: boolean) => renderToStaticMarkup(
    createElement(WallpaperGrid, {
      ...actions, wallpapers, totalCount: wallpapers.length, loading, activeTab: 'explore',
      favoriteIds: new Set<string>(), onOpenDetail: noop, onClearFilters: noop,
      onOpenUpload: noop, onSwitchToExplore: noop,
    }),
  );
  const cards = gallery([wallpaper], false);
  for (const html of [cards, gallery([], false), gallery([], true)]) {
    assert.match(html, /<section[^>]*id="gallery-results"[^>]*tabindex="-1"/i);
  }
  const dialog = renderToStaticMarkup(createElement(WallpaperDetailModal, {
    ...actions, wallpaper, canDelete: false, deleting: false, isFavorited: false,
    onClose: noop, onDelete: noop, onSelectTag: noop,
  }));
  for (const html of [cards, dialog]) {
    assert.ok(html.includes('href="' + wallpaper.imageUrl + '"'));
    assert.ok(!html.includes('src="' + wallpaper.imageUrl + '"'));
    assert.match(html, /<img[^>]*src="\/api\/thumb\?[^"]*w=720"/);
  }
  assert.match(dialog, /<img[^>]*src="\/api\/thumb\?[^"]*w=2400"/);
  assert.match(dialog, /role="dialog" aria-modal="true"/);
});
