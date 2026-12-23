import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../components/Header';
import { formatDownloadCountLabel } from '../components/WallpaperDetailModal';

const noop = () => {};

function renderHeader(isDark: boolean): string {
  return renderToStaticMarkup(
    createElement(Header, {
      activeTab: 'explore',
      activeOrientation: 'all',
      isSignedIn: false,
      isDark,
      onSelectExplore: noop,
      onSelectOrientation: noop,
      onSelectFavorites: noop,
      onSelectUploads: noop,
      onOpenUpload: noop,
      onSignIn: noop,
      onToggleTheme: noop,
    })
  );
}

function extractThemeButton(markup: string, expectedLabel: string): string {
  const buttonRegex = new RegExp(
    `<button[^>]*aria-label="${expectedLabel}"[^>]*>[\\s\\S]*?<\\/button>`
  );
  const match = markup.match(buttonRegex);
  assert.ok(match, `Expected theme button with aria-label="${expectedLabel}"`);
  return match[0];
}

test('FW-10 formatDownloadCountLabel handles singular, plural, zero, large, and non-finite counts', () => {
  assert.equal(formatDownloadCountLabel(0), '0 full-res downloads');
  assert.equal(formatDownloadCountLabel(1), '1 full-res download');
  assert.equal(formatDownloadCountLabel(2), '2 full-res downloads');
  assert.equal(formatDownloadCountLabel(1000), '1,000 full-res downloads');
  assert.equal(formatDownloadCountLabel(-1), '0 full-res downloads');
  assert.equal(formatDownloadCountLabel(-42), '0 full-res downloads');
  assert.equal(formatDownloadCountLabel(Number.NaN), '0 full-res downloads');
  assert.equal(formatDownloadCountLabel(Number.POSITIVE_INFINITY), '0 full-res downloads');
  assert.equal(formatDownloadCountLabel(Number.NEGATIVE_INFINITY), '0 full-res downloads');
});

test('FW-10 Header theme button uses action aria-label without aria-pressed in light and dark modes', () => {
  const lightMarkup = renderHeader(false);
  const lightBtn = extractThemeButton(lightMarkup, 'Switch to dark mode');
  assert.doesNotMatch(lightBtn, /aria-pressed=/);
  assert.match(lightBtn, /<svg[^>]*aria-hidden="true"/);
  assert.ok(lightBtn.includes('min-h-[44px]'));
  assert.ok(lightBtn.includes('min-w-[44px]'));
  assert.ok(lightBtn.includes('focus-visible:outline-none'));
  assert.ok(lightBtn.includes('focus-visible:ring-2'));
  assert.ok(lightBtn.includes('focus-visible:ring-blue-600'));
  assert.ok(lightBtn.includes('dark:focus-visible:ring-blue-400'));

  const darkMarkup = renderHeader(true);
  const darkBtn = extractThemeButton(darkMarkup, 'Switch to light mode');
  assert.doesNotMatch(darkBtn, /aria-pressed=/);
  assert.match(darkBtn, /<svg[^>]*aria-hidden="true"/);
  assert.ok(darkBtn.includes('min-h-[44px]'));
  assert.ok(darkBtn.includes('min-w-[44px]'));
  assert.ok(darkBtn.includes('focus-visible:outline-none'));
  assert.ok(darkBtn.includes('focus-visible:ring-2'));
  assert.ok(darkBtn.includes('focus-visible:ring-blue-600'));
  assert.ok(darkBtn.includes('dark:focus-visible:ring-blue-400'));
});

test('FW-10 Header decorative icons inside labeled action buttons are hidden from screen readers', () => {
  const markup = renderHeader(false);
  const svgs = markup.match(/<svg\b[^>]*>/g) ?? [];
  assert.ok(svgs.length >= 3, 'Expected Header to render brand and button SVG icons');

  const buttonMatches = markup.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
  for (const buttonHtml of buttonMatches) {
    const buttonSvgs = buttonHtml.match(/<svg\b[^>]*>/g) ?? [];
    for (const svgTag of buttonSvgs) {
      assert.match(svgTag, /aria-hidden="true"/);
    }
  }
});
