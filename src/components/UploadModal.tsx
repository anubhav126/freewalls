import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  LogIn,
  Plus,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  DeviceType,
  ParsedExifMetadata,
  UploadValidationErrors,
  WallpaperItem,
} from '../types/wallpaper';
import {
  SUGGESTED_CAMERA_MODELS,
  SUGGESTED_PHONE_MODELS,
  SUGGESTED_TAGS,
} from '../data/suggestions';
import {
  buildCaptureSettingsSummary,
  parseExifFromFile,
} from '../utils/exifParser';
import {
  deriveOrientation,
  formatFileSize,
  normalizeTag,
  parseTagInput,
} from '../utils/wallpaperFilters';
import {
  WALLPAPER_CONSTRAINTS,
  hasValidationErrors,
  validateUploadForm,
} from '../utils/wallpaperValidation';
import {
  createProcessingWallpaperRecord,
  finalizePublishedWallpaperRecord,
  markWallpaperFailedRecord,
} from '../lib/firebase';
import { uploadWallpaperImage } from '../lib/blobUpload';

interface UploadModalProps {
  open: boolean;
  user: User | null;
  authLoading: boolean;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onUploadSuccess: (wallpaper: WallpaperItem) => void;
}

export function UploadModal({
  open,
  user,
  authLoading,
  onClose,
  onSignIn,
  onUploadSuccess,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('camera');
  const [deviceModel, setDeviceModel] = useState('');
  const [shutterSpeed, setShutterSpeed] = useState('');
  const [iso, setIso] = useState('');
  const [aperture, setAperture] = useState('');
  const [focalLength, setFocalLength] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');

  const [exifStatus, setExifStatus] = useState<
    | { state: 'idle' }
    | { state: 'parsing' }
    | { state: 'found'; data: ParsedExifMetadata }
    | { state: 'none' }
  >({ state: 'idle' });

  const [errors, setErrors] = useState<UploadValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, submitting, onClose]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setDimensions({ width: 0, height: 0 });
    setTitle('');
    setDescription('');
    setDeviceType('camera');
    setDeviceModel('');
    setShutterSpeed('');
    setIso('');
    setAperture('');
    setFocalLength('');
    setTags([]);
    setTagDraft('');
    setExifStatus({ state: 'idle' });
    setErrors({});
    setSubmitError(null);
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  if (!open) return null;

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const objectUrl = URL.createObjectURL(file);

    setSelectedFile(file);
    setPreviewUrl(objectUrl);
    setErrors((prev) => ({ ...prev, file: undefined }));
    setSubmitError(null);

    // Detect natural image dimensions
    const img = new Image();
    img.onload = () => {
      setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      setDimensions({ width: 0, height: 0 });
      setErrors((prev) => ({
        ...prev,
        file: 'Unable to read image dimensions. Choose a valid JPEG, PNG, WebP, or AVIF photo.',
      }));
    };
    img.src = objectUrl;

    // Run real client-side EXIF binary parser
    setExifStatus({ state: 'parsing' });
    try {
      const exif = await parseExifFromFile(file);
      if (exif.foundAny) {
        setExifStatus({ state: 'found', data: exif });
        if (exif.deviceType) setDeviceType(exif.deviceType);
        if (exif.deviceModel) {
          setDeviceModel(exif.deviceModel);
          setErrors((prev) => ({ ...prev, deviceModel: undefined }));
        }
        if (exif.shutterSpeed) setShutterSpeed(exif.shutterSpeed);
        if (exif.iso) setIso(exif.iso);
        if (exif.aperture) setAperture(exif.aperture);
        if (exif.focalLength) setFocalLength(exif.focalLength);
      } else {
        setExifStatus({ state: 'none' });
      }
    } catch {
      setExifStatus({ state: 'none' });
    }
  };

  const commitTagDraft = () => {
    if (!tagDraft.trim()) return;
    const merged = parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax);
    setTags(merged);
    setTagDraft('');
    if (merged.length > 0) {
      setErrors((prev) => ({ ...prev, tags: undefined }));
    }
  };

  const handleToggleSuggestedTag = (tag: string) => {
    const clean = normalizeTag(tag);
    if (tags.includes(clean)) {
      setTags(tags.filter((t) => t !== clean));
    } else if (tags.length < WALLPAPER_CONSTRAINTS.tagsMax) {
      setTags([...tags, clean]);
      setErrors((prev) => ({ ...prev, tags: undefined }));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const finalTags = tagDraft.trim()
      ? parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax)
      : tags;
    if (tagDraft.trim()) {
      setTags(finalTags);
      setTagDraft('');
    }

    const captureSettings = buildCaptureSettingsSummary({
      focalLength,
      aperture,
      shutterSpeed,
      iso,
    });

    const validation = validateUploadForm({
      title,
      description,
      deviceType,
      deviceModel,
      shutterSpeed,
      iso,
      aperture,
      focalLength,
      captureSettings,
      tags: finalTags,
      hasFile: Boolean(selectedFile),
      fileSizeBytes: selectedFile?.size ?? 0,
      width: dimensions.width,
      height: dimensions.height,
    });

    setErrors(validation);
    if (hasValidationErrors(validation)) {
      return;
    }

    if (!user) {
      setSubmitError('Please sign in with Google above before publishing your wallpaper.');
      return;
    }

    if (!selectedFile) return;

    setSubmitting(true);
    setUploadProgress(0);
    let processingId: string | null = null;
    try {
      const orientation = deriveOrientation(dimensions.width, dimensions.height);
      const basePayload = {
        title,
        description,
        deviceType,
        deviceModel,
        shutterSpeed,
        iso,
        aperture,
        focalLength,
        captureSettings,
        tags: finalTags,
        width: dimensions.width || 1920,
        height: dimensions.height || 1080,
        fileSizeBytes: selectedFile.size,
        orientation,
      };

      processingId = await createProcessingWallpaperRecord(user, basePayload);
      const uploaded = await uploadWallpaperImage(
        user,
        selectedFile,
        (percent) => setUploadProgress(percent),
        { wallpaperId: processingId },
      );

      const created = await finalizePublishedWallpaperRecord(processingId, user, {
        ...basePayload,
        imageUrl: uploaded.imageUrl,
        thumbnailUrl: uploaded.thumbnailUrl,
        fileSizeBytes: uploaded.fileSizeBytes,
      });

      onUploadSuccess(created);
      resetForm();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      if (processingId) {
        await markWallpaperFailedRecord(processingId, msg);
      }
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const detectedOrientation =
    dimensions.width > 0 && dimensions.height > 0
      ? deriveOrientation(dimensions.width, dimensions.height)
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 shadow-2xl">
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-6 py-4 bg-white/95 dark:bg-[#111114]/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h2
              id="upload-modal-title"
              className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-50"
            >
              Upload a Wallpaper
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Original full quality · Landscape or portrait · EXIF auto-detected
            </p>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            aria-label="Close upload dialog"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-5">
          {/* Google Auth Notice if signed out */}
          {!user && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Sign in with Google to publish
                </p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Your Google name will be credited as the photographer. You can preview EXIF parsing
                  now and sign in before publishing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onSignIn()}
                disabled={authLoading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{authLoading ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            </div>
          )}

          {/* Full-quality Image Picker */}
          <div className="space-y-2">
            <label
              htmlFor="wallpaper-file-input"
              className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
            >
              Photo File (JPEG, HEIC, PNG, or WebP · up to 25 MB)
            </label>

            <input
              ref={fileInputRef}
              id="wallpaper-file-input"
              type="file"
              accept="image/jpeg,image/heic,image/heif,image/png,image/webp,.heic,.heif"
              onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
              className="sr-only"
            />

            {previewUrl && selectedFile ? (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-950">
                <div className="bg-[#0B0B0D] flex items-center justify-center max-h-60 p-3">
                  <img
                    src={previewUrl}
                    alt="Selected wallpaper preview"
                    className="max-h-52 w-auto object-contain rounded"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="font-mono tabular-nums truncate">
                    {dimensions.width > 0 ? `${dimensions.width} × ${dimensions.height}` : 'Reading...'}
                    {detectedOrientation ? ` · ${detectedOrientation}` : ''} ·{' '}
                    {formatFileSize(selectedFile.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Change file
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-9 px-4 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-900/40 hover:bg-zinc-100/80 dark:hover:bg-zinc-900 transition-colors flex flex-col items-center justify-center gap-2 text-center"
              >
                <Upload className="w-5 h-5 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
                <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Choose a full-resolution photograph
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Landscape or portrait · EXIF camera, phone, shutter speed, and ISO are read
                  automatically
                </span>
              </button>
            )}

            {errors.file && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {errors.file}
              </p>
            )}

            {/* Live EXIF Detection Feedback */}
            {exifStatus.state === 'found' && (
              <div
                data-testid="exif-detected-banner"
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 text-xs text-emerald-900 dark:text-emerald-200"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-medium">EXIF metadata extracted automatically</p>
                  <p className="font-mono text-[11px] opacity-90">
                    {[
                      exifStatus.data.deviceModel,
                      exifStatus.data.shutterSpeed,
                      exifStatus.data.iso,
                      exifStatus.data.aperture,
                      exifStatus.data.focalLength,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>
            )}

            {exifStatus.state === 'none' && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No embedded EXIF tags found in this image — enter your camera or phone details below.
              </p>
            )}
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <label
              htmlFor="upload-title"
              className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
            >
              Title
            </label>
            <input
              id="upload-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
              }}
              maxLength={WALLPAPER_CONSTRAINTS.titleMax}
              placeholder="e.g. Morning Fog Over Lofoten"
              className="w-full h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            {errors.title && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {errors.title}
              </p>
            )}
          </div>

          {/* Device Type & Model */}
          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Shot On
              </span>
              <div
                role="group"
                aria-label="Capture device category"
                className="grid grid-cols-2 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800"
              >
                <button
                  type="button"
                  onClick={() => setDeviceType('camera')}
                  aria-pressed={deviceType === 'camera'}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 text-xs font-medium rounded-md transition-colors ${
                    deviceType === 'camera'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceType('phone')}
                  aria-pressed={deviceType === 'phone'}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 text-xs font-medium rounded-md transition-colors ${
                    deviceType === 'phone'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Phone</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="upload-device-model"
                className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                {deviceType === 'camera' ? 'Camera Model' : 'Phone Model'}
              </label>
              <input
                id="upload-device-model"
                type="text"
                list="device-model-suggestions"
                value={deviceModel}
                onChange={(e) => {
                  setDeviceModel(e.target.value);
                  if (errors.deviceModel) {
                    setErrors((prev) => ({ ...prev, deviceModel: undefined }));
                  }
                }}
                maxLength={WALLPAPER_CONSTRAINTS.deviceModelMax}
                placeholder={
                  deviceType === 'camera' ? 'e.g. Sony A7 IV, Leica Q3' : 'e.g. iPhone 16 Pro, Pixel 9 Pro'
                }
                className="w-full h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
              <datalist id="device-model-suggestions">
                {(deviceType === 'camera' ? SUGGESTED_CAMERA_MODELS : SUGGESTED_PHONE_MODELS).map(
                  (model) => (
                    <option key={model} value={model} />
                  ),
                )}
              </datalist>
              {errors.deviceModel && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {errors.deviceModel}
                </p>
              )}
            </div>
          </div>

          {/* EXIF Exposure Details (Auto-filled from EXIF, editable) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="upload-shutter"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Shutter Speed
              </label>
              <input
                id="upload-shutter"
                type="text"
                value={shutterSpeed}
                onChange={(e) => setShutterSpeed(e.target.value)}
                maxLength={WALLPAPER_CONSTRAINTS.shutterSpeedMax}
                placeholder="1/250s"
                className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="upload-iso"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                ISO
              </label>
              <input
                id="upload-iso"
                type="text"
                value={iso}
                onChange={(e) => setIso(e.target.value)}
                maxLength={WALLPAPER_CONSTRAINTS.isoMax}
                placeholder="ISO 100"
                className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="upload-aperture"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Aperture
              </label>
              <input
                id="upload-aperture"
                type="text"
                value={aperture}
                onChange={(e) => setAperture(e.target.value)}
                maxLength={WALLPAPER_CONSTRAINTS.apertureMax}
                placeholder="f/2.8"
                className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="upload-focal"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Focal Length
              </label>
              <input
                id="upload-focal"
                type="text"
                value={focalLength}
                onChange={(e) => setFocalLength(e.target.value)}
                maxLength={WALLPAPER_CONSTRAINTS.focalLengthMax}
                placeholder="35mm"
                className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Metadata Tags */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="upload-tags-input"
                className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                Metadata Tags ({tags.length}/{WALLPAPER_CONSTRAINTS.tagsMax})
              </label>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Press Enter or comma to add
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="upload-tags-input"
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    commitTagDraft();
                  }
                }}
                placeholder="Add tags like minimal, mountains, night..."
                className="flex-1 h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={commitTagDraft}
                className="inline-flex items-center gap-1 h-10 px-3.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTags(tags.filter((t) => t !== tag))}
                    aria-label={`Remove tag ${tag}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950"
                  >
                    <span>{tag}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {SUGGESTED_TAGS.filter((t) => !tags.includes(t))
                .slice(0, 8)
                .map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleSuggestedTag(tag)}
                    className="px-2.5 py-1 text-xs rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors"
                  >
                    + {tag}
                  </button>
                ))}
            </div>

            {errors.tags && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {errors.tags}
              </p>
            )}
          </div>

          {/* Optional Caption */}
          <div className="space-y-1.5">
            <label
              htmlFor="upload-description"
              className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
            >
              Caption or Location (optional)
            </label>
            <textarea
              id="upload-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={WALLPAPER_CONSTRAINTS.descriptionMax}
              placeholder="Where was this taken or what inspired the shot?"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-none"
            />
          </div>

          {submitError && (
            <p
              role="alert"
              className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3.5 py-2.5"
            >
              {submitError}
            </p>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-60 transition-colors"
            >
              {submitting
                ? uploadProgress !== null && uploadProgress < 100
                  ? `Uploading ${uploadProgress}%...`
                  : 'Publishing...'
                : 'Publish Free Wallpaper'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
