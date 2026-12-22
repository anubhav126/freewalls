import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWallpaperMetaDescription,
  EDITORIAL_CONTENT,
  getGallerySeoCopy,
} from '../data/seoContent';
import { buildFilterPath, parseLocationToRouteState } from './seo';

test('desktop copy uses the desktop wallpaper title without a 4K claim', () => {
  const copy = getGallerySeoCopy({ orientation: 'landscape' });
  const desktopAction = EDITORIAL_CONTENT.pillars
    .flatMap((pillar) => pillar.actions)
    .find((action) => action.type === 'internal' && action.path === '/desktop');

  assert.equal(copy.title, 'Free Desktop Wallpapers — Free Walls');
  assert.ok(copy.title.length <= 68);
  assert.ok(copy.description.length <= 145);
  assert.equal(copy.canonicalPath, '/desktop');
  assert.equal(desktopAction?.label, 'Desktop Wallpapers');
  assert.doesNotMatch(`${copy.title} ${copy.description}`, /\b4K\b/i);
  assert.doesNotMatch(desktopAction?.label ?? '', /\b4K\b/i);
});

test('desktop route remains canonical for route parsing and filter links', () => {
  const route = parseLocationToRouteState('/desktop', '');
  assert.equal(route.orientation, 'landscape');
  assert.equal(
    buildFilterPath({
      tab: 'explore',
      orientation: 'landscape',
      selectedTag: null,
    }),
    '/desktop',
  );
});

test('metadata dimensions include normal and edge values without invalid claims', () => {
  const normal = buildWallpaperMetaDescription({
    title: 'Alpine Dawn',
    width: 3840,
    height: 2160,
    tier: '4K',
  });
  assert.ok(normal.includes('3840×2160'));
  assert.ok(normal.length <= 145);

  const minimum = buildWallpaperMetaDescription({
    title: 'One Pixel',
    width: 1,
    height: 1,
  });
  assert.ok(minimum.includes('1×1'));
  assert.ok(minimum.length <= 145);

  const rounded = buildWallpaperMetaDescription({
    title: 'Decimal',
    width: 3840.6,
    height: 2160.4,
  });
  assert.ok(rounded.includes('3841×2160'));

  for (const dimensions of [
    { width: 0, height: 2160 },
    { width: 3840, height: -1 },
    { width: Number.NaN, height: 2160 },
    { width: 3840, height: Number.POSITIVE_INFINITY },
  ]) {
    const invalid = buildWallpaperMetaDescription({
      title: 'Invalid',
      ...dimensions,
    });
    assert.doesNotMatch(invalid, /\d+×\d+/);
  }
});
