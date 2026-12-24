import type { WallpaperItem } from '../types/wallpaper';

export const PUBLIC_ARCHIVE_PAGE_SIZE = 80;

export interface ArchivePageResult<TCursor = unknown> {
  items: WallpaperItem[];
  rawCount: number;
  cursor: TCursor | null;
  hasMore: boolean;
}

export interface ArchivePaginationState<TCursor = unknown> {
  items: WallpaperItem[];
  loadedIds: ReadonlySet<string>;
  cursor: TCursor | null;
  hasMore: boolean;
  pagesLoaded: number;
}

export function compareWallpapersNewestFirst(a: WallpaperItem, b: WallpaperItem): number {
  const diff = b.createdAtMs - a.createdAtMs;
  if (diff !== 0) return diff;
  return a.id.localeCompare(b.id);
}

export function dedupeAndSortWallpapers(items: readonly WallpaperItem[]): WallpaperItem[] {
  const byId = new Map<string, WallpaperItem>();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(compareWallpapersNewestFirst);
}

export function hasMoreArchiveFromRawCount(
  rawCount: number,
  pageSize = PUBLIC_ARCHIVE_PAGE_SIZE,
): boolean {
  if (!Number.isFinite(rawCount) || !Number.isFinite(pageSize) || pageSize <= 0) {
    return false;
  }
  return Math.floor(rawCount) >= Math.floor(pageSize);
}

export function applyInitialArchivePage<TCursor>(
  page: ArchivePageResult<TCursor>,
): ArchivePaginationState<TCursor> {
  const sorted = dedupeAndSortWallpapers(page.items);
  return {
    items: sorted,
    loadedIds: new Set(sorted.map((w) => w.id)),
    cursor: page.hasMore ? page.cursor : null,
    hasMore: page.hasMore,
    pagesLoaded: 1,
  };
}

export function appendArchivePage<TCursor>(
  state: ArchivePaginationState<TCursor>,
  nextPage: ArchivePageResult<TCursor>,
): ArchivePaginationState<TCursor> {
  const merged = dedupeAndSortWallpapers([...state.items, ...nextPage.items]);
  return {
    items: merged,
    loadedIds: new Set(merged.map((w) => w.id)),
    cursor: nextPage.hasMore ? nextPage.cursor : null,
    hasMore: nextPage.hasMore,
    pagesLoaded: state.pagesLoaded + 1,
  };
}

export function formatArchiveResultsCount(params: {
  resultCount: number;
  loadedArchiveCount: number;
  hasMoreArchive: boolean;
  isFiltered: boolean;
}): string {
  const safeResult = Math.max(0, Math.floor(params.resultCount));
  const safeLoaded = Math.max(safeResult, Math.floor(params.loadedArchiveCount));

  if (!params.hasMoreArchive) {
    return `${safeResult} ${safeResult === 1 ? 'wallpaper' : 'wallpapers'}`;
  }

  if (params.isFiltered) {
    return `${safeResult} matching (${safeLoaded}+ loaded)`;
  }

  return `${safeLoaded}+ wallpapers`;
}
