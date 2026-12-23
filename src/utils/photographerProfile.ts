import type { WallpaperItem } from '../types/wallpaper.js';
import { isWallpaperPubliclyEligible } from './wallpaperEligibility.js';

const PHOTOGRAPHER_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface PhotographerWallpaperRecord {
  id: string;
  uploaderUid: string;
  uploaderName?: string;
  uploaderPhotoUrl?: string;
  deviceModel?: string;
  downloadsCount: number;
  createdAtMs: number;
  visibility?: string;
  status?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  previewUrl?: string;
}

export interface PhotographerProfileSummary<T extends PhotographerWallpaperRecord = WallpaperItem> {
  uploaderUid: string;
  displayName: string;
  photoUrl: string;
  items: T[];
  uploadsCount: number;
  totalDownloads: number;
  gearSummary: string[];
  found: boolean;
}

/**
 * Validates whether a photographer UID matches the allowed route/ID format.
 */
export function isValidPhotographerUid(uploaderUid: unknown): uploaderUid is string {
  if (typeof uploaderUid !== 'string') return false;
  const trimmed = uploaderUid.trim();
  return PHOTOGRAPHER_UID_REGEX.test(trimmed);
}

/**
 * Builds the canonical shareable path for a photographer profile.
 * Falls back to '/' if the UID is empty or invalid.
 */
export function buildPhotographerProfilePath(uploaderUid: string): string {
  if (!isValidPhotographerUid(uploaderUid)) {
    return '/';
  }
  const normalized = uploaderUid.trim();
  return `/photographer/${encodeURIComponent(normalized)}`;
}

/**
 * Parses `/photographer/:uid` from a pathname, returning the validated UID or null.
 */
export function parsePhotographerRouteUid(pathname: string): string | null {
  if (typeof pathname !== 'string') return null;
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const match = cleanPath.match(/^\/photographer\/([^/]+)$/);
  if (!match) return null;

  let decoded = match[1];
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return null;
  }

  const trimmed = decoded.trim();
  if (!PHOTOGRAPHER_UID_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Checks whether a wallpaper is publicly eligible for profile display and stats.
 */
export function isPubliclyEligibleWallpaper(
  wallpaper: PhotographerWallpaperRecord | null | undefined,
): boolean {
  return isWallpaperPubliclyEligible(wallpaper);
}

/**
 * Summarizes a photographer's public profile strictly by `uploaderUid`,
 * excluding private, processing, failed, or image-less records.
 */
export function summarizePhotographerProfile<T extends PhotographerWallpaperRecord = WallpaperItem>(
  wallpapers: readonly T[],
  uploaderUid: string,
): PhotographerProfileSummary<T> {
  if (!isValidPhotographerUid(uploaderUid) || !Array.isArray(wallpapers)) {
    return {
      uploaderUid: '',
      displayName: '',
      photoUrl: '',
      items: [],
      uploadsCount: 0,
      totalDownloads: 0,
      gearSummary: [],
      found: false,
    };
  }

  const normalizedUid = uploaderUid.trim();
  const eligibleItems = wallpapers
    .filter((item) => {
      if (!isPubliclyEligibleWallpaper(item)) return false;
      const itemUid = typeof item.uploaderUid === 'string' ? item.uploaderUid.trim() : '';
      return itemUid === normalizedUid;
    })
    .sort((a, b) => {
      const aTime = Number.isFinite(a.createdAtMs) ? a.createdAtMs : 0;
      const bTime = Number.isFinite(b.createdAtMs) ? b.createdAtMs : 0;
      if (bTime !== aTime) return bTime - aTime;
      return String(a.id ?? '').localeCompare(String(b.id ?? ''));
    });

  if (eligibleItems.length === 0) {
    return {
      uploaderUid: normalizedUid,
      displayName: '',
      photoUrl: '',
      items: [],
      uploadsCount: 0,
      totalDownloads: 0,
      gearSummary: [],
      found: false,
    };
  }

  let displayName = '';
  let photoUrl = '';
  let totalDownloads = 0;
  const gearSet = new Set<string>();

  for (const item of eligibleItems) {
    if (!displayName && typeof item.uploaderName === 'string' && item.uploaderName.trim()) {
      displayName = item.uploaderName.trim();
    }
    if (!photoUrl && typeof item.uploaderPhotoUrl === 'string' && item.uploaderPhotoUrl.trim()) {
      photoUrl = item.uploaderPhotoUrl.trim();
    }
    if (Number.isFinite(item.downloadsCount) && item.downloadsCount > 0) {
      totalDownloads += item.downloadsCount;
    }
    if (typeof item.deviceModel === 'string') {
      const trimmedModel = item.deviceModel.trim();
      if (trimmedModel) {
        gearSet.add(trimmedModel);
      }
    }
  }

  const gearSummary = Array.from(gearSet).sort((a, b) => a.localeCompare(b));

  return {
    uploaderUid: normalizedUid,
    displayName: displayName || 'Photographer',
    photoUrl,
    items: eligibleItems,
    uploadsCount: eligibleItems.length,
    totalDownloads,
    gearSummary,
    found: true,
  };
}
