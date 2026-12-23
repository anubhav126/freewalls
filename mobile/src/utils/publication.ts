export interface PublicationRecord {
  visibility: unknown;
  status?: unknown;
  imageUrl: unknown;
  publicationAttempt?: unknown;
  thumbnailUrl?: unknown;
  previewUrl?: unknown;
}

function isPublicationMediaUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 500) return false;
  return /^\/api\/uploads\/[\w.-]+$/.test(value) ||
    /^https:\/\/[a-zA-Z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\/[\w-]+\/[\w.-]+$/.test(value);
}

export function hasPublicationMedia(
  item: { imageUrl: unknown; thumbnailUrl?: unknown; previewUrl?: unknown },
): item is { imageUrl: string; thumbnailUrl: string; previewUrl: string } {
  const { imageUrl, thumbnailUrl, previewUrl } = item;
  return isPublicationMediaUrl(imageUrl) &&
    isPublicationMediaUrl(thumbnailUrl) &&
    isPublicationMediaUrl(previewUrl) &&
    imageUrl !== thumbnailUrl && imageUrl !== previewUrl && thumbnailUrl !== previewUrl;
}

export function isPublicWallpaper(item: PublicationRecord): boolean {
  if (item.visibility !== 'public' || (item.status !== undefined && item.status !== 'published')) {
    return false;
  }
  if (item.publicationAttempt !== undefined) {
    return typeof item.publicationAttempt === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(item.publicationAttempt) &&
      item.status === 'published' && hasPublicationMedia(item);
  }
  return typeof item.imageUrl === 'string' && Boolean(item.imageUrl.trim());
}

export function ownsPublicationAttempt(
  record: { uploaderUid?: unknown; visibility?: unknown; status?: unknown; publicationAttempt?: unknown },
  uploaderUid: string,
  attempt: string,
): boolean {
  return Boolean(attempt) && record.uploaderUid === uploaderUid && record.visibility === 'private' &&
    record.status === 'processing' && record.publicationAttempt === attempt;
}
