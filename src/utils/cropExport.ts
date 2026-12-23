import { isHeicUrl } from './wallpaperUrls';

export const CROP_PRESETS = ['9:19.5', '16:9', '16:10', '21:9'] as const;
export type CropPresetId = (typeof CROP_PRESETS)[number];

export interface CropPresetDefinition {
  id: CropPresetId;
  label: string;
  subtitle: string;
  orientation: 'portrait' | 'landscape';
  widthRatio: number;
  heightRatio: number;
  targetAspect: number;
}

export interface OrderedCropPreset extends CropPresetDefinition {
  isOrientationMatch: boolean;
}

export interface CropPlan {
  preset: CropPresetDefinition;
  sourceWidth: number;
  sourceHeight: number;
  cropRect: { sx: number; sy: number; sw: number; sh: number };
  exportWidth: number;
  exportHeight: number;
  canRepositionX: boolean;
  canRepositionY: boolean;
  offsetX: number;
  offsetY: number;
  isSmallSource: boolean;
  isDownscaledForMemory: boolean;
  isOrientationMatch: boolean;
  estimatedBytes: number;
  isEstimate: true;
}

export interface ComputeLockedCropPlanInput {
  sourceWidth: number;
  sourceHeight: number;
  orientation?: string;
  presetId: CropPresetId | string;
  offsetX?: number;
  offsetY?: number;
}

export interface ExportCroppedWallpaperInput {
  imageUrl: string;
  previewUrl?: string;
  title?: string;
  deviceModel?: string;
  orientation?: string;
  presetId: CropPresetId;
  offsetX?: number;
  offsetY?: number;
  quality?: number;
}

export type ExportCroppedWallpaperResult =
  | {
      ok: true;
      filename: string;
      width: number;
      height: number;
      bytes: number;
      presetId: CropPresetId;
    }
  | {
      ok: false;
      error: string;
    };

export const MAX_EXPORT_EDGE = 4096;
export const MAX_EXPORT_PIXELS = 16_777_216;
const SMALL_SOURCE_THRESHOLD = 1200;
const MIN_ESTIMATED_BYTES = 8_192;
const DEFAULT_EXPORT_QUALITY = 0.92;
const FETCH_TIMEOUT_MS = 30_000;
const IMAGE_DECODE_TIMEOUT_MS = 15_000;
const BLOB_REVOKE_DELAY_MS = 10_000;

export const CROP_PRESET_DEFINITIONS: Record<CropPresetId, CropPresetDefinition> = {
  '9:19.5': {
    id: '9:19.5',
    label: '9:19.5',
    subtitle: 'Modern Phone',
    orientation: 'portrait',
    widthRatio: 9,
    heightRatio: 19.5,
    targetAspect: 9 / 19.5,
  },
  '16:9': {
    id: '16:9',
    label: '16:9',
    subtitle: 'Widescreen',
    orientation: 'landscape',
    widthRatio: 16,
    heightRatio: 9,
    targetAspect: 16 / 9,
  },
  '16:10': {
    id: '16:10',
    label: '16:10',
    subtitle: 'Laptop / Tablet',
    orientation: 'landscape',
    widthRatio: 16,
    heightRatio: 10,
    targetAspect: 16 / 10,
  },
  '21:9': {
    id: '21:9',
    label: '21:9',
    subtitle: 'Ultrawide',
    orientation: 'landscape',
    widthRatio: 21,
    heightRatio: 9,
    targetAspect: 21 / 9,
  },
};

export function isCropPresetId(value: unknown): value is CropPresetId {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(CROP_PRESET_DEFINITIONS, value)
  );
}

function normalizeOrientation(orientation?: string): 'portrait' | 'landscape' | 'square' | '' {
  if (typeof orientation !== 'string') return '';
  const trimmed = orientation.trim().toLowerCase();
  if (trimmed === 'portrait' || trimmed === 'landscape' || trimmed === 'square') {
    return trimmed;
  }
  return '';
}

function clampOffset(value: number | undefined, fallback = 0.5): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

/**
 * Swaps width and height when `orientation` indicates a rotated portrait/landscape source,
 * and rejects invalid or non-positive dimensions cleanly.
 */
export function resolveOrientationAdjustedDimensions(
  width: number,
  height: number,
  orientation?: string,
): { width: number; height: number } | null {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  let effectiveW = Math.round(width);
  let effectiveH = Math.round(height);
  if (effectiveW <= 0 || effectiveH <= 0) {
    return null;
  }

  const normalizedOrientation = normalizeOrientation(orientation);
  if (normalizedOrientation === 'portrait' && effectiveW > effectiveH) {
    [effectiveW, effectiveH] = [effectiveH, effectiveW];
  } else if (normalizedOrientation === 'landscape' && effectiveH > effectiveW) {
    [effectiveW, effectiveH] = [effectiveH, effectiveW];
  }

  return { width: effectiveW, height: effectiveH };
}

/**
 * Orders crop presets so orientation-matching presets appear first while returning
 * all 4 presets with an explicit `isOrientationMatch` flag.
 */
export function getOrderedCropPresets(orientation?: string): OrderedCropPreset[] {
  const normalizedOrientation = normalizeOrientation(orientation);
  const allPresets = CROP_PRESETS.map((id) => {
    const def = CROP_PRESET_DEFINITIONS[id];
    const isOrientationMatch =
      (normalizedOrientation === 'portrait' || normalizedOrientation === 'landscape') &&
      def.orientation === normalizedOrientation;
    return {
      ...def,
      isOrientationMatch,
    };
  });

  if (normalizedOrientation !== 'portrait' && normalizedOrientation !== 'landscape') {
    return allPresets;
  }

  return [
    ...allPresets.filter((preset) => preset.isOrientationMatch),
    ...allPresets.filter((preset) => !preset.isOrientationMatch),
  ];
}

function resolveEffectiveSourceOrientation(
  adjustedWidth: number,
  adjustedHeight: number,
  orientation?: string,
): 'portrait' | 'landscape' | 'square' {
  const norm = normalizeOrientation(orientation);
  if (norm === 'square' || adjustedWidth === adjustedHeight) {
    return 'square';
  }
  if (norm === 'portrait' || norm === 'landscape') {
    return norm;
  }
  return adjustedWidth > adjustedHeight ? 'landscape' : 'portrait';
}

function computeBoundedExportDimensions(
  sw: number,
  sh: number,
  targetAspect: number,
): { exportWidth: number; exportHeight: number; isDownscaledForMemory: boolean } {
  const exceedsEdge = sw > MAX_EXPORT_EDGE || sh > MAX_EXPORT_EDGE;
  const exceedsPixels = sw * sh > MAX_EXPORT_PIXELS;

  if (!exceedsEdge && !exceedsPixels) {
    return {
      exportWidth: sw,
      exportHeight: sh,
      isDownscaledForMemory: false,
    };
  }

  let exportWidth: number;
  let exportHeight: number;

  if (targetAspect >= 1) {
    const maxWFromPixels = Math.floor(Math.sqrt(MAX_EXPORT_PIXELS * targetAspect));
    exportWidth = Math.max(1, Math.min(sw, MAX_EXPORT_EDGE, maxWFromPixels));
    exportHeight = Math.max(1, Math.min(sh, MAX_EXPORT_EDGE, Math.round(exportWidth / targetAspect)));
  } else {
    const maxHFromPixels = Math.floor(Math.sqrt(MAX_EXPORT_PIXELS / targetAspect));
    exportHeight = Math.max(1, Math.min(sh, MAX_EXPORT_EDGE, maxHFromPixels));
    exportWidth = Math.max(1, Math.min(sw, MAX_EXPORT_EDGE, Math.round(exportHeight * targetAspect)));
  }

  // Guard against floating-point rounding exceeding pixel cap.
  while (exportWidth * exportHeight > MAX_EXPORT_PIXELS && (exportWidth > 1 || exportHeight > 1)) {
    if (exportWidth >= exportHeight && exportWidth > 1) {
      exportWidth -= 1;
      exportHeight = Math.max(1, Math.min(sh, Math.floor(exportWidth / targetAspect)));
    } else if (exportHeight > 1) {
      exportHeight -= 1;
      exportWidth = Math.max(1, Math.min(sw, Math.floor(exportHeight * targetAspect)));
    }
  }

  return {
    exportWidth,
    exportHeight,
    isDownscaledForMemory: exportWidth < sw || exportHeight < sh,
  };
}

/**
 * Computes a locked-aspect crop plan inside orientation-adjusted source dimensions,
 * clamping offsets, enforcing bounded RAM caps, and estimating output byte size.
 */
export function computeLockedCropPlan(input: ComputeLockedCropPlanInput): CropPlan | null {
  if (!input || typeof input !== 'object') return null;
  if (!isCropPresetId(input.presetId)) return null;

  const adjusted = resolveOrientationAdjustedDimensions(
    input.sourceWidth,
    input.sourceHeight,
    input.orientation,
  );
  if (!adjusted) return null;

  const preset = CROP_PRESET_DEFINITIONS[input.presetId];
  const { width: srcW, height: srcH } = adjusted;
  const clampedOffsetX = clampOffset(input.offsetX, 0.5);
  const clampedOffsetY = clampOffset(input.offsetY, 0.5);

  const srcAspect = srcW / srcH;
  let sw: number;
  let sh: number;

  if (srcAspect > preset.targetAspect) {
    sh = srcH;
    sw = Math.max(1, Math.min(srcW, Math.round(sh * preset.targetAspect)));
  } else {
    sw = srcW;
    sh = Math.max(1, Math.min(srcH, Math.round(sw / preset.targetAspect)));
  }

  const slackX = Math.max(0, srcW - sw);
  const slackY = Math.max(0, srcH - sh);
  const sx = Math.min(slackX, Math.max(0, Math.round(slackX * clampedOffsetX)));
  const sy = Math.min(slackY, Math.max(0, Math.round(slackY * clampedOffsetY)));

  const canRepositionX = srcW - sw >= 2;
  const canRepositionY = srcH - sh >= 2;

  const { exportWidth, exportHeight, isDownscaledForMemory } = computeBoundedExportDimensions(
    sw,
    sh,
    preset.targetAspect,
  );

  const effectiveOrientation = resolveEffectiveSourceOrientation(srcW, srcH, input.orientation);
  const isOrientationMatch = preset.orientation === effectiveOrientation;
  const isSmallSource =
    exportWidth < SMALL_SOURCE_THRESHOLD && exportHeight < SMALL_SOURCE_THRESHOLD;
  const estimatedBytes = Math.max(
    MIN_ESTIMATED_BYTES,
    Math.round(exportWidth * exportHeight * 0.42),
  );

  return {
    preset,
    sourceWidth: srcW,
    sourceHeight: srcH,
    cropRect: { sx, sy, sw, sh },
    exportWidth,
    exportHeight,
    canRepositionX,
    canRepositionY,
    offsetX: clampedOffsetX,
    offsetY: clampedOffsetY,
    isSmallSource,
    isDownscaledForMemory,
    isOrientationMatch,
    estimatedBytes,
    isEstimate: true,
  };
}

function stripPrivacyFragments(raw: string): string {
  if (typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';

  // Remove file URIs, Windows drive/UNC paths, and multi-segment local POSIX paths.
  text = text
    .replace(/file:\/\/[^\s]+/gi, ' ')
    .replace(/[A-Za-z]:[\\/](?:[^\s\\/]+[\\/])*[^\s\\/]*/g, ' ')
    .replace(/\\\\[^\s\\]+\\[^\s]+/g, ' ')
    .replace(
      /(?:^|\s)(?:~|\/(?:Users|home|var|tmp|private|Volumes|sdcard|storage|DCIM|Pictures|Desktop|Downloads))(?:\/[^\s]+)*/gi,
      ' ',
    )
    .replace(/[^\s]*\/[^\s]+\/[^\s]*/g, ' ');

  // Remove GPS coordinate pairs, DMS markers, and labeled lat/lon fragments.
  text = text
    .replace(
      /[-+]?\d{1,3}\.\d{3,}\s*°?\s*[NSEW]?\s*[,;\s]\s*[-+]?\d{1,3}\.\d{3,}\s*°?\s*[NSEW]?/gi,
      ' ',
    )
    .replace(/\d{1,3}(?:\.\d+)?\s*°\s*[NS]\s*[,;\s]*\d{1,3}(?:\.\d+)?\s*°\s*[EW]/gi, ' ')
    .replace(/(?:lat(?:itude)?|lon(?:g(?:itude)?)?|lng|gps|coords?)\s*[:=]?\s*[-+]?\d+(?:\.\d+)?(?:\s*[NSEW])?/gi, ' ');

  // Remove UUIDs, mixed/long hex hashes, and raw camera auto-generated codes.
  text = text
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ' ')
    .replace(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi, ' ')
    .replace(/\b[0-9a-f]{16,}\b/gi, ' ')
    .replace(/\b(?:IMG|DSC|DSCN|PXL|_MG|MVI|DCIM)[_-]?\d{4,}(?:[_-]\d+)*\b/gi, ' ');

  return text;
}

function slugifySegment(text: string): string {
  return stripPrivacyFragments(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Generates a privacy-stripped `.jpg` download filename for a cropped export.
 */
export function buildCropExportFilename(
  title: string,
  deviceModel: string,
  presetId: CropPresetId,
  exportWidth: number,
  exportHeight: number,
): string {
  const titlePart = slugifySegment(title).slice(0, 40).replace(/-+$/g, '') || 'wallpaper';
  const devicePart = slugifySegment(deviceModel).slice(0, 24).replace(/-+$/g, '');
  const base = devicePart ? `${titlePart}-${devicePart}` : titlePart;

  const presetSlug = String(presetId)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'crop';

  const safeWidth = Number.isFinite(exportWidth) && exportWidth > 0 ? Math.round(exportWidth) : 1;
  const safeHeight = Number.isFinite(exportHeight) && exportHeight > 0 ? Math.round(exportHeight) : 1;

  return `${base}-crop-${presetSlug}-${safeWidth}x${safeHeight}.jpg`;
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

function isHeicBlob(blob: Blob): boolean {
  return typeof blob.type === 'string' && /^image\/hei[cf]\b/i.test(blob.type.trim());
}

async function fetchImageBlob(url: string): Promise<Blob> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timeoutId = controller
    ? globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    : undefined;

  try {
    const response = await fetch(url, {
      mode: 'cors',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    if (!blob || (typeof blob.size === 'number' && blob.size === 0)) {
      throw new Error('Empty image response');
    }
    return blob;
  } finally {
    if (timeoutId !== undefined) {
      globalThis.clearTimeout(timeoutId);
    }
  }
}

async function decodeWithImageElement(blob: Blob): Promise<DecodedImageSource> {
  if (
    typeof Image !== 'function' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('Image decoding is unavailable in this environment.');
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      let settled = false;
      const finish = (err: Error | null) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        el.onload = null;
        el.onerror = null;
        if (err) reject(err);
        else resolve(el);
      };
      const timer = globalThis.setTimeout(
        () => finish(new Error('Image decode timed out.')),
        IMAGE_DECODE_TIMEOUT_MS,
      );
      el.onload = () => finish(null);
      el.onerror = () => finish(new Error('Unable to decode image.'));
      el.src = objectUrl;
    });

    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // If onload already succeeded with valid dimensions, keep going; otherwise check dims below.
      }
    }

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error('Decoded image has invalid dimensions.');
    }

    return {
      source: img,
      width,
      height,
      close: () => {
        try {
          img.src = '';
        } catch {
          // Ignore cleanup errors.
        }
      },
    };
  } finally {
    if (typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore cleanup errors.
      }
    }
  }
}

async function decodeImageBlob(blob: Blob): Promise<DecodedImageSource> {
  let bitmapError: unknown = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => {
            try {
              bitmap.close?.();
            } catch {
              // Ignore bitmap disposal errors.
            }
          },
        };
      }
      try {
        bitmap?.close?.();
      } catch {
        // Ignore cleanup errors.
      }
      bitmapError = new Error('Decoded image has invalid dimensions.');
    } catch (err) {
      bitmapError = err;
    }
  }

  try {
    return await decodeWithImageElement(blob);
  } catch (imgErr) {
    throw bitmapError instanceof Error ? bitmapError : imgErr;
  }
}

function clickDownloadAnchor(blobUrl: string, filename: string): void {
  if (!blobUrl || typeof document === 'undefined' || !document.body) {
    throw new Error('Download target is unavailable in this environment.');
  }

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;

  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }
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

/**
 * Fetches, decodes, crops, and exports a metadata-stripped JPEG wallpaper copy
 * within bounded canvas memory limits. Never throws unhandled rejections.
 */
export async function exportCroppedWallpaper(
  input: ExportCroppedWallpaperInput,
): Promise<ExportCroppedWallpaperResult> {
  let decoded: DecodedImageSource | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    if (!input || typeof input !== 'object') {
      return { ok: false, error: 'Invalid crop export request.' };
    }
    if (!isCropPresetId(input.presetId)) {
      return { ok: false, error: 'Unsupported crop aspect ratio preset.' };
    }

    const imageUrl = typeof input.imageUrl === 'string' ? input.imageUrl.trim() : '';
    const previewUrl = typeof input.previewUrl === 'string' ? input.previewUrl.trim() : '';
    if (!imageUrl && !previewUrl) {
      return { ok: false, error: 'No image URL is available for crop export.' };
    }

    if (typeof fetch !== 'function') {
      return { ok: false, error: 'Image fetch is unavailable in this environment.' };
    }
    if (
      typeof document === 'undefined' ||
      !document.body ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return { ok: false, error: 'Browser export APIs are unavailable in this environment.' };
    }

    const primaryUrl = imageUrl || previewUrl;
    const primaryBlob = await fetchImageBlob(primaryUrl);

    try {
      decoded = await decodeImageBlob(primaryBlob);
    } catch (decodeErr) {
      const canFallbackToPreview =
        Boolean(imageUrl) &&
        Boolean(previewUrl) &&
        previewUrl !== imageUrl &&
        (isHeicUrl(imageUrl) || isHeicBlob(primaryBlob));

      if (!canFallbackToPreview) {
        throw decodeErr;
      }

      const fallbackBlob = await fetchImageBlob(previewUrl);
      decoded = await decodeImageBlob(fallbackBlob);
    }

    const plan = computeLockedCropPlan({
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      orientation: input.orientation,
      presetId: input.presetId,
      offsetX: input.offsetX,
      offsetY: input.offsetY,
    });
    if (!plan) {
      return { ok: false, error: 'Decoded image dimensions cannot be cropped.' };
    }

    canvas = document.createElement('canvas');
    if (!canvas) {
      return { ok: false, error: 'Export canvas could not be created.' };
    }

    canvas.width = plan.exportWidth;
    canvas.height = plan.exportHeight;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx || typeof canvas.toBlob !== 'function') {
      return { ok: false, error: 'Canvas 2D JPEG export is unavailable.' };
    }

    const { sx, sy, sw, sh } = plan.cropRect;
    const needsRotationMapping =
      decoded.width !== plan.sourceWidth &&
      decoded.height !== plan.sourceHeight &&
      typeof ctx.save === 'function' &&
      typeof ctx.translate === 'function' &&
      typeof ctx.rotate === 'function' &&
      typeof ctx.restore === 'function';

    if (needsRotationMapping) {
      // Source pixels were not auto-oriented by the decoder: map rotated crop coords into raw bounds.
      const unrotatedSx = Math.max(0, Math.min(decoded.width - 1, sy));
      const unrotatedSw = Math.max(1, Math.min(decoded.width - unrotatedSx, sh));
      const unrotatedSy = Math.max(0, Math.min(decoded.height - 1, decoded.height - (sx + sw)));
      const unrotatedSh = Math.max(1, Math.min(decoded.height - unrotatedSy, sw));

      ctx.save();
      try {
        ctx.translate(plan.exportWidth, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(
          decoded.source,
          unrotatedSx,
          unrotatedSy,
          unrotatedSw,
          unrotatedSh,
          0,
          0,
          plan.exportHeight,
          plan.exportWidth,
        );
      } finally {
        ctx.restore();
      }
    } else {
      ctx.drawImage(
        decoded.source,
        sx,
        sy,
        sw,
        sh,
        0,
        0,
        plan.exportWidth,
        plan.exportHeight,
      );
    }

    const quality =
      typeof input.quality === 'number' && Number.isFinite(input.quality)
        ? Math.max(0.1, Math.min(1, input.quality))
        : DEFAULT_EXPORT_QUALITY;

    const exportedBlob = await new Promise<Blob | null>((resolve) => {
      canvas!.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    });

    if (!exportedBlob || (typeof exportedBlob.size === 'number' && exportedBlob.size === 0)) {
      return { ok: false, error: 'Failed to encode cropped JPEG.' };
    }

    const filename = buildCropExportFilename(
      input.title ?? '',
      input.deviceModel ?? '',
      plan.preset.id,
      plan.exportWidth,
      plan.exportHeight,
    );

    const blobUrl = URL.createObjectURL(exportedBlob);
    try {
      clickDownloadAnchor(blobUrl, filename);
    } finally {
      scheduleBlobRevoke(blobUrl);
    }

    return {
      ok: true,
      filename,
      width: plan.exportWidth,
      height: plan.exportHeight,
      bytes: exportedBlob.size,
      presetId: plan.preset.id,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.message.trim()
        ? err.message
        : 'Crop export failed.';
    return {
      ok: false,
      error: message,
    };
  } finally {
    if (decoded) {
      decoded.close();
    }
    if (canvas) {
      try {
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        // Ignore canvas reset errors.
      }
    }
  }
}
