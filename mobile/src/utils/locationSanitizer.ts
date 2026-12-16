export type CleanableMime = 'image/jpeg' | 'image/heic' | 'image/png' | 'image/webp';
export type CleanableExt = 'jpg' | 'heic' | 'png' | 'webp';

export interface DetectedImageFormat {
  mime: CleanableMime;
  ext: CleanableExt;
}

export interface SanitizedImageResult {
  buffer: Uint8Array;
  mime: CleanableMime;
  ext: CleanableExt;
  strippedFields: string[];
  verified: true;
}

const TAG_GPS_IFD_POINTER = 0x8825;
const TAG_EXIF_IFD_POINTER = 0x8769;
const TAG_IMAGE_DESCRIPTION = 0x010e;
const TAG_USER_COMMENT = 0x9286;

const IPTC_LOCATION_DATASETS = new Set([27, 28, 90, 92, 95, 100, 101]);

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'mif1',
  'msf1',
]);

const XMP_LOCATION_PATTERNS: RegExp[] = [
  /<exif:GPS[A-Za-z0-9_]*\b[^>]*>[\s\S]*?<\/exif:GPS[A-Za-z0-9_]*>/gi,
  /<exif:GPS[A-Za-z0-9_]*\b[^>]*\/>/gi,
  /<exifEX:GPS[A-Za-z0-9_]*\b[^>]*>[\s\S]*?<\/exifEX:GPS[A-Za-z0-9_]*>/gi,
  /<exifEX:GPS[A-Za-z0-9_]*\b[^>]*\/>/gi,
  /<tiff:GPS[A-Za-z0-9_]*\b[^>]*>[\s\S]*?<\/tiff:GPS[A-Za-z0-9_]*>/gi,
  /<photoshop:(?:City|State|Country)\b[^>]*>[\s\S]*?<\/photoshop:(?:City|State|Country)>/gi,
  /<Iptc4xmpCore:(?:Location|CountryCode)\b[^>]*>[\s\S]*?<\/Iptc4xmpCore:(?:Location|CountryCode)>/gi,
  /<Iptc4xmpExt:(?:LocationShown|LocationCreated)\b[^>]*>[\s\S]*?<\/Iptc4xmpExt:(?:LocationShown|LocationCreated)>/gi,
  /<xmp:Location\b[^>]*>[\s\S]*?<\/xmp:Location>/gi,
  /\s+exif:GPS[A-Za-z0-9_]*="[^"]*"/gi,
  /\s+exifEX:GPS[A-Za-z0-9_]*="[^"]*"/gi,
  /\s+tiff:GPS[A-Za-z0-9_]*="[^"]*"/gi,
  /\s+photoshop:(?:City|State|Country)="[^"]*"/gi,
  /\s+Iptc4xmpCore:(?:Location|CountryCode)="[^"]*"/gi,
  /\s+xmp:Location="[^"]*"/gi,
];

const XMP_DETECT_PATTERN =
  /exif:GPS|exifEX:GPS|tiff:GPS|photoshop:(?:City|State|Country)|Iptc4xmpCore:(?:Location|CountryCode)|Iptc4xmpExt:(?:LocationShown|LocationCreated)|xmp:Location/i;

const COORD_TEXT_PATTERN =
  /[-+]?\d{1,3}\.\d{4,}\s*,\s*[-+]?\d{1,3}\.\d{4,}|(?:latitude|longitude)\s*[:=]\s*[-+]?\d/i;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

function readU16LE(buf: Uint8Array, off: number): number {
  return buf[off] | (buf[off + 1] << 8);
}

function readU32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function readU32LE(buf: Uint8Array, off: number): number {
  return (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;
}

function writeU16(buf: Uint8Array, off: number, val: number, le: boolean): void {
  if (le) {
    buf[off] = val & 0xff;
    buf[off + 1] = (val >>> 8) & 0xff;
  } else {
    buf[off] = (val >>> 8) & 0xff;
    buf[off + 1] = val & 0xff;
  }
}

function writeU32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function writeU32LE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
  buf[off + 2] = (val >>> 16) & 0xff;
  buf[off + 3] = (val >>> 24) & 0xff;
}

function readAscii(buf: Uint8Array, off: number, len: number): string {
  const end = Math.min(buf.length, off + len);
  let out = '';
  for (let i = off; i < end; i++) {
    out += String.fromCharCode(buf[i]);
  }
  return out;
}

function decodeUtf8(buf: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(buf);
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function tiffTypeByteSize(type: number): number {
  switch (type) {
    case 1:
    case 2:
    case 6:
    case 7:
      return 1;
    case 3:
    case 8:
      return 2;
    case 4:
    case 9:
    case 11:
      return 4;
    case 5:
    case 10:
    case 12:
      return 8;
    default:
      return 0;
  }
}

function readU16(buf: Uint8Array, off: number, le: boolean): number {
  return le ? readU16LE(buf, off) : readU16BE(buf, off);
}

function readU32(buf: Uint8Array, off: number, le: boolean): number {
  return le ? readU32LE(buf, off) : readU32BE(buf, off);
}

/**
 * Surgically wipes the GPS IFD (tag 0x8825) and its referenced GPS coordinate
 * values in-place within a TIFF/EXIF block without changing the total byte length
 * or shifting any ExifIFD / MakerNote / ISOBMFF offsets.
 */
function wipeGpsInTiffInPlace(
  buf: Uint8Array,
  tiffStart: number,
  tiffEnd: number,
  stripped: string[],
): void {
  if (tiffStart + 8 > tiffEnd) return;

  const bom = readU16BE(buf, tiffStart);
  const le = bom === 0x4949;
  if (!le && bom !== 0x4d4d) return;
  if (readU16(buf, tiffStart + 2, le) !== 0x002a) return;

  const firstIfdRel = readU32(buf, tiffStart + 4, le);
  const visitedIfds = new Set<number>();

  const wipeGpsSubIfd = (gpsIfdAbs: number) => {
    if (gpsIfdAbs < tiffStart || gpsIfdAbs + 2 > tiffEnd) return;
    const count = readU16(buf, gpsIfdAbs, le);
    const tableEnd = gpsIfdAbs + 2 + count * 12 + 4;
    if (tableEnd > tiffEnd) return;

    for (let i = 0; i < count; i++) {
      const entry = gpsIfdAbs + 2 + i * 12;
      const type = readU16(buf, entry + 2, le);
      const valCount = readU32(buf, entry + 4, le);
      const byteLen = tiffTypeByteSize(type) * valCount;
      if (byteLen > 4) {
        const valRel = readU32(buf, entry + 8, le);
        const valAbs = tiffStart + valRel;
        if (valAbs >= tiffStart && valAbs + byteLen <= tiffEnd) {
          buf.fill(0, valAbs, valAbs + byteLen);
        }
      }
    }
    buf.fill(0, gpsIfdAbs, tableEnd);
  };

  const processIfd = (ifdRel: number) => {
    const ifdAbs = tiffStart + ifdRel;
    if (ifdRel === 0 || visitedIfds.has(ifdAbs)) return;
    if (ifdAbs < tiffStart || ifdAbs + 2 > tiffEnd) return;
    visitedIfds.add(ifdAbs);

    let count = readU16(buf, ifdAbs, le);
    const maxEntries = Math.floor((tiffEnd - (ifdAbs + 2)) / 12);
    if (count > maxEntries) count = maxEntries;

    let i = 0;
    while (i < count) {
      const entry = ifdAbs + 2 + i * 12;
      const tag = readU16(buf, entry, le);
      const type = readU16(buf, entry + 2, le);
      const valCount = readU32(buf, entry + 4, le);

      if (tag === TAG_GPS_IFD_POINTER) {
        if (type === 4 || type === 3) {
          const gpsRel =
            type === 4 ? readU32(buf, entry + 8, le) : readU16(buf, entry + 8, le);
          if (gpsRel > 0) {
            wipeGpsSubIfd(tiffStart + gpsRel);
          }
        }
        // Compact remaining IFD entries + trailing nextIfdOffset left by 12 bytes
        const remainingBytes = (count - 1 - i) * 12 + 4;
        if (remainingBytes > 0 && entry + 12 + remainingBytes <= tiffEnd) {
          buf.copyWithin(entry, entry + 12, entry + 12 + remainingBytes);
        }
        const freedAt = entry + Math.max(0, remainingBytes);
        if (freedAt + 12 <= tiffEnd) {
          buf.fill(0, freedAt, freedAt + 12);
        }
        count -= 1;
        writeU16(buf, ifdAbs, count, le);
        stripped.push('EXIF_GPS_IFD');
        continue;
      }

      if (tag === TAG_EXIF_IFD_POINTER && (type === 4 || type === 3)) {
        const subRel =
          type === 4 ? readU32(buf, entry + 8, le) : readU16(buf, entry + 8, le);
        processIfd(subRel);
      } else if (
        (tag === TAG_IMAGE_DESCRIPTION || tag === TAG_USER_COMMENT) &&
        valCount > 4
      ) {
        const valRel = readU32(buf, entry + 8, le);
        const valAbs = tiffStart + valRel;
        if (valAbs >= tiffStart && valAbs + valCount <= tiffEnd) {
          const text = decodeUtf8(buf.subarray(valAbs, valAbs + valCount));
          if (COORD_TEXT_PATTERN.test(text)) {
            buf.fill(0, valAbs, valAbs + valCount);
            stripped.push('EXIF_COORDINATE_TEXT');
          }
        }
      }

      i += 1;
    }

    const nextIfdPos = ifdAbs + 2 + count * 12;
    if (nextIfdPos + 4 <= tiffEnd) {
      const nextIfdRel = readU32(buf, nextIfdPos, le);
      if (nextIfdRel > 0) processIfd(nextIfdRel);
    }
  };

  processIfd(firstIfdRel);
}

function tiffHasGps(buf: Uint8Array, tiffStart: number, tiffEnd: number): boolean {
  if (tiffStart + 8 > tiffEnd) return false;
  const bom = readU16BE(buf, tiffStart);
  const le = bom === 0x4949;
  if (!le && bom !== 0x4d4d) return false;
  if (readU16(buf, tiffStart + 2, le) !== 0x002a) return false;

  const firstIfdRel = readU32(buf, tiffStart + 4, le);
  const visited = new Set<number>();

  const inspectIfd = (ifdRel: number): boolean => {
    const ifdAbs = tiffStart + ifdRel;
    if (ifdRel === 0 || visited.has(ifdAbs)) return false;
    if (ifdAbs < tiffStart || ifdAbs + 2 > tiffEnd) return false;
    visited.add(ifdAbs);

    const count = readU16(buf, ifdAbs, le);
    for (let i = 0; i < count; i++) {
      const entry = ifdAbs + 2 + i * 12;
      if (entry + 12 > tiffEnd) break;
      const tag = readU16(buf, entry, le);
      const type = readU16(buf, entry + 2, le);
      const valCount = readU32(buf, entry + 4, le);

      if (tag === TAG_GPS_IFD_POINTER) return true;
      if (tag === TAG_EXIF_IFD_POINTER && (type === 4 || type === 3)) {
        const subRel =
          type === 4 ? readU32(buf, entry + 8, le) : readU16(buf, entry + 8, le);
        if (inspectIfd(subRel)) return true;
      }
      if ((tag === TAG_IMAGE_DESCRIPTION || tag === TAG_USER_COMMENT) && valCount > 4) {
        const valRel = readU32(buf, entry + 8, le);
        const valAbs = tiffStart + valRel;
        if (valAbs >= tiffStart && valAbs + valCount <= tiffEnd) {
          const text = decodeUtf8(buf.subarray(valAbs, valAbs + valCount));
          if (COORD_TEXT_PATTERN.test(text)) return true;
        }
      }
    }

    const nextIfdPos = ifdAbs + 2 + count * 12;
    if (nextIfdPos + 4 <= tiffEnd) {
      const nextRel = readU32(buf, nextIfdPos, le);
      if (nextRel > 0 && inspectIfd(nextRel)) return true;
    }
    return false;
  };

  return inspectIfd(firstIfdRel);
}

function sanitizeXmpText(
  xml: string,
  preserveByteLength: boolean,
  stripped: string[],
): string {
  let out = xml;
  for (const pat of XMP_LOCATION_PATTERNS) {
    out = out.replace(pat, (match) => {
      stripped.push('XMP_LOCATION');
      if (preserveByteLength) {
        const len = encodeUtf8(match).length;
        return ' '.repeat(len);
      }
      return '';
    });
  }
  return out;
}

function stripIptcLocationFromApp13(
  segmentPayload: Uint8Array,
  stripped: string[],
): Uint8Array | null {
  // Segment payload starts with "Photoshop 3.0\0"
  if (readAscii(segmentPayload, 0, 14) !== 'Photoshop 3.0\0') {
    return segmentPayload;
  }

  const outChunks: Uint8Array[] = [segmentPayload.subarray(0, 14)];
  let pos = 14;

  while (pos + 12 <= segmentPayload.length) {
    if (readAscii(segmentPayload, pos, 4) !== '8BIM') {
      // Unknown APP13 structure — drop entire segment to be safe if location suspected
      return null;
    }
    const resourceId = readU16BE(segmentPayload, pos + 4);
    const nameLen = segmentPayload[pos + 6];
    const nameTotal = 1 + nameLen + ((1 + nameLen) % 2);
    const sizePos = pos + 6 + nameTotal;
    if (sizePos + 4 > segmentPayload.length) break;

    const dataSize = readU32BE(segmentPayload, sizePos);
    const dataStart = sizePos + 4;
    const paddedSize = dataSize + (dataSize % 2);
    const nextPos = dataStart + paddedSize;
    if (nextPos > segmentPayload.length) break;

    if (resourceId === 0x0404) {
      // IPTC-NAA block: strip location datasets
      const iptcData = segmentPayload.subarray(dataStart, dataStart + dataSize);
      const keptIptc: Uint8Array[] = [];
      let p = 0;
      while (p + 5 <= iptcData.length) {
        if (iptcData[p] !== 0x1c) break;
        const record = iptcData[p + 1];
        const dataset = iptcData[p + 2];
        const dsLen = readU16BE(iptcData, p + 3);
        if (p + 5 + dsLen > iptcData.length) break;

        if (record === 2 && IPTC_LOCATION_DATASETS.has(dataset)) {
          stripped.push(`IPTC_2_${dataset}`);
        } else {
          keptIptc.push(iptcData.subarray(p, p + 5 + dsLen));
        }
        p += 5 + dsLen;
      }

      const newIptc = concatBytes(keptIptc);
      if (newIptc.length > 0) {
        const header = segmentPayload.subarray(pos, sizePos);
        const sizeBytes = new Uint8Array(4);
        writeU32BE(sizeBytes, 0, newIptc.length);
        outChunks.push(header, sizeBytes, newIptc);
        if (newIptc.length % 2 === 1) {
          outChunks.push(new Uint8Array([0]));
        }
      }
    } else {
      outChunks.push(segmentPayload.subarray(pos, nextPos));
    }

    pos = nextPos;
  }

  return concatBytes(outChunks);
}

function app13HasIptcLocation(segmentPayload: Uint8Array): boolean {
  if (readAscii(segmentPayload, 0, 14) !== 'Photoshop 3.0\0') return false;
  let pos = 14;
  while (pos + 12 <= segmentPayload.length) {
    if (readAscii(segmentPayload, pos, 4) !== '8BIM') return true;
    const resourceId = readU16BE(segmentPayload, pos + 4);
    const nameLen = segmentPayload[pos + 6];
    const nameTotal = 1 + nameLen + ((1 + nameLen) % 2);
    const sizePos = pos + 6 + nameTotal;
    if (sizePos + 4 > segmentPayload.length) break;
    const dataSize = readU32BE(segmentPayload, sizePos);
    const dataStart = sizePos + 4;
    const nextPos = dataStart + dataSize + (dataSize % 2);
    if (nextPos > segmentPayload.length) break;

    if (resourceId === 0x0404) {
      const iptcData = segmentPayload.subarray(dataStart, dataStart + dataSize);
      let p = 0;
      while (p + 5 <= iptcData.length) {
        if (iptcData[p] !== 0x1c) break;
        const record = iptcData[p + 1];
        const dataset = iptcData[p + 2];
        const dsLen = readU16BE(iptcData, p + 3);
        if (p + 5 + dsLen > iptcData.length) break;
        if (record === 2 && IPTC_LOCATION_DATASETS.has(dataset)) return true;
        p += 5 + dsLen;
      }
    }
    pos = nextPos;
  }
  return false;
}

export function detectCleanableImageFormat(buf: Uint8Array): DetectedImageFormat | null {
  if (!buf || buf.length < 16) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  // WebP: RIFF....WEBP
  if (readAscii(buf, 0, 4) === 'RIFF' && readAscii(buf, 8, 4) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }

  // HEIC / HEIF (ISOBMFF ftyp box) — explicitly reject AVIF/AVIS
  if (readAscii(buf, 4, 4) === 'ftyp') {
    const ftypSize = readU32BE(buf, 0);
    if (ftypSize >= 16 && ftypSize <= Math.min(buf.length, 256)) {
      const major = readAscii(buf, 8, 4).toLowerCase();
      if (major === 'avif' || major === 'avis') {
        return null;
      }
      const compatBrands: string[] = [];
      for (let off = 16; off + 4 <= ftypSize; off += 4) {
        compatBrands.push(readAscii(buf, off, 4).toLowerCase());
      }
      if (!HEIC_BRANDS.has(major) && compatBrands.some((b) => b === 'avif' || b === 'avis')) {
        return null;
      }
      if (HEIC_BRANDS.has(major) || compatBrands.some((b) => HEIC_BRANDS.has(b))) {
        return { mime: 'image/heic', ext: 'heic' };
      }
    }
  }

  return null;
}

function sanitizeJpeg(input: Uint8Array, stripped: string[]): Uint8Array {
  const buf = new Uint8Array(input);
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new Error('Corrupt JPEG header.');
  }

  const chunks: Uint8Array[] = [buf.subarray(0, 2)];
  let offset = 2;
  let sawSos = false;
  let sawSof = false;

  while (offset + 2 <= buf.length) {
    if (buf[offset] !== 0xff) {
      throw new Error('Corrupt JPEG marker stream.');
    }
    while (offset + 1 < buf.length && buf[offset + 1] === 0xff) {
      offset += 1;
    }
    if (offset + 1 >= buf.length) break;

    const marker = buf[offset + 1];
    if (marker === 0xda) {
      // SOS: keep exact compressed image stream through EOI
      sawSos = true;
      chunks.push(buf.subarray(offset));
      break;
    }
    if (marker === 0xd9) {
      chunks.push(buf.subarray(offset, offset + 2));
      offset += 2;
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(buf.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }

    if (offset + 4 > buf.length) {
      throw new Error('Truncated JPEG segment.');
    }
    const segLen = readU16BE(buf, offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) {
      throw new Error('Invalid JPEG segment length.');
    }

    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      sawSof = true;
    }

    const payloadStart = offset + 4;
    const payloadEnd = offset + 2 + segLen;
    const payload = buf.subarray(payloadStart, payloadEnd);

    if (marker === 0xe1 && payload.length >= 6 && readAscii(payload, 0, 6) === 'Exif\0\0') {
      wipeGpsInTiffInPlace(buf, payloadStart + 6, payloadEnd, stripped);
      chunks.push(buf.subarray(offset, payloadEnd));
    } else if (
      marker === 0xe1 &&
      payload.length >= 29 &&
      readAscii(payload, 0, 29) === 'http://ns.adobe.com/xap/1.0/\0'
    ) {
      const header = payload.subarray(0, 29);
      const xml = decodeUtf8(payload.subarray(29));
      const cleanXml = sanitizeXmpText(xml, false, stripped);
      const cleanXmlBytes = encodeUtf8(cleanXml);
      const newSegLen = 2 + header.length + cleanXmlBytes.length;
      if (newSegLen <= 65535) {
        const segHdr = new Uint8Array([0xff, 0xe1, (newSegLen >>> 8) & 0xff, newSegLen & 0xff]);
        chunks.push(segHdr, header, cleanXmlBytes);
      } else {
        // Fallback: replace in-place keeping byte length
        const paddedXml = encodeUtf8(sanitizeXmpText(xml, true, stripped));
        const segHdr = new Uint8Array([0xff, 0xe1, (segLen >>> 8) & 0xff, segLen & 0xff]);
        chunks.push(segHdr, header, paddedXml);
      }
    } else if (marker === 0xed && readAscii(payload, 0, 14) === 'Photoshop 3.0\0') {
      const cleanedApp13 = stripIptcLocationFromApp13(payload, stripped);
      if (cleanedApp13 && cleanedApp13.length + 2 <= 65535) {
        const newSegLen = 2 + cleanedApp13.length;
        const segHdr = new Uint8Array([0xff, 0xed, (newSegLen >>> 8) & 0xff, newSegLen & 0xff]);
        chunks.push(segHdr, cleanedApp13);
      }
    } else {
      chunks.push(buf.subarray(offset, payloadEnd));
    }

    offset = payloadEnd;
  }

  if (!sawSos || !sawSof) {
    throw new Error('Corrupt or incomplete JPEG image.');
  }

  return concatBytes(chunks);
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcVal = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crcVal);
  return out;
}

function sanitizePng(input: Uint8Array, stripped: string[]): Uint8Array {
  if (input.length < 33) throw new Error('Corrupt PNG file.');
  const chunks: Uint8Array[] = [input.subarray(0, 8)];
  let offset = 8;
  let sawIhdr = false;
  let sawIdat = false;
  let sawIend = false;

  while (offset + 12 <= input.length) {
    const len = readU32BE(input, offset);
    if (offset + 12 + len > input.length) {
      throw new Error('Truncated PNG chunk.');
    }
    const type = readAscii(input, offset + 4, 4);
    const data = new Uint8Array(input.subarray(offset + 8, offset + 8 + len));

    if (offset === 8 && type !== 'IHDR') {
      throw new Error('PNG missing IHDR header.');
    }
    if (type === 'IHDR') sawIhdr = true;
    if (type === 'IDAT') sawIdat = true;

    if (type === 'eXIf') {
      wipeGpsInTiffInPlace(data, 0, data.length, stripped);
      chunks.push(makePngChunk('eXIf', data));
    } else if (type === 'tEXt' || type === 'iTXt') {
      const rawText = decodeUtf8(data);
      const nullIdx = data.indexOf(0);
      const keyword = nullIdx > 0 ? readAscii(data, 0, nullIdx) : '';
      const isCompressedItxt =
        type === 'iTXt' && nullIdx >= 0 && nullIdx + 1 < data.length && data[nullIdx + 1] === 1;

      if (isCompressedItxt && /^(XML:com\.adobe\.xmp|raw profile type|location|gps|latitude|longitude)/i.test(keyword)) {
        stripped.push('PNG_COMPRESSED_ITXT_LOCATION');
      } else if (XMP_DETECT_PATTERN.test(rawText) || COORD_TEXT_PATTERN.test(rawText)) {
        if (rawText.startsWith('XML:com.adobe.xmp')) {
          const clean = sanitizeXmpText(rawText, false, stripped);
          chunks.push(makePngChunk(type, encodeUtf8(clean)));
        } else {
          stripped.push('PNG_TEXT_LOCATION');
        }
      } else {
        chunks.push(input.subarray(offset, offset + 12 + len));
      }
    } else if (type === 'zTXt') {
      const nullIdx = data.indexOf(0);
      const keyword = nullIdx > 0 ? readAscii(data, 0, nullIdx) : '';
      if (/^(XML:com\.adobe\.xmp|raw profile type|location|gps|latitude|longitude)/i.test(keyword)) {
        stripped.push('PNG_ZTXT_LOCATION');
      } else {
        chunks.push(input.subarray(offset, offset + 12 + len));
      }
    } else {
      chunks.push(input.subarray(offset, offset + 12 + len));
    }

    offset += 12 + len;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }

  if (!sawIhdr || !sawIdat || !sawIend) {
    throw new Error('Incomplete or corrupt PNG image.');
  }

  return concatBytes(chunks);
}

function sanitizeWebp(input: Uint8Array, stripped: string[]): Uint8Array {
  if (input.length < 20 || readAscii(input, 0, 4) !== 'RIFF' || readAscii(input, 8, 4) !== 'WEBP') {
    throw new Error('Corrupt WebP file.');
  }

  const riffEnd = Math.min(input.length, 8 + readU32LE(input, 4));
  const bodyChunks: Uint8Array[] = [];
  let offset = 12;
  let sawImagePayload = false;

  while (offset + 8 <= riffEnd) {
    const id = readAscii(input, offset, 4);
    const sz = readU32LE(input, offset + 4);
    const padded = sz + (sz % 2);
    if (offset + 8 + sz > riffEnd) {
      throw new Error('Truncated WebP chunk.');
    }

    if (id === 'VP8 ' || id === 'VP8L' || id === 'ANMF') {
      sawImagePayload = true;
    }

    if (id === 'EXIF') {
      const payload = new Uint8Array(input.subarray(offset + 8, offset + 8 + sz));
      const tiffStart = readAscii(payload, 0, 6) === 'Exif\0\0' ? 6 : 0;
      wipeGpsInTiffInPlace(payload, tiffStart, payload.length, stripped);
      const hdr = new Uint8Array(8);
      hdr.set(encodeUtf8('EXIF'), 0);
      writeU32LE(hdr, 4, payload.length);
      bodyChunks.push(hdr, payload);
      if (payload.length % 2 === 1) bodyChunks.push(new Uint8Array([0]));
    } else if (id === 'XMP ') {
      const xml = decodeUtf8(input.subarray(offset + 8, offset + 8 + sz));
      const cleanBytes = encodeUtf8(sanitizeXmpText(xml, false, stripped));
      const hdr = new Uint8Array(8);
      hdr.set(encodeUtf8('XMP '), 0);
      writeU32LE(hdr, 4, cleanBytes.length);
      bodyChunks.push(hdr, cleanBytes);
      if (cleanBytes.length % 2 === 1) bodyChunks.push(new Uint8Array([0]));
    } else {
      const end = Math.min(riffEnd, offset + 8 + padded);
      bodyChunks.push(input.subarray(offset, end));
    }

    offset += 8 + padded;
  }

  if (!sawImagePayload) {
    throw new Error('WebP image contains no image frames.');
  }

  const body = concatBytes(bodyChunks);
  const out = new Uint8Array(12 + body.length);
  out.set(encodeUtf8('RIFF'), 0);
  writeU32LE(out, 4, 4 + body.length);
  out.set(encodeUtf8('WEBP'), 8);
  out.set(body, 12);
  return out;
}

interface IsoBox {
  type: string;
  start: number;
  headerSize: number;
  end: number;
}

function readIsoBox(buf: Uint8Array, pos: number, limit: number): IsoBox | null {
  if (pos + 8 > limit) return null;
  let size = readU32BE(buf, pos);
  const type = readAscii(buf, pos + 4, 4);
  let headerSize = 8;

  if (size === 1) {
    if (pos + 16 > limit) return null;
    const hi = readU32BE(buf, pos + 8);
    const lo = readU32BE(buf, pos + 12);
    size = hi * 0x100000000 + lo;
    headerSize = 16;
  } else if (size === 0) {
    size = limit - pos;
  }

  if (size < headerSize || pos + size > limit) return null;
  return { type, start: pos, headerSize, end: pos + size };
}

function readUintN(buf: Uint8Array, off: number, size: number): number {
  let val = 0;
  for (let i = 0; i < size; i++) {
    val = val * 256 + buf[off + i];
  }
  return val;
}

interface HeicMetaRanges {
  exifItems: { start: number; end: number }[];
  xmpItems: { start: number; end: number }[];
  gpsAtoms: { start: number; end: number }[];
}

function inspectHeicMetaAndAtoms(buf: Uint8Array): HeicMetaRanges {
  const exifItemIds = new Set<number>();
  const xmpItemIds = new Set<number>();
  const exifItems: { start: number; end: number }[] = [];
  const xmpItems: { start: number; end: number }[] = [];
  const gpsAtoms: { start: number; end: number }[] = [];

  let idatPayloadStart: number | null = null;
  let ilocBox: IsoBox | null = null;

  const parseIinf = (box: IsoBox) => {
    const contentStart = box.start + box.headerSize;
    if (contentStart + 6 > box.end) return;
    const version = buf[contentStart];
    let pos = contentStart + 4;
    const entryCount = version === 0 ? readU16BE(buf, pos) : readU32BE(buf, pos);
    pos += version === 0 ? 2 : 4;

    for (let i = 0; i < entryCount && pos + 8 <= box.end; i++) {
      const infe = readIsoBox(buf, pos, box.end);
      if (!infe) break;
      if (infe.type === 'infe') {
        const cStart = infe.start + infe.headerSize;
        if (cStart + 8 <= infe.end) {
          const infeVer = buf[cStart];
          if (infeVer === 2 || infeVer === 3) {
            const itemId = infeVer === 2 ? readU16BE(buf, cStart + 4) : readU32BE(buf, cStart + 4);
            const itemTypeOff = infeVer === 2 ? cStart + 8 : cStart + 10;
            if (itemTypeOff + 4 <= infe.end) {
              const itemType = readAscii(buf, itemTypeOff, 4);
              const rest = decodeUtf8(buf.subarray(itemTypeOff + 4, infe.end));
              if (itemType === 'Exif') {
                exifItemIds.add(itemId);
              } else if (
                itemType === 'mime' &&
                (rest.includes('application/rdf+xml') || rest.toLowerCase().includes('xmp'))
              ) {
                xmpItemIds.add(itemId);
              }
            }
          }
        }
      }
      pos = infe.end;
    }
  };

  const parseIloc = (box: IsoBox) => {
    const cStart = box.start + box.headerSize;
    if (cStart + 8 > box.end) return;
    const version = buf[cStart];
    const sizesByte1 = buf[cStart + 4];
    const sizesByte2 = buf[cStart + 5];
    const offsetSize = (sizesByte1 >>> 4) & 0x0f;
    const lengthSize = sizesByte1 & 0x0f;
    const baseOffsetSize = (sizesByte2 >>> 4) & 0x0f;
    const indexSize = version === 1 || version === 2 ? sizesByte2 & 0x0f : 0;

    let pos = cStart + 6;
    const itemCount = version < 2 ? readU16BE(buf, pos) : readU32BE(buf, pos);
    pos += version < 2 ? 2 : 4;

    for (let i = 0; i < itemCount && pos < box.end; i++) {
      const itemId = version < 2 ? readU16BE(buf, pos) : readU32BE(buf, pos);
      pos += version < 2 ? 2 : 4;

      let constructionMethod = 0;
      if (version === 1 || version === 2) {
        if (pos + 2 > box.end) throw new Error('Corrupt HEIC iloc box.');
        constructionMethod = readU16BE(buf, pos) & 0x0f;
        pos += 2;
      }

      if (pos + 2 + baseOffsetSize + 2 > box.end) throw new Error('Corrupt HEIC iloc entry.');
      pos += 2; // data_reference_index
      const baseOffset = baseOffsetSize > 0 ? readUintN(buf, pos, baseOffsetSize) : 0;
      pos += baseOffsetSize;

      const extentCount = readU16BE(buf, pos);
      pos += 2;

      const isTracked = exifItemIds.has(itemId) || xmpItemIds.has(itemId);

      for (let e = 0; e < extentCount; e++) {
        if (pos + indexSize + offsetSize + lengthSize > box.end) {
          throw new Error('Truncated HEIC iloc extent.');
        }
        pos += indexSize;
        const extOffset = offsetSize > 0 ? readUintN(buf, pos, offsetSize) : 0;
        pos += offsetSize;
        const extLength = lengthSize > 0 ? readUintN(buf, pos, lengthSize) : 0;
        pos += lengthSize;

        if (isTracked) {
          if (constructionMethod === 2) {
            throw new Error('Unsupported HEIC item construction method for safe stripping.');
          }
          const absStart =
            constructionMethod === 1
              ? (idatPayloadStart ?? -1) + baseOffset + extOffset
              : baseOffset + extOffset;
          const absEnd = absStart + extLength;
          if (absStart < 0 || absEnd > buf.length) {
            throw new Error('Out-of-bounds HEIC metadata extent.');
          }
          if (exifItemIds.has(itemId)) {
            exifItems.push({ start: absStart, end: absEnd });
          } else if (xmpItemIds.has(itemId)) {
            xmpItems.push({ start: absStart, end: absEnd });
          }
        }
      }
    }
  };

  const walkMeta = (metaBox: IsoBox) => {
    // FullBox header = 4 bytes after standard 8/16 box header
    let pos = metaBox.start + metaBox.headerSize + 4;
    while (pos + 8 <= metaBox.end) {
      const child = readIsoBox(buf, pos, metaBox.end);
      if (!child) break;
      if (child.type === 'iinf') parseIinf(child);
      else if (child.type === 'iloc') ilocBox = child;
      else if (child.type === 'idat') idatPayloadStart = child.start + child.headerSize;
      pos = child.end;
    }
  };

  const walkContainer = (start: number, end: number) => {
    let pos = start;
    while (pos + 8 <= end) {
      const box = readIsoBox(buf, pos, end);
      if (!box) break;
      if (box.type === 'meta') {
        walkMeta(box);
      } else if (box.type === 'moov' || box.type === 'udta' || box.type === 'trak') {
        walkContainer(box.start + box.headerSize, box.end);
      } else if (box.type === '\xa9xyz' || box.type === 'loci') {
        gpsAtoms.push({ start: box.start + box.headerSize, end: box.end });
      }
      pos = box.end;
    }
  };

  walkContainer(0, buf.length);
  if (ilocBox) parseIloc(ilocBox);

  return { exifItems, xmpItems, gpsAtoms };
}

function findHeicTiffOffset(buf: Uint8Array, start: number, end: number): number | null {
  if (start + 10 > end) return null;
  // ISO BMFF Exif item starts with 4-byte uint32BE exif_tiff_header_offset + "Exif\0\0" (or direct TIFF)
  const rel = readU32BE(buf, start);
  const candidate = start + 4 + rel;
  if (candidate + 8 <= end) {
    const bom = readU16BE(buf, candidate);
    if (bom === 0x4949 || bom === 0x4d4d) return candidate;
  }
  const exIdx = readAscii(buf, start, Math.min(32, end - start)).indexOf('Exif\0\0');
  if (exIdx >= 0 && start + exIdx + 6 + 8 <= end) {
    return start + exIdx + 6;
  }
  return null;
}

function sanitizeHeic(input: Uint8Array, stripped: string[]): Uint8Array {
  const buf = new Uint8Array(input);
  const firstBox = readIsoBox(buf, 0, buf.length);
  if (!firstBox || firstBox.type !== 'ftyp') {
    throw new Error('Corrupt HEIC container.');
  }

  const { exifItems, xmpItems, gpsAtoms } = inspectHeicMetaAndAtoms(buf);

  for (const item of exifItems) {
    const tiffStart = findHeicTiffOffset(buf, item.start, item.end);
    if (tiffStart === null) {
      throw new Error('Unable to parse HEIC EXIF structure safely.');
    }
    wipeGpsInTiffInPlace(buf, tiffStart, item.end, stripped);
  }

  for (const item of xmpItems) {
    const xml = decodeUtf8(buf.subarray(item.start, item.end));
    const cleanXml = sanitizeXmpText(xml, true, stripped);
    const cleanBytes = encodeUtf8(cleanXml);
    if (cleanBytes.length !== item.end - item.start) {
      // Fallback: blank entire XMP location payload safely if byte lengths diverged
      if (XMP_DETECT_PATTERN.test(xml)) {
        buf.fill(0x20, item.start, item.end);
        stripped.push('HEIC_XMP_LOCATION');
      }
    } else {
      buf.set(cleanBytes, item.start);
    }
  }

  for (const atom of gpsAtoms) {
    buf.fill(0, atom.start, atom.end);
    stripped.push('HEIC_GPS_ATOM');
  }

  return buf;
}

export function verifyNoLocationMetadata(buf: Uint8Array): DetectedImageFormat {
  const detected = detectCleanableImageFormat(buf);
  if (!detected) {
    throw new Error('Unsupported or corrupt image format.');
  }

  if (detected.mime === 'image/jpeg') {
    let offset = 2;
    let sawSos = false;
    while (offset + 2 <= buf.length) {
      if (buf[offset] !== 0xff) throw new Error('Corrupt JPEG verification stream.');
      while (offset + 1 < buf.length && buf[offset + 1] === 0xff) offset += 1;
      if (offset + 1 >= buf.length) break;
      const marker = buf[offset + 1];
      if (marker === 0xda) {
        sawSos = true;
        break;
      }
      if (marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (offset + 4 > buf.length) throw new Error('Truncated JPEG during verification.');
      const segLen = readU16BE(buf, offset + 2);
      if (segLen < 2 || offset + 2 + segLen > buf.length) {
        throw new Error('Invalid JPEG segment during verification.');
      }
      const pStart = offset + 4;
      const pEnd = offset + 2 + segLen;
      const payload = buf.subarray(pStart, pEnd);

      if (marker === 0xe1 && payload.length >= 6 && readAscii(payload, 0, 6) === 'Exif\0\0') {
        if (tiffHasGps(buf, pStart + 6, pEnd)) {
          throw new Error('Location verification failed: EXIF GPS metadata remained in JPEG.');
        }
      } else if (
        marker === 0xe1 &&
        payload.length >= 29 &&
        readAscii(payload, 0, 29) === 'http://ns.adobe.com/xap/1.0/\0'
      ) {
        const xml = decodeUtf8(payload.subarray(29));
        if (XMP_DETECT_PATTERN.test(xml)) {
          throw new Error('Location verification failed: XMP location metadata remained in JPEG.');
        }
      } else if (marker === 0xed && readAscii(payload, 0, 14) === 'Photoshop 3.0\0') {
        if (app13HasIptcLocation(payload)) {
          throw new Error('Location verification failed: IPTC location metadata remained in JPEG.');
        }
      }
      offset = pEnd;
    }
    if (!sawSos) throw new Error('JPEG missing image scan data.');
    return detected;
  }

  if (detected.mime === 'image/png') {
    let offset = 8;
    let sawIend = false;
    while (offset + 12 <= buf.length) {
      const len = readU32BE(buf, offset);
      if (offset + 12 + len > buf.length) throw new Error('Truncated PNG during verification.');
      const type = readAscii(buf, offset + 4, 4);
      const data = buf.subarray(offset + 8, offset + 8 + len);
      if (type === 'eXIf' && tiffHasGps(data, 0, data.length)) {
        throw new Error('Location verification failed: EXIF GPS metadata remained in PNG.');
      }
      if (type === 'tEXt' || type === 'iTXt') {
        const txt = decodeUtf8(data);
        const nullIdx = data.indexOf(0);
        const keyword = nullIdx > 0 ? readAscii(data, 0, nullIdx) : '';
        const isCompressedItxt =
          type === 'iTXt' && nullIdx >= 0 && nullIdx + 1 < data.length && data[nullIdx + 1] === 1;
        if (isCompressedItxt && /^(XML:com\.adobe\.xmp|raw profile type|location|gps|latitude|longitude)/i.test(keyword)) {
          throw new Error('Location verification failed: compressed iTXt location chunk remained in PNG.');
        }
        if (XMP_DETECT_PATTERN.test(txt) || COORD_TEXT_PATTERN.test(txt)) {
          throw new Error('Location verification failed: text location metadata remained in PNG.');
        }
      }
      if (type === 'zTXt') {
        const nullIdx = data.indexOf(0);
        const keyword = nullIdx > 0 ? readAscii(data, 0, nullIdx) : '';
        if (/^(XML:com\.adobe\.xmp|raw profile type|location|gps|latitude|longitude)/i.test(keyword)) {
          throw new Error('Location verification failed: zTXt location chunk remained in PNG.');
        }
      }
      offset += 12 + len;
      if (type === 'IEND') {
        sawIend = true;
        break;
      }
    }
    if (!sawIend) throw new Error('PNG missing IEND chunk.');
    return detected;
  }

  if (detected.mime === 'image/webp') {
    const riffEnd = Math.min(buf.length, 8 + readU32LE(buf, 4));
    let offset = 12;
    while (offset + 8 <= riffEnd) {
      const id = readAscii(buf, offset, 4);
      const sz = readU32LE(buf, offset + 4);
      if (offset + 8 + sz > riffEnd) throw new Error('Truncated WebP during verification.');
      const payload = buf.subarray(offset + 8, offset + 8 + sz);
      if (id === 'EXIF') {
        const tiffStart = readAscii(payload, 0, 6) === 'Exif\0\0' ? 6 : 0;
        if (tiffHasGps(payload, tiffStart, payload.length)) {
          throw new Error('Location verification failed: EXIF GPS metadata remained in WebP.');
        }
      } else if (id === 'XMP ') {
        const xml = decodeUtf8(payload);
        if (XMP_DETECT_PATTERN.test(xml)) {
          throw new Error('Location verification failed: XMP location metadata remained in WebP.');
        }
      }
      offset += 8 + sz + (sz % 2);
    }
    return detected;
  }

  // HEIC verification
  const { exifItems, xmpItems, gpsAtoms } = inspectHeicMetaAndAtoms(buf);
  for (const item of exifItems) {
    const tiffStart = findHeicTiffOffset(buf, item.start, item.end);
    if (tiffStart === null || tiffHasGps(buf, tiffStart, item.end)) {
      throw new Error('Location verification failed: EXIF GPS metadata remained in HEIC.');
    }
  }
  for (const item of xmpItems) {
    const xml = decodeUtf8(buf.subarray(item.start, item.end));
    if (XMP_DETECT_PATTERN.test(xml)) {
      throw new Error('Location verification failed: XMP location metadata remained in HEIC.');
    }
  }
  for (const atom of gpsAtoms) {
    for (let i = atom.start; i < atom.end; i++) {
      if (buf[i] !== 0) {
        throw new Error('Location verification failed: QuickTime GPS atom remained in HEIC.');
      }
    }
  }

  return detected;
}

/**
 * Losslessly removes EXIF GPS, XMP location, and IPTC location metadata from
 * JPEG, HEIC, PNG, and WebP buffers without re-encoding image pixels, then
 * re-reads the output buffer to verify zero location metadata remains.
 */
export function sanitizeAndVerifyImage(input: Uint8Array): SanitizedImageResult {
  const detected = detectCleanableImageFormat(input);
  if (!detected) {
    throw new Error(
      'Unsupported or corrupt image format. Only JPEG, HEIC, PNG, and WebP images can be cleaned and published.',
    );
  }

  const strippedFields: string[] = [];
  let cleanBuffer: Uint8Array;

  switch (detected.mime) {
    case 'image/jpeg':
      cleanBuffer = sanitizeJpeg(input, strippedFields);
      break;
    case 'image/png':
      cleanBuffer = sanitizePng(input, strippedFields);
      break;
    case 'image/webp':
      cleanBuffer = sanitizeWebp(input, strippedFields);
      break;
    case 'image/heic':
      cleanBuffer = sanitizeHeic(input, strippedFields);
      break;
  }

  verifyNoLocationMetadata(cleanBuffer);

  return {
    buffer: cleanBuffer,
    mime: detected.mime,
    ext: detected.ext,
    strippedFields: Array.from(new Set(strippedFields)),
    verified: true,
  };
}
