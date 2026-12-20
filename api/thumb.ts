function isPublicWallpaperBlobUrl(rawUrl: string): URL | null {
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

export async function GET(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const targetRaw = (reqUrl.searchParams.get('url') || '').trim();
  const target = isPublicWallpaperBlobUrl(targetRaw);

  if (!target) {
    return Response.json({ error: 'Invalid wallpaper image URL.' }, { status: 400 });
  }

  const requestedWidth = Number(reqUrl.searchParams.get('w') || '720');
  const width = Number.isFinite(requestedWidth)
    ? Math.max(320, Math.min(960, Math.round(requestedWidth)))
    : 720;

  try {
    const upstream = await fetch(target.toString());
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
      .webp({ quality: 78 })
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
  }
}
