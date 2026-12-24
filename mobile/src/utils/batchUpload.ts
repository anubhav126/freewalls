import { WALLPAPER_CONSTRAINTS } from '../types/wallpaper';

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
  const skippedLabel =
    rejectedCount === 1 ? '1 extra photo was skipped' : `${rejectedCount} extra photos were skipped`;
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

export function isSupportedMobileAsset(asset: {
  mimeType?: string | null;
  fileName?: string | null;
  uri?: string | null;
}): boolean {
  const mime = (asset.mimeType || '').trim().toLowerCase();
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

  const candidateName = (asset.fileName || '').trim();
  if (/\.(jpe?g|png|webp|heic|heif)$/i.test(candidateName)) {
    return true;
  }

  const uriPath = (asset.uri || '').split('?')[0].split('#')[0].trim();
  if (/\.(jpe?g|png|webp|heic|heif)$/i.test(uriPath)) {
    return true;
  }

  return false;
}

export function validateMobileBatchAsset(asset: {
  mimeType?: string | null;
  fileName?: string | null;
  uri?: string | null;
  fileSizeBytes: number;
}): string | null {
  if (!isSupportedMobileAsset(asset)) {
    return 'Only JPEG, HEIC, PNG, and WebP photos can be published.';
  }
  if (!Number.isFinite(asset.fileSizeBytes) || asset.fileSizeBytes <= 0) {
    return 'Selected photo could not be read or is empty.';
  }
  if (asset.fileSizeBytes > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    return 'Photo exceeds the 25 MB upload limit. Choose a smaller file.';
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

export function formatPublishedAlertContent(
  items: ReadonlyArray<{ id: string; title: string }>,
): { title: string; message: string; viewWallpaperId: string | null } {
  if (items.length === 0) {
    return { title: 'Photo published', message: '', viewWallpaperId: null };
  }
  if (items.length === 1) {
    return {
      title: 'Photo published',
      message: items[0].title,
      viewWallpaperId: items[0].id,
    };
  }
  return {
    title: `${items.length} wallpapers published`,
    message: 'Your photos are now live in Explore.',
    viewWallpaperId: null,
  };
}

export function formatDiscardPrompt(count: number): { title: string; message: string } {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;
  if (safeCount === 1) {
    return {
      title: 'Discard photo?',
      message: 'Your selected photo and edits will be discarded.',
    };
  }
  return {
    title: `Discard ${safeCount} photos?`,
    message: `Your ${safeCount} selected photos and edits will be discarded.`,
  };
}

export function formatBatchFailureSummary(
  totalCount: number,
  publishedCount: number,
  failedCount: number,
): string | null {
  if (totalCount <= 1 || failedCount <= 0) return null;
  if (publishedCount > 0) {
    return `${publishedCount} of ${totalCount} published. Review the highlighted photo${
      failedCount === 1 ? '' : 's'
    } and retry.`;
  }
  return `${failedCount} photo${failedCount === 1 ? '' : 's'} could not be published. Review and retry.`;
}
