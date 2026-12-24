import { useEffect, useMemo, useRef, useState } from 'react';
import { Heart, Search, Upload } from 'lucide-react';
import type { GalleryTab, WallpaperItem } from '../types/wallpaper';
import { WallpaperCard } from './WallpaperCard';
import type { GalleryLoadStatus } from '../utils/galleryLoad';

export const INITIAL_VISIBLE_COUNT = 18;
export const LOAD_MORE_STEP = 18;

export function sanitizeVisibleCount(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return INITIAL_VISIBLE_COUNT;
  }
  return Math.max(INITIAL_VISIBLE_COUNT, Math.floor(value));
}

export function getWallpaperGridClassName(columnCount: number): string {
  if (columnCount === 2) return 'grid grid-cols-2 gap-6 items-start min-w-0';
  if (columnCount === 1) return 'grid grid-cols-1 gap-6 items-start min-w-0';
  return 'grid grid-cols-3 gap-6 items-start min-w-0';
}

export interface LoadMoreTransition {
  currentVisible: number;
  nextCount: number;
  firstNewIndex: number;
  isFinalBatch: boolean;
}

export function computeLoadMoreTransition(
  visibleCount: number,
  totalCount: number,
  step = LOAD_MORE_STEP,
): LoadMoreTransition {
  const safeTotal = Number.isFinite(totalCount) && totalCount > 0 ? Math.floor(totalCount) : 0;
  const currentVisible = Math.min(sanitizeVisibleCount(visibleCount), safeTotal);
  const safeStep = Number.isFinite(step) && step > 0 ? Math.floor(step) : LOAD_MORE_STEP;
  const nextCount = Math.min(safeTotal, currentVisible + safeStep);
  return {
    currentVisible,
    nextCount,
    firstNewIndex: currentVisible,
    isFinalBatch: nextCount >= safeTotal,
  };
}

export function resolveNextVisibleCount(params: {
  prevVisibleCount: number;
  sanitizedInitialVisibleCount: number;
  filterKeyChanged: boolean;
  restoreChanged: boolean;
}): number {
  if (params.restoreChanged) {
    return params.sanitizedInitialVisibleCount;
  }
  if (params.filterKeyChanged) {
    return INITIAL_VISIBLE_COUNT;
  }
  return params.prevVisibleCount;
}

export interface LoadMoreBatchTriggerParams {
  currentVisibleCount: number;
  wallpapers: ReadonlyArray<{ id: string }>;
  triggerSource: 'button' | 'observer';
  loadMoreButton: Element | null;
  gridContainer: ParentNode | null;
  scheduleFrame?: (callback: () => void) => number | null;
  applyVisibleCount: (nextCount: number) => void;
  restoreFocus?: typeof restoreFocusAfterLoadMore;
  doc?: { activeElement: Element | null; body: Element | null } | null;
}

export function triggerLoadMoreBatch(params: LoadMoreBatchTriggerParams): number | null {
  const {
    currentVisibleCount,
    wallpapers,
    triggerSource,
    loadMoreButton,
    gridContainer,
    scheduleFrame = scheduleAnimationFrame,
    applyVisibleCount,
    restoreFocus = restoreFocusAfterLoadMore,
  } = params;
  const { currentVisible, nextCount, firstNewIndex, isFinalBatch } = computeLoadMoreTransition(
    currentVisibleCount,
    wallpapers.length,
  );
  if (nextCount <= currentVisible) {
    return null;
  }
  const activeDoc =
    params.doc ??
    (loadMoreButton as { ownerDocument?: { activeElement: Element | null; body: Element | null } } | null)
      ?.ownerDocument ??
    (typeof document !== 'undefined' ? document : null);
  const observerWithButtonFocus =
    triggerSource === 'observer' && Boolean(loadMoreButton && activeDoc?.activeElement === loadMoreButton);
  const shouldRescueFocus =
    isFinalBatch && (triggerSource === 'button' || observerWithButtonFocus);
  const firstNewWallpaperId = wallpapers[firstNewIndex]?.id ?? '';

  applyVisibleCount(nextCount);

  if (shouldRescueFocus && firstNewWallpaperId) {
    return scheduleFrame(() => {
      restoreFocus({
        container: gridContainer,
        firstNewWallpaperId,
        loadMoreButton,
        doc: activeDoc,
      });
    });
  }
  return null;
}

export function findWallpaperTrigger(
  container: ParentNode | null,
  wallpaperId: string,
): HTMLElement | null {
  if (!container || !wallpaperId) return null;
  const triggers = container.querySelectorAll<HTMLElement>('[data-wallpaper-trigger]');
  for (const el of triggers) {
    if (el.getAttribute('data-wallpaper-trigger') === wallpaperId) {
      return el;
    }
  }
  return null;
}

export function restoreFocusAfterLoadMore(params: {
  container: ParentNode | null;
  firstNewWallpaperId: string;
  loadMoreButton: Element | null;
  doc?: { activeElement: Element | null; body: Element | null } | null;
}): boolean {
  const { container, firstNewWallpaperId, loadMoreButton } = params;
  if (!container || !firstNewWallpaperId) return false;
  const doc =
    params.doc ??
    (container as { ownerDocument?: { activeElement: Element | null; body: Element | null } })
      .ownerDocument ??
    (typeof document !== 'undefined' ? document : null);
  const active = doc?.activeElement ?? null;
  const body = doc?.body ?? null;
  const activeConnected =
    active && 'isConnected' in active ? Boolean((active as Element).isConnected) : true;
  if (active && active !== body && activeConnected && active !== loadMoreButton) {
    return false;
  }
  const trigger = findWallpaperTrigger(container, firstNewWallpaperId);
  if (!trigger) return false;
  trigger.focus();
  return true;
}

function scheduleAnimationFrame(callback: () => void): number | null {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    return window.requestAnimationFrame(callback);
  }
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(callback);
  }
  return null;
}

function cancelScheduledAnimationFrame(handle: number | null): void {
  if (handle === null) return;
  if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(handle);
    return;
  }
  if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(handle);
  }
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
  hasMoreArchive?: boolean;
  loadingMoreArchive?: boolean;
  loadMoreArchiveError?: 'offline' | 'failed' | null;
  onLoadMoreArchive?: () => void;
  onRetryLoadMoreArchive?: () => void;
  hasSavedFavorites?: boolean;
  activeTab: GalleryTab;
  filterKey?: string;
  restoreRevision?: number;
  favoriteIds: ReadonlySet<string>;
  initialVisibleCount?: number;
  onVisibleCountChange?: (count: number) => void;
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
  hasMoreArchive = false,
  loadingMoreArchive = false,
  loadMoreArchiveError = null,
  onLoadMoreArchive,
  onRetryLoadMoreArchive,
  hasSavedFavorites = false,
  activeTab,
  filterKey,
  restoreRevision = 0,
  favoriteIds,
  initialVisibleCount,
  onVisibleCountChange,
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
  const sanitizedInitialVisibleCount = sanitizeVisibleCount(initialVisibleCount);
  const effectiveFilterKey = filterKey ?? activeTab;
  const [columnCount, setColumnCount] = useState<number>(getColumnCount);
  const [visibleCount, setVisibleCount] = useState<number>(sanitizedInitialVisibleCount);
  const visibleCountRef = useRef<number>(visibleCount);
  visibleCountRef.current = visibleCount;
  const gridRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const loadMoreButtonRef = useRef<HTMLButtonElement | null>(null);
  const loadMoreRafRef = useRef<number | null>(null);
  const prevInitialRef = useRef<number>(sanitizedInitialVisibleCount);
  const prevFilterKeyRef = useRef<string>(effectiveFilterKey);
  const prevRestoreRevisionRef = useRef<number>(restoreRevision);
  const lastReportedCountRef = useRef<number>(sanitizedInitialVisibleCount);
  const onVisibleCountChangeRef = useRef(onVisibleCountChange);
  onVisibleCountChangeRef.current = onVisibleCountChange;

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

  useEffect(() => {
    const restoreChanged =
      prevRestoreRevisionRef.current !== restoreRevision ||
      prevInitialRef.current !== sanitizedInitialVisibleCount;
    const filterKeyChanged = prevFilterKeyRef.current !== effectiveFilterKey;

    prevInitialRef.current = sanitizedInitialVisibleCount;
    prevRestoreRevisionRef.current = restoreRevision;
    prevFilterKeyRef.current = effectiveFilterKey;

    if (!restoreChanged && !filterKeyChanged) {
      return;
    }

    const nextVisible = resolveNextVisibleCount({
      prevVisibleCount: visibleCountRef.current,
      sanitizedInitialVisibleCount,
      filterKeyChanged,
      restoreChanged,
    });
    if (restoreChanged) {
      lastReportedCountRef.current = nextVisible;
    }
    visibleCountRef.current = nextVisible;
    setVisibleCount(nextVisible);
  }, [effectiveFilterKey, restoreRevision, sanitizedInitialVisibleCount]);

  useEffect(() => {
    if (visibleCount === lastReportedCountRef.current) return;
    lastReportedCountRef.current = visibleCount;
    onVisibleCountChangeRef.current?.(visibleCount);
  }, [visibleCount]);

  useEffect(() => {
    return () => {
      cancelScheduledAnimationFrame(loadMoreRafRef.current);
    };
  }, []);

  const hasLocalRemaining = visibleCount < wallpapers.length;
  const canLoadArchiveMore = Boolean(
    activeTab === 'explore' && hasMoreArchive && onLoadMoreArchive,
  );
  const hasMore = hasLocalRemaining || canLoadArchiveMore;
  const remainingCount = Math.max(0, wallpapers.length - visibleCount);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (visibleCountRef.current < wallpapers.length) {
          const raf = triggerLoadMoreBatch({
            currentVisibleCount: visibleCountRef.current,
            wallpapers,
            triggerSource: 'observer',
            loadMoreButton: loadMoreButtonRef.current,
            gridContainer: gridRef.current,
            applyVisibleCount: (nextCount) => {
              visibleCountRef.current = nextCount;
              setVisibleCount(nextCount);
            },
          });
          if (raf !== null) {
            cancelScheduledAnimationFrame(loadMoreRafRef.current);
            loadMoreRafRef.current = raf;
          }
        }
        if (
          canLoadArchiveMore &&
          !loadingMoreArchive &&
          !loadMoreArchiveError &&
          wallpapers.length - visibleCountRef.current <= LOAD_MORE_STEP
        ) {
          onLoadMoreArchive?.();
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    hasMore,
    wallpapers,
    canLoadArchiveMore,
    loadingMoreArchive,
    loadMoreArchiveError,
    onLoadMoreArchive,
  ]);

  const renderedWallpapers = useMemo(
    () => wallpapers.slice(0, visibleCount),
    [wallpapers, visibleCount],
  );

  const handleLoadMore = () => {
    if (visibleCountRef.current < wallpapers.length) {
      const raf = triggerLoadMoreBatch({
        currentVisibleCount: visibleCountRef.current,
        wallpapers,
        triggerSource: 'button',
        loadMoreButton: loadMoreButtonRef.current,
        gridContainer: gridRef.current,
        applyVisibleCount: (nextCount) => {
          visibleCountRef.current = nextCount;
          setVisibleCount(nextCount);
        },
      });
      if (raf !== null) {
        cancelScheduledAnimationFrame(loadMoreRafRef.current);
        loadMoreRafRef.current = raf;
      }
      if (
        canLoadArchiveMore &&
        !loadingMoreArchive &&
        wallpapers.length - visibleCountRef.current <= LOAD_MORE_STEP
      ) {
        onLoadMoreArchive?.();
      }
      return;
    }

    if (canLoadArchiveMore && !loadingMoreArchive) {
      onLoadMoreArchive?.();
    }
  };

  const gridClassName = getWallpaperGridClassName(columnCount);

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
                {canLoadArchiveMore
                  ? 'No matches in the wallpapers loaded so far. Load more from the archive or reset your filters.'
                  : 'Try a different search keyword, device filter, orientation, or tag.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {canLoadArchiveMore && (
                  <button
                    type="button"
                    disabled={loadingMoreArchive}
                    onClick={() => onLoadMoreArchive?.()}
                    className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
                  >
                    {loadingMoreArchive ? 'Loading archive…' : 'Load more from archive'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2"
                >
                  Reset all filters
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  const loadMoreLabel = loadingMoreArchive
    ? 'Loading more from archive…'
    : remainingCount > 0
      ? `Load more (${remainingCount}${canLoadArchiveMore ? '+' : ''} remaining)`
      : 'Load more from archive';

  return (
    <section
      id={resultsId}
      tabIndex={-1}
      aria-label="Wallpaper gallery"
      aria-busy={loadStatus === 'loading' || loadingMoreArchive || undefined}
      className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded-2xl"
    >
      {recovery}
      {loadStatus === 'loading' && (
        <p role="status" className="sr-only">
          Refreshing {collectionName}…
        </p>
      )}
      <div
        ref={gridRef}
        data-testid="wallpaper-grid"
        className={gridClassName}
      >
        {renderedWallpapers.map((wallpaper, index) => (
          <WallpaperCard
            key={wallpaper.id}
            wallpaper={wallpaper}
            isFavorited={favoriteIds.has(wallpaper.id)}
            priority={index < columnCount ? 'high' : 'normal'}
            onOpenDetail={onOpenDetail}
            onToggleFavorite={onToggleFavorite}
            onTrackDownload={onTrackDownload}
            onDeleteFailed={onDeleteFailed}
            onRetryFailed={onRetryFailed}
            onSelectPhotographer={onSelectPhotographer}
          />
        ))}
      </div>
      {hasMore && (
        <>
          {loadMoreArchiveError && (
            <div className="mt-8 flex justify-center">
              <div
                role="status"
                data-testid="archive-load-error"
                className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300"
              >
                <span>
                  {loadMoreArchiveError === 'offline'
                    ? 'You appear to be offline. Reconnect to load more wallpapers.'
                    : 'Could not load the next page from the archive.'}
                </span>
                {onRetryLoadMoreArchive && (
                  <button
                    type="button"
                    onClick={onRetryLoadMoreArchive}
                    className="font-semibold underline text-zinc-950 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                  >
                    Retry page load
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="mt-8 flex flex-col items-center">
            <button
              ref={loadMoreButtonRef}
              type="button"
              data-testid="gallery-load-more"
              disabled={loadingMoreArchive}
              onClick={handleLoadMore}
              className="min-h-11 px-5 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950"
            >
              {loadMoreLabel}
            </button>
            <div ref={loadMoreRef} aria-hidden="true" className="h-6 w-full" />
          </div>
        </>
      )}
    </section>
  );
}
