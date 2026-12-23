export function normalizeFocalLength35mm(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 65535
    ? value
    : null;
}

export function formatRawFocalLength(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const rounded = Number(value.toFixed(3));
  return rounded > 0 ? `${rounded}mm` : null;
}

type Dimensions = { width: number; height: number };

function validDimensions({ width, height }: Dimensions): boolean {
  return Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0;
}

export function formatPhotoAspectRatio(
  stored: Dimensions,
  decoded?: Dimensions,
): string | null {
  const actual = decoded && validDimensions(decoded) ? decoded : undefined;
  const dimensions = validDimensions(stored) ? stored : actual;
  if (!dimensions) return null;

  let { width, height } = dimensions;
  if (actual && Math.sign(width - height) * Math.sign(actual.width - actual.height) < 0) {
    // The decoded image establishes orientation. Preserve the exact ratio from
    // the original dimensions, since preview resizing can round either edge.
    [width, height] = [height, width];
  }

  let divisor = width;
  let remainder = height;
  while (remainder) {
    [divisor, remainder] = [remainder, divisor % remainder];
  }
  return `${width / divisor}:${height / divisor}`;
}

export function getOriginalPhotoFormat(url: string): string | null {
  const mime = /^data:image\/([a-z0-9]+)[;,]/i.exec(url)?.[1];
  const extension = mime ?? /\.([a-z0-9]+)$/i.exec(url.split(/[?#]/, 1)[0])?.[1];
  const format = extension?.toUpperCase();
  if (format === 'JPG') return 'JPEG';
  return format && /^(JPEG|PNG|WEBP|AVIF|GIF|HEIC|HEIF)$/.test(format) ? format : null;
}
