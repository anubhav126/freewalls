import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { CameraDetailsFields, formatCameraSummary } from '../components/CameraDetailsFields';
import { EditorialSection } from '../components/EditorialSection';
import { FilterToolbar } from '../components/FilterToolbar';
import { Header } from '../components/Header';
import { HeroMasthead } from '../components/HeroMasthead';
import { LightboxOverlay } from '../components/LightboxOverlay';
import { UploadModal } from '../components/UploadModal';
import { WallpaperDetailModal } from '../components/WallpaperDetailModal';
import type { WallpaperFilterState, WallpaperItem } from '../types/wallpaper';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const noop = () => {};
const asyncNoop = async () => {};
const emptyRef = { current: null };

function readRepoFile(...segments: string[]): string {
  return fs.readFileSync(path.join(REPO_ROOT, ...segments), 'utf8');
}

function makeWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'vc10-wp-1',
    uploaderUid: 'uid-vc10',
    uploaderName: 'Ada Lovelace',
    uploaderPhotoUrl: '',
    title: 'Mountain Twilight',
    description: 'High-altitude dusk over granite ridges.',
    deviceType: 'camera',
    deviceModel: 'Sony ILCE-7RM5',
    shutterSpeed: '1/250s',
    iso: '200',
    aperture: 'f/4',
    focalLength: '35mm',
    captureSettings: '35mm · f/4 · 1/250s · ISO 200',
    tags: ['mountain', 'twilight'],
    imageUrl: 'https://photos.example.test/wallpapers/mountain.jpg',
    thumbnailUrl: 'https://photos.example.test/wallpapers/mountain-thumb.webp',
    previewUrl: 'https://photos.example.test/wallpapers/mountain-preview.webp',
    width: 3840,
    height: 2160,
    fileSizeBytes: 4_800_000,
    orientation: 'landscape',
    visibility: 'public',
    favoritesCount: 3,
    downloadsCount: 1,
    createdAtMs: 1_700_000_000_000,
    source: 'firestore',
    ...overrides,
  };
}

test('VC-03 & VC-08 Web and Mobile UploadModal strip AI telemetry clutter and modularize CameraDetailsFields', () => {
  const webUploadSource = readRepoFile('src', 'components', 'UploadModal.tsx');
  const mobileUploadSource = readRepoFile('mobile', 'src', 'components', 'UploadModal.tsx');

  for (const forbidden of [
    'Visual mood fallback',
    'Detected via AI vision',
    'AI vision',
    'EXIF fallback',
    'EXIF · Sign in for AI',
    'animate-pulse',
    'styles.sourceBadge',
    'styles.creditRow',
  ]) {
    assert.ok(!webUploadSource.includes(forbidden), `Web UploadModal still contains ${forbidden}`);
    assert.ok(!mobileUploadSource.includes(forbidden), `Mobile UploadModal still contains ${forbidden}`);
  }

  assert.ok(webUploadSource.includes("from './CameraDetailsFields'"));

  const collapsedMarkup = renderToStaticMarkup(
    createElement(CameraDetailsFields, {
      expanded: false,
      onToggleExpanded: noop,
      disabled: false,
      deviceType: 'camera',
      onChangeDeviceType: noop,
      deviceModel: 'Sony ILCE-7RM5',
      onChangeDeviceModel: noop,
      shutterSpeed: '1/250s',
      onChangeShutterSpeed: noop,
      iso: '200',
      onChangeIso: noop,
      aperture: 'f/4',
      onChangeAperture: noop,
      focalLength: '35mm',
      onChangeFocalLength: noop,
    }),
  );
  assert.ok(collapsedMarkup.includes('Sony ILCE-7RM5 · 35mm · f/4'));
  assert.ok(!collapsedMarkup.includes('id="upload-device-model"'));

  const expandedMarkup = renderToStaticMarkup(
    createElement(CameraDetailsFields, {
      expanded: true,
      onToggleExpanded: noop,
      disabled: true,
      deviceType: 'phone',
      onChangeDeviceType: noop,
      deviceModel: 'iPhone 16 Pro',
      onChangeDeviceModel: noop,
      shutterSpeed: '',
      onChangeShutterSpeed: noop,
      iso: '',
      onChangeIso: noop,
      aperture: '',
      onChangeAperture: noop,
      focalLength: '',
      onChangeFocalLength: noop,
    }),
  );
  assert.ok(expandedMarkup.includes('Phone Model'));
  assert.ok(!expandedMarkup.includes('Camera Model'));
  assert.ok(expandedMarkup.includes('disabled=""'));

  const cameraExpandedMarkup = renderToStaticMarkup(
    createElement(CameraDetailsFields, {
      expanded: true,
      onToggleExpanded: noop,
      disabled: false,
      deviceType: 'camera',
      onChangeDeviceType: noop,
      deviceModel: 'Nikon Z8',
      onChangeDeviceModel: noop,
      shutterSpeed: '1/500s',
      onChangeShutterSpeed: noop,
      iso: '64',
      onChangeIso: noop,
      aperture: 'f/2.8',
      onChangeAperture: noop,
      focalLength: '50mm',
      onChangeFocalLength: noop,
    }),
  );
  assert.ok(cameraExpandedMarkup.includes('Camera Model'));
  assert.ok(!cameraExpandedMarkup.includes('Phone Model'));
  assert.ok(!cameraExpandedMarkup.includes('disabled=""'));

  for (const id of [
    'upload-device-model',
    'upload-shutter',
    'upload-iso',
    'upload-aperture',
    'upload-focal',
  ]) {
    assert.ok(expandedMarkup.includes(`id="${id}"`), `Missing extracted field #${id}`);
  }
  assert.equal(
    formatCameraSummary({
      deviceModel: 'Sony ILCE-7RM5',
      focalLength: '35mm',
      aperture: 'f/4',
      shutterSpeed: '1/250s',
      iso: '200',
    }),
    'Sony ILCE-7RM5 · 35mm · f/4',
  );
  assert.equal(
    formatCameraSummary({
      deviceModel: ' ',
      focalLength: '\t',
      aperture: '',
      shutterSpeed: '',
      iso: '',
    }),
    'Not detected',
  );

  // UploadModal SSR renders cleanly when closed (null) and open
  assert.equal(
    renderToStaticMarkup(
      createElement(UploadModal, {
        open: false,
        user: null,
        authLoading: false,
        onClose: noop,
        onSignIn: asyncNoop,
        onUploadSuccess: asyncNoop,
      }),
    ),
    '',
  );
  const openUploadMarkup = renderToStaticMarkup(
    createElement(UploadModal, {
      open: true,
      user: null,
      authLoading: false,
      onClose: noop,
      onSignIn: asyncNoop,
      onUploadSuccess: asyncNoop,
    }),
  );
  assert.ok(openUploadMarkup.includes('Upload Wallpaper'));
  assert.doesNotMatch(openUploadMarkup, /Visual mood fallback|animate-pulse/i);
});

test('VC-04 FilterToolbar My Uploads uses inline summary and mobile SortFilterSheet uses unambiguous labels', () => {
  const filters: WallpaperFilterState = {
    searchQuery: '',
    deviceType: 'all',
    orientation: 'all',
    selectedTag: null,
    tab: 'uploads',
    sortBy: 'newest',
    colorTone: 'all',
  };

  const uploadsMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [],
      resultCount: 1,
      favoritesCount: 0,
      myUploads: [makeWallpaper()],
      isSignedIn: true,
      defaultSheetOpen: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );

  assert.match(uploadsMarkup, /data-testid="my-uploads-summary"/);
  assert.doesNotMatch(uploadsMarkup, />Published<\/p>/);
  assert.doesNotMatch(uploadsMarkup, />Primary gear:/);
  assert.ok(uploadsMarkup.includes('1 published'));
  assert.ok(uploadsMarkup.includes('3 favorites'));
  assert.ok(uploadsMarkup.includes('1 download'));
  assert.ok(uploadsMarkup.includes('Sony ILCE-7RM5'));

  // Empty myUploads omits summary
  const emptyUploadsMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [],
      resultCount: 0,
      favoritesCount: 0,
      myUploads: [],
      isSignedIn: true,
      defaultSheetOpen: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );
  assert.doesNotMatch(emptyUploadsMarkup, /data-testid="my-uploads-summary"/);

  // Boundary summary: processing/failed exclusion, NaN/negative clamping, 0/2 plural, empty model, 0-byte size
  const edgeUploadsMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [],
      resultCount: 3,
      favoritesCount: 0,
      myUploads: [
        makeWallpaper({
          id: 'p-1',
          status: 'processing',
          favoritesCount: Number.NaN,
          downloadsCount: -5,
          deviceModel: '   ',
          fileSizeBytes: 0,
        }),
        makeWallpaper({
          id: 'f-1',
          status: 'failed',
          favoritesCount: 0,
          downloadsCount: 0,
          deviceModel: '',
          fileSizeBytes: 0,
        }),
        makeWallpaper({
          id: 'pub-2',
          status: 'published',
          favoritesCount: 2,
          downloadsCount: 2,
          deviceModel: ' ',
          fileSizeBytes: 0,
        }),
      ],
      isSignedIn: true,
      defaultSheetOpen: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );
  assert.ok(edgeUploadsMarkup.includes('1 published · 2 favorites · 2 downloads'));
  assert.ok(!edgeUploadsMarkup.includes('shared'));

  const zeroCountersMarkup = renderToStaticMarkup(
    createElement(FilterToolbar, {
      filters,
      popularTags: [],
      resultCount: 1,
      favoritesCount: 0,
      myUploads: [
        makeWallpaper({
          status: 'processing',
          favoritesCount: 0,
          downloadsCount: 0,
          deviceModel: '',
          fileSizeBytes: 0,
        }),
      ],
      isSignedIn: true,
      defaultSheetOpen: false,
      onChangeFilters: noop,
      onClearFilters: noop,
    }),
  );
  assert.ok(zeroCountersMarkup.includes('0 published · 0 favorites · 0 downloads'));

  const sortFilterSource = readRepoFile('mobile', 'src', 'components', 'SortFilterSheet.tsx');
  assert.ok(sortFilterSource.includes('Captured with'));
  assert.ok(sortFilterSource.includes('Orientation'));
  assert.ok(sortFilterSource.includes("'Portrait'"));
  assert.ok(sortFilterSource.includes("'Landscape'"));
  assert.ok(!sortFilterSource.includes('Shot on'));
  assert.ok(!sortFilterSource.includes('Screen Ratio'));
});

test('VC-05, VC-06 & VC-08 Mobile Profile, SplashOverlay, and ExploreListHeader strip dev diagnostics and delay theater', () => {
  const profileSource = readRepoFile('mobile', 'src', 'components', 'ProfileView.tsx');
  for (const removed of [
    'Cloud Firestore',
    'Vercel Blob',
    'Account ID',
    'StatTile',
    'truncateUid',
    'Primary gear:',
    '>Synced<',
    'Share Free Walls',
  ]) {
    assert.ok(!profileSource.includes(removed), `ProfileView still contains ${removed}`);
  }
  assert.ok(profileSource.includes('formatProfileStatsSummary'));

  const splashSource = readRepoFile('mobile', 'src', 'components', 'SplashOverlay.tsx');
  for (const removed of [
    'FREE FOREVER',
    'ORIGINAL FULL QUALITY',
    'bracketScale',
    'bracketOpacity',
  ]) {
    assert.ok(!splashSource.includes(removed), `SplashOverlay still contains ${removed}`);
  }
  assert.ok(splashSource.includes('AccessibilityInfo.isReduceMotionEnabled'));

  const mobileAppSource = readRepoFile('mobile', 'App.tsx');
  assert.ok(!mobileAppSource.includes('Free forever · Original full quality'));
  assert.ok(mobileAppSource.includes("from './src/components/ExploreListHeader'"));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'mobile', 'src', 'components', 'ExploreListHeader.tsx')));
});

test('VC-07 & VC-08 Web/Mobile Detail Modals flatten EXIF chrome and modularize LightboxOverlay', () => {
  const webDetailSource = readRepoFile('src', 'components', 'WallpaperDetailModal.tsx');
  const lightboxSource = readRepoFile('src', 'components', 'LightboxOverlay.tsx');
  const mobileDetailSource = readRepoFile('mobile', 'src', 'components', 'WallpaperDetailModal.tsx');

  assert.ok(webDetailSource.includes("from './LightboxOverlay'"));
  assert.ok(webDetailSource.includes('downloadGenerationRef'));
  assert.ok(!webDetailSource.includes('wallpaper · {qualityTier} · Free forever'));
  assert.ok(!lightboxSource.includes('Click or scroll to zoom'));
  assert.ok(!mobileDetailSource.includes('FREE FOREVER'));
  assert.ok(!mobileDetailSource.includes('styles.exifBox'));

  const wallpaper = makeWallpaper();
  const detailMarkup = renderToStaticMarkup(
    createElement(WallpaperDetailModal, {
      wallpaper,
      isFavorited: false,
      canDelete: false,
      deleting: false,
      onClose: noop,
      onToggleFavorite: noop,
      onTrackDownload: noop,
      onSelectTag: noop,
      onDelete: noop,
    }),
  );
  assert.doesNotMatch(detailMarkup, /Free forever/i);
  assert.ok(detailMarkup.includes('1 full-res download'));
  assert.doesNotMatch(detailMarkup, /1 full-res downloads/);
  assert.ok(detailMarkup.includes('data-testid="exif-metadata-section"'));
  assert.doesNotMatch(
    detailMarkup,
    /<dl class="[^"]*bg-zinc-50\/90[^"]*rounded-xl[^"]*border/,
  );

  // LightboxOverlay renders nothing when closed and clean controls without hint clutter when open
  assert.equal(
    renderToStaticMarkup(
      createElement(LightboxOverlay, {
        open: false,
        wallpaperId: wallpaper.id,
        title: wallpaper.title,
        displaySrc: wallpaper.imageUrl,
        detailStatus: 'ready',
        qualityLabel: 'Full resolution',
        positionLabel: '1 / 1',
        hasPrev: false,
        hasNext: false,
        restoreFocusRef: emptyRef,
        onClose: noop,
        onRetry: noop,
        onImageLoad: noop,
        onImageError: noop,
      }),
    ),
    '',
  );

  const openLightboxMarkup = renderToStaticMarkup(
    createElement(LightboxOverlay, {
      open: true,
      wallpaperId: wallpaper.id,
      title: wallpaper.title,
      displaySrc: wallpaper.imageUrl,
      detailStatus: 'ready',
      qualityLabel: 'Full resolution',
      positionLabel: '1 / 3',
      hasPrev: true,
      hasNext: true,
      restoreFocusRef: emptyRef,
      onClose: noop,
      onPrev: noop,
      onNext: noop,
      onRetry: noop,
      onImageLoad: noop,
      onImageError: noop,
    }),
  );
  assert.ok(openLightboxMarkup.includes('aria-label="Zoom in"'));
  assert.ok(openLightboxMarkup.includes('data-testid="lightbox-position-indicator"'));
  assert.doesNotMatch(openLightboxMarkup, /Click or scroll to zoom/i);

  // LightboxOverlay fallback, loading, positionLabel=null, and hasPrev/hasNext=false boundary states
  const fallbackLightboxMarkup = renderToStaticMarkup(
    createElement(LightboxOverlay, {
      open: true,
      wallpaperId: wallpaper.id,
      title: wallpaper.title,
      displaySrc: wallpaper.thumbnailUrl || wallpaper.imageUrl,
      detailStatus: 'fallback',
      qualityLabel: 'Preview only',
      positionLabel: null,
      hasPrev: false,
      hasNext: false,
      restoreFocusRef: emptyRef,
      onClose: noop,
      onRetry: noop,
      onImageLoad: noop,
      onImageError: noop,
    }),
  );
  assert.ok(fallbackLightboxMarkup.includes('Preview only'));
  assert.ok(fallbackLightboxMarkup.includes('Retry preview'));
  assert.ok(!fallbackLightboxMarkup.includes('data-testid="lightbox-position-indicator"'));
  assert.ok(!fallbackLightboxMarkup.includes('aria-label="Previous wallpaper"'));
  assert.ok(!fallbackLightboxMarkup.includes('aria-label="Next wallpaper"'));

  const loadingLightboxMarkup = renderToStaticMarkup(
    createElement(LightboxOverlay, {
      open: true,
      wallpaperId: wallpaper.id,
      title: wallpaper.title,
      displaySrc: wallpaper.imageUrl,
      detailStatus: 'loading',
      qualityLabel: 'Loading image...',
      positionLabel: null,
      hasPrev: false,
      hasNext: false,
      restoreFocusRef: emptyRef,
      onClose: noop,
      onRetry: noop,
      onImageLoad: noop,
      onImageError: noop,
    }),
  );
  assert.ok(loadingLightboxMarkup.includes('Loading image...'));
  assert.ok(!loadingLightboxMarkup.includes('Retry preview'));
});

test('VC-09 & VC-10 Removed starter leftovers, clean package/server names, and clean light/dark shell', () => {
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'src', 'data', 'curatedWallpapers.ts')), false);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'public', 'assets', 'aistudio')), false);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'src', 'assets', 'images')), false);

  const pkg = JSON.parse(readRepoFile('package.json')) as { name: string };
  assert.equal(pkg.name, 'freewalls');

  const viteSource = readRepoFile('vite.config.ts');
  assert.ok(!viteSource.includes('copy-unbundled-src-assets'));

  const serverSource = readRepoFile('server.ts');
  const secSpecSource = readRepoFile('security_spec.md');
  assert.ok(!/\bAperture\b|aperture-wallpaper/.test(serverSource));
  assert.ok(!/\bAperture\b/.test(secSpecSource));
  assert.ok(serverSource.includes('Free Walls server'));

  // Built dist/ bundle must not carry pruned starter assets
  if (fs.existsSync(path.join(REPO_ROOT, 'dist'))) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'dist', 'src', 'assets')), false);
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'dist', 'assets', 'aistudio')), false);
  }

  // Light and Dark theme shell smoke checks
  for (const isDark of [false, true]) {
    const headerMarkup = renderToStaticMarkup(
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
        onSignOut: noop,
        onToggleTheme: noop,
      }),
    );
    assert.ok(headerMarkup.includes(isDark ? 'Switch to light mode' : 'Switch to dark mode'));
    assert.doesNotMatch(headerMarkup, /aistudio|src\/assets\/images/i);
  }

  const heroMarkup = renderToStaticMarkup(
    createElement(HeroMasthead, { orientation: 'all', selectedTag: null }),
  );
  const editorialMarkup = renderToStaticMarkup(
    createElement(EditorialSection, { onSelectOrientation: noop, onCopySiteLink: noop }),
  );
  assert.doesNotMatch(`${heroMarkup}${editorialMarkup}`, /aistudio|src\/assets\/images/i);
});
