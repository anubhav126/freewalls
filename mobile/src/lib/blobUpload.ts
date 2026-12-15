import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import type { User } from 'firebase/auth';
import { WALLPAPER_CONSTRAINTS, type WallpaperItem } from '../types/wallpaper';

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://freewalls.vercel.app'
).replace(/\/+$/, '');

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

function resolveMimeAndExt(mimeType?: string | null, fileName?: string | null): {
  mime: string;
  ext: string;
} {
  const cleanMime = (mimeType || '').toLowerCase().trim();
  if (MIME_TO_EXT[cleanMime]) {
    return {
      mime: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
      ext: MIME_TO_EXT[cleanMime],
    };
  }

  const extMatch = (fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : 'jpg';
  if (ext === 'png') return { mime: 'image/png', ext: 'png' };
  if (ext === 'webp') return { mime: 'image/webp', ext: 'webp' };
  if (ext === 'avif') return { mime: 'image/avif', ext: 'avif' };
  return { mime: 'image/jpeg', ext: 'jpg' };
}

/**
 * Uploads a full-resolution local iOS photo straight to Vercel Blob using
 * native NSURLSession streaming (FileSystem.uploadAsync) via the live
 * `/api/blob-upload` Firebase-authenticated token endpoint.
 */
export async function uploadWallpaperToVercelBlob(
  user: User,
  localUri: string,
  mimeType?: string | null,
  fileName?: string | null,
): Promise<{ imageUrl: string; fileSizeBytes: number }> {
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
  const pathname = `wallpapers/${user.uid}/${Crypto.randomUUID()}.${ext}`;

  // Step 1: Request a signed short-lived Vercel Blob client token from our live Vercel API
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

  // Step 2: Stream the full-resolution file directly to Vercel Blob via native iOS upload
  const uploadUrl = `https://vercel.com/api/blob/?pathname=${encodeURIComponent(pathname)}`;
  const uploadResult = await FileSystem.uploadAsync(uploadUrl, localUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: {
      authorization: `Bearer ${clientToken}`,
      'x-api-version': '13',
      'x-vercel-blob-store-id': storeId,
      'x-vercel-blob-access': 'public',
      'x-content-type': mime,
    },
  });

  if (uploadResult.status < 200 || uploadResult.status >= 300) {
    throw new Error(`Upload failed (HTTP ${uploadResult.status}). Please try again.`);
  }

  const blobResult = JSON.parse(uploadResult.body) as { url?: string };
  if (!blobResult.url) {
    throw new Error('Upload succeeded but no public image URL was returned.');
  }

  return {
    imageUrl: blobResult.url,
    fileSizeBytes,
  };
}

export async function deleteVercelBlobImage(user: User | null, imageUrl?: string): Promise<void> {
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
      body: JSON.stringify({ url: imageUrl }),
    });
  } catch {
    // Best-effort cleanup; Firestore record is already deleted.
  }
}

/**
 * Downloads the full-resolution wallpaper to local cache and saves it directly
 * into the user's iPhone Photos library.
 */
export async function saveWallpaperToPhotos(wallpaper: WallpaperItem): Promise<void> {
  const permission = await MediaLibrary.requestPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Allow Photos access in iOS Settings to save wallpapers.');
  }

  const cleanUrl = wallpaper.imageUrl.split('?')[0];
  const extMatch = cleanUrl.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const safeSlug =
    wallpaper.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || 'freewalls';

  const localTarget = `${FileSystem.cacheDirectory}${safeSlug}-${Date.now()}.${ext}`;
  const download = await FileSystem.downloadAsync(wallpaper.imageUrl, localTarget);
  if (download.status < 200 || download.status >= 300) {
    throw new Error('Could not download the full-resolution image.');
  }

  await MediaLibrary.saveToLibraryAsync(download.uri);
  await FileSystem.deleteAsync(download.uri, { idempotent: true });
}
