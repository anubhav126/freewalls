import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from 'firebase/auth';
import { Header } from '../components/Header';
import { HeroMasthead } from '../components/HeroMasthead';
import { getGallerySeoCopy } from '../data/seoContent';

const noop = () => {};

test('FW-07 HeroMasthead renders slim default Explore copy without buzzwords, KPI, or auth/theme controls', () => {
  const emptyTagVariants: Array<string | null | undefined> = [null, undefined, '', '   '];

  for (const selectedTag of emptyTagVariants) {
    const markup = renderToStaticMarkup(
      createElement(HeroMasthead, {
        orientation: 'all',
        selectedTag,
        totalCount: 42,
        isDark: false,
        authLoading: false,
        authError: null,
        onSignIn: noop,
        onSignOut: noop,
        onToggleTheme: noop,
      }),
    );

    assert.doesNotMatch(markup, /Community wallpaper archive/i);
    assert.doesNotMatch(markup, /Zero watermarks · Original quality/i);
    assert.doesNotMatch(markup, /<h1[^>]*class="[^"]*\bcapitalize\b/);
    assert.match(markup, /<h1[^>]*>Free full-resolution wallpapers<\/h1>/);
    assert.match(markup, /<p[^>]*>Download original photos without watermarks\.<\/p>/);
    assert.doesNotMatch(markup, /42 full-res/);
    assert.doesNotMatch(markup, /Switch to (dark|light) mode/);
    assert.doesNotMatch(markup, /Sign in with Google/);
    assert.match(markup, /pt-3 pb-3 sm:pt-5 sm:pb-4/);
    assert.doesNotMatch(markup, /role="alert"/);
  }
});

test('FW-07 HeroMasthead preserves SEO copy for orientation and tag routes and handles authError boundaries', () => {
  const desktopMarkup = renderToStaticMarkup(
    createElement(HeroMasthead, {
      orientation: 'landscape',
      selectedTag: null,
    }),
  );
  const desktopSeo = getGallerySeoCopy({ orientation: 'landscape', selectedTag: null });
  assert.ok(desktopMarkup.includes(desktopSeo.heading));
  assert.ok(desktopMarkup.includes(desktopSeo.subheading));
  assert.doesNotMatch(desktopMarkup, /<h1[^>]*class="[^"]*\bcapitalize\b/);

  const tagMarkup = renderToStaticMarkup(
    createElement(HeroMasthead, {
      orientation: 'all',
      selectedTag: 'mountain-sunset',
    }),
  );
  const tagSeo = getGallerySeoCopy({ orientation: 'all', selectedTag: 'mountain-sunset' });
  assert.ok(tagMarkup.includes(tagSeo.heading));
  assert.ok(tagMarkup.includes(tagSeo.subheading));

  const alertMarkup = renderToStaticMarkup(
    createElement(HeroMasthead, {
      authError: 'Popup blocked by browser',
    }),
  );
  assert.match(alertMarkup, /role="alert"[^>]*>Popup blocked by browser<\/p>/);

  const blankAlertMarkup = renderToStaticMarkup(
    createElement(HeroMasthead, {
      authError: '   ',
    }),
  );
  assert.doesNotMatch(blankAlertMarkup, /role="alert"/);
});

test('FW-07 Header keeps primary nav reachable on mobile and groups theme and sign-in controls', () => {
  const lightSignedOutMarkup = renderToStaticMarkup(
    createElement(Header, {
      activeTab: 'explore',
      activeOrientation: 'all',
      isSignedIn: false,
      user: null,
      authLoading: false,
      isDark: false,
      onSelectExplore: noop,
      onSelectOrientation: noop,
      onSelectFavorites: noop,
      onSelectUploads: noop,
      onOpenUpload: noop,
      onSignIn: noop,
      onSignOut: noop,
      onToggleTheme: noop,
    }),
  );

  // Header uses min-h-16 + flex-wrap rather than rigid h-16
  assert.match(lightSignedOutMarkup, /<header[^>]*class="[^"]*(?:^|\s)min-h-16(?:\s|")/);
  assert.doesNotMatch(lightSignedOutMarkup, /<header[^>]*class="[^"]*(?:^|\s)h-16(?:\s|")/);
  assert.match(lightSignedOutMarkup, /\bflex-wrap\b/);

  // Primary nav is not hidden behind hidden md:flex
  const navMatch = lightSignedOutMarkup.match(/<nav[^>]*aria-label="Primary"[^>]*>[\s\S]*?<\/nav>/);
  assert.ok(navMatch, 'Primary nav should be rendered');
  const navMarkup = navMatch[0];
  assert.doesNotMatch(navMarkup, /<nav[^>]*class="[^"]*\bhidden\b/);
  assert.match(navMarkup, /href="\/"[^>]*>Explore<\/a>/);
  assert.match(navMarkup, /href="\/desktop"[^>]*>Desktop<\/a>/);
  assert.match(navMarkup, /href="\/phone"[^>]*>Phone<\/a>/);
  assert.match(navMarkup, />Favorites<\/button>/);
  assert.doesNotMatch(navMarkup, />My Uploads<\/button>/);
  assert.match(navMarkup, /\bmin-h-\[44px\]/);

  // Theme toggle and Google Sign-in live in Header with >= 44px touch targets
  assert.match(
    lightSignedOutMarkup,
    /aria-label="Switch to dark mode"[^>]*class="[^"]*\bmin-h-\[44px\][^"]*\bmin-w-\[44px\]/,
  );
  assert.match(lightSignedOutMarkup, /Sign in with Google/);
  assert.match(lightSignedOutMarkup, /Upload Photo/);

  const loadingMarkup = renderToStaticMarkup(
    createElement(Header, {
      activeTab: 'explore',
      activeOrientation: 'landscape',
      isSignedIn: false,
      authLoading: true,
      isDark: true,
      onSelectExplore: noop,
      onSelectOrientation: noop,
      onSelectFavorites: noop,
      onSelectUploads: noop,
      onOpenUpload: noop,
      onSignIn: noop,
      onToggleTheme: noop,
    }),
  );
  assert.match(loadingMarkup, /aria-label="Switch to light mode"/);
  assert.doesNotMatch(loadingMarkup, /aria-label="Switch to light mode"[^>]*aria-pressed=/);
  assert.match(loadingMarkup, /Signing in\.\.\./);
});

test('FW-07 Header renders compact user profile, Sign out, and My Uploads when signed in', () => {
  const userWithBlankName = {
    uid: 'user-1',
    displayName: '   ',
    photoURL: null,
  } as unknown as User;

  const signedInMarkup = renderToStaticMarkup(
    createElement(Header, {
      activeTab: 'uploads',
      activeOrientation: 'all',
      isSignedIn: true,
      user: userWithBlankName,
      isDark: false,
      onSelectExplore: noop,
      onSelectOrientation: noop,
      onSelectFavorites: noop,
      onSelectUploads: noop,
      onOpenUpload: noop,
      onSignOut: noop,
      onToggleTheme: noop,
    }),
  );

  assert.match(signedInMarkup, />My Uploads<\/button>/);
  assert.match(signedInMarkup, />Photographer<\/span>/);
  assert.match(signedInMarkup, /aria-label="Sign out"[^>]*class="[^"]*\bmin-h-\[44px\]/);
  assert.doesNotMatch(signedInMarkup, /Sign in with Google/);
});
