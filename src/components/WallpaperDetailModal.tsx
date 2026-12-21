import { useEffect, useRef, useState } from 'react';
import {
  Aperture,
  ArrowDown,
  Camera,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Heart,
  ImageOff,
  LayoutGrid,
  Loader2,
  Lock,
  Maximize2,
  RefreshCw,
  Share2,
  Smartphone,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import { getWallpaperPreviewUrl } from '../lib/firebase';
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
  const [useFallback, setUseFallback] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<'lock' | 'home'>('lock');
  const [showOverlay, setShowOverlay] = useState(true);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setUseFallback(false);
    setImgError(false);
    setDownloading(false);
    setConfirmDelete(false);
    setPreviewOpen(false);
    setPreviewMode('lock');
    setShowOverlay(true);
  }, [wallpaper?.id]);

  useEffect(() => {
    if (!wallpaper) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewOpen) {
          setPreviewOpen(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft' && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && hasNext && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [wallpaper, previewOpen, hasPrev, hasNext, onPrev, onNext, onClose]);

  if (!wallpaper) return null;

  const primaryPreviewSrc = getWallpaperPreviewUrl(wallpaper);
  const previewSrc = useFallback ? wallpaper.imageUrl : primaryPreviewSrc;

  const handleImageError = () => {
    if (!useFallback && wallpaper.imageUrl && primaryPreviewSrc !== wallpaper.imageUrl) {
      setUseFallback(true);
      return;
    }
    setImgError(true);
  };
  const handleShareWallpaper = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/wallpaper/${encodeURIComponent(wallpaper.id)}`
        : wallpaper.imageUrl;
    const meta = [wallpaper.deviceModel, wallpaper.captureSettings].filter(Boolean).join(' · ');
    const shareText = `${wallpaper.title} by ${wallpaper.uploaderName}${meta ? ` (${meta})` : ''}`;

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

  const now = new Date();
  const lockDate = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const lockTime = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const downloadUrl = buildDownloadUrl(wallpaper);
  const downloadFilename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );
  const qualityTier = getResolutionTier(wallpaper.width, wallpaper.height);
  const formattedDate = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(wallpaper.createdAtMs));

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

        {/* Left / Top: Compressed thumbnail preview stage (original fetched only on Download) */}
        <div className="relative bg-[#0B0B0D] flex items-center justify-center p-4 sm:p-8 min-h-[300px] lg:min-h-[600px] lg:max-h-[92vh]">
          {imgError || !previewSrc ? (
            <div className="flex flex-col items-center justify-center gap-3 text-zinc-400 py-16">
              <ImageOff className="w-8 h-8" aria-hidden="true" />
              <p className="text-sm">{wallpaper.title}</p>
            </div>
          ) : (
            <>
              <img
                src={previewSrc}
                alt={`${wallpaper.title} — shot on ${wallpaper.deviceModel} by ${wallpaper.uploaderName}`}
                decoding="async"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                onError={handleImageError}
                onClick={() => setPreviewOpen(true)}
                className="max-w-full max-h-[65vh] lg:max-h-[82vh] w-auto h-auto object-contain rounded-lg cursor-zoom-in"
              />
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="absolute bottom-4 right-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/85 text-white text-xs font-medium backdrop-blur-md transition-colors"
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Lock &amp; Home Preview</span>
              </button>
            </>
          )}

          {hasPrev && onPrev && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous wallpaper"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 text-white backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          {hasNext && onNext && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Next wallpaper"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center bg-black/60 hover:bg-black/80 text-white backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Right / Bottom: Photographer, EXIF details & Download panel */}
        <div className="flex flex-col justify-between p-6 lg:p-7 lg:max-h-[92vh] lg:overflow-y-auto border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800 space-y-6">
          <div className="space-y-6">
            {/* Title & Description */}
            <div className="pr-24 space-y-2">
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
                  alt={wallpaper.uploaderName}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="w-9 h-9 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-semibold flex items-center justify-center shrink-0">
                  {wallpaper.uploaderName.charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                {onSelectQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectQuery(wallpaper.uploaderName);
                      onClose();
                    }}
                    className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate hover:underline text-left block max-w-full"
                  >
                    {wallpaper.uploaderName}
                  </button>
                ) : (
                  <p className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                    {wallpaper.uploaderName}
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

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 pt-1 text-sm">
                <div className="col-span-2">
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
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-200 tracking-wide">
                Tags
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {wallpaper.tags.map((tag) => (
                  <a
                    key={tag}
                    href={`/tag/${encodeURIComponent(tag)}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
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

      {/* Full-Screen Lock Screen & Home Screen Preview */}
      {previewOpen && previewSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Lock Screen and Home Screen Preview"
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-4"
        >
          <div className="w-full max-w-md flex items-center justify-between gap-3 mb-4">
            <div className="inline-flex items-center p-1 rounded-full bg-zinc-900/90 border border-white/15">
              <button
                type="button"
                onClick={() => {
                  setPreviewMode('lock');
                  setShowOverlay(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                  previewMode === 'lock'
                    ? 'bg-white text-zinc-950'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Lock Screen</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewMode('home');
                  setShowOverlay(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                  previewMode === 'home'
                    ? 'bg-white text-zinc-950'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Home Screen</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              aria-label="Close full screen preview"
              className="w-11 h-11 rounded-full flex items-center justify-center bg-zinc-900/90 border border-white/15 text-white hover:bg-zinc-800 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowOverlay((prev) => !prev)}
            className="relative w-full max-w-[360px] aspect-[9/19.5] rounded-[40px] overflow-hidden border-[3px] border-white/20 shadow-2xl text-left focus:outline-none"
          >
            <img
              src={previewSrc}
              alt={wallpaper.title}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={handleImageError}
              className="w-full h-full object-cover"
            />

            {showOverlay && previewMode === 'lock' && (
              <div className="absolute inset-0 flex flex-col items-center justify-between pt-14 pb-8 px-7 pointer-events-none">
                <div className="text-center text-white drop-shadow">
                  <p className="text-sm font-semibold opacity-95">{lockDate}</p>
                  <p className="text-6xl font-bold tracking-tight tabular-nums leading-none mt-1">
                    {lockTime}
                  </p>
                </div>
                <div className="w-full flex items-center justify-between">
                  <span className="w-10 h-10 rounded-full bg-black/45 border border-white/25 backdrop-blur-md" />
                  <span className="w-10 h-10 rounded-full bg-black/45 border border-white/25 backdrop-blur-md" />
                </div>
              </div>
            )}

            {showOverlay && previewMode === 'home' && (
              <div className="absolute inset-0 flex flex-col justify-between pt-14 pb-5 px-5 pointer-events-none">
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="aspect-square rounded-2xl bg-white/25 border border-white/35 backdrop-blur-md" />
                    <div className="grid grid-cols-2 gap-3">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="flex flex-col items-center gap-1">
                          <div className="w-full aspect-square rounded-xl bg-white/30 border border-white/35 backdrop-blur-md" />
                          <div className="w-7 h-1.5 rounded-full bg-white/75" />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-3">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div key={i} className="flex flex-col items-center gap-1">
                        <div className="w-full aspect-square rounded-xl bg-white/30 border border-white/35 backdrop-blur-md" />
                        <div className="w-7 h-1.5 rounded-full bg-white/75" />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-3 p-3 rounded-[24px] bg-white/22 border border-white/30 backdrop-blur-md">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className="aspect-square rounded-xl bg-white/35 border border-white/40"
                    />
                  ))}
                </div>
              </div>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
