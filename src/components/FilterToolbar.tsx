import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  ArrowDown,
  Camera,
  Clock,
  Heart,
  Monitor,
  Search,
  SlidersHorizontal,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type {
  DeviceType,
  GalleryTab,
  SortOption,
  WallpaperFilterState,
  WallpaperItem,
} from '../types/wallpaper';
import { formatFileSize } from '../utils/wallpaperFilters';
import { isEditableElement, useAccessibleDialog } from '../utils/modalFocus';

interface FilterToolbarProps {
  filters: WallpaperFilterState;
  popularTags: { tag: string; count: number }[];
  resultCount: number;
  favoritesCount: number;
  myUploads?: WallpaperItem[];
  isSignedIn: boolean;
  onChangeFilters: (patch: Partial<WallpaperFilterState>) => void;
  onClearFilters: () => void;
  onOpenUpload?: () => void;
}

const SORT_ITEMS: { value: SortOption; label: string; icon: typeof Clock }[] = [
  { value: 'newest', label: 'Newest', icon: Clock },
  { value: 'popular', label: 'Most Favorited', icon: Heart },
  { value: 'downloads', label: 'Most Downloaded', icon: ArrowDown },
];

export function FilterToolbar({
  filters,
  popularTags,
  resultCount,
  favoritesCount,
  myUploads = [],
  isSignedIn,
  onChangeFilters,
  onClearFilters,
  onOpenUpload,
}: FilterToolbarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetDialogRef = useRef<HTMLDivElement | null>(null);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sheetCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (!searchInputRef.current) return;
      e.preventDefault();
      searchInputRef.current.focus();
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const creatorStats = useMemo(() => {
    let publishedCount = 0;
    let totalLikes = 0;
    let totalDownloads = 0;
    let totalBytes = 0;
    const gearCounts = new Map<string, number>();

    for (const item of myUploads) {
      if (item.status !== 'processing' && item.status !== 'failed') {
        publishedCount += 1;
      }
      totalLikes += item.favoritesCount;
      totalDownloads += item.downloadsCount;
      totalBytes += item.fileSizeBytes;
      if (item.deviceModel) {
        gearCounts.set(item.deviceModel, (gearCounts.get(item.deviceModel) ?? 0) + 1);
      }
    }

    let topGear: string | null = null;
    let topCount = 0;
    for (const [model, count] of gearCounts.entries()) {
      if (count > topCount) {
        topCount = count;
        topGear = model;
      }
    }

    return {
      publishedCount,
      totalLikes,
      totalDownloads,
      totalBytes,
      topGear,
    };
  }, [myUploads]);

  const showFilterControls =
    filters.tab !== 'favorites' || favoritesCount >= 10;

  const hasSheetFilters =
    filters.sortBy !== 'newest' ||
    filters.deviceType !== 'all' ||
    filters.orientation !== 'all';

  const hasActiveFilters =
    filters.searchQuery.trim().length > 0 ||
    filters.selectedTag !== null ||
    hasSheetFilters;

  useEffect(() => {
    if (!showFilterControls && sheetOpen) {
      setSheetOpen(false);
    }
  }, [showFilterControls, sheetOpen]);

  useAccessibleDialog({
    open: sheetOpen && showFilterControls,
    onClose: () => setSheetOpen(false),
    containerRef: sheetDialogRef,
    initialFocusRef: sheetCloseBtnRef,
    restoreFocusRef: filterTriggerRef,
  });

  useEffect(() => {
    if (!sheetOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        sheetDialogRef.current &&
        target &&
        !sheetDialogRef.current.contains(target) &&
        !filterTriggerRef.current?.contains(target)
      ) {
        setSheetOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
    };
  }, [sheetOpen]);

  const segBtn = (active: boolean) =>
    `inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
      active
        ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
    }`;

  return (
    <section
      aria-label="Search and filter wallpapers"
      className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-5 sm:pb-6 space-y-3 sm:space-y-4"
    >
      {/* Mobile collection tabs */}
      <div className="flex md:hidden items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 overflow-x-auto">
        {(
          [
            { id: 'explore', label: 'Explore' },
            { id: 'favorites', label: 'Favorites' },
            ...(isSignedIn ? [{ id: 'uploads', label: 'My Uploads' }] : []),
          ] as { id: GalleryTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeFilters({ tab: tab.id })}
            className={`flex-1 justify-center inline-flex items-center px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              filters.tab === tab.id
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Section Title for Favorites / My Uploads */}
      {filters.tab === 'favorites' && (
        <div className="flex items-baseline justify-between pt-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Favorites
          </h2>
          <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            {favoritesCount} {favoritesCount === 1 ? 'wallpaper' : 'wallpapers'}
          </span>
        </div>
      )}

      {filters.tab === 'uploads' && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                My Uploads
              </h2>
              {creatorStats.topGear && (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  <Aperture className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Primary gear:{' '}
                    <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {creatorStats.topGear}
                    </strong>
                    {creatorStats.totalBytes > 0
                      ? ` · ${formatFileSize(creatorStats.totalBytes)} shared`
                      : ''}
                  </span>
                </p>
              )}
            </div>

            {onOpenUpload && (
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload</span>
              </button>
            )}
          </div>

          {myUploads.length > 0 && (
            <div className="grid grid-cols-3 gap-2.5 sm:max-w-md">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-3 py-2.5">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Published</p>
                <p className="font-mono tabular-nums text-base font-bold text-zinc-950 dark:text-zinc-50">
                  {creatorStats.publishedCount}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-3 py-2.5">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Favorites</p>
                <p className="font-mono tabular-nums text-base font-bold text-zinc-950 dark:text-zinc-50">
                  {creatorStats.totalLikes}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-3 py-2.5">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Downloads</p>
                <p className="font-mono tabular-nums text-base font-bold text-zinc-950 dark:text-zinc-50">
                  {creatorStats.totalDownloads}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {showFilterControls && (
        <>
          {/* Search + Single Sort & Filter Trigger */}
          <div className="relative flex items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <label htmlFor="wallpaper-search" className="sr-only">
                Search wallpapers
              </label>
              <Search
                className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                id="wallpaper-search"
                type="search"
                value={filters.searchQuery}
                onChange={(e) => onChangeFilters({ searchQuery: e.target.value })}
                placeholder="Search wallpapers, cameras, tags…"
                className="w-full h-11 pl-10 pr-12 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:focus:ring-blue-400/30 focus:border-blue-600 dark:focus:border-blue-400 transition-colors"
              />
              {filters.searchQuery ? (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ searchQuery: '' })}
                  aria-label="Clear search query"
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <kbd
                  aria-hidden="true"
                  className="hidden sm:inline-flex items-center justify-center w-6 h-6 text-[11px] font-mono rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-400 dark:text-zinc-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  /
                </kbd>
              )}
            </div>

            <button
              ref={filterTriggerRef}
              type="button"
              onClick={() => setSheetOpen((prev) => !prev)}
              aria-expanded={sheetOpen}
              aria-haspopup="dialog"
              aria-label="Sort and filter"
              className={`inline-flex items-center justify-center gap-2 min-w-[44px] h-11 px-3.5 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                hasSheetFilters
                  ? 'border-zinc-950 bg-zinc-950 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sort &amp; Filter</span>
            </button>

            {/* Sort & Filter Sheet / Popover */}
            {sheetOpen && (
              <div
                ref={sheetDialogRef}
                role="dialog"
                aria-modal="true"
                aria-label="Sort and filter options"
                tabIndex={-1}
                className="fixed inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto overscroll-contain sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-13 z-40 sm:w-[360px] rounded-t-2xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] shadow-2xl p-5 space-y-5 focus:outline-none"
              >
                <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <span className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Sort &amp; Filter
                  </span>
                  <div className="flex items-center gap-2">
                    {hasSheetFilters && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeFilters({
                            sortBy: 'newest',
                            deviceType: 'all',
                            orientation: 'all',
                          })
                        }
                        className="min-h-[36px] px-2.5 text-xs font-medium rounded-lg bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                      >
                        Reset
                      </button>
                    )}
                    <button
                      ref={sheetCloseBtnRef}
                      type="button"
                      onClick={() => setSheetOpen(false)}
                      aria-label="Close sort and filter"
                      className="w-9 h-9 rounded-lg flex items-center justify-center bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Sort by
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {SORT_ITEMS.map(({ value, label, icon: Icon }) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => onChangeFilters({ sortBy: value })}
                        className={segBtn(filters.sortBy === value)}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Shot on
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { value: 'all', label: 'All', icon: null },
                        { value: 'camera', label: 'Camera', icon: Camera },
                        { value: 'phone', label: 'Phone', icon: Smartphone },
                      ] as { value: 'all' | DeviceType; label: string; icon: typeof Camera | null }[]
                    ).map(({ value, label, icon: Icon }) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => onChangeFilters({ deviceType: value })}
                        className={segBtn(filters.deviceType === value)}
                      >
                        {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Screen Ratio
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeFilters({ orientation: 'all' })}
                      className={segBtn(filters.orientation === 'all')}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeFilters({ orientation: 'portrait' })}
                      className={segBtn(filters.orientation === 'portrait')}
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Phone</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeFilters({ orientation: 'landscape' })}
                      className={segBtn(filters.orientation === 'landscape')}
                    >
                      <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Desktop</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="w-full h-11 text-sm font-semibold rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-[#111114]"
                >
                  Show {resultCount} {resultCount === 1 ? 'wallpaper' : 'wallpapers'}
                </button>
              </div>
            )}
          </div>

          {/* Only Tag Chip Row + Result Summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-0.5">
            {popularTags.length > 0 ? (
              <div
                role="group"
                aria-label="Filter by tag"
                className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 max-w-full"
              >
                <a
                  href="/"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                      onChangeFilters({ selectedTag: null });
                    }
                  }}
                  aria-current={filters.selectedTag === null ? 'page' : undefined}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                    filters.selectedTag === null
                      ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-zinc-100'
                  }`}
                >
                  All tags
                </a>
                {popularTags.map(({ tag }) => {
                  const active = filters.selectedTag === tag;
                  return (
                    <a
                      key={tag}
                      href={`/tag/${encodeURIComponent(tag)}`}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          onChangeFilters({ selectedTag: active ? null : tag });
                        }
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                        active
                          ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-zinc-100'
                      }`}
                    >
                      {tag}
                    </a>
                  );
                })}
              </div>
            ) : (
              <div />
            )}

            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
              <span className="font-mono tabular-nums" data-testid="results-count">
                {resultCount} {resultCount === 1 ? 'wallpaper' : 'wallpapers'}
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {hasSheetFilters && (
            <div className="flex flex-wrap items-center gap-1.5">
              {filters.sortBy !== 'newest' && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ sortBy: 'newest' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                >
                  <span>
                    Sort: {filters.sortBy === 'popular' ? 'Most Favorited' : 'Most Downloaded'}
                  </span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {filters.deviceType !== 'all' && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ deviceType: 'all' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                >
                  <span>Shot on: {filters.deviceType === 'camera' ? 'Camera' : 'Phone'}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {filters.orientation !== 'all' && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ orientation: 'all' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                >
                  <span>Ratio: {filters.orientation === 'portrait' ? 'Phone' : 'Desktop'}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
