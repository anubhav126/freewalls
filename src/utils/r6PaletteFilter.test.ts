import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { COLOR_TONE_OPTIONS, ColorToneFilter } from '../components/ColorToneFilter';
import {
  COLOR_TONES,
  backfillWallpaperPalettes,
  extractPaletteFromImageUrl,
  extractPaletteFromPixels,
  matchesColorToneFilter,
  type PaletteBackfillRecord,
} from './paletteExtraction';
import { buildSearchRouteUrl, parseLocationToRouteState } from './seo';

function createSolidBuffer(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255
): Uint8ClampedArray {
  const buffer = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buffer.length; i += 4) {
    buffer[i] = r;
    buffer[i + 1] = g;
    buffer[i + 2] = b;
    buffer[i + 3] = a;
  }
  return buffer;
}

function createSplitBuffer(
  width: number,
  height: number,
  topColor: [number, number, number],
  bottomColor: [number, number, number],
  topShare = 0.75
): Uint8Array {
  const totalPixels = width * height;
  const splitIndex = Math.floor(totalPixels * topShare);
  const buffer = new Uint8Array(totalPixels * 4);
  for (let p = 0; p < totalPixels; p += 1) {
    const [r, g, b] = p < splitIndex ? topColor : bottomColor;
    const offset = p * 4;
    buffer[offset] = r;
    buffer[offset + 1] = g;
    buffer[offset + 2] = b;
    buffer[offset + 3] = 255;
  }
  return buffer;
}

test('extractPaletteFromPixels classifies warm, cool, dark, monochrome, and pastel buffers deterministically', () => {
  // Warm + vibrant sunset orange (#E85D2A)
  const warmBuf = createSolidBuffer(16, 16, 232, 93, 42);
  const warmPalette = extractPaletteFromPixels(warmBuf, 16, 16);
  assert.ok(warmPalette);
  assert.equal(warmPalette.primaryColor, '#E85D2A');
  assert.ok(warmPalette.tones.includes('warm'));
  assert.ok(warmPalette.tones.includes('vibrant'));
  assert.deepEqual(extractPaletteFromPixels(warmBuf, 16, 16), warmPalette);

  // Cool + vibrant ocean blue (#1E6FA8)
  const coolBuf = createSolidBuffer(16, 16, 30, 111, 168);
  const coolPalette = extractPaletteFromPixels(coolBuf, 16, 16);
  assert.ok(coolPalette);
  assert.equal(coolPalette.primaryColor, '#1E6FA8');
  assert.ok(coolPalette.tones.includes('cool'));
  assert.ok(coolPalette.tones.includes('vibrant'));

  // Dark midnight buffer (#0D1117)
  const darkBuf = createSolidBuffer(12, 12, 13, 17, 23);
  const darkPalette = extractPaletteFromPixels(darkBuf, 12, 12);
  assert.ok(darkPalette);
  assert.equal(darkPalette.primaryColor, '#0D1117');
  assert.ok(darkPalette.tones.includes('dark'));
  assert.ok(darkPalette.tones.includes('monochrome'));

  // Mid-gray monochrome buffer (#808080)
  const monoBuf = createSolidBuffer(12, 12, 128, 128, 128);
  const monoPalette = extractPaletteFromPixels(monoBuf, 12, 12);
  assert.ok(monoPalette);
  assert.deepEqual(monoPalette.tones, ['monochrome']);
  assert.equal(monoPalette.dominantColors[0]?.ratio, 1);

  // Pastel pink buffer (#F7C6D9)
  const pastelBuf = createSolidBuffer(12, 12, 247, 198, 217);
  const pastelPalette = extractPaletteFromPixels(pastelBuf, 12, 12);
  assert.ok(pastelPalette);
  assert.ok(pastelPalette.tones.includes('light'));
  assert.ok(pastelPalette.tones.includes('pastel'));
  assert.ok(pastelPalette.tones.includes('warm'));

  // Multi-swatch split buffer preserves dominant ordering and ratios
  const splitBuf = createSplitBuffer(20, 10, [20, 90, 180], [230, 120, 40], 0.75);
  const splitPalette = extractPaletteFromPixels(splitBuf, 20, 10);
  assert.ok(splitPalette);
  assert.equal(splitPalette.dominantColors.length, 2);
  assert.equal(splitPalette.primaryColor, '#145AB4');
  assert.equal(splitPalette.dominantColors[0]?.ratio, 0.75);
  assert.equal(splitPalette.dominantColors[1]?.ratio, 0.25);
});

test('extractPaletteFromPixels returns null safely on corrupt, empty, mismatched, or transparent buffers', () => {
  assert.equal(extractPaletteFromPixels(null, 10, 10), null);
  assert.equal(extractPaletteFromPixels(undefined, 10, 10), null);
  assert.equal(extractPaletteFromPixels('not-pixels' as unknown as Uint8ClampedArray, 10, 10), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(0), 0, 0), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(40), 10, 0), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(40), -2, 5), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(40), Number.NaN, 5), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(40), 2.5, 4), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(40), Number.POSITIVE_INFINITY, 4), null);

  // Mismatched byte lengths (truncated & oversized)
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(12), 2, 2), null);
  assert.equal(extractPaletteFromPixels(new Uint8ClampedArray(20), 2, 2), null);

  // Fully transparent pixels
  const transparentBuf = createSolidBuffer(8, 8, 255, 0, 0, 0);
  assert.equal(extractPaletteFromPixels(transparentBuf, 8, 8), null);
});

test('matchesColorToneFilter handles all, missing palettes, explicit tones, and derived dominantColors', () => {
  assert.equal(matchesColorToneFilter(null, 'all'), true);
  assert.equal(matchesColorToneFilter(undefined, 'all'), true);
  assert.equal(matchesColorToneFilter(null, 'warm'), false);
  assert.equal(matchesColorToneFilter({}, 'cool'), false);
  assert.equal(matchesColorToneFilter({ dominantColors: [{ hex: 'invalid' }] }, 'dark'), false);

  // Explicit tones take precedence
  assert.equal(matchesColorToneFilter({ tones: ['Warm', 'Vibrant'] }, 'warm'), true);
  assert.equal(matchesColorToneFilter({ tones: ['warm'] }, 'cool'), false);

  // Derived from dominantColors when tones are missing
  assert.equal(
    matchesColorToneFilter({ dominantColors: [{ hex: '#1E6FA8' }] }, 'cool'),
    true
  );
  assert.equal(
    matchesColorToneFilter({ dominantColors: [{ hex: '#1E6FA8' }] }, 'warm'),
    false
  );
});

test('backfillWallpaperPalettes defaults to dryRun=true, skips valid records, and is idempotent', () => {
  const emptyResult = backfillWallpaperPalettes(null);
  assert.equal(emptyResult.dryRun, true);
  assert.equal(emptyResult.total, 0);
  assert.equal(emptyResult.updated, 0);

  const applied: string[] = [];
  const records: PaletteBackfillRecord[] = [
    {
      id: 'already-has-palette',
      tones: ['cool'],
      dominantColors: [{ hex: '#1E6FA8', label: 'Cobalt', ratio: 1 }],
      primaryColor: '#1E6FA8',
    },
    {
      id: 'needs-palette',
      pixels: createSolidBuffer(8, 8, 232, 93, 42),
      width: 8,
      height: 8,
    },
    {
      id: 'corrupt-buffer',
      pixels: new Uint8ClampedArray(3),
      width: 4,
      height: 4,
    },
  ];

  // Dry-run by default: computes updates without calling onUpdate or mutating records
  const dryResult = backfillWallpaperPalettes(records, {
    onUpdate: (id) => applied.push(id),
  });
  assert.equal(dryResult.dryRun, true);
  assert.equal(dryResult.total, 3);
  assert.equal(dryResult.skipped, 1);
  assert.equal(dryResult.updated, 1);
  assert.equal(dryResult.failed, 1);
  assert.equal(dryResult.updates[0]?.id, 'needs-palette');
  assert.equal(dryResult.updates[0]?.palette.primaryColor, '#E85D2A');
  assert.equal(applied.length, 0);

  // Explicit dryRun: false invokes onUpdate; re-running on updated records skips them idempotently
  const writeResult = backfillWallpaperPalettes(records, {
    dryRun: false,
    onUpdate: (id, palette) => {
      applied.push(id);
      const target = records.find((r) => r.id === id);
      if (target) {
        target.tones = palette.tones;
        target.dominantColors = palette.dominantColors;
        target.primaryColor = palette.primaryColor;
      }
    },
  });
  assert.equal(writeResult.dryRun, false);
  assert.deepEqual(applied, ['needs-palette']);

  const secondPass = backfillWallpaperPalettes(records, { dryRun: false });
  assert.equal(secondPass.skipped, 2);
  assert.equal(secondPass.updated, 0);
  assert.equal(secondPass.failed, 1);
});

test('ColorToneFilter renders accessible group, aria-pressed states, swatch dots, labels, Reset, and focus-visible rings', () => {
  const allMarkup = renderToStaticMarkup(
    createElement(ColorToneFilter, {
      value: 'all',
      onChange: () => {},
    })
  );

  assert.match(allMarkup, /role="group"/);
  assert.match(allMarkup, /aria-label="Filter by color tone"/);
  assert.match(allMarkup, /focus-visible:ring-2/);
  assert.equal(COLOR_TONE_OPTIONS.length, COLOR_TONES.length);
  for (const option of COLOR_TONE_OPTIONS) {
    assert.ok(allMarkup.includes(option.label), `Missing label ${option.label}`);
  }
  assert.match(allMarkup, /data-tone-option="all"[^>]*aria-pressed="true"/);
  assert.doesNotMatch(allMarkup, /aria-label="Reset color tone filter"/);

  const warmMarkup = renderToStaticMarkup(
    createElement(ColorToneFilter, {
      value: 'warm',
      onChange: () => {},
    })
  );
  assert.match(warmMarkup, /data-tone-option="warm"[^>]*aria-pressed="true"/);
  assert.match(warmMarkup, /data-tone-option="all"[^>]*aria-pressed="false"/);
  assert.match(warmMarkup, /aria-label="Reset color tone filter"/);
  assert.ok(warmMarkup.includes('>Reset</button>'));

  // Invalid value prop falls back safely to 'all'
  const fallbackMarkup = renderToStaticMarkup(
    createElement(ColorToneFilter, {
      value: 'unknown-tone',
      onChange: () => {},
    })
  );
  assert.match(fallbackMarkup, /data-tone-option="all"[^>]*aria-pressed="true"/);
});

test('URL ?color= persistence round-trips colorTone across reload and browser Back/Forward', () => {
  const url = buildSearchRouteUrl({
    filters: {
      tab: 'explore',
      orientation: 'landscape',
      selectedTag: null,
      searchQuery: 'sunset',
      colorTone: 'warm',
    },
  });
  assert.equal(url, '/desktop?q=sunset&color=warm');

  const parsed = parseLocationToRouteState('/desktop', '?q=sunset&color=warm');
  assert.equal(parsed.orientation, 'landscape');
  assert.equal(parsed.searchQuery, 'sunset');
  assert.equal(parsed.colorTone, 'warm');

  const tagParsed = parseLocationToRouteState('/tag/nature', '?color=PASTEL');
  assert.equal(tagParsed.selectedTag, 'nature');
  assert.equal(tagParsed.colorTone, 'pastel');

  // Invalid or empty color param falls back safely to 'all'
  assert.equal(parseLocationToRouteState('/', '?color=neon').colorTone, 'all');
  assert.equal(parseLocationToRouteState('/', '?color=').colorTone, 'all');

  // 'all' or non-explore tab omits ?color=
  assert.equal(
    buildSearchRouteUrl({
      filters: {
        tab: 'explore',
        orientation: 'all',
        selectedTag: null,
        searchQuery: '',
        colorTone: 'all',
      },
      currentSearch: '?color=warm',
    }),
    '/',
  );
});

test('extractPaletteFromImageUrl fails gracefully without throwing in non-browser or empty-URL cases', async () => {
  assert.equal(await extractPaletteFromImageUrl(''), null);
  assert.equal(await extractPaletteFromImageUrl('   '), null);
  assert.equal(await extractPaletteFromImageUrl('https://example.com/photo.jpg'), null);
});
