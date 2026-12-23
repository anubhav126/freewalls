import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canActorRetryPublication,
  filterPubliclyEligibleWallpapers,
  isWallpaperPubliclyEligible,
  resolvePublicationTransition,
  type PublicationRecord,
} from './wallpaperEligibility.js';
import { fetchPublicWallpapersForSeo } from '../../api/_lib/publicWallpapers.js';

test('isWallpaperPubliclyEligible handles legacy, published, ready, processing, failed, private, and invalid URLs', () => {
  assert.equal(isWallpaperPubliclyEligible(null), false);
  assert.equal(isWallpaperPubliclyEligible(undefined), false);

  // Legacy records (status omitted, null, or empty)
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    true,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: null,
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    true,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: '',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    true,
  );

  // Published & ready records
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'published',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    true,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'ready',
      imageUrl: 'https://cdn.example.com/wall.jpg',
      thumbnailUrl: 'https://cdn.example.com/thumb.webp',
    }),
    true,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'ready',
      imageUrl: 'https://test.public.blob.vercel-storage.com/wallpapers/u1/photo.heic',
      thumbnailUrl: 'https://cdn.example.com/thumb.webp',
      previewUrl: 'https://cdn.example.com/preview.webp',
    }),
    true,
  );

  // Ready without thumbnailUrl or without renderable preview/image
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'ready',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'ready',
      imageUrl: 'https://test.public.blob.vercel-storage.com/wallpapers/u1/photo.heic',
      thumbnailUrl: 'https://cdn.example.com/thumb.webp',
    }),
    false,
  );

  // Processing, failed, unknown status, private visibility
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'processing',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'failed',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'archived',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'private',
      status: 'published',
      imageUrl: 'https://cdn.example.com/wall.jpg',
    }),
    false,
  );

  // Empty, whitespace, or invalid URLs
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'published',
      imageUrl: '   ',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'published',
      imageUrl: 'javascript:alert(1)',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'published',
      imageUrl: 'https://cdn.example.com/wall.jpg',
      thumbnailUrl: '   ',
    }),
    false,
  );
  assert.equal(
    isWallpaperPubliclyEligible({
      visibility: 'public',
      status: 'published',
      imageUrl: 'https://cdn.example.com/wall.jpg',
      previewUrl: 'javascript:alert(1)',
    }),
    false,
  );
});

test('filterPubliclyEligibleWallpapers filters ineligible records and handles empty/invalid inputs', () => {
  assert.deepEqual(filterPubliclyEligibleWallpapers([]), []);
  assert.deepEqual(filterPubliclyEligibleWallpapers(null as unknown as []), []);

  const records = [
    { id: 'legacy', visibility: 'public', imageUrl: 'https://cdn.example.com/1.jpg' },
    {
      id: 'ready',
      visibility: 'public',
      status: 'ready',
      imageUrl: 'https://cdn.example.com/2.jpg',
      thumbnailUrl: 'https://cdn.example.com/2-thumb.webp',
    },
    { id: 'processing', visibility: 'public', status: 'processing', imageUrl: 'https://cdn.example.com/3.jpg' },
    { id: 'failed', visibility: 'public', status: 'failed', imageUrl: 'https://cdn.example.com/4.jpg' },
    { id: 'private', visibility: 'private', status: 'published', imageUrl: 'https://cdn.example.com/5.jpg' },
    { id: 'empty-url', visibility: 'public', status: 'published', imageUrl: '' },
  ];

  const filtered = filterPubliclyEligibleWallpapers(records);
  assert.deepEqual(
    filtered.map((item) => item.id),
    ['legacy', 'ready'],
  );
});

test('canActorRetryPublication enforces ownership and retryable status', () => {
  assert.equal(canActorRetryPublication(null, 'user-1'), false);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'failed' }, ''), false);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'failed' }, '   '), false);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'failed' }, 'user-2'), false);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'published' }, 'user-1'), false);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'ready' }, 'user-1'), false);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1' }, 'user-1'), false);

  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'failed' }, 'user-1'), true);
  assert.equal(canActorRetryPublication({ uploaderUid: 'user-1', status: 'processing' }, 'user-1'), true);
});

test('resolvePublicationTransition enforces 403 ownership and 422 derivative validation', () => {
  const draft: PublicationRecord = {
    uploaderUid: 'owner-1',
    visibility: 'public',
    status: 'processing',
    imageUrl: 'https://cdn.example.com/photo.jpg',
  };

  // Wrong owner -> 403
  const forbidden = resolvePublicationTransition({
    existing: draft,
    nextStatus: 'published',
    attemptId: 'attempt-1',
    actorUid: 'attacker-2',
    thumbnailUrl: 'https://cdn.example.com/thumb.webp',
  });
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) {
    assert.equal(forbidden.statusCode, 403);
  }

  // Missing/invalid thumbnailUrl -> 422
  const missingThumb = resolvePublicationTransition({
    existing: draft,
    nextStatus: 'ready',
    attemptId: 'attempt-1',
    actorUid: 'owner-1',
  });
  assert.equal(missingThumb.ok, false);
  if (!missingThumb.ok) {
    assert.equal(missingThumb.statusCode, 422);
  }

  // Invalid previewUrl -> 422
  const badPreview = resolvePublicationTransition({
    existing: draft,
    nextStatus: 'published',
    attemptId: 'attempt-1',
    actorUid: 'owner-1',
    thumbnailUrl: 'https://cdn.example.com/thumb.webp',
    previewUrl: 'javascript:alert(1)',
  });
  assert.equal(badPreview.ok, false);
  if (!badPreview.ok) {
    assert.equal(badPreview.statusCode, 422);
  }

  // Valid transition -> 200
  const ready = resolvePublicationTransition({
    existing: draft,
    nextStatus: 'ready',
    attemptId: 'attempt-1',
    actorUid: 'owner-1',
    thumbnailUrl: 'https://cdn.example.com/thumb.webp',
    previewUrl: 'https://cdn.example.com/preview.webp',
  });
  assert.equal(ready.ok, true);
  if (ready.ok) {
    assert.equal(ready.statusCode, 200);
    assert.equal(ready.idempotent, false);
    assert.equal(ready.next.status, 'ready');
    assert.equal(ready.next.lastAttemptId, 'attempt-1');
    assert.equal(isWallpaperPubliclyEligible(ready.next), true);
  }
});

test('resolvePublicationTransition handles idempotency, out-of-order rejection, and replacement failure preservation', () => {
  const published: PublicationRecord = {
    uploaderUid: 'owner-1',
    visibility: 'public',
    status: 'published',
    imageUrl: 'https://cdn.example.com/original-v1.jpg',
    thumbnailUrl: 'https://cdn.example.com/thumb-v1.webp',
    previewUrl: 'https://cdn.example.com/preview-v1.webp',
    lastAttemptId: 'attempt-2',
    appliedAttemptIds: ['attempt-1', 'attempt-2'],
  };

  // Duplicate delivery -> idempotent 200
  const dup = resolvePublicationTransition({
    existing: published,
    nextStatus: 'published',
    attemptId: 'attempt-2',
    actorUid: 'owner-1',
  });
  assert.equal(dup.ok, true);
  if (dup.ok) {
    assert.equal(dup.idempotent, true);
    assert.equal(dup.next.imageUrl, 'https://cdn.example.com/original-v1.jpg');
  }

  // Out-of-order stale attemptId -> 409
  const stale = resolvePublicationTransition({
    existing: published,
    nextStatus: 'failed',
    attemptId: 'attempt-1',
    actorUid: 'owner-1',
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) {
    assert.equal(stale.statusCode, 409);
  }

  // Newer replacement attempt fails -> preserves already-published public photo
  const failedReplacement = resolvePublicationTransition({
    existing: published,
    nextStatus: 'failed',
    attemptId: 'attempt-3',
    actorUid: 'owner-1',
  });
  assert.equal(failedReplacement.ok, true);
  if (failedReplacement.ok) {
    assert.equal(failedReplacement.preservedPublished, true);
    assert.equal(failedReplacement.next.visibility, 'public');
    assert.equal(failedReplacement.next.status, 'published');
    assert.equal(failedReplacement.next.imageUrl, 'https://cdn.example.com/original-v1.jpg');
    assert.equal(failedReplacement.next.thumbnailUrl, 'https://cdn.example.com/thumb-v1.webp');
    assert.equal(failedReplacement.next.previewUrl, 'https://cdn.example.com/preview-v1.webp');
    assert.equal(isWallpaperPubliclyEligible(failedReplacement.next), true);
  }

  // Failure on unpublished draft hides it
  const draft: PublicationRecord = {
    uploaderUid: 'owner-1',
    visibility: 'public',
    status: 'processing',
    imageUrl: 'https://cdn.example.com/draft.jpg',
    lastAttemptId: 'attempt-1',
  };
  const failedDraft = resolvePublicationTransition({
    existing: draft,
    nextStatus: 'failed',
    attemptId: 'attempt-2',
    actorUid: 'owner-1',
  });
  assert.equal(failedDraft.ok, true);
  if (failedDraft.ok) {
    assert.equal(failedDraft.preservedPublished, false);
    assert.equal(failedDraft.next.status, 'failed');
    assert.equal(isWallpaperPubliclyEligible(failedDraft.next), false);
  }
});

test('fetchPublicWallpapersForSeo wires isWallpaperPubliclyEligible for legacy, ready, and ineligible Firestore docs', async () => {
  const originalFetch = globalThis.fetch;
  const makeDoc = (id: string, fields: Record<string, { stringValue: string }>) => ({
    document: {
      name: `projects/p/databases/d/documents/wallpapers/${id}`,
      fields: {
        title: { stringValue: `Title ${id}` },
        uploaderName: { stringValue: 'Photographer' },
        deviceModel: { stringValue: 'Sony A7 IV' },
        visibility: { stringValue: 'public' },
        imageUrl: { stringValue: `https://cdn.example.com/${id}.jpg` },
        ...fields,
      },
    },
  });

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify([
        makeDoc('legacy-doc', {}),
        makeDoc('ready-doc', {
          status: { stringValue: 'ready' },
          thumbnailUrl: { stringValue: 'https://cdn.example.com/ready-thumb.webp' },
        }),
        makeDoc('processing-doc', { status: { stringValue: 'processing' } }),
        makeDoc('failed-doc', { status: { stringValue: 'failed' } }),
        makeDoc('bad-thumb-doc', {
          status: { stringValue: 'ready' },
          thumbnailUrl: { stringValue: 'javascript:alert(1)' },
        }),
        makeDoc('private-doc', {
          visibility: { stringValue: 'private' },
          status: { stringValue: 'published' },
        }),
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  try {
    const items = await fetchPublicWallpapersForSeo();
    assert.deepEqual(
      items.map((item) => item.id).sort(),
      ['legacy-doc', 'ready-doc'],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
