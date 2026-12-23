import { useId } from 'react';
import { Crop, RotateCcw } from 'lucide-react';
import type { Orientation } from '../types/wallpaper';
import {
  computeLockedCropPlan,
  getOrderedCropPresets,
  type CropPresetId,
} from '../utils/cropExport';
import { formatFileSize } from '../utils/wallpaperFilters';

export interface CropExportPanelProps {
  previewSrc: string;
  title: string;
  sourceWidth: number;
  sourceHeight: number;
  orientation: Orientation;
  activePreset: CropPresetId | null;
  offsetX: number;
  offsetY: number;
  exporting?: boolean;
  onSelectPreset: (presetId: CropPresetId | null) => void;
  onChangeOffset: (offsetX: number, offsetY: number) => void;
  onReset: () => void;
}

const PREVIEW_STAGE_MAX_HEIGHT_PX = 196;

/**
 * Opt-in locked aspect-ratio crop preview and framing panel.
 * Defaults to uncropped Original (`activePreset === null`) and never triggers
 * downloads or download tracking on preset switches, framing adjustments, or reset.
 */
export function CropExportPanel({
  previewSrc,
  title,
  sourceWidth,
  sourceHeight,
  orientation,
  activePreset,
  offsetX,
  offsetY,
  exporting = false,
  onSelectPreset,
  onChangeOffset,
  onReset,
}: CropExportPanelProps) {
  const horizontalSliderId = useId();
  const verticalSliderId = useId();

  const orderedPresets = getOrderedCropPresets(orientation);
  const plan =
    activePreset !== null
      ? computeLockedCropPlan({
          sourceWidth,
          sourceHeight,
          orientation,
          presetId: activePreset,
          offsetX,
          offsetY,
        })
      : null;

  const cleanPreviewSrc = typeof previewSrc === 'string' ? previewSrc.trim() : '';
  const safeTitle = typeof title === 'string' && title.trim() ? title.trim() : 'wallpaper';
  const safeOrientationLabel =
    orientation === 'portrait' || orientation === 'landscape' || orientation === 'square'
      ? orientation
      : plan
        ? plan.sourceWidth > plan.sourceHeight
          ? 'landscape'
          : plan.sourceHeight > plan.sourceWidth
            ? 'portrait'
            : 'square'
        : 'original';

  const previewMaxWidthPx = plan
    ? Math.max(88, Math.round(PREVIEW_STAGE_MAX_HEIGHT_PX * (plan.sourceWidth / plan.sourceHeight)))
    : 280;

  const focusRingClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950';

  return (
    <section
      aria-label="Crop and resize export"
      data-testid="crop-export-panel"
      className="rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-zinc-900/40 p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-200 tracking-wide">
          <Crop className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
          <span>Crop &amp; resize</span>
        </h3>
        <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
          {plan ? `${plan.preset.label} · ${plan.exportWidth} × ${plan.exportHeight}` : 'Original'}
        </span>
      </div>

      <div
        role="group"
        aria-label="Crop aspect ratio presets"
        className="flex flex-wrap items-center gap-1.5"
      >
        <button
          type="button"
          data-testid="crop-preset-original"
          aria-pressed={activePreset === null}
          disabled={exporting}
          onClick={() => onSelectPreset(null)}
          className={`inline-flex items-center min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap disabled:opacity-60 ${focusRingClass} ${
            activePreset === null
              ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
              : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:bg-zinc-800'
          }`}
        >
          Original (uncropped)
        </button>

        {orderedPresets.map((preset) => {
          const isActive = activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`crop-preset-${preset.id}`}
              aria-pressed={isActive}
              disabled={exporting}
              title={`${preset.label} · ${preset.subtitle}`}
              onClick={() => onSelectPreset(preset.id)}
              className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap disabled:opacity-60 ${focusRingClass} ${
                isActive
                  ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:bg-zinc-800'
              }`}
            >
              <span className="font-mono tabular-nums">{preset.label}</span>
              <span
                className={`text-[10px] ${
                  isActive
                    ? 'text-zinc-300 dark:text-zinc-600'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {preset.subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {activePreset === null ? (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
          Optional: pick a locked aspect ratio to frame a metadata-free JPEG export without altering the original file.
        </p>
      ) : !plan ? (
        <div className="space-y-2.5 pt-1">
          <p
            data-testid="crop-unavailable-notice"
            className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-2"
          >
            Source dimensions are unavailable for crop preview.
          </p>
          <button
            type="button"
            data-testid="crop-reset-button"
            disabled={exporting}
            onClick={onReset}
            className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 transition-colors ${focusRingClass}`}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset crop</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3 pt-1">
          <div className="rounded-xl bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-2.5 flex items-center justify-center">
            <div
              className="relative overflow-hidden rounded-lg bg-zinc-900 select-none"
              style={{
                aspectRatio: `${plan.sourceWidth} / ${plan.sourceHeight}`,
                width: '100%',
                maxWidth: `${previewMaxWidthPx}px`,
              }}
            >
              {cleanPreviewSrc ? (
                <img
                  src={cleanPreviewSrc}
                  alt={`Crop frame preview for ${safeTitle}`}
                  className="w-full h-full object-cover block"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[11px] text-zinc-400">
                  Preview unavailable
                </div>
              )}

              <div
                data-testid="crop-preview-frame"
                data-preset={plan.preset.id}
                data-offset-x={plan.offsetX.toFixed(2)}
                data-offset-y={plan.offsetY.toFixed(2)}
                aria-hidden="true"
                className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.58)] pointer-events-none transition-[left,top,width,height] duration-75"
                style={{
                  left: `${((plan.cropRect.sx / plan.sourceWidth) * 100).toFixed(3)}%`,
                  top: `${((plan.cropRect.sy / plan.sourceHeight) * 100).toFixed(3)}%`,
                  width: `${((plan.cropRect.sw / plan.sourceWidth) * 100).toFixed(3)}%`,
                  height: `${((plan.cropRect.sh / plan.sourceHeight) * 100).toFixed(3)}%`,
                }}
              >
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white">
                  {plan.preset.label}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                data-testid="crop-target-dimensions"
                className="inline-flex items-center px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono tabular-nums text-[11px] font-medium text-zinc-900 dark:text-zinc-100"
              >
                {plan.exportWidth} × {plan.exportHeight}
              </span>
              <span
                data-testid="crop-estimated-size"
                className="inline-flex items-center px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono tabular-nums text-[11px] text-zinc-600 dark:text-zinc-300"
              >
                ~{formatFileSize(plan.estimatedBytes)} JPEG
              </span>
            </div>
            {plan.isDownscaledForMemory && (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Bounded to 4096px max
              </span>
            )}
          </div>

          {!plan.isOrientationMatch && (
            <p
              data-testid="crop-orientation-notice"
              className="text-[11px] leading-relaxed text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700/80 rounded-lg px-2.5 py-1.5"
            >
              {plan.preset.orientation === 'portrait'
                ? `Orientation mismatch: cropping a ${safeOrientationLabel} photo to ${plan.preset.label} trims the left and right edges.`
                : `Orientation mismatch: cropping a ${safeOrientationLabel} photo to ${plan.preset.label} trims the top and bottom edges.`}
            </p>
          )}

          {plan.isSmallSource && (
            <p
              data-testid="crop-small-source-notice"
              className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5"
            >
              Small source ({plan.exportWidth} × {plan.exportHeight}): exported without upscaling to preserve sharpness.
            </p>
          )}

          {(plan.canRepositionX || plan.canRepositionY) && (
            <div className="space-y-2">
              {plan.canRepositionX && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                    <label htmlFor={horizontalSliderId} className="font-medium">
                      Horizontal framing
                    </label>
                    <span className="font-mono tabular-nums">
                      {Math.round(plan.offsetX * 100)}%
                    </span>
                  </div>
                  <input
                    id={horizontalSliderId}
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(plan.offsetX * 100)}
                    disabled={exporting}
                    aria-label="Horizontal crop position"
                    aria-valuetext={`${Math.round(plan.offsetX * 100)}%`}
                    data-testid="crop-slider-x"
                    onChange={(e) => onChangeOffset(Number(e.target.value) / 100, plan.offsetY)}
                    className={`w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer disabled:opacity-60 rounded ${focusRingClass}`}
                  />
                </div>
              )}

              {plan.canRepositionY && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                    <label htmlFor={verticalSliderId} className="font-medium">
                      Vertical framing
                    </label>
                    <span className="font-mono tabular-nums">
                      {Math.round(plan.offsetY * 100)}%
                    </span>
                  </div>
                  <input
                    id={verticalSliderId}
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(plan.offsetY * 100)}
                    disabled={exporting}
                    aria-label="Vertical crop position"
                    aria-valuetext={`${Math.round(plan.offsetY * 100)}%`}
                    data-testid="crop-slider-y"
                    onChange={(e) => onChangeOffset(plan.offsetX, Number(e.target.value) / 100)}
                    className={`w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer disabled:opacity-60 rounded ${focusRingClass}`}
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              EXIF &amp; GPS stripped on export
            </span>
            <button
              type="button"
              data-testid="crop-reset-button"
              disabled={exporting}
              onClick={onReset}
              className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 transition-colors ${focusRingClass}`}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset crop</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
