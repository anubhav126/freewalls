import type { WallpaperItem } from '../types/wallpaper';

const VERCEL_BLOB_HOST_RE =
  /^[a-z0-9-]+(\.[a-z0-9-]+)*\.public\.blob\.vercel-storage\.com$/i;
const VERCEL_BLOB_WALLPAPER_PATH_RE =
  /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\//i;
const HEIC_EXTENSION_RE = /\.(heic|heif)$/i;

/**
 * Returns true if the URL points to a `.heic`/`.heif` original stored under `/wallpapers/`
 * on Vercel Blob storage, so detail and preview views can transcode it via `/api/thumb`.
 */
export function isHeicVercelBlobUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'https:' ||
      !VERCEL_BLOB_HOST_RE.test(parsed.hostname) ||
      !parsed.pathname.startsWith('/wallpapers/')
    ) {
      return false;
    }
    let decodedPathname = parsed.pathname;
    try {
      decodedPathname = decodeURIComponent(parsed.pathname);
    } catch {
      // Fall back to raw pathname when percent-encoding is malformed
    }
    return HEIC_EXTENSION_RE.test(decodedPathname);
  } catch {
    return false;
  }
}

/**
 * Returns a fast 720px WebP thumbnail URL for every wallpaper:
 * uses the stored `thumbnailUrl` when present, or routes legacy Vercel Blob originals
 * through the edge-cached `/api/thumb` endpoint so the gallery never stalls on large files.
 */
export function getWallpaperPreviewUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl'>,
): string {
  const thumbnailUrl =
    typeof wallpaper?.thumbnailUrl === 'string' ? wallpaper.thumbnailUrl.trim() : '';
  if (thumbnailUrl) {
    return thumbnailUrl;
  }
  const imageUrl = typeof wallpaper?.imageUrl === 'string' ? wallpaper.imageUrl.trim() : '';
  if (imageUrl && VERCEL_BLOB_WALLPAPER_PATH_RE.test(imageUrl)) {
    return `/api/thumb?url=${encodeURIComponent(imageUrl)}&w=720`;
  }
  return imageUrl;
}

/**
 * Returns the highest-quality browser-renderable URL for detail and lightbox views:
 * converts `.heic`/`.heif` Vercel Blob originals to a 2400px WebP via `/api/thumb`,
 * and returns the full-resolution `imageUrl` directly for JPG, PNG, WebP, AVIF, and local uploads.
 */
export function getWallpaperDetailUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl'>,
): string {
  const imageUrl = typeof wallpaper?.imageUrl === 'string' ? wallpaper.imageUrl.trim() : '';
  const thumbnailUrl =
    typeof wallpaper?.thumbnailUrl === 'string' ? wallpaper.thumbnailUrl.trim() : '';

  if (!imageUrl) {
    return thumbnailUrl;
  }

  if (isHeicVercelBlobUrl(imageUrl)) {
    return `/api/thumb?url=${encodeURIComponent(imageUrl)}&w=2400`;
  }

  return imageUrl;
}
