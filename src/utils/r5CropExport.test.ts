import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CropExportPanel } from '../components/CropExportPanel';
import {
  CROP_PRESETS,
  CROP_PRESET_DEFINITIONS,
  MAX_EXPORT_EDGE,
  MAX_EXPORT_PIXELS,
  buildCropExportFilename,
  computeLockedCropPlan,
  exportCroppedWallpaper,
  getOrderedCropPresets,
  resolveOrientationAdjustedDimensions,
  type CropPresetId,
} from './cropExport';

interface MockAnchor {
  href: string;
  download: string;
  parentNode: { removeChild: (node: MockAnchor) => void } | null;
  clickCount: number;
  click: () => void;
}

interface MockCanvas {
  width: number;
  height: number;
  getContext: (type: string) => MockCanvasContext | null;
  toBlob?: (cb: (blob: Blob | null) => void, mime?: string, quality?: number) => void;
}

interface MockCanvasContext {
  drawImageCalls: unknown[][];
  saveCalls: number;
  restoreCalls: number;
  translateCalls: Array<[number, number]>;
  rotateCalls: number[];
  drawImage: (...args: unknown[]) => void;
  save?: () => void;
  restore?: () => void;
  translate?: (x: number, y: number) => void;
  rotate?: (angle: number) => void;
}

function withMockBrowserEnv<T>(
  options: {
    fetchImpl?: typeof globalThis.fetch;
    createImageBitmapImpl?: (
      blob: Blob,
      opts?: { imageOrientation?: string },
    ) => Promise<{ width: number; height: number; close: () => void }>;
    omitCreateImageBitmap?: boolean;
    imageImpl?: typeof globalThis.Image;
    omitDocument?: boolean;
    omitCanvasContext?: boolean;
    nullCanvasElement?: boolean;
    nullToBlob?: boolean;
    toBlobResultSize?: number;
    omitToBlob?: boolean;
  },
  run: (state: {
    anchors: MockAnchor[];
    canvases: MockCanvas[];
    contexts: MockCanvasContext[];
    toBlobCalls: Array<{ mime?: string; quality?: number }>;
    bitmapCalls: Array<{ blob: Blob; opts?: { imageOrientation?: string } }>;
    closedBitmaps: number;
    createdObjectUrls: string[];
    revokedObjectUrls: string[];
    scheduledRevokeTimers: Array<{ delay: number; callback: () => void }>;
  }) => Promise<T>,
): Promise<T> {
  const globals = globalThis as unknown as {
    document?: unknown;
    fetch?: typeof globalThis.fetch;
    createImageBitmap?: unknown;
    Image?: typeof globalThis.Image;
    setTimeout: typeof globalThis.setTimeout;
    clearTimeout: typeof globalThis.clearTimeout;
  };
  const urlObj = URL as unknown as {
    createObjectURL?: (obj: Blob | MediaSource) => string;
    revokeObjectURL?: (url: string) => void;
  };

  const prevDocument = globals.document;
  const prevFetch = globals.fetch;
  const prevCreateImageBitmap = globals.createImageBitmap;
  const prevImage = globals.Image;
  const prevSetTimeout = globals.setTimeout;
  const prevClearTimeout = globals.clearTimeout;
  const prevCreateObjectURL = urlObj.createObjectURL;
  const prevRevokeObjectURL = urlObj.revokeObjectURL;

  const state = {
    anchors: [] as MockAnchor[],
    canvases: [] as MockCanvas[],
    contexts: [] as MockCanvasContext[],
    toBlobCalls: [] as Array<{ mime?: string; quality?: number }>,
    bitmapCalls: [] as Array<{ blob: Blob; opts?: { imageOrientation?: string } }>,
    closedBitmaps: 0,
    createdObjectUrls: [] as string[],
    revokedObjectUrls: [] as string[],
    scheduledRevokeTimers: [] as Array<{ id: number; delay: number; callback: () => void }>,
  };

  let nextTimerId = 1;
  let nextBlobId = 1;

  const body = {
    appendChild: (node: MockAnchor) => {
      node.parentNode = body;
    },
    removeChild: (node: MockAnchor) => {
      node.parentNode = null;
    },
  };

  if (options.omitDocument) {
    delete globals.document;
  } else {
    globals.document = {
      body,
      createElement: (tag: string) => {
        if (tag === 'a') {
          const anchor: MockAnchor = {
            href: '',
            download: '',
            parentNode: null,
            clickCount: 0,
            click: () => {
              anchor.clickCount += 1;
            },
          };
          state.anchors.push(anchor);
          return anchor;
        }
        if (tag === 'canvas') {
          if (options.nullCanvasElement) {
            return null;
          }
          const ctx: MockCanvasContext = {
            drawImageCalls: [],
            saveCalls: 0,
            restoreCalls: 0,
            translateCalls: [],
            rotateCalls: [],
            drawImage: (...args: unknown[]) => {
              ctx.drawImageCalls.push(args);
            },
            save: () => {
              ctx.saveCalls += 1;
            },
            restore: () => {
              ctx.restoreCalls += 1;
            },
            translate: (x: number, y: number) => {
              ctx.translateCalls.push([x, y]);
            },
            rotate: (angle: number) => {
              ctx.rotateCalls.push(angle);
            },
          };
          state.contexts.push(ctx);
          const canvas: MockCanvas = {
            width: 0,
            height: 0,
            getContext: () => (options.omitCanvasContext ? null : ctx),
            ...(options.omitToBlob
              ? {}
              : {
                  toBlob: (cb, mime, quality) => {
                    state.toBlobCalls.push({ mime, quality });
                    if (options.nullToBlob) {
                      cb(null);
                      return;
                    }
                    const payload = new Uint8Array(options.toBlobResultSize ?? 12345);
                    cb(new Blob([payload], { type: mime ?? 'image/jpeg' }));
                  },
                }),
          };
          state.canvases.push(canvas);
          return canvas;
        }
        return {};
      },
    };
  }

  if (options.fetchImpl) {
    globals.fetch = options.fetchImpl;
  }

  if (options.omitCreateImageBitmap) {
    delete globals.createImageBitmap;
  } else if (options.createImageBitmapImpl) {
    globals.createImageBitmap = async (
      blob: Blob,
      opts?: { imageOrientation?: string },
    ) => {
      state.bitmapCalls.push({ blob, opts });
      const raw = await options.createImageBitmapImpl!(blob, opts);
      return {
        ...raw,
        close: () => {
          state.closedBitmaps += 1;
          raw.close();
        },
      };
    };
  }

  if (options.imageImpl) {
    globals.Image = options.imageImpl;
  }

  urlObj.createObjectURL = () => {
    const url = `blob:https://freewalls.app/r5-crop-${nextBlobId++}`;
    state.createdObjectUrls.push(url);
    return url;
  };
  urlObj.revokeObjectURL = (url: string) => {
    state.revokedObjectUrls.push(url);
  };

  globals.setTimeout = ((cb: (...args: unknown[]) => void, delay?: number) => {
    const ms = typeof delay === 'number' ? delay : 0;
    const id = nextTimerId++;
    if (ms >= 10_000) {
      state.scheduledRevokeTimers.push({ id, delay: ms, callback: () => cb() });
    }
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof globalThis.setTimeout;

  globals.clearTimeout = ((timerId?: ReturnType<typeof setTimeout>) => {
    const numericId = Number(timerId);
    const idx = state.scheduledRevokeTimers.findIndex((t) => t.id === numericId);
    if (idx !== -1) state.scheduledRevokeTimers.splice(idx, 1);
  }) as typeof globalThis.clearTimeout;

  return run(state).finally(() => {
    if (prevDocument === undefined) delete globals.document;
    else globals.document = prevDocument;

    globals.fetch = prevFetch;

    if (prevCreateImageBitmap === undefined) delete globals.createImageBitmap;
    else globals.createImageBitmap = prevCreateImageBitmap;

    if (prevImage === undefined) delete globals.Image;
    else globals.Image = prevImage;

    globals.setTimeout = prevSetTimeout;
    globals.clearTimeout = prevClearTimeout;
    urlObj.createObjectURL = prevCreateObjectURL;
    urlObj.revokeObjectURL = prevRevokeObjectURL;
  });
}

test('R5 preset definitions and getOrderedCropPresets match exact ratios and orientation priority', () => {
  assert.deepEqual(CROP_PRESETS, ['9:19.5', '16:9', '16:10', '21:9']);
  assert.equal(CROP_PRESET_DEFINITIONS['9:19.5'].orientation, 'portrait');
  assert.equal(CROP_PRESET_DEFINITIONS['9:19.5'].targetAspect, 9 / 19.5);
  assert.equal(CROP_PRESET_DEFINITIONS['16:9'].orientation, 'landscape');
  assert.equal(CROP_PRESET_DEFINITIONS['16:9'].targetAspect, 16 / 9);
  assert.equal(CROP_PRESET_DEFINITIONS['16:10'].orientation, 'landscape');
  assert.equal(CROP_PRESET_DEFINITIONS['16:10'].targetAspect, 16 / 10);
  assert.equal(CROP_PRESET_DEFINITIONS['21:9'].orientation, 'landscape');
  assert.equal(CROP_PRESET_DEFINITIONS['21:9'].targetAspect, 21 / 9);

  const portraitOrder = getOrderedCropPresets('portrait');
  assert.deepEqual(
    portraitOrder.map((p) => p.id),
    ['9:19.5', '16:9', '16:10', '21:9'],
  );
  assert.deepEqual(
    portraitOrder.map((p) => p.isOrientationMatch),
    [true, false, false, false],
  );

  const landscapeOrder = getOrderedCropPresets('LANDSCAPE');
  assert.deepEqual(
    landscapeOrder.map((p) => p.id),
    ['16:9', '16:10', '21:9', '9:19.5'],
  );
  assert.deepEqual(
    landscapeOrder.map((p) => p.isOrientationMatch),
    [true, true, true, false],
  );

  for (const neutral of ['square', '', undefined, 'unknown']) {
    const ordered = getOrderedCropPresets(neutral);
    assert.deepEqual(
      ordered.map((p) => p.id),
      ['9:19.5', '16:9', '16:10', '21:9'],
    );
    assert.ok(ordered.every((p) => p.isOrientationMatch === false));
  }
});

test('R5 resolveOrientationAdjustedDimensions swaps rotated dimensions and rejects invalid values', () => {
  assert.deepEqual(resolveOrientationAdjustedDimensions(4032, 3024, 'portrait'), {
    width: 3024,
    height: 4032,
  });
  assert.deepEqual(resolveOrientationAdjustedDimensions(3024, 4032, '  PORTRAIT '), {
    width: 3024,
    height: 4032,
  });
  assert.deepEqual(resolveOrientationAdjustedDimensions(3024, 4032, 'landscape'), {
    width: 4032,
    height: 3024,
  });
  assert.deepEqual(resolveOrientationAdjustedDimensions(4032, 3024, 'landscape'), {
    width: 4032,
    height: 3024,
  });
  assert.deepEqual(resolveOrientationAdjustedDimensions(2000, 2000, 'square'), {
    width: 2000,
    height: 2000,
  });

  assert.equal(resolveOrientationAdjustedDimensions(0, 1000, 'portrait'), null);
  assert.equal(resolveOrientationAdjustedDimensions(1000, 0, 'landscape'), null);
  assert.equal(resolveOrientationAdjustedDimensions(-500, 1000), null);
  assert.equal(resolveOrientationAdjustedDimensions(0.2, 1000), null);
  assert.equal(resolveOrientationAdjustedDimensions(Number.NaN, 1000), null);
  assert.equal(resolveOrientationAdjustedDimensions(1000, Number.POSITIVE_INFINITY), null);
  assert.equal(
    resolveOrientationAdjustedDimensions(undefined as unknown as number, 1000),
    null,
  );
});

test('R5 computeLockedCropPlan handles all 4 presets across portrait, landscape, rotated, and square sources', () => {
  const cases: Array<{
    label: string;
    sourceWidth: number;
    sourceHeight: number;
    orientation?: string;
    expectedW: number;
    expectedH: number;
    matchingPresets: CropPresetId[];
  }> = [
    {
      label: 'portrait',
      sourceWidth: 3024,
      sourceHeight: 4032,
      orientation: 'portrait',
      expectedW: 3024,
      expectedH: 4032,
      matchingPresets: ['9:19.5'],
    },
    {
      label: 'rotated portrait',
      sourceWidth: 4032,
      sourceHeight: 3024,
      orientation: 'portrait',
      expectedW: 3024,
      expectedH: 4032,
      matchingPresets: ['9:19.5'],
    },
    {
      label: 'landscape',
      sourceWidth: 4032,
      sourceHeight: 3024,
      orientation: 'landscape',
      expectedW: 4032,
      expectedH: 3024,
      matchingPresets: ['16:9', '16:10', '21:9'],
    },
    {
      label: 'rotated landscape',
      sourceWidth: 3024,
      sourceHeight: 4032,
      orientation: 'landscape',
      expectedW: 4032,
      expectedH: 3024,
      matchingPresets: ['16:9', '16:10', '21:9'],
    },
    {
      label: 'square',
      sourceWidth: 2000,
      sourceHeight: 2000,
      orientation: 'square',
      expectedW: 2000,
      expectedH: 2000,
      matchingPresets: [],
    },
  ];

  for (const c of cases) {
    for (const presetId of CROP_PRESETS) {
      const plan = computeLockedCropPlan({
        sourceWidth: c.sourceWidth,
        sourceHeight: c.sourceHeight,
        orientation: c.orientation,
        presetId,
      });
      assert.ok(plan, `Expected valid plan for ${c.label} ${presetId}`);
      assert.equal(plan.sourceWidth, c.expectedW);
      assert.equal(plan.sourceHeight, c.expectedH);
      assert.ok(plan.cropRect.sx >= 0);
      assert.ok(plan.cropRect.sy >= 0);
      assert.ok(plan.cropRect.sx + plan.cropRect.sw <= plan.sourceWidth);
      assert.ok(plan.cropRect.sy + plan.cropRect.sh <= plan.sourceHeight);
      assert.equal(
        plan.isOrientationMatch,
        c.matchingPresets.includes(presetId),
        `${c.label} ${presetId} orientation match`,
      );
      const actualAspect = plan.exportWidth / plan.exportHeight;
      assert.ok(
        Math.abs(actualAspect - plan.preset.targetAspect) < 0.005,
        `${c.label} ${presetId} aspect drift ${actualAspect} vs ${plan.preset.targetAspect}`,
      );
      assert.equal(plan.isEstimate, true);
      assert.equal(
        plan.estimatedBytes,
        Math.max(8_192, Math.round(plan.exportWidth * plan.exportHeight * 0.42)),
      );
    }
  }
});

test('R5 computeLockedCropPlan rejects invalid inputs, enforces bounds, never upscales small sources, and caps huge sources', () => {
  assert.equal(
    computeLockedCropPlan({ sourceWidth: 0, sourceHeight: 1000, presetId: '16:9' }),
    null,
  );
  assert.equal(
    computeLockedCropPlan({ sourceWidth: 1000, sourceHeight: -10, presetId: '16:9' }),
    null,
  );
  assert.equal(
    computeLockedCropPlan({ sourceWidth: 1920, sourceHeight: 1080, presetId: '4:3' }),
    null,
  );
  assert.equal(
    computeLockedCropPlan({ sourceWidth: 1920, sourceHeight: 1080, presetId: 'constructor' }),
    null,
  );

  // Small source: never upscaled above (sw, sh), sets isSmallSource = true
  const smallPlan = computeLockedCropPlan({
    sourceWidth: 800,
    sourceHeight: 600,
    orientation: 'landscape',
    presetId: '16:9',
  });
  assert.ok(smallPlan);
  assert.equal(smallPlan.exportWidth, 800);
  assert.equal(smallPlan.exportHeight, 450);
  assert.equal(smallPlan.isSmallSource, true);
  assert.equal(smallPlan.isDownscaledForMemory, false);

  // Tiny 1x1 edge case keeps valid non-zero dimensions and min 8192 byte estimate floor
  const tinyPlan = computeLockedCropPlan({
    sourceWidth: 1,
    sourceHeight: 1,
    presetId: '9:19.5',
  });
  assert.ok(tinyPlan);
  assert.equal(tinyPlan.exportWidth, 1);
  assert.equal(tinyPlan.exportHeight, 1);
  assert.equal(tinyPlan.isSmallSource, true);
  assert.equal(tinyPlan.estimatedBytes, 8_192);

  // Small source boundary: 1200 wide is NOT smallSource; 1199 wide IS smallSource
  const at1200 = computeLockedCropPlan({
    sourceWidth: 1200,
    sourceHeight: 675,
    presetId: '16:9',
  });
  assert.ok(at1200);
  assert.equal(at1200.isSmallSource, false);

  const below1200 = computeLockedCropPlan({
    sourceWidth: 1199,
    sourceHeight: 674,
    presetId: '16:9',
  });
  assert.ok(below1200);
  assert.equal(below1200.isSmallSource, true);

  // Huge landscape & portrait sources stay bounded <= 4096 and <= 16.77M pixels with locked aspect
  for (const presetId of CROP_PRESETS) {
    const hugePlan = computeLockedCropPlan({
      sourceWidth: 10000,
      sourceHeight: 10000,
      presetId,
    });
    assert.ok(hugePlan);
    assert.equal(hugePlan.isDownscaledForMemory, true);
    assert.ok(hugePlan.exportWidth <= MAX_EXPORT_EDGE);
    assert.ok(hugePlan.exportHeight <= MAX_EXPORT_EDGE);
    assert.ok(hugePlan.exportWidth * hugePlan.exportHeight <= MAX_EXPORT_PIXELS);
    assert.ok(
      Math.abs(hugePlan.exportWidth / hugePlan.exportHeight - hugePlan.preset.targetAspect) < 0.002,
    );
  }
});

test('R5 computeLockedCropPlan clamps offsets and sets reposition flags accurately', () => {
  // Exact 16:9 match -> cannot reposition on either axis
  const exact = computeLockedCropPlan({
    sourceWidth: 1920,
    sourceHeight: 1080,
    presetId: '16:9',
  });
  assert.ok(exact);
  assert.equal(exact.canRepositionX, false);
  assert.equal(exact.canRepositionY, false);

  // 1px slack (< 2) -> canRepositionX still false
  const onePxSlack = computeLockedCropPlan({
    sourceWidth: 1921,
    sourceHeight: 1080,
    presetId: '16:9',
  });
  assert.ok(onePxSlack);
  assert.equal(onePxSlack.cropRect.sw, 1920);
  assert.equal(onePxSlack.canRepositionX, false);

  // 2px slack (>= 2) -> canRepositionX true
  const twoPxSlack = computeLockedCropPlan({
    sourceWidth: 1922,
    sourceHeight: 1080,
    presetId: '16:9',
  });
  assert.ok(twoPxSlack);
  assert.equal(twoPxSlack.canRepositionX, true);

  // Clamping <0, >1, NaN
  const negOffset = computeLockedCropPlan({
    sourceWidth: 4000,
    sourceHeight: 3000,
    presetId: '9:19.5',
    offsetX: -0.75,
    offsetY: -5,
  });
  assert.ok(negOffset);
  assert.equal(negOffset.offsetX, 0);
  assert.equal(negOffset.offsetY, 0);
  assert.equal(negOffset.cropRect.sx, 0);

  const overOffset = computeLockedCropPlan({
    sourceWidth: 4000,
    sourceHeight: 3000,
    presetId: '9:19.5',
    offsetX: 2.5,
    offsetY: 99,
  });
  assert.ok(overOffset);
  assert.equal(overOffset.offsetX, 1);
  assert.equal(overOffset.offsetY, 1);
  assert.equal(overOffset.cropRect.sx, overOffset.sourceWidth - overOffset.cropRect.sw);

  const nanOffset = computeLockedCropPlan({
    sourceWidth: 4000,
    sourceHeight: 3000,
    presetId: '16:9',
    offsetX: Number.NaN,
    offsetY: Number.POSITIVE_INFINITY,
  });
  assert.ok(nanOffset);
  assert.equal(nanOffset.offsetX, 0.5);
  assert.equal(nanOffset.offsetY, 0.5);
  assert.equal(
    nanOffset.cropRect.sy,
    Math.round((nanOffset.sourceHeight - nanOffset.cropRect.sh) * 0.5),
  );
});

test('R5 buildCropExportFilename sanitizes slugs and strips raw camera hashes, GPS coordinates, and local paths', () => {
  assert.equal(
    buildCropExportFilename('Alpine Mist', 'Sony ILCE-7RM5', '16:9', 3840, 2160),
    'alpine-mist-sony-ilce-7rm5-crop-16-9-3840x2160.jpg',
  );
  assert.equal(
    buildCropExportFilename('Midnight Frame', 'iPhone 16 Pro', '9:19.5', 1170, 2535),
    'midnight-frame-iphone-16-pro-crop-9-19-5-1170x2535.jpg',
  );
  assert.equal(
    buildCropExportFilename('   ', '', '21:9', 2560, 1097),
    'wallpaper-crop-21-9-2560x1097.jpg',
  );

  // Local Windows/POSIX paths, GPS coords, UUIDs, and raw camera hashes must never leak
  const leakedInputFilename = buildCropExportFilename(
    'C:\\Users\\aadhi\\Pictures\\IMG_20250101_1234.jpg 37.7749, -122.4194',
    '/Users/alice/secret/a1b2c3d4e5f67890abcdef1234567890',
    '16:10',
    1920,
    1200,
  );
  assert.equal(leakedInputFilename, 'wallpaper-crop-16-10-1920x1200.jpg');
  assert.doesNotMatch(leakedInputFilename, /aadhi|alice|users|pictures|37|122|a1b2c3|img/i);

  const partialPrivacyFilename = buildCropExportFilename(
    'Tokyo Rain latitude: 35.6762 longitude: 139.6503 550e8400-e29b-41d4-a716-446655440000',
    'Pixel 9 Pro',
    '16:9',
    1920,
    1080,
  );
  assert.equal(partialPrivacyFilename, 'tokyo-rain-pixel-9-pro-crop-16-9-1920x1080.jpg');
});

test('R5 exportCroppedWallpaper exports sanitized JPEG blob, revokes URL, and cleans up resources', async () => {
  const fetchUrls: string[] = [];

  await withMockBrowserEnv(
    {
      fetchImpl: (async (input: RequestInfo | URL) => {
        fetchUrls.push(String(input));
        return new Response(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }), { status: 200 });
      }) as typeof globalThis.fetch,
      createImageBitmapImpl: async () => ({
        width: 4000,
        height: 3000,
        close: () => {},
      }),
      toBlobResultSize: 24680,
    },
    async (state) => {
      const result = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/wallpapers/alpine.jpg',
        previewUrl: 'https://cdn.example.com/wallpapers/alpine-preview.webp',
        title: 'Alpine Ridge',
        deviceModel: 'Sony ILCE-7RM5',
        orientation: 'landscape',
        presetId: '16:9',
        offsetX: 0.5,
        offsetY: 0.25,
      });

      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.filename, 'alpine-ridge-sony-ilce-7rm5-crop-16-9-4000x2250.jpg');
        assert.equal(result.width, 4000);
        assert.equal(result.height, 2250);
        assert.equal(result.bytes, 24680);
        assert.equal(result.presetId, '16:9');
      }

      assert.deepEqual(fetchUrls, ['https://cdn.example.com/wallpapers/alpine.jpg']);
      assert.equal(state.bitmapCalls.length, 1);
      assert.deepEqual(state.bitmapCalls[0].opts, { imageOrientation: 'from-image' });
      assert.deepEqual(state.toBlobCalls, [{ mime: 'image/jpeg', quality: 0.92 }]);
      assert.equal(state.anchors.length, 1);
      assert.equal(state.anchors[0].download, 'alpine-ridge-sony-ilce-7rm5-crop-16-9-4000x2250.jpg');
      assert.equal(state.anchors[0].clickCount, 1);

      // Bitmap closed & canvas cleared immediately in finally
      assert.equal(state.closedBitmaps, 1);
      assert.equal(state.canvases[0].width, 0);
      assert.equal(state.canvases[0].height, 0);

      // Scheduled revoke runs after 10s
      assert.equal(state.scheduledRevokeTimers.length, 1);
      state.scheduledRevokeTimers[0].callback();
      assert.deepEqual(state.revokedObjectUrls, state.createdObjectUrls);
    },
  );
});

test('R5 exportCroppedWallpaper handles rotated sources, <img> fallback, and HEIC previewUrl fallback', async () => {
  // 1. Unrotated decoder output (4032x3024) with portrait metadata maps cleanly to portrait output
  await withMockBrowserEnv(
    {
      fetchImpl: (async () =>
        new Response(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }), { status: 200 })) as typeof globalThis.fetch,
      createImageBitmapImpl: async () => ({
        width: 4032,
        height: 3024,
        close: () => {},
      }),
    },
    async (state) => {
      const result = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/wallpapers/rotated.jpg',
        title: 'Rotated Shot',
        deviceModel: 'iPhone 16 Pro',
        orientation: 'portrait',
        presetId: '9:19.5',
      });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.ok(result.width < result.height);
        assert.equal(result.width, 1861);
        assert.equal(result.height, 4032);
      }
      assert.equal(state.contexts[0].saveCalls, 1);
      assert.equal(state.contexts[0].restoreCalls, 1);
      assert.equal(state.closedBitmaps, 1);
      assert.equal(state.canvases[0].width, 0);
      assert.equal(state.canvases[0].height, 0);
    },
  );

  // 2. <img> fallback when createImageBitmap is unavailable
  class MockImage {
    naturalWidth = 1920;
    naturalHeight = 1080;
    width = 1920;
    height = 1080;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private _src = '';
    set src(val: string) {
      this._src = val;
      if (val) {
        queueMicrotask(() => this.onload?.());
      }
    }
    get src() {
      return this._src;
    }
    async decode() {}
  }

  await withMockBrowserEnv(
    {
      omitCreateImageBitmap: true,
      imageImpl: MockImage as unknown as typeof globalThis.Image,
      fetchImpl: (async () =>
        new Response(new Blob(['png-bytes'], { type: 'image/png' }), { status: 200 })) as typeof globalThis.fetch,
    },
    async (state) => {
      const result = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/wallpapers/desktop.png',
        title: 'Desktop Shot',
        deviceModel: '',
        presetId: '16:10',
        quality: 0.85,
      });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.width, 1728);
        assert.equal(result.height, 1080);
      }
      assert.deepEqual(state.toBlobCalls, [{ mime: 'image/jpeg', quality: 0.85 }]);
      // Both temporary decode object URL and final download object URL are tracked
      assert.equal(state.revokedObjectUrls.length, 1);
    },
  );

  // 3. Raw HEIC rejected during decode falls back to previewUrl
  const fetched: string[] = [];
  await withMockBrowserEnv(
    {
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        fetched.push(url);
        if (url.endsWith('.HEIC')) {
          return new Response(new Blob(['raw-heic'], { type: 'image/heic' }), { status: 200 });
        }
        return new Response(new Blob(['webp-preview'], { type: 'image/webp' }), { status: 200 });
      }) as typeof globalThis.fetch,
      createImageBitmapImpl: async (blob: Blob) => {
        if (blob.type === 'image/heic') {
          throw new Error('HEIC decode unsupported');
        }
        return { width: 1600, height: 2400, close: () => {} };
      },
    },
    async (state) => {
      const result = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/wallpapers/midnight.HEIC',
        previewUrl: 'https://cdn.example.com/wallpapers/midnight-preview.webp',
        title: 'Midnight Frame',
        deviceModel: 'iPhone 16 Pro',
        orientation: 'portrait',
        presetId: '9:19.5',
      });
      assert.equal(result.ok, true);
      assert.deepEqual(fetched, [
        'https://cdn.example.com/wallpapers/midnight.HEIC',
        'https://cdn.example.com/wallpapers/midnight-preview.webp',
      ]);
      assert.equal(state.closedBitmaps, 1);
    },
  );
});

test('R5 exportCroppedWallpaper returns { ok: false } cleanly on 404, corrupt image, missing canvas, and cleans up', async () => {
  // 1. HTTP 404 returns { ok: false } and does not silently fall back to previewUrl
  const fetchedOn404: string[] = [];
  await withMockBrowserEnv(
    {
      fetchImpl: (async (input: RequestInfo | URL) => {
        fetchedOn404.push(String(input));
        return new Response('Not found', { status: 404 });
      }) as typeof globalThis.fetch,
    },
    async (state) => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/missing.jpg',
        previewUrl: 'https://cdn.example.com/preview.webp',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.match(res.error, /HTTP 404/);
      assert.deepEqual(fetchedOn404, ['https://cdn.example.com/missing.jpg']);
      assert.equal(state.anchors.length, 0);
    },
  );

  // 2. Corrupt image decode failure
  await withMockBrowserEnv(
    {
      fetchImpl: (async () =>
        new Response(new Blob(['corrupt'], { type: 'image/jpeg' }), { status: 200 })) as typeof globalThis.fetch,
      createImageBitmapImpl: async () => {
        throw new Error('Corrupt image stream');
      },
    },
    async (state) => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/corrupt.jpg',
        previewUrl: 'https://cdn.example.com/preview.webp',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.match(res.error, /Corrupt image stream/);
      assert.equal(state.anchors.length, 0);
    },
  );

  // 3. Missing canvas / 2D context still closes bitmap and resets canvas in finally
  await withMockBrowserEnv(
    {
      fetchImpl: (async () =>
        new Response(new Blob(['valid'], { type: 'image/jpeg' }), { status: 200 })) as typeof globalThis.fetch,
      createImageBitmapImpl: async () => ({ width: 1920, height: 1080, close: () => {} }),
      omitCanvasContext: true,
    },
    async (state) => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/valid.jpg',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      assert.equal(state.closedBitmaps, 1);
      assert.equal(state.canvases[0].width, 0);
      assert.equal(state.canvases[0].height, 0);
      assert.equal(state.anchors.length, 0);
    },
  );

  // 4. Missing canvas element & toBlob failure & empty blob & network error & missing document & invalid preset
  await withMockBrowserEnv(
    {
      fetchImpl: (async () =>
        new Response(new Blob(['valid'], { type: 'image/jpeg' }), { status: 200 })) as typeof globalThis.fetch,
      createImageBitmapImpl: async () => ({ width: 1920, height: 1080, close: () => {} }),
      nullCanvasElement: true,
    },
    async (state) => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/valid.jpg',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      assert.equal(state.closedBitmaps, 1);
    },
  );

  await withMockBrowserEnv(
    {
      fetchImpl: (async () =>
        new Response(new Blob(['valid'], { type: 'image/jpeg' }), { status: 200 })) as typeof globalThis.fetch,
      createImageBitmapImpl: async () => ({ width: 1920, height: 1080, close: () => {} }),
      nullToBlob: true,
    },
    async (state) => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/valid.jpg',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      assert.equal(state.closedBitmaps, 1);
      assert.equal(state.canvases[0].width, 0);
      assert.equal(state.canvases[0].height, 0);
    },
  );

  await withMockBrowserEnv(
    {
      fetchImpl: (async () =>
        new Response(new Blob([]), { status: 200 })) as typeof globalThis.fetch,
    },
    async () => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/empty.jpg',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.match(res.error, /Empty image response/);
    },
  );

  await withMockBrowserEnv(
    {
      fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        assert.ok(init?.signal, 'Expected AbortSignal for 30s CORS fetch timeout');
        assert.equal(init?.mode, 'cors');
        throw new TypeError('Failed to fetch');
      }) as typeof globalThis.fetch,
    },
    async () => {
      const res = await exportCroppedWallpaper({
        imageUrl: 'https://cdn.example.com/network-err.jpg',
        presetId: '16:9',
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.match(res.error, /Failed to fetch/);
    },
  );

  await withMockBrowserEnv({ omitDocument: true }, async () => {
    const res = await exportCroppedWallpaper({
      imageUrl: 'https://cdn.example.com/valid.jpg',
      presetId: '16:9',
    });
    assert.equal(res.ok, false);
  });

  const badPresetRes = await exportCroppedWallpaper({
    imageUrl: 'https://cdn.example.com/valid.jpg',
    presetId: '4:3' as CropPresetId,
  });
  assert.equal(badPresetRes.ok, false);
});

test('R5 CropExportPanel renders opt-in Original default, active crop overlay/sliders/reset, and zero download side effects', async () => {
  let fetchCalled = false;

  await withMockBrowserEnv(
    {
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response('unexpected', { status: 500 });
      }) as typeof globalThis.fetch,
    },
    async (state) => {
      // 1. Default state: Original (uncropped), no preview overlay, no sliders, no reset button
      const defaultHtml = renderToStaticMarkup(
        createElement(CropExportPanel, {
          previewSrc: 'https://cdn.example.com/alpine-preview.webp',
          title: 'Alpine Mist',
          sourceWidth: 4032,
          sourceHeight: 3024,
          orientation: 'landscape',
          activePreset: null,
          offsetX: 0.5,
          offsetY: 0.5,
          onSelectPreset: () => {},
          onChangeOffset: () => {},
          onReset: () => {},
        }),
      );

      assert.ok(defaultHtml.includes('Original (uncropped)'));
      assert.match(defaultHtml, /data-testid="crop-preset-original"[^>]*aria-pressed="true"/);
      for (const preset of CROP_PRESETS) {
        assert.ok(defaultHtml.includes(preset), `Missing preset ${preset}`);
      }
      assert.match(defaultHtml, /focus-visible:ring-2/);
      assert.ok(!defaultHtml.includes('data-testid="crop-preview-frame"'));
      assert.ok(!defaultHtml.includes('data-testid="crop-slider-x"'));
      assert.ok(!defaultHtml.includes('data-testid="crop-slider-y"'));
      assert.ok(!defaultHtml.includes('data-testid="crop-reset-button"'));
      assert.ok(!defaultHtml.includes('download='));

      // 2. Active portrait crop on landscape photo: horizontal slider, orientation notice, overlay, ~estimate, reset
      const portraitOnLandscapeHtml = renderToStaticMarkup(
        createElement(CropExportPanel, {
          previewSrc: 'https://cdn.example.com/alpine-preview.webp',
          title: 'Alpine Mist',
          sourceWidth: 4032,
          sourceHeight: 3024,
          orientation: 'landscape',
          activePreset: '9:19.5',
          offsetX: 0.25,
          offsetY: 0.5,
          onSelectPreset: () => {},
          onChangeOffset: () => {},
          onReset: () => {},
        }),
      );

      assert.match(
        portraitOnLandscapeHtml,
        /data-testid="crop-preset-9:19\.5"[^>]*aria-pressed="true"/,
      );
      assert.match(portraitOnLandscapeHtml, /data-testid="crop-preview-frame"/);
      assert.match(portraitOnLandscapeHtml, /data-offset-x="0\.25"/);
      assert.match(portraitOnLandscapeHtml, /data-testid="crop-target-dimensions"[^>]*>1396 × 3024/);
      assert.match(portraitOnLandscapeHtml, /data-testid="crop-estimated-size"[^>]*>~1\.7 MB JPEG/);
      assert.match(portraitOnLandscapeHtml, /data-testid="crop-orientation-notice"/);
      assert.match(portraitOnLandscapeHtml, /data-testid="crop-slider-x"/);
      assert.ok(!portraitOnLandscapeHtml.includes('data-testid="crop-slider-y"'));
      assert.match(portraitOnLandscapeHtml, /data-testid="crop-reset-button"/);
      assert.ok(portraitOnLandscapeHtml.includes('Reset crop'));
      assert.ok(!portraitOnLandscapeHtml.includes('download='));

      // 3. Small source displays non-upscaling notice & vertical slider
      const smallSourceHtml = renderToStaticMarkup(
        createElement(CropExportPanel, {
          previewSrc: 'https://cdn.example.com/small-preview.webp',
          title: 'Small Sunset',
          sourceWidth: 800,
          sourceHeight: 600,
          orientation: 'landscape',
          activePreset: '16:9',
          offsetX: 0.5,
          offsetY: 0.75,
          onSelectPreset: () => {},
          onChangeOffset: () => {},
          onReset: () => {},
        }),
      );
      assert.match(smallSourceHtml, /data-testid="crop-small-source-notice"/);
      assert.match(smallSourceHtml, /data-testid="crop-slider-y"/);
      assert.ok(!smallSourceHtml.includes('data-testid="crop-orientation-notice"'));

      // 4. Invalid source dimensions fail gracefully with Reset crop button
      const invalidDimsHtml = renderToStaticMarkup(
        createElement(CropExportPanel, {
          previewSrc: '',
          title: '',
          sourceWidth: 0,
          sourceHeight: 0,
          orientation: 'landscape',
          activePreset: '21:9',
          offsetX: 0.5,
          offsetY: 0.5,
          onSelectPreset: () => {},
          onChangeOffset: () => {},
          onReset: () => {},
        }),
      );
      assert.match(invalidDimsHtml, /data-testid="crop-unavailable-notice"/);
      assert.match(invalidDimsHtml, /data-testid="crop-reset-button"/);

      // 5. Exporting state disables interactive controls and adds zero download links
      const exportingHtml = renderToStaticMarkup(
        createElement(CropExportPanel, {
          previewSrc: 'https://cdn.example.com/alpine-preview.webp',
          title: 'Alpine Mist',
          sourceWidth: 4032,
          sourceHeight: 3024,
          orientation: 'landscape',
          activePreset: '16:9',
          offsetX: 0.5,
          offsetY: 0.5,
          exporting: true,
          onSelectPreset: () => {},
          onChangeOffset: () => {},
          onReset: () => {},
        }),
      );
      assert.match(exportingHtml, /<button[^>]*data-testid="crop-reset-button"[^>]*disabled=""/);
      assert.match(
        exportingHtml,
        /<input(?=[^>]*data-testid="crop-slider-y")(?=[^>]*disabled="")/,
      );
      assert.ok(!exportingHtml.includes('<a '));

      assert.equal(fetchCalled, false);
      assert.equal(state.anchors.length, 0);
      assert.equal(state.createdObjectUrls.length, 0);
    },
  );
});
