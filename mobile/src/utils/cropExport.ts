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

export const MAX_EXPORT_EDGE = 4096;
export const MAX_EXPORT_PIXELS = 16_777_216;
const SMALL_SOURCE_THRESHOLD = 1200;
const MIN_ESTIMATED_BYTES = 8_192;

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
  if (effectiveW <= 0 || effectiveH <= 0) return null;

  const normalizedOrientation = normalizeOrientation(orientation);
  if (normalizedOrientation === 'portrait' && effectiveW > effectiveH) {
    [effectiveW, effectiveH] = [effectiveH, effectiveW];
  } else if (normalizedOrientation === 'landscape' && effectiveH > effectiveW) {
    [effectiveW, effectiveH] = [effectiveH, effectiveW];
  }

  return { width: effectiveW, height: effectiveH };
}

export function getOrderedCropPresets(orientation?: string): OrderedCropPreset[] {
  const normalizedOrientation = normalizeOrientation(orientation);
  const allPresets = CROP_PRESETS.map((id) => {
    const def = CROP_PRESET_DEFINITIONS[id];
    const isOrientationMatch =
      (normalizedOrientation === 'portrait' || normalizedOrientation === 'landscape') &&
      def.orientation === normalizedOrientation;
    return { ...def, isOrientationMatch };
  });

  if (normalizedOrientation !== 'portrait' && normalizedOrientation !== 'landscape') {
    return allPresets;
  }

  return [
    ...allPresets.filter((preset) => preset.isOrientationMatch),
    ...allPresets.filter((preset) => !preset.isOrientationMatch),
  ];
}

function computeBoundedExportDimensions(
  sw: number,
  sh: number,
  targetAspect: number,
): { exportWidth: number; exportHeight: number; isDownscaledForMemory: boolean } {
  const exceedsEdge = sw > MAX_EXPORT_EDGE || sh > MAX_EXPORT_EDGE;
  const exceedsPixels = sw * sh > MAX_EXPORT_PIXELS;

  if (!exceedsEdge && !exceedsPixels) {
    return { exportWidth: sw, exportHeight: sh, isDownscaledForMemory: false };
  }

  let exportWidth: number;
  let exportHeight: number;

  if (targetAspect >= 1) {
    const maxWFromPixels = Math.floor(Math.sqrt(MAX_EXPORT_PIXELS * targetAspect));
    exportWidth = Math.max(1, Math.min(sw, MAX_EXPORT_EDGE, maxWFromPixels));
    exportHeight = Math.max(
      1,
      Math.min(sh, MAX_EXPORT_EDGE, Math.round(exportWidth / targetAspect)),
    );
  } else {
    const maxHFromPixels = Math.floor(Math.sqrt(MAX_EXPORT_PIXELS / targetAspect));
    exportHeight = Math.max(1, Math.min(sh, MAX_EXPORT_EDGE, maxHFromPixels));
    exportWidth = Math.max(
      1,
      Math.min(sw, MAX_EXPORT_EDGE, Math.round(exportHeight * targetAspect)),
    );
  }

  while (
    exportWidth * exportHeight > MAX_EXPORT_PIXELS &&
    (exportWidth > 1 || exportHeight > 1)
  ) {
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
  const { exportWidth, exportHeight, isDownscaledForMemory } =
    computeBoundedExportDimensions(sw, sh, preset.targetAspect);

  const effectiveOrientation =
    normalizeOrientation(input.orientation) === 'square' ||
    srcW === srcH
      ? 'square'
      : normalizeOrientation(input.orientation) === 'portrait' ||
          normalizeOrientation(input.orientation) === 'landscape'
        ? normalizeOrientation(input.orientation)
        : srcW > srcH
          ? 'landscape'
          : 'portrait';

  return {
    preset,
    sourceWidth: srcW,
    sourceHeight: srcH,
    cropRect: { sx, sy, sw, sh },
    exportWidth,
    exportHeight,
    canRepositionX: srcW - sw >= 2,
    canRepositionY: srcH - sh >= 2,
    offsetX: clampedOffsetX,
    offsetY: clampedOffsetY,
    isSmallSource:
      exportWidth < SMALL_SOURCE_THRESHOLD && exportHeight < SMALL_SOURCE_THRESHOLD,
    isDownscaledForMemory,
    isOrientationMatch: preset.orientation === effectiveOrientation,
    estimatedBytes: Math.max(
      MIN_ESTIMATED_BYTES,
      Math.round(exportWidth * exportHeight * 0.42),
    ),
    isEstimate: true,
  };
}
