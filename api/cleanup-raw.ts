import { del, list } from '@vercel/blob';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function expirePrefix(token: string, prefix: string): Promise<number> {
  const cutoff = Date.now() - MAX_AGE_MS;
  let deleted = 0;
  let cursor: string | undefined;

  do {
    const page = await list({ prefix, token, cursor, limit: 100 });
    const expiredUrls = page.blobs
      .filter((b) => new Date(b.uploadedAt).getTime() < cutoff)
      .map((b) => b.url);

    if (expiredUrls.length > 0) {
      await del(expiredUrls, { token });
      deleted += expiredUrls.length;
    }

    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  return deleted;
}

export async function GET(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  const isVercelCron = request.headers.get('x-vercel-cron') === '1';

  if (cronSecret && authHeader !== `Bearer ${cronSecret}` && !isVercelCron) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let expiredPrivate = 0;
  let expiredStaging = 0;

  if (process.env.PRIVATE_BLOB_READ_WRITE_TOKEN) {
    expiredPrivate = await expirePrefix(process.env.PRIVATE_BLOB_READ_WRITE_TOKEN, 'raw/').catch(
      () => 0,
    );
  }

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    expiredStaging = await expirePrefix(process.env.BLOB_READ_WRITE_TOKEN, 'staging/').catch(
      () => 0,
    );
  }

  return Response.json({ ok: true, expiredPrivate, expiredStaging });
}
