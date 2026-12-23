# Free Walls — Complete Codebase Walkthrough & Visual Atlas

Welcome to **Free Walls** (`freewalls`). Think of this repository as **four connected systems living cleanly under one roof**:

1. **Web App ([`src/`](../src/App.tsx)):** React 19 + TypeScript + Tailwind v4 SPA (`phase-1/audit-fixes` base @ `659138b`, including `FW-01`–`FW-05` HEIC recovery, accessible focus trapping, title containment, resolution labels, and sticky download details).
2. **Vercel Serverless Edge & API Layer ([`api/`](../api/render.ts) & [`server.ts`](../server.ts)):** Dynamic Server-Side Rendering + SEO injection (`render.ts`, `sitemap.ts`), HEIC-capable image proxy (`/api/thumb`), Gemini AI title/tag detection (`/api/analyze-image`), scoped Vercel Blob uploads (`/api/blob-upload`), lossless GPS-stripping image sanitizer + 3-tier derivative pipeline (`/api/process-upload`), Expo Go OAuth relay (`/api/mobile-auth`), and Express local dev parity (`server.ts`).
3. **Native Mobile App ([`mobile/`](../mobile/App.tsx)):** Expo SDK 58 / React Native 0.88 iOS & cross-platform app sharing the exact same live Firebase Auth, Cloud Firestore database, 3-tier URL helpers (`thumbnailUrl` / `previewUrl` / `imageUrl`), and Vercel Blob API.
4. **Dual-Client AI Engineering System & Docs ([`AGENTS.md`](../AGENTS.md), [`CLAUDE.md`](../CLAUDE.md), [`.agent-memory/`](../.agent-memory/mistakes.md), [`.agents/`](../.agents/skills/orchestrate/SKILL.md), [`.codex/`](../.codex/hooks.json), [`tools/dev-orchestrator/`](../tools/dev-orchestrator/README.md), [`docs/`](./README.md)):** Branch/worktree + mistake pre-flight, equal shard planning, live phase checklists, handoff docs ([`docs/handoff.md`](./handoff.md)), verification gates, and independent rubric grading shared by Antigravity and Codex.

---

## 1. Big-Picture System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Surfaces"]
        Web["Web Browser (React 19 + Vite SPA)"]
        Mobile["iPhone / Mobile App (Expo SDK 58 + React Native)"]
        Bot["Search Engines & Social Unfurlers"]
    end

    subgraph Edge["Vercel Edge & Serverless APIs (api/)"]
        Render["api/render.ts (Dynamic SSR HTML + JSON-LD + Preload)"]
        Sitemap["api/sitemap.ts (Dynamic XML + Image Sitemap)"]
        Thumb["api/thumb.ts (720px-2400px Edge WebP Proxy)"]
        Analyze["api/analyze-image.ts (Authenticated Gemini Vision)"]
        MobileAuth["api/mobile-auth.ts (Expo Go OAuth Fragment Relay)"]
        BlobToken["api/blob-upload.ts (5-Min Scoped Upload Token)"]
        Process["api/process-upload.ts (Strip GPS + Verify + Thumb)"]
        BlobDel["api/blob-delete.ts (Owner-Only Blob Cleanup)"]
        Cleanup["api/cleanup-raw.ts (Daily 03:00 UTC Orphan Sweep)"]
    end

    subgraph LocalDev["Local Preview Mode"]
        Express["server.ts (Express + Vite HMR + /api/uploads Disk Sanitizer)"]
    end

    subgraph Firebase["Firebase Project (gen-lang-client-0290408139)"]
        Auth["Firebase Auth (Google + Apple Sign-In)"]
        FS["Cloud Firestore DB (ai-studio-f3941efd-...)"]
    end

    subgraph Storage["Vercel Blob Object Storage"]
        Raw["Private Store (raw/ for > 4 MB)"]
        Public["Public Store (staging/ and wallpapers/)"]
    end

    Gemini["Google Gemini 2.5 / 2.0 Flash Vision API"]

    Bot -->|"GET /, /desktop, /phone, /tag/:t, /wallpaper/:id, /privacy, /terms"| Render
    Bot -->|"GET /sitemap.xml"| Sitemap
    Web -->|"Frame-0 SSR + #__FW_DATA__"| Render
    Render -->|"REST runQuery / GET"| FS
    Sitemap -->|"REST runQuery"| FS

    Web -->|"Sign in, Realtime Feed, Favorites, Records"| Auth
    Web -->|"SDK + Security Rules"| FS
    Mobile -->|"Expo Go OAuth Relay"| MobileAuth
    MobileAuth -->|"exp:// or freewalls:// #id_token"| Mobile
    Mobile -->|"SDK + Security Rules"| FS

    Web -->|"/api/analyze-image & /api/thumb"| Edge
    Mobile -->|"/api/analyze-image & /api/thumb"| Edge
    Analyze -->|"Verify Bearer JWT via Google JWKS"| Auth
    Analyze -->|"x-goog-api-key"| Gemini

    Web -->|"<= 4 MB RAM / > 4 MB Token"| BlobToken
    Mobile -->|"<= 4 MB RAM / > 4 MB Token"| BlobToken
    BlobToken -->|"5-Min Client Token"| Raw
    BlobToken -->|"Fallback Staging Token"| Public
    Process -->|"Verify JWT & Read Binary"| Raw
    Process -->|"Lossless Sanitize + Clean/Thumb Write"| Public
    Process -->|"Optional Service-Account PATCH"| FS
    BlobDel -->|"Verify Owner & Delete"| Public
    Cleanup -->|"Delete > 24h Expired"| Raw
    Cleanup -->|"Delete > 24h Expired"| Public
    Thumb -->|"Fetch Blob + Sharp WebP"| Public
    Web -.->|"npm run dev local mode"| Express
```

---

## 2. How Every Core Pipeline Works

### 2.1 Two-Step Privacy-First Upload, AI Auto-Title & GPS Stripping

```mermaid
sequenceDiagram
    participant U as Uploader (Web / Mobile)
    participant AI as EXIF + Gemini Vision (/api/analyze-image)
    participant FS as Cloud Firestore (wallpapers/)
    participant BT as /api/blob-upload
    participant ST as Blob (raw/ or staging/)
    participant PR as /api/process-upload
    participant PB as Public Blob (wallpapers/)

    U->>AI: 1. Pick photo -> parse EXIF camera settings (locally)
    AI-->>U: Title & tags (Gemini Vision -> Visual Mood -> Smart EXIF fallback)
    U->>FS: 2. Create draft doc (status="processing", visibility="private", imageUrl="")
    alt File size <= 4 MB
        U->>PR: 3a. POST file bytes directly in serverless RAM
    else File size > 4 MB
        opt No private raw/ token configured
            U->>U: Pre-strip GPS/XMP/IPTC locally before public staging
        end
        U->>BT: 3b. Request 5-minute scoped upload token
        BT-->>U: Signed client upload token
        U->>ST: Direct PUT to raw/{uid}/... or staging/{uid}/...
        U->>PR: 3c. POST { rawBlobUrl, wallpaperId }
        PR->>ST: Fetch uploaded bytes into RAM
    end
    PR->>PR: 4. Lossless sanitizeAndVerifyImage() + Sharp 720px WebP thumb
    PR->>PB: 5. Store clean-{uuid}.{ext} + thumb-{uuid}.webp (1-yr immutable cache)
    PR->>ST: Delete raw/staging blob immediately in finally block
    PR-->>U: { imageUrl, thumbnailUrl, previewUrl, fileSizeBytes, status: "published" }
    U->>FS: 6. Update doc (status="published", visibility="public", URLs)
```

> [!IMPORTANT]
> [`api/_lib/locationSanitizer.ts`](../api/_lib/locationSanitizer.ts) (mirrored in [`src/utils/locationSanitizer.ts`](../src/utils/locationSanitizer.ts) and [`mobile/src/utils/locationSanitizer.ts`](../mobile/src/utils/locationSanitizer.ts)) scrubs metadata **losslessly** across JPEG (`0x8825`, XMP, IPTC, `COM`), PNG (`eXIf` + CRC-32, `zTXt`/`iTXt`/`tEXt`), WebP (`EXIF`, `XMP `), and HEIC/HEIF (`Exif`, space-padded XMP, QuickTime GPS atoms without shifting `mdat` offsets), then runs `verifyNoLocationMetadata()` before returning.

---

### 2.2 Progressive 3-Tier Image Viewing & HEIC Edge Proxy

```mermaid
flowchart LR
    Card["Gallery Card Thumbnail"] -->|"Prefer thumbnailUrl -> previewUrl"| HasThumb{"Stored thumb/preview?"}
    HasThumb -->|"Yes"| CDNThumb["Fast 720px WebP from Blob/uploads"]
    HasThumb -->|"No (Legacy Blob)"| Proxy720["/api/thumb?url=...&w=720"]
    Proxy720 -->|"Sharp or libheif-js HEIC decode"| CDNThumb

    Click["Click Card -> WallpaperDetailModal"] --> CheckType{"What is imageUrl?"}
    CheckType -->|".heic/.heif on Vercel Blob (Web)"| DetailSrc["Prefer stored previewUrl -> /api/thumb?url=...&w=2400"]
    CheckType -->|"JPG / PNG / WebP / Mobile Native"| Original["Full-Resolution imageUrl"]

    CDNThumb -->|"Show immediately via viewerMedia"| Stage["Detail Stage (Manual Retry on Error)"]
    DetailSrc -->|"Browser-safe preview without raw .heic fallback"| Stage
    Original -->|"Progressive upgrade keeping last good preview"| Stage
    DownloadBtn["Sticky Download Original · FMT · Size (+ Gated JPEG Copy)"] -->|"Single download count"| SavedOriginal["Saves Uncompressed Original File"]
```

---

### 2.3 Vercel Edge SSR, Sitemap & History Router Flow

```mermaid
flowchart LR
    Req["Incoming HTTP Request"] --> Routes{"vercel.json routes (before filesystem)"}
    Routes -->|"/sitemap.xml"| Sitemap["api/sitemap.ts (XML + Google Image Sitemap)"]
    Routes -->|"GET /, /desktop, /phone, /tag/:t, /wallpaper/:id, /privacy, /terms"| Render["api/render.ts"]
    Routes -->|"Static files /assets/* /robots.txt /og-default.png"| Static["dist/ & public/ CDN"]
    Routes -->|"/api/*"| Functions["Serverless API Endpoints"]

    Render -->|"1. Read bundled dist/index.html"| Tpl["HTML Shell"]
    Render -->|"2. Query Firestore REST API"| Data["Public Wallpapers Feed"]
    Tpl --> Inject["Inject SEO tags, JSON-LD, preloads, SSR HTML & #__FW_DATA__"]
    Data --> Inject
    Inject --> Browser["Browser hydrates React 19 instantaneously (frame 0)"]
    Browser --> Router["src/utils/seo.ts syncs pushState/popstate + meta tags"]
```

---

### 2.4 Data Model, Security Rules & Upload State Machine

```mermaid
erDiagram
    USERS ||--o{ FAVORITES : owns
    USERS ||--o{ WALLPAPERS : uploads
    WALLPAPERS ||--o{ FAVORITES : references

    USERS {
        string uid PK "1..128 alphanumeric/hyphen/underscore"
        string displayName "1..80 chars"
        string photoUrl "Empty or https://"
        timestamp createdAt "request.time"
        timestamp updatedAt "request.time"
    }

    FAVORITES {
        string userId PK "Must equal auth.uid"
        string wallpaperId PK "1..128 ID"
        timestamp createdAt "request.time"
    }

    WALLPAPERS {
        string id PK "1..128 ID"
        string uploaderUid FK "Immutable owner UID"
        string uploaderName "Public photographer credit"
        string title "2..100 chars (hash-sanitized)"
        string deviceType "camera | phone"
        string deviceModel "2..80 chars"
        string[] tags "1..8 lowercase slugs <= 32 chars"
        string imageUrl "Strict storage host allowlist (empty only if processing/failed)"
        string thumbnailUrl "Optional 720px WebP"
        string previewUrl "Optional 2400px browser-safe WebP"
        string status "processing | published | failed"
        string visibility "public | private"
        number favoritesCount "Atomic +/-1 synced with FAVORITES"
        number downloadsCount "Atomic +1 by verified user"
        number width "100..20000 px"
        number height "100..20000 px"
    }
```

```mermaid
stateDiagram-v2
    [*] --> processing : Owner creates private doc (imageUrl="")
    processing --> published : Sanitize + verify + thumbnail succeed -> visibility=public
    processing --> failed : Error caught -> visibility=private, processingError set
    failed --> processing : Owner retries upload / replacement
    published --> [*] : Owner deletes doc + /api/blob-delete cleans blobs
```

---

### 2.5 Dual-Client Multi-Agent Orchestrator System (`dev-orchestrator`)

```mermaid
flowchart TD
    Start["Task Request"] --> MemoryQuery["1. Memory Pre-Flight (memory_store.mjs query M-0001..M-0011)"]
    MemoryQuery --> Plan["2. Disjoint Sharding (shard_planner.mjs --workers N)"]
    Plan --> Workers["3. Parallel Isolated Workers (share worktrees / shard_worker)"]
    Workers --> Integrate["4. Coordinator Integration + All 6 Verification Commands"]
    Integrate --> Check{"All 6 checks + Verifier pass?"}
    Check -->|"No (<= 3 retries)"| LogMistake["memory_store.mjs log -> Fix targeted shard"]
    LogMistake --> Integrate
    Check -->|"Yes"| Judge["5. Independent Judge (rubric.json >= 85/100, 0 auto-fails)"]
    Judge --> JudgeGate{"Score >= 85 and PASS?"}
    JudgeGate -->|"No"| LogMistake
    JudgeGate -->|"Yes"| Stamp["6. verify_gate.mjs stamp (writes GIT_INDEX write-tree signature)"]
    Stamp --> Human["7. Hard Human Review Gate (Review Packet + wait for approval)"]
    Human --> Approve["8. verify_gate.mjs approve -> git commit -> git push"]
    PreHook["Hook Guard (.codex/hooks.json / PreToolUse)"] -.->|"Blocks git merge/rebase/push/cherry-pick/--no-verify until approved"| Approve
```

---

## 3. Root Configuration, Architecture Docs, Security & Planning (`docs/`)

| File | Category | What It Does |
| :--- | :--- | :--- |
| [`docs/README.md`](./README.md) | Planning Index | Central registry tracking walkthroughs, handoffs, audits, Phase 1/2/3 specs, and repo AI/project `.md` docs. |
| [`docs/handoff.md`](./handoff.md) | Session Handoff | Cross-model workspace state, branch/worktree rules, queue summary, and starter prompt. |
| [`docs/codebase-walkthrough.md`](./codebase-walkthrough.md) | Docs | Visual system architecture guide & complete repository file inventory (`659138b`). |
| [`docs/vibe-coded-audit.md`](./vibe-coded-audit.md) | Audit | Component-by-component assessment classifying UI/code into Heavy, Moderate, and Clean tiers. |
| [`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md) | Phase 1 Plan | Specification covering audit tickets `FW-01`–`FW-19` across 7 parallel worker shards. |
| [`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md) | Phase 2 Plan | Specification covering roadmap features `R1`–`R8` across 8 parallel worker shards. |
| [`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md) | Phase 3 Plan | Specification covering craft & de-vibe-coding cleanup tickets `VC-01`–`VC-10` across 4 parallel worker shards. |
| [`README.md`](../README.md) | Docs | Minimal 1-line summary: *"freewalls - A forever free wallpaper app."* |
| [`architecture.md`](../architecture.md) | Docs | Technical system architecture guide covering topology, schemas, Expo OAuth relay, sanitizer binary walkthrough, SSR, and mobile internals. |
| [`security_spec.md`](../security_spec.md) | Security Spec | Defines the 4 Firestore data invariants and the **12 Dirty Dozen** attack payloads that must yield `PERMISSION_DENIED`. |
| [`AGENTS.md`](../AGENTS.md) | AI Rules | Canonical shared engineering rules for Codex & Antigravity: memory pre-flight, docs indexing, disjoint sharding, edge cases, 6 verification commands, Judge threshold (`>= 85/100`), and stamp/approve gate. |
| [`CLAUDE.md`](../CLAUDE.md) | AI Rules | Companion entrypoint connecting Antigravity (`dev-orchestrator` plugin) and Codex to `AGENTS.md`. |
| [`package.json`](../package.json) | Manifest | `"type": "module"` Node ESM manifest. Scripts: `dev` (`tsx server.ts`), `start`, `build` (`vite build`), `preview`, `clean`, `lint` (`tsc --noEmit`). Core deps: React 19, Vite 8, Tailwind v4, Firebase 13, `@vercel/blob`, `@google/genai`, `express`, `multer`, `sharp`, `jose`, `zod`, `lucide-react`, `motion`. |
| [`bun.lock`](../bun.lock) | Lockfile | Frozen workspace dependency lockfile (129 KiB). |
| [`tsconfig.json`](../tsconfig.json) | TypeScript | ES2022 + ESNext bundler resolution with `noEmit: true`, `allowImportingTsExtensions`, `react-jsx`, and `@/*` alias; excludes `dist/` and `mobile/`. |
| [`eslint.config.mjs`](../eslint.config.mjs) | Lint Rules | Flat ESLint config enabling `@firebase/eslint-plugin-security-rules` recommended rules across the project (ignoring `dist`, `node_modules`, `uploads`, `mobile`). |
| [`vite.config.ts`](../vite.config.ts) | Bundler | Configures React plugin, Tailwind v4 Vite plugin, `closeBundle` plugin copying `src/assets/` into `dist/src/assets/`, Rolldown manual chunks (`react-vendor`, `firebase-vendor`, `icons-vendor`), and `DISABLE_HMR` AI Studio support. |
| [`vercel.json`](../vercel.json) | Hosting & Edge | Configures Vite output (`dist`), attaches `dist/index.html` to `api/render.ts` (`includeFiles`), defines priority `routes` before `filesystem`, and schedules `/api/cleanup-raw` daily at `03:00 UTC`. |
| [`index.html`](../index.html) | App Shell | Root HTML document with dark-theme flash-prevention IIFE, non-blocking Google Fonts, static favicons/manifest, default SEO meta/JSON-LD, and `<!--SEO_*-->` markers. |
| [`metadata.json`](../metadata.json) | App Metadata | AI Studio applet name and description metadata. |
| [`.env.example`](../.env.example) | Env Template | Documents server-side `GEMINI_API_KEY`, `APP_URL`, and `BLOB_READ_WRITE_TOKEN`. |
| [`.gitignore`](../.gitignore) | Git Rules | Ignores `node_modules/`, `build/`, `dist/`, `coverage/`, `.DS_Store`, `*.log`, `.env*` (keeping `!.env.example`), and `.agent-memory/.verify-stamp.json`. |
| [`firebase-applet-config.json`](../firebase-applet-config.json) | Firebase Config | Public Firebase client config + named Firestore DB ID + Google Web OAuth Client ID. |
| [`firebase-blueprint.json`](../firebase-blueprint.json) | Data Schema | Formal JSON schema for `Wallpaper`, `UserProfile`, and `Favorite` entities plus `/wallpapers`, `/users`, `/users/{userId}/favorites` collections. |
| [`firestore.rules`](../firestore.rules) | DB Security | 315-line Firestore v2 security rules enforcing verified emails, strict field allowlists, URL allowlists, action-specific updates, and cross-doc atomic favorite counts. |
| [`firestore.rules.test.ts`](../firestore.rules.test.ts) | Security Tests | Node test suite validating schema parity with `firebase-blueprint.json` and asserting all 12 Dirty Dozen invariants in `firestore.rules`. |
| [`.vscode/settings.json`](../.vscode/settings.json) | Editor Config | Local VS Code Python `venv` manager preference (untracked locally). |
| [`test-results/.last-run.json`](../test-results/.last-run.json) | Test Artifact | Runner last-run status JSON (untracked locally). |

---

## 4. AI Orchestrator, Codex Integration & Persistent Memory

- **[`.agent-memory/mistakes.md`](../.agent-memory/mistakes.md)** & **[`.agent-memory/mistakes.jsonl`](../.agent-memory/mistakes.jsonl):** Historical mistake ledger (`M-0001`–`M-0011`, including offline cache snapshot preservation & WebKit non-`OffscreenCanvas` preview decoding).
- **`.agent-memory/.verify-stamp.json`:** Gitignored working-tree signature stamp tracking `verifyPassed`, `judgePassed`, `judgeScore`, and `humanReviewed`.
- **`.agents/skills/`:** [`orchestrate/SKILL.md`](../.agents/skills/orchestrate/SKILL.md), [`eval-and-judge/SKILL.md`](../.agents/skills/eval-and-judge/SKILL.md), [`memory-loop/SKILL.md`](../.agents/skills/memory-loop/SKILL.md).
- **`.codex/`:** [`hooks.json`](../.codex/hooks.json) + agent TOMLs ([`orchestrator.toml`](../.codex/agents/orchestrator.toml), [`shard_worker.toml`](../.codex/agents/shard_worker.toml), [`verifier.toml`](../.codex/agents/verifier.toml), [`judge.toml`](../.codex/agents/judge.toml), [`memory.toml`](../.codex/agents/memory.toml)).
- **`tools/dev-orchestrator/`:** [`README.md`](../tools/dev-orchestrator/README.md), [`evals/rubric.json`](../tools/dev-orchestrator/evals/rubric.json), [`codex_hook.mjs`](../tools/dev-orchestrator/scripts/codex_hook.mjs), [`eval_runner.mjs`](../tools/dev-orchestrator/scripts/eval_runner.mjs), [`memory_store.mjs`](../tools/dev-orchestrator/scripts/memory_store.mjs), [`shard_planner.mjs`](../tools/dev-orchestrator/scripts/shard_planner.mjs), [`verify_gate.mjs`](../tools/dev-orchestrator/scripts/verify_gate.mjs).

---

## 5. Backend Serverless Functions (`api/`) & Express Server (`server.ts`)

- **`api/_lib/`:** [`firebaseServer.ts`](../api/_lib/firebaseServer.ts), [`heicDecoder.ts`](../api/_lib/heicDecoder.ts), [`imageVision.ts`](../api/_lib/imageVision.ts), [`libheif-js.d.ts`](../api/_lib/libheif-js.d.ts), [`locationSanitizer.ts`](../api/_lib/locationSanitizer.ts), [`previewRepair.ts`](../api/_lib/previewRepair.ts), [`publicWallpapers.ts`](../api/_lib/publicWallpapers.ts), [`thumbnailer.ts`](../api/_lib/thumbnailer.ts).
- **Routes & Server:** [`api/render.ts`](../api/render.ts), [`api/sitemap.ts`](../api/sitemap.ts), [`api/thumb.ts`](../api/thumb.ts), [`api/analyze-image.ts`](../api/analyze-image.ts), [`api/blob-upload.ts`](../api/blob-upload.ts), [`api/process-upload.ts`](../api/process-upload.ts), [`api/blob-delete.ts`](../api/blob-delete.ts), [`api/cleanup-raw.ts`](../api/cleanup-raw.ts), [`api/mobile-auth.ts`](../api/mobile-auth.ts), [`server.ts`](../server.ts).

---

## 6. Web Client (`src/`) & Public Static Assets (`public/`)

- **Entry, Styles & Types:** [`src/main.tsx`](../src/main.tsx), [`src/index.css`](../src/index.css), [`src/App.tsx`](../src/App.tsx), [`src/types/wallpaper.ts`](../src/types/wallpaper.ts).
- **Components:** [`BrandLogo.tsx`](../src/components/BrandLogo.tsx), [`Header.tsx`](../src/components/Header.tsx), [`HeroMasthead.tsx`](../src/components/HeroMasthead.tsx), [`FilterToolbar.tsx`](../src/components/FilterToolbar.tsx), [`WallpaperGrid.tsx`](../src/components/WallpaperGrid.tsx), [`WallpaperCard.tsx`](../src/components/WallpaperCard.tsx), [`WallpaperDetailModal.tsx`](../src/components/WallpaperDetailModal.tsx), [`UploadModal.tsx`](../src/components/UploadModal.tsx), [`EditorialSection.tsx`](../src/components/EditorialSection.tsx), [`LegalPage.tsx`](../src/components/LegalPage.tsx), [`ErrorBoundary.tsx`](../src/components/ErrorBoundary.tsx).
- **Data, Libs, Utils & Tests:** [`curatedWallpapers.ts`](../src/data/curatedWallpapers.ts) (+ 6 starter JPEGs in `src/assets/images/`: `wallpaper_alpine_mist_1797344418167.jpg`, `wallpaper_brutalist_light_1797344407231.jpg`, `wallpaper_forest_dew_1797344404283.jpg`, `wallpaper_pacific_coast_1797344570133.jpg`, `wallpaper_sahara_dunes_1797344404182.jpg`, `wallpaper_tokyo_rain_1797344456018.jpg`), [`legalContent.ts`](../src/data/legalContent.ts), [`seoContent.ts`](../src/data/seoContent.ts), [`suggestions.ts`](../src/data/suggestions.ts), [`blobUpload.ts`](../src/lib/blobUpload.ts), [`firebase.ts`](../src/lib/firebase.ts), [`imageAnalysis.ts`](../src/lib/imageAnalysis.ts), [`exifParser.ts`](../src/utils/exifParser.ts), [`heicPreview.worker.ts`](../src/utils/heicPreview.worker.ts), [`locationSanitizer.ts`](../src/utils/locationSanitizer.ts), [`modalFocus.ts`](../src/utils/modalFocus.ts), [`seo.ts`](../src/utils/seo.ts), [`uploadPreview.ts`](../src/utils/uploadPreview.ts), [`viewerMedia.ts`](../src/utils/viewerMedia.ts), [`wallpaperDownload.ts`](../src/utils/wallpaperDownload.ts), [`wallpaperFilters.ts`](../src/utils/wallpaperFilters.ts), [`wallpaperUrls.ts`](../src/utils/wallpaperUrls.ts), [`wallpaperValidation.ts`](../src/utils/wallpaperValidation.ts), plus tests (`fw03CardLayout.test.ts`, `fw03Title.test.ts`, `fw04Card.test.ts`, `fw04Resolution.test.ts`, `fw05DownloadInfo.test.ts`, `mediaRecovery.test.ts`, `modalFocus.test.ts`, `seoEditorial.test.ts`, `viewerRetryFocus.test.ts`, `wallpaper.test.ts`).
- **Public (`public/`):** [`robots.txt`](../public/robots.txt), [`site.webmanifest`](../public/site.webmanifest), [`favicon.svg`](../public/favicon.svg), [`apple-touch-icon.png`](../public/apple-touch-icon.png), [`icon-512.png`](../public/icon-512.png), [`og-default.png`](../public/og-default.png), and `public/assets/aistudio/` (`image_69d39bf6.png`, `image_eabdde0a.png`, `image_f2a2b279.png`).

---

## 7. Expo Mobile App (`mobile/`)

- **Root & Config:** [`mobile/README.md`](../mobile/README.md), [`mobile/package.json`](../mobile/package.json), [`mobile/package-lock.json`](../mobile/package-lock.json), [`mobile/app.json`](../mobile/app.json), [`mobile/eas.json`](../mobile/eas.json), [`mobile/tsconfig.json`](../mobile/tsconfig.json), [`mobile/.env.example`](../mobile/.env.example), [`mobile/.gitignore`](../mobile/.gitignore), [`mobile/task.md`](../mobile/task.md), [`mobile/assets/icon.png`](../mobile/assets/icon.png).
- **App, Theme & Types:** [`mobile/App.tsx`](../mobile/App.tsx), [`mobile/src/theme.ts`](../mobile/src/theme.ts), [`mobile/src/types/wallpaper.ts`](../mobile/src/types/wallpaper.ts).
- **Components:** [`BrandLogo.tsx`](../mobile/src/components/BrandLogo.tsx), [`SplashOverlay.tsx`](../mobile/src/components/SplashOverlay.tsx), [`LiquidGlassNavbar.tsx`](../mobile/src/components/LiquidGlassNavbar.tsx), [`SortFilterSheet.tsx`](../mobile/src/components/SortFilterSheet.tsx), [`WallpaperCard.tsx`](../mobile/src/components/WallpaperCard.tsx), [`WallpaperDetailModal.tsx`](../mobile/src/components/WallpaperDetailModal.tsx), [`UploadModal.tsx`](../mobile/src/components/UploadModal.tsx), [`ProfileView.tsx`](../mobile/src/components/ProfileView.tsx).
- **Libs, Utils & Tests:** [`blobUpload.ts`](../mobile/src/lib/blobUpload.ts), [`firebase.ts`](../mobile/src/lib/firebase.ts), [`googleAuth.ts`](../mobile/src/lib/googleAuth.ts), [`imageAnalysis.ts`](../mobile/src/lib/imageAnalysis.ts), [`haptics.ts`](../mobile/src/utils/haptics.ts), [`iosExif.ts`](../mobile/src/utils/iosExif.ts), [`iosExif.test.ts`](../mobile/src/utils/iosExif.test.ts), [`locationSanitizer.ts`](../mobile/src/utils/locationSanitizer.ts), [`locationSanitizer.test.ts`](../mobile/src/utils/locationSanitizer.test.ts), [`titleSanitizer.ts`](../mobile/src/utils/titleSanitizer.ts), [`titleSanitizer.test.ts`](../mobile/src/utils/titleSanitizer.test.ts), [`wallpaperFilters.ts`](../mobile/src/utils/wallpaperFilters.ts), [`wallpaperUrls.ts`](../mobile/src/utils/wallpaperUrls.ts), [`wallpaperUrls.test.ts`](../mobile/src/utils/wallpaperUrls.test.ts).
