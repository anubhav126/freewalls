import type { WallpaperItem } from '../types/wallpaper';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://freewalls.vercel.app'
).replace(/\/+$/, '');

const VERCEL_BLOB_WALLPAPER_PATH_RE =
  /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\//i;

/**
 * Returns a fast 720px WebP thumbnail URL for every wallpaper:
 * uses the stored `thumbnailUrl` when present, or routes legacy Vercel Blob originals
 * through the edge-cached `/api/thumb` endpoint so the home grid never stalls on 10 MB+ files.
 */
export function getWallpaperPreviewUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl' | 'previewUrl'>,
  apiBaseUrl: string = API_BASE_URL,
): string {
  const baseUrl = apiBaseUrl.replace(/\/+$/, '');
  const thumbnailUrl =
    typeof wallpaper?.thumbnailUrl === 'string' ? wallpaper.thumbnailUrl.trim() : '';
  if (thumbnailUrl) return thumbnailUrl;
  const preview = typeof wallpaper?.previewUrl === 'string' ? wallpaper.previewUrl.trim() : '';
  if (preview) return preview;
  const imageUrl = typeof wallpaper?.imageUrl === 'string' ? wallpaper.imageUrl.trim() : '';
  if (imageUrl && VERCEL_BLOB_WALLPAPER_PATH_RE.test(imageUrl)) {
    return `${baseUrl}/api/thumb?url=${encodeURIComponent(imageUrl)}&w=720`;
  }
  return imageUrl;
}

/**
 * Returns the full-resolution wallpaper URL for detail view and zoom lightbox on mobile,
 * using the stored WebP for HEIC where devices may lack native decoding.
 */
export function getWallpaperDetailUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl' | 'previewUrl'>,
  apiBaseUrl: string = API_BASE_URL,
): string {
  const fullUrl = typeof wallpaper?.imageUrl === 'string' ? wallpaper.imageUrl.trim() : '';
  const preview = typeof wallpaper?.previewUrl === 'string' ? wallpaper.previewUrl.trim() : '';
  if (preview && /\.hei[cf](?:[?#]|$)/i.test(fullUrl)) return preview;
  return fullUrl || getWallpaperPreviewUrl(wallpaper, apiBaseUrl);
}
