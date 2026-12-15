import { upload } from '@vercel/blob/client';
import type { User } from 'firebase/auth';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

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
  error?: string;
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
    return { storage: 'vercel-blob', configured: true };
  }
}

export async function uploadWallpaperImage(
  user: User,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ imageUrl: string; fileSizeBytes: number }> {
  const mime = file.type.toLowerCase();
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[mime];
  if (!ext) {
    throw new Error('Only JPEG, PNG, WebP, and AVIF images are supported.');
  }
  if (file.size <= 0 || file.size > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    throw new Error('Photo must be smaller than 25 MB.');
  }

  const idToken = await user.getIdToken();
  const capability = await detectUploadBackend();

  // In AI Studio local preview (Express server.ts without Vercel Blob), use /api/uploads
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
      fileSizeBytes?: number;
      error?: string;
    };

    if (!uploadRes.ok || !uploadBody.imageUrl) {
      throw new Error(uploadBody.error || 'Failed to upload original image.');
    }

    onProgress?.(100);
    return {
      imageUrl: uploadBody.imageUrl,
      fileSizeBytes: uploadBody.fileSizeBytes ?? file.size,
    };
  }

  if (capability.configured === false) {
    throw new Error(
      capability.error ||
        'Vercel Blob is not connected yet. In your Vercel project, go to Storage → Create Database → Blob, then redeploy.',
    );
  }

  // On Vercel: direct browser-to-Vercel-Blob client upload (supports up to 25 MB via multipart)
  const pathname = `wallpapers/${user.uid}/${generateUploadFilename(ext)}`;
  const blob = await upload(pathname, file, {
    access: 'public',
    handleUploadUrl: '/api/blob-upload',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    contentType: mime,
    multipart: file.size > 4 * 1024 * 1024,
    onUploadProgress: ({ percentage }) => {
      onProgress?.(Math.min(100, Math.round(percentage)));
    },
  });

  return {
    imageUrl: blob.url,
    fileSizeBytes: file.size,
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
    await fetch('/api/blob-delete', {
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
