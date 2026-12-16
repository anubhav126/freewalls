import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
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
  markWallpaperProcessingRecord,
} from '../lib/firebase';
import { uploadWallpaperImage } from '../lib/blobUpload';
import {
  analyzeWebWallpaperImage,
  buildSmartWebFallback,
  type WebImageAnalysisResult,
} from '../lib/imageAnalysis';

type UploadStage = 'idle' | 'uploading' | 'processing' | 'published' | 'failed';

interface UploadModalProps {
  open: boolean;
  user: User | null;
  authLoading: boolean;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onUploadSuccess: (wallpaper: WallpaperItem) => void;
  onViewWallpaper: (wallpaper: WallpaperItem) => void;
  onOwnUploadsChanged?: () => void;
}

export function UploadModal({
  open,
  user,
  authLoading,
  onClose,
  onSignIn,
  onUploadSuccess,
  onViewWallpaper,
  onOwnUploadsChanged,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const [title, setTitle] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('camera');
  const [deviceModel, setDeviceModel] = useState('');
  const [shutterSpeed, setShutterSpeed] = useState('');
  const [iso, setIso] = useState('');
  const [aperture, setAperture] = useState('');
  const [focalLength, setFocalLength] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');

  const [cameraExpanded, setCameraExpanded] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [analyzingImage, setAnalyzingImage] = useState(false);

  const [errors, setErrors] = useState<UploadValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage>('idle');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [publishedWallpaper, setPublishedWallpaper] = useState<WallpaperItem | null>(null);

  const titleEditedRef = useRef(false);
  const tagsEditedRef = useRef(false);
  const analysisJobRef = useRef(0);
  const analysisPromiseRef = useRef<Promise<WebImageAnalysisResult> | null>(null);
  const submittingRef = useRef(false);
  const processingIdRef = useRef<string | null>(null);
  const parsedExifRef = useRef<ParsedExifMetadata | null>(null);

  const isBusy = uploadStage === 'uploading' || uploadStage === 'processing';

  const resetForm = () => {
    analysisJobRef.current += 1;
    analysisPromiseRef.current = null;
    titleEditedRef.current = false;
    tagsEditedRef.current = false;
    submittingRef.current = false;
    processingIdRef.current = null;
    parsedExifRef.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setDimensions({ width: 0, height: 0 });
    setTitle('');
    setDeviceType('camera');
    setDeviceModel('');
    setShutterSpeed('');
    setIso('');
    setAperture('');
    setFocalLength('');
    setTags([]);
    setTagDraft('');
    setCameraExpanded(false);
    setDiscardConfirmOpen(false);
    setAnalyzingImage(false);
    setErrors({});
    setSubmitError(null);
    setUploadStage('idle');
    setUploadProgress(0);
    setPublishedWallpaper(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleAttemptClose = () => {
    if (isBusy || submittingRef.current) return;
    if (uploadStage === 'published' || !selectedFile) {
      resetForm();
      onClose();
      return;
    }
    setDiscardConfirmOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleAttemptClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const dimensionWarnings = useMemo(() => {
    if (!selectedFile || dimensions.width <= 0 || dimensions.height <= 0) return [];
    const warnings: string[] = [];
    if (dimensions.width > dimensions.height) {
      warnings.push('Landscape photo — suited for Desktop screens rather than portrait phones.');
    }
    if (
      Math.min(dimensions.width, dimensions.height) < 1080 ||
      Math.max(dimensions.width, dimensions.height) < 1440
    ) {
      warnings.push(
        `Low resolution (${dimensions.width} × ${dimensions.height}) — may look soft on high-DPI displays.`,
      );
    }
    return warnings;
  }, [selectedFile, dimensions]);

  const cameraSummary = useMemo(() => {
    const parts = [
      deviceModel.trim(),
      focalLength.trim(),
      aperture.trim(),
      shutterSpeed.trim(),
      iso.trim(),
    ].filter(Boolean);
    if (parts.length === 0) return 'Not detected';
    return parts.slice(0, 3).join(' · ');
  }, [aperture, deviceModel, focalLength, iso, shutterSpeed]);

  if (!open) return null;

  const handleFileSelected = async (file: File | null) => {
    if (!file || isBusy) return;

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const objectUrl = URL.createObjectURL(file);

    analysisJobRef.current += 1;
    const jobId = analysisJobRef.current;
    titleEditedRef.current = false;
    tagsEditedRef.current = false;
    processingIdRef.current = null;

    setSelectedFile(file);
    setPreviewUrl(objectUrl);
    setTitle('');
    setTags([]);
    setDeviceType('camera');
    setDeviceModel('');
    setShutterSpeed('');
    setIso('');
    setAperture('');
    setFocalLength('');
    setCameraExpanded(false);
    setDiscardConfirmOpen(false);
    setUploadStage('idle');
    setUploadProgress(0);
    setPublishedWallpaper(null);
    setErrors((prev) => ({ ...prev, file: undefined }));
    setSubmitError(null);

    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({ width: 0, height: 0 });
      img.src = objectUrl;
    });
    setDimensions(dims);

    if (dims.width === 0 || dims.height === 0) {
      setErrors((prev) => ({
        ...prev,
        file: 'Unable to read image dimensions. Choose a valid JPEG, HEIC, PNG, or WebP photo.',
      }));
    }

    let parsedExif: ParsedExifMetadata = {
      make: null,
      model: null,
      deviceModel: null,
      deviceType: null,
      shutterSpeed: null,
      iso: null,
      aperture: null,
      focalLength: null,
      lensModel: null,
      foundAny: false,
    };
    try {
      parsedExif = await parseExifFromFile(file);
      parsedExifRef.current = parsedExif;
      if (parsedExif.foundAny) {
        if (parsedExif.deviceType) setDeviceType(parsedExif.deviceType);
        if (parsedExif.deviceModel) setDeviceModel(parsedExif.deviceModel);
        if (parsedExif.shutterSpeed) setShutterSpeed(parsedExif.shutterSpeed);
        if (parsedExif.iso) setIso(parsedExif.iso);
        if (parsedExif.aperture) setAperture(parsedExif.aperture);
        if (parsedExif.focalLength) setFocalLength(parsedExif.focalLength);
      }
    } catch {
      parsedExifRef.current = parsedExif;
    }

    setAnalyzingImage(true);
    const task = analyzeWebWallpaperImage({
      file,
      previewUrl: objectUrl,
      width: dims.width || 1920,
      height: dims.height || 1080,
      parsedExif,
      user,
    });
    analysisPromiseRef.current = task;

    task
      .then((analysis) => {
        if (analysisJobRef.current !== jobId) return;
        if (!titleEditedRef.current) setTitle(analysis.title);
        if (!tagsEditedRef.current) setTags(analysis.tags);
      })
      .finally(() => {
        if (analysisJobRef.current === jobId) {
          setAnalyzingImage(false);
          analysisPromiseRef.current = null;
        }
      });
  };

  const commitTagDraft = () => {
    if (!tagDraft.trim()) return;
    tagsEditedRef.current = true;
    const merged = parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax);
    setTags(merged);
    setTagDraft('');
    if (merged.length > 0) {
      setErrors((prev) => ({ ...prev, tags: undefined }));
    }
  };

  const handleToggleSuggestedTag = (tag: string) => {
    tagsEditedRef.current = true;
    const clean = normalizeTag(tag);
    if (tags.includes(clean)) {
      setTags(tags.filter((t) => t !== clean));
    } else if (tags.length < WALLPAPER_CONSTRAINTS.tagsMax) {
      setTags([...tags, clean]);
      setErrors((prev) => ({ ...prev, tags: undefined }));
    }
  };

  const runPublish = async () => {
    if (submittingRef.current || isBusy) return;
    setSubmitError(null);

    if (!user) {
      await onSignIn();
      return;
    }

    if (!selectedFile) return;

    submittingRef.current = true;
    setUploadStage('uploading');
    setUploadProgress(5);

    try {
      let resolvedTitle = title.trim();
      let finalTags = tagDraft.trim()
        ? parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax)
        : tags;
      if (tagDraft.trim()) {
        setTags(finalTags);
        setTagDraft('');
      }

      if (
        analysisPromiseRef.current &&
        (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1)
      ) {
        const analyzed = await analysisPromiseRef.current.catch(() => null);
        if (analyzed) {
          if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
            resolvedTitle = analyzed.title;
            setTitle(analyzed.title);
          }
          if (finalTags.length < 1) {
            finalTags = analyzed.tags;
            setTags(analyzed.tags);
          }
        }
      }

      if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1) {
        const fallback = buildSmartWebFallback({
          fileName: selectedFile.name,
          width: dimensions.width || 1920,
          height: dimensions.height || 1080,
          parsedExif: parsedExifRef.current ?? {
            make: null,
            model: null,
            deviceModel: deviceModel || null,
            deviceType,
            shutterSpeed: shutterSpeed || null,
            iso: iso || null,
            aperture: aperture || null,
            focalLength: focalLength || null,
            lensModel: null,
            foundAny: false,
          },
        });
        if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
          resolvedTitle = fallback.title;
          setTitle(fallback.title);
        }
        if (finalTags.length < 1) {
          finalTags = fallback.tags;
          setTags(fallback.tags);
        }
      }

      const resolvedDeviceModel =
        deviceModel.trim().length >= WALLPAPER_CONSTRAINTS.deviceModelMin
          ? deviceModel.trim()
          : deviceType === 'phone'
            ? 'Phone Camera'
            : 'Digital Camera';

      const captureSettings = buildCaptureSettingsSummary({
        focalLength,
        aperture,
        shutterSpeed,
        iso,
      });

      const validation = validateUploadForm({
        title: resolvedTitle,
        description: '',
        deviceType,
        deviceModel: resolvedDeviceModel,
        shutterSpeed,
        iso,
        aperture,
        focalLength,
        captureSettings,
        tags: finalTags,
        hasFile: Boolean(selectedFile),
        fileSizeBytes: selectedFile.size,
        width: dimensions.width,
        height: dimensions.height,
      });

      setErrors(validation);
      if (hasValidationErrors(validation)) {
        setUploadStage('idle');
        return;
      }

      const orientation = deriveOrientation(dimensions.width, dimensions.height);
      const basePayload = {
        title: resolvedTitle,
        description: '',
        deviceType,
        deviceModel: resolvedDeviceModel,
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

      let processingId = processingIdRef.current;
      if (processingId) {
        await markWallpaperProcessingRecord(processingId);
      } else {
        processingId = await createProcessingWallpaperRecord(user, basePayload);
        processingIdRef.current = processingId;
      }
      onOwnUploadsChanged?.();

      const uploaded = await uploadWallpaperImage(
        user,
        selectedFile,
        (percent) => {
          setUploadProgress(percent);
          if (percent >= 85) {
            setUploadStage('processing');
          }
        },
        { wallpaperId: processingId },
      );

      setUploadStage('processing');

      const created = await finalizePublishedWallpaperRecord(processingId, user, {
        ...basePayload,
        imageUrl: uploaded.imageUrl,
        thumbnailUrl: uploaded.thumbnailUrl,
        fileSizeBytes: uploaded.fileSizeBytes,
      });

      setPublishedWallpaper(created);
      setUploadStage('published');
      onUploadSuccess(created);
      onOwnUploadsChanged?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      if (processingIdRef.current) {
        await markWallpaperFailedRecord(processingIdRef.current, msg);
        onOwnUploadsChanged?.();
      }
      setSubmitError(msg);
      setUploadStage('failed');
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runPublish();
  };

  const creditedName = user?.displayName?.trim() || 'Photographer';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleAttemptClose();
      }}
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 bg-white dark:bg-[#111114] border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <h2
            id="upload-modal-title"
            className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-50"
          >
            Upload Wallpaper
          </h2>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleAttemptClose}
            aria-label="Close upload dialog"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-45 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          id="wallpaper-file-input"
          type="file"
          accept="image/jpeg,image/heic,image/heif,image/png,image/webp,.heic,.heif"
          onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
          className="sr-only"
        />

        {discardConfirmOpen && (
          <div className="px-6 py-3.5 bg-zinc-100 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              Discard your selected photo and edits?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDiscardConfirmOpen(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  onClose();
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {!selectedFile ? (
          /* Step 1: Choose photo */
          <div className="p-6 sm:p-10 flex-1 flex items-center justify-center">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = e.dataTransfer.files?.[0] ?? null;
                void handleFileSelected(dropped);
              }}
              className="w-full py-14 px-6 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-900/40 hover:bg-zinc-100/80 dark:hover:bg-zinc-900 transition-colors flex flex-col items-center justify-center gap-3 text-center"
            >
              <span className="w-14 h-14 rounded-2xl bg-zinc-200/70 dark:bg-zinc-800 flex items-center justify-center text-zinc-800 dark:text-zinc-100">
                <Upload className="w-6 h-6" aria-hidden="true" />
              </span>
              <span className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                Choose photo
              </span>
              <span className="text-sm text-zinc-500 dark:text-zinc-400 max-w-xs">
                Pick a photo you took. We'll fill in the details.
              </span>
            </button>
          </div>
        ) : uploadStage === 'published' && publishedWallpaper ? (
          /* Published State */
          <>
            <div className="p-8 sm:p-12 flex-1 flex flex-col items-center justify-center text-center gap-3">
              <span className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <Check className="w-7 h-7" aria-hidden="true" />
              </span>
              <h3 className="font-display text-xl font-semibold text-zinc-950 dark:text-zinc-50">
                Wallpaper published
              </h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                “{publishedWallpaper.title}” is clean and live in Explore.
              </p>
            </div>
            <div className="px-6 py-4 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const target = publishedWallpaper;
                  resetForm();
                  onClose();
                  onViewWallpaper(target);
                }}
                className="w-full h-11 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-sm font-semibold transition-colors"
              >
                View wallpaper
              </button>
            </div>
          </>
        ) : (
          /* Step 2: Review and publish */
          <form onSubmit={handleSubmit} noValidate className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* 1. Large photo preview + Change photo */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-950">
                {previewUrl && (
                  <div className="bg-[#0B0B0D] flex items-center justify-center max-h-64 p-3">
                    <img
                      src={previewUrl}
                      alt="Selected wallpaper preview"
                      className="max-h-56 w-auto object-contain rounded"
                    />
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="font-mono tabular-nums truncate">
                    {dimensions.width > 0 ? `${dimensions.width} × ${dimensions.height}` : 'Reading...'} ·{' '}
                    {formatFileSize(selectedFile.size)}
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium hover:bg-zinc-300/70 dark:hover:bg-zinc-700 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Change photo</span>
                  </button>
                </div>
              </div>

              {errors.file && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {errors.file}
                </p>
              )}

              {/* Non-blocking warnings */}
              {dimensionWarnings.length > 0 && (
                <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    {dimensionWarnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Title (prefilled and editable, no "Auto-decided" copy) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="upload-title"
                    className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                  >
                    Title
                  </label>
                  {analyzingImage && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" aria-hidden="true" />
                  )}
                </div>
                <input
                  id="upload-title"
                  type="text"
                  disabled={isBusy}
                  value={title}
                  onChange={(e) => {
                    titleEditedRef.current = e.target.value.trim().length > 0;
                    setTitle(e.target.value);
                    if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
                  }}
                  maxLength={WALLPAPER_CONSTRAINTS.titleMax}
                  placeholder={analyzingImage ? 'Analyzing photo...' : 'Enter a title'}
                  className="w-full h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
                {errors.title && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {errors.title}
                  </p>
                )}
              </div>

              {/* 3. Tags as editable chips */}
              <div className="space-y-2">
                <label
                  htmlFor="upload-tags-input"
                  className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  Tags ({tags.length}/{WALLPAPER_CONSTRAINTS.tagsMax})
                </label>

                {tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          tagsEditedRef.current = true;
                          setTags(tags.filter((t) => t !== tag));
                        }}
                        aria-label={`Remove tag ${tag}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950"
                      >
                        <span>{tag}</span>
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    id="upload-tags-input"
                    type="text"
                    disabled={isBusy}
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        commitTagDraft();
                      }
                    }}
                    placeholder="Add tag (e.g. minimal, night)"
                    className="flex-1 h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={commitTagDraft}
                    className="inline-flex items-center gap-1 h-10 px-3.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {SUGGESTED_TAGS.filter((t) => !tags.includes(t))
                    .slice(0, 6)
                    .map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        disabled={isBusy}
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

              {/* 4. Collapsed Camera details row */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50/50 dark:bg-zinc-950/60">
                <button
                  type="button"
                  onClick={() => setCameraExpanded((prev) => !prev)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Camera details
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {cameraSummary}
                    </p>
                  </div>
                  {cameraExpanded ? (
                    <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                  )}
                </button>

                {cameraExpanded && (
                  <div className="p-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="grid grid-cols-2 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setDeviceType('camera')}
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
                        disabled={isBusy}
                        onClick={() => setDeviceType('phone')}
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
                        disabled={isBusy}
                        list="device-model-suggestions"
                        value={deviceModel}
                        onChange={(e) => setDeviceModel(e.target.value)}
                        maxLength={WALLPAPER_CONSTRAINTS.deviceModelMax}
                        placeholder="Not detected"
                        className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                      />
                      <datalist id="device-model-suggestions">
                        {(deviceType === 'camera' ? SUGGESTED_CAMERA_MODELS : SUGGESTED_PHONE_MODELS).map(
                          (model) => (
                            <option key={model} value={model} />
                          ),
                        )}
                      </datalist>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="upload-shutter"
                          className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                        >
                          Shutter Speed
                        </label>
                        <input
                          id="upload-shutter"
                          type="text"
                          disabled={isBusy}
                          value={shutterSpeed}
                          onChange={(e) => setShutterSpeed(e.target.value)}
                          maxLength={WALLPAPER_CONSTRAINTS.shutterSpeedMax}
                          placeholder="Not detected"
                          className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="upload-iso"
                          className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                        >
                          ISO
                        </label>
                        <input
                          id="upload-iso"
                          type="text"
                          disabled={isBusy}
                          value={iso}
                          onChange={(e) => setIso(e.target.value)}
                          maxLength={WALLPAPER_CONSTRAINTS.isoMax}
                          placeholder="Not detected"
                          className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="upload-aperture"
                          className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                        >
                          Aperture
                        </label>
                        <input
                          id="upload-aperture"
                          type="text"
                          disabled={isBusy}
                          value={aperture}
                          onChange={(e) => setAperture(e.target.value)}
                          maxLength={WALLPAPER_CONSTRAINTS.apertureMax}
                          placeholder="Not detected"
                          className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="upload-focal"
                          className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                        >
                          Focal Length
                        </label>
                        <input
                          id="upload-focal"
                          type="text"
                          disabled={isBusy}
                          value={focalLength}
                          onChange={(e) => setFocalLength(e.target.value)}
                          maxLength={WALLPAPER_CONSTRAINTS.focalLengthMax}
                          placeholder="Not detected"
                          className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Credited as {name} once signed in */}
              {user && (
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300">
                  <span>
                    Credited as <strong className="font-semibold text-zinc-950 dark:text-zinc-50">{creditedName}</strong>
                  </span>
                </div>
              )}

              {/* 6. Rights confirmation text */}
              <p className="text-[11px] text-center text-zinc-500 dark:text-zinc-400 px-2">
                By publishing, you confirm you took this photo and that anyone can download it for free.
              </p>

              {/* Progress / processing indicator */}
              {isBusy && (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>
                      {uploadStage === 'processing'
                        ? 'Processing your wallpaper'
                        : `Uploading photo... ${uploadProgress}%`}
                    </span>
                  </div>
                  {uploadStage === 'uploading' && (
                    <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-zinc-950 dark:bg-zinc-100 transition-all duration-150"
                        style={{ width: `${Math.max(5, uploadProgress)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 space-y-2.5"
                >
                  <p className="text-xs text-red-600 dark:text-red-400">{submitError}</p>
                  {uploadStage === 'failed' && (
                    <button
                      type="button"
                      onClick={() => void runPublish()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 7. Publish or Sign in to publish */}
            <div className="px-6 py-4 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 shrink-0">
              {user ? (
                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-60 text-sm font-semibold transition-colors"
                >
                  {isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {uploadStage === 'processing'
                      ? 'Processing your wallpaper...'
                      : uploadStage === 'uploading'
                        ? `Uploading... ${uploadProgress}%`
                        : uploadStage === 'failed'
                          ? 'Retry'
                          : 'Publish'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void onSignIn()}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-60 text-sm font-semibold transition-colors"
                >
                  {authLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{authLoading ? 'Signing in...' : 'Sign in to publish'}</span>
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
