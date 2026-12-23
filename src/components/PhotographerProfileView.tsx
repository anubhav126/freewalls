import { ArrowLeft, Camera, Download, Image as ImageIcon } from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import type { PhotographerProfileSummary } from '../utils/photographerProfile';
import { WallpaperCard } from './WallpaperCard';

export interface PhotographerProfileViewProps {
  resultsId?: string;
  profile: PhotographerProfileSummary;
  favoriteIds: ReadonlySet<string>;
  onBackToGallery: () => void;
  onOpenDetail: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
}

/**
 * Shareable photographer profile view displaying public uploads, stats, and camera gear.
 */
export function PhotographerProfileView({
  resultsId = 'gallery-results',
  profile,
  favoriteIds,
  onBackToGallery,
  onOpenDetail,
  onToggleFavorite,
  onTrackDownload,
}: PhotographerProfileViewProps) {
  const safeResultsId = resultsId.trim() || 'gallery-results';
  const displayName = profile.displayName || 'Photographer';
  const initial = (displayName.charAt(0) || 'P').toUpperCase();
  const hasItems = profile.found && profile.items.length > 0;

  return (
    <section
      id={safeResultsId}
      tabIndex={-1}
      aria-label={hasItems ? `${displayName} photographer profile` : 'Photographer profile'}
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded-2xl"
    >
      <div>
        <button
          type="button"
          onClick={onBackToGallery}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950 rounded-xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to gallery</span>
        </button>
      </div>

      {!hasItems ? (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-900/40 px-6 py-14 text-center space-y-3">
          <div className="mx-auto w-11 h-11 rounded-full bg-zinc-200/80 dark:bg-zinc-800 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
            <ImageIcon className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-zinc-950 dark:text-zinc-50">
            Photographer not found
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
            This photographer profile has no public wallpapers available right now.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onBackToGallery}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
            >
              <span>Back to gallery</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <header className="pb-6 border-b border-zinc-200/80 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              {profile.photoUrl ? (
                <img
                  src={profile.photoUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover shrink-0 ring-1 ring-zinc-200 dark:ring-zinc-800"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="w-14 h-14 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-lg font-semibold flex items-center justify-center shrink-0"
                >
                  {initial}
                </span>
              )}

              <div className="min-w-0 space-y-1.5">
                <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 truncate">
                  {displayName}
                </h1>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {profile.uploadsCount}{' '}
                      {profile.uploadsCount === 1 ? 'public upload' : 'public uploads'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {profile.totalDownloads.toLocaleString('en-US')}{' '}
                      {profile.totalDownloads === 1 ? 'download' : 'downloads'}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            {profile.gearSummary.length > 0 && (
              <div
                data-testid="photographer-gear-summary"
                className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400"
              >
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Gear:</span>
                </span>
                <ul className="flex flex-wrap items-center gap-1.5" aria-label="Camera gear">
                  {profile.gearSummary.map((gear) => (
                    <li
                      key={gear}
                      className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
                    >
                      {gear}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </header>

          <div
            data-testid="photographer-profile-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7"
          >
            {profile.items.map((wallpaper, index) => (
              <WallpaperCard
                key={wallpaper.id}
                wallpaper={wallpaper}
                isFavorited={favoriteIds.has(wallpaper.id)}
                priority={index < 3 ? 'high' : 'normal'}
                onOpenDetail={onOpenDetail}
                onToggleFavorite={onToggleFavorite}
                onTrackDownload={onTrackDownload}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
