# Security Specification — Free Walls Firestore Rules

## 1. Data Invariants

1. **Public Gallery Integrity**: Every document in `/wallpapers/{wallpaperId}` must have `visibility == 'public'`, a valid `uploaderUid` equal to `request.auth.uid` on creation, a verified email token (`request.auth.token.email_verified == true`), bounded string lengths matching `firebase-blueprint.json`, valid `deviceType` (`'camera'` or `'phone'`), bounded `tags` array (1–8 items), and server-enforced `request.time` timestamps.
2. **Owner-Only Profile & PII Isolation**: `/users/{userId}` and `/users/{userId}/favorites/{wallpaperId}` are readable and writable strictly by the authenticated owner (`request.auth.uid == userId`). No raw email addresses or PII are stored in public `/wallpapers`.
3. **Master Gate for Favorites**: A favorite document at `/users/{userId}/favorites/{wallpaperId}` can only be created when the parent `/users/{userId}` document exists and `incoming().userId == userId` and `incoming().wallpaperId == wallpaperId`.
4. **Action-Based Updates & Atomicity**:
   - Only the wallpaper owner can edit metadata fields (`title`, `description`, `deviceType`, `deviceModel`, `captureSettings`, `tags`, `updatedAt`).
   - Any verified signed-in user can increment/decrement `favoritesCount` by exactly `±1`, strictly gated by `existsAfter` / `!existsAfter` on their own `/users/{uid}/favorites/{wallpaperId}` document in the same atomic batch.
   - Any verified signed-in user can increment `downloadsCount` by exactly `+1`.
   - `uploaderUid`, `imageUrl`, `width`, `height`, `fileSizeBytes`, `orientation`, `visibility`, and `createdAt` are immutable after creation.

## 2. The Dirty Dozen Malicious Payloads (All Must Yield PERMISSION_DENIED)

1. **Identity Spoofing on Upload**: Creating `/wallpapers/w1` with `uploaderUid: "other-user-uid"` while authenticated as `user-a`.
2. **Unverified Email Write**: Creating `/wallpapers/w1` when `request.auth.token.email_verified == false`.
3. **Shadow / Ghost Field Injection**: Creating or updating `/wallpapers/w1` with an extra unlisted field `isFeatured: true` or `role: "admin"`.
4. **Path ID Poisoning**: Creating `/wallpapers/bad..id$with/slashes` or a 200-char ID that fails `isValidId()`.
5. **Unbounded Tag Array (Denial of Wallet)**: Creating `/wallpapers/w1` with 25 tags (exceeds max 8) or an empty `tags: []` array.
6. **Non-String Tag Element**: Creating `/wallpapers/w1` with `tags: [12345]`.
7. **Malicious Image URL Scheme**: Creating `/wallpapers/w1` with `imageUrl: "javascript:alert(1)"` or external untrusted host `"https://evil.example/x.jpg"`.
8. **Client-Spoofed Timestamp**: Creating `/wallpapers/w1` with `createdAt` set to a past client date instead of `request.time`.
9. **Unauthorized Metadata Edit**: User B attempting to update `title` or `deviceModel` on User A's wallpaper.
10. **Favorite Count Desync / Inflation**: Incrementing `favoritesCount` by `+10`, or incrementing by `+1` without creating `/users/{uid}/favorites/{wallpaperId}` in the same atomic batch (`existsAfter` fails).
11. **Immutable Field Tampering**: Owner attempting to change `uploaderUid`, `createdAt`, or `imageUrl` during an update.
12. **Cross-User Profile / Favorite Scraping**: User B attempting `get` or `list` on `/users/user-a` or `/users/user-a/favorites`.
