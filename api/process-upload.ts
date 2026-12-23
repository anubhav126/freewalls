import { MediaDecodeHttpError } from './_lib/heicDecoder.js';
import crypto from 'node:crypto';
import { del, get, put } from '@vercel/blob';
import { ownsWallpaperForUpload, verifyFirebaseUser } from './_lib/firebaseServer.js';
import { sanitizeAndVerifyImage } from './_lib/locationSanitizer.js';
import { generateCleanDerivatives } from './_lib/thumbnailer.js';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function isOwnedBlobUrl(rawUrl: string, uid: string, expectedPrefix: 'raw' | 'staging'): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const isPrivateHost = parsed.hostname.endsWith('.private.blob.vercel-storage.com');
    const isPublicHost = parsed.hostname.endsWith('.public.blob.vercel-storage.com');
    if (expectedPrefix === 'raw' && !isPrivateHost) return null;
    if (expectedPrefix !== 'raw' && !isPublicHost) return null;

    const prefix = `/${expectedPrefix}/${uid}/`;
    if (!parsed.pathname.startsWith(prefix)) return null;
    const remainder = parsed.pathname.slice(prefix.length);
    if (!/^[a-zA-Z0-9._-]+\.(jpg|jpeg|heic|heif|png|webp)$/i.test(remainder)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function readStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > MAX_UPLOAD_BYTES) {
        throw new Error('Image exceeds the 25 MB upload limit.');
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export async function POST(request: Request): Promise<Response> {
  const publicToken = process.env.BLOB_READ_WRITE_TOKEN;
  const privateToken = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;

  if (!publicToken) {
    return Response.json(
      { error: 'Vercel Blob storage is not configured on this server.' },
      { status: 503 },
    );
  }

  let uid: string;
  try {
    uid = await verifyFirebaseUser(request);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Authentication required.' },
      { status: 401 },
    );
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  let rawBytes: Uint8Array | null = null;
  let rawBlobUrlToDelete: { url: string; token: string } | null = null;
  let wallpaperId = (request.headers.get('x-wallpaper-id') || '').trim();
  try {
    if (contentType.includes('application/json')) {
      const body = (await request.json()) as {
        rawBlobUrl?: unknown;
        wallpaperId?: unknown;
      };
      const rawUrlStr = typeof body.rawBlobUrl === 'string' ? body.rawBlobUrl.trim() : '';
      if (typeof body.wallpaperId === 'string') wallpaperId = body.wallpaperId.trim();
      const privateUrl = privateToken ? isOwnedBlobUrl(rawUrlStr, uid, 'raw') : null;
      const stagingUrl = !privateUrl ? isOwnedBlobUrl(rawUrlStr, uid, 'staging') : null;
      const targetUrl = privateUrl || stagingUrl;

      if (!targetUrl) {
        return Response.json({ error: 'Invalid or unauthorized upload source URL.' }, { status: 400 });
      }

      rawBlobUrlToDelete = { url: targetUrl.toString(), token: privateUrl ? privateToken! : publicToken };
      if (wallpaperId && !(await ownsWallpaperForUpload(request, wallpaperId, uid))) {
        return Response.json({ error: 'You cannot update this wallpaper.' }, { status: 403 });
      }

      if (privateUrl && privateToken) {
        const blobRes = await get(privateUrl.toString(), {
          access: 'private',
          token: privateToken,
        });
        if (!blobRes || blobRes.statusCode !== 200 || !blobRes.stream) {
          throw new Error('Raw upload could not be retrieved from private storage.');
        }
        rawBytes = await readStreamBytes(blobRes.stream);
      } else if (stagingUrl) {
        const res = await fetch(stagingUrl.toString());
        if (!res.ok) {
          throw new Error('Staged upload could not be read for sanitization.');
        }
        if (!res.body) throw new Error('The staged photo is empty.');
        rawBytes = await readStreamBytes(res.body);
      }
    } else {
      // Direct binary / multipart body (for payloads <= 4.5 MB, raw bytes stay strictly in RAM)
      if (contentType.includes('multipart/form-data')) {
        const form = await request.formData();
        const file = form.get('file');
        const wid = form.get('wallpaperId');
        if (typeof wid === 'string') wallpaperId = wid.trim();

        if (!(file instanceof File)) {
          return Response.json({ error: 'Missing image file.' }, { status: 400 });
        }
        rawBytes = new Uint8Array(await file.arrayBuffer());
      } else {
        rawBytes = new Uint8Array(await request.arrayBuffer());
      }

      if (wallpaperId && !(await ownsWallpaperForUpload(request, wallpaperId, uid))) {
        return Response.json({ error: 'You cannot update this wallpaper.' }, { status: 403 });
      }
    }

    if (!rawBytes || rawBytes.length === 0 || rawBytes.length > MAX_UPLOAD_BYTES) {
      throw new Error('Photo must be between 1 byte and 25 MB.');
    }

    // Step 2 & 3: Losslessly strip GPS/XMP/IPTC location tags & re-read to verify
    const sanitized = sanitizeAndVerifyImage(rawBytes);

    // Step 4: Generate compressed metadata-free WebP thumbnail and larger preview derivatives
    const { thumbnail, preview } = await generateCleanDerivatives(sanitized.buffer);

    const id = crypto.randomUUID();
    const save = (prefix: string, image: { buffer: Uint8Array; ext: string; mime: string }) =>
      put(`wallpapers/${uid}/${prefix}-${id}.${image.ext}`, Buffer.from(image.buffer), {
        access: 'public',
        token: publicToken,
        contentType: image.mime,
        addRandomSuffix: false,
        cacheControlMaxAge: 31536000,
      });
    const uploads = await Promise.allSettled([
      save('clean', sanitized), save('thumb', thumbnail), save('preview', preview),
    ]);
    const [original, small, large] = uploads;
    if (original.status !== 'fulfilled' || small.status !== 'fulfilled' || large.status !== 'fulfilled') {
      const partial = uploads.flatMap(upload => upload.status === 'fulfilled' ? [upload.value.url] : []);
      if (partial.length) await del(partial, { token: publicToken }).catch(() => {});
      throw new MediaDecodeHttpError(500, 'Could not save the wallpaper and previews.');
    }
    const cleanBlob = original.value;
    const thumbnailUrl = small.value.url;
    const previewUrl = large.value.url;

    return Response.json({
      imageUrl: cleanBlob.url,
      thumbnailUrl,
      previewUrl,
      fileSizeBytes: sanitized.buffer.length,
      mimeType: sanitized.mime,
      status: 'processed',
      strippedCount: sanitized.strippedFields.length,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to sanitize and verify uploaded image.';
    return Response.json({ error: message, status: 'failed' }, { status: err instanceof MediaDecodeHttpError ? err.status : 422 });
  } finally {
    // Step 5: Always delete the raw/staging upload immediately
    if (rawBlobUrlToDelete) {
      await del(rawBlobUrlToDelete.url, { token: rawBlobUrlToDelete.token }).catch(() => {});
    }
  }
}
