import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCleanableImageFormat,
  sanitizeAndVerifyImage,
  verifyNoLocationMetadata,
} from './locationSanitizer';

function buildTestTiffWithGps(): Uint8Array {
  // Little-endian TIFF block:
  // Header (8 bytes) + IFD0 (4 entries: Make, Orientation, ExifIFD, GPSIFD)
  // + ExifIFD (ExposureTime) + GPSIFD (GPSLatitude) + string/rational payloads
  const buf = new Uint8Array(256);
  const view = new DataView(buf.buffer);

  // 'II' + 0x002A + IFD0 offset 8
  buf[0] = 0x49;
  buf[1] = 0x49;
  view.setUint16(2, 0x002a, true);
  view.setUint32(4, 8, true);

  // IFD0 at 8: 4 entries -> 2 + 4*12 + 4 = 54 bytes (ends at 62)
  view.setUint16(8, 4, true);

  // Entry 0 (offset 10): Make (0x010F), ASCII (2), count 6 ("Apple\0"), offset 150
  view.setUint16(10, 0x010f, true);
  view.setUint16(12, 2, true);
  view.setUint32(14, 6, true);
  view.setUint32(18, 150, true);

  // Entry 1 (offset 22): Orientation (0x0112), SHORT (3), count 1, value 6
  view.setUint16(22, 0x0112, true);
  view.setUint16(24, 3, true);
  view.setUint32(26, 1, true);
  view.setUint16(30, 6, true);

  // Entry 2 (offset 34): ExifIFD (0x8769), LONG (4), count 1, offset 70
  view.setUint16(34, 0x8769, true);
  view.setUint16(36, 4, true);
  view.setUint32(38, 1, true);
  view.setUint32(42, 70, true);

  // Entry 3 (offset 46): GPSIFD (0x8825), LONG (4), count 1, offset 110
  view.setUint16(46, 0x8825, true);
  view.setUint16(48, 4, true);
  view.setUint32(50, 1, true);
  view.setUint32(54, 110, true);

  // Next IFD = 0 at offset 58
  view.setUint32(58, 0, true);

  // ExifIFD at 70: 1 entry (ExposureTime 0x829A, RATIONAL 5, count 1, offset 160)
  view.setUint16(70, 1, true);
  view.setUint16(72, 0x829a, true);
  view.setUint16(74, 5, true);
  view.setUint32(76, 1, true);
  view.setUint32(80, 160, true);
  view.setUint32(84, 0, true);

  // GPSIFD at 110: 1 entry (GPSLatitude 0x0002, RATIONAL 5, count 3, offset 176)
  view.setUint16(110, 1, true);
  view.setUint16(112, 0x0002, true);
  view.setUint16(114, 5, true);
  view.setUint32(116, 3, true);
  view.setUint32(120, 176, true);
  view.setUint32(124, 0, true);

  // Make string "Apple\0" at 150
  buf.set(new TextEncoder().encode('Apple\0'), 150);

  // ExposureTime 1/250 at 160
  view.setUint32(160, 1, true);
  view.setUint32(164, 250, true);

  // GPSLatitude 12 deg 58 min 18 sec at 176 (24 bytes)
  view.setUint32(176, 12, true);
  view.setUint32(180, 1, true);
  view.setUint32(184, 58, true);
  view.setUint32(188, 1, true);
  view.setUint32(192, 18, true);
  view.setUint32(196, 1, true);

  return buf;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function makeJpegSegment(markerByte: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  out[0] = 0xff;
  out[1] = markerByte;
  const len = payload.length + 2;
  out[2] = (len >>> 8) & 0xff;
  out[3] = len & 0xff;
  out.set(payload, 4);
  return out;
}

function buildJpegWithAllLocationTypes(): { jpeg: Uint8Array; scanTail: Uint8Array } {
  const enc = new TextEncoder();
  const tiff = buildTestTiffWithGps();
  const app1Exif = makeJpegSegment(0xe1, concat([enc.encode('Exif\0\0'), tiff]));

  const xmpXml =
    '<x:xmpmeta><rdf:RDF><rdf:Description exif:GPSLatitude="12,58.3N" photoshop:City="Bengaluru"><exif:GPSLongitude>77,35.6E</exif:GPSLongitude></rdf:Description></rdf:RDF></x:xmpmeta>';
  const app1Xmp = makeJpegSegment(
    0xe1,
    concat([enc.encode('http://ns.adobe.com/xap/1.0/\0'), enc.encode(xmpXml)]),
  );

  // APP2 ICC_PROFILE marker
  const iccPayload = concat([enc.encode('ICC_PROFILE\0\x01\x01'), new Uint8Array([1, 2, 3, 4])]);
  const app2Icc = makeJpegSegment(0xe2, iccPayload);

  // APP13 Photoshop 3.0 with IPTC City (2:90) and Copyright (2:116)
  const cityVal = enc.encode('Mysuru');
  const cityDs = concat([new Uint8Array([0x1c, 0x02, 90, 0, cityVal.length]), cityVal]);
  const copyVal = enc.encode('Photographer');
  const copyDs = concat([new Uint8Array([0x1c, 0x02, 116, 0, copyVal.length]), copyVal]);
  const iptcBlock = concat([cityDs, copyDs]);
  const bimSize = new Uint8Array(4);
  new DataView(bimSize.buffer).setUint32(0, iptcBlock.length, false);
  const app13Payload = concat([
    enc.encode('Photoshop 3.0\0'),
    enc.encode('8BIM'),
    new Uint8Array([0x04, 0x04, 0x00, 0x00]),
    bimSize,
    iptcBlock,
    iptcBlock.length % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0),
  ]);
  const app13 = makeJpegSegment(0xed, app13Payload);

  // Minimal SOF0 + SOS + compressed bytes + EOI
  const sof0 = makeJpegSegment(0xc0, new Uint8Array([8, 0, 10, 0, 10, 1, 1, 0x11, 0]));
  const scanTail = concat([
    makeJpegSegment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd, 0xff, 0xd9]),
  ]);

  return {
    jpeg: concat([new Uint8Array([0xff, 0xd8]), app1Exif, app1Xmp, app2Icc, app13, sof0, scanTail]),
    scanTail,
  };
}

function buildIsoBox(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length, false);
  out.set(new TextEncoder().encode(type), 4);
  out.set(body, 8);
  return out;
}

function buildTestHeicWithGps(): Uint8Array {
  const enc = new TextEncoder();
  const ftyp = buildIsoBox('ftyp', concat([enc.encode('heic'), new Uint8Array(4), enc.encode('heicmif1')]));
  const tiff = buildTestTiffWithGps();
  const exifItemPayload = concat([new Uint8Array([0, 0, 0, 6]), enc.encode('Exif\0\0'), tiff]);
  const xmpItemPayload = enc.encode(
    '<x:xmpmeta><rdf:Description exif:GPSLatitude="12,58.3N" photoshop:City="Mysuru" /></x:xmpmeta>',
  );
  const pixelPayload = new Uint8Array([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);

  // Build iinf with 2 infe (version 2) entries: item 1 = Exif, item 2 = mime rdf+xml
  const infe1 = buildIsoBox(
    'infe',
    concat([new Uint8Array([2, 0, 0, 0, 0, 1, 0, 0]), enc.encode('Exif'), new Uint8Array([0])]),
  );
  const infe2 = buildIsoBox(
    'infe',
    concat([
      new Uint8Array([2, 0, 0, 0, 0, 2, 0, 0]),
      enc.encode('mime'),
      new Uint8Array([0]),
      enc.encode('application/rdf+xml\0'),
    ]),
  );
  const iinf = buildIsoBox('iinf', concat([new Uint8Array([0, 0, 0, 0, 0, 2]), infe1, infe2]));

  // Build iloc version 0 (offsetSize=4, lengthSize=4, baseOffsetSize=0), 2 items
  // Compute exact mdat payload offsets after meta!
  const ilocPlaceholder = new Uint8Array(4 + 2 + 2 + 2 * (2 + 2 + 2 + 8));
  const metaPlaceholder = buildIsoBox('meta', concat([new Uint8Array(4), iinf, buildIsoBox('iloc', ilocPlaceholder)]));
  const mdatStart = ftyp.length + metaPlaceholder.length;
  const exifOffset = mdatStart + 8;
  const xmpOffset = exifOffset + exifItemPayload.length;

  const ilocBody = new Uint8Array(4 + 2 + 2 + 2 * (2 + 2 + 2 + 8));
  const ilocView = new DataView(ilocBody.buffer);
  ilocBody[4] = 0x44; // offsetSize=4, lengthSize=4
  ilocBody[5] = 0x00;
  ilocView.setUint16(6, 2, false); // itemCount = 2
  // Item 1 (Exif)
  let p = 8;
  ilocView.setUint16(p, 1, false);
  ilocView.setUint16(p + 2, 0, false);
  ilocView.setUint16(p + 4, 1, false);
  ilocView.setUint32(p + 6, exifOffset, false);
  ilocView.setUint32(p + 10, exifItemPayload.length, false);
  p += 14;
  // Item 2 (XMP)
  ilocView.setUint16(p, 2, false);
  ilocView.setUint16(p + 2, 0, false);
  ilocView.setUint16(p + 4, 1, false);
  ilocView.setUint32(p + 6, xmpOffset, false);
  ilocView.setUint32(p + 10, xmpItemPayload.length, false);

  const iloc = buildIsoBox('iloc', ilocBody);
  const meta = buildIsoBox('meta', concat([new Uint8Array(4), iinf, iloc]));
  const mdat = buildIsoBox('mdat', concat([exifItemPayload, xmpItemPayload, pixelPayload]));

  return concat([ftyp, meta, mdat]);
}

function buildPngWithGps(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length, false);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    return out;
  };
  const ihdr = makeChunk('IHDR', new Uint8Array(13));
  const exif = makeChunk('eXIf', buildTestTiffWithGps());
  const xmp = makeChunk(
    'iTXt',
    new TextEncoder().encode('XML:com.adobe.xmp\0\0\0\0\0<rdf:Description exif:GPSLatitude="12,58.3N" />'),
  );
  const idat = makeChunk('IDAT', new Uint8Array([1, 2, 3, 4]));
  const iend = makeChunk('IEND', new Uint8Array(0));
  return concat([sig, ihdr, exif, xmp, idat, iend]);
}

function buildWebpWithGps(): Uint8Array {
  const enc = new TextEncoder();
  const makeChunk = (id: string, payload: Uint8Array) => {
    const hdr = new Uint8Array(8);
    hdr.set(enc.encode(id), 0);
    new DataView(hdr.buffer).setUint32(4, payload.length, true);
    return payload.length % 2 === 1 ? concat([hdr, payload, new Uint8Array([0])]) : concat([hdr, payload]);
  };
  const vp8 = makeChunk('VP8 ', new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]));
  const exif = makeChunk('EXIF', concat([enc.encode('Exif\0\0'), buildTestTiffWithGps()]));
  const xmp = makeChunk('XMP ', enc.encode('<rdf:Description exif:GPSLongitude="77,35.6E" />'));
  const body = concat([vp8, exif, xmp]);
  const hdr = new Uint8Array(12);
  hdr.set(enc.encode('RIFF'), 0);
  new DataView(hdr.buffer).setUint32(4, 4 + body.length, true);
  hdr.set(enc.encode('WEBP'), 8);
  return concat([hdr, body]);
}

test('sanitizes geotagged JPEG losslessly while preserving ICC, orientation, camera EXIF, and scan data', () => {
  const { jpeg, scanTail } = buildJpegWithAllLocationTypes();
  assert.throws(() => verifyNoLocationMetadata(jpeg));

  const result = sanitizeAndVerifyImage(jpeg);
  assert.equal(result.mime, 'image/jpeg');
  assert.equal(result.verified, true);
  assert.ok(result.strippedFields.includes('EXIF_GPS_IFD'));
  assert.ok(result.strippedFields.includes('XMP_LOCATION'));
  assert.ok(result.strippedFields.includes('IPTC_2_90'));

  const text = new TextDecoder('latin1').decode(result.buffer);
  assert.ok(text.includes('ICC_PROFILE'), 'ICC color profile preserved');
  assert.ok(text.includes('Apple'), 'Camera Make preserved');
  assert.ok(text.includes('Photographer'), 'Non-location IPTC preserved');
  assert.ok(!text.includes('Bengaluru'), 'XMP city stripped');
  assert.ok(!text.includes('Mysuru'), 'IPTC city stripped');

  // Verify compressed pixel scan tail is byte-for-byte identical (no re-encoding)
  const outTail = result.buffer.subarray(result.buffer.length - scanTail.length);
  assert.deepEqual(outTail, scanTail);
});

test('sanitizes geotagged HEIC losslessly without altering pixel payload', () => {
  const heic = buildTestHeicWithGps();
  assert.throws(() => verifyNoLocationMetadata(heic));

  const result = sanitizeAndVerifyImage(heic);
  assert.equal(result.mime, 'image/heic');
  assert.equal(result.verified, true);
  const text = new TextDecoder('latin1').decode(result.buffer);
  assert.ok(text.includes('Apple'), 'HEIC Make preserved');
  assert.ok(!text.includes('Mysuru'), 'HEIC XMP city wiped');
  assert.deepEqual(result.buffer.subarray(result.buffer.length - 6), new Uint8Array([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]));
});

test('sanitizes geotagged PNG and WebP losslessly', () => {
  const png = buildPngWithGps();
  assert.throws(() => verifyNoLocationMetadata(png));
  const cleanPng = sanitizeAndVerifyImage(png);
  assert.equal(cleanPng.mime, 'image/png');
  assert.equal(cleanPng.verified, true);

  const webp = buildWebpWithGps();
  assert.throws(() => verifyNoLocationMetadata(webp));
  const cleanWebp = sanitizeAndVerifyImage(webp);
  assert.equal(cleanWebp.mime, 'image/webp');
  assert.equal(cleanWebp.verified, true);
});

test('handles photo with no EXIF cleanly and rejects corrupt or unsupported formats', () => {
  const minimalJpeg = concat([
    new Uint8Array([0xff, 0xd8]),
    makeJpegSegment(0xc0, new Uint8Array([8, 0, 10, 0, 10, 1, 1, 0x11, 0])),
    makeJpegSegment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array([0x01, 0x02, 0xff, 0xd9]),
  ]);
  const clean = sanitizeAndVerifyImage(minimalJpeg);
  assert.equal(clean.verified, true);
  assert.deepEqual(clean.strippedFields, []);

  // Reject AVIF / unsupported
  const fakeAvif = buildIsoBox('ftyp', new TextEncoder().encode('avif\0\0\0\0avifmif1'));
  assert.equal(detectCleanableImageFormat(fakeAvif), null);
  assert.throws(() => sanitizeAndVerifyImage(fakeAvif));

  // Reject corrupt JPEG
  assert.throws(() => sanitizeAndVerifyImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20])));
});
