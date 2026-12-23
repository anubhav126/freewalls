import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditorialSection } from '../components/EditorialSection';
import { HeroMasthead } from '../components/HeroMasthead';
import {
  buildWallpaperMetaDescription,
  buildWallpaperPageTitle,
  CANONICAL_ORIGIN,
  clipUtf16Safe,
  EDITORIAL_CONTENT,
  getGallerySeoCopy,
  getShareLinks,
  HOME_SHARE_LINKS,
  normalizeSeoTagSlug,
  type EditorialSegment,
} from '../data/seoContent';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const LOCK_HOME_SCREEN_PATTERN =
  /\block(?:\s+and\s+home)?\s+screens?\b|\bhome\s+(?:and\s+lock\s+)?screens?\b|\block\s*&\s*home\b/i;

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function segmentsToPlainText(segments: EditorialSegment[]): string {
  return segments
    .map((seg) => (seg.type === 'internal' || seg.type === 'external' ? seg.label : seg.value))
    .join('');
}

function extractEditorialProseWords(includeActionLabels: boolean): string[] {
  const parts: string[] = [
    EDITORIAL_CONTENT.heading,
    segmentsToPlainText(EDITORIAL_CONTENT.intro),
  ];

  for (const pillar of EDITORIAL_CONTENT.pillars) {
    parts.push(pillar.heading);
    for (const paragraph of pillar.paragraphs) {
      parts.push(segmentsToPlainText(paragraph));
    }
    if (includeActionLabels) {
      for (const action of pillar.actions) {
        parts.push(action.label);
      }
    }
  }

  return parts
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

test('normalizeSeoTagSlug sanitizes whitespace, punctuation, percent encoding, and trailing hyphens', () => {
  assert.equal(normalizeSeoTagSlug('  #Neon Lights!! 2026  '), 'neon-lights-2026');
  assert.equal(normalizeSeoTagSlug('100% free & crisp'), '100-free-crisp');
  assert.equal(normalizeSeoTagSlug('---minimal---'), 'minimal');
  assert.equal(normalizeSeoTagSlug(''), '');
  assert.equal(normalizeSeoTagSlug('   ###   '), '');
  assert.equal(normalizeSeoTagSlug(null), '');
  assert.equal(normalizeSeoTagSlug(undefined), '');
  assert.equal(normalizeSeoTagSlug(42), '');

  const truncated = normalizeSeoTagSlug('abcdefghijklmnopqrstuvwxyz-1234567890');
  assert.ok(truncated.length <= 32);
  assert.ok(!truncated.endsWith('-'));

  const hyphenAt32 = normalizeSeoTagSlug('a'.repeat(31) + '-bcdef');
  assert.equal(hyphenAt32, 'a'.repeat(31));
  assert.ok(!hyphenAt32.endsWith('-'));
});

test('getGallerySeoCopy enforces title <= 68, description <= 145, H1 prose coverage, and removes lock/home wording', () => {
  const cases: Array<Parameters<typeof getGallerySeoCopy>[0]> = [
    undefined,
    null as unknown as Parameters<typeof getGallerySeoCopy>[0],
    {},
    { orientation: 'all' },
    { orientation: 'landscape' },
    { orientation: 'portrait' },
    { orientation: 'square' as 'all' },
    { selectedTag: 'minimalist-architecture' },
    { selectedTag: 'architecture-minimalist-shadows-4k' },
    { selectedTag: '  #  ' },
    { selectedTag: '100%20free' },
  ];

  const editorialProse = extractEditorialProseWords(true).join(' ').toLowerCase();

  for (const params of cases) {
    const copy = getGallerySeoCopy(params);
    assert.ok(copy.title.length > 0 && copy.title.length <= 68, `Title too long: ${copy.title}`);
    assert.ok(
      copy.description.length > 0 && copy.description.length <= 145,
      `Description too long (${copy.description.length}): ${copy.description}`,
    );
    assert.ok(!hasLoneSurrogate(copy.title));
    assert.ok(!hasLoneSurrogate(copy.description));
    assert.ok(copy.canonicalPath.startsWith('/'));

    for (const field of [copy.title, copy.description, copy.heading, copy.subheading]) {
      assert.ok(
        !LOCK_HOME_SCREEN_PATTERN.test(field),
        `Unexpected lock/home screen wording in "${field}"`,
      );
      assert.doesNotMatch(field, /\bfree forever\b/i, `Unexpected repetitive "free forever" in "${field}"`);
    }

    const combinedBody = `${copy.subheading.toLowerCase()} ${editorialProse}`;
    const h1Words = copy.heading
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    for (const word of h1Words) {
      assert.ok(
        combinedBody.includes(word),
        `Expected H1 word "${word}" from "${copy.heading}" in body prose`,
      );
    }
  }

  assert.equal(getGallerySeoCopy({ selectedTag: '###' }).canonicalPath, '/');
  assert.equal(getGallerySeoCopy({ orientation: 'portrait' }).canonicalPath, '/phone');
  assert.equal(
    getGallerySeoCopy({ orientation: 'portrait' }).title,
    'Free Phone Wallpapers (iPhone & Android) — Free Walls',
  );
  assert.doesNotMatch(getGallerySeoCopy({ orientation: 'portrait' }).title, /\b4K\b/i);
  assert.equal(getGallerySeoCopy({ orientation: 'landscape' }).canonicalPath, '/desktop');
});

test('buildWallpaperPageTitle clamps to <= 68 chars and handles emojis, whitespace, and non-strings', () => {
  const normal = buildWallpaperPageTitle({
    title: 'Alpine Dawn',
    tier: '4K',
    orientation: 'landscape',
  });
  assert.ok(normal.length <= 68);
  assert.ok(normal.includes('Alpine Dawn'));

  const longTitle = buildWallpaperPageTitle({
    title: 'Very Long Sunset Over Architectural Concrete Bridge In Kyoto Rainy Evening Reflections',
    tier: '5K+',
    orientation: 'portrait',
  });
  assert.ok(longTitle.length <= 68);
  assert.ok(longTitle.endsWith('— Free Walls'));

  const emojiTitle = buildWallpaperPageTitle({
    title: '🌅'.repeat(40),
    tier: '4K',
    orientation: 'landscape',
  });
  assert.ok(emojiTitle.length <= 68);
  assert.ok(!hasLoneSurrogate(emojiTitle));

  const emptyTitle = buildWallpaperPageTitle({
    title: '   \n\t  ',
    tier: undefined,
    orientation: 'unknown',
  });
  assert.ok(emptyTitle.length <= 68);
  assert.ok(emptyTitle.includes('Untitled Wallpaper'));

  const runtimeBad = buildWallpaperPageTitle({
    title: 123 as unknown as string,
    tier: null as unknown as string,
  });
  assert.ok(runtimeBad.length <= 68);
  assert.ok(runtimeBad.includes('Untitled Wallpaper'));
});

test('buildWallpaperMetaDescription respects <= 145 chars, UTF-16 safety, and boundary dimensions', () => {
  const withExif = buildWallpaperMetaDescription({
    title: 'Alpine Dawn',
    width: 3840,
    height: 2160,
    tier: '4K',
    uploaderName: 'Ada',
    deviceModel: 'Sony A7RV',
    captureSettings: '35mm · f/2.8 · 1/500s · ISO 100',
  });
  assert.ok(withExif.length <= 145);
  assert.ok(withExif.includes('3840×2160'));

  const emojiOverflow = buildWallpaperMetaDescription({
    title: '🌌'.repeat(75),
    width: 4000,
    height: 3000,
    tier: '4K',
    uploaderName: 'Photographer',
    deviceModel: 'Leica Q3',
  });
  assert.ok(emojiOverflow.length <= 145);
  assert.ok(!hasLoneSurrogate(emojiOverflow));

  const badDims = buildWallpaperMetaDescription({
    title: '  Minimal   Wall \n ',
    width: 0,
    height: -500,
    uploaderName: '   ',
    deviceModel: '',
  });
  assert.ok(badDims.length <= 145);
  assert.ok(!badDims.includes('0×'));
  assert.ok(badDims.includes('Minimal Wall'));
  assert.ok(badDims.includes('Free Walls Contributor'));
  assert.ok(badDims.includes('Camera'));

  const decimalDims = buildWallpaperMetaDescription({
    title: 'Clean',
    width: 1920.6,
    height: Number.NaN,
  });
  assert.ok(decimalDims.length <= 145);
  assert.ok(!decimalDims.includes('NaN'));

  assert.equal(clipUtf16Safe('abcdef', 0), '');
  assert.equal(clipUtf16Safe('abcdef', 1), '…');
  assert.ok(!hasLoneSurrogate(clipUtf16Safe('🌄'.repeat(10), 11)));
});

test('EDITORIAL_CONTENT meets >= 300 words, <= 6 strong tags, unique safe links, and zero lock/home screen wording', () => {
  const wordsProseOnly = extractEditorialProseWords(false);
  const wordsAll = extractEditorialProseWords(true);
  assert.ok(
    wordsProseOnly.length >= 300,
    `Expected >= 300 editorial prose words, got ${wordsProseOnly.length}`,
  );
  assert.ok(wordsAll.length >= wordsProseOnly.length);

  let strongCount = 0;
  const strongValues = new Set<string>();
  const allUrls = new Set<string>();
  const allLinks: string[] = [];

  const checkSegments = (segments: EditorialSegment[]) => {
    for (const seg of segments) {
      if (seg.type === 'strong') {
        strongCount += 1;
        strongValues.add(seg.value.trim().toLowerCase());
      }
      if (seg.type === 'internal') {
        allLinks.push(seg.path);
        allUrls.add(seg.path);
      } else if (seg.type === 'external') {
        assert.ok(seg.href.startsWith('https://'));
        allLinks.push(seg.href);
        allUrls.add(seg.href);
      }
    }
  };

  assert.ok(!LOCK_HOME_SCREEN_PATTERN.test(EDITORIAL_CONTENT.heading));
  checkSegments(EDITORIAL_CONTENT.intro);

  assert.equal(EDITORIAL_CONTENT.pillars.length, 3);
  for (const pillar of EDITORIAL_CONTENT.pillars) {
    assert.ok(['download', 'shield', 'aperture'].includes(pillar.icon));
    assert.ok(!LOCK_HOME_SCREEN_PATTERN.test(pillar.heading));
    assert.ok(pillar.paragraphs.length >= 1);
    for (const paragraph of pillar.paragraphs) {
      checkSegments(paragraph);
      assert.ok(!LOCK_HOME_SCREEN_PATTERN.test(segmentsToPlainText(paragraph)));
    }
    assert.ok(pillar.actions.length >= 1);
    for (const action of pillar.actions) {
      assert.ok(!LOCK_HOME_SCREEN_PATTERN.test(action.label));
      if (action.type === 'internal') {
        assert.ok(action.path === '/desktop' || action.path === '/phone');
        allLinks.push(action.path);
        allUrls.add(action.path);
      } else {
        assert.ok(action.href.startsWith('https://'));
        allLinks.push(action.href);
        allUrls.add(action.href);
      }
    }
  }

  assert.ok(strongCount >= 1 && strongCount <= 6, `Expected <= 6 <strong> tags, got ${strongCount}`);
  assert.equal(strongValues.size, strongCount, 'Editorial <strong> highlights should not repeat');
  assert.equal(allLinks.length, allUrls.size, 'Editorial links must all be unique');
  assert.ok(allUrls.has('/desktop'));
  assert.ok(allUrls.has('/phone'));

  // FW-14 & VC-01/VC-02: Align About copy with shipped web vs. mobile features without bloat
  const fullEditorialText = wordsProseOnly.join(' ');
  assert.ok(!/\b4K monitors\b/i.test(fullEditorialText), 'Avoid overclaiming 4K monitors for all uploads');
  assert.ok(!/\bpersonal collections\b/i.test(fullEditorialText), 'Avoid claiming unshipped personal collections');
  assert.doesNotMatch(fullEditorialText, /\bfree forever\b/i, 'Avoid repetitive "free forever" phrasing');
  assert.ok(
    /Google on the web/i.test(fullEditorialText) && /Apple and Google in the iOS app/i.test(fullEditorialText),
    'Qualify Apple Sign-In as iOS app only and Google Sign-In on the web',
  );
});

test('getShareLinks and HOME_SHARE_LINKS sanitize URLs and generate unique HTTPS share intents', () => {
  assert.equal(HOME_SHARE_LINKS.length, 4);
  const homeIds = new Set(HOME_SHARE_LINKS.map((l) => l.id));
  const homeHrefs = new Set(HOME_SHARE_LINKS.map((l) => l.href));
  assert.equal(homeIds.size, 4);
  assert.equal(homeHrefs.size, 4);

  for (const badUrl of ['javascript:alert(1)', 'ftp://example.com/a', '   ', null as unknown as string]) {
    const unsafeLinks = getShareLinks(badUrl, '   ');
    for (const link of unsafeLinks) {
      assert.ok(link.href.startsWith('https://'));
      assert.ok(!link.href.toLowerCase().includes('javascript%3a'));
    }
    assert.ok(unsafeLinks[0].href.includes(encodeURIComponent(`${CANONICAL_ORIGIN}/`)));
  }

  const custom = getShareLinks('https://freewalls.vercel.app/wallpaper/abc?ref=1&2', 'Dawn & Mist');
  assert.ok(custom[0].href.includes(encodeURIComponent('Dawn & Mist')));
});

test('HeroMasthead and EditorialSection render clean flat typographic layout across edge inputs', () => {
  const heroInvalidOrientation = renderToStaticMarkup(
    createElement(HeroMasthead, {
      orientation: 'square' as 'all',
      selectedTag: '   ',
      authError: '',
    }),
  );
  assert.match(heroInvalidOrientation, /<h1[^>]*>Free full-resolution wallpapers<\/h1>/);
  assert.doesNotMatch(heroInvalidOrientation, /role="alert"/);

  const editorialMarkup = renderToStaticMarkup(
    createElement(EditorialSection, {
      onSelectOrientation: () => {},
      onCopySiteLink: () => {},
    }),
  );

  assert.ok(editorialMarkup.includes(EDITORIAL_CONTENT.heading));
  for (const pillar of EDITORIAL_CONTENT.pillars) {
    const escapedHeading = pillar.heading.replace(/&/g, '&amp;');
    assert.ok(editorialMarkup.includes(`>${escapedHeading}</h3>`));
  }
  assert.ok(editorialMarkup.includes('border-t'));
  assert.ok(editorialMarkup.includes('md:grid-cols-3'));
  assert.ok(editorialMarkup.includes('social-share'));
  assert.ok(editorialMarkup.includes('no-underline'));
  assert.ok(editorialMarkup.includes('href="/desktop"'));
  assert.ok(editorialMarkup.includes('href="/phone"'));
  assert.ok(editorialMarkup.includes('Copy link'));
  assert.ok(editorialMarkup.includes('aria-live="polite"'));
  assert.ok(!editorialMarkup.includes('rounded-2xl'));
  assert.ok(!editorialMarkup.includes('rounded-xl'));
  assert.ok(!editorialMarkup.includes('h-10 w-10'));
  assert.ok(!editorialMarkup.includes('h-9 w-9'));
  assert.ok(!editorialMarkup.includes('underline-offset-2'));
  assert.ok(!editorialMarkup.includes('Spread Free Walls'));
  assert.doesNotMatch(editorialMarkup, />0[123]</);
});

test('EditorialSection.tsx uses unboxed flat 3-column typographic layout with inline share and Copied state', () => {
  const editorialSource = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'components', 'EditorialSection.tsx'),
    'utf8',
  );

  assert.ok(!LOCK_HOME_SCREEN_PATTERN.test(editorialSource));
  assert.ok(editorialSource.includes('md:grid-cols-3'));
  assert.ok(editorialSource.includes('social-share'));
  assert.ok(editorialSource.includes('no-underline'));
  assert.ok(!editorialSource.includes('rounded-2xl'));
  assert.ok(!editorialSource.includes('rounded-xl'));
  assert.ok(!editorialSource.includes('h-10 w-10'));
  assert.ok(!editorialSource.includes('h-9 w-9'));
  assert.ok(!editorialSource.includes('indexBadge'));
  assert.ok(!editorialSource.includes("padStart(2, '0')"));
  assert.ok(!editorialSource.includes('underline-offset-2'));
  assert.ok(!editorialSource.includes('Spread Free Walls'));

  // Verify EditorialSection interactive Copied state and timer cleanup
  assert.ok(editorialSource.includes('Copied!'));
  assert.ok(editorialSource.includes('aria-live="polite"'));
  assert.ok(editorialSource.includes('clearTimeout('));
});

test('api/render.ts satisfies unboxed editorial SSR parity, NodeNext .js imports, and M-0004 safety', () => {
  const renderSource = fs.readFileSync(path.join(REPO_ROOT, 'api', 'render.ts'), 'utf8');

  assert.ok(!LOCK_HOME_SCREEN_PATTERN.test(renderSource));

  // Verify NodeNext .js specifiers on all relative imports in api/render.ts (M-0001)
  const relativeImports = Array.from(
    renderSource.matchAll(/from\s+['"](\.[^'"]+)['"]/g),
    (m) => m[1],
  );
  assert.ok(relativeImports.length >= 3);
  for (const spec of relativeImports) {
    assert.ok(spec.endsWith('.js'), `Relative import in api/render.ts missing .js: ${spec}`);
  }

  // Verify no double decodeURIComponent on searchParams in api/render.ts (M-0004)
  assert.ok(!renderSource.includes('decodeURIComponent('));
  assert.ok(renderSource.includes('normalizeSeoTagSlug('));
  assert.ok(renderSource.includes('buildWallpaperPageTitle('));
  assert.ok(renderSource.includes('buildWallpaperMetaDescription('));

  // Verify unboxed flat 3-column typographic SSR layout without elevated cards, index badges, or icon squares
  const editorialStart = renderSource.indexOf('function renderEditorialSegmentsHtml');
  const editorialEnd = renderSource.indexOf('function renderFooterHtml');
  assert.ok(editorialStart !== -1 && editorialEnd > editorialStart);
  const editorialSectionOnly = renderSource.slice(editorialStart, editorialEnd);

  assert.ok(editorialSectionOnly.includes('md:grid-cols-3'));
  assert.ok(editorialSectionOnly.includes('social-share'));
  assert.ok(editorialSectionOnly.includes('no-underline'));
  assert.ok(!editorialSectionOnly.includes('rounded-2xl'));
  assert.ok(!editorialSectionOnly.includes('indexBadge'));
  assert.ok(!editorialSectionOnly.includes("padStart(2, '0')"));
  assert.ok(!editorialSectionOnly.includes('h-10 w-10'));
  assert.ok(!editorialSectionOnly.includes('h-9 w-9'));
  assert.ok(!editorialSectionOnly.includes('underline-offset-2'));

  // Verify detail SSR removes Free forever eyebrow/copy and Desktop 4K Gallery overclaim (VC-02 / VC-07)
  const detailStart = renderSource.indexOf('function renderWallpaperSsrHtml');
  const detailEnd = renderSource.indexOf('function renderLegalSsrHtml');
  assert.ok(detailStart !== -1 && detailEnd > detailStart);
  const detailSectionOnly = renderSource.slice(detailStart, detailEnd);
  assert.ok(!detailSectionOnly.includes('· Free forever'));
  assert.ok(!detailSectionOnly.includes('free forever with zero watermarks'));
  assert.ok(!detailSectionOnly.includes('Desktop 4K Wallpaper Gallery'));
});
