import { upload } from '@vercel/blob/client';
import type { User } from 'firebase/auth';
import { sanitizeAndVerifyImage } from '../utils/locationSanitizer';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/png': 'png',
  'image/webp': 'webp',
};

function resolveCleanableMimeAndExt(file: File): { mime: string; ext: string } | null {
  const mime = file.type.toLowerCase().trim();
  if (ALLOWED_IMAGE_MIME_TO_EXT[mime]) {
    return {
      mime: mime === 'image/jpg' ? 'image/jpeg' : mime === 'image/heif' ? 'image/heic' : mime,
      ext: ALLOWED_IMAGE_MIME_TO_EXT[mime],
    };
  }
  const match = file.name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = match ? match[1] : '';
  if (ext === 'jpg' || ext === 'jpeg') return { mime: 'image/jpeg', ext: 'jpg' };
  if (ext === 'heic' || ext === 'heif') return { mime: 'image/heic', ext: 'heic' };
  if (ext === 'png') return { mime: 'image/png', ext: 'png' };
  if (ext === 'webp') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

function generateUploadFilename(ext: string): string {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${id}.${ext}`;
}

interface UploadCapabilityResponse {
  storage?: 'vercel-blob' | 'local';
  configured?: boolean;
  privateStaging?: boolean;
  error?: string;
}

export interface SanitizedUploadResult {
  imageUrl: string;
  thumbnailUrl: string;
  previewUrl: string;
  fileSizeBytes: number;
}

async function detectUploadBackend(): Promise<UploadCapabilityResponse> {
  try {
    const res = await fetch('/api/blob-upload', { method: 'GET' });
    if (!res.ok) {
      return {
        storage: 'vercel-blob',
        configured: false,
        error: `Upload API returned HTTP ${res.status}. Redeploy after connecting Vercel Blob in Storage.`,
      };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        storage: 'vercel-blob',
        configured: false,
        error: 'Upload API route was not found on this deployment. Please push the latest /api files and redeploy.',
      };
    }
    return (await res.json()) as UploadCapabilityResponse;
  } catch {
    return { storage: 'vercel-blob', configured: true, privateStaging: false };
  }
}

export async function uploadWallpaperImage(
  user: User,
  file: File,
  onProgress?: (percent: number) => void,
  options?: {
    wallpaperId?: string;
    previousImageUrl?: string;
    previousThumbnailUrl?: string;
    previousPreviewUrl?: string;
  },
): Promise<SanitizedUploadResult> {
  const resolved = resolveCleanableMimeAndExt(file);
  if (!resolved) {
    throw new Error('Only JPEG, HEIC, PNG, and WebP images can be cleaned and published.');
  }
  if (file.size <= 0 || file.size > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    throw new Error('Photo must be smaller than 25 MB.');
  }

  const idToken = await user.getIdToken();
  const capability = await detectUploadBackend();

  // In local Express preview, /api/uploads sanitizes in RAM before writing
  if (capability.storage === 'local') {
    const formData = new FormData();
    formData.append('file', file);

    const uploadRes = await fetch('/api/uploads', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: formData,
    });

    const uploadBody = (await uploadRes.json()) as {
      imageUrl?: string;
      thumbnailUrl?: string;
      previewUrl?: string;
      fileSizeBytes?: number;
      error?: string;
    };

    if (!uploadRes.ok || !uploadBody.imageUrl) {
      throw new Error(uploadBody.error || 'Failed to upload and sanitize image.');
    }

    onProgress?.(100);
    return {
      imageUrl: uploadBody.imageUrl,
      thumbnailUrl: uploadBody.thumbnailUrl || '',
      previewUrl: uploadBody.previewUrl || '',
      fileSizeBytes: uploadBody.fileSizeBytes ?? file.size,
    };
  }

  if (capability.configured === false) {
    throw new Error(
      capability.error ||
        'Vercel Blob is not connected yet. In your Vercel project, go to Storage → Create Database → Blob, then redeploy.',
    );
  }

  // Direct in-memory sanitization for <= 4 MB (raw bytes never touch public Blob)
  if (file.size <= 4 * 1024 * 1024) {
    const formData = new FormData();
    formData.append('file', file);
    if (options?.wallpaperId) formData.append('wallpaperId', options.wallpaperId);
    if (options?.previousImageUrl) formData.append('previousImageUrl', options.previousImageUrl);
    if (options?.previousThumbnailUrl) {
      formData.append('previousThumbnailUrl', options.previousThumbnailUrl);
    }

    if (options?.previousPreviewUrl) formData.append('previousPreviewUrl', options.previousPreviewUrl);

    onProgress?.(55);
    const processRes = await fetch('/api/process-upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: formData,
    });
    const processBody = (await processRes.json().catch(() => ({}))) as {
      imageUrl?: string;
      thumbnailUrl?: string;
      previewUrl?: string;
      fileSizeBytes?: number;
      error?: string;
    };
    if (!processRes.ok || !processBody.imageUrl) {
      throw new Error(
        processBody.error ||
          `Server image sanitization failed (HTTP ${processRes.status}).`,
      );
    }
    onProgress?.(100);
    return {
      imageUrl: processBody.imageUrl,
      thumbnailUrl: processBody.thumbnailUrl || '',
      previewUrl: processBody.previewUrl || '',
      fileSizeBytes: processBody.fileSizeBytes ?? file.size,
    };
  }

  // > 4 MB: stage in private Blob (when PRIVATE_BLOB_READ_WRITE_TOKEN is set),
  // otherwise strip location losslessly on-device before staging, then verify & publish server-side
  let fileToStage: File = file;
  if (!capability.privateStaging) {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const clean = sanitizeAndVerifyImage(rawBytes);
    const cleanBytes = new Uint8Array(clean.buffer);
    fileToStage = new File([cleanBytes.buffer], generateUploadFilename(clean.ext), {
      type: clean.mime,
    });
  }

  const prefix = capability.privateStaging ? 'raw' : 'staging';
  const pathname = `${prefix}/${user.uid}/${generateUploadFilename(resolved.ext)}`;
  const blob = await upload(pathname, fileToStage, {
    access: capability.privateStaging ? 'private' : 'public',
    handleUploadUrl: '/api/blob-upload',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    contentType: resolved.mime,
    multipart: fileToStage.size > 4 * 1024 * 1024,
    onUploadProgress: ({ percentage }) => {
      onProgress?.(Math.min(85, Math.round(percentage * 0.85)));
    },
  });

  const processRes = await fetch('/api/process-upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      rawBlobUrl: blob.url,
      wallpaperId: options?.wallpaperId,
      previousImageUrl: options?.previousImageUrl,
      previousThumbnailUrl: options?.previousThumbnailUrl,
      previousPreviewUrl: options?.previousPreviewUrl,
    }),
  });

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

  onProgress?.(100);
  return {
    imageUrl: processBody.imageUrl,
    thumbnailUrl: processBody.thumbnailUrl || '',
    previewUrl: processBody.previewUrl || '',
    fileSizeBytes: processBody.fileSizeBytes ?? fileToStage.size,
  };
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
    await fetch('/api/blob-delete', {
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
