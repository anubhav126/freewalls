import { Camera, ChevronDown, ChevronUp, Smartphone } from 'lucide-react';
import type { DeviceType } from '../types/wallpaper';
import {
  SUGGESTED_CAMERA_MODELS,
  SUGGESTED_PHONE_MODELS,
} from '../data/suggestions';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';

export interface CameraDetailsFieldsProps {
  expanded: boolean;
  onToggleExpanded: () => void;
  disabled: boolean;
  deviceType: DeviceType;
  onChangeDeviceType: (deviceType: DeviceType) => void;
  deviceModel: string;
  onChangeDeviceModel: (value: string) => void;
  shutterSpeed: string;
  onChangeShutterSpeed: (value: string) => void;
  iso: string;
  onChangeIso: (value: string) => void;
  aperture: string;
  onChangeAperture: (value: string) => void;
  focalLength: string;
  onChangeFocalLength: (value: string) => void;
}

/**
 * Formats a concise single-line summary of the populated camera & EXIF fields.
 */
export function formatCameraSummary(fields: {
  deviceModel: string;
  focalLength: string;
  aperture: string;
  shutterSpeed: string;
  iso: string;
}): string {
  const parts = [
    fields.deviceModel.trim(),
    fields.focalLength.trim(),
    fields.aperture.trim(),
    fields.shutterSpeed.trim(),
    fields.iso.trim(),
  ].filter(Boolean);
  if (parts.length === 0) return 'Not detected';
  return parts.slice(0, 3).join(' · ');
}

const DEVICE_OPTIONS: readonly {
  type: DeviceType;
  label: string;
  Icon: typeof Camera;
}[] = [
  { type: 'camera', label: 'Camera', Icon: Camera },
  { type: 'phone', label: 'Phone', Icon: Smartphone },
];

/**
 * Collapsible camera type, model, and EXIF capture details section for the web upload modal.
 */
export function CameraDetailsFields({
  expanded,
  onToggleExpanded,
  disabled,
  deviceType,
  onChangeDeviceType,
  deviceModel,
  onChangeDeviceModel,
  shutterSpeed,
  onChangeShutterSpeed,
  iso,
  onChangeIso,
  aperture,
  onChangeAperture,
  focalLength,
  onChangeFocalLength,
}: CameraDetailsFieldsProps) {
  const cameraSummary = formatCameraSummary({
    deviceModel,
    focalLength,
    aperture,
    shutterSpeed,
    iso,
  });

  const exifFields = [
    {
      id: 'upload-shutter',
      label: 'Shutter Speed',
      value: shutterSpeed,
      onChange: onChangeShutterSpeed,
      maxLength: WALLPAPER_CONSTRAINTS.shutterSpeedMax,
    },
    {
      id: 'upload-iso',
      label: 'ISO',
      value: iso,
      onChange: onChangeIso,
      maxLength: WALLPAPER_CONSTRAINTS.isoMax,
    },
    {
      id: 'upload-aperture',
      label: 'Aperture',
      value: aperture,
      onChange: onChangeAperture,
      maxLength: WALLPAPER_CONSTRAINTS.apertureMax,
    },
    {
      id: 'upload-focal',
      label: 'Focal Length',
      value: focalLength,
      onChange: onChangeFocalLength,
      maxLength: WALLPAPER_CONSTRAINTS.focalLengthMax,
    },
  ];

  const suggestedModels =
    deviceType === 'camera' ? SUGGESTED_CAMERA_MODELS : SUGGESTED_PHONE_MODELS;

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50/50 dark:bg-zinc-950/60">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggleExpanded}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Camera details
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
            {cameraSummary}
          </p>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="p-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="grid grid-cols-2 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
            {DEVICE_OPTIONS.map(({ type, label, Icon }) => {
              const active = deviceType === type;
              return (
                <button
                  key={type}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeDeviceType(type)}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="upload-device-model"
              className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
            >
              {deviceType === 'camera' ? 'Camera Model' : 'Phone Model'}
            </label>
            <input
              id="upload-device-model"
              type="text"
              disabled={disabled}
              list="device-model-suggestions"
              value={deviceModel}
              onChange={(e) => onChangeDeviceModel(e.target.value)}
              maxLength={WALLPAPER_CONSTRAINTS.deviceModelMax}
              placeholder="Not detected"
              className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            <datalist id="device-model-suggestions">
              {suggestedModels.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {exifFields.map((field) => (
              <div key={field.id} className="space-y-1">
                <label
                  htmlFor={field.id}
                  className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  {field.label}
                </label>
                <input
                  id={field.id}
                  type="text"
                  disabled={disabled}
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value)}
                  maxLength={field.maxLength}
                  placeholder="Not detected"
                  className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
