# Free Walls — Complete Architectural Map, Internals & Interview Guide

Welcome to **Free Walls** — a full-resolution wallpaper sharing platform built across **Web (React 19 + Vite)**, **Serverless Edge/API (Node/Express/Vercel)**, and **Mobile (React Native + Expo)**, backed by **Firebase Auth**, **Cloud Firestore**, and **Vercel Blob** (with local Express disk storage fallback in dev).

This guide is written so someone seeing the codebase for the first time can understand **what the product does**, **how every layer works internally**, and **how to present the architecture on a resume and in technical interviews**.

---

## 1. Plain-English Product Overview

Free Walls lets photographers upload original desktop and phone photos (JPEG, PNG, WebP, and iPhone HEIC up to 25 MB, up to 5 photos per batch), automatically:
1. **Strips every trace of GPS/location data losslessly** from binary image headers while preserving pixel data and camera settings (model, lens focal length, shutter speed, aperture, ISO).
2. **Generates titles, tags, and color palettes** using Gemini Vision with an offline EXIF + color-mood fallback.
3. **Serves fast, browser-safe previews** (`720px` WebP thumbnails for grids, `2400px` WebP previews for zoom/HEIC viewing, and untouched sanitized originals for full-res downloads & locked aspect-ratio crops).
4. **Shares one live database and auth system** between the Web SPA, SSR SEO pages, and iOS/Android Expo app.

---

## 2. High-Level Architectural Map

```mermaid
flowchart TB
    subgraph Surfaces["1. Client Surfaces"]
        Web["Web App (React 19, Tailwind v4, Vite 8)\nsrc/App.tsx · src/components/"]
        Mobile["Mobile App (Expo SDK 58, React Native 0.88)\nmobile/App.tsx · mobile/src/components/"]
        Bot["Search Engines & Link Previews"]
    end

    subgraph EdgeAPI["2. API & SSR Layer (Vercel Functions api/ OR Express server.ts)"]
        SSR["SSR & Sitemap\napi/render.ts · api/sitemap.ts"]
        Thumb["HEIC/Image Proxy\napi/thumb.ts (Sharp + libheif WASM)"]
        AuthRelay["Expo Go OAuth Relay\napi/mobile-auth.ts"]
        Vision["AI Auto-Titling\napi/analyze-image.ts"]
        UploadGate["Upload Authorization & Sanitizer\napi/blob-upload.ts · api/process-upload.ts"]
        Cleanup["Cleanup & Repair\napi/blob-delete.ts · api/cleanup-raw.ts"]
    end

    subgraph Data["3. Shared Backend & Storage"]
        FBAuth["Firebase Auth (Google + Apple)\nVerified Email JWTs"]
        Firestore["Cloud Firestore (Named DB)\n/wallpapers/{id} · /users/{uid}/favorites/{id}"]
        Blob["Vercel Blob (or local uploads/)\nraw/ (private) · staging/ · wallpapers/"]
    end

    Bot -->|"GET /, /desktop, /phone, /tag/:t, /wallpaper/:id"| SSR
    Web -->|"Frame-0 SSR HTML + #__FW_DATA__"| SSR
    Web -->|"Sign in, Realtime queries, WriteBatch favorites"| FBAuth
    Web -->|"Firestore SDK + Security Rules"| Firestore
    Mobile -->|"OAuth #id_token fragment relay"| AuthRelay
    Mobile -->|"Auth & Firestore SDK"| FBAuth
    Mobile -->|"Firestore SDK + Security Rules"| Firestore
    Web -->|"<= 4 MB RAM or > 4 MB staged PUT"| UploadGate
    Mobile -->|"<= 4 MB binary or > 4 MB staged PUT"| UploadGate
    Web --> Vision
    Mobile --> Vision
    UploadGate -->|"JWKS Verify Token -> Lossless Scrub -> Derivatives"| Blob
    Thumb -->|"Transcode legacy HEIC / resize WebP"| Blob
    SSR -->|"REST runQuery"| Firestore
```

---

## 3. Core Subsystems & How Internals Work

### 3.1 Dual-Client Entry Points (`src/` & `mobile/`)
- **Web (`src/App.tsx`):** Zero-dependency History API router supporting `/`, `/desktop`, `/phone`, `/tag/:tag`, `/photographer/:uid`, `/wallpaper/:id`, and `?q=`. Hydrates immediately from SSR `<script id="__FW_DATA__">` or `localStorage` cache, then syncs live Firestore in the background with IndexedDB offline persistence. Heavy modals (`UploadModal`, `WallpaperDetailModal`) are `React.lazy`-split.
- **Mobile (`mobile/App.tsx`):** Single-screen shell switching `explore | favorites | profile`, hydrated from `AsyncStorage`, rendered in a virtualized 2-column masonry `FlatList` (`expo-image` memory-disk cache) with a floating `LiquidGlassNavbar` (`expo-glass-effect` on iOS with `BlurView` fallback).

### 3.2 Batch Multi-Photo Upload Pipeline (Up to 5 Photos)
Implemented symmetrically in [`src/utils/batchUpload.ts`](../src/utils/batchUpload.ts), [`src/components/UploadModal.tsx`](../src/components/UploadModal.tsx), [`mobile/src/utils/batchUpload.ts`](../mobile/src/utils/batchUpload.ts), and [`mobile/src/components/UploadModal.tsx`](../mobile/src/components/UploadModal.tsx):
1. **Queue Planning (`planBatchAddition`):** Enforces `MAX_BATCH_UPLOADS = 5` across both file picker selection and drag-and-drop (or `1` when retrying an existing failed upload). Any excess files are trimmed cleanly with an inline summary notice.
2. **Isolated Draft State (`items` + `metaMapRef`):** Each queued photo maintains independent preview URL, parsed EXIF, AI analysis job ID / `AbortController`, title, tags, camera metadata, validation errors, stage (`idle | uploading | processing | published | failed`), and Firestore publication draft ID. Removing an item cancels its in-flight analysis and shifts focus deterministically (`nextActiveIndexAfterRemove`).
3. **Two-Step Privacy-First Lifecycle (`processing` -> `published`):**
   - **Step A:** Client creates a **private** Firestore doc (`status: "processing"`, `visibility: "private"`, `imageUrl: ""`) so crashes/disconnects never expose uncleaned photos to public search.
   - **Step B (Media Upload):**
     - Files **<= 4 MB** stream straight into serverless RAM (`/api/process-upload`).
     - Files **> 4 MB** bypass Vercel's 4.5 MB body limit via a short-lived 5-minute client token (`/api/blob-upload`) into `raw/` (private store) — or, if private Blob isn't configured, run the **on-device lossless sanitizer first** before staging in `staging/`.
   - **Step C (Server Worker):** `/api/process-upload` (or `/api/uploads` on Express in local dev) scrubs all location metadata, re-verifies zero GPS remains, decodes pixels once to generate `720px` thumbnail + `2400px` preview WebPs, writes all three files atomically (`Promise.allSettled` with cleanup on partial error), and deletes the temporary `raw/`/`staging/` object in a `finally` block.
   - **Step D (Finalize):** Client promotes the Firestore record to `status: "published"`, `visibility: "public"` with verified CDN URLs + extracted color palette (`dominantColors`, `tones`, `primaryColor`).
4. **Sequential Batch Execution & Partial-Failure Recovery:** Uploading runs sequentially per pending item, selecting the active item live for progress visibility. If photo 1–2 succeed and photo 3 fails, photos 1–2 remain `'published'` (skipped on retry), failed/remaining items stay editable, and the footer switches to `Retry N remaining`.

### 3.3 Lossless Binary Location Sanitizer (`api/_lib/locationSanitizer.ts`)
Unlike naive `canvas.toBlob()` / `sharp().toBuffer()` re-encoding (which degrades image quality and strips useful camera EXIF like shutter speed and ISO), Free Walls parses raw container bytes directly:
- **JPEG:** Walks segments (`0xFFD8`..`0xFFDA`), zeros `GPSInfoIFDPointer` (`0x8825`) in `APP1` TIFF IFDs, scrubs coordinate strings in `ImageDescription`/`UserComment`/`COM`, strips XMP location elements, and removes IPTC location datasets in `APP13`.
- **PNG:** Rebuilds `eXIf` without GPS IFDs, drops compressed `zTXt`/`iTXt` location chunks, scrubs `tEXt` coordinates, and recalculates chunk CRC-32s.
- **WebP:** Parses RIFF chunks, updates `VP8X` flags, strips `0x8825` from `EXIF`, and scrubs `XMP `.
- **HEIC / HEIF:** Parses ISOBMFF boxes (`ftyp`, `meta`, `iinf`, `iloc`, `moov/udta`), zeros `0x8825` pointers, space-pads XMP GPS tags, and zero-fills QuickTime GPS atoms (`©xyz`, `loci`) **in-place** so `mdat` byte offsets remain valid without re-muxing HEVC streams.
- **Fail-Closed Verification:** Every file passes `verifyNoLocationMetadata()` after scrubbing before any public URL is written.

### 3.4 Three-Tier Media Delivery & HEIC Compatibility
- **Why browsers break on iPhone photos:** Chrome/Firefox cannot natively render `.heic` in `<img>`, and loading 12 MB originals into a 30-card masonry grid kills scrolling performance.
- **Solution (`api/_lib/heicDecoder.ts`, `api/_lib/thumbnailer.ts`, `api/thumb.ts`):**
  1. `thumbnailUrl` (`720px` WebP): Rendered on masonry cards.
  2. `previewUrl` (`2400px` WebP): Rendered in full-screen lightbox / detail modal (with on-the-fly `/api/thumb` fallback for legacy HEIC uploads).
  3. `imageUrl` (sanitized original `.jpg`/`.heic`/`.png`/`.webp`): Used exclusively for downloads and locked aspect-ratio desktop/mobile wallpaper crop exports (`cropExport.ts`).

### 3.5 Zero-Trust Cloud Firestore & Rules (`firestore.rules`)
- **No privileged Admin SDK needed on normal client reads/writes:** Clients talk straight to Firestore; rules enforce every invariant:
  - Verified email required (`request.auth.token.email_verified == true`) for all writes.
  - Strict field whitelisting (`affectedKeys().hasOnly(...)`), immutable `uploaderUid` & `createdAt`, URL allowlists (`/api/uploads/...` or `*.public.blob.vercel-storage.com/wallpapers/...`), and `visibility == 'public'` forbidden unless `status == 'published'`.
  - **Atomic Cross-Document Favorites:** Users cannot forge `favoritesCount`; increments/decrements only pass rules inside a Firestore `writeBatch` that simultaneously flips `/users/{uid}/favorites/{wallpaperId}` existence (`!exists(...) && existsAfter(...)` for `+1`, inverse for `-1`).
- **Index-Free Bounded Queries:** Clients query `where('visibility', '==', 'public')` with `limit(80)` and sort/filter in memory so deployments never fail on missing Firestore composite indexes.

### 3.6 Expo Go OAuth Fragment Relay (`api/mobile-auth.ts`)
- Expo Go cannot register a custom scheme (`freewalls://`) in Google's iOS OAuth client and Expo retired `auth.expo.io`.
- Mobile starts an implicit `id_token` flow targeting `https://freewalls.vercel.app/api/mobile-auth` with `{ r: returnUrl, s: csrfState }`.
- Google redirects with `#id_token=...` in the URL **fragment** (so the server never sees or logs the token).
- `api/mobile-auth.ts` renders a minimal JS relay that strictly allowlists `exp:`, `exps:`, and `freewalls:` protocols (blocking open-redirect phishing) and bounces `#id_token` + `state` back to Expo Go, which verifies CSRF `state` and calls `Firebase signInWithCredential`.

### 3.7 Edge SSR & SEO (`api/render.ts`, `api/sitemap.ts`)
- Vercel `routes` intercept `/`, `/desktop`, `/phone`, `/tag/:tag`, `/photographer/:id`, and `/wallpaper/:id` before static files.
- `api/render.ts` queries Firestore via REST, injects route-specific `<title>`, OpenGraph/Twitter tags, `JSON-LD` structured data (`ImageObject`, `ImageGallery`, `BreadcrumbList`), `<link rel="preload">` hints for top thumbnails, crawlable HTML inside `<div id="root">`, and `<script id="__FW_DATA__">` so React hydrates at frame 0 with zero loading flash.

---

## 4. Resume Bullet Points (Pick 3–4 Based on Target Role)

- **Privacy-First Media Pipeline:** Built a cross-platform wallpaper archive (React 19, Expo/React Native, Node/Vercel) featuring a custom lossless binary metadata sanitizer that strips GPS, XMP, and IPTC location blocks from JPEG, PNG, WebP, and HEIC containers in-place without re-encoding image pixels or losing camera EXIF.
- **Full-Stack Upload & Batch Orchestration:** Designed a 2-step `processing` -> `published` upload state machine supporting 5-file batch queues, client-token Blob staging for files > 4 MB to bypass serverless payload limits, per-item EXIF + Gemini Vision auto-tagging, and partial-failure retry recovery.
- **Zero-Trust Security & Atomic State:** Enforced schema validation and cross-document atomic favorite counters in Cloud Firestore Security Rules (`writeBatch` + `existsAfter` assertions), paired with stateless JWKS Firebase ID-token verification on Node ESM serverless APIs.
- **Performance & SSR/SEO:** Engineered Vercel edge HTML injection (`/api/render`) with `<script id="__FW_DATA__">` frame-0 hydration, 3-tier WebP/HEIC image delivery (`720px` / `2400px` / original), and chunked virtualized masonry grids across web and mobile.
- **Cross-Platform OAuth Relay:** Built a zero-server-logging OAuth fragment relay (`/api/mobile-auth`) enabling Google Sign-In inside Expo Go via protocol-allowlisted deep-link bouncing and CSRF state verification.

---

## 5. System Design Interview Talking Points ("Why did you build it this way?")

| Interview Question | Strong Architectural Answer |
| :--- | :--- |
| **"How do you protect user privacy when photographers upload phone photos?"** | Most apps re-encode uploads with Canvas or Sharp, which degrades quality and erases shutter/ISO metadata, or forget HEIC files entirely. We parse binary container headers directly (`APP1`/`APP13` in JPEG, `eXIf`/text CRC chunks in PNG, RIFF in WebP, ISOBMFF boxes in HEIC), zero GPS pointers/atoms in-place, and run a second verification pass (`verifyNoLocationMetadata`) **plus** enforce a private `processing` Firestore state until clean URLs exist—failing closed if any GPS byte remains. |
| **"Vercel serverless functions cap request bodies at 4.5 MB, yet you accept 25 MB wallpapers. How?"** | We branch on payload size: files `<= 4 MB` stream straight into `/api/process-upload` in RAM so nothing raw touches disk. Files `> 4 MB` request a 5-minute scoped client upload token from `/api/blob-upload` and `PUT` directly to Blob storage (`raw/` private store if configured, or pre-scrubbed **client-side** before `staging/`), then `/api/process-upload` processes the staged blob and deletes it immediately in `finally` (backed by a daily 03:00 UTC orphan cron in `/api/cleanup-raw`). |
| **"How do you handle batch uploads (up to 5 photos) reliably without losing progress on network blips?"** | Each queued photo has an isolated state machine (`idle -> uploading -> processing -> published | failed`) with its own pre-allocated Firestore `publicationId` and `activeAttempt` nonce. Uploads run sequentially so bandwidth isn't thrashing 5 × 25 MB streams at once. If photo 3 fails, photos 1 and 2 stay `'published'`, processed Blob media is cached in memory to skip duplicate re-uploads on retry, and the user can fix or retry only the remaining failed items. |
| **"How do you prevent users from spoofing like/download counts if clients write directly to Firestore?"** | Firestore Security Rules require verified email auth, isolate `/users/{uid}/favorites/{wallpaperId}` per user, and allow incrementing `favoritesCount` by `+1` **only** inside an atomic `writeBatch` where `!exists(favDocBefore) && existsAfter(favDocAfter)` (and the exact inverse for `-1`). Because both writes succeed or fail together, a user cannot increment a counter twice without creating a real document that proves 1-to-1 ownership. |
| **"Why maintain both SSR (`/api/render`) and a client SPA?"** | Search crawlers and iMessage/X/Discord unfurlers don't reliably execute client Firebase SDK hydration. Routing document requests through `/api/render` queries public docs via Firestore REST, injects dynamic OpenGraph `og:image` + JSON-LD + `<link rel="preload">` for the top 3 thumbnails, and embeds `#__FW_DATA__` in HTML—giving users instant first-paint masonry cards while the SPA seamlessly upgrades to live Firestore listeners. |
| **"What was tricky about mobile vs. web parity?"** | Three things: (1) iPhone photos arrive as HEIC, which web browsers can't render in `<img>` without WASM decoding (`libheif-js` worker) or server WebP conversion (`/api/thumb`), whereas iOS renders HEIC natively; (2) Google OAuth rejects Expo Go's dynamic `exp://` redirect URIs, solved via `/api/mobile-auth` URL-fragment relay; (3) keeping pure business logic (`batchUpload`, `locationSanitizer`, `cropExport`, `wallpaperFilters`) framework-free so both platforms share identical validation rules and `node:test` suites. |
