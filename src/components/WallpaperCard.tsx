import { useState } from 'react';
import { Camera, Download, Heart, ImageOff, Smartphone } from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import {
  buildDownloadFilename,
  buildDownloadUrl,
  formatResolution,
} from '../utils/wallpaperFilters';
import { downloadWallpaperFile } from '../utils/wallpaperDownload';

interface WallpaperCardProps {
  wallpaper: WallpaperItem;
  isFavorited: boolean;
  onOpenDetail: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onSelectTag: (tag: string) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
}

export function WallpaperCard({
  wallpaper,
  isFavorited,
  onOpenDetail,
  onToggleFavorite,
  onSelectTag,
  onTrackDownload,
}: WallpaperCardProps) {
  const [imgError, setImgError] = useState(false);

  const downloadUrl = buildDownloadUrl(wallpaper);
  const downloadFilename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );
  const aspectRatio =
    wallpaper.width > 0 && wallpaper.height > 0
      ? `${wallpaper.width} / ${wallpaper.height}`
      : '4 / 3';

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
        <button
          type="button"
          onClick={() => onOpenDetail(wallpaper)}
          aria-label={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
          className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
        >
          {imgError ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-900 dark:to-zinc-800 text-zinc-500 dark:text-zinc-400 gap-2">
              <ImageOff className="w-6 h-6" aria-hidden="true" />
              <span className="text-xs font-medium">{wallpaper.title}</span>
            </div>
          ) : (
            <img
              src={wallpaper.thumbnailUrl || wallpaper.imageUrl}
              alt={`${wallpaper.title} — shot on ${wallpaper.deviceModel} by ${wallpaper.uploaderName}`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
            />
          )}
        </button>

        {/* Subtle bottom scrim on hover for action legibility */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 via-black/15 to-transparent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-200"
        />

        {/* Quick actions: Favorite + Full-Quality Download */}
        <div className="absolute top-3 right-3 flex items-center gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-200">
          <button
            type="button"
            onClick={() => onToggleFavorite(wallpaper)}
            aria-label={
              isFavorited
                ? `Remove ${wallpaper.title} from favorites`
                : `Add ${wallpaper.title} to favorites`
            }
            aria-pressed={isFavorited}
            className={`w-10 h-10 rounded-lg flex items-center justify-center backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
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
            className="w-10 h-10 rounded-lg flex items-center justify-center bg-black/55 text-white hover:bg-black/75 backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Unboxed editorial print caption (Zero-Pill discipline) */}
      <div className="pt-3 px-0.5 space-y-1">
        <div className="flex items-baseline justify-between gap-3">
          <button
            type="button"
            onClick={() => onOpenDetail(wallpaper)}
            className="text-sm font-semibold text-zinc-950 dark:text-zinc-100 hover:underline text-left truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-xs"
          >
            {wallpaper.title}
          </button>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
            {formatResolution(wallpaper.width, wallpaper.height)}
          </span>
        </div>

        {/* Photographer + Device (Camera or Phone) + Orientation */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
          <span className="font-medium text-zinc-800 dark:text-zinc-300">
            {wallpaper.uploaderName}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            {wallpaper.deviceType === 'phone' ? (
              <Smartphone className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : (
              <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
            )}
            <span>{wallpaper.deviceModel}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="capitalize">{wallpaper.orientation}</span>
        </div>

        {/* Quiet unboxed tag links + favorite count */}
        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-zinc-500 dark:text-zinc-500">
          <div className="flex items-center gap-1.5 truncate">
            {wallpaper.tags.slice(0, 3).map((tag, index) => (
              <span key={tag} className="inline-flex items-center gap-1.5">
                {index > 0 && <span aria-hidden="true">/</span>}
                <button
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className="hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
                >
                  {tag}
                </button>
              </span>
            ))}
          </div>

          <span className="font-mono tabular-nums text-[11px] shrink-0">
            {wallpaper.favoritesCount} {wallpaper.favoritesCount === 1 ? 'fav' : 'favs'}
          </span>
        </div>
      </div>
    </article>
  );
}
