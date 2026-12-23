import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';
import type { User } from 'firebase/auth';
import { WALLPAPER_CONSTRAINTS, type WallpaperItem } from '../types/wallpaper';
import {
  computeLockedCropPlan,
  type CropPresetId,
} from '../utils/cropExport';
import { sanitizeAndVerifyImage } from '../utils/locationSanitizer';

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://freewalls.vercel.app'
).replace(/\/+$/, '');

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/png': 'png',
  'image/webp': 'webp',
};

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((len * 3) / 4 - pad);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = BASE64_CHARS.indexOf(clean[i]);
    const c2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c3 = BASE64_CHARS.indexOf(clean[i + 2]);
    const c4 = BASE64_CHARS.indexOf(clean[i + 3]);
    out[p++] = (c1 << 2) | (c2 >> 4);
    if (c3 >= 0 && p < out.length) out[p++] = ((c2 & 15) << 4) | (c3 >> 2);
    if (c4 >= 0 && p < out.length) out[p++] = ((c3 & 3) << 6) | c4;
  }
  return out;
}

function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b1 >> 2];
    out += BASE64_CHARS[((b1 & 3) << 4) | (b2 >> 4)];
    out += i + 1 < bytes.length ? BASE64_CHARS[((b2 & 15) << 2) | (b3 >> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[b3 & 63] : '=';
  }
  return out;
}

function resolveMimeAndExt(
  mimeType?: string | null,
  fileName?: string | null,
): { mime: string; ext: string } {
  const cleanMime = (mimeType || '').toLowerCase().trim();
  if (MIME_TO_EXT[cleanMime]) {
    return {
      mime:
        cleanMime === 'image/jpg'
          ? 'image/jpeg'
          : cleanMime === 'image/heif'
            ? 'image/heic'
            : cleanMime,
      ext: MIME_TO_EXT[cleanMime],
    };
  }

  const extMatch = (fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  if (ext === 'jpg' || ext === 'jpeg') return { mime: 'image/jpeg', ext: 'jpg' };
  if (ext === 'heic' || ext === 'heif') return { mime: 'image/heic', ext: 'heic' };
  if (ext === 'png') return { mime: 'image/png', ext: 'png' };
  if (ext === 'webp') return { mime: 'image/webp', ext: 'webp' };

  throw new Error('Only JPEG, HEIC, PNG, and WebP photos can be cleaned and published.');
}

interface UploadCapability {
  configured?: boolean;
  privateStaging?: boolean;
  allowedTypes?: string[];
}

export interface UploadProgressInfo {
  stage: 'uploading' | 'processing';
  fraction: number;
}

export interface SanitizedMobileUploadResult {
  imageUrl: string;
  thumbnailUrl: string;
  previewUrl: string;
  fileSizeBytes: number;
}

/**
 * Uploads a full-resolution photo through the Phase 1 location-stripping pipeline:
 * - <= 4 MB: streamed directly to `/api/process-upload` (strictly in server RAM)
 * - > 4 MB: staged into private Blob (`raw/`) when available, or stripped on-device
 *   before staging (`staging/`), then verified, thumbnailed, and published server-side.
 */
export async function uploadWallpaperToVercelBlob(
  user: User,
  localUri: string,
  mimeType?: string | null,
  fileName?: string | null,
  options?: {
    wallpaperId?: string;
    onProgress?: (progress: UploadProgressInfo) => void;
  },
): Promise<SanitizedMobileUploadResult> {
  const fileInfo = await FileSystem.getInfoAsync(localUri);
  if (!fileInfo.exists) {
    throw new Error('Selected photo could not be read from device storage.');
  }
  const fileSizeBytes = typeof fileInfo.size === 'number' ? fileInfo.size : 0;
  if (fileSizeBytes <= 0 || fileSizeBytes > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    throw new Error('Photo must be smaller than 25 MB.');
  }

  const { mime, ext } = resolveMimeAndExt(mimeType, fileName);
  const idToken = await user.getIdToken();

  const capRes = await fetch(`${API_BASE_URL}/api/blob-upload`, { method: 'GET' });
  const capBody = (await capRes.json().catch(() => ({}))) as UploadCapability;
  if (!capRes.ok || capBody.configured === false) {
    throw new Error('Image upload storage is unavailable right now.');
  }

  // Direct in-memory server sanitization for <= 4 MB
  if (fileSizeBytes <= 4 * 1024 * 1024) {
    options?.onProgress?.({ stage: 'uploading', fraction: 0.05 });
    const uploadTask = FileSystem.createUploadTask(
      `${API_BASE_URL}/api/process-upload`,
      localUri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/octet-stream',
          ...(options?.wallpaperId ? { 'x-wallpaper-id': options.wallpaperId } : {}),
        },
      },
      ({ totalBytesSent, totalBytesExpectedToSend }) => {
        if (totalBytesExpectedToSend > 0) {
          const ratio = Math.max(0.05, Math.min(1, totalBytesSent / totalBytesExpectedToSend));
          if (ratio >= 0.99) {
            options?.onProgress?.({ stage: 'processing', fraction: 1 });
          } else {
            options?.onProgress?.({ stage: 'uploading', fraction: ratio });
          }
        }
      },
    );

    const processRes = await uploadTask.uploadAsync();
    if (!processRes) {
      throw new Error('Upload was interrupted. Please try again.');
    }

    options?.onProgress?.({ stage: 'processing', fraction: 1 });

    if (processRes.status === 404) {
      throw new Error(
        'Server GPS-stripping worker (/api/process-upload) is not deployed yet on this backend.',
      );
    }

    const parsed = JSON.parse(processRes.body || '{}') as {
      imageUrl?: string;
      thumbnailUrl?: string;
      previewUrl?: string;
      fileSizeBytes?: number;
      error?: string;
    };
    if (processRes.status < 200 || processRes.status >= 300 || !parsed.imageUrl) {
      throw new Error(
        parsed.error || `Sanitization failed (HTTP ${processRes.status}). Please try again.`,
      );
    }

    return {
      imageUrl: parsed.imageUrl,
      thumbnailUrl: parsed.thumbnailUrl || '',
      previewUrl: parsed.previewUrl || '',
      fileSizeBytes: parsed.fileSizeBytes ?? fileSizeBytes,
    };
  }

  // > 4 MB: stage into private Blob (`raw/`) if available, or pre-strip on-device before `staging/`
  let uploadUri = localUri;
  let tempCleanUri: string | null = null;
  let uploadMime = mime;
  let uploadExt = ext;
  const usePrivate = Boolean(capBody.privateStaging);

  try {
    if (!usePrivate) {
      const rawB64 = await FileSystem.readAsStringAsync(localUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const clean = sanitizeAndVerifyImage(decodeBase64(rawB64));
      uploadMime = clean.mime;
      uploadExt = clean.ext;
      tempCleanUri = `${FileSystem.cacheDirectory}preclean-${Crypto.randomUUID()}.${clean.ext}`;
      await FileSystem.writeAsStringAsync(tempCleanUri, encodeBase64(clean.buffer), {
        encoding: FileSystem.EncodingType.Base64,
      });
      uploadUri = tempCleanUri;
    }

    const prefix = usePrivate ? 'raw' : 'staging';
    const pathname = `${prefix}/${user.uid}/${Crypto.randomUUID()}.${uploadExt}`;

    const tokenRes = await fetch(`${API_BASE_URL}/api/blob-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        type: 'blob.generate-client-token',
        payload: {
          pathname,
          clientPayload: null,
          multipart: false,
        },
      }),
    });

    const tokenBody = (await tokenRes.json().catch(() => ({}))) as {
      clientToken?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenBody.clientToken) {
      throw new Error(tokenBody.error || `Failed to authorize upload (HTTP ${tokenRes.status}).`);
    }

    const clientToken = tokenBody.clientToken;
    const storeId = clientToken.split('_')[3] || '';

    options?.onProgress?.({ stage: 'uploading', fraction: 0.05 });
    const uploadUrl = `https://vercel.com/api/blob/?pathname=${encodeURIComponent(pathname)}`;
    const blobTask = FileSystem.createUploadTask(
      uploadUrl,
      uploadUri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          authorization: `Bearer ${clientToken}`,
          'x-api-version': '13',
          'x-vercel-blob-store-id': storeId,
          'x-vercel-blob-access': usePrivate ? 'private' : 'public',
          'x-content-type': uploadMime,
        },
      },
      ({ totalBytesSent, totalBytesExpectedToSend }) => {
        if (totalBytesExpectedToSend > 0) {
          const ratio = Math.max(0.05, Math.min(1, totalBytesSent / totalBytesExpectedToSend));
          options?.onProgress?.({ stage: 'uploading', fraction: ratio });
        }
      },
    );

    const uploadResult = await blobTask.uploadAsync();
    if (!uploadResult) {
      throw new Error('Upload was interrupted. Please try again.');
    }

    if (uploadResult.status < 200 || uploadResult.status >= 300) {
      throw new Error(`Upload failed (HTTP ${uploadResult.status}). Please try again.`);
    }

    const blobResult = JSON.parse(uploadResult.body) as { url?: string };
    if (!blobResult.url) {
      throw new Error('Upload succeeded but no staged URL was returned.');
    }

    options?.onProgress?.({ stage: 'processing', fraction: 1 });
    const processRes = await fetch(`${API_BASE_URL}/api/process-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        rawBlobUrl: blobResult.url,
        wallpaperId: options?.wallpaperId,
      }),
    });

    if (processRes.status === 404) {
      throw new Error(
        'Server GPS-stripping worker (/api/process-upload) is not deployed yet on this backend.',
      );
    }

    const processBody = (await processRes.json().catch(() => ({}))) as {
      imageUrl?: string;
      thumbnailUrl?: string;
      previewUrl?: string;
      fileSizeBytes?: number;
      error?: string;
    };

    if (!processRes.ok || !processBody.imageUrl) {
      throw new Error(
        processBody.error || `Server image sanitization failed (HTTP ${processRes.status}).`,
      );
    }

    return {
      imageUrl: processBody.imageUrl,
      thumbnailUrl: processBody.thumbnailUrl || '',
      previewUrl: processBody.previewUrl || '',
      fileSizeBytes: processBody.fileSizeBytes ?? fileSizeBytes,
    };
  } finally {
    if (tempCleanUri) {
      await FileSystem.deleteAsync(tempCleanUri, { idempotent: true }).catch(() => {});
    }
  }
}

export async function deleteVercelBlobImage(
  user: User | null,
  imageUrl?: string,
  thumbnailUrl?: string,
  previewUrl?: string,
): Promise<void> {
  if (!user || !imageUrl) return;
  try {
    const parsed = new URL(imageUrl);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.endsWith('.public.blob.vercel-storage.com')
    ) {
      return;
    }

    const idToken = await user.getIdToken();
    await fetch(`${API_BASE_URL}/api/blob-delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ url: imageUrl, thumbnailUrl, previewUrl }),
    });
  } catch {
    // Best-effort cleanup; Firestore record is already deleted.
  }
}

/**
 * Downloads the full-resolution clean wallpaper to local cache and saves it directly
 * into the user's iPhone Photos library using the SDK 58 Asset API.
 */
export async function saveWallpaperToPhotos(wallpaper: WallpaperItem): Promise<void> {
  await requestPhotosPermission();
  const cleanUrl = wallpaper.imageUrl.split('?')[0];
  const extMatch = cleanUrl.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const localTarget = buildCachePath(wallpaper.title, ext);
  const download = await downloadWallpaper(wallpaper.imageUrl, localTarget);
  try {
    await MediaLibrary.Asset.create(download.uri);
  } finally {
    await FileSystem.deleteAsync(download.uri, { idempotent: true }).catch(() => {});
  }
}

export async function saveWallpaperAsJpegToPhotos(
  wallpaper: WallpaperItem,
): Promise<void> {
  await requestPhotosPermission();
  const download = await downloadWallpaper(
    wallpaper.imageUrl,
    buildCachePath(wallpaper.title, 'heic'),
  );
  let outputUri: string | null = null;
  try {
    const result = await ImageManipulator.manipulateAsync(
      download.uri,
      [],
      {
        compress: 0.92,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    outputUri = result.uri;
    await MediaLibrary.Asset.create(outputUri);
  } finally {
    await FileSystem.deleteAsync(download.uri, { idempotent: true }).catch(() => {});
    if (outputUri) {
      await FileSystem.deleteAsync(outputUri, { idempotent: true }).catch(() => {});
    }
  }
}

export async function saveCroppedWallpaperToPhotos(
  wallpaper: WallpaperItem,
  presetId: CropPresetId,
  offsetX = 0.5,
  offsetY = 0.5,
): Promise<void> {
  const plan = computeLockedCropPlan({
    sourceWidth: wallpaper.width,
    sourceHeight: wallpaper.height,
    orientation: wallpaper.orientation,
    presetId,
    offsetX,
    offsetY,
  });
  if (!plan) {
    throw new Error('Source dimensions are unavailable for crop export.');
  }

  await requestPhotosPermission();
  const download = await downloadWallpaper(
    wallpaper.imageUrl,
    buildCachePath(wallpaper.title, 'heic'),
  );
  let outputUri: string | null = null;
  try {
    const actions: Parameters<typeof ImageManipulator.manipulateAsync>[1] = [
      {
        crop: {
          originX: plan.cropRect.sx,
          originY: plan.cropRect.sy,
          width: plan.cropRect.sw,
          height: plan.cropRect.sh,
        },
      },
    ];
    if (
      plan.exportWidth !== plan.cropRect.sw ||
      plan.exportHeight !== plan.cropRect.sh
    ) {
      actions.push({
        resize: {
          width: plan.exportWidth,
          height: plan.exportHeight,
        },
      });
    }

    const result = await ImageManipulator.manipulateAsync(download.uri, actions, {
      compress: 0.92,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    outputUri = result.uri;
    await MediaLibrary.Asset.create(outputUri);
  } finally {
    await FileSystem.deleteAsync(download.uri, { idempotent: true }).catch(() => {});
    if (outputUri) {
      await FileSystem.deleteAsync(outputUri, { idempotent: true }).catch(() => {});
    }
  }
}

async function requestPhotosPermission(): Promise<void> {
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error('Allow Photos access in iOS Settings to save wallpapers.');
  }
}

function buildCachePath(title: string, ext: string): string {
  const safeSlug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || 'freewalls';
  return `${FileSystem.cacheDirectory}${safeSlug}-${Date.now()}.${ext}`;
}

async function downloadWallpaper(
  imageUrl: string,
  localTarget: string,
): Promise<{ uri: string }> {
  const download = await FileSystem.downloadAsync(imageUrl, localTarget);
  if (download.status < 200 || download.status >= 300) {
    await FileSystem.deleteAsync(download.uri, { idempotent: true }).catch(() => {});
    throw new Error('Could not download the full-resolution image.');
  }
  return download;
}
