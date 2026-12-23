import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { isEditableElement, useAccessibleDialog } from '../utils/modalFocus';

export type DetailLoadStatus = 'loading' | 'ready' | 'fallback';

const MIN_LIGHTBOX_ZOOM = 1;
const MAX_LIGHTBOX_ZOOM = 3;
const LIGHTBOX_ZOOM_STEP = 0.5;
const DRAG_ACTIVATION_THRESHOLD_PX = 5;

export type ViewerShortcutAction =
  | { type: 'prev' }
  | { type: 'next' }
  | { type: 'zoom-in' }
  | { type: 'zoom-out' }
  | { type: 'zoom-reset' };

export interface ViewerShortcutEventLike {
  key: string;
  target: EventTarget | null;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
}

/**
 * Resolves non-Escape viewer keyboard shortcuts while skipping editable elements and
 * modified navigation keystrokes.
 */
export function resolveViewerKeyShortcut(
  event: ViewerShortcutEventLike,
  options: {
    lightboxOpen: boolean;
    hasPrev: boolean;
    hasNext: boolean;
  },
): ViewerShortcutAction | null {
  if (event.defaultPrevented) return null;
  if (isEditableElement(event.target)) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;

  if (event.key === 'ArrowLeft') {
    if (event.shiftKey || !options.hasPrev) return null;
    return { type: 'prev' };
  }
  if (event.key === 'ArrowRight') {
    if (event.shiftKey || !options.hasNext) return null;
    return { type: 'next' };
  }

  if (!options.lightboxOpen) return null;

  if (event.key === '+' || event.key === '=') {
    return { type: 'zoom-in' };
  }
  if (event.key === '-' || event.key === '_') {
    return { type: 'zoom-out' };
  }
  if (event.key === '0') {
    return { type: 'zoom-reset' };
  }

  return null;
}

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

/**
 * Compact status pill rendered on preview stages to indicate loading/fallback/ready state.
 */
export function QualityBadge({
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

export interface LightboxOverlayProps {
  open: boolean;
  wallpaperId: string;
  title: string;
  displaySrc: string;
  detailStatus: DetailLoadStatus;
  qualityLabel: string;
  positionLabel: string | null;
  hasPrev: boolean;
  hasNext: boolean;
  restoreFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onRetry: () => void;
  onImageLoad: (src: string) => void;
  onImageError: (src: string) => void;
}

/**
 * Full-screen zoomable and pannable image lightbox dialog with keyboard navigation and focus trapping.
 */
export function LightboxOverlay({
  open,
  wallpaperId,
  title,
  displaySrc,
  detailStatus,
  qualityLabel,
  positionLabel,
  hasPrev,
  hasNext,
  restoreFocusRef,
  onClose,
  onPrev,
  onNext,
  onRetry,
  onImageLoad,
  onImageError,
}: LightboxOverlayProps) {
  const [zoom, setZoom] = useState(MIN_LIGHTBOX_ZOOM);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const lightboxDialogRef = useRef<HTMLDivElement | null>(null);
  const lightboxCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const lightboxStageRef = useRef<HTMLDivElement | null>(null);
  const lightboxImgRef = useRef<HTMLImageElement | null>(null);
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

  useAccessibleDialog({
    open,
    onClose,
    containerRef: lightboxDialogRef,
    initialFocusRef: lightboxCloseBtnRef,
    restoreFocusRef,
    fallbackFocusSelector: '#gallery-results',
  });

  useEffect(() => {
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    dragRef.current.moved = false;
    dragRef.current.lastDragAt = 0;
    setZoom(MIN_LIGHTBOX_ZOOM);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);

    if (open && wallpaperId && document.activeElement === document.body) {
      lightboxCloseBtnRef.current?.focus({ preventScroll: true });
    }
  }, [open, wallpaperId]);

  useEffect(() => {
    if (!open || zoom <= MIN_LIGHTBOX_ZOOM) return;
    const handleResize = () => {
      setPan((prev) =>
        clampPan(lightboxStageRef.current, lightboxImgRef.current, prev.x, prev.y, zoom),
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [open, zoom]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        !(e.target instanceof Node) ||
        !lightboxDialogRef.current?.contains(e.target)
      ) {
        return;
      }
      const action = resolveViewerKeyShortcut(e, {
        lightboxOpen: true,
        hasPrev: Boolean(hasPrev && onPrev),
        hasNext: Boolean(hasNext && onNext),
      });
      if (!action) return;

      e.preventDefault();
      if (action.type === 'prev') {
        onPrev?.();
        return;
      }
      if (action.type === 'next') {
        onNext?.();
        return;
      }
      if (action.type === 'zoom-in' || action.type === 'zoom-out') {
        const delta = action.type === 'zoom-in' ? LIGHTBOX_ZOOM_STEP : -LIGHTBOX_ZOOM_STEP;
        const nextZoom = clampZoom(zoom + delta);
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
        return;
      }
      setZoom(MIN_LIGHTBOX_ZOOM);
      setPan({ x: 0, y: 0 });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, zoom, hasPrev, hasNext, onPrev, onNext]);

  if (!open) return null;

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

  const handlePointerDown = (e: ReactPointerEvent<HTMLImageElement>) => {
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

  const handlePointerMove = (e: ReactPointerEvent<HTMLImageElement>) => {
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

  const handlePointerEnd = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    if (dragRef.current.moved) {
      dragRef.current.lastDragAt = Date.now();
    }
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    dragRef.current.moved = false;
    setIsDragging(false);
  };

  const handleImageClick = (e: ReactMouseEvent<HTMLImageElement>) => {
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

  const handleRetry = () => {
    lightboxCloseBtnRef.current?.focus({ preventScroll: true });
    onRetry();
  };

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      ref={lightboxDialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Full-screen view of ${title}`}
      tabIndex={-1}
      className="fixed inset-0 z-[60] bg-black/95 backdrop-blur-md flex flex-col overflow-hidden focus-visible:outline-none"
    >
      {/* Minimal Floating Header Controls */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
        <div className="pointer-events-auto flex items-center gap-2 min-w-0">
          <QualityBadge
            tone={detailStatus}
            label={qualityLabel}
            testId="lightbox-quality-indicator"
          />
          {positionLabel && (
            <span
              data-testid="lightbox-position-indicator"
              className="inline-flex items-center px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-white/95 text-[11px] font-mono tabular-nums font-medium backdrop-blur-md select-none shrink-0"
            >
              {positionLabel}
            </span>
          )}
          {detailStatus === 'fallback' && (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 hover:bg-black/85 border border-white/15 text-white text-[11px] font-medium backdrop-blur-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Retry preview</span>
            </button>
          )}
        </div>

        <div className="pointer-events-auto ml-auto inline-flex items-center gap-1 p-1 rounded-full bg-black/70 border border-white/15 backdrop-blur-md">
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
            ref={lightboxCloseBtnRef}
            type="button"
            onClick={onClose}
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
          onClose();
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
          alt={title}
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => onImageLoad(displaySrc)}
          onError={() => onImageError(displaySrc)}
          onClick={handleImageClick}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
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
      </div>
    </div>
  );
}
