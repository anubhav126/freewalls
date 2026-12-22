import { WALLPAPER_CONSTRAINTS } from './wallpaperValidation';

// The caller owns the object URL. The upload always uses the original file.
export async function prepareUploadPreview(file: File) {
  if (!file?.size || file.size > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    throw new Error('Select a non-empty photo up to 25 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { url, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) {
    URL.revokeObjectURL(url);
    if (!/^image\/hei[cf]$/i.test(file.type) && !/\.hei[cf]$/i.test(file.name)) throw error;
  }

  // Only load WASM for HEIF files the browser cannot render. Termination releases its heap.
  const worker = new Worker(new URL('./heicPreview.worker.ts', import.meta.url), { type: 'module' });
  let timeout: number | undefined;
  try {
    const { data, width, height } = await new Promise<{ data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }>(
      (resolve, reject) => {
        timeout = window.setTimeout(() => reject(new Error('HEIC preview timed out.')), 30000);
        worker.onerror = () => reject(new Error('HEIC decoder unavailable.'));
        worker.onmessage = ({ data }) => data?.data ? resolve(data) : reject(new Error('Invalid HEIC image.'));
        worker.postMessage(file);
      },
    );
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Preview canvas unavailable.');
    const bitmap = await createImageBitmap(new ImageData(data, width, height));
    try {
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) throw new Error('Could not encode preview.');
    return { url: URL.createObjectURL(blob), width, height };
  } finally {
    window.clearTimeout(timeout);
    worker.terminate();
  }
}
