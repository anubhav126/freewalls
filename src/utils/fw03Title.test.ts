import assert from 'node:assert/strict';
import test from 'node:test';

import {
  extractDescriptiveFilenameTitle,
  sanitizeTitle,
} from '../lib/imageAnalysis';

test('FW-03 title pipeline preserves intentional titles and rejects filename defaults', () => {
  assert.equal(sanitizeTitle('Original string'), 'Original string');

  const unbrokenTitle = 'A'.repeat(80);
  assert.equal(sanitizeTitle(unbrokenTitle), unbrokenTitle);
  assert.equal(sanitizeTitle('Cafe 2025'), 'Cafe 2025');

  assert.equal(sanitizeTitle('550e8400-e29b-41d4-a716-446655440000'), '');
  assert.equal(sanitizeTitle('01363b0f24dcb28c84ffdfce48ff207dcdb88ea5b0'), '');
  assert.equal(sanitizeTitle('IMG_1234'), '');
  assert.equal(sanitizeTitle('DSC_1234'), '');
});

test('FW-03 cheesecake filename produces a descriptive title suggestion', () => {
  assert.equal(extractDescriptiveFilenameTitle('cheesecake.jpg'), 'Cheesecake');
});
