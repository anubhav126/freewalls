import { useEffect, useRef, useState } from 'react';
import {
  Aperture,
  Camera,
  Download,
  Gauge,
  Heart,
  ImageOff,
  Maximize2,
  RefreshCw,
  Smartphone,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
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
  onClose: () => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onSelectTag: (tag: string) => void;
  onDelete: (wallpaper: WallpaperItem) => void;
  onReplacePhoto?: (wallpaper: WallpaperItem, file: File) => void;
}

export function WallpaperDetailModal({
  wallpaper,
  isFavorited,
  canDelete,
  deleting,
  replacing = false,
  onClose,
  onToggleFavorite,
  onTrackDownload,
  onSelectTag,
  onDelete,
  onReplacePhoto,
}: WallpaperDetailModalProps) {
  const [imgError, setImgError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setImgError(false);
    setConfirmDelete(false);
  }, [wallpaper?.id]);

  useEffect(() => {
    if (!wallpaper) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [wallpaper, onClose]);

  if (!wallpaper) return null;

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
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close wallpaper details"
          className="absolute top-3.5 right-3.5 z-20 w-10 h-10 rounded-lg flex items-center justify-center bg-black/60 text-white hover:bg-black/80 lg:bg-zinc-100 lg:text-zinc-700 lg:hover:bg-zinc-200 lg:dark:bg-zinc-800 lg:dark:text-zinc-200 lg:dark:hover:bg-zinc-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Left / Top: High-resolution media preview stage */}
        <div className="bg-[#0B0B0D] flex items-center justify-center p-4 sm:p-8 min-h-[300px] lg:min-h-[600px] lg:max-h-[92vh]">
          {imgError ? (
            <div className="flex flex-col items-center justify-center gap-3 text-zinc-400 py-16">
              <ImageOff className="w-8 h-8" aria-hidden="true" />
              <p className="text-sm">{wallpaper.title}</p>
            </div>
          ) : (
            <img
              src={wallpaper.imageUrl}
              alt={`${wallpaper.title} — shot on ${wallpaper.deviceModel} by ${wallpaper.uploaderName}`}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="max-w-full max-h-[65vh] lg:max-h-[82vh] w-auto h-auto object-contain rounded-lg"
            />
          )}
        </div>

        {/* Right / Bottom: Photographer, EXIF details & Download panel */}
        <div className="flex flex-col justify-between p-6 lg:p-7 lg:max-h-[92vh] lg:overflow-y-auto border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800 space-y-6">
          <div className="space-y-6">
            {/* Title & Description */}
            <div className="pr-10 space-y-2">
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
                <p className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                  {wallpaper.uploaderName}
                </p>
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
                    {wallpaper.deviceModel}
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
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      onSelectTag(tag);
                      onClose();
                    }}
                    className="px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                  >
                    {tag}
                  </button>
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
                onClick={(e) => {
                  onTrackDownload(wallpaper);
                  if (!wallpaper.imageUrl.startsWith('/api/uploads/')) {
                    e.preventDefault();
                    void downloadWallpaperFile(wallpaper);
                  }
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 h-11 px-4 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Download Full Quality</span>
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
    </div>
  );
}
