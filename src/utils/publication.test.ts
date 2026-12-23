import assert from 'node:assert/strict';
import test from 'node:test';
import { ownsWallpaperForUpload } from '../../api/_lib/firebaseServer';
import {
  hasPublicationMedia,
  isPublicWallpaper,
  ownsPublicationAttempt,
} from './publication';
import * as native from '../../mobile/src/utils/publication';

const imageUrl = 'https://project.public.blob.vercel-storage.com/wallpapers/alice/clean-id.heic';
const thumbnailUrl = 'https://project.public.blob.vercel-storage.com/wallpapers/alice/thumb-id.webp';
const previewUrl = 'https://project.public.blob.vercel-storage.com/wallpapers/alice/preview-id.webp';
const media = { imageUrl, thumbnailUrl, previewUrl };

test('public publication requires a complete media set while legacy photos remain visible', () => {
  for (const publication of [{ hasPublicationMedia, isPublicWallpaper }, native]) {
    assert.equal(publication.hasPublicationMedia(media), true);
    assert.equal(publication.hasPublicationMedia({
      imageUrl: '/api/uploads/example.jpg',
      thumbnailUrl: '/api/uploads/thumb-example.webp',
      previewUrl: '/api/uploads/preview-example.webp',
    }), true);
    assert.equal(publication.isPublicWallpaper({ visibility: 'public', imageUrl }), true);
    assert.equal(publication.isPublicWallpaper({ visibility: 'public', status: 'published', imageUrl }), true);
    const draft = { visibility: 'public', status: 'published', publicationAttempt: 'attempt-two' };
    assert.equal(publication.isPublicWallpaper({ ...draft, ...media }), true);
    assert.equal(publication.isPublicWallpaper({ ...draft, ...media, visibility: 'private' }), false);
    assert.equal(publication.isPublicWallpaper({ ...draft, ...media, status: 'processing' }), false);
    assert.equal(publication.isPublicWallpaper({ ...draft, ...media, status: 'failed' }), false);
    assert.equal(publication.isPublicWallpaper({ ...draft, ...media, status: 'unexpected' }), false);
    assert.equal(publication.isPublicWallpaper({ ...draft, ...media, publicationAttempt: '' }), false);
    for (const unusable of [undefined, null, '', ' ', 'https://invalid.example/preview.webp', thumbnailUrl]) {
      assert.equal(publication.isPublicWallpaper({ ...draft, ...media, previewUrl: unusable }), false);
    }
    assert.equal(publication.isPublicWallpaper({ visibility: 'public', imageUrl: ' ' }), false);
    assert.equal(publication.hasPublicationMedia({ ...media, previewUrl: imageUrl }), false);
  }
});

test('only the current private processing attempt can be finalized or marked failed', () => {
  const current = {
    uploaderUid: 'alice',
    visibility: 'private',
    status: 'processing',
    publicationAttempt: 'attempt-two',
  };
  for (const owns of [ownsPublicationAttempt, native.ownsPublicationAttempt]) {
    assert.equal(owns(current, 'alice', 'attempt-two'), true);
    assert.equal(owns(current, 'bob', 'attempt-two'), false);
    assert.equal(owns(current, 'alice', 'attempt-one'), false);
    assert.equal(owns(current, 'alice', ''), false);
    assert.equal(owns({ ...current, status: 'failed' }, 'alice', 'attempt-two'), false);
    assert.equal(owns({ ...current, status: 'published', visibility: 'public' }, 'alice', 'attempt-two'), false);
  }
});

test('upload ownership reads Firestore with the caller token and fails closed', async (t) => {
  const request = new Request('https://freewalls.example/api/process-upload', {
    headers: { Authorization: 'Bearer fixture-token' },
  });
  const ownerDoc = (uid: string) => Response.json({ fields: { uploaderUid: { stringValue: uid } } });
  const mock = t.mock.method(globalThis, 'fetch', async () => ownerDoc('alice'));
  assert.equal(await ownsWallpaperForUpload(request, 'wallpaper-id', 'alice'), true);
  assert.equal(await ownsWallpaperForUpload(request, 'wallpaper-id', 'bob'), false);
  assert.equal(await ownsWallpaperForUpload(request, 'bad/path', 'alice'), false);
  assert.equal(await ownsWallpaperForUpload(new Request(request.url), 'wallpaper-id', 'alice'), false);
  assert.equal(mock.mock.callCount(), 2);
  assert.match(String(mock.mock.calls[0].arguments[0]), /\/documents\/wallpapers\/wallpaper-id$/);
  const options = mock.mock.calls[0].arguments[1] as RequestInit;
  assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture-token');
  for (const status of [401, 403, 404]) {
    mock.mock.mockImplementationOnce(async () => new Response(null, { status }));
    assert.equal(await ownsWallpaperForUpload(request, 'wallpaper-id', 'alice'), false);
  }
  mock.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  await assert.rejects(ownsWallpaperForUpload(request, 'wallpaper-id', 'alice'), /Could not verify/);
});
