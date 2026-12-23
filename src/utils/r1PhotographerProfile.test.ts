import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PhotographerLink } from '../components/PhotographerLink';
import { PhotographerProfileView } from '../components/PhotographerProfileView';
import type { WallpaperItem } from '../types/wallpaper';
import {
  buildPhotographerProfilePath,
  parsePhotographerRouteUid,
  summarizePhotographerProfile,
} from './photographerProfile';

function makeWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'wall-1',
    uploaderUid: 'uid-alpha',
    uploaderName: 'Alex Mercer',
    uploaderPhotoUrl: '',
    title: 'Alpine Ridge',
    description: '',
    deviceType: 'camera',
    deviceModel: 'Sony A7 IV',
    shutterSpeed: '1/250s',
    iso: '100',
    aperture: 'f/4',
    focalLength: '35mm',
    captureSettings: '35mm · f/4 · 1/250s · ISO 100',
    tags: ['mountains'],
    imageUrl: '/api/uploads/wall-1.jpg',
    width: 3840,
    height: 2160,
    fileSizeBytes: 1024,
    orientation: 'landscape',
    visibility: 'public',
    status: 'published',
    favoritesCount: 5,
    downloadsCount: 10,
    createdAtMs: 1_700_000_000_000,
    source: 'firestore',
    ...overrides,
  };
}

test('buildPhotographerProfilePath & parsePhotographerRouteUid handle round-trips, trailing slashes, and invalid UIDs', () => {
  const validUids = ['a', 'user_123-XYZ', 'x'.repeat(128)];
  for (const uid of validUids) {
    const path = buildPhotographerProfilePath(uid);
    assert.equal(path, `/photographer/${uid}`);
    assert.equal(parsePhotographerRouteUid(path), uid);
    assert.equal(parsePhotographerRouteUid(`${path}/`), uid);
  }

  // Trims whitespace around valid UID
  assert.equal(buildPhotographerProfilePath('  uid-trim  '), '/photographer/uid-trim');

  // Invalid UIDs fall back to '/' and parse as null
  const invalidUids = ['', '   ', 'bad/uid', 'bad uid', '../escape', 'x'.repeat(129)];
  for (const bad of invalidUids) {
    assert.equal(buildPhotographerProfilePath(bad), '/');
  }
  assert.equal(buildPhotographerProfilePath(null as unknown as string), '/');
  assert.equal(buildPhotographerProfilePath(undefined as unknown as string), '/');

  const invalidPaths = [
    '/',
    '/desktop',
    '/photographer',
    '/photographer/',
    '/photographer/a/b',
    '/photographer/bad%20uid',
    '/photographer/%E0%A4%A',
    `/photographer/${'x'.repeat(129)}`,
  ];
  for (const path of invalidPaths) {
    assert.equal(parsePhotographerRouteUid(path), null, path);
  }
  assert.equal(parsePhotographerRouteUid(null as unknown as string), null);
});

test('summarizePhotographerProfile isolates duplicate displayNames by uploaderUid and excludes unpublished records', () => {
  const wallpapers: WallpaperItem[] = [
    makeWallpaper({
      id: 'pub-old',
      uploaderUid: 'uid-alpha',
      uploaderName: 'Alex Mercer',
      uploaderPhotoUrl: 'https://example.com/alex-a.jpg',
      deviceModel: 'Sony A7 IV',
      downloadsCount: 15,
      createdAtMs: 1000,
    }),
    makeWallpaper({
      id: 'pub-new',
      uploaderUid: 'uid-alpha',
      uploaderName: 'Alex Mercer',
      deviceModel: 'Fujifilm X-T5',
      downloadsCount: 25,
      createdAtMs: 3000,
    }),
    // Same displayName, different UID -> must NOT merge into uid-alpha
    makeWallpaper({
      id: 'other-uid',
      uploaderUid: 'uid-beta',
      uploaderName: 'Alex Mercer',
      deviceModel: 'Leica Q3',
      downloadsCount: 500,
      createdAtMs: 4000,
    }),
    // Private -> excluded
    makeWallpaper({
      id: 'priv-1',
      uploaderUid: 'uid-alpha',
      visibility: 'private',
      deviceModel: 'Private Cam',
      downloadsCount: 999,
      createdAtMs: 5000,
    }),
    // Processing -> excluded
    makeWallpaper({
      id: 'proc-1',
      uploaderUid: 'uid-alpha',
      status: 'processing',
      deviceModel: 'Processing Cam',
      downloadsCount: 888,
      createdAtMs: 6000,
    }),
    // Failed -> excluded
    makeWallpaper({
      id: 'fail-1',
      uploaderUid: 'uid-alpha',
      status: 'failed',
      deviceModel: 'Failed Cam',
      downloadsCount: 777,
      createdAtMs: 7000,
    }),
    // Empty imageUrl -> excluded
    makeWallpaper({
      id: 'no-img',
      uploaderUid: 'uid-alpha',
      imageUrl: '   ',
      deviceModel: 'No Image Cam',
      downloadsCount: 666,
      createdAtMs: 8000,
    }),
  ];

  const summary = summarizePhotographerProfile(wallpapers, 'uid-alpha');
  assert.equal(summary.found, true);
  assert.equal(summary.uploaderUid, 'uid-alpha');
  assert.equal(summary.displayName, 'Alex Mercer');
  assert.equal(summary.photoUrl, 'https://example.com/alex-a.jpg');
  assert.equal(summary.uploadsCount, 2);
  assert.equal(summary.totalDownloads, 40);
  assert.deepEqual(summary.items.map((item) => item.id), ['pub-new', 'pub-old']);
  assert.deepEqual(summary.gearSummary, ['Fujifilm X-T5', 'Sony A7 IV']);

  const betaSummary = summarizePhotographerProfile(wallpapers, 'uid-beta');
  assert.equal(betaSummary.found, true);
  assert.equal(betaSummary.uploadsCount, 1);
  assert.equal(betaSummary.totalDownloads, 500);
  assert.deepEqual(betaSummary.gearSummary, ['Leica Q3']);
});

test('summarizePhotographerProfile handles missing deviceModel, malformed downloadsCount, and unknown/invalid UIDs', () => {
  const wallpapers: WallpaperItem[] = [
    makeWallpaper({
      id: 'no-gear-1',
      uploaderUid: 'uid-nogear',
      uploaderName: 'Minimalist',
      deviceModel: '   ',
      downloadsCount: Number.NaN,
    }),
    makeWallpaper({
      id: 'no-gear-2',
      uploaderUid: 'uid-nogear',
      uploaderName: 'Minimalist',
      deviceModel: '',
      downloadsCount: -10,
    }),
  ];

  const summary = summarizePhotographerProfile(wallpapers, 'uid-nogear');
  assert.equal(summary.found, true);
  assert.equal(summary.uploadsCount, 2);
  assert.equal(summary.totalDownloads, 0);
  assert.deepEqual(summary.gearSummary, []);

  const unknown = summarizePhotographerProfile(wallpapers, 'uid-does-not-exist');
  assert.equal(unknown.found, false);
  assert.equal(unknown.uploadsCount, 0);
  assert.equal(unknown.totalDownloads, 0);
  assert.deepEqual(unknown.items, []);
  assert.deepEqual(unknown.gearSummary, []);

  const invalid = summarizePhotographerProfile(wallpapers, 'bad/uid');
  assert.equal(invalid.found, false);
  assert.equal(invalid.uploaderUid, '');
});

test('PhotographerLink renders anchor href for valid UID and falls back to span for invalid/empty UID', () => {
  const linkHtml = renderToStaticMarkup(
    createElement(PhotographerLink, {
      uploaderUid: 'uid-alpha',
      displayName: 'Alex Mercer',
      onSelectPhotographer: () => {},
    }),
  );
  assert.match(linkHtml, /^<a\b/);
  assert.ok(linkHtml.includes('href="/photographer/uid-alpha"'));
  assert.ok(linkHtml.includes('Alex Mercer'));

  const emptyHtml = renderToStaticMarkup(
    createElement(PhotographerLink, {
      uploaderUid: '',
      displayName: 'Unknown Artist',
    }),
  );
  assert.match(emptyHtml, /^<span\b/);
  assert.ok(!emptyHtml.includes('<a'));
  assert.ok(!emptyHtml.includes('href='));
  assert.ok(emptyHtml.includes('Unknown Artist'));

  const invalidHtml = renderToStaticMarkup(
    createElement(PhotographerLink, {
      uploaderUid: 'bad/uid',
      displayName: 'Bad UID Artist',
    }),
  );
  assert.match(invalidHtml, /^<span\b/);
  assert.ok(!invalidHtml.includes('href='));
});

test('PhotographerProfileView renders profile details, omits empty gear, and shows not-found state for zero uploads', () => {
  const item = makeWallpaper({
    id: 'view-1',
    uploaderUid: 'uid-view',
    uploaderName: 'Taylor Swift',
    deviceModel: '',
    downloadsCount: 42,
  });

  const withoutGear = summarizePhotographerProfile([item], 'uid-view');
  const htmlWithoutGear = renderToStaticMarkup(
    createElement(PhotographerProfileView, {
      profile: withoutGear,
      favoriteIds: new Set<string>(),
      onBackToGallery: () => {},
      onOpenDetail: () => {},
      onToggleFavorite: () => {},
      onTrackDownload: () => {},
    }),
  );
  assert.ok(htmlWithoutGear.includes('Back to gallery'));
  assert.ok(htmlWithoutGear.includes('Taylor Swift'));
  assert.ok(htmlWithoutGear.includes('1 public upload'));
  assert.ok(htmlWithoutGear.includes('42 downloads'));
  assert.ok(htmlWithoutGear.includes('data-testid="photographer-profile-grid"'));
  assert.ok(!htmlWithoutGear.includes('data-testid="photographer-gear-summary"'));

  const withGear = summarizePhotographerProfile(
    [makeWallpaper({ uploaderUid: 'uid-gear', uploaderName: 'Gear Pro', deviceModel: 'Nikon Z8' })],
    'uid-gear',
  );
  const htmlWithGear = renderToStaticMarkup(
    createElement(PhotographerProfileView, {
      profile: withGear,
      favoriteIds: new Set<string>(),
      onBackToGallery: () => {},
      onOpenDetail: () => {},
      onToggleFavorite: () => {},
      onTrackDownload: () => {},
    }),
  );
  assert.ok(htmlWithGear.includes('data-testid="photographer-gear-summary"'));
  assert.ok(htmlWithGear.includes('Nikon Z8'));

  const emptyProfile = summarizePhotographerProfile([], 'uid-missing');
  const emptyHtml = renderToStaticMarkup(
    createElement(PhotographerProfileView, {
      profile: emptyProfile,
      favoriteIds: new Set<string>(),
      onBackToGallery: () => {},
      onOpenDetail: () => {},
      onToggleFavorite: () => {},
      onTrackDownload: () => {},
    }),
  );
  assert.ok(emptyHtml.includes('Back to gallery'));
  assert.ok(emptyHtml.includes('Photographer not found'));
  assert.ok(!emptyHtml.includes('data-testid="photographer-profile-grid"'));
});
