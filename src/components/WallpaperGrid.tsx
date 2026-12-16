import { Heart, Search, Upload } from 'lucide-react';
import type { GalleryTab, WallpaperItem } from '../types/wallpaper';
import { WallpaperCard } from './WallpaperCard';

interface WallpaperGridProps {
  wallpapers: WallpaperItem[];
  totalCount: number;
  loading: boolean;
  activeTab: GalleryTab;
  favoriteIds: ReadonlySet<string>;
  onOpenDetail: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onDeleteFailed?: (wallpaper: WallpaperItem) => void;
  onClearFilters: () => void;
  onOpenUpload: () => void;
  onSwitchToExplore: () => void;
}

export function WallpaperGrid({
  wallpapers,
  totalCount,
  loading,
  activeTab,
  favoriteIds,
  onOpenDetail,
  onToggleFavorite,
  onTrackDownload,
  onDeleteFailed,
  onClearFilters,
  onOpenUpload,
  onSwitchToExplore,
}: WallpaperGridProps) {
  if (loading && wallpapers.length === 0) {
    return (
      <section
        aria-label="Loading wallpapers"
        className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16"
      >
        <div className="columns-1 sm:columns-2 lg:columns-3 gap-6">
          {[4 / 3, 3 / 4, 16 / 9, 9 / 16, 4 / 3, 3 / 4].map((ratio, idx) => (
            <div key={idx} className="break-inside-avoid mb-7 space-y-3">
              <div
                className="rounded-xl bg-zinc-200/80 dark:bg-zinc-900 animate-pulse"
                style={{ aspectRatio: String(ratio) }}
              />
              <div className="h-4 w-2/3 rounded bg-zinc-200/80 dark:bg-zinc-900 animate-pulse" />
              <div className="h-3 w-1/2 rounded bg-zinc-200/60 dark:bg-zinc-900/70 animate-pulse" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (wallpapers.length === 0) {
    const isEmptyCatalog = activeTab === 'explore' && totalCount === 0;

    return (
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-20">
        <div className="py-20 px-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-center max-w-xl mx-auto space-y-4">
          <div className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 flex items-center justify-center mx-auto">
            {activeTab === 'favorites' ? (
              <Heart className="w-5 h-5" aria-hidden="true" />
            ) : activeTab === 'uploads' || isEmptyCatalog ? (
              <Upload className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Search className="w-5 h-5" aria-hidden="true" />
            )}
          </div>

          {activeTab === 'favorites' ? (
            <>
              <h2 className="font-display text-xl font-semibold text-zinc-950 dark:text-zinc-50">
                No favorites yet
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Click the heart icon on any landscape or portrait wallpaper to build your personal
                collection.
              </p>
              <button
                type="button"
                onClick={onSwitchToExplore}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors"
              >
                Browse wallpapers
              </button>
            </>
          ) : activeTab === 'uploads' ? (
            <>
              <h2 className="font-display text-xl font-semibold text-zinc-950 dark:text-zinc-50">
                You have not uploaded a wallpaper yet
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Share a photograph shot on your camera or phone. Free Walls automatically extracts
                EXIF details and keeps full-resolution downloads free forever.
              </p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors"
              >
                Upload Your First Photo
              </button>
            </>
          ) : isEmptyCatalog ? (
            <>
              <h2 className="font-display text-xl font-semibold text-zinc-950 dark:text-zinc-50">
                No wallpapers uploaded yet
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Sign in with Google and upload the first full-resolution landscape or portrait photo
                to kick off the Free Walls archive. Camera, phone, shutter speed, and ISO are read
                automatically.
              </p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors"
              >
                Upload First Photo
              </button>
            </>
          ) : (
            <>
              <h2 className="font-display text-xl font-semibold text-zinc-950 dark:text-zinc-50">
                No wallpapers match your filters
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Try a different search keyword, device filter, orientation, or tag.
              </p>
              <button
                type="button"
                onClick={onClearFilters}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors"
              >
                Reset Filters
              </button>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Wallpaper gallery"
      className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16"
    >
      <div
        data-testid="wallpaper-grid"
        className="columns-1 sm:columns-2 lg:columns-3 gap-6"
      >
        {wallpapers.map((wallpaper) => (
          <WallpaperCard
            key={wallpaper.id}
            wallpaper={wallpaper}
            isFavorited={favoriteIds.has(wallpaper.id)}
            onOpenDetail={onOpenDetail}
            onToggleFavorite={onToggleFavorite}
            onTrackDownload={onTrackDownload}
            onDeleteFailed={onDeleteFailed}
          />
        ))}
      </div>
    </section>
  );
}
