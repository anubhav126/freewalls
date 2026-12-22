# Free Walls — System Architecture & Internal Design

Free Walls is a full-resolution wallpaper archive and photography sharing platform spanning a **React web application** (`src/`), a **Vercel serverless API & edge SEO layer** (`api/`), and a **React Native / Expo mobile client** (`mobile/`). All surfaces share a single **Firebase Auth** identity layer, a single **Cloud Firestore** database, and **Vercel Blob** object storage.

This document explains how the entire system works end to end: topology, data schemas, security invariants, authentication flows, the lossless GPS-stripping media pipeline, web SSR/SEO mechanics, performance optimizations, and mobile internals.

---

## 1. System Topology

```mermaid
flowchart TB
    subgraph Clients["Client Surfaces"]
        Web["Web App (React 19 + Vite SPA)"]
        Crawler["Search Crawlers & Link Unfurlers"]
        Mobile["Mobile App (Expo SDK 58 / React Native)"]
    end

    subgraph Edge["Vercel Routing & Serverless Functions (api/)"]
        Render["api/render.ts (Edge HTML + JSON-LD + SSR)"]
        Sitemap["api/sitemap.ts (Dynamic XML + Image Sitemap)"]
        Thumb["api/thumb.ts (HEIC/HEIF proxy + 320-2400px WebP)"]
        MobileAuth["api/mobile-auth.ts (Expo Go OAuth Relay)"]
        BlobUpload["api/blob-upload.ts (Scoped Client Upload Token)"]
        Process["api/process-upload.ts (Sanitize + Verify + Derivatives)"]
        BlobDelete["api/blob-delete.ts (Owned Blob Cleanup)"]
        Cleanup["api/cleanup-raw.ts (Daily Cron 03:00 UTC)"]
    end

    subgraph Firebase["Firebase Backend (gen-lang-client-0290408139)"]
        Auth["Firebase Auth (Google + Apple)"]
        Firestore["Cloud Firestore (ai-studio-f3941efd-...)"]
    end

    subgraph Storage["Vercel Blob Storage"]
        PrivateBlob["Private Blob Store (raw/)"]
        PublicBlob["Public Blob Store (staging/ & wallpapers/)"]
    end

    Crawler -->|"GET /, /desktop, /phone, /tag/:t, /wallpaper/:id"| Render
    Crawler -->|"GET /sitemap.xml"| Sitemap
    Web -->|"Initial SSR + #__FW_DATA__"| Render
    Render -->|"REST runQuery / GET"| Firestore
    Sitemap -->|"REST runQuery"| Firestore

    Web -->|"Auth, Feed, Favorites, Records"| Auth
    Web -->|"Firestore SDK + Security Rules"| Firestore
    Mobile -->|"OAuth Redirect Relay"| MobileAuth
    MobileAuth -->|"exp:// or freewalls:// #id_token"| Mobile
    Mobile -->|"Auth, Feed, Favorites, Records"| Auth
    Mobile -->|"Firestore SDK + Security Rules"| Firestore

    Web -->|"<= 4 MB RAM upload / > 4 MB staged"| BlobUpload
    Web --> Process
    Mobile -->|"<= 4 MB binary / > 4 MB PUT"| BlobUpload
    Mobile --> Process

    BlobUpload -->|"Verify JWT via Google JWKS"| Auth
    Process -->|"Verify JWT & patch doc"| Auth
    Process -->|"REST PATCH (Service Account)"| Firestore
    Process -->|"Read raw / staging"| PrivateBlob
    Process -->|"Read/Write clean-* & thumb-*"| PublicBlob
    BlobDelete -->|"Verify JWT & delete owned"| PublicBlob
    Cleanup -->|"Expire > 24h raw/ & staging/"| PrivateBlob
    Cleanup --> PublicBlob

    Thumb -->|"Fetch legacy public blob & resize"| PublicBlob
```

### Architectural Principles
1. **Shared live backend, zero duplicate data stores:** Web and mobile write to and read from the exact same Cloud Firestore database (`ai-studio-f3941efd-d52a-40fd-8176-31f02959906f`) and Vercel Blob storage bucket.
2. **Privacy by construction (zero location leaks):** Every uploaded photo passes through a lossless binary metadata sanitizer ([locationSanitizer.ts](file:///d:/Study/freewalls/freewalls/api/_lib/locationSanitizer.ts)) that strips GPS, XMP location, and IPTC location blocks without re-encoding image pixels, then re-parses the output buffer to verify zero location tags remain before the photo can ever become `visibility: 'public'`.
3. **Three media tiers, no raw HEIC rendering:** Gallery cards use a small `thumbnailUrl`, detail views progressively upgrade to a browser-renderable `previewUrl`, and downloads retain the sanitized original `imageUrl`. HEIC/HEIF originals are transcoded through `/api/thumb` or the stored preview derivative, never rendered directly in a browser.
4. **Zero-trust Firestore rules with no privileged client writes:** All client mutations to Firestore are governed directly by [firestore.rules](file:///d:/Study/freewalls/freewalls/firestore.rules); server mutations (background status updates) verify Firebase ID tokens via JWKS and enforce ownership before patching.

---

## 2. Repository Layout

| Path | Role |
| :--- | :--- |
| [index.html](file:///d:/Study/freewalls/freewalls/index.html) | SPA shell containing static favicons, default SEO tags, theme flash-prevention script, and `<!--SEO_*-->` injection markers. |
| [vercel.json](file:///d:/Study/freewalls/freewalls/vercel.json) | Custom route pipeline (`routes` before `filesystem` for `/`, `/desktop`, `/phone`, `/tag/:tag`, `/wallpaper/:id`, `/sitemap.xml`), asset caching headers, and daily raw-blob cleanup cron. |
| [vite.config.ts](file:///d:/Study/freewalls/freewalls/vite.config.ts) | Vite 8 + React + Tailwind v4 config with Rolldown `codeSplitting` groups (`react-vendor`, `firebase-vendor`, `icons-vendor`) and unbundled `src/assets` copying. |
| [server.ts](file:///d:/Study/freewalls/freewalls/server.ts) | Express + Vite dev/preview server implementing local disk sanitization (`/api/uploads`) when running outside Vercel. |
| [firestore.rules](file:///d:/Study/freewalls/freewalls/firestore.rules) & [firebase-blueprint.json](file:///d:/Study/freewalls/freewalls/firebase-blueprint.json) | Canonical Firestore schema and security rules enforcing the "Dirty Dozen" invariants (tested by [firestore.rules.test.ts](file:///d:/Study/freewalls/freewalls/firestore.rules.test.ts)). |
| [public/](file:///d:/Study/freewalls/freewalls/public) | Static assets served directly by CDN: `robots.txt`, `favicon.svg`, `apple-touch-icon.png`, `icon-512.png`, `og-default.png`, `site.webmanifest`. |
| [api/](file:///d:/Study/freewalls/freewalls/api) | Node ESM (`"type": "module"`) Vercel serverless functions for SSR/SEO, image proxying, OAuth relay, and media sanitization. |
| [src/](file:///d:/Study/freewalls/freewalls/src) | Web client (components, Firebase/Blob clients, EXIF parser, AI Vision analyzer, SEO router, filters, tests). |
| [mobile/](file:///d:/Study/freewalls/freewalls/mobile) | Expo SDK 58 / React Native 0.88 client sharing types, filter rules, location sanitizer, and Firebase project configuration. |

---

## 3. Data Model & Firestore Security Architecture

Free Walls uses a **named Cloud Firestore database** (`ai-studio-f3941efd-d52a-40fd-8176-31f02959906f`) inside Firebase project `gen-lang-client-0290408139` ([firebase-applet-config.json](file:///d:/Study/freewalls/freewalls/firebase-applet-config.json)).

### 3.1 Collections & Schemas

#### `/wallpapers/{wallpaperId}`
Stores public gallery items and owner-only in-flight (`processing` / `failed`) records.

| Field | Constraints / Semantics |
| :--- | :--- |
| `uploaderUid` | String (`1..128`, `[a-zA-Z0-9_-]+`). Immutable; must equal `request.auth.uid` on create. |
| `uploaderName`, `uploaderPhotoUrl` | Display attribution (`1..80` chars; photo URL empty or `https://`). No email or raw PII stored publicly. |
| `title`, `description` | `title`: `2..100` chars; `description`: `0..300` chars. |
| `deviceType`, `deviceModel` | `'camera' \| 'phone'` and `2..80` char model name. |
| `shutterSpeed`, `iso`, `aperture`, `focalLength`, `captureSettings` | EXIF strings bounded by `WALLPAPER_CONSTRAINTS` (`32`, `24`, `24`, `24`, `100`). |
| `tags` | Array of `1..8` normalized lowercase slugs (`<= 32` chars each). |
| `imageUrl`, `thumbnailUrl`, `previewUrl` | All URL fields must match `/api/uploads/...`, `*.public.blob.vercel-storage.com/wallpapers/...`, or project Firebase Storage URLs. `previewUrl` is optional for backward compatibility; `imageUrl == ''` is permitted only for private `processing` / `failed` records. |
| `status`, `processingError` | Lifecycle status `'processing' \| 'published' \| 'failed'`; error string `<= 200` chars. |
| `width`, `height`, `fileSizeBytes`, `orientation` | Dimensions `100..20000`, bytes `0..30000000`, `'landscape' \| 'portrait' \| 'square'`. |
| `visibility` | `'public' \| 'private'`. Public gallery queries filter `visibility == 'public'`, and rules require `visibility == 'private'` unless `status` is omitted or `'published'`. |
| `favoritesCount`, `downloadsCount` | Integer counters initialized to `0`. |
| `createdAt`, `updatedAt` | Server timestamps enforced equal to `request.time`. |

> **Query / Index Design:** Neither client nor server issues composite `where('visibility', '==', 'public')` + `orderBy('createdAt')` Firestore queries. Instead, queries fetch up to `80` (client) or `120` (SEO) public docs and sort by `createdAtMs` in memory so deployments never fail on missing composite indexes.

#### `/users/{userId}` and `/users/{userId}/favorites/{wallpaperId}`
- Strictly owner-isolated (`request.auth.uid == userId`, `allow list: if false` on `/users`).
- `/users/{userId}` holds only `uid`, `displayName`, `photoUrl`, `createdAt`, `updatedAt`, provisioned lazily and idempotently by `ensureUserProfile()` (deduplicated via `syncedProfileUids` and `pendingProfileSync`).
- `/users/{userId}/favorites/{wallpaperId}` acts as both the user's synced favorites list and the cryptographic proof gate for `favoritesCount` updates.

### 3.2 Security Rules Enforcement ([firestore.rules](file:///d:/Study/freewalls/freewalls/firestore.rules))
Every write requires `isVerifiedUser()` (`request.auth != null && request.auth.token.email_verified == true`). Updates to `/wallpapers/{wallpaperId}` use **action-based `affectedKeys().hasOnly(...)` validation**:
1. **Owner edit / publish / replace:** Owner can only modify content/metadata/status fields (`uploaderUid` and `createdAt` remain immutable).
2. **Atomic favorite increment/decrement:** Client executes a Firestore `writeBatch` writing/deleting `/users/{uid}/favorites/{wallpaperId}` alongside `favoritesCount: increment(±1)`. Rules verify `favoritesCount == existing ± 1` **and** cross-document existence transitions (`!exists(...) && existsAfter(...)` for `+1`; `exists(...) && !existsAfter(...)` for `-1`).
3. **Download increment:** Any verified signed-in user can increment `downloadsCount` by `+1` without modifying any other content field.

---

## 4. Authentication & Identity Flows

### 4.1 Web Client ([src/lib/firebase.ts](file:///d:/Study/freewalls/freewalls/src/lib/firebase.ts))
- Standard Firebase Web SDK `signInWithPopup(auth, googleProvider)` (`prompt: 'select_account'`), followed by `ensureUserProfile(user)`.

### 4.2 Mobile Client — Expo Go Google OAuth Relay ([googleAuth.ts](file:///d:/Study/freewalls/freewalls/mobile/src/lib/googleAuth.ts) + [api/mobile-auth.ts](file:///d:/Study/freewalls/freewalls/api/mobile-auth.ts))
Running inside **Expo Go** (`StoreClient`) prevents using native custom URL schemes with Google's iOS OAuth client because `makeRedirectUri()` resolves to `exp://<lan-ip>:8081`—which Google OAuth rejects—and Expo removed the legacy `auth.expo.io` proxy. To support Google Sign-In in Expo Go without requiring a paid Apple Developer account or EAS dev build:
1. Mobile generates a random `csrfState` and `nonce` via `expo-crypto`, computes `returnUrl = makeRedirectUri({ path: 'auth-callback' })`, and opens Google OAuth (`response_type=id_token`) inside `WebBrowser.openAuthSessionAsync` with `redirect_uri = https://freewalls.vercel.app/api/mobile-auth` and `state = JSON.stringify({ r: returnUrl, s: csrfState })`.
2. Google redirects back to `/api/mobile-auth#id_token=...&state=...` (keeping the ID token in the URL fragment so Vercel servers never log it).
3. [api/mobile-auth.ts](file:///d:/Study/freewalls/freewalls/api/mobile-auth.ts) serves a lightweight client-side HTML relay that parses `state`, validates that `r` strictly uses the `exp:`, `exps:`, or `freewalls:` protocol (preventing open-redirect abuse), and calls `window.location.replace` to bounce `#state=<csrfState>&id_token=...` back to `returnUrl`.
4. `openAuthSessionAsync` intercepts the `exp://` or `freewalls://` redirect, verifies `returnedState === csrfState`, and signs into Firebase Auth via `GoogleAuthProvider.credential(idToken)` + `signInWithCredential()`.

### 4.3 Mobile Apple Sign-In & Persistent Auth
- On iOS, `App.tsx` checks `AppleAuthentication.isAvailableAsync()`, generates a UUID `rawNonce` + SHA-256 `hashedNonce`, requests full name and email scopes from `expo-apple-authentication`, and completes Firebase auth via `OAuthProvider('apple.com').credential({ idToken, rawNonce })`.
- `mobile/src/lib/firebase.ts` initializes Firebase Auth with `AsyncStorage` persistence (`getReactNativePersistence`) so sessions survive app restarts.

### 4.4 Backend Token Verification ([api/_lib/firebaseServer.ts](file:///d:/Study/freewalls/freewalls/api/_lib/firebaseServer.ts))
Server endpoints (`/api/blob-upload`, `/api/process-upload`, `/api/blob-delete`) verify `Authorization: Bearer <idToken>` statelessly using `jose` (`jwtVerify`) against Google's public JWKS (`securetoken@system.gserviceaccount.com`), enforcing `issuer`, `audience`, valid UID format, and `email_verified === true`.

---

## 5. Two-Step Privacy-First Upload & Media Pipeline

Both web ([src/components/UploadModal.tsx](file:///d:/Study/freewalls/freewalls/src/components/UploadModal.tsx)) and mobile ([mobile/src/components/UploadModal.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/UploadModal.tsx)) use the same two-step lifecycle so no raw, uncleaned photo can ever appear in the public feed.

```mermaid
sequenceDiagram
    participant C as Client (Web / Expo)
    participant AI as EXIF + Gemini Vision
    participant FS as Cloud Firestore
    participant BU as /api/blob-upload
    participant Blob as Vercel Blob (raw/ or staging/)
    participant Proc as /api/process-upload
    participant Pub as Vercel Blob (wallpapers/)

    C->>AI: Select photo -> read EXIF + generate title & tags
    C->>FS: 1. Create doc (status="processing", visibility="private", imageUrl="")
    alt File <= 4 MB
        C->>Proc: 2a. POST raw bytes / FormData directly in RAM
    else File > 4 MB
        opt No PRIVATE_BLOB_READ_WRITE_TOKEN
            C->>C: Pre-strip GPS/XMP/IPTC locally before staging
        end
        C->>BU: 2b. Request scoped 5-min upload token
        BU-->>C: Client upload token
        C->>Blob: Upload to raw/{uid}/... or staging/{uid}/...
        C->>Proc: 2c. POST { rawBlobUrl, wallpaperId }
        Proc->>Blob: Fetch staged bytes
    end
    Proc->>Proc: 3. Lossless sanitizeAndVerifyImage() + decode once + 720px thumb + 2400px preview
    Proc->>Pub: 4. Put clean-{id}.{ext} + thumb-{id}.webp + preview-{id}.webp (immutable 1yr cache)
    Proc->>Blob: Delete raw/staging blob immediately in finally block
    Proc-->>C: Return { imageUrl, thumbnailUrl, previewUrl, fileSizeBytes }
    C->>FS: 5. Update doc (status="published", visibility="public", URLs)
```

### 5.1 Pre-Upload EXIF & AI Analysis
1. **EXIF Extraction:**
   - **Web ([exifParser.ts](file:///d:/Study/freewalls/freewalls/src/utils/exifParser.ts)):** Binary little/big-endian TIFF IFD0/ExifSubIFD parser scanning the first 256 KB of JPEG files for `Make`, `Model`, `ExposureTime`, `FNumber`, `ISOSpeedRatings`, `FocalLength`, and `LensModel`, classifying `phone` vs. `camera` (e.g., distinguishing `Sony Xperia` phones from `Sony ILCE` cameras).
   - **Mobile ([iosExif.ts](file:///d:/Study/freewalls/freewalls/mobile/src/utils/iosExif.ts)):** Normalizes flat and nested `{Exif}` / `{TIFF}` dictionaries from `expo-image-picker`.
2. **Auto-Title & Tagging ([src/lib/imageAnalysis.ts](file:///d:/Study/freewalls/freewalls/src/lib/imageAnalysis.ts), [mobile/src/lib/imageAnalysis.ts](file:///d:/Study/freewalls/freewalls/mobile/src/lib/imageAnalysis.ts)):**
   - Resizes a 512px JPEG preview on canvas (web) or via `expo-image-manipulator` (mobile).
   - If `VITE_GEMINI_API_KEY` / `EXPO_PUBLIC_GEMINI_API_KEY` is configured (or `/api/analyze-image` on mobile), queries `gemini-2.5-flash` with strict JSON instructions forbidding coordinates/addresses.
   - Falls back offline to smart EXIF/scene heuristics (shutter speed $\ge 0.4\text{s}$ → `long-exposure`, high ISO/low light → `night`, wide/telephoto focal length, orientation, and descriptive filename extraction).
   - Web upload defaults are reviewed when a title resembles a UUID, long hex hash, `IMG_####`, `DSC_####`, or another opaque filename. The user can keep an intentional title or replace it with the generated suggestion without losing manual edits.
3. **Browser-Safe HEIC Upload Preview ([src/utils/uploadPreview.ts](file:///d:/Study/freewalls/freewalls/src/utils/uploadPreview.ts)):**
   - Native browser decoding is attempted first. HEIC/HEIF files that cannot be rendered are decoded by `libheif-js` inside a module worker, with the RGBA pixel buffer transferred to the main thread.
   - A bounded DOM canvas creates the JPEG object URL used by the upload form. The worker does not depend on `OffscreenCanvas`, preserving WebKit upload previews while the original file remains unchanged.

### 5.2 Lossless Binary Location Sanitizer ([locationSanitizer.ts](file:///d:/Study/freewalls/freewalls/api/_lib/locationSanitizer.ts))
The sanitizer operates identically on client (for pre-cleaning > 4 MB public-staged files) and server (`/api/process-upload` & `server.ts`), preserving pixel data bit-for-bit and retaining non-location camera EXIF (`ISO`, `FNumber`, `ExposureTime`, `FocalLength`, `Make`, `Model`):

| Format | Sanitization Action | Verification Pass |
| :--- | :--- | :--- |
| **JPEG** | Walks markers from `0xFFD8` until `0xFFDA` (SOS). In `APP1` Exif TIFF IFDs, zeros the `GPSInfoIFDPointer` (`0x8825`) and scrubs coordinate text in `ImageDescription` (`0x010E`) / `UserComment` (`0x9286`). Scrubs XMP GPS/location tags (`exif:GPS*`, `photoshop:City/State/Country`, `Iptc4xmp*`, `xmp:Location`). Strips IPTC location datasets (`27, 28, 90, 92, 95, 100, 101`) in `APP13` (`Photoshop 3.0` / `8BIM`) and `COM` coordinate strings. | Re-parses markers and verifies zero `0x8825` pointers, zero XMP location tags, zero IPTC location datasets, and zero coordinate patterns. |
| **PNG** | Parses chunks with CRC-32 recalculation. Rebuilds `eXIf` chunks without GPS IFD entries; drops `zTXt`/`iTXt` compressed location chunks; scrubs `tEXt`/`iTXt` text chunks matching XMP or coordinate patterns. | Re-parses chunks up to `IEND` verifying clean `eXIf` and text chunks. |
| **WebP** | Parses RIFF chunks (`VP8X` flags updated cleanly). Strips `0x8825` GPS IFD from `EXIF` chunk and scrubs `XMP ` XML chunk. | Re-parses RIFF chunks verifying zero GPS/XMP location data. |
| **HEIC / HEIF** | Parses ISOBMFF boxes (`ftyp`, `meta`, `iinf`, `iloc`, `mdat`, `moov`/`udta`/`meta`). In-place scrubs `Exif` TIFF `0x8825` pointers, space-pads XMP GPS XML items, and zero-fills QuickTime GPS atoms (`©xyz`, `loci`, `udta` GPS keys) so `mdat` offsets remain valid without re-muxing. | Re-inspects all `Exif`, `XMP`, and QuickTime location boxes to prove zero non-zero GPS bytes remain. |

### 5.3 Derivative Generation, Replacement & Orphan Cleanup
- **HEIC-aware decoder ([heicDecoder.ts](file:///d:/Study/freewalls/freewalls/api/_lib/heicDecoder.ts)):** Uses prebuilt Sharp for normal formats and loads `libheif-js/wasm-bundle.js` only for HEIC/HEIF. It validates dimensions/pixel limits, decodes HEVC pixels once, applies container or EXIF orientation, and exposes a reusable Sharp pipeline.
- **Derivative generator ([thumbnailer.ts](file:///d:/Study/freewalls/freewalls/api/_lib/thumbnailer.ts)):** Generates a metadata-free `720×720` thumbnail (`quality: 80`) and a higher-quality `2400×2400` display preview (`quality: 92`) from the same decoded pipeline. The upload path fails closed if either derivative cannot be produced.
- **Upload commit:** `/api/process-upload` saves the clean original, thumbnail, and preview with `Promise.allSettled`, deletes partial uploads on failure, and writes all three URLs to the processing record only after every save succeeds.
- **Replacement & repair:** Replace Photo creates a new original + both derivatives, updates the record, and deletes previous `imageUrl` / `thumbnailUrl` / `previewUrl` only after success. `previewRepair.ts` provides an idempotent dry-run repair path for older records.
- **Delete ([api/blob-delete.ts](file:///d:/Study/freewalls/freewalls/api/blob-delete.ts)):** Verifies the caller's Firebase UID owns `/wallpapers/{uid}/...` before deleting from Vercel Blob.
- **Orphan Sweeper ([api/cleanup-raw.ts](file:///d:/Study/freewalls/freewalls/api/cleanup-raw.ts)):** Runs daily at `03:00 UTC` via Vercel Cron (`vercel.json`) to delete abandoned `raw/` or `staging/` blobs older than 24 hours.

> **Node ESM Requirement:** Because root [package.json](file:///d:/Study/freewalls/freewalls/package.json) declares `"type": "module"`, every relative import across `api/*.ts` and `server.ts` must include an explicit `.js` extension (e.g., `./_lib/firebaseServer.js`) so Vercel's Node ESM runtime resolves modules without `FUNCTION_INVOCATION_FAILED`.

---

## 6. Web Client Architecture, Performance & SEO

### 6.1 Vercel Edge Routing & Server-Side SEO ([vercel.json](file:///d:/Study/freewalls/freewalls/vercel.json), [api/render.ts](file:///d:/Study/freewalls/freewalls/api/render.ts), [api/sitemap.ts](file:///d:/Study/freewalls/freewalls/api/sitemap.ts))
Because `vite build` outputs a static `dist/index.html`, standard Vercel `rewrites` would be bypassed by filesystem precedence on `/`. Instead, [vercel.json](file:///d:/Study/freewalls/freewalls/vercel.json) uses ordered `routes` **before** `{ "handle": "filesystem" }`:
- `GET /sitemap.xml` → `/api/sitemap` (dynamic XML + Google `<image:image>` sitemap covering `/`, `/desktop`, `/phone`, top `/tag/:tag`, and every public `/wallpaper/:id`).
- `GET /`, `/desktop`, `/phone`, `/tag/:tag`, `/wallpaper/:id` → `/api/render` (edge-cached HTML `s-maxage=300, stale-while-revalidate=3600`).
- `{ "handle": "filesystem" }` serves `public/` static files (`robots.txt`, `favicon.svg`, `apple-touch-icon.png`, `icon-512.png`, `og-default.png`, `site.webmanifest`), `/assets/*` (with 1-year `immutable` caching), `/index.html`, and all `/api/*` endpoints.

**What `api/render.ts` injects per request:**
1. Route-specific `<title>`, `<meta name="description">`, `<link rel="canonical">`, `robots` (`max-image-preview:large`, or `noindex, nofollow` with HTTP `404` for invalid wallpaper IDs), OpenGraph (`og:image` set to the wallpaper or gallery lead image), Twitter Card, and JSON-LD (`WebSite` + `SearchAction`, `CollectionPage`, `ImageGallery`, `ImageObject`, `BreadcrumbList`).
2. `<link rel="preconnect">` for the Vercel Blob CDN origin and `<link rel="preload" as="image" fetchpriority="high">` for the top 3 gallery thumbnails (or detail wallpaper) so image fetching starts before React executes; `vercel.json` bundles `dist/index.html` into `api/render.ts` via `includeFiles` to avoid cold-start self-fetches, while `index.html` loads Google Fonts non-render-blocking (`media="print"` swap).
3. Semantic crawlable HTML inside `<div id="root">` (headings, `<nav>` links, `<article>` cards with `<img>` dimensions/alt text, EXIF `<dl>` metadata, and tag/related links).
4. Safe JSON payload in `<script id="__FW_DATA__" type="application/json">` (HTML-escaped to prevent XSS), giving the browser initial wallpaper data on frame 0 without waiting for the Firestore client SDK.

### 6.2 Client Routing, Performance & UX
- **Zero-dependency History Router ([src/utils/seo.ts](file:///d:/Study/freewalls/freewalls/src/utils/seo.ts), [src/App.tsx](file:///d:/Study/freewalls/freewalls/src/App.tsx)):**
  - Hydrates `#__FW_DATA__` first, falling back to `localStorage` (`freewalls-web-feed-cache-v1`, max 30 items), while refreshing live Firestore in the background with IndexedDB `persistentLocalCache` (`persistentMultipleTabManager`).
  - Signed-in bootstrap runs `fetchUserFavoriteIds` and `fetchUserOwnWallpapers` in parallel with `ensureUserProfile` (cached for 24h in `localStorage`/`AsyncStorage`).
  - Parses `/`, `/desktop`, `/phone`, `/tag/:tag`, `/wallpaper/:id`, `?w=<id>`, and `?q=<search>` into filter/modal state; synchronizes `window.history.pushState`, `popstate`, and `<head>` metadata (`syncDocumentSeo`).
  - Uses real `<a href="...">` links in [Header.tsx](file:///d:/Study/freewalls/freewalls/src/components/Header.tsx), [WallpaperCard.tsx](file:///d:/Study/freewalls/freewalls/src/components/WallpaperCard.tsx), [FilterToolbar.tsx](file:///d:/Study/freewalls/freewalls/src/components/FilterToolbar.tsx), and [WallpaperDetailModal.tsx](file:///d:/Study/freewalls/freewalls/src/components/WallpaperDetailModal.tsx) with unmodified-click interception so crawlers follow links while users get instant SPA transitions.
- **Chunked Balanced Masonry & Responsive Filtering ([WallpaperGrid.tsx](file:///d:/Study/freewalls/freewalls/src/components/WallpaperGrid.tsx), [FilterToolbar.tsx](file:///d:/Study/freewalls/freewalls/src/components/FilterToolbar.tsx)):**
  - Defers search query evaluation with React 19 `useDeferredValue`, supports `/` keyboard shortcut to focus search, renders dismissible active filter chips, and provides a floating scroll-to-top button beyond `600px`.
  - Replaces CSS `columns-*` with balanced masonry blocks (`9` items per block on 3-col desktop, `6` on 1–2 columns), `IntersectionObserver` progressive batching (`18` cards initially, `+18` on scroll), `contentVisibility: 'auto'` on off-screen blocks, and `loading="eager"` + `fetchPriority="high"` on the first block.
- **Edge Thumbnail Proxy & Progressive Media ([api/thumb.ts](file:///d:/Study/freewalls/freewalls/api/thumb.ts), [wallpaperUrls.ts](file:///d:/Study/freewalls/freewalls/src/utils/wallpaperUrls.ts)):**
  - `getWallpaperPreviewUrl` prefers `thumbnailUrl`, then `previewUrl`, and routes legacy public Blob originals through `/api/thumb?url=...&w=720`.
  - `getWallpaperDetailUrl` prefers a browser-renderable original, otherwise uses the stored preview, and converts HEIC/HEIF originals through `/api/thumb?url=...&w=2400`.
  - `viewerMedia.ts` keeps thumbnail, detail, and original candidates distinct, coalesces retries, preserves the last working preview, and never uses raw HEIC as a browser fallback.
- **Code Splitting, Prefetching & Detail UX:**
  - `UploadModal` and `WallpaperDetailModal` are `React.lazy`-loaded on demand; [vite.config.ts](file:///d:/Study/freewalls/freewalls/vite.config.ts) splits `react-vendor`, `firebase-vendor`, and `icons-vendor`, keeping the entry bundle compact (`~55.8 kB` gzip).
  - Top 6 feed previews and adjacent detail Prev/Next thumbnails are warmed via `new Image()`. The detail modal supports `ArrowLeft` / `ArrowRight` navigation, nested accessible dialog focus containment, manual preview retry, clickable photographer/device search filters, and download progress feedback.
  - Gallery cards show exact dimensions, reduced aspect ratio, and crop guidance. Detail headings and card titles use `min-width: 0` + `overflow-wrap: anywhere` to contain unbroken titles. The primary download footer stays visible near the preview and shows original format, dimensions, and size; HEIC can expose a separately labeled JPEG copy when browser conversion is available.

---

## 7. Mobile Client Architecture ([mobile/](file:///d:/Study/freewalls/freewalls/mobile))

Built with **Expo SDK 58**, **React 19.3**, and **React Native 0.88** (`free-walls` / bundle ID `com.freewalls.app`), structured around a single-activity tab state (`explore | favorites | profile`) managed in [mobile/App.tsx](file:///d:/Study/freewalls/freewalls/mobile/App.tsx):

- **Feed Caching & Virtualization:** Hydrates from `AsyncStorage` (`freewalls-mobile-feed-cache-v1`), chunks items into 2-column `MASONRY_BLOCK_SIZE = 6` blocks inside a virtualized `FlatList` (`initialNumToRender={2}`, `windowSize={5}`), defers search via `useDeferredValue`, preloads adjacent Prev/Next previews via `ExpoImage.prefetch`, and renders via `expo-image` (`cachePolicy="memory-disk"`, `priority="high"` on first block).
- **Floating Liquid Glass Navigation ([LiquidGlassNavbar.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/LiquidGlassNavbar.tsx)):** Auto-hides on downward scroll (`navHidden`). Uses iOS native `GlassView` (`expo-glass-effect`) when available and `reduceTransparency` is off, falling back to `BlurView` (`expo-blur`) or solid translucent surfaces, with an animated active indicator pill and center `+` upload trigger.
- **Native UX Components:**
  - [SplashOverlay.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/SplashOverlay.tsx): Viewfinder bracket + spring logo reveal on launch.
  - [SortFilterSheet.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/SortFilterSheet.tsx): Bottom sheet for `Sort by`, `Shot on`, and `Screen Ratio`.
  - [WallpaperDetailModal.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/WallpaperDetailModal.tsx): Prev/Next navigation, native OS `Share.share`, progressive preview-to-detail upgrade, and full-res download directly to the Photos library (`expo-media-library`) with a setup guide banner.
  - [ProfileView.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/ProfileView.tsx): Account hero, creator statistics (`Published`, `Favorites`, `Downloads`, `My Favorites`, `Primary gear`), `My Uploads` grid (showing `processing` / `failed` items), theme preference (`Auto` / `Light` / `Dark`), and haptic feedback toggle (`expo-haptics`).

---

## 8. Design System & Visual Tokens

Both platforms share a monochrome editorial palette built for photography legibility:

| Token | Light Mode | Dark Mode | Purpose |
| :--- | :--- | :--- | :--- |
| Background | `#FAFAFA` | `#09090B` | Primary canvas (`html` / root view) |
| Surface / Card | `#FFFFFF` | `#111114` | Modals, cards, profile panels |
| Elevated Surface | `#F4F4F5` | `#18181B` | Filter chips, segmented controls |
| Border | `#E4E4E7` | `#27272A` | Hairline structural dividers |
| Text / Muted | `#09090B` / `#52525B` | `#F4F4F5` / `#A1A1AA` | High-contrast titles & secondary metadata |
| Accent CTA | `#09090B` (text `#FFFFFF`) | `#F4F4F5` (text `#09090B`) | High-contrast primary actions |
| Semantic Rose | `#E11D48` | `#FB7185` | Favorite heart active state |

- **Web Typography ([src/index.css](file:///d:/Study/freewalls/freewalls/src/index.css)):** `Bricolage Grotesque` (`--font-display`), `DM Sans` (`--font-sans`), and `JetBrains Mono` (`--font-mono` with `tabular-nums` for EXIF & counts). Respects `prefers-reduced-motion` globally and applies subtle dark-mode optical letter-spacing (`0.008em`).
- **Brand Identity ([src/components/BrandLogo.tsx](file:///d:/Study/freewalls/freewalls/src/components/BrandLogo.tsx), [mobile/src/components/BrandLogo.tsx](file:///d:/Study/freewalls/freewalls/mobile/src/components/BrandLogo.tsx)):** Geometric viewfinder frame containing a horizon mountain silhouette and aperture dot, rendered as inline SVG on web and scaled native `View` geometry on mobile.

---

## 9. Local Development, Testing & Deployment

### 9.1 Local Preview Server vs. Production
- **Local (`npm run dev` → [server.ts](file:///d:/Study/freewalls/freewalls/server.ts)):** Runs Express on `PORT` (default `3000`) with Vite middleware in dev (or `dist/` in prod). When `src/lib/blobUpload.ts` probes `GET /api/blob-upload` and gets `{ storage: 'local' }` (because Express intercepts `/api/blob-upload` or Vite falls back), uploads stream via `multer` (25 MB RAM limit) to `POST /api/uploads`, get sanitized by `sanitizeAndVerifyImage` + `generateCleanThumbnail`, and are written to `uploads/` served via `GET /api/uploads/:filename`.
- **Production (Vercel):** Static assets in `dist/` + `api/*.ts` serverless functions + Vercel Blob storage + Firebase Hosting-free Cloud Firestore & Auth.

### 9.2 Environment Variables
- **Vercel Server:**
  - `BLOB_READ_WRITE_TOKEN` (required for public Vercel Blob storage `wallpapers/` and fallback `staging/`).
  - `PRIVATE_BLOB_READ_WRITE_TOKEN` (optional; enables private `raw/` staging for `> 4 MB` uploads before sanitization).
  - `FIREBASE_SERVICE_ACCOUNT_JSON` (optional; enables `/api/process-upload` to `PATCH` Firestore `processing` / `published` / `failed` state directly).
  - `FIREBASE_PROJECT_ID`, `FIREBASE_FIRESTORE_DATABASE_ID`, `CRON_SECRET` (optional overrides / cron auth).
- **Web Build (`Vite`):** `VITE_GEMINI_API_KEY` (optional direct Gemini Vision auto-titling).
- **Mobile (`mobile/.env`):** `EXPO_PUBLIC_API_BASE_URL` (defaults to `https://freewalls.vercel.app`), `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GEMINI_API_KEY` (optional).

### 9.3 Verification Suites
| Check | Command | Coverage |
| :--- | :--- | :--- |
| Web & API TypeScript | `npm run lint` (`tsc --noEmit`) | Type safety across `src/` and `api/` |
| Vercel ESM Resolution | `npx tsc --ignoreConfig --noEmit --module nodenext --moduleResolution nodenext --target es2022 --types node --skipLibCheck api/render.ts api/sitemap.ts` | Guarantees explicit `.js` imports for Vercel `"type": "module"` |
| Mobile TypeScript | `cd mobile && npm run typecheck` | Strict TS check across Expo codebase |
| Web Unit Tests | `npx tsx --test src/utils/*.test.ts` | EXIF, title sanitization, media recovery, dialog focus, URL selection, SEO, filtering, and download metadata |
| Security Rules Audit | `node --test firestore.rules.test.ts` | Schema parity (`firebase-blueprint.json`) & all 12 Dirty Dozen rule assertions |
| Sanitizer Binary Tests | `npx tsx --test mobile/src/utils/locationSanitizer.test.ts` | JPEG, PNG, WebP, HEIC GPS/XMP/IPTC stripping & verification |
| Mobile Utility Tests | `npx tsx --test mobile/src/utils/*.test.ts` | iOS EXIF, title sanitization, location sanitization, filters, and mobile URL selection |
| Production Build | `npm run build` | Vite + Rolldown bundle output and unbundled asset copy |
