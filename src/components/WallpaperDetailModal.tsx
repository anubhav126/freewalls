import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';
import {
  Aperture,
  ArrowDown,
  Camera,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Heart,
  ImageOff,
  Loader2,
  Maximize2,
  RefreshCw,
  Share2,
  Smartphone,
  Timer,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import { getWallpaperDetailUrl, getWallpaperPreviewUrl } from '../lib/firebase';
import {
  buildDownloadFilename,
  buildDownloadUrl,
  formatFileSize,
  formatResolution,
  getResolutionTier,
} from '../utils/wallpaperFilters';
import { downloadWallpaperFile } from '../utils/wallpaperDownload';

interface WallpaperDetailModalProps {
  wallpaper: WallpaperItem | null;
  isFavorited: boolean;
  canDelete: boolean;
  deleting: boolean;
  replacing?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onNotify?: (message: string) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onSelectTag: (tag: string) => void;
  onSelectQuery?: (query: string) => void;
  onDelete: (wallpaper: WallpaperItem) => void;
  onReplacePhoto?: (wallpaper: WallpaperItem, file: File) => void;
}

type DetailLoadStatus = 'loading' | 'ready' | 'fallback';

const MIN_LIGHTBOX_ZOOM = 1;
const MAX_LIGHTBOX_ZOOM = 3;
const LIGHTBOX_ZOOM_STEP = 0.5;
const DRAG_ACTIVATION_THRESHOLD_PX = 5;

function clampZoom(value: number): number {
  const clamped = Math.max(MIN_LIGHTBOX_ZOOM, Math.min(MAX_LIGHTBOX_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

function clampPan(
  stageEl: HTMLDivElement | null,
  imgEl: HTMLImageElement | null,
  nextX: number,
  nextY: number,
  nextZoom: number,
): { x: number; y: number } {
  if (nextZoom <= MIN_LIGHTBOX_ZOOM || !stageEl || !imgEl) {
    return { x: 0, y: 0 };
  }
  const stageRect = stageEl.getBoundingClientRect();
  const baseW = imgEl.offsetWidth || stageRect.width;
  const baseH = imgEl.offsetHeight || stageRect.height;
  const maxX = Math.max(0, (baseW * nextZoom - stageRect.width) / 2);
  const maxY = Math.max(0, (baseH * nextZoom - stageRect.height) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, nextX)),
    y: Math.max(-maxY, Math.min(maxY, nextY)),
  };
}

function isHeic2400ProxyUrl(url: string): boolean {
  return url.startsWith('/api/thumb?') && /[?&]w=2400(?:&|$)/.test(url);
}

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

function buildQualityIndicator(options: {
  detailStatus: DetailLoadStatus;
  needsUpgrade: boolean;
  previewError: boolean;
  isHeicProxy: boolean;
  qualityTier: string;
  hasDimensions: boolean;
}): { tone: DetailLoadStatus; label: string } {
  const { detailStatus, needsUpgrade, previewError, isHeicProxy, qualityTier, hasDimensions } =
    options;

  if (detailStatus === 'fallback') {
    return { tone: 'fallback', label: 'Preview (720px)' };
  }

  if (detailStatus === 'loading') {
    const target = isHeicProxy ? '2400px WebP' : 'full resolution';
    return {
      tone: 'loading',
      label:
        needsUpgrade && !previewError
          ? `Preview · Loading ${target}…`
          : `Loading ${target}…`,
    };
  }

  const base = isHeicProxy ? '2400px WebP' : 'Full Resolution';
  return {
    tone: 'ready',
    label: hasDimensions ? `${base} · ${qualityTier}` : base,
  };
}

function QualityBadge({
  tone,
  label,
  testId,
}: {
  tone: DetailLoadStatus;
  label: string;
  testId?: string;
}) {
  return (
    <span
      data-testid={testId}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-white/95 text-[11px] font-medium backdrop-blur-md select-none"
    >
      {tone === 'loading' ? (
        <Loader2 className="w-3 h-3 animate-spin text-zinc-300 shrink-0" aria-hidden="true" />
      ) : (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            tone === 'ready' ? 'bg-emerald-400' : 'bg-amber-400'
          }`}
          aria-hidden="true"
        />
      )}
      <span className="truncate max-w-[210px] sm:max-w-none">{label}</span>
    </span>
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
  onClose,
  onPrev,
  onNext,
  onNotify,
  onToggleFavorite,
  onTrackDownload,
  onSelectTag,
  onSelectQuery,
  onDelete,
  onReplacePhoto,
}: WallpaperDetailModalProps) {
  const wallpaperId = wallpaper?.id ?? null;
  const [loadState, setLoadState] = useState<{
    id: string | null;
    status: DetailLoadStatus;
    previewError: boolean;
    detailError: boolean;
    originalFallbackError: boolean;
  }>({
    id: wallpaperId,
    status: 'loading',
    previewError: false,
    detailError: false,
    originalFallbackError: false,
  });

  const isSameLoadTarget = loadState.id === wallpaperId;
  const detailStatus: DetailLoadStatus = isSameLoadTarget ? loadState.status : 'loading';
  const previewError = isSameLoadTarget ? loadState.previewError : false;
  const detailError = isSameLoadTarget ? loadState.detailError : false;
  const originalFallbackError = isSameLoadTarget ? loadState.originalFallbackError : false;

  const setDetailStatus = (status: DetailLoadStatus, targetId: string | null = wallpaperId) => {
    setLoadState((prev) => ({
      ...(prev.id === targetId
        ? prev
        : { previewError: false, detailError: false, originalFallbackError: false }),
      id: targetId,
      status,
    }));
  };

  const [downloading, setDownloading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(MIN_LIGHTBOX_ZOOM);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const visibleImgRef = useRef<HTMLImageElement | null>(null);
  const preloaderImgRef = useRef<HTMLImageElement | null>(null);
  const lightboxStageRef = useRef<HTMLDivElement | null>(null);
  const lightboxImgRef = useRef<HTMLImageElement | null>(null);
  const activeLoadIdRef = useRef<string | null>(wallpaper?.id ?? null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
    lastDragAt: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
    lastDragAt: 0,
  });

  const previewUrl = wallpaper ? getWallpaperPreviewUrl(wallpaper).trim() : '';
  const detailUrl = wallpaper ? getWallpaperDetailUrl(wallpaper).trim() : '';
  const originalUrl = wallpaper ? (wallpaper.imageUrl || '').trim() : '';
  const needsUpgrade = Boolean(previewUrl && detailUrl && previewUrl !== detailUrl);

  const canTryOriginalFallback =
    detailError && Boolean(originalUrl) && originalUrl !== detailUrl && !originalFallbackError;
  const targetDetailUrl = canTryOriginalFallback ? originalUrl : detailUrl || previewUrl;
  const allDetailFailed =
    detailError && (originalUrl === detailUrl || !originalUrl || originalFallbackError);

  const displaySrc = (() => {
    if (!wallpaper) return '';
    if (needsUpgrade) {
      if (detailStatus === 'ready' && !allDetailFailed) return targetDetailUrl;
      if (!previewError) return previewUrl;
      return allDetailFailed ? '' : targetDetailUrl;
    }
    return allDetailFailed ? '' : targetDetailUrl;
  })();

  const shouldMountPreloader = Boolean(
    wallpaper &&
      needsUpgrade &&
      !previewError &&
      detailStatus === 'loading' &&
      !allDetailFailed &&
      targetDetailUrl,
  );

  const hasFatalImageError =
    !wallpaper || !displaySrc || (allDetailFailed && (!needsUpgrade || previewError));

  // Sync active wallpaper ID and reset transient state cleanly when switching or closing
  useEffect(() => {
    activeLoadIdRef.current = wallpaperId;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    dragRef.current.moved = false;
    dragRef.current.lastDragAt = 0;

    setLoadState({
      id: wallpaperId,
      status: 'loading',
      previewError: false,
      detailError: false,
      originalFallbackError: false,
    });
    setDownloading(false);
    setConfirmDelete(false);
    setZoom(MIN_LIGHTBOX_ZOOM);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);

    if (!wallpaperId) {
      setLightboxOpen(false);
    }
  }, [wallpaperId]);

  // Handle already-cached preloader or direct detail images on mount/update
  useEffect(() => {
    if (!wallpaper || detailStatus !== 'loading' || allDetailFailed) return;
    const imgEl = shouldMountPreloader ? preloaderImgRef.current : visibleImgRef.current;
    const expectedSrc = shouldMountPreloader ? targetDetailUrl : displaySrc;
    if (!imgEl || !expectedSrc || expectedSrc !== targetDetailUrl) return;
    if (!imgEl.complete || imgEl.naturalWidth <= 0) return;

    const loadedId = wallpaper.id;
    const completeUpgrade = () => {
      if (activeLoadIdRef.current === loadedId) {
        setDetailStatus('ready', loadedId);
      }
    };
    if (typeof imgEl.decode === 'function') {
      void imgEl.decode().then(completeUpgrade, completeUpgrade);
    } else {
      completeUpgrade();
    }
  }, [wallpaper, detailStatus, allDetailFailed, shouldMountPreloader, targetDetailUrl, displaySrc]);

  // Keep pan clamped on viewport resize when zoomed inside lightbox
  useEffect(() => {
    if (!lightboxOpen || zoom <= MIN_LIGHTBOX_ZOOM) return;
    const handleResize = () => {
      setPan((prev) =>
        clampPan(lightboxStageRef.current, lightboxImgRef.current, prev.x, prev.y, zoom),
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [lightboxOpen, zoom]);

  // Keyboard navigation for modal & lightbox
  useEffect(() => {
    if (!wallpaper) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpen) {
          setLightboxOpen(false);
          setZoom(MIN_LIGHTBOX_ZOOM);
          setPan({ x: 0, y: 0 });
        } else {
          onClose();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowLeft' && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && hasNext && onNext) {
        e.preventDefault();
        onNext();
      } else if (lightboxOpen && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        const nextZoom = clampZoom(zoom + LIGHTBOX_ZOOM_STEP);
        const ratio = nextZoom / zoom;
        setZoom(nextZoom);
        setPan((prev) =>
          clampPan(
            lightboxStageRef.current,
            lightboxImgRef.current,
            prev.x * ratio,
            prev.y * ratio,
            nextZoom,
          ),
        );
      } else if (lightboxOpen && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        const nextZoom = clampZoom(zoom - LIGHTBOX_ZOOM_STEP);
        const ratio = nextZoom / zoom;
        setZoom(nextZoom);
        setPan((prev) =>
          clampPan(
            lightboxStageRef.current,
            lightboxImgRef.current,
            prev.x * ratio,
            prev.y * ratio,
            nextZoom,
          ),
        );
      } else if (lightboxOpen && e.key === '0') {
        e.preventDefault();
        setZoom(MIN_LIGHTBOX_ZOOM);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [wallpaper, lightboxOpen, zoom, hasPrev, hasNext, onPrev, onNext, onClose]);

  if (!wallpaper) return null;

  const markReadyAfterDecode = (imgEl: HTMLImageElement, loadedWallpaperId: string) => {
    const finish = () => {
      if (activeLoadIdRef.current === loadedWallpaperId) {
        setDetailStatus('ready', loadedWallpaperId);
      }
    };
    if (typeof imgEl.decode === 'function') {
      void imgEl.decode().then(finish, finish);
    } else {
      finish();
    }
  };

  const handleDetailTargetFailure = () => {
    if (!detailError && targetDetailUrl === detailUrl) {
      const nextStatus: DetailLoadStatus =
        !originalUrl || originalUrl === detailUrl
          ? needsUpgrade && !previewError
            ? 'fallback'
            : 'loading'
          : detailStatus;
      setLoadState((prev) => ({
        ...(prev.id === wallpaperId
          ? prev
          : { previewError: false, originalFallbackError: false }),
        id: wallpaperId,
        detailError: true,
        status: nextStatus,
      }));
      return;
    }
    setLoadState((prev) => ({
      ...(prev.id === wallpaperId ? prev : { previewError: false, detailError: true }),
      id: wallpaperId,
      originalFallbackError: true,
      status: needsUpgrade && !previewError ? 'fallback' : prev.id === wallpaperId ? prev.status : 'loading',
    }));
  };

  const handleVisibleImgLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    if (displaySrc === targetDetailUrl && !allDetailFailed && detailStatus !== 'ready') {
      markReadyAfterDecode(e.currentTarget, wallpaper.id);
    }
  };

  const handleVisibleImgError = () => {
    if (needsUpgrade && !previewError && displaySrc === previewUrl) {
      setLoadState((prev) => ({
        ...(prev.id === wallpaperId
          ? prev
          : { status: 'loading', detailError: false, originalFallbackError: false }),
        id: wallpaperId,
        previewError: true,
      }));
      return;
    }
    handleDetailTargetFailure();
  };

  const handlePreloaderLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    markReadyAfterDecode(e.currentTarget, wallpaper.id);
  };

  const applyLightboxZoom = (
    targetZoom: number,
    focalClient?: { x: number; y: number },
  ) => {
    const nextZoom = clampZoom(targetZoom);
    if (nextZoom <= MIN_LIGHTBOX_ZOOM) {
      setZoom(MIN_LIGHTBOX_ZOOM);
      setPan({ x: 0, y: 0 });
      return;
    }
    const stageEl = lightboxStageRef.current;
    const ratio = nextZoom / zoom;
    if (focalClient && stageEl) {
      const rect = stageEl.getBoundingClientRect();
      const dx = focalClient.x - (rect.left + rect.width / 2);
      const dy = focalClient.y - (rect.top + rect.height / 2);
      const nextX = dx - (dx - pan.x) * ratio;
      const nextY = dy - (dy - pan.y) * ratio;
      setZoom(nextZoom);
      setPan(clampPan(stageEl, lightboxImgRef.current, nextX, nextY, nextZoom));
      return;
    }
    setZoom(nextZoom);
    setPan((prev) =>
      clampPan(stageEl, lightboxImgRef.current, prev.x * ratio, prev.y * ratio, nextZoom),
    );
  };

  const openLightbox = () => {
    if (hasFatalImageError) return;
    setZoom(MIN_LIGHTBOX_ZOOM);
    setPan({ x: 0, y: 0 });
    setLightboxOpen(true);
  };

  const closeLightbox = () => {
    setLightboxOpen(false);
    setZoom(MIN_LIGHTBOX_ZOOM);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  };

  const handleLightboxPointerDown = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (zoom <= MIN_LIGHTBOX_ZOOM) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
      lastDragAt: dragRef.current.lastDragAt,
    };
  };

  const handleLightboxPointerMove = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const deltaX = e.clientX - dragRef.current.startX;
    const deltaY = e.clientY - dragRef.current.startY;
    if (!dragRef.current.moved && Math.hypot(deltaX, deltaY) > DRAG_ACTIVATION_THRESHOLD_PX) {
      dragRef.current.moved = true;
      setIsDragging(true);
    }
    if (dragRef.current.moved) {
      setPan(
        clampPan(
          lightboxStageRef.current,
          lightboxImgRef.current,
          dragRef.current.originX + deltaX,
          dragRef.current.originY + deltaY,
          zoom,
        ),
      );
    }
  };

  const handleLightboxPointerEnd = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    if (dragRef.current.moved) {
      dragRef.current.lastDragAt = Date.now();
    }
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    dragRef.current.moved = false;
    setIsDragging(false);
  };

  const handleLightboxImageClick = (e: React.MouseEvent<HTMLImageElement>) => {
    e.stopPropagation();
    if (Date.now() - dragRef.current.lastDragAt < 120) {
      dragRef.current.lastDragAt = 0;
      return;
    }
    if (zoom > MIN_LIGHTBOX_ZOOM) {
      applyLightboxZoom(MIN_LIGHTBOX_ZOOM);
    } else {
      applyLightboxZoom(2, { x: e.clientX, y: e.clientY });
    }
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

  const downloadUrl = buildDownloadUrl(wallpaper);
  const downloadFilename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );
  const hasDimensions = wallpaper.width > 0 && wallpaper.height > 0;
  const qualityTier = getResolutionTier(wallpaper.width, wallpaper.height);
  const isHeicProxy = isHeic2400ProxyUrl(targetDetailUrl);
  const qualityIndicator = buildQualityIndicator({
    detailStatus,
    needsUpgrade,
    previewError,
    isHeicProxy,
    qualityTier,
    hasDimensions,
  });
  const formattedDate = formatUploadDate(wallpaper.createdAtMs);
  const uploaderLabel = wallpaper.uploaderName.trim() || 'Photographer';
  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-6xl max-h-[92vh] overflow-y-auto lg:overflow-hidden rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 shadow-2xl grid grid-cols-1 lg:grid-cols-[1fr_390px]">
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
            type="button"
            onClick={onClose}
            aria-label="Close wallpaper details"
            className="w-11 h-11 rounded-xl flex items-center justify-center bg-black/60 text-white hover:bg-black/80 lg:bg-zinc-100 lg:text-zinc-700 lg:hover:bg-zinc-200 lg:dark:bg-zinc-800 lg:dark:text-zinc-200 lg:dark:hover:bg-zinc-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Left / Top: Progressive high-resolution preview stage */}
        <div className="relative bg-[#0B0B0D] flex items-center justify-center p-4 pb-14 sm:p-8 sm:pb-14 min-h-[300px] lg:min-h-[600px] lg:max-h-[92vh]">
          {hasFatalImageError ? (
            <div className="flex flex-col items-center justify-center gap-3 text-zinc-400 py-16">
              <ImageOff className="w-8 h-8" aria-hidden="true" />
              <p className="text-sm">{wallpaper.title}</p>
            </div>
          ) : (
            <>
              <img
                key={wallpaper.id}
                ref={visibleImgRef}
                src={displaySrc}
                alt={`${wallpaper.title} — shot on ${wallpaper.deviceModel} by ${uploaderLabel}`}
                decoding="async"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                onLoad={handleVisibleImgLoad}
                onError={handleVisibleImgError}
                onClick={openLightbox}
                className="max-w-full max-h-[62vh] lg:max-h-[80vh] w-auto h-auto object-contain rounded-lg cursor-zoom-in transition-opacity duration-200"
              />

              {shouldMountPreloader && (
                <img
                  key={`${wallpaper.id}:${targetDetailUrl}`}
                  ref={preloaderImgRef}
                  src={targetDetailUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  fetchPriority="high"
                  referrerPolicy="no-referrer"
                  onLoad={handlePreloaderLoad}
                  onError={handleDetailTargetFailure}
                  className="absolute w-0 h-0 opacity-0 pointer-events-none"
                />
              )}

              <div className="absolute inset-x-3 sm:inset-x-4 bottom-3 sm:bottom-4 flex items-center justify-between gap-2 pointer-events-none">
                <div className="pointer-events-auto min-w-0">
                  <QualityBadge
                    tone={qualityIndicator.tone}
                    label={qualityIndicator.label}
                    testId="detail-quality-indicator"
                  />
                </div>
                <button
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
        <div className="flex flex-col justify-between p-6 lg:p-7 lg:max-h-[92vh] lg:overflow-y-auto border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800 space-y-6">
          <div className="space-y-6">
            {/* Title & Description */}
            <div className="lg:pr-24 space-y-2">
              <p className="text-xs text-zinc-500 dark:text-zinc-400 capitalize">
                {wallpaper.orientation} wallpaper · {qualityTier} · Free forever
              </p>
              <h2
                id="detail-modal-title"
                className="font-display text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug"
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
                {onSelectQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectQuery(uploaderLabel);
                      onClose();
                    }}
                    className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate hover:underline text-left block max-w-full"
                  >
                    {uploaderLabel}
                  </button>
                ) : (
                  <p className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                    {uploaderLabel}
                  </p>
                )}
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

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 p-3.5 rounded-xl bg-zinc-50/90 dark:bg-zinc-900/50 border border-zinc-200/70 dark:border-zinc-800/70 text-sm">
                <div className="col-span-2 pb-2.5 border-b border-zinc-200/70 dark:border-zinc-800/70">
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
                        className="hover:underline text-left"
                      >
                        {wallpaper.deviceModel}
                      </button>
                    ) : (
                      wallpaper.deviceModel
                    )}
                  </dd>
                </div>

                <div>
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

                <div>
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

                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Aperture className="w-3 h-3" aria-hidden="true" />
                    <span>Aperture</span>
                  </dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {wallpaper.aperture || 'Not recorded'}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">Focal Length</dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {wallpaper.focalLength || 'Not recorded'}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Maximize2 className="w-3 h-3" aria-hidden="true" />
                    <span>Resolution</span>
                  </dt>
                  <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                    {formatResolution(wallpaper.width, wallpaper.height)}
                  </dd>
                </div>

                <div>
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
                      className="px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                    >
                      {tag}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Primary Actions Footer */}
          <div className="pt-4 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-3">
            <div className="flex items-center gap-2.5">
              <a
                href={downloadUrl}
                download={downloadFilename}
                aria-disabled={downloading}
                onClick={(e) => {
                  if (downloading) {
                    e.preventDefault();
                    return;
                  }
                  onTrackDownload(wallpaper);
                  if (!wallpaper.imageUrl.startsWith('/api/uploads/')) {
                    e.preventDefault();
                    setDownloading(true);
                    void downloadWallpaperFile(wallpaper).finally(() => {
                      setDownloading(false);
                    });
                  }
                }}
                className={`flex-1 inline-flex items-center justify-center gap-2 h-11 px-4 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap ${
                  downloading ? 'opacity-75 pointer-events-none' : ''
                }`}
              >
                {downloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowDown className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{downloading ? 'Downloading…' : 'Download'}</span>
              </a>

              <button
                type="button"
                onClick={() => onToggleFavorite(wallpaper)}
                aria-label={
                  isFavorited
                    ? `Remove ${wallpaper.title} from favorites`
                    : `Favorite ${wallpaper.title}`
                }
                aria-pressed={isFavorited}
                className={`inline-flex items-center justify-center gap-1.5 h-11 px-4 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isFavorited
                    ? 'border-rose-500/40 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${isFavorited ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                <span className="font-mono tabular-nums text-xs">
                  {wallpaper.favoritesCount}
                </span>
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-mono tabular-nums">
                {wallpaper.downloadsCount.toLocaleString()} full-res downloads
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
                        className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors disabled:opacity-50"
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
                        className="font-medium text-red-600 dark:text-red-400 hover:underline disabled:opacity-50"
                      >
                        {deleting ? 'Deleting...' : 'Confirm delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1 text-zinc-500 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Distraction-Free Full-Screen Lightbox Zoom */}
      {lightboxOpen && !hasFatalImageError && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Full-screen view of ${wallpaper.title}`}
          className="fixed inset-0 z-[60] bg-black/95 backdrop-blur-md flex flex-col overflow-hidden"
        >
          {/* Minimal Floating Header Controls */}
          <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-3 p-3 sm:p-4">
            <div className="pointer-events-auto flex items-center gap-2 min-w-0">
              <QualityBadge
                tone={qualityIndicator.tone}
                label={qualityIndicator.label}
                testId="lightbox-quality-indicator"
              />
            </div>

            <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-full bg-black/70 border border-white/15 backdrop-blur-md">
              <button
                type="button"
                disabled={zoom <= MIN_LIGHTBOX_ZOOM}
                onClick={() => applyLightboxZoom(zoom - LIGHTBOX_ZOOM_STEP)}
                aria-label="Zoom out"
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() =>
                  applyLightboxZoom(zoom > MIN_LIGHTBOX_ZOOM ? MIN_LIGHTBOX_ZOOM : 2)
                }
                aria-label={zoom > MIN_LIGHTBOX_ZOOM ? 'Reset zoom' : 'Zoom to 200%'}
                className="px-2.5 h-9 rounded-full font-mono text-xs font-medium text-white/90 hover:bg-white/10 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                {zoomPercent}%
              </button>
              <button
                type="button"
                disabled={zoom >= MAX_LIGHTBOX_ZOOM}
                onClick={() => applyLightboxZoom(zoom + LIGHTBOX_ZOOM_STEP)}
                aria-label="Zoom in"
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="w-px h-5 bg-white/15 mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={closeLightbox}
                aria-label="Close full-screen view"
                className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Interactive Zoom & Pan Canvas */}
          <div
            ref={lightboxStageRef}
            onClick={() => {
              if (Date.now() - dragRef.current.lastDragAt < 120) {
                dragRef.current.lastDragAt = 0;
                return;
              }
              closeLightbox();
            }}
            onWheel={(e) => {
              if (e.deltaY === 0) return;
              const delta = e.deltaY < 0 ? 0.25 : -0.25;
              applyLightboxZoom(zoom + delta, { x: e.clientX, y: e.clientY });
            }}
            className="relative flex-1 w-full h-full flex items-center justify-center overflow-hidden select-none"
          >
            <img
              ref={lightboxImgRef}
              src={displaySrc}
              alt={wallpaper.title}
              draggable={false}
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={handleVisibleImgLoad}
              onError={handleVisibleImgError}
              onClick={handleLightboxImageClick}
              onPointerDown={handleLightboxPointerDown}
              onPointerMove={handleLightboxPointerMove}
              onPointerUp={handleLightboxPointerEnd}
              onPointerCancel={handleLightboxPointerEnd}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              }}
              className={`max-w-[92vw] max-h-[86vh] w-auto h-auto object-contain select-none ${
                isDragging ? 'transition-none' : 'transition-transform duration-200 ease-out'
              } ${
                zoom > MIN_LIGHTBOX_ZOOM
                  ? isDragging
                    ? 'cursor-grabbing touch-none'
                    : 'cursor-grab touch-none'
                  : 'cursor-zoom-in'
              }`}
            />

            {zoom === MIN_LIGHTBOX_ZOOM && hasPrev && onPrev && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPrev();
                }}
                aria-label="Previous wallpaper"
                className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 border border-white/15 text-white backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            {zoom === MIN_LIGHTBOX_ZOOM && hasNext && onNext && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNext();
                }}
                aria-label="Next wallpaper"
                className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 border border-white/15 text-white backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            {zoom === MIN_LIGHTBOX_ZOOM && (
              <p className="pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 hidden sm:block px-3 py-1 rounded-full bg-black/50 text-white/60 text-[11px] backdrop-blur-sm">
                Click or scroll to zoom · Esc to close
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
