import type { WallpaperItem } from '../types/wallpaper.js';

type WallpaperUrls = Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl' | 'previewUrl'>;

function clean(url: unknown): string {
  return typeof url === 'string' ? url.trim() : '';
}

function isWallpaperBlob(url: string): boolean {
  return /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\/[^\s?#]+/i.test(url);
}

/** A proxy URL is WebP even when its query names a HEIC original. */
export function isHeicUrl(url: string): boolean {
  const value = clean(url);
  if (/^data:image\/hei[cf][;,]/i.test(value)) return true;
  const path = value.split(/[?#]/, 1)[0];
  try {
    return /\.hei[cf]$/i.test(decodeURIComponent(path));
  } catch {
    return /\.hei[cf]$/i.test(path);
  }
}

export function isHeicVercelBlobUrl(url: string): boolean {
  return isWallpaperBlob(clean(url)) && isHeicUrl(url);
}

export function isBrowserRenderablePreviewUrl(url: string): boolean {
  const value = clean(url);
  if (!value || isHeicUrl(value)) return false;
  if (/^data:/i.test(value)) return /^data:image\/(jpeg|jpg|png|webp|avif|gif)[;,]/i.test(value);
  if (value.startsWith('blob:')) return value.length > 5;
  if (value.startsWith('/')) return /^\/[^/\\]/.test(value);
  try {
    const parsed = new URL(value);
    return !parsed.username && !parsed.password && (parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)));
  } catch {
    return false;
  }
}

function renderable(url?: string): string {
  const value = clean(url);
  return isBrowserRenderablePreviewUrl(value) ? value : '';
}

export function appendRetryParam(url: string, attempt: number): string {
  const value = clean(url);
  if (!value || /^(?:blob|data):/i.test(value) || !Number.isFinite(attempt) || attempt < 1) return value;
  try {
    const parsed = new URL(value, 'https://freewalls.local');
    parsed.searchParams.set('retry', String(Math.floor(attempt)));
    return value.startsWith('/') ? parsed.pathname + parsed.search + parsed.hash : parsed.href;
  } catch {
    return value;
  }
}

export function getWallpaperPreviewUrl(wallpaper: WallpaperUrls): string {
  const stored = renderable(wallpaper?.thumbnailUrl) || renderable(wallpaper?.previewUrl);
  if (stored) return stored;
  const image = clean(wallpaper?.imageUrl);
  return isWallpaperBlob(image) ? '/api/thumb?url=' + encodeURIComponent(image) + '&w=720' : renderable(image);
}

export function getWallpaperDetailUrl(wallpaper: WallpaperUrls): string {
  const original = renderable(wallpaper?.imageUrl);
  if (original) return original;
  const preview = renderable(wallpaper?.previewUrl);
  if (preview) return preview;
  const image = clean(wallpaper?.imageUrl);
  if (isHeicVercelBlobUrl(image)) return '/api/thumb?url=' + encodeURIComponent(image) + '&w=2400';
  return renderable(wallpaper?.thumbnailUrl);
}

export function getFallbackOriginalViewerUrl(wallpaper: Pick<WallpaperItem, 'imageUrl'>): string {
  return renderable(wallpaper?.imageUrl);
}
