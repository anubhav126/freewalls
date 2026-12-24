import { WALLPAPER_CONSTRAINTS } from './wallpaperValidation';

export const MAX_BATCH_UPLOADS = 5;

export type UploadItemStage = 'idle' | 'uploading' | 'processing' | 'published' | 'failed';

export interface BatchAdditionPlan {
  acceptedCount: number;
  rejectedCount: number;
  remainingSlots: number;
  notice: string | null;
}

export function planBatchAddition({
  currentCount,
  incomingCount,
  max = MAX_BATCH_UPLOADS,
}: {
  currentCount: number;
  incomingCount: number;
  max?: number;
}): BatchAdditionPlan {
  const safeMax = Number.isFinite(max) && max > 0 ? Math.floor(max) : MAX_BATCH_UPLOADS;
  const safeCurrent = Number.isFinite(currentCount) && currentCount > 0 ? Math.floor(currentCount) : 0;
  const safeIncoming = Number.isFinite(incomingCount) && incomingCount > 0 ? Math.floor(incomingCount) : 0;

  const remainingSlots = Math.max(0, safeMax - safeCurrent);
  const acceptedCount = Math.min(safeIncoming, remainingSlots);
  const rejectedCount = Math.max(0, safeIncoming - acceptedCount);

  if (safeIncoming === 0 || rejectedCount === 0) {
    return {
      acceptedCount,
      rejectedCount: 0,
      remainingSlots: Math.max(0, remainingSlots - acceptedCount),
      notice: null,
    };
  }

  if (remainingSlots === 0) {
    return {
      acceptedCount: 0,
      rejectedCount,
      remainingSlots: 0,
      notice:
        safeMax === 1
          ? 'Only 1 wallpaper can be selected for retry.'
          : `You can upload up to ${safeMax} wallpapers at once. Remove one to add another.`,
    };
  }

  const capLabel = safeMax === 1 ? 'wallpaper' : 'wallpapers';
  const slotLabel = acceptedCount === 1 ? 'photo' : 'photos';
  const skippedLabel = rejectedCount === 1 ? '1 extra file was skipped' : `${rejectedCount} extra files were skipped`;
  return {
    acceptedCount,
    rejectedCount,
    remainingSlots: 0,
    notice: `Maximum ${safeMax} ${capLabel} per upload. Added ${acceptedCount} ${slotLabel}; ${skippedLabel}.`,
  };
}

export function nextActiveIndexAfterRemove(
  currentIndex: number,
  removedIndex: number,
  previousLength: number,
): number {
  const nextLength = previousLength - 1;
  if (nextLength <= 0) return -1;
  if (removedIndex < currentIndex) return Math.max(0, currentIndex - 1);
  if (removedIndex === currentIndex) return Math.min(currentIndex, nextLength - 1);
  return Math.max(0, Math.min(currentIndex, nextLength - 1));
}

export function isSupportedImageFile(file: { name: string; type: string }): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'image/heic' ||
    mime === 'image/heif'
  ) {
    return true;
  }
  return /\.(jpe?g|png|webp|heic|heif)$/i.test((file.name || '').trim());
}

export function validateBatchFile(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  if (!isSupportedImageFile(file)) {
    return 'Unsupported format. Choose JPEG, HEIC, PNG, or WebP photos.';
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'Choose a non-empty photo up to 25 MB.';
  }
  if (file.size > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    return 'Photo must be smaller than 25 MB.';
  }
  return null;
}

export interface BatchSummary {
  total: number;
  publishedCount: number;
  failedCount: number;
  busyCount: number;
  pendingCount: number;
  activeUploadNumber: number;
  overallProgress: number;
  isBusy: boolean;
  allPublished: boolean;
  publishButtonLabel: string;
}

export function computeBatchSummary(
  items: ReadonlyArray<{ stage: UploadItemStage; progress?: number }>,
): BatchSummary {
  const total = items.length;
  let publishedCount = 0;
  let failedCount = 0;
  let busyCount = 0;
  let pendingCount = 0;
  let progressSum = 0;

  for (const item of items) {
    if (item.stage === 'published') {
      publishedCount += 1;
      progressSum += 100;
    } else if (item.stage === 'failed') {
      failedCount += 1;
    } else if (item.stage === 'uploading' || item.stage === 'processing') {
      busyCount += 1;
      const clamped = Number.isFinite(item.progress)
        ? Math.max(0, Math.min(100, item.progress as number))
        : 0;
      progressSum += item.stage === 'processing' ? Math.max(clamped, 85) : clamped;
    } else {
      pendingCount += 1;
    }
  }

  const isBusy = busyCount > 0;
  const allPublished = total > 0 && publishedCount === total;
  const overallProgress = total > 0 ? Math.round(progressSum / total) : 0;
  const activeUploadNumber = Math.min(total, publishedCount + failedCount + 1);
  const remainingCount = total - publishedCount;

  let publishButtonLabel = 'Publish';
  if (isBusy) {
    if (total > 1) {
      const hasProcessing = items.some((i) => i.stage === 'processing');
      publishButtonLabel = hasProcessing
        ? `Processing ${activeUploadNumber} of ${total}...`
        : `Uploading ${activeUploadNumber} of ${total}...`;
    } else {
      const single = items[0];
      publishButtonLabel =
        single?.stage === 'processing'
          ? 'Processing your wallpaper...'
          : `Uploading... ${Math.round(single?.progress ?? 0)}%`;
    }
  } else if (failedCount > 0 && remainingCount > 0) {
    publishButtonLabel =
      remainingCount === 1 ? 'Retry' : `Retry ${remainingCount} remaining`;
  } else if (total > 1) {
    publishButtonLabel = `Publish ${total} wallpapers`;
  }

  return {
    total,
    publishedCount,
    failedCount,
    busyCount,
    pendingCount,
    activeUploadNumber,
    overallProgress,
    isBusy,
    allPublished,
    publishButtonLabel,
  };
}

export function shouldAutoCloseAfterBatch(
  items: ReadonlyArray<{ stage: UploadItemStage }>,
): boolean {
  return items.length > 0 && items.every((item) => item.stage === 'published');
}

export function formatPublishedNotice(items: ReadonlyArray<{ title: string }>): string {
  if (items.length === 0) return '';
  if (items.length === 1) return `Published ${items[0].title}`;
  return `Published ${items.length} wallpapers`;
}

export function formatDiscardPrompt(count: number): string {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;
  if (safeCount === 1) return 'Discard your selected photo and edits?';
  return `Discard your ${safeCount} selected photos and edits?`;
}
