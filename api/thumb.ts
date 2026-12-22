const DEFAULT_THUMB_WIDTH = 720;
const MIN_THUMB_WIDTH = 320;
const MAX_THUMB_WIDTH = 2400;

export function isPublicWallpaperBlobUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.endsWith('.public.blob.vercel-storage.com') ||
      !parsed.pathname.startsWith('/wallpapers/')
    ) {
      return null;
    }
    if (!/\.(jpg|jpeg|heic|heif|png|webp|avif)$/i.test(parsed.pathname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseThumbRequest(requestUrl: string): {
  target: URL | null;
  width: number;
  quality: number;
} {
  const reqUrl = new URL(requestUrl, 'https://localhost');
  const targetRaw = (reqUrl.searchParams.get('url') || '').trim();
  const target = isPublicWallpaperBlobUrl(targetRaw);

  const rawWidth = (reqUrl.searchParams.get('w') || '').trim();
  const requestedWidth = Number(rawWidth || String(DEFAULT_THUMB_WIDTH));
  const width = Number.isFinite(requestedWidth)
    ? Math.max(MIN_THUMB_WIDTH, Math.min(MAX_THUMB_WIDTH, Math.round(requestedWidth)))
    : DEFAULT_THUMB_WIDTH;
  const quality = width > 1200 ? 92 : width > 900 ? 88 : 78;

  return { target, width, quality };
}

export async function GET(request: Request): Promise<Response> {
  const { target, width, quality } = parseThumbRequest(request.url);

  if (!target) {
    return Response.json({ error: 'Invalid wallpaper image URL.' }, { status: 400 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const upstream = await fetch(target.toString(), { signal: controller.signal });
    if (!upstream.ok) {
      return Response.json({ error: 'Could not fetch wallpaper source.' }, { status: 502 });
    }

    const inputBuffer = Buffer.from(await upstream.arrayBuffer());
    const sharpMod = await import('sharp').catch(() => null);
    if (!sharpMod) {
      return Response.redirect(target.toString(), 302);
    }

    // Sharp strips EXIF/XMP/IPTC metadata by default while baking EXIF orientation
    const output = await sharpMod
      .default(inputBuffer)
      .rotate()
      .resize(width, width, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();

    return new Response(new Uint8Array(output), {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return Response.json({ error: 'Thumbnail generation failed.' }, { status: 500 });
  } finally {
    clearTimeout(timer);
  }
}
