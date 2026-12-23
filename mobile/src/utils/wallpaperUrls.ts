import type { WallpaperItem } from '../types/wallpaper';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://freewalls.vercel.app'
).replace(/\/+$/, '');

const VERCEL_BLOB_WALLPAPER_PATH_RE =
  /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\/[^\s?#]+/i;

function cleanUrl(url: unknown): string {
  return typeof url === 'string' ? url.trim() : '';
}

function isHeicUrl(url: string): boolean {
  const value = cleanUrl(url);
  if (/^data:image\/hei[cf][;,]/i.test(value)) return true;
  const path = value.split(/[?#]/, 1)[0];
  try {
    return /\.hei[cf]$/i.test(decodeURIComponent(path));
  } catch {
    return /\.hei[cf]$/i.test(path);
  }
}

function isSafeMobileUrl(url: string): boolean {
  const value = cleanUrl(url);
  if (!value) return false;
  if (/^data:/i.test(value)) return /^data:image\/(jpeg|jpg|png|webp|avif|gif|heic|heif)[;,]/i.test(value);
  if (/^(file|content|ph|assets-library):\/\//i.test(value)) return true;
  if (value.startsWith('/')) return /^\/[^/\\]/.test(value);
  try {
    const parsed = new URL(value);
    return !parsed.username && !parsed.password && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
  } catch {
    return false;
  }
}

function validDerivative(url: unknown): string {
  const value = cleanUrl(url);
  return value && !isHeicUrl(value) && isSafeMobileUrl(value) ? value : '';
}

/**
 * Returns a fast 720px WebP thumbnail URL for every wallpaper:
 * uses the stored `thumbnailUrl` when present, or routes legacy Vercel Blob originals
 * through the edge-cached `/api/thumb` endpoint so the home grid never stalls on 10 MB+ files.
 */
export function getWallpaperPreviewUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl' | 'previewUrl'>,
  apiBaseUrl: string = API_BASE_URL,
): string {
  const baseUrl = (cleanUrl(apiBaseUrl) || API_BASE_URL).replace(/\/+$/, '');
  const stored = validDerivative(wallpaper?.thumbnailUrl) || validDerivative(wallpaper?.previewUrl);
  if (stored) return stored;
  const imageUrl = cleanUrl(wallpaper?.imageUrl);
  if (imageUrl && VERCEL_BLOB_WALLPAPER_PATH_RE.test(imageUrl)) {
    return `${baseUrl}/api/thumb?url=${encodeURIComponent(imageUrl)}&w=720`;
  }
  return isSafeMobileUrl(imageUrl) ? imageUrl : '';
}

/**
 * Returns the full-resolution wallpaper URL for detail view and zoom lightbox on mobile,
 * using the stored WebP for HEIC where devices may lack native decoding.
 */
export function getWallpaperDetailUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl' | 'previewUrl'>,
  apiBaseUrl: string = API_BASE_URL,
): string {
  const rawFullUrl = cleanUrl(wallpaper?.imageUrl);
  const fullUrl = isSafeMobileUrl(rawFullUrl) ? rawFullUrl : '';
  const preview = validDerivative(wallpaper?.previewUrl);
  if (preview && isHeicUrl(fullUrl)) return preview;
  return fullUrl || getWallpaperPreviewUrl(wallpaper, apiBaseUrl);
}
