import { decodeToSharpPipeline, encodeWebp } from './heicDecoder.js';

export type GeneratedThumbnail = Awaited<ReturnType<typeof encodeWebp>>;

/** Backwards-compatible single-size API for older clients. */
export async function generateCleanThumbnail(cleanBuffer: Uint8Array): Promise<GeneratedThumbnail | null> {
  try {
    return await encodeWebp(await decodeToSharpPipeline(cleanBuffer), 720, 80);
  } catch {
    return null;
  }
}

/** Fail closed rather than publishing an unrenderable original without its previews. */
export async function generateCleanDerivatives(cleanBuffer: Uint8Array, contentType?: string) {
  const image = await decodeToSharpPipeline(cleanBuffer, contentType);
  const [thumbnail, preview] = await Promise.all([
    encodeWebp(image, 720, 80),
    encodeWebp(image, 2400, 92),
  ]);
  return { thumbnail, preview };
}
