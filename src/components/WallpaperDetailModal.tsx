import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  Aperture,
  Camera,
  ChevronLeft,
  ChevronRight,
  Flag,
  Gauge,
  ImageOff,
  Maximize2,
  RefreshCw,
  Share2,
  Smartphone,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import { LEGAL_CONTACT_EMAIL } from '../data/legalContent';
import { useViewerMedia } from '../utils/viewerMedia';
import { useAccessibleDialog } from '../utils/modalFocus';
import { resolveGalleryReturnFocusTarget } from '../utils/viewerNavigation';
import {
  LightboxOverlay,
  QualityBadge,
  resolveViewerKeyShortcut,
  type ViewerShortcutAction,
  type ViewerShortcutEventLike,
} from './LightboxOverlay';
import { buildRicherExifDetails } from '../utils/exifDetails';
import {
  computeLockedCropPlan,
  exportCroppedWallpaper,
  type CropPresetId,
} from '../utils/cropExport';
import {
  buildDownloadVariantOptions,
  type DownloadVariantKey,
} from '../utils/downloadDetails';
import { CropExportPanel } from './CropExportPanel';
import { DownloadVariantPanel } from './DownloadVariantPanel';
import { PhotographerLink } from './PhotographerLink';
import { RelatedWallpapersSection } from './RelatedWallpapersSection';
import {
  formatFileSize,
  formatResolution,
  getResolutionTier,
} from '../utils/wallpaperFilters';
import { downloadWallpaperFile } from '../utils/wallpaperDownload';

/**
 * Formats the wallpaper download count with singular/plural grammar.
 */
export function formatDownloadCountLabel(count: number): string {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${safeCount.toLocaleString('en-US')} ${safeCount === 1 ? 'full-res download' : 'full-res downloads'}`;
}

/**
 * Formats a 1-based viewer position indicator ("1 / 2") when both indices are valid.
 */
export function formatViewerPositionLabel(
  currentIndex?: number,
  totalCount?: number,
): string | null {
  if (
    typeof currentIndex !== 'number' ||
    typeof totalCount !== 'number' ||
    !Number.isInteger(currentIndex) ||
    !Number.isInteger(totalCount) ||
    currentIndex < 0 ||
    totalCount <= 0 ||
    currentIndex >= totalCount
  ) {
    return null;
  }
  return `${currentIndex + 1} / ${totalCount}`;
}

export const REPORT_ISSUE_REASONS = [
  'Broken file',
  'Content concern',
  'Copyright / rights complaint',
] as const;

export type ReportIssueReason = (typeof REPORT_ISSUE_REASONS)[number];

/**
 * Builds a prefilled mailto URI for reporting a wallpaper issue.
 */
export function buildReportIssueMailto(
  wallpaper: Pick<WallpaperItem, 'id' | 'title'>,
  reason: string,
): string {
  const safeReason = reason.trim() || REPORT_ISSUE_REASONS[0];
  const safeId = wallpaper.id.trim() || 'unknown';
  const safeTitle = wallpaper.title.trim() || 'Untitled wallpaper';
  const subject = `[Free Walls] Issue report (${safeReason}): ${safeTitle}`;
  const body = [
    `Reason: ${safeReason}`,
    `Wallpaper ID: ${safeId}`,
    `Title: ${safeTitle}`,
    '',
    'Additional details:',
  ].join('\n');
  return `mailto:${LEGAL_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

interface WallpaperDetailModalProps {
  wallpaper: WallpaperItem | null;
  isFavorited: boolean;
  canDelete: boolean;
  deleting: boolean;
  replacing?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  currentIndex?: number;
  totalCount?: number;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onOpenTerms?: () => void;
  onNotify?: (message: string) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onSelectTag: (tag: string) => void;
  onSelectQuery?: (query: string) => void;
  onSelectPhotographer?: (uploaderUid: string) => void;
  relatedWallpapers?: WallpaperItem[];
  onSelectRelated?: (wallpaper: WallpaperItem) => void;
  onDelete: (wallpaper: WallpaperItem) => void;
  onReplacePhoto?: (wallpaper: WallpaperItem, file: File) => void;
}

export {
  resolveViewerKeyShortcut,
  type ViewerShortcutAction,
  type ViewerShortcutEventLike,
};

function formatUploadDate(createdAtMs: number): string {
  if (!Number.isFinite(createdAtMs) || createdAtMs <= 0) {
    return 'Recently';
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(createdAtMs));
}

function getOriginalExtension(imageUrl: string): string {
  const path = imageUrl.split(/[?#]/)[0];
  return path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '';
}

export function getDownloadInfo(
  wallpaper: Pick<WallpaperItem, 'imageUrl' | 'width' | 'height' | 'fileSizeBytes'>,
  conversionAvailable = false,
) {
  const extension = getOriginalExtension(wallpaper.imageUrl);
  const format =
    extension === 'jpg' || extension === 'jpeg'
      ? 'JPEG'
      : extension === 'heic' || extension === 'heif'
        ? 'HEIC'
        : extension === 'png'
          ? 'PNG'
          : extension === 'webp'
            ? 'WEBP'
            : extension === 'avif'
              ? 'AVIF'
              : 'ORIGINAL';
  const dimensions = formatResolution(wallpaper.width, wallpaper.height);
  const size = formatFileSize(wallpaper.fileSizeBytes);
  return {
    format,
    dimensions,
    size,
    label: `Download original · ${format} · ${size}`,
    jpegCopyLabel: 'Download JPEG copy',
    jpegCopyAvailable:
      conversionAvailable && (extension === 'heic' || extension === 'heif'),
  };
}

export function canConvertHeicToJpeg(wallpaper: WallpaperItem | null): boolean {
  if (!wallpaper || typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  const extension = getOriginalExtension(wallpaper.imageUrl);
  return (
    (extension === 'heic' || extension === 'heif') &&
    typeof window.createImageBitmap === 'function' &&
    typeof document.createElement('canvas').toBlob === 'function'
  );
}

export function WallpaperDetailModal({
  wallpaper,
  isFavorited,
  canDelete,
  deleting,
  replacing = false,
  hasPrev = false,
  hasNext = false,
  currentIndex,
  totalCount,
  restoreFocusRef,
  onClose,
  onPrev,
  onNext,
  onOpenTerms,
  onNotify,
  onToggleFavorite,
  onTrackDownload,
  onSelectTag,
  onSelectQuery,
  onSelectPhotographer,
  relatedWallpapers,
  onSelectRelated,
  onDelete,
  onReplacePhoto,
}: WallpaperDetailModalProps) {
  const wallpaperId = wallpaper?.id ?? null;
  const media = useViewerMedia(wallpaper, 'detail');
  const { displaySrc } = media;
  const hasFatalImageError = !displaySrc;
  const [downloading, setDownloading] = useState(false);
  const [jpegConversionAvailable, setJpegConversionAvailable] = useState(false);
  const [activeVariant, setActiveVariant] = useState<DownloadVariantKey>('original');
  const [cropPreset, setCropPreset] = useState<CropPresetId | null>(null);
  const [cropOffset, setCropOffset] = useState({ x: 0.5, y: 0.5 });
  const [cachedJpegBytes, setCachedJpegBytes] = useState<number | null>(null);
  const [cachedCropBytes, setCachedCropBytes] = useState<{ key: string; bytes: number } | null>(
    null,
  );
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportIssueReason>(REPORT_ISSUE_REASONS[0]);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const inFlightDownloadRef = useRef(false);
  const downloadGenerationRef = useRef(0);
  const lastWallpaperIdRef = useRef<string | null>(wallpaperId);
  if (wallpaperId) {
    lastWallpaperIdRef.current = wallpaperId;
  }
  const detailDialogRef = useRef<HTMLDivElement | null>(null);
  const detailCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const zoomTriggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const closeLightbox = useCallback(() => {
    setLightboxOpen(false);
  }, []);

  const isLightboxActive = Boolean(wallpaper && lightboxOpen && !hasFatalImageError);

  useAccessibleDialog({
    open: Boolean(wallpaper),
    onClose,
    containerRef: detailDialogRef,
    initialFocusRef: detailCloseBtnRef,
    restoreFocusRef,
    fallbackFocusSelector: '#gallery-results',
    resolveFallbackFocus: (doc, canFocusEl) =>
      resolveGalleryReturnFocusTarget({
        doc,
        opener: null,
        wallpaperId: lastWallpaperIdRef.current,
        fallbackSelector: '#gallery-results',
        canFocusElement: canFocusEl,
      }),
    trapFocus: !isLightboxActive,
    closeOnEscape: !isLightboxActive,
  });

  // Sync active wallpaper ID and reset transient state cleanly when switching or closing
  useEffect(() => {
    downloadGenerationRef.current += 1;
    inFlightDownloadRef.current = false;

    setDownloading(false);
    setActiveVariant('original');
    setCropPreset(null);
    setCropOffset({ x: 0.5, y: 0.5 });
    setCachedJpegBytes(null);
    setCachedCropBytes(null);
    setDownloadError(null);
    setConfirmDelete(false);
    setReportOpen(false);
    setReportReason(REPORT_ISSUE_REASONS[0]);

    if (!wallpaperId) {
      setLightboxOpen(false);
    }

    return () => {
      downloadGenerationRef.current += 1;
      inFlightDownloadRef.current = false;
    };
  }, [wallpaperId]);

  useEffect(() => {
    setJpegConversionAvailable(canConvertHeicToJpeg(wallpaper));
  }, [wallpaperId, wallpaper?.imageUrl]);

  useEffect(() => {
    if (hasFatalImageError && lightboxOpen) {
      closeLightbox();
    }
    // Navigation and failed upgrades can remove the control that held focus.
    if (wallpaperId && !isLightboxActive && document.activeElement === document.body) {
      detailCloseBtnRef.current?.focus({ preventScroll: true });
    }
  }, [wallpaperId, hasFatalImageError, lightboxOpen, isLightboxActive, closeLightbox]);

  // Keyboard navigation for Prev/Next in detail dialog (LightboxOverlay handles lightbox keys)
  useEffect(() => {
    if (!wallpaper || isLightboxActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        !(e.target instanceof Node) ||
        !detailDialogRef.current?.contains(e.target)
      ) {
        return;
      }
      const action = resolveViewerKeyShortcut(e, {
        lightboxOpen: false,
        hasPrev: Boolean(hasPrev && onPrev),
        hasNext: Boolean(hasNext && onNext),
      });
      if (!action) return;

      e.preventDefault();
      if (action.type === 'prev') {
        onPrev?.();
      } else if (action.type === 'next') {
        onNext?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [wallpaper, isLightboxActive, hasPrev, hasNext, onPrev, onNext]);

  if (!wallpaper) return null;

  const handleRetry = () => {
    if (!isLightboxActive) {
      detailCloseBtnRef.current?.focus({ preventScroll: true });
    }
    media.retry();
  };

  const openLightbox = () => {
    if (hasFatalImageError) return;
    setLightboxOpen(true);
  };

  const handleShareWallpaper = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/wallpaper/${encodeURIComponent(wallpaper.id)}`
        : wallpaper.imageUrl;
    const meta = [wallpaper.deviceModel, wallpaper.captureSettings].filter(Boolean).join(' · ');
    const shareText = `${wallpaper.title} by ${wallpaper.uploaderName || 'Photographer'}${meta ? ` (${meta})` : ''}`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: wallpaper.title,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        onNotify?.('Link copied to clipboard');
        return;
      } catch {
        // Fall through
      }
    }
    onNotify?.('Could not share link');
  };

  const positionLabel = formatViewerPositionLabel(currentIndex, totalCount);
  const cropPlan = cropPreset
    ? computeLockedCropPlan({
        sourceWidth: wallpaper.width,
        sourceHeight: wallpaper.height,
        orientation: wallpaper.orientation,
        presetId: cropPreset,
        offsetX: cropOffset.x,
        offsetY: cropOffset.y,
      })
    : null;
  const cropCacheKey = cropPlan
    ? `${cropPlan.preset.id}:${cropPlan.cropRect.sx},${cropPlan.cropRect.sy},${cropPlan.cropRect.sw}x${cropPlan.cropRect.sh}`
    : null;
  const activeCachedCropBytes =
    cropCacheKey && cachedCropBytes?.key === cropCacheKey ? cachedCropBytes.bytes : null;
  const downloadVariants = buildDownloadVariantOptions({
    wallpaper,
    jpegConversionAvailable,
    cachedJpegBytes,
    cropPlan: cropPlan
      ? {
          presetId: cropPlan.preset.id,
          presetLabel: cropPlan.preset.label,
          exportWidth: cropPlan.exportWidth,
          exportHeight: cropPlan.exportHeight,
          estimatedBytes: cropPlan.estimatedBytes,
          isSmallSource: cropPlan.isSmallSource,
          isDownscaledForMemory: cropPlan.isDownscaledForMemory,
        }
      : null,
    cachedCropBytes: activeCachedCropBytes,
  });
  const qualityTier = getResolutionTier(wallpaper.width, wallpaper.height);
  const detailStatus = media.fallback ? 'fallback' : media.loading ? 'loading' : 'ready';
  const qualityLabel = media.fallback
    ? 'Preview only'
    : media.loading
      ? 'Loading image...'
      : media.target === wallpaper.imageUrl ? 'Full resolution' : 'High-quality preview';
  const formattedDate = formatUploadDate(wallpaper.createdAtMs);
  const uploaderLabel = wallpaper.uploaderName.trim() || 'Photographer';
  const richerExif = buildRicherExifDetails({
    imageUrl: wallpaper.imageUrl,
    width: wallpaper.width,
    height: wallpaper.height,
    orientation: wallpaper.orientation,
    deviceType: wallpaper.deviceType,
    deviceModel: wallpaper.deviceModel,
    shutterSpeed: wallpaper.shutterSpeed,
    iso: wallpaper.iso,
    aperture: wallpaper.aperture,
    focalLength: wallpaper.focalLength,
  });

  const handleSelectCropPreset = (presetId: CropPresetId | null) => {
    setDownloadError(null);
    setCachedCropBytes(null);
    setCropPreset(presetId);
    setCropOffset({ x: 0.5, y: 0.5 });
    setActiveVariant(presetId ? 'crop' : 'original');
  };

  const handleChangeCropOffset = (nextX: number, nextY: number) => {
    setDownloadError(null);
    setCachedCropBytes(null);
    setCropOffset({ x: nextX, y: nextY });
  };

  const handleResetCrop = () => {
    setDownloadError(null);
    setCachedCropBytes(null);
    setCropPreset(null);
    setCropOffset({ x: 0.5, y: 0.5 });
    setActiveVariant('original');
  };

  const handleDownloadJpegCopy = async () => {
    if (!downloadVariants.jpeg.available || inFlightDownloadRef.current || downloading) return;
    const generation = downloadGenerationRef.current;
    inFlightDownloadRef.current = true;
    setDownloading(true);
    setDownloadError(null);
    let bitmap: ImageBitmap | null = null;
    let canvas: HTMLCanvasElement | null = null;
    try {
      const decodeBlob = async (url: string): Promise<ImageBitmap> => {
        const response = await fetch(url, { mode: 'cors' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        return await createImageBitmap(blob, { imageOrientation: 'from-image' });
      };

      try {
        bitmap = await decodeBlob(wallpaper.imageUrl);
      } catch (primaryErr) {
        const fallbackPreview = wallpaper.previewUrl || displaySrc || wallpaper.thumbnailUrl;
        if (!fallbackPreview || fallbackPreview === wallpaper.imageUrl) {
          throw primaryErr;
        }
        bitmap = await decodeBlob(fallbackPreview);
      }

      if (downloadGenerationRef.current !== generation) return;

      canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('JPEG canvas unavailable');
      context.drawImage(bitmap, 0, 0);
      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        canvas!.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('JPEG conversion failed'));
        }, 'image/jpeg', 0.92);
      });
      if (downloadGenerationRef.current !== generation) return;
      const jpegUrl = URL.createObjectURL(jpegBlob);
      const link = document.createElement('a');
      link.href = jpegUrl;
      link.download = downloadVariants.jpeg.downloadFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(jpegUrl), 10_000);
      setCachedJpegBytes(jpegBlob.size);
      onTrackDownload(wallpaper);
    } catch {
      if (downloadGenerationRef.current !== generation) return;
      const msg = 'Could not create a JPEG copy. Please try again.';
      setDownloadError(msg);
      onNotify?.('Could not create a JPEG copy');
    } finally {
      bitmap?.close();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (downloadGenerationRef.current === generation) {
        inFlightDownloadRef.current = false;
        setDownloading(false);
      }
    }
  };

  const handleDownloadCrop = async () => {
    if (!cropPreset || !downloadVariants.crop.available || inFlightDownloadRef.current || downloading) {
      return;
    }
    const generation = downloadGenerationRef.current;
    inFlightDownloadRef.current = true;
    setDownloading(true);
    setDownloadError(null);
    try {
      const result = await exportCroppedWallpaper({
        imageUrl: wallpaper.imageUrl,
        previewUrl: wallpaper.previewUrl || displaySrc || wallpaper.thumbnailUrl,
        title: wallpaper.title,
        deviceModel: wallpaper.deviceModel,
        orientation: wallpaper.orientation,
        presetId: cropPreset,
        offsetX: cropOffset.x,
        offsetY: cropOffset.y,
      });
      if (downloadGenerationRef.current !== generation) return;
      if (!result.ok) {
        setDownloadError(result.error);
        onNotify?.(result.error);
        return;
      }
      if (cropCacheKey) {
        setCachedCropBytes({ key: cropCacheKey, bytes: result.bytes });
      }
      onTrackDownload(wallpaper);
    } finally {
      if (downloadGenerationRef.current === generation) {
        inFlightDownloadRef.current = false;
        setDownloading(false);
      }
    }
  };

  const runOriginalTransfer = () => {
    if (inFlightDownloadRef.current || downloading) return;
    const generation = downloadGenerationRef.current;
    inFlightDownloadRef.current = true;
    setDownloading(true);
    setDownloadError(null);
    void downloadWallpaperFile(wallpaper)
      .then(() => {
        if (downloadGenerationRef.current !== generation) return;
        onTrackDownload(wallpaper);
      })
      .catch(() => {
        if (downloadGenerationRef.current !== generation) return;
        setDownloadError('Could not download the original file. Please try again.');
        onNotify?.('Could not download the original file');
      })
      .finally(() => {
        if (downloadGenerationRef.current === generation) {
          inFlightDownloadRef.current = false;
          setDownloading(false);
        }
      });
  };

  const handleDownloadOriginalClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (inFlightDownloadRef.current || downloading) {
      e.preventDefault();
      return;
    }
    setDownloadError(null);
    if (wallpaper.imageUrl.startsWith('/api/uploads/')) {
      onTrackDownload(wallpaper);
      return;
    }
    e.preventDefault();
    runOriginalTransfer();
  };

  const handleDownloadVariant = (variant: DownloadVariantKey) => {
    if (variant === 'jpeg') {
      void handleDownloadJpegCopy();
    } else if (variant === 'crop') {
      void handleDownloadCrop();
    }
  };

  const handleRetryDownload = () => {
    if (activeVariant === 'jpeg') {
      void handleDownloadJpegCopy();
    } else if (activeVariant === 'crop') {
      void handleDownloadCrop();
    } else {
      runOriginalTransfer();
    }
  };

  return (
    <>
      <div
        ref={detailDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-modal-title"
        tabIndex={-1}
        data-testid="detail-dialog"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm focus-visible:outline-none"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          data-testid="detail-panel"
          className="relative w-full max-w-6xl max-h-[92vh] overflow-y-auto lg:overflow-hidden rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 shadow-2xl grid grid-cols-1 lg:grid-cols-[1fr_390px]"
        >
          {/* Share & Close buttons */}
          <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleShareWallpaper()}
              aria-label="Share wallpaper"
              className="w-11 h-11 rounded-xl flex items-center justify-center bg-black/60 text-white hover:bg-black/80 lg:bg-zinc-100 lg:text-zinc-700 lg:hover:bg-zinc-200 lg:dark:bg-zinc-800 lg:dark:text-zinc-200 lg:dark:hover:bg-zinc-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              ref={detailCloseBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close wallpaper details"
              className="w-11 h-11 rounded-xl flex items-center justify-center bg-black/60 text-white hover:bg-black/80 lg:bg-zinc-100 lg:text-zinc-700 lg:hover:bg-zinc-200 lg:dark:bg-zinc-800 lg:dark:text-zinc-200 lg:dark:hover:bg-zinc-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Left / Top: Progressive high-resolution preview stage */}
          <div className="relative bg-[#0B0B0D] flex items-center justify-center p-4 pb-14 sm:p-8 sm:pb-14 min-w-0 min-h-[300px] lg:min-h-[600px] lg:max-h-[92vh]">
            {hasFatalImageError ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="detail-preview-error"
                className="flex flex-col items-center justify-center gap-4 text-center max-w-md min-w-0 px-6 py-12 rounded-2xl bg-zinc-900/80 border border-white/10 text-zinc-200"
              >
                <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-300">
                  <ImageOff className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-white break-all">{wallpaper.title}</p>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    The preview could not load. You can still download the original file below.
                  </p>
                </div>
                {media.canRetry && <button
                  type="button"
                  data-testid="retry-preview-button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0D]"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry preview</span>
                </button>}
              </div>
            ) : (
              <>
                {[displaySrc, media.preload].filter(Boolean).map(src => (
                  <img
                    key={wallpaper.id + ':' + src}
                    src={src}
                    alt={src === displaySrc ? `${wallpaper.title} — shot on ${wallpaper.deviceModel} by ${uploaderLabel}` : ''}
                    aria-hidden={src !== displaySrc}
                    decoding="async"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    onLoad={() => media.onLoad(src)}
                    onError={() => media.onError(src)}
                    onClick={openLightbox}
                    className={src === displaySrc
                      ? 'max-w-full max-h-[62vh] lg:max-h-[80vh] w-auto h-auto object-contain rounded-lg cursor-zoom-in'
                      : 'absolute w-0 h-0 opacity-0 pointer-events-none'}
                  />
                ))}

                <div className="absolute inset-x-3 sm:inset-x-4 bottom-3 sm:bottom-4 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="pointer-events-auto flex items-center gap-2 min-w-0">
                    <QualityBadge
                      tone={detailStatus}
                      label={qualityLabel}
                      testId="detail-quality-indicator"
                    />
                    {positionLabel && (
                      <span
                        data-testid="detail-position-indicator"
                        className="inline-flex items-center px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-white/95 text-[11px] font-mono tabular-nums font-medium backdrop-blur-md select-none shrink-0"
                      >
                        {positionLabel}
                      </span>
                    )}
                    {detailStatus === 'fallback' && (
                      <button
                        type="button"
                        data-testid="retry-fullres-button"
                        onClick={handleRetry}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 hover:bg-black/85 border border-white/15 text-white text-[11px] font-medium backdrop-blur-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        <span>Retry preview</span>
                      </button>
                    )}
                  </div>
                  <button
                    ref={zoomTriggerBtnRef}
                    type="button"
                    onClick={openLightbox}
                    aria-label="Open full-screen lightbox"
                    className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/85 border border-white/15 text-white text-xs font-medium backdrop-blur-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Zoom</span>
                  </button>
                </div>
              </>
            )}

          {hasPrev && onPrev && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous wallpaper"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 border border-white/10 text-white backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          {hasNext && onNext && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Next wallpaper"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 border border-white/10 text-white backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Right / Bottom: Photographer, EXIF details & Download panel */}
        <div className="min-w-0 flex flex-col justify-between p-6 lg:p-7 lg:max-h-[92vh] lg:overflow-y-auto border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800 space-y-6">
          <div className="space-y-6">
            {/* Title & Description */}
            <div className="lg:pr-24 space-y-2 min-w-0">
              <p className="text-xs text-zinc-500 dark:text-zinc-400 capitalize">
                {wallpaper.orientation} wallpaper · {qualityTier}
              </p>
              <h2
                id="detail-modal-title"
                className="font-display text-2xl font-semibold min-w-0 [overflow-wrap:anywhere] tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug"
              >
                {wallpaper.title}
              </h2>
              {wallpaper.description && (
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {wallpaper.description}
                </p>
              )}
            </div>

            {/* Photographer Attribution */}
            <div className="flex items-center gap-3 py-3.5 border-y border-zinc-200/80 dark:border-zinc-800/80">
              {wallpaper.uploaderPhotoUrl ? (
                <img
                  src={wallpaper.uploaderPhotoUrl}
                  alt={uploaderLabel}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover shrink-0 ring-1 ring-zinc-200 dark:ring-zinc-800"
                />
              ) : (
                <span className="w-9 h-9 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-semibold flex items-center justify-center shrink-0">
                  {uploaderLabel.charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <PhotographerLink
                  uploaderUid={wallpaper.uploaderUid}
                  displayName={uploaderLabel}
                  onSelectPhotographer={
                    onSelectPhotographer
                      ? (uid) => {
                          onSelectPhotographer(uid);
                          onClose();
                        }
                      : onSelectQuery
                        ? () => {
                            onSelectQuery(uploaderLabel);
                            onClose();
                          }
                        : undefined
                  }
                  className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate hover:underline text-left block max-w-full rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                />
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Uploaded {formattedDate}
                </p>
              </div>
            </div>

            {/* Capture Device & EXIF Metadata */}
            <div className="space-y-3" data-testid="exif-metadata-section">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-200 tracking-wide">
                  Camera &amp; EXIF Metadata
                </h3>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                  {wallpaper.deviceType === 'phone' ? (
                    <>
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Phone</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Camera</span>
                    </>
                  )}
                </span>
              </div>

              <dl className="grid grid-cols-2 border-y border-zinc-200/80 dark:border-zinc-800/80 text-sm">
                <div className="col-span-2 py-2.5 min-w-0">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">Device</dt>
                  <dd
                    data-testid="detail-device-model"
                    className="font-medium text-zinc-950 dark:text-zinc-100 mt-0.5"
                  >
                    {onSelectQuery ? (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectQuery(wallpaper.deviceModel);
                          onClose();
                        }}
                        className="hover:underline text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        {wallpaper.deviceModel}
                      </button>
                    ) : (
                      wallpaper.deviceModel
                    )}
                  </dd>
                </div>

                <div className="py-2.5 pr-3 min-w-0 border-t border-zinc-200/70 dark:border-zinc-800/70">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Timer className="w-3 h-3" aria-hidden="true" />
                    <span>Shutter Speed</span>
                  </dt>
                  <dd
                    data-testid="detail-shutter-speed"
                    className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5"
                  >
                    {wallpaper.shutterSpeed || 'Not recorded'}
                  </dd>
                </div>

                <div className="py-2.5 pl-3 min-w-0 border-t border-zinc-200/70 dark:border-zinc-800/70">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Gauge className="w-3 h-3" aria-hidden="true" />
                    <span>ISO</span>
                  </dt>
                  <dd
                    data-testid="detail-iso"
                    className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5"
                  >
                    {wallpaper.iso || 'Not recorded'}
                  </dd>
                </div>

                <div className="py-2.5 pr-3 min-w-0 border-t border-zinc-200/70 dark:border-zinc-800/70">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Aperture className="w-3 h-3" aria-hidden="true" />
                    <span>Aperture</span>
                  </dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {wallpaper.aperture || 'Not recorded'}
                  </dd>
                </div>

                <div className="py-2.5 pl-3 min-w-0 border-t border-zinc-200/70 dark:border-zinc-800/70">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">Focal Length</dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {richerExif.rawFocalLength
                      ? richerExif.isEquivalentVerified && richerExif.equivalent35mm
                        ? `${richerExif.rawFocalLength} (${richerExif.equivalent35mm} eq.)`
                        : richerExif.rawFocalLength
                      : 'Not recorded'}
                  </dd>
                </div>

                <div className="py-2.5 pr-3 min-w-0 border-t border-zinc-200/70 dark:border-zinc-800/70">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Maximize2 className="w-3 h-3" aria-hidden="true" />
                    <span>Resolution</span>
                  </dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {formatResolution(wallpaper.width, wallpaper.height)}
                    {` · ${richerExif.format} · ${richerExif.aspectRatio}`}
                  </dd>
                </div>

                <div className="py-2.5 pl-3 min-w-0 border-t border-zinc-200/70 dark:border-zinc-800/70">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">Original Size</dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {formatFileSize(wallpaper.fileSizeBytes)}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Metadata Tags */}
            {wallpaper.tags.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-200 tracking-wide">
                  Tags
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {wallpaper.tags.map((tag, idx) => (
                    <a
                      key={`${tag}-${idx}`}
                      href={`/tag/${encodeURIComponent(tag)}`}
                      onClick={(e) => {
                        if (
                          !e.metaKey &&
                          !e.ctrlKey &&
                          !e.shiftKey &&
                          !e.altKey &&
                          e.button === 0
                        ) {
                          e.preventDefault();
                          onSelectTag(tag);
                          onClose();
                        }
                      }}
                      className="px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {tag}
                    </a>
                  ))}
                </div>
              </div>
            )}

            <CropExportPanel
              previewSrc={displaySrc || wallpaper.thumbnailUrl || ''}
              title={wallpaper.title}
              sourceWidth={wallpaper.width}
              sourceHeight={wallpaper.height}
              orientation={wallpaper.orientation}
              activePreset={cropPreset}
              offsetX={cropOffset.x}
              offsetY={cropOffset.y}
              exporting={downloading}
              onSelectPreset={handleSelectCropPreset}
              onChangeOffset={handleChangeCropOffset}
              onReset={handleResetCrop}
            />

            {relatedWallpapers && relatedWallpapers.length > 0 && onSelectRelated && (
              <RelatedWallpapersSection
                items={relatedWallpapers}
                onSelectWallpaper={onSelectRelated}
              />
            )}
          </div>

          {/* Primary Actions Footer */}
          <div
            data-testid="download-info"
            className="sticky bottom-0 z-10 pt-4 pb-1 border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-[#111114] space-y-3"
          >
            <DownloadVariantPanel
              wallpaper={wallpaper}
              variants={downloadVariants}
              activeVariant={activeVariant}
              onSelectVariant={(variant) => {
                setDownloadError(null);
                setActiveVariant(variant);
              }}
              downloading={downloading}
              downloadError={downloadError}
              onDownloadOriginalClick={handleDownloadOriginalClick}
              onDownloadVariant={handleDownloadVariant}
              onRetryDownload={handleRetryDownload}
              isFavorited={isFavorited}
              onToggleFavorite={onToggleFavorite}
            />

            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-mono tabular-nums">
                {formatDownloadCountLabel(wallpaper.downloadsCount)}
              </span>

              {canDelete && (
                <div className="inline-flex items-center gap-3">
                  {onReplacePhoto && (
                    <>
                      <input
                        ref={replaceInputRef}
                        type="file"
                        accept="image/jpeg,image/heic,image/heif,image/png,image/webp,.heic,.heif"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) onReplacePhoto(wallpaper, file);
                        }}
                        className="sr-only"
                      />
                      <button
                        type="button"
                        disabled={replacing || deleting}
                        onClick={() => replaceInputRef.current?.click()}
                        className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors disabled:opacity-50 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${replacing ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{replacing ? 'Replacing...' : 'Replace'}</span>
                      </button>
                    </>
                  )}
                  {confirmDelete ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => onDelete(wallpaper)}
                        className="font-medium text-red-600 dark:text-red-400 hover:underline disabled:opacity-50 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                      >
                        {deleting ? 'Deleting...' : 'Confirm delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1 text-zinc-500 hover:text-red-600 dark:hover:text-red-400 transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 pt-2 border-t border-zinc-200/70 dark:border-zinc-800/70 text-[11px] text-zinc-500 dark:text-zinc-400">
              <p className="leading-relaxed">
                Free for personal desktop and phone backgrounds.{' '}
                <a
                  href="/terms#terms-use"
                  onClick={(e) => {
                    if (
                      onOpenTerms &&
                      !e.metaKey &&
                      !e.ctrlKey &&
                      !e.shiftKey &&
                      !e.altKey &&
                      e.button === 0
                    ) {
                      e.preventDefault();
                      onOpenTerms();
                    }
                  }}
                  className="font-medium text-zinc-700 dark:text-zinc-300 underline underline-offset-2 hover:text-zinc-950 dark:hover:text-zinc-100 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  Terms
                </a>
              </p>
              <button
                type="button"
                aria-expanded={reportOpen}
                aria-controls="detail-report-panel"
                onClick={() => setReportOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 shrink-0"
              >
                <Flag className="w-3 h-3" aria-hidden="true" />
                <span>Report issue</span>
              </button>
            </div>

            {reportOpen && (
              <div
                id="detail-report-panel"
                role="region"
                aria-label="Report an issue with this wallpaper"
                className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-2.5 text-xs"
              >
                <p className="font-medium text-zinc-900 dark:text-zinc-100">
                  Select an issue reason
                </p>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Issue reason">
                  {REPORT_ISSUE_REASONS.map((reason) => {
                    const selected = reportReason === reason;
                    return (
                      <button
                        key={reason}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setReportReason(reason)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                          selected
                            ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {reason}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    Sends to {LEGAL_CONTACT_EMAIL}
                  </span>
                  <a
                    href={buildReportIssueMailto(wallpaper, reportReason)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-[11px] font-medium transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    Email report
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      </div>

      {/* Distraction-Free Full-Screen Lightbox Zoom */}
      {isLightboxActive && (
        <LightboxOverlay
          open={isLightboxActive}
          wallpaperId={wallpaper.id}
          title={wallpaper.title}
          displaySrc={displaySrc}
          detailStatus={detailStatus}
          qualityLabel={qualityLabel}
          positionLabel={positionLabel}
          hasPrev={Boolean(hasPrev && onPrev)}
          hasNext={Boolean(hasNext && onNext)}
          restoreFocusRef={zoomTriggerBtnRef}
          onClose={closeLightbox}
          onPrev={onPrev}
          onNext={onNext}
          onRetry={handleRetry}
          onImageLoad={media.onLoad}
          onImageError={media.onError}
        />
      )}
    </>
  );
}
