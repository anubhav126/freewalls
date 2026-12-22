/// <reference path="./libheif-js.d.ts" />
import type sharp from 'sharp';
import type { LibheifDisplayData, LibheifImage } from 'libheif-js/wasm-bundle.js';
import { detectCleanableImageFormat } from './locationSanitizer.js';

export class MediaDecodeHttpError extends Error {
  constructor(readonly status: 415 | 422 | 500, message: string) {
    super(message);
  }
}

const MAX_PIXELS = 120_000_000;

function validateDimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 20_000 || height > 20_000 || width * height > MAX_PIXELS) {
    throw new MediaDecodeHttpError(422, 'Image dimensions are invalid or exceed the processing limit.');
  }
}

// libheif bakes container transformations into the RGBA output. Apply EXIF
// separately only for files which do not have container transforms.
function hasTransform(bytes: Buffer, start = 0, end = bytes.length, level = 0): boolean {
  const path = ['meta', 'iprp', 'ipco'];
  for (let pos = start; pos + 8 <= end;) {
    const size = bytes.readUInt32BE(pos);
    const type = bytes.toString('ascii', pos + 4, pos + 8);
    if (size < 8 || pos + size > end) return false;
    if (level === path.length && (type === 'irot' || type === 'imir')) return true;
    if (type === path[level] &&
        hasTransform(bytes, pos + (level === 0 ? 12 : 8), pos + size, level + 1)) return true;
    pos += size;
  }
  return false;
}

function orient(image: sharp.Sharp, orientation?: number): sharp.Sharp {
  switch (orientation) {
    case 2: return image.flop();
    case 3: return image.rotate(180);
    case 4: return image.flip();
    case 5: return image.flip().rotate(90);
    case 6: return image.rotate(90);
    case 7: return image.flop().rotate(90);
    case 8: return image.rotate(270);
    default: return image;
  }
}

// Prebuilt Sharp reads HEIF headers but does not ship an HEVC pixel decoder.
// Load WASM only for HEIC, and decode once even when producing both derivatives.
async function decodeHeic(bytes: Buffer, sharpFn: typeof sharp): Promise<sharp.Sharp> {
  const { default: heif } = await import('libheif-js/wasm-bundle.js');
  const decoder = new heif.HeifDecoder();
  let images: LibheifImage[] = [];
  try {
    images = decoder.decode(bytes);
    const primary = images.find(image => image.is_primary?.()) ?? images[0];
    if (!primary) throw new Error('No primary HEIC image');
    const width = primary.get_width();
    const height = primary.get_height();
    validateDimensions(width, height);
    const data = new Uint8ClampedArray(width * height * 4);
    const pixels = await new Promise<LibheifDisplayData | null>(resolve =>
      primary.display({ data, width, height }, resolve));
    if (!pixels || pixels.width !== width || pixels.height !== height || pixels.data.length !== data.length) {
      throw new Error('Invalid HEIC pixel data');
    }
    const image = sharpFn(Buffer.from(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength),
      { raw: { width, height, channels: 4 } });
    if (hasTransform(bytes)) return image;
    const metadata = await sharpFn(bytes).metadata().catch(() => null);
    return orient(image, metadata?.orientation);
  } catch (error) {
    if (error instanceof MediaDecodeHttpError) throw error;
    throw new MediaDecodeHttpError(422, 'HEIC image is corrupt or unreadable.');
  } finally {
    for (const image of images) image.free?.();
    // libheif-js frees the context only at the next decode on this instance.
    const context = (decoder as { decoder?: number }).decoder;
    if (context) (heif as typeof heif & { heif_context_free(ctx: number): void }).heif_context_free(context);
  }
}

export async function decodeToSharpPipeline(input: Uint8Array, contentType = ''): Promise<sharp.Sharp> {
  if (!input?.byteLength) throw new MediaDecodeHttpError(422, 'Image payload is empty.');
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const mime = contentType.split(';')[0].trim().toLowerCase();
  const detected = detectCleanableImageFormat(bytes)?.mime;
  const isAvif = bytes.toString('ascii', 4, 8) === 'ftyp' && /^avi[fs]$/.test(bytes.toString('ascii', 8, 12));
  const kind = isAvif ? 'image/avif' : detected;
  const expected = mime === 'image/jpg' ? 'image/jpeg' : mime === 'image/heif' ? 'image/heic' : mime;
  if (!kind || (expected && !['application/octet-stream', 'binary/octet-stream', kind].includes(expected))) {
    if (!kind && bytes.length < 16 && /^(?:image\/(?:jpeg|png|heic|webp|avif))$/.test(expected)) {
      throw new MediaDecodeHttpError(422, 'Image payload is truncated.');
    }
    throw new MediaDecodeHttpError(415, 'Unsupported or mismatched wallpaper media format.');
  }
  const { default: sharpFn } = await import('sharp');
  if (kind === 'image/heic') return decodeHeic(bytes, sharpFn);
  const image = sharpFn(bytes, { limitInputPixels: MAX_PIXELS });
  const metadata = await image.metadata().catch(() => null);
  if (!metadata) throw new MediaDecodeHttpError(422, 'Image header is corrupt or unreadable.');
  validateDimensions(metadata.width ?? 0, metadata.height ?? 0);
  return image.rotate();
}

export async function encodeWebp(image: sharp.Sharp, width: number, quality: number) {
  try {
    const { data, info } = await image.clone()
      .resize(width, width, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: info.height, mime: 'image/webp' as const, ext: 'webp' as const };
  } catch (error) {
    if (error instanceof Error && /corrupt|truncated|premature end|invalid|bad seek|vipsjpeg|pngload|webpload|heif:/i.test(error.message)) {
      throw new MediaDecodeHttpError(422, 'Image stream is corrupt or truncated.');
    }
    throw error;
  }
}
