import type { WallpaperItem } from '../types/wallpaper';
import { formatFileSize } from './wallpaperFilters';

const SUPPORTED_EXACT_EXTENSIONS = new Set(['png', 'webp', 'avif', 'dng', 'raw']);

/**
 * Resolves a human-readable resolution tier label from positive finite pixel dimensions.
 */
export function getResolutionTierLabel(width: number, height: number): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const longEdge = Math.max(width, height);
  if (longEdge >= 5000) return '5K+';
  if (longEdge >= 3600) return '4K';
  if (longEdge >= 2400) return 'QHD';
  if (longEdge >= 1600) return 'FULL HD';
  return 'HD';
}

/**
 * Builds the concise mobile detail modal eyebrow from orientation and verified dimensions.
 */
export function formatDetailEyebrow(
  orientation: WallpaperItem['orientation'] | string | null | undefined,
  width: number,
  height: number,
): string {
  const cleanOrientation = typeof orientation === 'string' ? orientation.trim().toUpperCase() : '';
  const orientationLabel = cleanOrientation || 'WALLPAPER';
  const tier = getResolutionTierLabel(width, height);
  return tier ? `${orientationLabel} · ${tier}` : orientationLabel;
}

/**
 * Extracts a normalized image format label from a file URL without throwing on malformed percent encodings.
 */
export function inferImageFormatLabel(imageUrl: string | null | undefined): string | null {
  const normalizedUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (!normalizedUrl) return null;

  if (normalizedUrl.toLowerCase().startsWith('data:image/')) {
    const mimeSubtype = normalizedUrl.slice(11).split(/[;,]/)[0]?.toLowerCase() ?? '';
    if (mimeSubtype === 'jpeg' || mimeSubtype === 'jpg') return 'JPEG';
    if (mimeSubtype === 'heic' || mimeSubtype === 'heif') return 'HEIC';
    if (mimeSubtype === 'tiff' || mimeSubtype === 'tif') return 'TIFF';
    if (SUPPORTED_EXACT_EXTENSIONS.has(mimeSubtype)) return mimeSubtype.toUpperCase();
    return null;
  }

  const withoutQuery = normalizedUrl.split(/[?#]/)[0] ?? '';
  if (!withoutQuery) return null;

  let decodedPath = withoutQuery;
  try {
    decodedPath = decodeURIComponent(withoutQuery);
  } catch {
    decodedPath = withoutQuery;
  }

  const match = decodedPath.match(/\.([a-zA-Z0-9]{2,5})$/);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'JPEG';
  if (ext === 'heic' || ext === 'heif') return 'HEIC';
  if (ext === 'tif' || ext === 'tiff') return 'TIFF';
  if (SUPPORTED_EXACT_EXTENSIONS.has(ext)) {
    return ext.toUpperCase();
  }
  return null;
}

/**
 * Formats the primary mobile download button label from URL format and file size.
 */
export function formatDownloadActionLabel(
  imageUrl: string | null | undefined,
  fileSizeBytes: number,
): string {
  const format = inferImageFormatLabel(imageUrl);
  const size = formatFileSize(fileSizeBytes);
  const meta = [format, size !== '—' ? size : null].filter(Boolean);
  return meta.length > 0 ? `Download · ${meta.join(' · ')}` : 'Download';
}

/**
 * Formats a bounded non-negative count with singular/plural grammar.
 */
export function formatCountLabel(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return `${safe} ${safe === 1 ? singular : plural}`;
}

/**
 * Formats the mobile ProfileView inline stats summary line.
 */
export function formatProfileStatsSummary(
  uploadsCount: number,
  totalDownloads: number,
  savedCount: number,
): string {
  const safeSaved = Number.isFinite(savedCount) ? Math.max(0, Math.floor(savedCount)) : 0;
  return `${formatCountLabel(uploadsCount, 'upload')} · ${formatCountLabel(totalDownloads, 'download')} · ${safeSaved} saved`;
}
