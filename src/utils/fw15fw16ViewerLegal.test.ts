import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LegalPage } from '../components/LegalPage';
import { WallpaperCard } from '../components/WallpaperCard';
import {
  REPORT_ISSUE_REASONS,
  WallpaperDetailModal,
  buildReportIssueMailto,
  formatViewerPositionLabel,
} from '../components/WallpaperDetailModal';
import { LEGAL_CONTACT_EMAIL, TERMS_OF_SERVICE } from '../data/legalContent';
import type { WallpaperItem } from '../types/wallpaper';

const noop = () => {};

function makeWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'wp-fw15-16',
    uploaderUid: 'user-1',
    uploaderName: 'Aadhi',
    uploaderPhotoUrl: '',
    title: 'Alpine Ridge at Dawn',
    description: 'Crisp morning light over alpine peaks.',
    deviceType: 'camera',
    deviceModel: 'Fujifilm X-T5',
    shutterSpeed: '1/250s',
    iso: '160',
    aperture: 'f/4',
    focalLength: '35mm',
    captureSettings: '35mm · f/4 · 1/250s · ISO 160',
    tags: ['alpine', 'dawn'],
    imageUrl: 'https://photos.example.test/wallpapers/alpine.jpg',
    thumbnailUrl: 'https://photos.example.test/wallpapers/alpine-thumb.webp',
    previewUrl: 'https://photos.example.test/wallpapers/alpine-preview.webp',
    width: 3840,
    height: 2160,
    fileSizeBytes: 5_242_880,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 4,
    downloadsCount: 9,
    createdAtMs: 1_700_000_000_000,
    source: 'firestore',
    ...overrides,
  };
}

test('FW-15 LegalPage terms renders #terms-use on the first section without altering wording', () => {
  const termsHtml = renderToStaticMarkup(
    createElement(LegalPage, {
      kind: 'terms',
      onNavigateHome: noop,
      onNavigateDoc: noop,
    }),
  );
  assert.ok(termsHtml.includes('id="terms-use"'));
  const decodedTermsHtml = termsHtml.replaceAll('&amp;', '&');
  assert.ok(decodedTermsHtml.includes(TERMS_OF_SERVICE.sections[0].heading));
  assert.ok(decodedTermsHtml.includes(TERMS_OF_SERVICE.sections[0].paragraphs[0]));

  const privacyHtml = renderToStaticMarkup(
    createElement(LegalPage, {
      kind: 'privacy',
      onNavigateHome: noop,
      onNavigateDoc: noop,
    }),
  );
  assert.ok(!privacyHtml.includes('id="terms-use"'));
});

test('FW-16 formatViewerPositionLabel formats valid 0-based indices and rejects out-of-range/invalid inputs', () => {
  assert.equal(formatViewerPositionLabel(0, 2), '1 / 2');
  assert.equal(formatViewerPositionLabel(1, 2), '2 / 2');
  assert.equal(formatViewerPositionLabel(0, 1), '1 / 1');
  assert.equal(formatViewerPositionLabel(-1, 2), null);
  assert.equal(formatViewerPositionLabel(2, 2), null);
  assert.equal(formatViewerPositionLabel(0, 0), null);
  assert.equal(formatViewerPositionLabel(0, -3), null);
  assert.equal(formatViewerPositionLabel(undefined, 2), null);
  assert.equal(formatViewerPositionLabel(0, undefined), null);
  assert.equal(formatViewerPositionLabel(undefined, undefined), null);
  assert.equal(formatViewerPositionLabel(Number.NaN, 2), null);
  assert.equal(formatViewerPositionLabel(0, Number.POSITIVE_INFINITY), null);
  assert.equal(formatViewerPositionLabel(0.5, 2), null);
});

test('FW-15 buildReportIssueMailto includes LEGAL_CONTACT_EMAIL, encoded id, title, and reason', () => {
  assert.deepEqual(REPORT_ISSUE_REASONS, [
    'Broken file',
    'Content concern',
    'Copyright / rights complaint',
  ]);

  const specialWallpaper = makeWallpaper({
    id: 'wp/123?a=1&b=2',
    title: 'Cafe & Rain #1',
  });

  for (const reason of REPORT_ISSUE_REASONS) {
    const mailto = buildReportIssueMailto(specialWallpaper, reason);
    assert.ok(mailto.startsWith(`mailto:${LEGAL_CONTACT_EMAIL}?subject=`));
    assert.ok(mailto.includes(encodeURIComponent(specialWallpaper.id)));
    assert.ok(mailto.includes(encodeURIComponent(specialWallpaper.title)));
    assert.ok(mailto.includes(encodeURIComponent(reason)));
  }

  const fallbackMailto = buildReportIssueMailto({ id: '   ', title: '' }, '   ');
  assert.ok(fallbackMailto.startsWith(`mailto:${LEGAL_CONTACT_EMAIL}?subject=`));
  assert.ok(fallbackMailto.includes(encodeURIComponent(REPORT_ISSUE_REASONS[0])));
  assert.ok(fallbackMailto.includes(encodeURIComponent('unknown')));
  assert.ok(fallbackMailto.includes(encodeURIComponent('Untitled wallpaper')));
});

test('FW-15 & FW-16 WallpaperDetailModal renders /terms#terms-use, Report issue, and position indicator', () => {
  const wallpaper = makeWallpaper();
  const html = renderToStaticMarkup(
    createElement(WallpaperDetailModal, {
      wallpaper,
      isFavorited: false,
      canDelete: false,
      deleting: false,
      currentIndex: 0,
      totalCount: 2,
      onClose: noop,
      onOpenTerms: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onSelectTag: noop,
      onDelete: noop,
    }),
  );

  assert.ok(html.includes('href="/terms#terms-use"'));
  assert.ok(html.includes('Free for personal desktop and phone backgrounds.'));
  assert.ok(html.includes('Report issue'));
  assert.ok(html.includes('aria-expanded="false"'));
  assert.ok(html.includes('data-testid="detail-position-indicator"'));
  assert.ok(html.includes('>1 / 2<'));

  const outOfRangeHtml = renderToStaticMarkup(
    createElement(WallpaperDetailModal, {
      wallpaper,
      isFavorited: false,
      canDelete: false,
      deleting: false,
      currentIndex: 2,
      totalCount: 2,
      onClose: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onSelectTag: noop,
      onDelete: noop,
    }),
  );
  assert.ok(!outOfRangeHtml.includes('data-testid="detail-position-indicator"'));
});

test('FW-16 WallpaperCard reveals corner actions on keyboard focus with light/dark focus rings', () => {
  const html = renderToStaticMarkup(
    createElement(WallpaperCard, {
      wallpaper: makeWallpaper(),
      isFavorited: false,
      onOpenDetail: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
    }),
  );

  assert.ok(html.includes('group-focus-within:opacity-100'));
  assert.ok(html.includes('focus-visible:ring-2'));
  assert.ok(html.includes('focus-visible:ring-blue-600'));
  assert.ok(html.includes('dark:focus-visible:ring-blue-400'));
});
