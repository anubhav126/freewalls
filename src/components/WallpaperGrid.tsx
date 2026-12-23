import { useEffect, useMemo, useRef, useState } from 'react';
import { Heart, Search, Upload } from 'lucide-react';
import type { GalleryTab, WallpaperItem } from '../types/wallpaper';
import { WallpaperCard } from './WallpaperCard';
import type { GalleryLoadStatus } from '../utils/galleryLoad';

const INITIAL_VISIBLE_COUNT = 18;
const LOAD_MORE_STEP = 18;

interface MasonryBlock {
  key: string;
  startIndex: number;
  columns: WallpaperItem[][];
}

function getColumnCount(): number {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 3;
  if (window.matchMedia('(min-width: 1024px)').matches) return 3;
  if (window.matchMedia('(min-width: 640px)').matches) return 2;
  return 1;
}

interface WallpaperGridProps {
  resultsId?: string;
  wallpapers: WallpaperItem[];
  totalCount: number;
  loading: boolean;
  loadStatus?: GalleryLoadStatus;
  onRetryLoad?: () => void;
  hasSavedFavorites?: boolean;
  activeTab: GalleryTab;
  favoriteIds: ReadonlySet<string>;
  onOpenDetail: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onTrackDownload: (wallpaper: WallpaperItem) => void;
  onDeleteFailed?: (wallpaper: WallpaperItem) => void;
  onRetryFailed?: (wallpaper: WallpaperItem) => void;
  onSelectPhotographer?: (uploaderUid: string) => void;
  onClearFilters: () => void;
  onOpenUpload: () => void;
  onSwitchToExplore: () => void;
}

export function WallpaperGrid({
  resultsId = 'gallery-results',
  wallpapers,
  totalCount,
  loading,
  loadStatus = loading ? 'loading' : 'ready',
  onRetryLoad,
  hasSavedFavorites = false,
  activeTab,
  favoriteIds,
  onOpenDetail,
  onToggleFavorite,
  onTrackDownload,
  onDeleteFailed,
  onRetryFailed,
  onSelectPhotographer,
  onClearFilters,
  onOpenUpload,
  onSwitchToExplore,
}: WallpaperGridProps) {
  const [columnCount, setColumnCount] = useState<number>(getColumnCount);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_COUNT);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const lgQuery = window.matchMedia('(min-width: 1024px)');
    const smQuery = window.matchMedia('(min-width: 640px)');
    const update = () => {
      setColumnCount(lgQuery.matches ? 3 : smQuery.matches ? 2 : 1);
    };
    update();
    lgQuery.addEventListener('change', update);
    smQuery.addEventListener('change', update);
    return () => {
      lgQuery.removeEventListener('change', update);
      smQuery.removeEventListener('change', update);
    };
  }, []);

  const listSignature = `${activeTab}:${wallpapers.length}:${wallpapers[0]?.id ?? ''}`;
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }, [listSignature]);

  const hasMore = visibleCount < wallpapers.length;

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(wallpapers.length, prev + LOAD_MORE_STEP));
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, wallpapers.length]);

  const renderedWallpapers = useMemo(
    () => wallpapers.slice(0, visibleCount),
    [wallpapers, visibleCount],
  );

  // Chunk into balanced masonry blocks so off-screen blocks skip layout/paint and top cards stay in row order
  const masonryBlocks = useMemo(() => {
    const blockSize = columnCount === 3 ? 9 : 6;
    const blocks: MasonryBlock[] = [];

    for (let i = 0; i < renderedWallpapers.length; i += blockSize) {
      const slice = renderedWallpapers.slice(i, i + blockSize);
      const columns: WallpaperItem[][] = Array.from({ length: columnCount }, () => []);
      const heights = new Array<number>(columnCount).fill(0);

      for (const item of slice) {
        const rawRatio = item.width > 0 && item.height > 0 ? item.width / item.height : 0.75;
        const clampedRatio = Math.max(0.62, Math.min(1.5, rawRatio));
        const weight = 1 / clampedRatio + 0.32;

        let shortestCol = 0;
        for (let c = 1; c < columnCount; c++) {
          if (heights[c] < heights[shortestCol]) {
            shortestCol = c;
          }
        }
        columns[shortestCol].push(item);
        heights[shortestCol] += weight;
      }

      blocks.push({
        key: slice.map((w) => w.id).join('-'),
        startIndex: i,
        columns,
      });
    }

    return blocks;
  }, [renderedWallpapers, columnCount]);

  const collectionName = activeTab === 'favorites' ? 'favorites'
    : activeTab === 'uploads' ? 'uploads' : 'wallpapers';
  const canRetry = loadStatus === 'offline' || loadStatus === 'failed';
  const recoveryMessage = loadStatus === 'offline'
    ? wallpapers.length > 0 ? 'Showing cached photos while offline.' : 'No cached photos can be shown here while offline.'
    : wallpapers.length > 0 ? `Could not refresh ${collectionName}. Showing the last loaded photos.`
    : `Could not load ${collectionName}.`;
  const recovery = canRetry && (
    <div className="my-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 px-4 py-3 dark:border-zinc-700">
      <p role="status" className="text-sm text-zinc-700 dark:text-zinc-200">{recoveryMessage}</p>
      {onRetryLoad && (
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.closest('section')?.focus();
            onRetryLoad();
          }}
          className="min-h-11 rounded-lg border border-zinc-300 px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-zinc-600"
        >
          Try again
        </button>
      )}
    </div>
  );

  if (loadStatus === 'loading' && wallpapers.length === 0) {
    return (
      <section
        id={resultsId}
        tabIndex={-1}
        aria-label={`Loading ${collectionName}`}
        aria-busy="true"
        className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded-2xl"
      >
        <p role="status" className="sr-only">Loading {collectionName}…</p>
        <div aria-hidden="true" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
          {[
            [4 / 3, 9 / 16],
            [3 / 4, 4 / 3],
            [16 / 9, 3 / 4],
          ].map((colRatios, colIdx) => (
            <div key={colIdx} className="space-y-7">
              {colRatios.map((ratio, idx) => (
                <div key={idx} className="space-y-3">
                  <div
                    className="rounded-xl bg-zinc-200/80 dark:bg-zinc-900 animate-pulse"
                    style={{ aspectRatio: String(ratio) }}
                  />
                  <div className="h-4 w-2/3 rounded bg-zinc-200/80 dark:bg-zinc-900 animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-zinc-200/60 dark:bg-zinc-900/70 animate-pulse" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (canRetry && wallpapers.length === 0) {
    return (
      <section
        id={resultsId}
        tabIndex={-1}
        aria-label="Wallpaper gallery"
        className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded-2xl"
      >
        {recovery}
      </section>
    );
  }

  if (wallpapers.length === 0) {
    const isEmptyCatalog = activeTab === 'explore' && totalCount === 0;

    return (
      <section
        id={resultsId}
        tabIndex={-1}
        aria-label="Wallpaper gallery"
        className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded-2xl"
      >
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

          {activeTab === 'favorites' && totalCount === 0 ? (
            <>
              <h2 className="font-display text-xl font-semibold text-zinc-950 dark:text-zinc-50">
                {hasSavedFavorites ? 'Saved photos are unavailable in this gallery' : 'No favorites yet'}
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {hasSavedFavorites
                  ? 'Browse the current collection for more wallpapers.'
                  : 'Click the heart icon on a wallpaper to add it to your favorites.'}
              </p>
              <button
                type="button"
                onClick={onSwitchToExplore}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
              >
                Browse wallpapers
              </button>
            </>
          ) : activeTab === 'uploads' && totalCount === 0 ? (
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
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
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
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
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
                className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
              >
                Reset all filters
              </button>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      id={resultsId}
      tabIndex={-1}
      aria-label="Wallpaper gallery"
      aria-busy={loadStatus === 'loading' || undefined}
      className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded-2xl"
    >
      {recovery}
      {loadStatus === 'loading' && (
        <p role="status" className="sr-only">
          Refreshing {collectionName}…
        </p>
      )}
      <div data-testid="wallpaper-grid" className="space-y-0">
        {masonryBlocks.map((block) => (
          <div
            key={block.key}
            style={
              block.startIndex > 0
                ? { contentVisibility: 'auto', containIntrinsicSize: '1px 900px' }
                : undefined
            }
            className={
              columnCount === 3
                ? 'grid grid-cols-3 gap-6 items-start min-w-0'
                : columnCount === 2
                  ? 'grid grid-cols-2 gap-6 items-start min-w-0'
                  : 'grid grid-cols-1 gap-6 items-start min-w-0'
            }
          >
            {block.columns.map((colItems, colIdx) => (
              <div key={colIdx} className="min-w-0">
                {colItems.map((wallpaper) => (
                  <WallpaperCard
                    key={wallpaper.id}
                    wallpaper={wallpaper}
                    isFavorited={favoriteIds.has(wallpaper.id)}
                    priority={block.startIndex === 0 ? 'high' : 'normal'}
                    onOpenDetail={onOpenDetail}
                    onToggleFavorite={onToggleFavorite}
                    onTrackDownload={onTrackDownload}
                    onDeleteFailed={onDeleteFailed}
                    onRetryFailed={onRetryFailed}
                    onSelectPhotographer={onSelectPhotographer}
                  />
                ))}
              </div>
            ))}
          </div>
        ))}
        {hasMore && <div ref={loadMoreRef} aria-hidden="true" className="h-12" />}
      </div>
    </section>
  );
}
