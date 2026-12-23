import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DownloadVariantPanel } from '../components/DownloadVariantPanel';
import { WallpaperDetailModal } from '../components/WallpaperDetailModal';
import type { WallpaperItem } from '../types/wallpaper';
import {
  buildDownloadVariantOptions,
  estimateJpegCopyBytes,
  resolveNextDownloadVariant,
  type DownloadCropDetailsInput,
  type DownloadVariantKey,
} from './downloadDetails';

const heicFixture: WallpaperItem = {
  id: 'fw05-heic',
  uploaderUid: 'fixture',
  uploaderName: 'Fixture Photographer',
  uploaderPhotoUrl: '',
  title: 'Midnight Frame',
  description: '',
  deviceType: 'phone',
  deviceModel: 'Fixture Phone',
  shutterSpeed: '1/120',
  iso: '100',
  aperture: 'f/1.8',
  focalLength: '24mm',
  captureSettings: '',
  tags: [],
  imageUrl: 'https://photos.example.test/wallpapers/midnight.HEIC',
  width: 4284,
  height: 5712,
  fileSizeBytes: 2_700_000,
  orientation: 'portrait',
  visibility: 'public',
  favoritesCount: 12,
  downloadsCount: 7,
  createdAtMs: 0,
  source: 'curated',
};

const sampleCropPlan: DownloadCropDetailsInput = {
  presetId: 'phone-tall',
  presetLabel: '9:19.5',
  exportWidth: 2636,
  exportHeight: 5712,
  estimatedBytes: 3_100_000,
  isSmallSource: false,
  isDownscaledForMemory: false,
};

test('estimateJpegCopyBytes returns realistic bounded estimates and handles invalid inputs safely', () => {
  const heicEst = estimateJpegCopyBytes(4284, 5712, 2_700_000);
  assert.ok(Number.isInteger(heicEst));
  assert.ok(heicEst > 2_700_000 && heicEst < 15_000_000);

  const fhdEst = estimateJpegCopyBytes(1920, 1080);
  assert.ok(fhdEst > 100_000 && fhdEst < 2_000_000);

  const tinyEst = estimateJpegCopyBytes(1, 1);
  assert.equal(tinyEst, 1024);

  const hugeEst = estimateJpegCopyBytes(100_000, 100_000);
  assert.equal(hugeEst, 80 * 1024 * 1024);

  // Extreme originalBytes are clamped to physically plausible pixel bounds
  const tinyOrigClamped = estimateJpegCopyBytes(4284, 5712, 10);
  assert.ok(tinyOrigClamped >= Math.round(4284 * 5712 * 0.08));
  const hugeOrigClamped = estimateJpegCopyBytes(4284, 5712, 900_000_000);
  assert.ok(hugeOrigClamped <= Math.round(4284 * 5712 * 0.65));

  // Invalid dimensions without originalBytes return 0 safely (never NaN / Infinity)
  assert.equal(estimateJpegCopyBytes(0, 0), 0);
  assert.equal(estimateJpegCopyBytes(-100, 500), 0);
  assert.equal(estimateJpegCopyBytes(Number.NaN, 1080), 0);
  assert.equal(estimateJpegCopyBytes(1920, Number.POSITIVE_INFINITY), 0);
  assert.equal(
    estimateJpegCopyBytes(null as unknown as number, undefined as unknown as number),
    0,
  );

  // Invalid dimensions with valid originalBytes fall back to bounded estimate
  const fallbackFromBytes = estimateJpegCopyBytes(0, 0, 2_000_000);
  assert.ok(Number.isFinite(fallbackFromBytes) && fallbackFromBytes >= 2_000_000);
});

test('buildDownloadVariantOptions covers Original exact/unknown sizes and JPEG/Crop estimate vs exact labels', () => {
  const uncached = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cachedJpegBytes: null,
    cropPlan: sampleCropPlan,
    cachedCropBytes: null,
  });

  // Original
  assert.equal(uncached.original.available, true);
  assert.equal(uncached.original.format, 'HEIC');
  assert.equal(uncached.original.dimensions, '4284 × 5712');
  assert.equal(uncached.original.sizeText, '2.6 MB');
  assert.equal(uncached.original.rawBytes, 2_700_000);
  assert.equal(uncached.original.isEstimatedSize, false);
  assert.equal(uncached.original.sizePrecisionLabel, 'Exact size');
  assert.equal(uncached.original.buttonLabel, 'Download original · HEIC · 2.6 MB');
  assert.equal(uncached.original.compatibilityNote, 'HEIC original (Apple devices)');
  assert.equal(uncached.original.downloadHref, heicFixture.imageUrl);
  assert.equal(uncached.original.downloadFilename, 'midnight-frame-fixture-phone.heic');

  // Uncached JPEG must be marked estimated, never exact
  assert.equal(uncached.jpeg.available, true);
  assert.equal(uncached.jpeg.format, 'JPEG');
  assert.equal(uncached.jpeg.dimensions, '4284 × 5712');
  assert.equal(uncached.jpeg.isEstimatedSize, true);
  assert.equal(uncached.jpeg.sizePrecisionLabel, 'Est. size');
  assert.ok(uncached.jpeg.sizeText.startsWith('~'));
  assert.equal(uncached.jpeg.compatibilityNote, 'Universal JPEG · metadata stripped');
  assert.equal(uncached.jpeg.downloadHref, undefined);
  assert.equal(uncached.jpeg.downloadFilename, 'midnight-frame-fixture-phone.jpg');

  // Uncached Crop must be marked estimated, never exact
  assert.equal(uncached.crop.available, true);
  assert.equal(uncached.crop.tabLabel, 'Crop 9:19.5');
  assert.equal(uncached.crop.format, 'JPEG');
  assert.equal(uncached.crop.dimensions, '2636 × 5712');
  assert.equal(uncached.crop.isEstimatedSize, true);
  assert.equal(uncached.crop.sizePrecisionLabel, 'Est. size');
  assert.equal(uncached.crop.sizeText, '~3.0 MB');
  assert.match(uncached.crop.compatibilityNote ?? '', /Locked 9:19\.5 ratio/);
  assert.match(uncached.crop.compatibilityNote ?? '', /metadata stripped/);
  assert.equal(uncached.crop.downloadFilename, 'midnight-frame-fixture-phone-phone-tall.jpg');

  // Cached bytes switch JPEG and Crop from Est. size to Exact size without ~ prefix
  const cached = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cachedJpegBytes: 4_100_000,
    cropPlan: {
      ...sampleCropPlan,
      isSmallSource: true,
      isDownscaledForMemory: true,
    },
    cachedCropBytes: 2_850_000,
  });

  assert.equal(cached.jpeg.isEstimatedSize, false);
  assert.equal(cached.jpeg.sizePrecisionLabel, 'Exact size');
  assert.equal(cached.jpeg.sizeText, '3.9 MB');
  assert.equal(cached.jpeg.rawBytes, 4_100_000);

  assert.equal(cached.crop.isEstimatedSize, false);
  assert.equal(cached.crop.sizePrecisionLabel, 'Exact size');
  assert.equal(cached.crop.sizeText, '2.7 MB');
  assert.equal(cached.crop.rawBytes, 2_850_000);
  assert.match(cached.crop.compatibilityNote ?? '', /small source/i);
  assert.match(cached.crop.compatibilityNote ?? '', /device memory/i);

  // Zero or NaN cached bytes never get labeled exact
  const zeroCached = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cachedJpegBytes: 0,
    cropPlan: sampleCropPlan,
    cachedCropBytes: Number.NaN,
  });
  assert.equal(zeroCached.jpeg.isEstimatedSize, true);
  assert.equal(zeroCached.jpeg.sizePrecisionLabel, 'Est. size');
  assert.equal(zeroCached.crop.isEstimatedSize, true);
  assert.equal(zeroCached.crop.sizePrecisionLabel, 'Est. size');
});

test('buildDownloadVariantOptions handles malformed URLs, unknown dimensions/sizes, formats, and path-traversal crop IDs', () => {
  const malformed = buildDownloadVariantOptions({
    wallpaper: {
      imageUrl: 'not a url',
      width: 0,
      height: -1,
      fileSizeBytes: Number.NaN,
    },
    jpegConversionAvailable: false,
    cropPlan: null,
  });

  assert.equal(malformed.original.available, true);
  assert.equal(malformed.original.format, 'ORIGINAL');
  assert.equal(malformed.original.dimensions, 'Original');
  assert.equal(malformed.original.sizeText, '—');
  assert.equal(malformed.original.rawBytes, null);
  assert.equal(malformed.original.isEstimatedSize, false);
  assert.equal(malformed.original.sizePrecisionLabel, 'Size unknown');
  assert.equal(malformed.original.buttonLabel, 'Download original · ORIGINAL · —');
  assert.equal(malformed.jpeg.available, false);
  assert.equal(malformed.crop.available, false);

  // Dangerous javascript: or whitespace-only URLs are disabled safely
  const unsafe = buildDownloadVariantOptions({
    wallpaper: {
      imageUrl: 'javascript:alert(1)',
      width: 1920,
      height: 1080,
      fileSizeBytes: 500_000,
    },
  });
  assert.equal(unsafe.original.available, false);
  assert.equal(unsafe.original.downloadHref, undefined);

  const emptyUrl = buildDownloadVariantOptions({
    wallpaper: {
      imageUrl: '   ',
      width: Number.NaN,
      height: 1080,
      fileSizeBytes: 0,
    },
  });
  assert.equal(emptyUrl.original.available, false);
  assert.equal(emptyUrl.original.dimensions, 'Original');

  // Supports WebP, PNG, AVIF, and sanitizes preset IDs in crop filenames
  const webp = buildDownloadVariantOptions({
    wallpaper: {
      ...heicFixture,
      imageUrl: '/api/uploads/sample-photo.webp',
    },
    cropPlan: {
      presetId: '../../etc/passwd',
      presetLabel: '16:9',
      exportWidth: 3840,
      exportHeight: 2160,
      estimatedBytes: 1_900_000,
    },
  });
  assert.equal(webp.original.format, 'WebP');
  assert.equal(webp.original.compatibilityNote, null);
  assert.match(webp.original.downloadHref ?? '', /\?download=1&name=/);
  assert.ok(!webp.crop.downloadFilename.includes('..'));
  assert.ok(!webp.crop.downloadFilename.includes('/'));
  assert.ok(webp.crop.downloadFilename.endsWith('.jpg'));

  // Malformed crop dims mark crop unavailable
  const badCrop = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    cropPlan: {
      presetId: 'bad',
      presetLabel: '16:9',
      exportWidth: 0,
      exportHeight: Number.NaN,
      estimatedBytes: 1000,
    },
  });
  assert.equal(badCrop.crop.available, false);
  assert.ok(badCrop.crop.disabledReason);
});

test('resolveNextDownloadVariant navigates across available variants and skips disabled ones', () => {
  const allThree = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cropPlan: sampleCropPlan,
  });

  assert.equal(resolveNextDownloadVariant('original', 'next', allThree), 'jpeg');
  assert.equal(resolveNextDownloadVariant('jpeg', 'next', allThree), 'crop');
  assert.equal(resolveNextDownloadVariant('crop', 'next', allThree), 'original');
  assert.equal(resolveNextDownloadVariant('original', 'prev', allThree), 'crop');
  assert.equal(resolveNextDownloadVariant('crop', 'prev', allThree), 'jpeg');
  assert.equal(resolveNextDownloadVariant('jpeg', 'first', allThree), 'original');
  assert.equal(resolveNextDownloadVariant('original', 'last', allThree), 'crop');

  // JPEG disabled: Original <-> Crop skips JPEG
  const originalAndCrop = buildDownloadVariantOptions({
    wallpaper: { ...heicFixture, imageUrl: 'https://photos.example.test/photo.jpg' },
    jpegConversionAvailable: false,
    cropPlan: sampleCropPlan,
  });
  assert.equal(resolveNextDownloadVariant('original', 'next', originalAndCrop), 'crop');
  assert.equal(resolveNextDownloadVariant('crop', 'next', originalAndCrop), 'original');
  assert.equal(resolveNextDownloadVariant('original', 'prev', originalAndCrop), 'crop');
  assert.equal(resolveNextDownloadVariant('jpeg', 'next', originalAndCrop), 'original');
  assert.equal(resolveNextDownloadVariant('jpeg', 'prev', originalAndCrop), 'crop');

  // Only Original available
  const originalOnly = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: false,
    cropPlan: null,
  });
  assert.equal(resolveNextDownloadVariant('original', 'next', originalOnly), 'original');
  assert.equal(resolveNextDownloadVariant('original', 'prev', originalOnly), 'original');
});

test('DownloadVariantPanel SSR preserves FW-05 default Original layout without switcher or download-jpeg-copy', () => {
  const variants = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: false,
    cropPlan: null,
  });

  const html = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants,
      activeVariant: 'original',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: null,
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );

  // FW-05 core selectors and anchor attributes
  assert.match(html, /data-testid="download-dimensions"[^>]*>4284 × 5712<\/span>/);
  assert.match(
    html,
    /<a[^>]*data-testid="download-original"[^>]*>[\s\S]*Download original · HEIC · 2\.6 MB/,
  );
  assert.ok(html.includes(`href="${heicFixture.imageUrl}"`));
  assert.ok(html.includes('download="midnight-frame-fixture-phone.heic"'));
  assert.ok(!html.includes('data-testid="download-jpeg-copy"'));
  assert.ok(!html.includes('role="radiogroup"'));
  assert.ok(!html.includes('role="alert"'));

  // Explicit format, exact precision badge, Apple HEIC note, and 390x844 overflow guards
  assert.match(html, /data-testid="download-format-badge"[^>]*>HEIC<\/span>/);
  assert.match(html, /data-testid="download-size-precision"[^>]*>Exact size<\/span>/);
  assert.ok(html.includes('HEIC original (Apple devices)'));
  assert.ok(html.includes('min-w-0'));
  assert.ok(html.includes('truncate'));
});

test('DownloadVariantPanel SSR renders accessible multi-variant radiogroup, Est. vs Exact size badges, and button CTA for JPEG/Crop', () => {
  const variants = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cachedJpegBytes: null,
    cropPlan: sampleCropPlan,
    cachedCropBytes: null,
  });

  let selectCount = 0;
  let downloadCalls = 0;

  const jpegMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants,
      activeVariant: 'jpeg',
      onSelectVariant: () => {
        selectCount += 1;
      },
      downloading: false,
      downloadError: null,
      onDownloadVariant: () => {
        downloadCalls += 1;
      },
      onRetryDownload: () => {},
      isFavorited: true,
      onToggleFavorite: () => {},
    }),
  );

  // Switcher rendered with accessible radiogroup semantics and focus-visible rings
  assert.match(jpegMarkup, /role="radiogroup"[^>]*aria-label="Download variant"/);
  assert.match(
    jpegMarkup,
    /role="radio"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-variant-option="jpeg"/,
  );
  assert.match(
    jpegMarkup,
    /role="radio"[^>]*aria-checked="false"[^>]*tabindex="-1"[^>]*data-variant-option="original"/,
  );
  assert.match(
    jpegMarkup,
    /role="radio"[^>]*aria-checked="false"[^>]*tabindex="-1"[^>]*data-variant-option="crop"/,
  );
  assert.match(jpegMarkup, /focus-visible:ring-2/);

  // Primary CTA becomes <button> (not <a>) for synthesized JPEG variant, with Est. size badge
  assert.match(
    jpegMarkup,
    /<button[^>]*type="button"[^>]*data-testid="download-original"/,
  );
  assert.match(jpegMarkup, /data-testid="download-dimensions"[^>]*>4284 × 5712<\/span>/);
  assert.match(jpegMarkup, /data-testid="download-format-badge"[^>]*>JPEG<\/span>/);
  assert.match(jpegMarkup, /data-testid="download-size-precision"[^>]*>Est\. size<\/span>/);
  assert.ok(jpegMarkup.includes('Universal JPEG · metadata stripped'));
  assert.ok(jpegMarkup.includes('Download JPEG copy · ~'));

  // Rendering / switching variants does not trigger download
  assert.equal(selectCount, 0);
  assert.equal(downloadCalls, 0);

  // Crop variant updates dimensions, label, Est. size, and locked ratio note
  const cropMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants,
      activeVariant: 'crop',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: null,
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );
  assert.match(
    cropMarkup,
    /role="radio"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-variant-option="crop"/,
  );
  assert.match(cropMarkup, /data-testid="download-dimensions"[^>]*>2636 × 5712<\/span>/);
  assert.match(cropMarkup, /data-testid="download-size-precision"[^>]*>Est\. size<\/span>/);
  assert.ok(cropMarkup.includes('Download 9:19.5 crop · ~3.0 MB'));
  assert.ok(cropMarkup.includes('Locked 9:19.5 ratio · metadata stripped'));

  // Cached Crop bytes render Exact size without ~ prefix and surface small-source / memory notes
  const cachedVariants = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cachedJpegBytes: 4_100_000,
    cropPlan: {
      ...sampleCropPlan,
      isSmallSource: true,
      isDownscaledForMemory: true,
    },
    cachedCropBytes: 2_850_000,
  });
  const cachedCropMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants: cachedVariants,
      activeVariant: 'crop',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: null,
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );
  assert.match(cachedCropMarkup, /data-testid="download-size-precision"[^>]*>Exact size<\/span>/);
  assert.match(cachedCropMarkup, /data-testid="download-size-text"[^>]*>2\.7 MB<\/span>/);
  assert.ok(cachedCropMarkup.includes('small source (no upscale)'));
  assert.ok(cachedCropMarkup.includes('capped for device memory'));

  // Unknown dimensions & size render Size unknown cleanly
  const unknownOriginal = buildDownloadVariantOptions({
    wallpaper: {
      ...heicFixture,
      imageUrl: 'not a url',
      width: 0,
      height: -1,
      fileSizeBytes: Number.NaN,
    },
  });
  const unknownMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants: unknownOriginal,
      activeVariant: 'original',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: null,
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );
  assert.match(unknownMarkup, /data-testid="download-size-precision"[^>]*>Size unknown<\/span>/);
  assert.match(unknownMarkup, /data-testid="download-dimensions"[^>]*>Original<\/span>/);
  assert.ok(unknownMarkup.includes('Download original · ORIGINAL · —'));

  // Stale unavailable activeVariant falls back safely to Original link
  const originalOnly = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: false,
    cropPlan: null,
  });
  const staleFallbackMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants: originalOnly,
      activeVariant: 'crop',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: null,
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );
  assert.match(staleFallbackMarkup, /<a[^>]*data-testid="download-original"/);
  assert.match(staleFallbackMarkup, /data-testid="download-dimensions"[^>]*>4284 × 5712<\/span>/);
});

test('DownloadVariantPanel SSR renders durable inline error alert with Retry download and suppresses blank alerts', () => {
  const variants = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cropPlan: sampleCropPlan,
  });

  const errorMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants,
      activeVariant: 'crop',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: 'Crop export failed due to browser memory limit.',
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );

  assert.match(errorMarkup, /role="alert"/);
  assert.ok(errorMarkup.includes('Crop export failed due to browser memory limit.'));
  assert.match(errorMarkup, /<button[^>]*>Retry download<\/button>/);

  // Whitespace-only error message does not render an empty alert banner
  const whitespaceErrorMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants,
      activeVariant: 'crop',
      onSelectVariant: () => {},
      downloading: false,
      downloadError: '   ',
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );
  assert.ok(!whitespaceErrorMarkup.includes('role="alert"'));

  // Downloading state disables primary CTA and shows progress label
  const loadingMarkup = renderToStaticMarkup(
    createElement(DownloadVariantPanel, {
      wallpaper: heicFixture,
      variants,
      activeVariant: 'jpeg',
      onSelectVariant: () => {},
      downloading: true,
      downloadError: null,
      onDownloadVariant: () => {},
      onRetryDownload: () => {},
      isFavorited: false,
      onToggleFavorite: () => {},
    }),
  );
  assert.match(loadingMarkup, /<button[^>]*data-testid="download-original"[^>]*disabled/);
  assert.ok(loadingMarkup.includes('Preparing download…'));
});

test('single-count-per-download guard records 0 counts on variant switches/failures and 1 count on successful retry', async () => {
  const variants = buildDownloadVariantOptions({
    wallpaper: heicFixture,
    jpegConversionAvailable: true,
    cropPlan: sampleCropPlan,
  });

  let activeVariant: DownloadVariantKey = 'original';
  let downloading = false;
  let downloadError: string | null = null;
  let trackedCounts = 0;
  let exportAttempt = 0;

  const selectVariant = (next: DownloadVariantKey) => {
    if (variants[next]?.available) {
      activeVariant = next;
    }
  };

  const executeVariantDownload = async (variant: DownloadVariantKey) => {
    if (downloading || !variants[variant]?.available) return;
    downloading = true;
    downloadError = null;
    exportAttempt += 1;

    try {
      await Promise.resolve();
      if (exportAttempt === 1) {
        throw new Error('Simulated canvas export failure');
      }
      trackedCounts += 1;
    } catch (err) {
      downloadError = err instanceof Error ? err.message : 'Download failed';
    } finally {
      downloading = false;
    }
  };

  // Switching variants (click or keyboard) records 0 downloads
  selectVariant(resolveNextDownloadVariant(activeVariant, 'next', variants));
  assert.equal(activeVariant, 'jpeg');
  selectVariant(resolveNextDownloadVariant(activeVariant, 'next', variants));
  assert.equal(activeVariant, 'crop');
  assert.equal(trackedCounts, 0);

  // First export fails: sets inline error and records 0 counts
  await executeVariantDownload(activeVariant);
  assert.equal(downloadError, 'Simulated canvas export failure');
  assert.equal(trackedCounts, 0);

  // Concurrent double-invocation while downloading is ignored; retry succeeds once -> 1 count
  const retryPromise = executeVariantDownload(activeVariant);
  await executeVariantDownload(activeVariant);
  await retryPromise;

  assert.equal(downloadError, null);
  assert.equal(exportAttempt, 2);
  assert.equal(trackedCounts, 1);
});

test('WallpaperDetailModal SSR integrates CropExportPanel (Original default) and DownloadVariantPanel cleanly', () => {
  let trackCount = 0;
  const html = renderToStaticMarkup(
    createElement(WallpaperDetailModal, {
      wallpaper: heicFixture,
      isFavorited: false,
      canDelete: false,
      deleting: false,
      onClose: () => {},
      onToggleFavorite: () => {},
      onTrackDownload: () => {
        trackCount += 1;
      },
      onSelectTag: () => {},
      onDelete: () => {},
    }),
  );

  // R5 opt-in crop panel defaults to Original (uncropped) with all 4 presets present
  assert.match(html, /data-testid="crop-export-panel"/);
  assert.match(html, /data-testid="crop-preset-original"[^>]*aria-pressed="true"/);
  for (const preset of ['9:19.5', '16:9', '16:10', '21:9']) {
    assert.ok(html.includes(preset), `Expected preset ${preset} in detail modal`);
  }

  // R3 variant details coexist with FW-05 sticky footer and produce 0 download counts on render
  assert.match(html, /data-testid="download-info"[^>]*class="[^"]*sticky[^"]*bottom-0/);
  assert.match(html, /data-testid="download-dimensions"[^>]*>4284 × 5712<\/span>/);
  assert.match(html, /data-testid="download-size-precision"[^>]*>Exact size<\/span>/);
  assert.equal(trackCount, 0);
});
