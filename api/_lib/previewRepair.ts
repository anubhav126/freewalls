import { isBrowserRenderablePreviewUrl } from '../../src/utils/wallpaperUrls.js';
import { generateCleanDerivatives } from './thumbnailer.js';
import { isPublicWallpaperBlobUrl } from '../thumb.js';

export interface RepairableWallpaperRecord {
  id: string;
  uploaderUid: string;
  imageUrl: string;
  thumbnailUrl?: string;
  previewUrl?: string;
}

interface RepairOptions {
  dryRun?: boolean;
  fetchSourceBytes?: (record: RepairableWallpaperRecord) => Promise<Uint8Array>;
  uploadDerivative?: (input: {
    record: RepairableWallpaperRecord;
    pathname: string;
    buffer: Uint8Array;
    mime: 'image/webp';
  }) => Promise<string>;
  /** Must check owner and unchanged source before applying both fields atomically. */
  persistPreviews?: (record: RepairableWallpaperRecord, urls: { thumbnailUrl: string; previewUrl: string }) => Promise<void>;
}

function validStoredUrl(url?: string, sourceHref?: string): string {
  const value = typeof url === 'string' ? url.trim() : '';
  if (!value || (sourceHref && value === sourceHref)) return '';
  return isBrowserRenderablePreviewUrl(value) && /^https:\/\//i.test(value) ? value : '';
}

/** Offline maintenance helper. No credentials, live writes or downloads by default. */
export async function repairWallpaperPreviews(records: readonly RepairableWallpaperRecord[], options: RepairOptions = {}) {
  const outcomes: { id: string; status: 'skipped' | 'dry-run' | 'repaired' | 'failed'; reason?: string }[] = [];
  const seen = new Set<string>();
  for (const record of records ?? []) {
    const id = typeof record?.id === 'string' ? record.id.trim() : '';
    const owner = typeof record?.uploaderUid === 'string' ? record.uploaderUid.trim() : '';
    const imageUrl = typeof record?.imageUrl === 'string' ? record.imageUrl.trim() : '';
    const source = isPublicWallpaperBlobUrl(imageUrl);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || !/^[a-zA-Z0-9_-]{1,128}$/.test(owner) ||
        !source?.pathname.startsWith('/wallpapers/' + owner + '/') || seen.has(id)) {
      outcomes.push({ id, status: 'skipped', reason: 'Invalid, mismatched or duplicate record.' });
      continue;
    }
    seen.add(id);
    const existingThumb = validStoredUrl(record.thumbnailUrl, source.href);
    const existingPreview = validStoredUrl(record.previewUrl, source.href);
    if (existingThumb && existingPreview) {
      outcomes.push({ id, status: 'skipped', reason: 'Both derivatives already exist.' });
      continue;
    }
    if (options.dryRun !== false) {
      outcomes.push({ id, status: 'dry-run' });
      continue;
    }
    try {
      const { fetchSourceBytes, uploadDerivative, persistPreviews } = options;
      if (!fetchSourceBytes || !uploadDerivative || !persistPreviews) throw new Error('Missing repair adapters.');
      const bytes = await fetchSourceBytes(record);
      if (!bytes || bytes.length === 0) throw new Error('Empty wallpaper source.');
      if (bytes.length > 30 * 1024 * 1024) throw new Error('Oversized wallpaper source.');
      const { thumbnail, preview } = await generateCleanDerivatives(bytes);
      const version = crypto.randomUUID();
      const upload = (kind: string, image: typeof preview) => uploadDerivative({
        record, buffer: image.buffer, mime: image.mime,
        pathname: 'wallpapers/' + owner + '/' + kind + '-' + version + '.webp',
      });
      const thumbnailUrl = existingThumb || validStoredUrl(await upload('thumb', thumbnail), source.href);
      const previewUrl = existingPreview || validStoredUrl(await upload('preview', preview), source.href);
      if (!thumbnailUrl || !previewUrl) throw new Error('Invalid derivative URL.');
      await persistPreviews(record, { thumbnailUrl, previewUrl });
      outcomes.push({ id, status: 'repaired' });
    } catch (error) {
      outcomes.push({ id, status: 'failed', reason: error instanceof Error ? error.message : 'Repair failed.' });
    }
  }
  return outcomes;
}
