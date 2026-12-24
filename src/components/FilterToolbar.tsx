import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Camera,
  ChevronRight,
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
import { formatArchiveResultsCount } from '../utils/archivePagination';
import type { GuestFavoritesSyncStatus } from '../utils/guestFavoritesSync';
import { ColorToneFilter } from './ColorToneFilter';

interface FilterToolbarProps {
  filters: WallpaperFilterState;
  popularTags: { tag: string; count: number }[];
  resultCount: number;
  favoritesCount: number;
  hasMoreArchive?: boolean;
  loadedArchiveCount?: number;
  favoritesSyncStatus?: GuestFavoritesSyncStatus;
  pendingGuestFavoritesCount?: number;
  favoritesSyncMessage?: string | null;
  myUploads?: WallpaperItem[];
  isSignedIn: boolean;
  defaultSheetOpen?: boolean;
  onChangeFilters: (patch: Partial<WallpaperFilterState>) => void;
  onClearFilters: () => void;
  onOpenUpload?: () => void;
  onSignIn?: () => void;
  onRetryFavoritesSync?: () => void;
  onClearGuestFavorites?: () => void;
}

export interface RadioOption<T extends string> {
  value: T;
  label: string;
}

export const SORT_OPTIONS: readonly (RadioOption<SortOption> & { icon: typeof Clock })[] = [
  { value: 'newest', label: 'Newest', icon: Clock },
  { value: 'popular', label: 'Most Favorited', icon: Heart },
  { value: 'downloads', label: 'Most Downloaded', icon: ArrowDown },
];

export const CAPTURED_WITH_OPTIONS: readonly (RadioOption<'all' | DeviceType> & {
  icon: typeof Camera | null;
})[] = [
  { value: 'all', label: 'All', icon: null },
  { value: 'camera', label: 'Camera', icon: Camera },
  { value: 'phone', label: 'Phone', icon: Smartphone },
];

export const ORIENTATION_OPTIONS: readonly (RadioOption<'all' | 'portrait' | 'landscape'> & {
  icon: typeof Smartphone | null;
})[] = [
  { value: 'all', label: 'All', icon: null },
  { value: 'portrait', label: 'Portrait', icon: Smartphone },
  { value: 'landscape', label: 'Landscape', icon: Monitor },
];

export const RESET_SHEET_FILTERS: Pick<
  WallpaperFilterState,
  'sortBy' | 'deviceType' | 'orientation'
> = {
  sortBy: 'newest',
  deviceType: 'all',
  orientation: 'all',
};

/**
 * Clears the search query while preserving all other filters, and restores focus to the search input.
 */
export function clearSearchQueryAndFocus(
  onChangeFilters: (patch: Partial<WallpaperFilterState>) => void,
  input: { focus: () => void } | null | undefined
): void {
  onChangeFilters({ searchQuery: '' });
  input?.focus();
}

export interface RadioKeyEventLike {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

/**
 * Resolves the next option index and value for WAI-ARIA radiogroup arrow-key navigation.
 * Returns null when the key is not an arrow navigation key, has modifier keys, or options are empty.
 */
export function resolveRadioGroupNavigation<T extends string>(
  options: readonly RadioOption<T>[],
  currentValue: T,
  event: RadioKeyEventLike
): { nextIndex: number; nextValue: T } | null {
  if (options.length === 0) return null;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }

  let delta = 0;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    delta = 1;
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    delta = -1;
  } else {
    return null;
  }

  const currentIndex = options.findIndex((opt) => opt.value === currentValue);
  const baseIndex = currentIndex === -1 ? 0 : currentIndex;
  const nextIndex = (baseIndex + delta + options.length) % options.length;
  return {
    nextIndex,
    nextValue: options[nextIndex].value,
  };
}

export function getSheetFilterChipLabels(
  filters: Pick<WallpaperFilterState, 'sortBy' | 'deviceType' | 'orientation'>
): { sort?: string; deviceType?: string; orientation?: string } {
  return {
    sort:
      filters.sortBy === 'newest'
        ? undefined
        : `Sort: ${filters.sortBy === 'popular' ? 'Most Favorited' : 'Most Downloaded'}`,
    deviceType:
      filters.deviceType === 'all'
        ? undefined
        : `Captured with: ${filters.deviceType === 'camera' ? 'Camera' : 'Phone'}`,
    orientation:
      filters.orientation === 'all'
        ? undefined
        : `Orientation: ${filters.orientation === 'portrait' ? 'Portrait' : 'Landscape'}`,
  };
}

export interface TagScrollState {
  canScrollRight: boolean;
  hasOverflow: boolean;
}

const TAG_SCROLL_TOLERANCE_PX = 2;

/**
 * Computes whether a horizontal tag strip overflows and can scroll further right,
 * using a 2px tolerance for subpixel layout rounding.
 */
export function computeTagScrollState(
  el: { scrollWidth: number; clientWidth: number; scrollLeft: number } | null | undefined
): TagScrollState {
  if (!el) {
    return { canScrollRight: false, hasOverflow: false };
  }
  const { scrollWidth, clientWidth, scrollLeft } = el;
  if (
    !Number.isFinite(scrollWidth) ||
    !Number.isFinite(clientWidth) ||
    scrollWidth <= 0 ||
    clientWidth <= 0
  ) {
    return { canScrollRight: false, hasOverflow: false };
  }
  const safeScrollLeft = Number.isFinite(scrollLeft) ? Math.max(0, scrollLeft) : 0;
  const hasOverflow = scrollWidth - clientWidth > TAG_SCROLL_TOLERANCE_PX;
  const canScrollRight =
    hasOverflow && scrollWidth - (safeScrollLeft + clientWidth) > TAG_SCROLL_TOLERANCE_PX;
  return { canScrollRight, hasOverflow };
}

const segBtnClass = (active: boolean) =>
  `inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
    active
      ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
  }`;

interface FilterRadioGroupProps<T extends string> {
  labelId: string;
  label: string;
  options: readonly (RadioOption<T> & { icon: typeof Clock | null })[];
  value: T;
  layout: 'wrap' | 'grid-3';
  onSelect: (value: T) => void;
}

function FilterRadioGroup<T extends string>({
  labelId,
  label,
  options,
  value,
  layout,
  onSelect,
}: FilterRadioGroupProps<T>) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const hasMatch = options.some((opt) => opt.value === value);

  return (
    <div className="space-y-2">
      <h3
        id={labelId}
        className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400"
      >
        {label}
      </h3>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-labelledby={labelId}
        className={layout === 'wrap' ? 'flex flex-wrap gap-2' : 'grid grid-cols-3 gap-2'}
      >
        {options.map((opt, index) => {
          const selected = value === opt.value;
          const tabIndex = selected || (!hasMatch && index === 0) ? 0 : -1;
          const Icon = opt.icon;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={tabIndex}
              onClick={() => onSelect(opt.value)}
              onKeyDown={(e) => {
                const nav = resolveRadioGroupNavigation(options, value, e);
                if (!nav) return;
                e.preventDefault();
                onSelect(nav.nextValue);
                const radios = groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]');
                radios?.[nav.nextIndex]?.focus();
              }}
              className={segBtnClass(selected)}
            >
              {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FilterToolbar({
  filters,
  popularTags,
  resultCount,
  favoritesCount,
  hasMoreArchive = false,
  loadedArchiveCount,
  favoritesSyncStatus,
  pendingGuestFavoritesCount = 0,
  favoritesSyncMessage = null,
  myUploads = [],
  isSignedIn,
  defaultSheetOpen = false,
  onChangeFilters,
  onClearFilters,
  onOpenUpload,
  onSignIn,
  onRetryFavoritesSync,
  onClearGuestFavorites,
}: FilterToolbarProps) {
  const [sheetOpen, setSheetOpen] = useState(defaultSheetOpen);
  const groupIdPrefix = useId();
  const sheetDialogRef = useRef<HTMLDivElement | null>(null);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sheetCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tagScrollRef = useRef<HTMLDivElement | null>(null);
  const [tagScrollState, setTagScrollState] = useState<TagScrollState>({
    canScrollRight: false,
    hasOverflow: false,
  });

  const updateTagScrollState = useCallback(() => {
    const next = computeTagScrollState(tagScrollRef.current);
    setTagScrollState((prev) =>
      prev.canScrollRight === next.canScrollRight && prev.hasOverflow === next.hasOverflow
        ? prev
        : next
    );
  }, []);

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
      totalLikes +=
        Number.isFinite(item.favoritesCount) && item.favoritesCount > 0
          ? Math.floor(item.favoritesCount)
          : 0;
      totalDownloads +=
        Number.isFinite(item.downloadsCount) && item.downloadsCount > 0
          ? Math.floor(item.downloadsCount)
          : 0;
      totalBytes +=
        Number.isFinite(item.fileSizeBytes) && item.fileSizeBytes > 0
          ? item.fileSizeBytes
          : 0;
      const model = item.deviceModel?.trim();
      if (model) {
        gearCounts.set(model, (gearCounts.get(model) ?? 0) + 1);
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

  const uploadsSummary = useMemo(() => {
    if (myUploads.length === 0) return null;
    const parts = [
      `${creatorStats.publishedCount.toLocaleString('en-US')} published`,
      `${creatorStats.totalLikes.toLocaleString('en-US')} ${creatorStats.totalLikes === 1 ? 'favorite' : 'favorites'}`,
      `${creatorStats.totalDownloads.toLocaleString('en-US')} ${creatorStats.totalDownloads === 1 ? 'download' : 'downloads'}`,
    ];
    if (creatorStats.topGear) {
      parts.push(creatorStats.topGear);
    }
    if (creatorStats.totalBytes > 0) {
      parts.push(`${formatFileSize(creatorStats.totalBytes)} shared`);
    }
    return parts.join(' · ');
  }, [creatorStats, myUploads.length]);

  const showFilterControls =
    filters.tab !== 'favorites' || favoritesCount > 0;

  useEffect(() => {
    if (!showFilterControls) {
      setTagScrollState((prev) =>
        prev.canScrollRight || prev.hasOverflow
          ? { canScrollRight: false, hasOverflow: false }
          : prev
      );
      return;
    }

    updateTagScrollState();
    window.addEventListener('resize', updateTagScrollState);

    const el = tagScrollRef.current;
    let resizeObserver: ResizeObserver | undefined;
    if (el && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateTagScrollState();
      });
      resizeObserver.observe(el);
    }

    return () => {
      window.removeEventListener('resize', updateTagScrollState);
      resizeObserver?.disconnect();
    };
  }, [updateTagScrollState, popularTags, showFilterControls]);

  const hasSheetFilters =
    filters.sortBy !== 'newest' ||
    filters.deviceType !== 'all' ||
    filters.orientation !== 'all';

  const hasActiveFilters =
    filters.searchQuery.trim().length > 0 ||
    filters.selectedTag !== null ||
    Boolean(filters.colorTone && filters.colorTone !== 'all') ||
    hasSheetFilters;

  const showSummaryResetAll =
    hasActiveFilters && (resultCount > 0 || filters.tab !== 'explore');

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

  const sheetChipLabels = getSheetFilterChipLabels(filters);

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

      {/* Section Title & Sync Policy for Favorites */}
      {filters.tab === 'favorites' && (
        <div className="space-y-2.5 pt-1">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              Favorites
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {favoritesCount} {favoritesCount === 1 ? 'wallpaper' : 'wallpapers'}
            </span>
          </div>

          <div
            data-testid="favorites-sync-banner"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-3.5 py-2.5 text-xs"
          >
            <div className="space-y-0.5 text-zinc-600 dark:text-zinc-400">
              {!isSignedIn ? (
                <>
                  <p className="font-medium text-zinc-900 dark:text-zinc-100">
                    Saved on this device
                  </p>
                  <p>
                    Sign in with Google anytime to merge and sync your local favorites across devices.
                  </p>
                </>
              ) : favoritesSyncStatus === 'syncing' || favoritesSyncStatus === 'loading' ? (
                <p role="status" className="font-medium text-zinc-800 dark:text-zinc-200">
                  Syncing favorites with your account…
                </p>
              ) : (favoritesSyncStatus === 'offline' || favoritesSyncStatus === 'partial-error') &&
                pendingGuestFavoritesCount > 0 ? (
                <>
                  <p role="status" className="font-medium text-amber-700 dark:text-amber-300">
                    {favoritesSyncMessage ||
                      `${pendingGuestFavoritesCount} local favorites saved on this device waiting to sync.`}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-zinc-900 dark:text-zinc-100">
                    Synced to your account
                  </p>
                  {favoritesSyncMessage && <p role="status">{favoritesSyncMessage}</p>}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isSignedIn && onSignIn && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="min-h-9 px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                >
                  Sign in to sync
                </button>
              )}
              {!isSignedIn && favoritesCount > 0 && onClearGuestFavorites && (
                <button
                  type="button"
                  onClick={onClearGuestFavorites}
                  className="min-h-9 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                >
                  Clear local
                </button>
              )}
              {isSignedIn && pendingGuestFavoritesCount > 0 && onRetryFavoritesSync && (
                <button
                  type="button"
                  onClick={onRetryFavoritesSync}
                  className="min-h-9 px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                >
                  Retry sync
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {filters.tab === 'uploads' && (
        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              My Uploads
            </h2>
            {uploadsSummary && (
              <p
                data-testid="my-uploads-summary"
                className="mt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400 leading-relaxed"
              >
                {uploadsSummary}
              </p>
            )}
          </div>

          {onOpenUpload && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload</span>
            </button>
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
                placeholder="Search wallpapers…"
                className="w-full h-11 pl-10 pr-12 text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:focus:ring-blue-400/30 focus:border-blue-600 dark:focus:border-blue-400 transition-colors [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden [&::-ms-clear]:hidden"
              />
              {filters.searchQuery ? (
                <button
                  type="button"
                  onClick={() => clearSearchQueryAndFocus(onChangeFilters, searchInputRef.current)}
                  aria-label="Clear search query"
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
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
                className="fixed inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto overscroll-contain sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-13 z-40 sm:w-[440px] sm:max-w-[calc(100vw-2rem)] rounded-t-2xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] shadow-2xl p-5 space-y-5 focus:outline-none"
              >
                <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <span className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Sort &amp; Filter
                  </span>
                  <div className="flex items-center gap-2">
                    {hasSheetFilters && (
                      <button
                        type="button"
                        onClick={() => onChangeFilters(RESET_SHEET_FILTERS)}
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

                <FilterRadioGroup
                  labelId={`${groupIdPrefix}-sort-by`}
                  label="Sort by"
                  options={SORT_OPTIONS}
                  value={filters.sortBy}
                  layout="wrap"
                  onSelect={(sortBy) => onChangeFilters({ sortBy })}
                />

                <FilterRadioGroup
                  labelId={`${groupIdPrefix}-captured-with`}
                  label="Captured with"
                  options={CAPTURED_WITH_OPTIONS}
                  value={filters.deviceType}
                  layout="grid-3"
                  onSelect={(deviceType) => onChangeFilters({ deviceType })}
                />

                <FilterRadioGroup
                  labelId={`${groupIdPrefix}-orientation`}
                  label="Orientation"
                  options={ORIENTATION_OPTIONS}
                  value={filters.orientation}
                  layout="grid-3"
                  onSelect={(orientation) => onChangeFilters({ orientation })}
                />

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
              <div className="relative flex-1 min-w-0">
                <div
                  ref={tagScrollRef}
                  role="group"
                  aria-label="Filter by tag"
                  onScroll={updateTagScrollState}
                  className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 py-1 max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  <a
                    href="/"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        onChangeFilters({ selectedTag: null });
                      }
                    }}
                    onFocus={(e) =>
                      e.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
                    }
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
                          if (
                            !e.metaKey &&
                            !e.ctrlKey &&
                            !e.shiftKey &&
                            !e.altKey &&
                            e.button === 0
                          ) {
                            e.preventDefault();
                            onChangeFilters({ selectedTag: active ? null : tag });
                          }
                        }}
                        onFocus={(e) =>
                          e.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
                        }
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
                {tagScrollState.canScrollRight && (
                  <div className="pointer-events-none absolute inset-y-0 -right-4 sm:right-0 pr-3 sm:pr-0 flex items-center pl-8 bg-gradient-to-l from-[#FAFAFA] via-[#FAFAFA]/90 to-transparent dark:from-[#09090B] dark:via-[#09090B]/90">
                    <button
                      type="button"
                      onClick={() => {
                        tagScrollRef.current?.scrollBy?.({ left: 160, behavior: 'smooth' });
                      }}
                      aria-label="Scroll more tags"
                      className="pointer-events-auto inline-flex items-center justify-center w-7 h-7 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 shadow-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                    >
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div />
            )}

            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
              <span className="font-mono tabular-nums" data-testid="results-count">
                {filters.tab === 'explore' && hasMoreArchive
                  ? formatArchiveResultsCount({
                      resultCount,
                      loadedArchiveCount: loadedArchiveCount ?? resultCount,
                      hasMoreArchive,
                      isFiltered: hasActiveFilters,
                    })
                  : `${resultCount} ${resultCount === 1 ? 'wallpaper' : 'wallpapers'}`}
              </span>
              {showSummaryResetAll && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  aria-label="Reset all filters"
                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Reset all
                </button>
              )}
            </div>
          </div>

          {hasSheetFilters && (
            <div className="flex flex-wrap items-center gap-1.5">
              {sheetChipLabels.sort && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ sortBy: 'newest' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                >
                  <span>{sheetChipLabels.sort}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {sheetChipLabels.deviceType && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ deviceType: 'all' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                >
                  <span>{sheetChipLabels.deviceType}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {sheetChipLabels.orientation && (
                <button
                  type="button"
                  onClick={() => onChangeFilters({ orientation: 'all' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                >
                  <span>{sheetChipLabels.orientation}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {filters.tab === 'explore' && (
            <ColorToneFilter
              value={filters.colorTone ?? 'all'}
              onChange={(colorTone) => onChangeFilters({ colorTone })}
            />
          )}
        </>
      )}
    </section>
  );
}
