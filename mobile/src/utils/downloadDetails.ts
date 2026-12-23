import type { WallpaperItem } from '../types/wallpaper';
import { inferImageFormatLabel } from './phase3Display';
import { formatFileSize, formatResolution } from './wallpaperFilters';
import type { CropPlan, CropPresetId } from './cropExport';

export type DownloadVariantKey = 'original' | 'jpeg' | 'crop';

export interface WallpaperDownloadRequest {
  variant: DownloadVariantKey;
  cropPreset?: CropPresetId;
  offsetX?: number;
  offsetY?: number;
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
}

export interface BuildDownloadVariantOptionsInput {
  wallpaper: WallpaperItem | null | undefined;
  jpegConversionAvailable?: boolean;
  cachedJpegBytes?: number | null;
  cropPlan?: CropPlan | null;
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
  return roundedW > 0 && roundedH > 0
    ? { width: roundedW, height: roundedH }
    : { width: 0, height: 0 };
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

export function buildDownloadVariantOptions({
  wallpaper,
  jpegConversionAvailable = false,
  cachedJpegBytes = null,
  cropPlan = null,
  cachedCropBytes = null,
}: BuildDownloadVariantOptionsInput): Record<DownloadVariantKey, DownloadVariantDetail> {
  const dims = normalizeDimensions(wallpaper?.width, wallpaper?.height);
  const originalBytes = isPositiveFinite(wallpaper?.fileSizeBytes)
    ? Math.max(1, Math.round(wallpaper!.fileSizeBytes))
    : null;
  const format = inferImageFormatLabel(wallpaper?.imageUrl) ?? 'ORIGINAL';
  const originalDimensions = formatResolution(dims.width, dims.height);
  const originalSize = originalBytes !== null ? formatFileSize(originalBytes) : '—';
  const originalAvailable = Boolean(wallpaper?.imageUrl?.trim());

  const original: DownloadVariantDetail = {
    variant: 'original',
    tabLabel: 'Original',
    format,
    dimensions: originalDimensions,
    sizeText: originalSize,
    rawBytes: originalBytes,
    isEstimatedSize: false,
    sizePrecisionLabel: originalBytes !== null ? 'Exact size' : 'Size unknown',
    buttonLabel: `Download original · ${format} · ${originalSize}`,
    compatibilityNote: format === 'HEIC' ? 'HEIC original (Apple devices)' : null,
    available: originalAvailable,
    disabledReason: originalAvailable ? null : 'Original file URL unavailable',
  };

  const jpegEstimated = estimateJpegCopyBytes(
    dims.width,
    dims.height,
    originalBytes ?? undefined,
  );
  const jpegSize = resolveSizeDetails(cachedJpegBytes, jpegEstimated);
  const jpegAvailable = Boolean(jpegConversionAvailable);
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
      : format === 'JPEG'
        ? 'Original is already JPEG'
        : 'JPEG conversion unavailable',
  };

  const cropDims = normalizeDimensions(cropPlan?.exportWidth, cropPlan?.exportHeight);
  const cropAvailable = Boolean(cropPlan && cropDims.width > 0 && cropDims.height > 0);
  const cropEstimated = cropAvailable
    ? isPositiveFinite(cropPlan?.estimatedBytes)
      ? Math.round(cropPlan!.estimatedBytes)
      : estimateJpegCopyBytes(cropDims.width, cropDims.height)
    : 0;
  const cropSize = cropAvailable
    ? resolveSizeDetails(cachedCropBytes, cropEstimated)
    : resolveSizeDetails(null, 0);
  const cropLabel = cropPlan?.preset.label ?? 'Preset';
  const crop: DownloadVariantDetail = {
    variant: 'crop',
    tabLabel: cropPlan ? `Crop ${cropLabel}` : 'Crop',
    format: 'JPEG',
    dimensions: cropAvailable
      ? formatResolution(cropDims.width, cropDims.height)
      : 'Original',
    ...cropSize,
    buttonLabel: cropPlan
      ? `Download ${cropLabel} crop · ${cropSize.sizeText}`
      : `Download crop · ${cropSize.sizeText}`,
    compatibilityNote: cropPlan
      ? `Locked ${cropLabel} ratio · metadata stripped`
      : 'Locked ratio · metadata stripped',
    available: cropAvailable,
    disabledReason: cropPlan ? null : 'Select a crop ratio to export',
  };

  return { original, jpeg, crop };
}
