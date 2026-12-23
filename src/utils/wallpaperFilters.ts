import type {
  Orientation,
  WallpaperFilterState,
  WallpaperItem,
} from '../types/wallpaper.js';
import { isWallpaperPubliclyEligible } from './wallpaperEligibility.js';
import { matchesColorToneFilter } from './paletteExtraction.js';

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

export function parseTagInput(raw: string, existingTags: string[] = [], maxTags = 8): string[] {
  const parts = raw.split(/[,\n]+/);
  const result = [...existingTags];
  const seen = new Set(result);

  for (const part of parts) {
    const normalized = normalizeTag(part);
    if (!normalized || seen.has(normalized)) continue;
    if (result.length >= maxTags) break;
    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}

export function deriveOrientation(width: number, height: number): Orientation {
  if (width <= 0 || height <= 0) return 'landscape';
  const ratio = width / height;
  if (ratio > 1.08) return 'landscape';
  if (ratio < 0.92) return 'portrait';
  return 'square';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getResolutionTier(width: number, height: number): string {
  const longEdge = Math.max(width, height);
  if (longEdge >= 5000) return '5K+';
  if (longEdge >= 3600) return '4K';
  if (longEdge >= 2400) return 'QHD';
  if (longEdge >= 1600) return 'Full HD';
  return 'HD';
}

export function formatResolution(width: number, height: number): string {
  if (width <= 0 || height <= 0) return 'Original';
  return `${width} × ${height}`;
}

export function buildDownloadFilename(title: string, deviceModel: string, imageUrl: string): string {
  const slugify = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  const withoutQuery = imageUrl.split('?')[0];
  let decodedPath = withoutQuery;
  try {
    decodedPath = decodeURIComponent(withoutQuery);
  } catch {
    decodedPath = withoutQuery;
  }

  const extMatch = decodedPath.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const titlePart = slugify(title).slice(0, 40) || 'wallpaper';
  const devicePart = slugify(deviceModel).slice(0, 24);
  const combined = devicePart ? `${titlePart}-${devicePart}` : titlePart;
  return `${combined}.${ext}`;
}

export function buildDownloadUrl(wallpaper: WallpaperItem): string {
  const filename = buildDownloadFilename(
    wallpaper.title,
    wallpaper.deviceModel,
    wallpaper.imageUrl,
  );
  const encodedName = encodeURIComponent(filename);

  if (wallpaper.imageUrl.startsWith('/api/uploads/')) {
    return `${wallpaper.imageUrl}?download=1&name=${encodedName}`;
  }

  return wallpaper.imageUrl;
}

export function extractPopularTags(wallpapers: WallpaperItem[], maxCount = 12): { tag: string; count: number }[] {
  const counts = new Map<string, number>();

  for (const item of wallpapers) {
    for (const rawTag of item.tags) {
      const tag = normalizeTag(rawTag);
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.tag.localeCompare(b.tag)))
    .slice(0, maxCount);
}

export function filterWallpapers(
  wallpapers: WallpaperItem[],
  state: WallpaperFilterState,
  favoriteIds: ReadonlySet<string>,
  currentUid: string | null,
): WallpaperItem[] {
  const query = state.searchQuery.trim().toLowerCase();
  const queryTokens = query ? query.split(/\s+/).filter(Boolean) : [];

  const filtered = wallpapers.filter((item) => {
    if (state.tab !== 'uploads' && !isWallpaperPubliclyEligible(item)) {
      return false;
    }

    if (state.tab === 'favorites' && !favoriteIds.has(item.id)) {
      return false;
    }

    if (state.tab === 'uploads') {
      if (!currentUid || item.uploaderUid !== currentUid) {
        return false;
      }
    }

    if (state.deviceType !== 'all' && item.deviceType !== state.deviceType) {
      return false;
    }

    if (state.orientation !== 'all') {
      const hasDims = item.width > 0 && item.height > 0;
      if (state.orientation === 'portrait') {
        const isPhoneAspect = hasDims ? item.height > item.width : item.orientation === 'portrait';
        if (!isPhoneAspect) return false;
      } else if (state.orientation === 'landscape') {
        const isDesktopAspect = hasDims ? item.width > item.height : item.orientation === 'landscape';
        if (!isDesktopAspect) return false;
      }
    }

    if (state.selectedTag) {
      const normalizedSelected = normalizeTag(state.selectedTag);
      const hasTag = item.tags.some((t) => normalizeTag(t) === normalizedSelected);
      if (!hasTag) return false;
    }

    if (state.colorTone && state.colorTone !== 'all') {
      if (!matchesColorToneFilter(item, state.colorTone)) {
        return false;
      }
    }

    if (queryTokens.length > 0) {
      const haystack = [
        item.title,
        item.description,
        item.uploaderName,
        item.deviceModel,
        item.deviceType,
        item.captureSettings,
        ...item.tags,
      ]
        .join(' ')
        .toLowerCase();

      for (const token of queryTokens) {
        if (!haystack.includes(token)) return false;
      }
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (state.sortBy === 'popular') {
      if (b.favoritesCount !== a.favoritesCount) return b.favoritesCount - a.favoritesCount;
      return b.createdAtMs - a.createdAtMs;
    }
    if (state.sortBy === 'downloads') {
      if (b.downloadsCount !== a.downloadsCount) return b.downloadsCount - a.downloadsCount;
      return b.createdAtMs - a.createdAtMs;
    }
    return b.createdAtMs - a.createdAtMs;
  });

  return sorted;
}
