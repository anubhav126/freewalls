import assert from 'node:assert/strict';
import test from 'node:test';
import { GET } from '../../api/render';

function photo(id: string, uploaderUid: string, visibility = 'public', status = 'published') {
  const values = {
    uploaderUid,
    uploaderName: 'A < B',
    title: id,
    deviceModel: 'Camera',
    imageUrl: '/api/uploads/fixture.jpg',
    visibility,
    status,
  };
  return {
    document: {
      name: `projects/test/databases/test/documents/wallpapers/${id}`,
      fields: Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, { stringValue: value }]),
      ),
    },
  };
}

test('photographer SSR renders only public photos for the requested account and preserves the URL on failure', async (t) => {
  const queryCalls: RequestInit[] = [];
  let mode: 'success' | 'empty' | 'failure' = 'success';
  t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    if (!url.endsWith(':runQuery')) return new Response('', { status: 404 });
    if (options) queryCalls.push(options);
    if (mode === 'failure') return new Response(null, { status: 503 });
    return Response.json(
      mode === 'empty'
        ? []
        : [
            photo('public-photo', 'owner'),
            photo('private-photo', 'owner', 'private'),
            photo('failed-photo', 'owner', 'public', 'failed'),
            photo('different-owner', 'somebody-else'),
          ],
    );
  });

  const request = (id: string) =>
    new Request(
      `http://localhost/api/render?${new URLSearchParams({ route: 'photographer', id })}`,
    );

  const profile = await GET(request('owner'));
  assert.equal(profile.status, 200);
  const html = await profile.text();
  assert.match(html, /A &lt; B/);
  assert.match(html, /canonical" href="https:\/\/freewalls\.vercel\.app\/photographer\/owner"/);
  assert.match(html, /\/wallpaper\/public-photo/);
  assert.doesNotMatch(html, /private-photo|failed-photo|different-owner/);
  const queryBody = JSON.parse(String(queryCalls[0]?.body));
  assert.deepEqual(
    queryBody.structuredQuery.where.compositeFilter.filters.map(
      (entry: { fieldFilter: { value: unknown } }) => entry.fieldFilter.value,
    ),
    [{ stringValue: 'public' }, { stringValue: 'owner' }],
  );

  const invalid = await GET(request('bad/id'));
  assert.equal(invalid.status, 404);
  assert.equal(queryCalls.length, 1);

  mode = 'empty';
  const missing = await GET(request('unknown'));
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /noindex/);

  mode = 'failure';
  const failed = await GET(request('owner'));
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('Location'), null);
  assert.match(await failed.text(), /temporarily unavailable/);
});
