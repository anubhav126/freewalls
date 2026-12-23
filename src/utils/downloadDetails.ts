import type { WallpaperItem } from '../types/wallpaper';
import { deriveImageFormat } from './exifDetails';
import {
  buildDownloadFilename,
  buildDownloadUrl,
  formatFileSize,
  formatResolution,
} from './wallpaperFilters';

export type DownloadVariantKey = 'original' | 'jpeg' | 'crop';

export interface DownloadCropDetailsInput {
  presetId: string;
  presetLabel: string;
  exportWidth: number;
  exportHeight: number;
  estimatedBytes: number;
  isSmallSource?: boolean;
  isDownscaledForMemory?: boolean;
}

export interface DownloadVariantDetail {
  variant: DownloadVariantKey;
  tabLabel: string;
  format: string;
  dimensions: string;
  sizeText: string;
  rawBytes: number | null;
  isEstimatedSize: boolean;
  sizePrecisionLabel: 'Exact size' | 'Est. size' | 'Size unknown';
  buttonLabel: string;
  compatibilityNote: string | null;
  available: boolean;
  disabledReason: string | null;
  downloadHref?: string;
  downloadFilename: string;
}

export type DownloadWallpaperInput = Pick<
  WallpaperItem,
  'imageUrl' | 'width' | 'height' | 'fileSizeBytes'
> &
  Partial<Pick<WallpaperItem, 'id' | 'title' | 'deviceModel'>>;

export interface BuildDownloadVariantOptionsInput {
  wallpaper: DownloadWallpaperInput | null | undefined;
  jpegConversionAvailable?: boolean;
  cachedJpegBytes?: number | null;
  cropPlan?: DownloadCropDetailsInput | null;
  cachedCropBytes?: number | null;
}

export const DOWNLOAD_VARIANT_ORDER: readonly DownloadVariantKey[] = [
  'original',
  'jpeg',
  'crop',
] as const;

const MIN_JPEG_ESTIMATE_BYTES = 1024;
const MAX_JPEG_ESTIMATE_BYTES = 80 * 1024 * 1024;
const DEFAULT_JPEG_BYTES_PER_PIXEL = 0.22;
const HEIC_TO_JPEG_RATIO = 1.75;

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeDimensions(
  width: unknown,
  height: unknown,
): { width: number; height: number } {
  if (!isPositiveFinite(width) || !isPositiveFinite(height)) {
    return { width: 0, height: 0 };
  }
  const roundedW = Math.round(width);
  const roundedH = Math.round(height);
  if (roundedW <= 0 || roundedH <= 0) {
    return { width: 0, height: 0 };
  }
  return { width: roundedW, height: roundedH };
}

function isSafeDownloadUrl(url: string): boolean {
  if (!url) return false;
  return !/^(?:javascript|vbscript|data:text\/html):/i.test(url);
}

function slugifyToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
}

function replaceExtensionWithJpg(filename: string, suffixSlug = ''): string {
  const base = filename.replace(/\.[a-z0-9]+$/i, '') || 'wallpaper';
  const cleanSuffix = suffixSlug ? `-${suffixSlug}` : '';
  return `${base}${cleanSuffix}.jpg`;
}

function resolveSizeDetails(
  exactBytes: unknown,
  estimatedBytes: number,
): Pick<
  DownloadVariantDetail,
  'rawBytes' | 'sizeText' | 'isEstimatedSize' | 'sizePrecisionLabel'
> {
  if (isPositiveFinite(exactBytes)) {
    const rounded = Math.max(1, Math.round(exactBytes));
    return {
      rawBytes: rounded,
      sizeText: formatFileSize(rounded),
      isEstimatedSize: false,
      sizePrecisionLabel: 'Exact size',
    };
  }

  if (isPositiveFinite(estimatedBytes)) {
    const rounded = Math.max(1, Math.round(estimatedBytes));
    return {
      rawBytes: rounded,
      sizeText: `~${formatFileSize(rounded)}`,
      isEstimatedSize: true,
      sizePrecisionLabel: 'Est. size',
    };
  }

  return {
    rawBytes: null,
    sizeText: '—',
    isEstimatedSize: false,
    sizePrecisionLabel: 'Size unknown',
  };
}

function buildCropCompatibilityNote(
  presetLabel: string,
  isSmallSource?: boolean,
  isDownscaledForMemory?: boolean,
): string {
  const parts = [`Locked ${presetLabel} ratio`, 'metadata stripped'];
  if (isSmallSource) {
    parts.push('small source (no upscale)');
  }
  if (isDownscaledForMemory) {
    parts.push('capped for device memory');
  }
  return parts.join(' · ');
}

/**
 * Computes a realistic, bounded byte estimate for a converted quality-0.92 JPEG copy.
 * Safely falls back to a bounded estimate from `originalBytes` (or `0` when absent)
 * if dimensions are invalid or non-positive.
 */
export function estimateJpegCopyBytes(
  width: number,
  height: number,
  originalBytes?: number,
): number {
  const dims = normalizeDimensions(width, height);
  const hasOriginalBytes = isPositiveFinite(originalBytes);

  if (dims.width <= 0 || dims.height <= 0) {
    if (!hasOriginalBytes) return 0;
    return Math.round(
      clamp(originalBytes * 1.6, MIN_JPEG_ESTIMATE_BYTES, MAX_JPEG_ESTIMATE_BYTES),
    );
  }

  const pixels = dims.width * dims.height;
  const pixelEstimate = pixels * DEFAULT_JPEG_BYTES_PER_PIXEL;

  if (hasOriginalBytes) {
    const anchored = originalBytes * HEIC_TO_JPEG_RATIO;
    const minBound = Math.max(MIN_JPEG_ESTIMATE_BYTES, pixels * 0.08);
    const maxBound = Math.min(
      MAX_JPEG_ESTIMATE_BYTES,
      Math.max(minBound, pixels * 0.65),
    );
    const blended = 0.5 * pixelEstimate + 0.5 * anchored;
    return Math.round(clamp(blended, minBound, maxBound));
  }

  return Math.round(
    clamp(pixelEstimate, MIN_JPEG_ESTIMATE_BYTES, MAX_JPEG_ESTIMATE_BYTES),
  );
}

/**
 * Builds structured download details for Original, optional JPEG copy, and optional R5 Crop
 * variants while explicitly distinguishing exact byte measurements from size estimates.
 */
export function buildDownloadVariantOptions({
  wallpaper,
  jpegConversionAvailable = false,
  cachedJpegBytes = null,
  cropPlan = null,
  cachedCropBytes = null,
}: BuildDownloadVariantOptionsInput): Record<DownloadVariantKey, DownloadVariantDetail> {
  const rawImageUrl = typeof wallpaper?.imageUrl === 'string' ? wallpaper.imageUrl.trim() : '';
  const safeTitle = typeof wallpaper?.title === 'string' ? wallpaper.title : '';
  const safeDeviceModel =
    typeof wallpaper?.deviceModel === 'string' ? wallpaper.deviceModel : '';
  const dims = normalizeDimensions(wallpaper?.width, wallpaper?.height);
  const hasValidOriginalBytes = isPositiveFinite(wallpaper?.fileSizeBytes);
  const originalRawBytes = hasValidOriginalBytes
    ? Math.max(1, Math.round(wallpaper!.fileSizeBytes))
    : null;

  const derivedFormat = deriveImageFormat(rawImageUrl);
  const originalFormat = derivedFormat === 'Original' ? 'ORIGINAL' : derivedFormat;
  const originalDimensions = formatResolution(dims.width, dims.height);
  const originalSizeText =
    originalRawBytes !== null ? formatFileSize(originalRawBytes) : '—';

  const normalizedWallpaper = {
    id: typeof wallpaper?.id === 'string' ? wallpaper.id : '',
    title: safeTitle,
    deviceModel: safeDeviceModel,
    imageUrl: rawImageUrl,
    width: dims.width,
    height: dims.height,
    fileSizeBytes: originalRawBytes ?? 0,
  } as WallpaperItem;

  const originalFilename = buildDownloadFilename(
    safeTitle,
    safeDeviceModel,
    rawImageUrl,
  );
  const originalAvailable = isSafeDownloadUrl(rawImageUrl);

  const original: DownloadVariantDetail = {
    variant: 'original',
    tabLabel: 'Original',
    format: originalFormat,
    dimensions: originalDimensions,
    sizeText: originalSizeText,
    rawBytes: originalRawBytes,
    isEstimatedSize: false,
    sizePrecisionLabel: originalRawBytes !== null ? 'Exact size' : 'Size unknown',
    buttonLabel: `Download original · ${originalFormat} · ${originalSizeText}`,
    compatibilityNote:
      originalFormat === 'HEIC' ? 'HEIC original (Apple devices)' : null,
    available: originalAvailable,
    disabledReason: originalAvailable ? null : 'Original file URL unavailable',
    downloadHref: originalAvailable ? buildDownloadUrl(normalizedWallpaper) : undefined,
    downloadFilename: originalFilename,
  };

  const jpegAvailable = Boolean(jpegConversionAvailable);
  const jpegEstimated = estimateJpegCopyBytes(
    dims.width,
    dims.height,
    originalRawBytes ?? undefined,
  );
  const jpegSize = resolveSizeDetails(cachedJpegBytes, jpegEstimated);

  const jpeg: DownloadVariantDetail = {
    variant: 'jpeg',
    tabLabel: 'JPEG',
    format: 'JPEG',
    dimensions: originalDimensions,
    ...jpegSize,
    buttonLabel: `Download JPEG copy · ${jpegSize.sizeText}`,
    compatibilityNote: 'Universal JPEG · metadata stripped',
    available: jpegAvailable,
    disabledReason: jpegAvailable
      ? null
      : originalFormat === 'JPEG'
        ? 'Original is already JPEG'
        : 'JPEG conversion unavailable in this browser',
    downloadFilename: replaceExtensionWithJpg(originalFilename),
  };

  const cropDims = cropPlan
    ? normalizeDimensions(cropPlan.exportWidth, cropPlan.exportHeight)
    : { width: 0, height: 0 };
  const cropValidDims = cropDims.width > 0 && cropDims.height > 0;
  const rawPresetLabel = typeof cropPlan?.presetLabel === 'string'
    ? cropPlan.presetLabel.trim()
    : '';
  const rawPresetId = typeof cropPlan?.presetId === 'string'
    ? cropPlan.presetId.trim()
    : '';
  const cleanPresetDisplay = (rawPresetLabel || rawPresetId || 'Preset').replace(
    /^crop\s+/i,
    '',
  );
  const cropAvailable = Boolean(cropPlan && cropValidDims);

  const cropEstimatedBytes = cropAvailable
    ? isPositiveFinite(cropPlan?.estimatedBytes)
      ? Math.round(cropPlan!.estimatedBytes)
      : estimateJpegCopyBytes(cropDims.width, cropDims.height)
    : 0;
  const cropSize = cropAvailable
    ? resolveSizeDetails(cachedCropBytes, cropEstimatedBytes)
    : resolveSizeDetails(null, 0);
  const cropPresetSlug = slugifyToken(rawPresetId || cleanPresetDisplay) || 'crop';

  const crop: DownloadVariantDetail = {
    variant: 'crop',
    tabLabel: cropPlan ? `Crop ${cleanPresetDisplay}` : 'Crop',
    format: 'JPEG',
    dimensions: cropValidDims
      ? formatResolution(cropDims.width, cropDims.height)
      : 'Original',
    ...cropSize,
    buttonLabel: cropPlan
      ? `Download ${cleanPresetDisplay} crop · ${cropSize.sizeText}`
      : `Download crop · ${cropSize.sizeText}`,
    compatibilityNote: cropPlan
      ? buildCropCompatibilityNote(
          cleanPresetDisplay,
          cropPlan.isSmallSource,
          cropPlan.isDownscaledForMemory,
        )
      : 'Locked ratio · metadata stripped',
    available: cropAvailable,
    disabledReason: !cropPlan
      ? 'Select a crop ratio to export'
      : cropValidDims
        ? null
        : 'Invalid crop export dimensions',
    downloadFilename: replaceExtensionWithJpg(originalFilename, cropPresetSlug),
  };

  return { original, jpeg, crop };
}

/**
 * Resolves the next accessible download variant for keyboard navigation
 * (`ArrowLeft` / `ArrowRight` / `Home` / `End`), skipping unavailable variants.
 */
export function resolveNextDownloadVariant(
  activeVariant: DownloadVariantKey,
  direction: 'prev' | 'next' | 'first' | 'last',
  variants: Record<DownloadVariantKey, DownloadVariantDetail>,
): DownloadVariantKey {
  const available = DOWNLOAD_VARIANT_ORDER.filter((key) =>
    Boolean(variants?.[key]?.available),
  );

  if (available.length === 0) {
    return variants?.[activeVariant] ? activeVariant : 'original';
  }
  if (available.length === 1 || direction === 'first') {
    return available[0];
  }
  if (direction === 'last') {
    return available[available.length - 1];
  }

  const currentIndex = available.indexOf(activeVariant);
  if (currentIndex === -1) {
    return direction === 'prev' ? available[available.length - 1] : available[0];
  }

  if (direction === 'next') {
    return available[(currentIndex + 1) % available.length];
  }
  return available[(currentIndex - 1 + available.length) % available.length];
}
