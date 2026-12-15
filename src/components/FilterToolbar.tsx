import { Camera, ChevronDown, Monitor, Search, Smartphone, X } from 'lucide-react';
import type {
  DeviceType,
  GalleryTab,
  SortOption,
  WallpaperFilterState,
} from '../types/wallpaper';

interface FilterToolbarProps {
  filters: WallpaperFilterState;
  popularTags: { tag: string; count: number }[];
  resultCount: number;
  favoritesCount: number;
  isSignedIn: boolean;
  onChangeFilters: (patch: Partial<WallpaperFilterState>) => void;
  onClearFilters: () => void;
}

export function FilterToolbar({
  filters,
  popularTags,
  resultCount,
  favoritesCount,
  isSignedIn,
  onChangeFilters,
  onClearFilters,
}: FilterToolbarProps) {
  const hasActiveFilters =
    filters.searchQuery.trim().length > 0 ||
    filters.deviceType !== 'all' ||
    filters.orientation !== 'all' ||
    filters.selectedTag !== null;

  const segBtn = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
      active
        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs'
        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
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
            { id: 'favorites', label: `Favorites${favoritesCount > 0 ? ` (${favoritesCount})` : ''}` },
            ...(isSignedIn ? [{ id: 'uploads', label: 'My Uploads' }] : []),
          ] as { id: GalleryTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeFilters({ tab: tab.id })}
            className={`${segBtn(filters.tab === tab.id)} flex-1 justify-center`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main controls row */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 sm:gap-3">
        {/* Search input */}
        <div className="relative flex-1 min-w-0">
          <label htmlFor="wallpaper-search" className="sr-only">
            Search wallpapers by title, photographer, device, or tag
          </label>
          <Search
            className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="wallpaper-search"
            type="search"
            value={filters.searchQuery}
            onChange={(e) => onChangeFilters({ searchQuery: e.target.value })}
            placeholder="Search by title, photographer, camera, phone, or tag..."
            className="w-full h-10 pl-10 pr-9 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:focus:ring-blue-400/30 focus:border-blue-600 dark:focus:border-blue-400 transition-colors"
          />
          {filters.searchQuery && (
            <button
              type="button"
              onClick={() => onChangeFilters({ searchQuery: '' })}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Device & Orientation segmented filters + Sort */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {/* Device type filter */}
          <div
            role="group"
            aria-label="Filter by capture device"
            className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800/80"
          >
            {(
              [
                { value: 'all', label: 'All Gear' },
                { value: 'camera', label: 'Camera', icon: Camera },
                { value: 'phone', label: 'Phone', icon: Smartphone },
              ] as { value: 'all' | DeviceType; label: string; icon?: typeof Camera }[]
            ).map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => onChangeFilters({ deviceType: value })}
                aria-pressed={filters.deviceType === value}
                className={segBtn(filters.deviceType === value)}
              >
                {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Orientation filter */}
          <div
            role="group"
            aria-label="Filter by orientation"
            className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800/80"
          >
            <button
              type="button"
              onClick={() => onChangeFilters({ orientation: 'all' })}
              aria-pressed={filters.orientation === 'all'}
              className={segBtn(filters.orientation === 'all')}
            >
              All Ratios
            </button>
            <button
              type="button"
              onClick={() => onChangeFilters({ orientation: 'landscape' })}
              aria-pressed={filters.orientation === 'landscape'}
              className={segBtn(filters.orientation === 'landscape')}
            >
              <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Landscape</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeFilters({ orientation: 'portrait' })}
              aria-pressed={filters.orientation === 'portrait'}
              className={segBtn(filters.orientation === 'portrait')}
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Portrait</span>
            </button>
          </div>

          {/* Custom-styled Sort select */}
          <div className="relative shrink-0">
            <label htmlFor="wallpaper-sort" className="sr-only">
              Sort wallpapers
            </label>
            <select
              id="wallpaper-sort"
              value={filters.sortBy}
              onChange={(e) => onChangeFilters({ sortBy: e.target.value as SortOption })}
              className="appearance-none h-10 pl-3.5 pr-9 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:focus:ring-blue-400/30 cursor-pointer"
            >
              <option value="newest">Newest</option>
              <option value="popular">Most Favorited</option>
              <option value="downloads">Most Downloaded</option>
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Interactive Tag Filter Bar + Result Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-0.5">
        {popularTags.length > 0 ? (
          <div
            role="group"
            aria-label="Filter by tag"
            className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 max-w-full"
          >
            <button
              type="button"
              onClick={() => onChangeFilters({ selectedTag: null })}
              aria-pressed={filters.selectedTag === null}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                filters.selectedTag === null
                  ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-zinc-100'
              }`}
            >
              All tags
            </button>
            {popularTags.map(({ tag }) => {
              const active = filters.selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    onChangeFilters({ selectedTag: active ? null : tag })
                  }
                  aria-pressed={active}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                    active
                      ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-zinc-100'
                  }`}
                >
                  {tag}
                </button>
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
    </section>
  );
}
