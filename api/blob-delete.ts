import { del } from '@vercel/blob';
import { verifyFirebaseUser } from './_lib/firebaseServer.js';

function isOwnedWallpaperBlob(rawUrl: string, uid: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const expectedPrefix = `/wallpapers/${uid}/`;
    const remainder = parsed.pathname.startsWith(expectedPrefix)
      ? parsed.pathname.slice(expectedPrefix.length)
      : '';
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.endsWith('.public.blob.vercel-storage.com') ||
      !/^[a-zA-Z0-9._-]+\.(jpg|jpeg|heic|heif|png|webp|avif)$/i.test(remainder)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ deleted: false });
  }

  let uid: string;
  try {
    uid = await verifyFirebaseUser(request);
  } catch {
    return Response.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let rawUrl = '';
  let rawThumbUrl = '';
  try {
    const body = (await request.json()) as { url?: unknown; thumbnailUrl?: unknown };
    rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
    rawThumbUrl = typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl.trim() : '';
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const ownedPrimary = rawUrl ? isOwnedWallpaperBlob(rawUrl, uid) : null;
  if (!ownedPrimary) {
    return Response.json({ error: 'Forbidden blob URL.' }, { status: 403 });
  }

  const targets = [ownedPrimary];
  if (rawThumbUrl) {
    const ownedThumb = isOwnedWallpaperBlob(rawThumbUrl, uid);
    if (ownedThumb) targets.push(ownedThumb);
  }

  try {
    await del(targets);
    return Response.json({ deleted: true });
  } catch {
    return Response.json({ error: 'Could not delete blob.' }, { status: 500 });
  }
}
