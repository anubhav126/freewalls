import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RelatedWallpapersSection } from '../components/RelatedWallpapersSection';
import type { WallpaperItem } from '../types/wallpaper';
import { selectRelatedWallpapers } from './relatedWallpapers';

function makeWallpaper(overrides: Partial<WallpaperItem> = {}): WallpaperItem {
  return {
    id: 'wall-1',
    uploaderUid: 'uid-alpha',
    uploaderName: 'Alex Mercer',
    uploaderPhotoUrl: '',
    title: 'Alpine Ridge',
    description: '',
    deviceType: 'camera',
    deviceModel: 'Sony A7 IV',
    shutterSpeed: '1/250s',
    iso: '100',
    aperture: 'f/4',
    focalLength: '35mm',
    captureSettings: '35mm · f/4 · 1/250s · ISO 100',
    tags: ['mountains', 'sunset'],
    imageUrl: '/api/uploads/wall-1.jpg',
    thumbnailUrl: '/api/uploads/wall-1-thumb.jpg',
    width: 3840,
    height: 2160,
    fileSizeBytes: 1024,
    orientation: 'landscape',
    visibility: 'public',
    status: 'published',
    favoritesCount: 5,
    downloadsCount: 10,
    createdAtMs: 1_700_000_000_000,
    source: 'firestore',
    ...overrides,
  };
}

test('selectRelatedWallpapers scores shared normalized tags and same valid photographer deterministically', () => {
  const current = makeWallpaper({
    id: 'current',
    uploaderUid: 'uid-owner',
    tags: ['#Mountains', '  Sunset  ', 'sunset'],
  });

  // 2 shared tags (20) + same photographer (5) = 25
  const bothTagsSameAuthor = makeWallpaper({
    id: 'best',
    uploaderUid: 'uid-owner',
    tags: ['mountains', 'SUNSET', 'alpine'],
  });
  // 2 shared tags (20) = 20
  const bothTagsOtherAuthor = makeWallpaper({
    id: 'two-tags',
    uploaderUid: 'uid-other-1',
    tags: ['mountains', 'sunset', 'sunset'],
  });
  // 1 shared tag (10) + same photographer (5) = 15
  const oneTagSameAuthor = makeWallpaper({
    id: 'one-tag-author',
    uploaderUid: 'uid-owner',
    tags: ['mountains'],
  });
  // 1 shared tag (10) = 10
  const oneTagOtherAuthor = makeWallpaper({
    id: 'one-tag',
    uploaderUid: 'uid-other-2',
    tags: ['sunset'],
  });
  // 0 shared tags + same photographer (5) = 5
  const sameAuthorOnly = makeWallpaper({
    id: 'author-only',
    uploaderUid: 'uid-owner',
    tags: ['ocean'],
  });
  // 0 shared tags + different photographer (0) -> excluded
  const unrelated = makeWallpaper({
    id: 'unrelated',
    uploaderUid: 'uid-other-3',
    tags: ['city'],
  });

  const result = selectRelatedWallpapers([
    unrelated,
    sameAuthorOnly,
    oneTagOtherAuthor,
    oneTagSameAuthor,
    bothTagsOtherAuthor,
    bothTagsSameAuthor,
    current,
  ], current);

  assert.deepEqual(
    result.map((item) => item.id),
    ['best', 'two-tags', 'one-tag-author', 'one-tag', 'author-only'],
  );
});

test('selectRelatedWallpapers does not match invalid or empty uploaderUid as same photographer', () => {
  const currentInvalid = makeWallpaper({
    id: 'cur-bad-uid',
    uploaderUid: 'bad/uid',
    tags: [],
  });
  const candidateSameInvalid = makeWallpaper({
    id: 'cand-bad-uid',
    uploaderUid: 'bad/uid',
    tags: [],
  });
  assert.deepEqual(selectRelatedWallpapers([candidateSameInvalid], currentInvalid), []);

  const currentEmpty = makeWallpaper({
    id: 'cur-empty-uid',
    uploaderUid: '   ',
    tags: [],
  });
  const candidateEmpty = makeWallpaper({
    id: 'cand-empty-uid',
    uploaderUid: '',
    tags: [],
  });
  assert.deepEqual(selectRelatedWallpapers([candidateEmpty], currentEmpty), []);
});

test('selectRelatedWallpapers applies deterministic tie-breaking: score -> favoritesCount -> createdAtMs -> id asc', () => {
  const current = makeWallpaper({
    id: 'current',
    uploaderUid: 'uid-current',
    tags: ['minimal'],
  });

  const tieFavHigh = makeWallpaper({
    id: 'z-fav-high',
    uploaderUid: 'uid-a',
    tags: ['minimal'],
    favoritesCount: 50,
    createdAtMs: 100,
  });
  const tieCreatedHigh = makeWallpaper({
    id: 'y-created-high',
    uploaderUid: 'uid-b',
    tags: ['minimal'],
    favoritesCount: 20,
    createdAtMs: 500,
  });
  const tieIdAlpha = makeWallpaper({
    id: 'a-id-first',
    uploaderUid: 'uid-c',
    tags: ['minimal'],
    favoritesCount: 20,
    createdAtMs: 200,
  });
  const tieIdBeta = makeWallpaper({
    id: 'b-id-second',
    uploaderUid: 'uid-d',
    tags: ['minimal'],
    favoritesCount: 20,
    createdAtMs: 200,
  });

  const result = selectRelatedWallpapers(
    [tieIdBeta, tieCreatedHigh, tieIdAlpha, tieFavHigh],
    current,
  );

  assert.deepEqual(
    result.map((item) => item.id),
    ['z-fav-high', 'y-created-high', 'a-id-first', 'b-id-second'],
  );
});

test('selectRelatedWallpapers excludes current ID, deduplicates IDs, and filters unpublished records', () => {
  const current = makeWallpaper({
    id: 'current-1',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
  });

  const valid = makeWallpaper({
    id: 'dup-id',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    favoritesCount: 10,
  });
  const validDuplicate = makeWallpaper({
    id: 'dup-id',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    favoritesCount: 999,
  });
  const processing = makeWallpaper({
    id: 'proc-1',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    status: 'processing',
  });
  const failed = makeWallpaper({
    id: 'fail-1',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    status: 'failed',
  });
  const privateItem = makeWallpaper({
    id: 'priv-1',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    visibility: 'private',
  });
  const emptyImage = makeWallpaper({
    id: 'no-img-1',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    imageUrl: '   ',
  });
  const readyWithoutThumb = makeWallpaper({
    id: 'ready-no-thumb',
    uploaderUid: 'uid-owner',
    tags: ['forest'],
    status: 'ready' as WallpaperItem['status'],
    thumbnailUrl: undefined,
  });

  const result = selectRelatedWallpapers(
    [
      current,
      processing,
      failed,
      privateItem,
      emptyImage,
      readyWithoutThumb,
      valid,
      validDuplicate,
    ],
    current,
  );

  assert.equal(result.length, 1);
  assert.equal(result[0]?.id, 'dup-id');
  assert.equal(result[0]?.favoritesCount, 10);
});

test('selectRelatedWallpapers includes items outside active gallery filters and does not mutate input', () => {
  const current = makeWallpaper({
    id: 'current',
    orientation: 'landscape',
    deviceType: 'camera',
    source: 'firestore',
    tags: ['coast'],
  });

  // Different orientation, deviceType, and source (e.g. outside active gallery filter)
  const outsideFilter = makeWallpaper({
    id: 'portrait-phone-curated',
    orientation: 'portrait',
    deviceType: 'phone',
    source: 'curated',
    tags: ['coast'],
  });

  const input = Object.freeze([outsideFilter, current]);
  const result = selectRelatedWallpapers(input, current);

  assert.deepEqual(result.map((item) => item.id), ['portrait-phone-curated']);
  assert.equal(input.length, 2);
});

test('selectRelatedWallpapers clamps limit cleanly and handles empty/nullish inputs', () => {
  const current = makeWallpaper({
    id: 'current',
    tags: ['architecture'],
  });

  const candidates = Array.from({ length: 15 }, (_, idx) =>
    makeWallpaper({
      id: `item-${String(idx + 1).padStart(2, '0')}`,
      uploaderUid: `uid-${idx + 1}`,
      tags: ['architecture'],
      favoritesCount: 100 - idx,
    }),
  );

  assert.deepEqual(selectRelatedWallpapers(candidates, current, 0), []);
  assert.deepEqual(selectRelatedWallpapers(candidates, current, -3), []);
  assert.deepEqual(selectRelatedWallpapers(candidates, current, Number.NaN), []);
  assert.equal(selectRelatedWallpapers(candidates, current, 1).length, 1);
  assert.equal(selectRelatedWallpapers(candidates, current).length, 6);
  assert.equal(selectRelatedWallpapers(candidates, current, 25).length, 12);

  assert.deepEqual(selectRelatedWallpapers([], current), []);
  assert.deepEqual(selectRelatedWallpapers(candidates, null), []);
  assert.deepEqual(selectRelatedWallpapers(candidates, undefined), []);
});

test('RelatedWallpapersSection renders empty string when items is empty and cards when populated', () => {
  const emptyHtml = renderToStaticMarkup(
    createElement(RelatedWallpapersSection, {
      items: [],
      onSelectWallpaper: () => {},
    }),
  );
  assert.equal(emptyHtml, '');

  const populatedHtml = renderToStaticMarkup(
    createElement(RelatedWallpapersSection, {
      items: [
        makeWallpaper({
          id: 'rel-1',
          title: 'Dusk Over Tokyo',
          uploaderName: 'Kenji Sato',
          thumbnailUrl: '/api/uploads/dusk-thumb.jpg',
        }),
        makeWallpaper({
          id: 'rel-2',
          title: '',
          uploaderName: '',
          imageUrl: '/api/uploads/fallback.jpg',
          thumbnailUrl: undefined,
        }),
      ],
      onSelectWallpaper: () => {},
    }),
  );

  assert.match(populatedHtml, /<section aria-label="Related photographs"/);
  assert.match(populatedHtml, /Related photographs/);
  assert.match(populatedHtml, /<button type="button"/);
  assert.match(populatedHtml, /focus-visible:ring-2/);
  assert.match(populatedHtml, /Dusk Over Tokyo/);
  assert.match(populatedHtml, /Kenji Sato/);
  assert.match(populatedHtml, /src="\/api\/uploads\/dusk-thumb\.jpg"/);
  assert.match(populatedHtml, /Untitled photograph/);
  assert.match(populatedHtml, /Photographer/);
});
