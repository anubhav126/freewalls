import { isBrowserRenderablePreviewUrl, isHeicVercelBlobUrl } from './wallpaperUrls.js';

export type PublicationState = 'processing' | 'ready' | 'published' | 'failed';

export interface PublicEligibilityCandidate {
  visibility?: string | null;
  status?: string | null;
  imageUrl?: string | null;
  thumbnailUrl?: string | null;
  previewUrl?: string | null;
}

export interface PublicationRecord extends PublicEligibilityCandidate {
  uploaderUid?: string | null;
  lastAttemptId?: string | null;
  appliedAttemptIds?: readonly string[];
}

export interface ResolvePublicationTransitionInput<T extends PublicationRecord = PublicationRecord> {
  existing: T;
  nextStatus: PublicationState;
  attemptId: string;
  actorUid: string;
  thumbnailUrl?: string | null;
  previewUrl?: string | null;
  imageUrl?: string | null;
}

export type ResolvePublicationTransitionResult<T extends PublicationRecord = PublicationRecord> =
  | {
      ok: true;
      statusCode: 200;
      idempotent: boolean;
      preservedPublished: boolean;
      next: T;
    }
  | {
      ok: false;
      statusCode: 400 | 403 | 409 | 422;
      reason: string;
    };

function cleanUrl(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidImageUrl(value: unknown): boolean {
  const cleaned = cleanUrl(value);
  if (!cleaned) return false;
  return isBrowserRenderablePreviewUrl(cleaned) || isHeicVercelBlobUrl(cleaned);
}

function isValidRenderableUrl(value: unknown): boolean {
  const cleaned = cleanUrl(value);
  if (!cleaned) return false;
  return isBrowserRenderablePreviewUrl(cleaned);
}

function isStaleAttemptId(incoming: string, current: string): boolean {
  const matchIncoming = incoming.match(/^(.*?)(\d+)$/);
  const matchCurrent = current.match(/^(.*?)(\d+)$/);
  if (!matchIncoming || !matchCurrent) return false;
  if (matchIncoming[1] !== matchCurrent[1]) return false;
  return Number(matchIncoming[2]) < Number(matchCurrent[2]);
}

function appendAttemptId(existingIds: readonly string[] | undefined, attemptId: string): string[] {
  const list = Array.isArray(existingIds) ? [...existingIds] : [];
  if (!list.includes(attemptId)) {
    list.push(attemptId);
  }
  return list;
}

/**
 * Determines whether a wallpaper record is eligible for public gallery/SEO display.
 * Backward-compatible with legacy records whose `status` is omitted/empty.
 */
export function isWallpaperPubliclyEligible(
  item: PublicEligibilityCandidate | null | undefined,
): boolean {
  if (!item || typeof item !== 'object') return false;
  if (item.visibility !== 'public') return false;
  if (!isValidImageUrl(item.imageUrl)) return false;

  if (item.thumbnailUrl !== undefined && item.thumbnailUrl !== null) {
    if (!isValidRenderableUrl(item.thumbnailUrl)) return false;
  }

  if (item.previewUrl !== undefined && item.previewUrl !== null) {
    if (!isValidRenderableUrl(item.previewUrl)) return false;
  }

  const rawStatus = item.status;
  if (rawStatus !== undefined && rawStatus !== null && typeof rawStatus !== 'string') {
    return false;
  }

  const status = typeof rawStatus === 'string' ? rawStatus.trim() : '';
  if (status === 'processing' || status === 'failed') return false;

  if (status === '' || status === 'published') {
    return true;
  }

  if (status === 'ready') {
    const hasValidThumb = isValidRenderableUrl(item.thumbnailUrl);
    const hasRenderablePreview =
      isValidRenderableUrl(item.previewUrl) || isValidRenderableUrl(item.imageUrl);
    return hasValidThumb && hasRenderablePreview;
  }

  return false;
}

/**
 * Filters a list of wallpaper records to only those eligible for public display.
 */
export function filterPubliclyEligibleWallpapers<T>(items: readonly T[]): T[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item) =>
    isWallpaperPubliclyEligible(item as PublicEligibilityCandidate | null | undefined),
  );
}

/**
 * Checks whether an actor is authorized and the record is in a retryable state.
 */
export function canActorRetryPublication(
  item: { uploaderUid?: string | null; status?: string | null } | null | undefined,
  actorUid: string | null | undefined,
): boolean {
  if (!item || typeof item !== 'object') return false;
  if (typeof actorUid !== 'string' || actorUid.trim().length === 0) return false;
  if (typeof item.uploaderUid !== 'string' || item.uploaderUid.trim().length === 0) return false;
  if (actorUid !== item.uploaderUid) return false;
  return item.status === 'failed' || item.status === 'processing';
}

/**
 * Resolves a publication state transition with ownership, derivative validation,
 * idempotent duplicate delivery, out-of-order attempt rejection, and published-record preservation.
 */
export function resolvePublicationTransition<T extends PublicationRecord>(
  input: ResolvePublicationTransitionInput<T>,
): ResolvePublicationTransitionResult<T> {
  if (!input || !input.existing || typeof input.existing !== 'object') {
    return { ok: false, statusCode: 400, reason: 'Missing existing wallpaper record.' };
  }

  const { existing, nextStatus, actorUid } = input;

  if (
    typeof actorUid !== 'string' ||
    actorUid.trim().length === 0 ||
    typeof existing.uploaderUid !== 'string' ||
    actorUid !== existing.uploaderUid
  ) {
    return { ok: false, statusCode: 403, reason: 'Actor is not the wallpaper owner.' };
  }

  const attemptId = typeof input.attemptId === 'string' ? input.attemptId.trim() : '';
  if (!attemptId) {
    return { ok: false, statusCode: 400, reason: 'Missing or empty attemptId.' };
  }

  if (
    nextStatus !== 'processing' &&
    nextStatus !== 'ready' &&
    nextStatus !== 'published' &&
    nextStatus !== 'failed'
  ) {
    return { ok: false, statusCode: 400, reason: 'Invalid target publication status.' };
  }

  const lastAttemptId =
    typeof existing.lastAttemptId === 'string' ? existing.lastAttemptId.trim() : '';

  if (lastAttemptId && lastAttemptId === attemptId) {
    return {
      ok: true,
      statusCode: 200,
      idempotent: true,
      preservedPublished: false,
      next: { ...existing },
    };
  }

  if (
    (Array.isArray(existing.appliedAttemptIds) &&
      existing.appliedAttemptIds.includes(attemptId)) ||
    (lastAttemptId && isStaleAttemptId(attemptId, lastAttemptId))
  ) {
    return { ok: false, statusCode: 409, reason: 'Stale or out-of-order attemptId.' };
  }

  const nextApplied = appendAttemptId(existing.appliedAttemptIds, attemptId);

  if (nextStatus === 'ready' || nextStatus === 'published') {
    const candidateImageUrl = input.imageUrl !== undefined ? input.imageUrl : existing.imageUrl;
    const candidateThumbnailUrl =
      input.thumbnailUrl !== undefined ? input.thumbnailUrl : existing.thumbnailUrl;
    const candidatePreviewUrl =
      input.previewUrl !== undefined ? input.previewUrl : existing.previewUrl;

    if (!isValidImageUrl(candidateImageUrl) || !isValidRenderableUrl(candidateThumbnailUrl)) {
      return {
        ok: false,
        statusCode: 422,
        reason: 'Missing or invalid imageUrl/thumbnailUrl for publication.',
      };
    }

    if (
      candidatePreviewUrl !== undefined &&
      candidatePreviewUrl !== null &&
      !isValidRenderableUrl(candidatePreviewUrl)
    ) {
      return {
        ok: false,
        statusCode: 422,
        reason: 'Invalid previewUrl for publication.',
      };
    }

    const hasRenderableDisplay =
      isValidRenderableUrl(candidatePreviewUrl) || isValidRenderableUrl(candidateImageUrl);
    if (!hasRenderableDisplay) {
      return {
        ok: false,
        statusCode: 422,
        reason: 'No browser-renderable preview or image URL available.',
      };
    }

    const nextRecord: T = {
      ...existing,
      status: nextStatus,
      imageUrl: cleanUrl(candidateImageUrl),
      thumbnailUrl: cleanUrl(candidateThumbnailUrl),
      ...(candidatePreviewUrl !== undefined
        ? { previewUrl: candidatePreviewUrl === null ? undefined : cleanUrl(candidatePreviewUrl) }
        : {}),
      lastAttemptId: attemptId,
      appliedAttemptIds: nextApplied,
    };

    return {
      ok: true,
      statusCode: 200,
      idempotent: false,
      preservedPublished: false,
      next: nextRecord,
    };
  }

  if (nextStatus === 'failed') {
    const wasPublishedPublic =
      existing.visibility === 'public' && isWallpaperPubliclyEligible(existing);

    if (wasPublishedPublic) {
      const preservedRecord: T = {
        ...existing,
        visibility: 'public',
        status: existing.status ?? 'published',
        lastAttemptId: attemptId,
        appliedAttemptIds: nextApplied,
      };
      return {
        ok: true,
        statusCode: 200,
        idempotent: false,
        preservedPublished: true,
        next: preservedRecord,
      };
    }

    return {
      ok: true,
      statusCode: 200,
      idempotent: false,
      preservedPublished: false,
      next: {
        ...existing,
        status: 'failed',
        lastAttemptId: attemptId,
        appliedAttemptIds: nextApplied,
      },
    };
  }

  // nextStatus === 'processing'
  return {
    ok: true,
    statusCode: 200,
    idempotent: false,
    preservedPublished: false,
    next: {
      ...existing,
      status: 'processing',
      lastAttemptId: attemptId,
      appliedAttemptIds: nextApplied,
    },
  };
}
