import assert from 'node:assert/strict';
import test from 'node:test';
import type { WallpaperItem } from '../types/wallpaper';
import { downloadWallpaperFile } from './wallpaperDownload';
import { buildDownloadFilename, buildDownloadUrl } from './wallpaperFilters';

function makeWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'wp-fw12-1',
    uploaderUid: 'user-1',
    uploaderName: 'Aadhi',
    uploaderPhotoUrl: '',
    title: 'A Random Cafe in Coorg, India',
    description: 'Misty morning coffee stop',
    deviceType: 'phone',
    deviceModel: 'iPhone 13 Pro',
    shutterSpeed: '1/120s',
    iso: '64',
    aperture: 'f/1.5',
    focalLength: '26mm',
    captureSettings: '26mm · f/1.5 · 1/120s · ISO 64',
    tags: ['coorg', 'cafe'],
    imageUrl: 'https://abc123.public.blob.vercel-storage.com/wallpapers/user-1/coorg-cafe.jpg',
    thumbnailUrl: 'https://abc123.public.blob.vercel-storage.com/wallpapers/user-1/coorg-cafe-thumb.webp',
    previewUrl: 'https://abc123.public.blob.vercel-storage.com/wallpapers/user-1/coorg-cafe-preview.webp',
    width: 3024,
    height: 4032,
    fileSizeBytes: 4_200_000,
    orientation: 'portrait',
    visibility: 'public',
    favoritesCount: 12,
    downloadsCount: 7,
    createdAtMs: 1_700_000_000_000,
    source: 'firestore',
    ...overrides,
  };
}

interface MockAnchor {
  href: string;
  download: string;
  target: string;
  rel: string;
  parentNode: { removeChild: (node: MockAnchor) => void } | null;
  clickCount: number;
  click: () => void;
}

function withDownloadEnv<T>(
  options: {
    fetchImpl?: typeof globalThis.fetch;
    createObjectUrlImpl?: (obj: Blob | MediaSource) => string;
    revokeObjectUrlImpl?: (url: string) => void;
    omitDocument?: boolean;
    omitBody?: boolean;
  },
  run: (state: {
    anchors: MockAnchor[];
    appended: MockAnchor[];
    removed: MockAnchor[];
    scheduledTimeouts: Array<{ delay: number; callback: () => void }>;
  }) => Promise<T>,
): Promise<T> {
  const globals = globalThis as unknown as {
    document?: unknown;
    fetch?: typeof globalThis.fetch;
    setTimeout: typeof globalThis.setTimeout;
    clearTimeout: typeof globalThis.clearTimeout;
  };
  const urlObj = URL as unknown as {
    createObjectURL?: (obj: Blob | MediaSource) => string;
    revokeObjectURL?: (url: string) => void;
  };

  const prevDocument = globals.document;
  const prevFetch = globals.fetch;
  const prevSetTimeout = globals.setTimeout;
  const prevClearTimeout = globals.clearTimeout;
  const prevCreateObjectURL = urlObj.createObjectURL;
  const prevRevokeObjectURL = urlObj.revokeObjectURL;

  const state = {
    anchors: [] as MockAnchor[],
    appended: [] as MockAnchor[],
    removed: [] as MockAnchor[],
    scheduledTimeouts: [] as Array<{ id: number; delay: number; callback: () => void }>,
  };
  let nextTimerId = 1;

  const body = options.omitBody
    ? null
    : {
        appendChild: (node: MockAnchor) => {
          node.parentNode = body;
          state.appended.push(node);
        },
        removeChild: (node: MockAnchor) => {
          node.parentNode = null;
          state.removed.push(node);
        },
      };

  if (options.omitDocument) {
    delete globals.document;
  } else {
    globals.document = {
      body,
      createElement: (tag: string) => {
        assert.equal(tag, 'a');
        const anchor: MockAnchor = {
          href: '',
          download: '',
          target: '',
          rel: '',
          parentNode: null,
          clickCount: 0,
          click: () => {
            anchor.clickCount += 1;
          },
        };
        state.anchors.push(anchor);
        return anchor;
      },
    };
  }

  if (options.fetchImpl) {
    globals.fetch = options.fetchImpl;
  }
  if (options.createObjectUrlImpl) {
    urlObj.createObjectURL = options.createObjectUrlImpl;
  }
  if (options.revokeObjectUrlImpl) {
    urlObj.revokeObjectURL = options.revokeObjectUrlImpl;
  }

  globals.setTimeout = ((cb: (...args: unknown[]) => void, delay?: number) => {
    const ms = typeof delay === 'number' ? delay : 0;
    const id = nextTimerId++;
    if (ms >= 10_000) {
      state.scheduledTimeouts.push({ id, delay: ms, callback: () => cb() });
    }
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof globalThis.setTimeout;

  globals.clearTimeout = ((timerId?: ReturnType<typeof setTimeout>) => {
    const numericId = Number(timerId);
    const index = state.scheduledTimeouts.findIndex((entry) => entry.id === numericId);
    if (index !== -1) {
      state.scheduledTimeouts.splice(index, 1);
    }
  }) as typeof globalThis.clearTimeout;

  return run(state).finally(() => {
    if (prevDocument === undefined) {
      delete globals.document;
    } else {
      globals.document = prevDocument;
    }
    globals.fetch = prevFetch;
    globals.setTimeout = prevSetTimeout;
    globals.clearTimeout = prevClearTimeout;
    urlObj.createObjectURL = prevCreateObjectURL;
    urlObj.revokeObjectURL = prevRevokeObjectURL;
  });
}

test('buildDownloadFilename generates readable slugged names and handles extensions and edge cases', () => {
  assert.equal(
    buildDownloadFilename(
      'A Random Cafe in Coorg, India',
      'iPhone 13 Pro',
      'https://abc123.public.blob.vercel-storage.com/wallpapers/user-1/cafe.jpg',
    ),
    'a-random-cafe-in-coorg-india-iphone-13-pro.jpg',
  );

  // Preserves .heic, .png, .webp, .jpg (including uppercase + query string)
  assert.equal(
    buildDownloadFilename('Alpine Ridge', 'iPhone 15 Pro', 'https://cdn.example.com/IMG_001.HEIC?token=abc'),
    'alpine-ridge-iphone-15-pro.heic',
  );
  assert.equal(
    buildDownloadFilename('Alpine Ridge', 'Sony A7R V', 'https://cdn.example.com/shot.PNG'),
    'alpine-ridge-sony-a7r-v.png',
  );
  assert.equal(
    buildDownloadFilename('Alpine Ridge', 'Pixel 8', 'https://cdn.example.com/shot.webp'),
    'alpine-ridge-pixel-8.webp',
  );
  assert.equal(
    buildDownloadFilename('Alpine Ridge', 'Pixel 8', 'https://cdn.example.com/no-extension'),
    'alpine-ridge-pixel-8.jpg',
  );

  // Clamps long unbroken title (40 chars) and device model (24 chars)
  const longTitle = 'a'.repeat(80);
  const longDevice = 'b'.repeat(40);
  assert.equal(
    buildDownloadFilename(longTitle, longDevice, 'https://cdn.example.com/photo.jpg'),
    `${'a'.repeat(40)}-${'b'.repeat(24)}.jpg`,
  );

  // Handles empty, whitespace, special-character, and emoji-only titles
  assert.equal(
    buildDownloadFilename('', 'iPhone 14', 'https://cdn.example.com/photo.jpg'),
    'wallpaper-iphone-14.jpg',
  );
  assert.equal(
    buildDownloadFilename('   \t\n  ', 'iPhone 14', 'https://cdn.example.com/photo.jpg'),
    'wallpaper-iphone-14.jpg',
  );
  assert.equal(
    buildDownloadFilename('🌊✨🏔️ !!! @@@', 'iPhone 14', 'https://cdn.example.com/photo.jpg'),
    'wallpaper-iphone-14.jpg',
  );

  // Handles empty/missing deviceModel without trailing hyphen
  assert.equal(
    buildDownloadFilename('Misty Morning', '', 'https://cdn.example.com/photo.webp'),
    'misty-morning.webp',
  );
});

test('buildDownloadUrl returns original URL for Blob storage, ?download=1 for /api/uploads/, and preserves empty/whitespace', () => {
  const blobWallpaper = makeWallpaper();
  assert.equal(buildDownloadUrl(blobWallpaper), blobWallpaper.imageUrl);
  assert.notEqual(buildDownloadUrl(blobWallpaper), blobWallpaper.thumbnailUrl);
  assert.notEqual(buildDownloadUrl(blobWallpaper), blobWallpaper.previewUrl);

  const localWallpaper = makeWallpaper({
    imageUrl: '/api/uploads/11111111-1111-1111-1111-111111111111.heic',
  });
  const localUrl = buildDownloadUrl(localWallpaper);
  assert.equal(
    localUrl,
    '/api/uploads/11111111-1111-1111-1111-111111111111.heic?download=1&name=a-random-cafe-in-coorg-india-iphone-13-pro.heic',
  );

  assert.equal(buildDownloadUrl(makeWallpaper({ imageUrl: '' })), '');
  assert.equal(buildDownloadUrl(makeWallpaper({ imageUrl: '   ' })), '   ');
});

test('downloadWallpaperFile fetches original cross-origin bytes, triggers blob download with readable filename, and revokes object URL', async () => {
  const wallpaper = makeWallpaper();
  const fetchCalls: Array<{ url: string; mode?: RequestMode }> = [];
  const revokedUrls: string[] = [];

  await withDownloadEnv(
    {
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalls.push({ url: String(input), mode: init?.mode });
        return new Response(new Blob(['original-image-bytes'], { type: 'image/jpeg' }), {
          status: 200,
        });
      }) as typeof globalThis.fetch,
      createObjectUrlImpl: () => 'blob:https://freewalls.app/fw12-blob-1',
      revokeObjectUrlImpl: (url: string) => {
        revokedUrls.push(url);
      },
    },
    async (state) => {
      await downloadWallpaperFile(wallpaper);

      assert.equal(fetchCalls.length, 1);
      assert.equal(fetchCalls[0].url, wallpaper.imageUrl);
      assert.equal(fetchCalls[0].mode, 'cors');
      assert.notEqual(fetchCalls[0].url, wallpaper.thumbnailUrl);
      assert.notEqual(fetchCalls[0].url, wallpaper.previewUrl);

      assert.equal(state.anchors.length, 1);
      const anchor = state.anchors[0];
      assert.equal(anchor.href, 'blob:https://freewalls.app/fw12-blob-1');
      assert.equal(anchor.download, 'a-random-cafe-in-coorg-india-iphone-13-pro.jpg');
      assert.equal(anchor.target, '');
      assert.equal(anchor.clickCount, 1);
      assert.equal(state.appended.length, 1);
      assert.equal(state.removed.length, 1);

      assert.equal(state.scheduledTimeouts.length, 1);
      assert.equal(state.scheduledTimeouts[0].delay, 10_000);
      state.scheduledTimeouts[0].callback();
      assert.deepEqual(revokedUrls, ['blob:https://freewalls.app/fw12-blob-1']);

      // Counter stays untouched by downloadWallpaperFile
      assert.equal(wallpaper.downloadsCount, 7);
    },
  );
});

test('downloadWallpaperFile uses ?download=1 direct anchor for same-origin /api/uploads/ without fetch', async () => {
  const wallpaper = makeWallpaper({
    imageUrl: '/api/uploads/sample-photo.png',
  });
  let fetchCalled = false;

  await withDownloadEnv(
    {
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response('unexpected', { status: 500 });
      }) as typeof globalThis.fetch,
    },
    async (state) => {
      await downloadWallpaperFile(wallpaper);

      assert.equal(fetchCalled, false);
      assert.equal(state.anchors.length, 1);
      assert.equal(
        state.anchors[0].href,
        '/api/uploads/sample-photo.png?download=1&name=a-random-cafe-in-coorg-india-iphone-13-pro.png',
      );
      assert.equal(state.anchors[0].download, 'a-random-cafe-in-coorg-india-iphone-13-pro.png');
      assert.equal(state.anchors[0].clickCount, 1);
    },
  );
});

test('downloadWallpaperFile falls back cleanly on non-200 HTTP responses, network errors, and 0-byte blobs', async () => {
  const vercelWallpaper = makeWallpaper();

  // 1. Non-200 HTTP response -> ?download=1 fallback in new tab, no unhandled rejection
  await withDownloadEnv(
    {
      fetchImpl: (async () => new Response('Not found', { status: 404 })) as typeof globalThis.fetch,
    },
    async (state) => {
      await downloadWallpaperFile(vercelWallpaper);

      assert.equal(state.anchors.length, 1);
      assert.equal(state.anchors[0].href, `${vercelWallpaper.imageUrl}?download=1`);
      assert.equal(state.anchors[0].download, '');
      assert.equal(state.anchors[0].target, '_blank');
      assert.equal(state.anchors[0].rel, 'noopener noreferrer');
      assert.equal(state.anchors[0].clickCount, 1);
    },
  );

  // 2. Network / CORS failure -> fallback anchor clicked once without throwing
  const nonVercelWallpaper = makeWallpaper({
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/photo.jpg?alt=media',
  });
  await withDownloadEnv(
    {
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof globalThis.fetch,
    },
    async (state) => {
      await downloadWallpaperFile(nonVercelWallpaper);

      assert.equal(state.anchors.length, 1);
      assert.equal(state.anchors[0].href, nonVercelWallpaper.imageUrl);
      assert.equal(state.anchors[0].target, '_blank');
      assert.equal(state.anchors[0].clickCount, 1);
    },
  );

  // 3. Empty 0-byte blob -> falls back instead of saving empty file
  await withDownloadEnv(
    {
      fetchImpl: (async () => new Response(new Blob([]), { status: 200 })) as typeof globalThis.fetch,
    },
    async (state) => {
      await downloadWallpaperFile(vercelWallpaper);

      assert.equal(state.anchors.length, 1);
      assert.equal(state.anchors[0].href, `${vercelWallpaper.imageUrl}?download=1`);
      assert.equal(state.anchors[0].target, '_blank');
      assert.equal(state.anchors[0].clickCount, 1);
    },
  );
});

test('downloadWallpaperFile is a safe no-op on empty imageUrl or missing DOM', async () => {
  let fetchCalled = false;
  const mockFetch = (async () => {
    fetchCalled = true;
    return new Response(new Blob(['ok']), { status: 200 });
  }) as typeof globalThis.fetch;

  await withDownloadEnv({ fetchImpl: mockFetch }, async (state) => {
    await downloadWallpaperFile(makeWallpaper({ imageUrl: '' }));
    await downloadWallpaperFile(makeWallpaper({ imageUrl: '   ' }));
    assert.equal(fetchCalled, false);
    assert.equal(state.anchors.length, 0);
  });

  await withDownloadEnv({ omitDocument: true, fetchImpl: mockFetch }, async () => {
    await downloadWallpaperFile(makeWallpaper());
    assert.equal(fetchCalled, false);
  });

  await withDownloadEnv({ omitBody: true, fetchImpl: mockFetch }, async () => {
    await downloadWallpaperFile(makeWallpaper());
    assert.equal(fetchCalled, false);
  });
});
