import { memo, useRef } from 'react';
import { AlertCircle, ArrowDown, Heart, ImageOff, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import { useViewerMedia } from '../utils/viewerMedia';
import { buildDownloadFilename, buildDownloadUrl } from '../utils/wallpaperFilters';
import { downloadWallpaperFile } from '../utils/wallpaperDownload';
import { PhotographerLink } from './PhotographerLink';

interface WallpaperCardProps {
  wallpaper: WallpaperItem;
  isFavorited: boolean;
  priority?: 'high' | 'normal';
  onOpenDetail: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onDeleteFailed?: (wallpaper: WallpaperItem) => void;
  onRetryFailed?: (wallpaper: WallpaperItem) => void;
  onSelectPhotographer?: (uploaderUid: string) => void;
}

export interface CardDimensionDetails {
  dimensions: string;
  aspectRatio: string;
  cropMessage: string;
}

export function getCardDimensionDetails(width: number, height: number): CardDimensionDetails {
  const hasValidDimensions =
    Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0;

  if (!hasValidDimensions) {
    return {
      dimensions: 'Dimensions unavailable',
      aspectRatio: '',
      cropMessage: '',
    };
  }

  const gcd = (a: number, b: number): number => {
    let left = a;
    let right = b;
    while (right !== 0) {
      [left, right] = [right, left % right];
    }
    return left;
  };
  const divisor = gcd(width, height);
  const isNativeUhd = width === 3840 && height === 2160;

  return {
    dimensions: `${width} × ${height}`,
    aspectRatio: `${width / divisor}:${height / divisor}`,
    cropMessage: isNativeUhd ? '' : 'Crop to 16:9 for native UHD',
  };
}

export const WallpaperCard = memo(function WallpaperCard({
  wallpaper,
  isFavorited,
  priority = 'normal',
  onOpenDetail,
  onToggleFavorite,
  onTrackDownload,
  onDeleteFailed,
  onRetryFailed,
  onSelectPhotographer,
}: WallpaperCardProps) {
  const media = useViewerMedia(wallpaper, 'card');
  const openerRef = useRef<HTMLAnchorElement | null>(null);
  const isProcessing = wallpaper.status === 'processing';
  const isFailed = wallpaper.status === 'failed';
  const downloadUrl = buildDownloadUrl(wallpaper);
  const downloadFilename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );
  const detailHref = `/wallpaper/${encodeURIComponent(wallpaper.id)}`;
  const dimensionDetails = getCardDimensionDetails(wallpaper.width, wallpaper.height);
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
      ) : !media.displaySrc ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 pb-14 text-center bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-900 dark:to-zinc-800 text-zinc-600 dark:text-zinc-300 gap-2">
          <ImageOff className="w-6 h-6 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
          <span className="text-xs font-medium line-clamp-2 max-w-[220px]">
            {wallpaper.title}
          </span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Preview unavailable
          </span>
        </div>
      ) : (
        <>
          {media.loading && (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-zinc-200/80 dark:bg-zinc-800/80 animate-pulse"
            />
          )}
          <img
            key={media.displaySrc}
            src={media.displaySrc}
            alt={`${wallpaper.title} — ${wallpaper.orientation} ${wallpaper.deviceModel} wallpaper by ${wallpaper.uploaderName}`}
            loading={priority === 'high' ? 'eager' : 'lazy'}
            fetchPriority={priority === 'high' ? 'high' : 'auto'}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => media.onLoad(media.displaySrc)}
            onError={() => media.onError(media.displaySrc)}
            className={`w-full h-full object-cover transition-all duration-300 ease-out group-hover:scale-[1.02] ${
              media.loading ? 'opacity-0' : 'opacity-100'
            }`}
          />
        </>
      )}
    </>
  );

  return (
    <article
      data-testid="wallpaper-card"
      className="group min-w-0"
    >
      {/* Image stage with natural landscape or portrait aspect ratio */}
      <div
        className="relative overflow-hidden rounded-xl bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800/80"
        style={{ aspectRatio }}
      >
        {isProcessing || isFailed ? (
          <button
            type="button"
            data-wallpaper-trigger={wallpaper.id}
            onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); onOpenDetail(wallpaper); }}
            aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
            className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
          >
            {cardContent}
          </button>
        ) : (
          <a
            ref={openerRef}
            data-wallpaper-trigger={wallpaper.id}
            href={detailHref}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                e.currentTarget.focus({ preventScroll: true });
                onOpenDetail(wallpaper);
              }
            }}
            aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
            className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
          >
            {cardContent}
          </a>
        )}

        {!isProcessing && !isFailed && !media.displaySrc && media.canRetry && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center z-10">
            <button
              type="button"
              data-testid="card-retry-preview"
              onClick={() => {
                openerRef.current?.focus({ preventScroll: true });
                media.retry();
              }}
              aria-label={`Retry preview for ${wallpaper.title}`}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950/90 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry preview</span>
            </button>
          </div>
        )}

        {((isProcessing && onRetryFailed) || (isFailed && (onRetryFailed || onDeleteFailed))) && (
          <div className="absolute top-3 right-3 flex gap-2">
            {onRetryFailed && (
              <button
                type="button"
                onClick={() => onRetryFailed(wallpaper)}
                aria-label={`Retry upload ${wallpaper.title}`}
                className="min-h-11 rounded-lg bg-zinc-950 px-3 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:bg-zinc-100 dark:text-zinc-950"
              >
                Retry
              </button>
            )}
            {isFailed && onDeleteFailed && (
              <button
                type="button"
                onClick={() => onDeleteFailed(wallpaper)}
                aria-label={`Delete failed upload ${wallpaper.title}`}
                className="w-11 h-11 rounded-lg flex items-center justify-center bg-red-600 text-white hover:bg-red-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-red-600"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {!isProcessing && !isFailed && (
          <>
            {/* Subtle scrim on hover for action legibility; always visible on touch/coarse-pointer devices */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 via-black/15 to-transparent opacity-100 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity duration-200"
            />

            {/* Quick actions: Favorite + Full-Quality Download (44px tap targets) */}
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-100 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
              <button
                type="button"
                onClick={() => onToggleFavorite(wallpaper)}
                aria-label={
                  isFavorited
                    ? `Remove ${wallpaper.title} from favorites`
                    : `Favorite ${wallpaper.title}`
                }
                aria-pressed={isFavorited}
                className={`w-11 h-11 rounded-xl flex items-center justify-center backdrop-blur-md transition-colors focus:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 ${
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
                className="w-11 h-11 rounded-xl flex items-center justify-center bg-black/55 text-white hover:bg-black/75 backdrop-blur-md transition-colors focus:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
              >
                <ArrowDown className="w-4 h-4" aria-hidden="true" />
              </a>
            </div>
          </>
        )}
      </div>

      {/* Minimal caption: Title and Photographer only */}
      <div className="pt-2.5 px-0.5 space-y-0.5 min-w-0">
        {isProcessing || isFailed ? (
          <button
            type="button"
            onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); onOpenDetail(wallpaper); }}
            aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
            className="block w-full min-w-0 text-sm font-semibold text-zinc-950 dark:text-zinc-100 hover:underline text-left [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950 rounded-xs"
          >
            {wallpaper.title}
          </button>
        ) : (
          <a
            href={detailHref}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                e.currentTarget.focus({ preventScroll: true });
                onOpenDetail(wallpaper);
              }
            }}
            aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
            className="block w-full min-w-0 text-sm font-semibold text-zinc-950 dark:text-zinc-100 hover:underline text-left [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950 rounded-xs"
          >
            {wallpaper.title}
          </a>
        )}
        <PhotographerLink
          uploaderUid={wallpaper.uploaderUid}
          displayName={wallpaper.uploaderName}
          onSelectPhotographer={onSelectPhotographer}
          stopPropagation
          className="block min-w-0 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:underline truncate rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
        />
        <p
          data-testid="card-dimensions"
          className="text-xs text-zinc-500 dark:text-zinc-400"
        >
          {dimensionDetails.dimensions}
          {dimensionDetails.aspectRatio && ` · ${dimensionDetails.aspectRatio}`}
        </p>
        {dimensionDetails.cropMessage && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {dimensionDetails.cropMessage}
          </p>
        )}
      </div>
    </article>
  );
});
