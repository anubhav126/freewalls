import type { WallpaperItem } from '../types/wallpaper';
import { buildDownloadFilename, buildDownloadUrl } from './wallpaperFilters';

function clickAnchor(href: string, downloadFilename?: string, openInNewTab = false): void {
  const link = document.createElement('a');
  link.href = href;
  if (downloadFilename) {
    link.download = downloadFilename;
  }
  if (openInNewTab) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Triggers a full-resolution wallpaper download for both same-origin legacy
 * `/api/uploads/` files and cross-origin Firebase Storage URLs.
 */
export async function downloadWallpaperFile(wallpaper: WallpaperItem): Promise<void> {
  const filename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );

  if (wallpaper.imageUrl.startsWith('/api/uploads/')) {
    clickAnchor(buildDownloadUrl(wallpaper), filename);
    return;
  }

  // Cross-origin Firebase Storage URLs ignore the HTML `download` attribute unless fetched as a Blob
  try {
    const response = await fetch(wallpaper.imageUrl, { mode: 'cors' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    clickAnchor(blobUrl, filename);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch {
    const isVercelBlob = wallpaper.imageUrl.includes('.public.blob.vercel-storage.com/');
    const fallbackUrl = isVercelBlob
      ? `${wallpaper.imageUrl}${wallpaper.imageUrl.includes('?') ? '&' : '?'}download=1`
      : wallpaper.imageUrl;
    clickAnchor(fallbackUrl, undefined, true);
  }
}
