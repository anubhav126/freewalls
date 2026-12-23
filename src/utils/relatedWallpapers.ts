import { isValidPhotographerUid } from './photographerProfile.js';
import { isWallpaperPubliclyEligible } from './wallpaperEligibility.js';
import { normalizeTag } from './wallpaperFilters.js';

export interface RelatedWallpaperCandidate {
  id: string;
  uploaderUid: string;
  tags: readonly string[];
  visibility?: string | null;
  status?: string | null;
  imageUrl?: string | null;
  thumbnailUrl?: string | null;
  previewUrl?: string | null;
  favoritesCount?: number;
  createdAtMs?: number;
}

const DEFAULT_RELATED_LIMIT = 6;
const MAX_RELATED_LIMIT = 12;
const SHARED_TAG_WEIGHT = 10;
const SAME_PHOTOGRAPHER_WEIGHT = 5;

function toNormalizedTagSet(tags: unknown): Set<string> {
  const result = new Set<string>();
  if (!Array.isArray(tags)) return result;

  for (const rawTag of tags) {
    if (typeof rawTag !== 'string') continue;
    const normalized = normalizeTag(rawTag);
    if (normalized) {
      result.add(normalized);
    }
  }
  return result;
}

function toFiniteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function compareStringsAsc(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * Selects a bounded, deterministic list of publicly eligible related photographs
 * for the given wallpaper, independent of active gallery filters.
 */
export function selectRelatedWallpapers<T extends RelatedWallpaperCandidate>(
  allWallpapers: readonly T[],
  currentWallpaper: T | null | undefined,
  limit = DEFAULT_RELATED_LIMIT,
): T[] {
  if (!Array.isArray(allWallpapers) || allWallpapers.length === 0) {
    return [];
  }
  if (!currentWallpaper || typeof currentWallpaper !== 'object') {
    return [];
  }
  if (typeof limit !== 'number' || Number.isNaN(limit) || limit <= 0) {
    return [];
  }

  const clampedLimit = Math.min(MAX_RELATED_LIMIT, Math.floor(limit));
  if (clampedLimit <= 0) {
    return [];
  }

  const currentId = typeof currentWallpaper.id === 'string' ? currentWallpaper.id.trim() : '';
  if (!currentId) {
    return [];
  }

  const currentTags = toNormalizedTagSet(currentWallpaper.tags);
  const currentUploaderUid = isValidPhotographerUid(currentWallpaper.uploaderUid)
    ? currentWallpaper.uploaderUid.trim()
    : '';

  if (currentTags.size === 0 && !currentUploaderUid) {
    return [];
  }

  const seenIds = new Set<string>();
  const scored: Array<{
    item: T;
    score: number;
    favoritesCount: number;
    createdAtMs: number;
    id: string;
  }> = [];

  for (const candidate of allWallpapers) {
    if (!candidate || typeof candidate !== 'object') continue;
    if (!isWallpaperPubliclyEligible(candidate)) continue;

    const candidateId = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    if (!candidateId || candidateId === currentId || seenIds.has(candidateId)) {
      continue;
    }
    seenIds.add(candidateId);

    let sharedTagCount = 0;
    if (currentTags.size > 0) {
      const candidateTags = toNormalizedTagSet(candidate.tags);
      for (const tag of candidateTags) {
        if (currentTags.has(tag)) {
          sharedTagCount += 1;
        }
      }
    }

    const candidateUploaderUid = isValidPhotographerUid(candidate.uploaderUid)
      ? candidate.uploaderUid.trim()
      : '';
    const samePhotographerScore =
      currentUploaderUid !== '' && candidateUploaderUid === currentUploaderUid
        ? SAME_PHOTOGRAPHER_WEIGHT
        : 0;

    const score = sharedTagCount * SHARED_TAG_WEIGHT + samePhotographerScore;
    if (score <= 0) {
      continue;
    }

    scored.push({
      item: candidate,
      score,
      favoritesCount: toFiniteNumber(candidate.favoritesCount),
      createdAtMs: toFiniteNumber(candidate.createdAtMs),
      id: candidateId,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.favoritesCount !== a.favoritesCount) return b.favoritesCount - a.favoritesCount;
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return compareStringsAsc(a.id, b.id);
  });

  return scored.slice(0, clampedLimit).map((entry) => entry.item);
}
