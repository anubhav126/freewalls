import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  THEME_COLORS,
  getThemeColor,
  syncThemeColorMeta,
} from './themeColor';
import {
  BackToTopButton,
  SkipToGalleryLink,
  computeBackToTopBottomClass,
} from '../components/FooterBackToTop';

interface MockMetaElement {
  attributes: Record<string, string>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | undefined;
}

function createMockDocument(initialMetaContent?: string) {
  const appended: MockMetaElement[] = [];
  let existingMeta: MockMetaElement | null =
    initialMetaContent !== undefined
      ? {
          attributes: { name: 'theme-color', content: initialMetaContent },
          setAttribute(name: string, value: string) {
            this.attributes[name] = value;
          },
          getAttribute(name: string) {
            return this.attributes[name];
          },
        }
      : null;

  const doc = {
    head: {
      appendChild(el: MockMetaElement) {
        appended.push(el);
        if (el.getAttribute('name') === 'theme-color') {
          existingMeta = el;
        }
        return el;
      },
    },
    querySelector(selector: string) {
      if (selector === 'meta[name="theme-color"]') {
        return existingMeta;
      }
      return null;
    },
    createElement(tag: string): MockMetaElement {
      assert.equal(tag, 'meta');
      return {
        attributes: {},
        setAttribute(name: string, value: string) {
          this.attributes[name] = value;
        },
        getAttribute(name: string) {
          return this.attributes[name];
        },
      };
    },
  };

  return {
    doc: doc as unknown as Document,
    getMeta: () => existingMeta,
    getAppended: () => appended,
  };
}

test('FW-18 getThemeColor returns expected hex constants', () => {
  assert.equal(THEME_COLORS.light, '#FAFAFA');
  assert.equal(THEME_COLORS.dark, '#09090B');
  assert.equal(getThemeColor(true), '#09090B');
  assert.equal(getThemeColor(false), '#FAFAFA');
});

test('FW-18 syncThemeColorMeta safely no-ops in SSR or without head', () => {
  assert.equal(syncThemeColorMeta(true), '#09090B');
  assert.equal(syncThemeColorMeta(false), '#FAFAFA');

  const headlessDoc = {
    head: null,
    querySelector: () => null,
  } as unknown as Document;
  assert.equal(syncThemeColorMeta(true, headlessDoc), '#09090B');
});

test('FW-18 syncThemeColorMeta creates and updates meta[name="theme-color"]', () => {
  const { doc, getMeta, getAppended } = createMockDocument();

  const darkColor = syncThemeColorMeta(true, doc);
  assert.equal(darkColor, '#09090B');
  assert.equal(getAppended().length, 1);
  assert.equal(getMeta()?.getAttribute('name'), 'theme-color');
  assert.equal(getMeta()?.getAttribute('content'), '#09090B');

  const lightColor = syncThemeColorMeta(false, doc);
  assert.equal(lightColor, '#FAFAFA');
  assert.equal(getAppended().length, 1);
  assert.equal(getMeta()?.getAttribute('content'), '#FAFAFA');
});

test('FW-17 computeBackToTopBottomClass handles all four notice/footer states', () => {
  assert.equal(
    computeBackToTopBottomClass({ hasNotice: false, footerVisible: false }),
    'bottom-5',
  );
  assert.equal(
    computeBackToTopBottomClass({ hasNotice: true, footerVisible: false }),
    'bottom-16',
  );
  assert.equal(
    computeBackToTopBottomClass({ hasNotice: false, footerVisible: true }),
    'bottom-24 sm:bottom-20',
  );
  assert.equal(
    computeBackToTopBottomClass({ hasNotice: true, footerVisible: true }),
    'bottom-28 sm:bottom-24',
  );
});

test('FW-16 SkipToGalleryLink renders accessible skip link markup and fallback target', () => {
  const defaultHtml = renderToStaticMarkup(createElement(SkipToGalleryLink));
  assert.ok(defaultHtml.includes('Skip to gallery'));
  assert.ok(defaultHtml.includes('href="#gallery-results"'));
  assert.ok(defaultHtml.includes('sr-only focus:not-sr-only'));
  assert.ok(defaultHtml.includes('focus:ring-2'));

  const whitespaceHtml = renderToStaticMarkup(
    createElement(SkipToGalleryLink, { targetId: '   ' }),
  );
  assert.ok(whitespaceHtml.includes('href="#gallery-results"'));

  const customHtml = renderToStaticMarkup(
    createElement(SkipToGalleryLink, { targetId: 'custom-gallery' }),
  );
  assert.ok(customHtml.includes('href="#custom-gallery"'));
});

test('FW-17 BackToTopButton renders hidden when show=false and accessible 44x44 button when show=true', () => {
  const hiddenHtml = renderToStaticMarkup(
    createElement(BackToTopButton, {
      show: false,
      hasNotice: false,
      footerVisible: false,
      onClick: () => {},
    }),
  );
  assert.equal(hiddenHtml, '');

  const footerHtml = renderToStaticMarkup(
    createElement(BackToTopButton, {
      show: true,
      hasNotice: false,
      footerVisible: true,
      onClick: () => {},
    }),
  );
  assert.ok(footerHtml.includes('w-11 h-11'));
  assert.ok(footerHtml.includes('aria-label="Scroll to top"'));
  assert.ok(footerHtml.includes('focus-visible:ring-2'));
  assert.ok(footerHtml.includes('bottom-24'));

  const noticeAndFooterHtml = renderToStaticMarkup(
    createElement(BackToTopButton, {
      show: true,
      hasNotice: true,
      footerVisible: true,
      onClick: () => {},
    }),
  );
  assert.ok(noticeAndFooterHtml.includes('bottom-28 sm:bottom-24'));
});
