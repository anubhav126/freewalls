import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rules = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

test('firestore.rules uses rules_version 2 and default-deny safety net', () => {
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('every collection in firebase-blueprint.json has an explicit match block in firestore.rules', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.includes('/wallpapers/{wallpaperId}'));
  assert.ok(paths.includes('/users/{userId}'));
  assert.ok(paths.includes('/users/{userId}/favorites/{wallpaperId}'));

  assert.match(rules, /match \/wallpapers\/\{wallpaperId\}/);
  assert.match(rules, /match \/users\/\{userId\}/);
  assert.match(rules, /match \/favorites\/\{wallpaperId\}/);
});

test('Dirty Dozen protections are enforced in rules source', () => {
  // 1 & 2: Verified email & owner UID binding
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /incoming\(\)\.uploaderUid == request\.auth\.uid/);
  // 3: Strict keys allowlist preventing ghost/shadow fields
  assert.match(rules, /data\.keys\(\)\.hasAll\(/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
  // 4: ID poisoning guard
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
  // 5 & 6: Bounded tags array with element type check
  assert.match(rules, /data\.tags is list && data\.tags\.size\(\) >= 1 && data\.tags\.size\(\) <= 8/);
  assert.match(rules, /data\.tags\[0\] is string/);
  // 7: Strict imageUrl path allowlist blocking javascript: and untrusted hosts
  assert.match(rules, /function isValidWallpaperImageUrl\(url\)/);
  assert.match(rules, /isValidWallpaperImageUrl\(data\.imageUrl\)/);
  assert.match(rules, /public\\\\\.blob\\\\\.vercel-storage\\\\\.com/);

  const blueprintRegex = new RegExp(blueprint.entities.Wallpaper.properties.imageUrl.pattern);
  assert.equal(
    blueprintRegex.test(
      'https://abc123def.public.blob.vercel-storage.com/wallpapers/user123/spiti-aBcD1234.jpg',
    ),
    true,
  );
  assert.equal(
    blueprintRegex.test(
      'https://firebasestorage.googleapis.com/v0/b/gen-lang-client-0290408139.firebasestorage.app/o/wallpapers%2Fuser123%2Fabc-123.jpg?alt=media&token=999-aaa',
    ),
    true,
  );
  assert.equal(blueprintRegex.test('/api/uploads/7f0effd7-34b0-4290-ad4c-467a6b229171.jpg'), true);
  assert.equal(blueprintRegex.test('javascript:alert(1)'), false);
  assert.equal(blueprintRegex.test('https://evil.example.com/photo.jpg'), false);
  assert.equal(
    blueprintRegex.test(
      'https://abc123def.public.blob.vercel-storage.com/other-folder/photo.jpg',
    ),
    false,
  );
  assert.equal(
    blueprintRegex.test(
      'https://firebasestorage.googleapis.com/v0/b/other-project.firebasestorage.app/o/wallpapers%2Fu%2Fa.jpg',
    ),
    false,
  );
  // 8: Server timestamp enforcement
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  // 9 & 10: Action-based update with affectedKeys + atomic exists/existsAfter favorite sync
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /!exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\/favorites\/\$\(wallpaperId\)\)/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\/favorites\/\$\(wallpaperId\)\)/);
  // 11: Immutability of uploaderUid, imageUrl, createdAt
  assert.match(rules, /incoming\(\)\.uploaderUid == existing\(\)\.uploaderUid/);
  assert.match(rules, /incoming\(\)\.imageUrl == existing\(\)\.imageUrl/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  // 12: PII & owner-only isolation on users & favorites
  assert.match(rules, /allow get: if isValidId\(userId\) && isOwner\(userId\);/);
  assert.match(rules, /allow list: if false;/);
});

test('previewUrl is optional, subject to the same storage restrictions as thumbnailUrl and owner-editable', () => {
  assert.match(rules, /!\('previewUrl' in data\) \|\| isSafeOptionalThumbnailUrl\(data.previewUrl\)/);
  assert.match(rules, /existing\(\).uploaderUid == request.auth.uid\s*&& incoming\(\).diff\(existing\(\)\).affectedKeys\(\).hasOnly\(\[[^\]]*'previewUrl'/);
  assert.equal((rules.match(/'thumbnailUrl',\s*'previewUrl',/g) ?? []).length, 2);
});

test('public photo counters avoid full-document validation and retain bounded atomic changes', () => {
  const update = rules.slice(rules.indexOf('allow update:'), rules.indexOf('allow delete:'));
  const ownerEdit = update.indexOf('// Action 1:');
  const firstCounter = update.indexOf('// Action 2:');
  assert.ok(ownerEdit > 0 && firstCounter > ownerEdit);
  assert.doesNotMatch(update.slice(0, ownerEdit), /isValidWallpaper/);
  assert.match(update.slice(ownerEdit, firstCounter), /isValidWallpaper\(incoming\(\)\)/);

  const counters = update.slice(firstCounter);
  const branches = counters.split(/\/\/ Action [234]:[^\r\n]*/).slice(1);
  assert.equal(branches.length, 3);
  for (const branch of branches) {
    assert.doesNotMatch(branch, /isValidWallpaper/);
    assert.match(branch, /existing\(\)\.visibility == 'public'/);
    assert.match(branch, /existing\(\)\.status == 'published'/);
  }
  assert.match(branches[0], /hasOnly\(\['favoritesCount', 'updatedAt'\]\)[\s\S]*favoritesCount <= 10000000[\s\S]*favoritesCount \+ 1/);
  assert.match(branches[1], /hasOnly\(\['favoritesCount', 'updatedAt'\]\)[\s\S]*favoritesCount >= 0[\s\S]*favoritesCount - 1/);
  assert.match(branches[2], /hasOnly\(\['downloadsCount', 'updatedAt'\]\)[\s\S]*downloadsCount <= 100000000[\s\S]*downloadsCount \+ 1/);
});

test('optional palette metadata is bounded and writable only through the owner content branch', () => {
  const required = rules.match(/data\.keys\(\)\.hasAll\(\[([\s\S]*?)\]\)/)?.[1] ?? '';
  assert.ok(required.includes("'title'"));
  for (const field of ['dominantColors', 'tones', 'primaryColor']) {
    assert.ok(!required.includes("'" + field + "'"));
  }
  assert.match(rules, /hasOnly\(\['dominantColors', 'tones', 'primaryColor', 'updatedAt'\]\)/);
  assert.match(rules, /!incoming\(\)\.keys\(\)\.hasAny\(\['dominantColors', 'tones', 'primaryColor'\]\)/);
  assert.match(rules, /data\.tones\.size\(\) <= 7/);
  assert.match(rules, /data\.dominantColors\.size\(\) <= 5/);
  assert.match(rules, /isPaletteSwatch\(data\.dominantColors\[4\]\)/);
});
