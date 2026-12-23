import type { WallpaperItem } from '../types/wallpaper';
import { buildDownloadFilename, buildDownloadUrl } from './wallpaperFilters';

const BLOB_REVOKE_DELAY_MS = 10_000;
const FETCH_TIMEOUT_MS = 30_000;

function clickAnchor(href: string, downloadFilename?: string, openInNewTab = false): void {
  if (!href || typeof document === 'undefined' || !document.body) {
    return;
  }

  const link = document.createElement('a');
  link.href = href;
  if (downloadFilename) {
    link.download = downloadFilename;
  }
  if (openInNewTab) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }

  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }
}

function buildFallbackDownloadUrl(imageUrl: string): string {
  const isVercelBlob = imageUrl.includes('.public.blob.vercel-storage.com/');
  if (!isVercelBlob || imageUrl.includes('download=1')) {
    return imageUrl;
  }
  return `${imageUrl}${imageUrl.includes('?') ? '&' : '?'}download=1`;
}

function scheduleBlobRevoke(blobUrl: string): void {
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
    return;
  }
  globalThis.setTimeout(() => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore cleanup errors if the object URL was already revoked.
    }
  }, BLOB_REVOKE_DELAY_MS);
}

export function downloadGeneratedWallpaper(blob: Blob, filename: string): boolean {
  if (!blob.size || typeof document === 'undefined' || !document.body) return false;
  const url = URL.createObjectURL(blob);
  try {
    clickAnchor(url, filename);
    return true;
  } finally {
    scheduleBlobRevoke(url);
  }
}

/**
 * Triggers a full-resolution wallpaper download for both same-origin legacy
 * `/api/uploads/` files and cross-origin storage URLs without navigating away.
 */
export async function downloadWallpaperFile(wallpaper: WallpaperItem): Promise<void> {
  const imageUrl = typeof wallpaper?.imageUrl === 'string' ? wallpaper.imageUrl.trim() : '';
  if (!imageUrl || typeof document === 'undefined' || !document.body) {
    return;
  }

  const normalizedWallpaper: WallpaperItem = {
    ...wallpaper,
    title: typeof wallpaper.title === 'string' ? wallpaper.title : '',
    deviceModel: typeof wallpaper.deviceModel === 'string' ? wallpaper.deviceModel : '',
    imageUrl,
  };

  const filename = buildDownloadFilename(
    normalizedWallpaper.title,
    normalizedWallpaper.deviceModel,
    normalizedWallpaper.imageUrl,
  );
  const downloadUrl = buildDownloadUrl(normalizedWallpaper);

  if (imageUrl.startsWith('/api/uploads/')) {
    clickAnchor(downloadUrl, filename);
    return;
  }

  // Cross-origin URLs ignore the HTML `download` attribute unless fetched as a Blob.
  try {
    if (
      typeof fetch !== 'function' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      throw new Error('Blob download is unavailable in this environment');
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timeoutId = controller
      ? globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
      : undefined;

    let blob: Blob;
    try {
      const response = await fetch(downloadUrl, {
        mode: 'cors',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      blob = await response.blob();
      if (blob && typeof blob.size === 'number' && blob.size === 0) {
        throw new Error('Empty wallpaper response');
      }
    } finally {
      if (timeoutId !== undefined) {
        globalThis.clearTimeout(timeoutId);
      }
    }

    const blobUrl = URL.createObjectURL(blob);
    try {
      clickAnchor(blobUrl, filename);
    } finally {
      scheduleBlobRevoke(blobUrl);
    }
  } catch {
    clickAnchor(buildFallbackDownloadUrl(imageUrl), undefined, true);
  }
}
