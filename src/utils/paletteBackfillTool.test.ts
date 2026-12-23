import assert from 'node:assert/strict';
import test from 'node:test';
import {
  backfillWallpaperPalettes,
  hasValidWallpaperPalette,
  normalizeColorToneFilter,
} from './paletteExtraction';

test('normalizeColorToneFilter normalizes case/whitespace and falls back to all on malformed input', () => {
  assert.equal(normalizeColorToneFilter(' WARM '), 'warm');
  assert.equal(normalizeColorToneFilter('Pastel'), 'pastel');
  assert.equal(normalizeColorToneFilter('all'), 'all');
  assert.equal(normalizeColorToneFilter('neon'), 'all');
  assert.equal(normalizeColorToneFilter(''), 'all');
  assert.equal(normalizeColorToneFilter(null), 'all');
  assert.equal(normalizeColorToneFilter(undefined), 'all');
  assert.equal(normalizeColorToneFilter(42), 'all');
});

test('hasValidWallpaperPalette rejects empty tones, invalid mixed tones, and malformed swatches', () => {
  assert.equal(hasValidWallpaperPalette({}), false);
  assert.equal(
    hasValidWallpaperPalette({
      tones: [],
      dominantColors: [{ hex: '#1E6FA8', label: 'Cobalt', ratio: 1 }],
    }),
    false,
  );
  assert.equal(
    hasValidWallpaperPalette({
      tones: ['warm', 'invalid-tone'],
      dominantColors: [{ hex: '#1E6FA8', label: 'Cobalt', ratio: 1 }],
    }),
    false,
  );
  assert.equal(
    hasValidWallpaperPalette({
      tones: ['warm'],
      dominantColors: [{ hex: '#123', label: 'Bad', ratio: 1 }],
    }),
    false,
  );
  assert.equal(
    hasValidWallpaperPalette({
      tones: ['cool'],
      dominantColors: [{ hex: '#1E6FA8', label: 'Cobalt', ratio: 1 }],
    }),
    true,
  );

  // Backfill detects mixed invalid tone + empty pixel fallback as needing repair/failure rather than skipping
  const res = backfillWallpaperPalettes([
    {
      id: 'mixed-invalid-tone',
      tones: ['warm', 'bogus'],
      dominantColors: [{ hex: '#1E6FA8', label: 'Cobalt', ratio: 1 }],
      pixels: null,
      width: 0,
      height: 0,
    },
  ]);
  assert.equal(res.skipped, 0);
  assert.equal(res.failed, 1);
});
