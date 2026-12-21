import { memo, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, Heart, ImageOff, Loader2, Trash2 } from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import { getWallpaperPreviewUrl } from '../lib/firebase';
import { buildDownloadFilename, buildDownloadUrl } from '../utils/wallpaperFilters';
import { downloadWallpaperFile } from '../utils/wallpaperDownload';

interface WallpaperCardProps {
  wallpaper: WallpaperItem;
  isFavorited: boolean;
  priority?: 'high' | 'normal';
  onOpenDetail: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onDeleteFailed?: (wallpaper: WallpaperItem) => void;
}

export const WallpaperCard = memo(function WallpaperCard({
  wallpaper,
  isFavorited,
  priority = 'normal',
  onOpenDetail,
  onToggleFavorite,
  onTrackDownload,
  onDeleteFailed,
}: WallpaperCardProps) {
  const [useFallback, setUseFallback] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const isProcessing = wallpaper.status === 'processing';
  const isFailed = wallpaper.status === 'failed';
  const primarySrc = getWallpaperPreviewUrl(wallpaper);
  const displaySrc = useFallback ? wallpaper.imageUrl : primarySrc;

  useEffect(() => {
    setUseFallback(false);
    setImgError(false);
    setImgLoaded(false);
  }, [wallpaper.id, wallpaper.thumbnailUrl, wallpaper.imageUrl]);

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setImgLoaded(true);
    }
  }, [displaySrc]);

  const handleImageError = () => {
    if (!useFallback && wallpaper.imageUrl && primarySrc !== wallpaper.imageUrl) {
      setUseFallback(true);
      setImgLoaded(false);
      return;
    }
    setImgError(true);
  };

  const downloadUrl = buildDownloadUrl(wallpaper);
  const downloadFilename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );
  const detailHref = `/wallpaper/${encodeURIComponent(wallpaper.id)}`;
  const aspectRatio =
    wallpaper.width > 0 && wallpaper.height > 0
      ? `${wallpaper.width} / ${wallpaper.height}`
      : '4 / 3';

  const cardContent = (
    <>
      {isProcessing ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 gap-2">
          <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
          <span className="text-xs font-semibold">Processing</span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Cleaning metadata…
          </span>
        </div>
      ) : isFailed ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-red-50/70 dark:bg-red-950/30 text-red-600 dark:text-red-400 gap-2">
          <AlertCircle className="w-6 h-6" aria-hidden="true" />
          <span className="text-xs font-semibold">Upload failed</span>
          {wallpaper.processingError && (
            <span className="text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-2 max-w-[220px]">
              {wallpaper.processingError}
            </span>
          )}
        </div>
      ) : imgError || !displaySrc ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-900 dark:to-zinc-800 text-zinc-500 dark:text-zinc-400 gap-2">
          <ImageOff className="w-6 h-6" aria-hidden="true" />
          <span className="text-xs font-medium">{wallpaper.title}</span>
        </div>
      ) : (
        <>
          {!imgLoaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-zinc-200/80 dark:bg-zinc-800/80 animate-pulse"
            />
          )}
          <img
            ref={imgRef}
            src={displaySrc}
            alt={`${wallpaper.title} — ${wallpaper.orientation} ${wallpaper.deviceModel} wallpaper by ${wallpaper.uploaderName}`}
            loading={priority === 'high' ? 'eager' : 'lazy'}
            fetchPriority={priority === 'high' ? 'high' : 'auto'}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setImgLoaded(true)}
            onError={handleImageError}
            className={`w-full h-full object-cover transition-all duration-300 ease-out group-hover:scale-[1.02] ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      )}
    </>
  );

  return (
    <article
      data-testid="wallpaper-card"
      className="break-inside-avoid mb-7 group"
    >
      {/* Image stage with natural landscape or portrait aspect ratio */}
      <div
        className="relative overflow-hidden rounded-xl bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800/80"
        style={{ aspectRatio }}
      >
        {isProcessing || isFailed ? (
          <button
            type="button"
            onClick={() => onOpenDetail(wallpaper)}
            aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
            className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
          >
            {cardContent}
          </button>
        ) : (
          <a
            href={detailHref}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                onOpenDetail(wallpaper);
              }
            }}
            aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
            className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
          >
            {cardContent}
          </a>
        )}

        {isFailed && onDeleteFailed && (
          <div className="absolute top-3 right-3">
            <button
              type="button"
              onClick={() => onDeleteFailed(wallpaper)}
              aria-label={`Delete failed upload ${wallpaper.title}`}
              className="w-11 h-11 rounded-lg flex items-center justify-center bg-red-600 text-white hover:bg-red-700 transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {!isProcessing && !isFailed && (
          <>
            {/* Subtle scrim on hover for action legibility */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 via-black/15 to-transparent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-200"
            />

            {/* Quick actions: Favorite + Full-Quality Download (44px tap targets) */}
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-200">
              <button
                type="button"
                onClick={() => onToggleFavorite(wallpaper)}
                aria-label={
                  isFavorited
                    ? `Remove ${wallpaper.title} from favorites`
                    : `Favorite ${wallpaper.title}`
                }
                aria-pressed={isFavorited}
                className={`w-11 h-11 rounded-xl flex items-center justify-center backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  isFavorited
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-black/55 text-white hover:bg-black/75'
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${isFavorited ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
              </button>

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
                aria-label={`Download ${wallpaper.title} in full quality`}
                className="w-11 h-11 rounded-xl flex items-center justify-center bg-black/55 text-white hover:bg-black/75 backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ArrowDown className="w-4 h-4" aria-hidden="true" />
              </a>
            </div>
          </>
        )}
      </div>

      {/* Minimal caption: Title and Photographer only */}
      <div className="pt-2.5 px-0.5 space-y-0.5">
        {isProcessing || isFailed ? (
          <button
            type="button"
            onClick={() => onOpenDetail(wallpaper)}
            className="block w-full text-sm font-semibold text-zinc-950 dark:text-zinc-100 hover:underline text-left truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-xs"
          >
            {wallpaper.title}
          </button>
        ) : (
          <a
            href={detailHref}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                onOpenDetail(wallpaper);
              }
            }}
            className="block w-full text-sm font-semibold text-zinc-950 dark:text-zinc-100 hover:underline text-left truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-xs"
          >
            {wallpaper.title}
          </a>
        )}
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
          {wallpaper.uploaderName}
        </p>
      </div>
    </article>
  );
});
