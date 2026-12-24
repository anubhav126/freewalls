import type { WallpaperItem } from '../types/wallpaper';

export const PUBLIC_ARCHIVE_PAGE_SIZE = 80;

export interface ArchivePageResult<TCursor = unknown> {
  items: WallpaperItem[];
  rawCount: number;
  cursor: TCursor | null;
  hasMore: boolean;
  fromCache: boolean;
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
  options: {
    previousItems?: readonly WallpaperItem[];
    ssrSeedItems?: readonly WallpaperItem[];
  } = {},
): ArchivePaginationState<TCursor> {
  const previousItems = options.previousItems ?? [];
  const ssrSeedItems = options.ssrSeedItems ?? [];

  if (page.fromCache) {
    const merged = dedupeAndSortWallpapers([...previousItems, ...page.items]);
    return {
      items: merged,
      loadedIds: new Set(merged.map((w) => w.id)),
      cursor: page.cursor,
      hasMore: page.hasMore,
      pagesLoaded: page.items.length > 0 ? 1 : 0,
    };
  }

  // Authoritative page 1:
  // - If the catalog fits in <= 1 page (!page.hasMore), the live snapshot is exhaustive,
  //   so deleted/unpublished stale items from local cache are removed cleanly.
  // - If page.hasMore is true, preserve fresh authoritative SSR seed items (#__FW_DATA__)
  //   that might sort past page 1's document-ID cursor, overridden by live page 1 copies.
  const combined = page.hasMore
    ? [...ssrSeedItems, ...page.items]
    : [...page.items];
  const sorted = dedupeAndSortWallpapers(combined);

  return {
    items: sorted,
    loadedIds: new Set(sorted.map((w) => w.id)),
    cursor: page.cursor,
    hasMore: page.hasMore,
    pagesLoaded: 1,
  };
}

export function appendArchivePage<TCursor>(
  state: ArchivePaginationState<TCursor>,
  nextPage: ArchivePageResult<TCursor>,
): ArchivePaginationState<TCursor> {
  const merged = dedupeAndSortWallpapers([...state.items, ...nextPage.items]);
  const nextCursor = nextPage.hasMore ? nextPage.cursor : null;

  return {
    items: merged,
    loadedIds: new Set(merged.map((w) => w.id)),
    cursor: nextCursor,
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
  const { resultCount, loadedArchiveCount, hasMoreArchive, isFiltered } = params;
  const safeResult = Math.max(0, Math.floor(resultCount));
  const safeLoaded = Math.max(safeResult, Math.floor(loadedArchiveCount));

  if (!hasMoreArchive) {
    return `${safeResult} ${safeResult === 1 ? 'wallpaper' : 'wallpapers'}`;
  }

  if (isFiltered) {
    return `${safeResult} matching (${safeLoaded}+ loaded)`;
  }

  return `${safeLoaded}+ wallpapers`;
}
