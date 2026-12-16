export interface GeneratedThumbnail {
  buffer: Uint8Array;
  mime: 'image/webp';
  ext: 'webp';
  width: number;
  height: number;
}

/**
 * Generates a metadata-free compressed WebP thumbnail from an already-cleaned
 * image buffer. Sharp strips all EXIF/XMP/IPTC metadata by default.
 */
export async function generateCleanThumbnail(
  cleanBuffer: Uint8Array,
): Promise<GeneratedThumbnail | null> {
  try {
    const sharpMod = await import('sharp').catch(() => null);
    if (!sharpMod) return null;
    const sharp = sharpMod.default;

    const { data, info } = await sharp(Buffer.from(cleanBuffer))
      .rotate()
      .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: new Uint8Array(data),
      mime: 'image/webp',
      ext: 'webp',
      width: info.width,
      height: info.height,
    };
  } catch {
    return null;
  }
}
