# Free Walls · Phase 1 Plan — Audit Fixes (`FW-01` – `FW-19`)

Execute **Phase 1** inside Free Walls using Antigravity's **`dev-orchestrator`** / Codex system ([`AGENTS.md`](../../AGENTS.md), [`CLAUDE.md`](../../CLAUDE.md), [`docs/handoff.md`](../handoff.md), `shard_planner.mjs`, `memory_store.mjs`, `verifier`, `judge`, `verify_gate.mjs`). Preserve all completed `FW-01`–`FW-05` behavior and regression suites while completing `FW-06`–`FW-19`.

> [!IMPORTANT]
> **Checkpoint Rule:** Before running `verify_gate.mjs stamp`, update the **Live Ticket Checklist** below with finished tickets, branch, commit SHA, and test counts, then stop at the **Phase 1 Human Review Gate** before committing/merging `P1_SHA` or starting [Phase 2](./phase-2-roadmap.md). Do not push, deploy, touch production data, or use real user credentials.

---

## Live Phase 1 Ticket Checklist (`19 / 19 Done`)

### Done (`FW-01` – `FW-19` — On `phase-1/audit-fixes`)

- [x] **FW-01** — Restore Midnight Frame HEIC decode/preview (`api/_lib/heicDecoder.ts`, `api/_lib/previewRepair.ts`, `src/utils/viewerMedia.ts`, `src/utils/uploadPreview.ts`, manual Retry UX) — `fix/fw01-fw02-recovery` (`49c4a63`, Judge `98/100`)
- [x] **FW-02** — Keep keyboard focus inside dialogs (`src/utils/modalFocus.ts`, `inert` background, Escape/focus restoration across Detail, Lightbox, Upload & Filter Sheet) — `fix/fw01-fw02-recovery` (`49c4a63`, Judge `98/100`)
- [x] **FW-03** — Contain long titles (`min-width: 0`, `overflow-wrap: anywhere`), filename-like default detection & descriptive title suggestions (`fw03CardLayout.test.ts`, `fw03Title.test.ts`) — `fix/fw03-fw05-audit` (`919bab3` / `659138b`, Judge `100/100`, `52/52` web + `15/15` mobile tests)
- [x] **FW-04** — Align Desktop resolution copy (`Desktop Wallpapers`), exact card dimensions/aspect ratio & crop guidance (`fw04Card.test.ts`, `fw04Resolution.test.ts`) — `fix/fw03-fw05-audit` (`919bab3` / `659138b`, Judge `100/100`)
- [x] **FW-05** — Sticky download info near preview with original format, dimensions, size (`getDownloadInfo`) & gated JPEG-copy action (`fw05DownloadInfo.test.ts`) — `fix/fw03-fw05-audit` (`919bab3` / `659138b`, Judge `100/100`)
- [x] **FW-06** — Unambiguous radio-group filter semantics (`Captured with`, `Orientation`), arrow-key navigation, single-row 3-option desktop sort, and updated chips (`FilterToolbar.tsx`, `fw06Filter.test.ts`) — `phase-1/audit-fixes` (`60fa5b8`, Judge `100/100`, `61/61` web tests)
- [x] **FW-07** — Slim `HeroMasthead.tsx` (removed eyebrow & CSS `capitalize`, concise Explore copy), moved Theme toggle & Sign-in into `Header.tsx`, and added 1-tap mobile `Desktop`/`Phone`/`Favorites` nav (`fw07Layout.test.ts`) — `phase-1/audit-fixes` (`60fa5b8`, Judge `100/100`)
- [x] **FW-08** — Suppress duplicate native search clear `×`, restore search focus while preserving other filters on clear, and deduplicate Reset controls (`FilterToolbar.tsx`, `WallpaperGrid.tsx`, `fw08SearchControls.test.ts`) — `phase-1/audit-fixes` (`496cea1`, Judge `100/100`, `74/74` web tests)
- [x] **FW-09** — Shareable `?q=...` search URL parameter with `replaceState` for query edits and `pushState` for route/viewer transitions (`src/utils/seo.ts`, `src/App.tsx`, `fw09SearchUrl.test.ts`) — `phase-1/audit-fixes` (`496cea1`, Judge `100/100`)
- [x] **FW-10** — Action `aria-label` theme button without misleading `aria-pressed`, decorative button SVGs, and singular/plural download count grammar (`Header.tsx`, `WallpaperDetailModal.tsx`, `fw10IconsGrammar.test.ts`) — `phase-1/audit-fixes` (`5894bd8`, Judge `100/100`, `89/89` web tests)
- [x] **FW-11** — Hardened `thumbnailUrl` + `previewUrl` delivery parity across web & mobile and idempotent `--dry-run` repair validation (`previewRepair.ts`, `wallpaperUrls.ts`, `fw11ThumbDelivery.test.ts`) — `phase-1/audit-fixes` (`5894bd8`, Judge `100/100`)
- [x] **FW-12** — Hardened original file downloads with readable filenames, AbortController timeout, 0-byte checks, reliable blob URL revocation, and fallback handling (`wallpaperDownload.ts`, `fw12Downloads.test.ts`) — `phase-1/audit-fixes` (`5894bd8`, Judge `100/100`)
- [x] **FW-13** — Narrow `"Search wallpapers…"` placeholder, fading/chevron horizontal tag strip scroll cue (`computeTagScrollState`), and keyboard `scrollIntoView` with visible focus rings (`FilterToolbar.tsx`, `fw13TagScroll.test.ts`) — `phase-1/audit-fixes` (pending commit)
- [x] **FW-14** — Aligned About editorial copy honestly with shipped web vs. iOS features, reduced repeated `<strong>` highlights, and kept `>= 300` semantic words (`seoContent.ts`, `seoEditorial.test.ts`) — `phase-1/audit-fixes` (`5894bd8`, Judge `100/100`)
- [x] **FW-15** — Added `#terms-use` anchor in `LegalPage.tsx`, permitted-use summary beside Download, and keyboard-accessible `Report issue` disclosure (`buildReportIssueMailto`) in `WallpaperDetailModal.tsx` (`fw15fw16ViewerLegal.test.ts`) — `phase-1/audit-fixes` (pending commit)
- [x] **FW-16** — Added `SkipToGalleryLink` targeting `#gallery-results`, `index / total` viewer position indicator, and keyboard focus-reveal rings on `WallpaperCard.tsx` (`fw15fw16ViewerLegal.test.ts`, `fw16fw17fw18Shell.test.ts`) — `phase-1/audit-fixes` (pending commit)
- [x] **FW-17** — Added footer-aware `BackToTopButton` docking cleanly above footer Legal links (`FooterBackToTop.tsx`, `App.tsx`, `fw16fw17fw18Shell.test.ts`) — `phase-1/audit-fixes` (pending commit)
- [x] **FW-18** — Synced `<meta name="theme-color">` on initial load (`index.html`) and dynamic theme toggle (`src/utils/themeColor.ts`, `App.tsx`, `fw16fw17fw18Shell.test.ts`) — `phase-1/audit-fixes` (pending commit)
- [x] **FW-19** — Locked home/gallery/legal OG previews to dedicated `1200×630` landscape `public/og-default.png` in `api/render.ts` & `src/utils/seo.ts`, preserving photo-specific previews on `/wallpaper/:id` (`fw19SocialOg.test.ts`) — `phase-1/audit-fixes` (pending commit)

### Queued (`0` Remaining — Phase 1 Complete Pending Final Commit & Phase 2 Unlock)

---

## 1. Phase 1 Workflow & Shared Contracts

1. **Pre-Flight (`AGENTS.md`):** Run `git status --short`, `git worktree list`, `git log --all --oneline --decorate -n 15`, and `memory_store.mjs query` against `.agent-memory/mistakes.md` (`M-0001`–`M-0011`+):
   - **M-0001:** `.js` extensions on all relative imports in `api/*.ts` and `server.ts`.
   - **M-0002 / M-0005:** Meta title `<= 68` chars, meta description `<= 145` chars using UTF-16 safe slicing.
   - **M-0004:** Never double-call `decodeURIComponent` on `URL.searchParams.get(...)`; normalize with `normalizeTag`.
   - **M-0007 / M-0008:** Only per-token hex checks unless `!hasSpaces`; test every boundary explicitly.
   - **M-0010:** Never wipe an already-populated gallery on an empty `fromCache` Firestore snapshot.
   - **M-0011:** Do not depend on `OffscreenCanvas` in client preview workers (preserve WebKit).
2. **Baseline & Exclusives:** Branch workers from clean `phase-1/audit-fixes` `HEAD` (`659138b` + updated `docs/`). Coordinator owns shared entry files (`src/App.tsx`, `src/types/wallpaper.ts`, `src/utils/seo.ts`, `api/render.ts`, `api/sitemap.ts`, `server.ts`, `index.html`, `package.json`/lockfiles, cross-feature tests, live checklist updates). Temporary `share` workers must **never** run `npm install` or create symlinks.

---

## 2. Disjoint Sharding Plan for Remaining Queue (`FW-06` – `FW-19`)

Use `shard_planner.mjs --workers 6` (prioritizing `01-media-repair`, `04-discovery`, and `05-shell` if concurrency caps):

| Shard | Queued Tickets | Focus & Ownership Boundary |
| :--- | :--- | :--- |
| **`01-media-repair`** | `FW-11` | Standardize `thumbnailUrl` + `previewUrl` delivery (`api/_lib/previewRepair.ts` `--dry-run` repair tool, `src/utils/wallpaperUrls.ts`, `mobile/src/utils/wallpaperUrls.ts` — owns `mobile/` URL changes cleanly), exclude hidden portrait thumbnails on `/desktop`. |
| **`02-downloads`** | `FW-12` | Download link/handler verification (`src/utils/wallpaperDownload.ts`, web + browser tests, read-only mobile parity report without touching `01`'s `mobile/` files), readable filenames, single-count invariants (`0` on previews). |
| **`03-viewer-polish`** | `FW-10`, `FW-15`, `FW-16` | Singular/plural `download` grammar + viewer usage summary beside Download (`WallpaperDetailModal.tsx`), keyboard `Report issue` control (disabled/staging notice unless verified destination exists), filtered `index / total` position indicator, card focus rings (`WallpaperCard.tsx`). |
| **`04-discovery`** | `FW-06`, `FW-08`, `FW-09`, `FW-13`, `FW-16` | Semantic radio groups (`Captured with`, `Orientation`) + 3-up single-row sort (`FilterToolbar.tsx`), deduplicated clear (`×`) vs Reset all, `?q=...` query sync helper (`history` safe across Back/reload), `"Search wallpapers…"` placeholder + tag strip scroll cue + keyboard scroll-into-view. |
| **`05-shell`** | `FW-07`, `FW-10`, `FW-16`, `FW-17`, `FW-18` | Slim `HeroMasthead.tsx` + `Header.tsx` grouping + top All/Desktop/Phone nav (`<= 420 CSS px` photo start on `390×844`, `>= 60%–70%` first row on `1440×900`, safe at 200% zoom), theme button `aria-label`/pressed cleanup + `currentColor` SVGs, `"Skip to gallery"` link -> `#gallery-results`, extracted footer/back-to-top clearance and theme-color helper modules for Coordinator wiring into `src/App.tsx` / `index.html`. |
| **`06-content`** | `FW-14`, `FW-15`, `FW-19` | Align About copy (`src/data/seoContent.ts` + `EditorialSection.tsx`) honestly with shipped web vs. mobile features, add `#terms-use` anchor in `LegalPage.tsx`, review/update `public/og-default.png` safe area & home `og:image` selector helpers for Coordinator wiring into `api/render.ts` / `src/utils/seo.ts`. |

---

## 3. Phase 1 Checkpoint Gate (`P1_SHA`)

1. Coordinator integrates Shards `01`–`06` on top of `FW-01`–`FW-05`, wires `src/App.tsx`, `api/render.ts`, `src/utils/seo.ts`, and cross-feature checks (`320`, `390×844`, `768`, `1440×900`, 200% text size, cold cache, keyboard-only & Back/reload flows).
2. Run **all 6 verification commands** + existing `FW-01`–`FW-05` tests (`mediaRecovery`, `modalFocus`, `viewerRetryFocus`, `fw03*`, `fw04*`, `fw05*`) + `verifier` (max 3 repair cycles + `memory_store.mjs log`).
3. Dispatch independent `judge` against `rubric.json` (`>= 85/100`, zero auto-fails).
4. Mark `FW-06`–`FW-19` `[x]` above and update [`docs/README.md`](../README.md) + [`docs/handoff.md`](../handoff.md), run `verify_gate.mjs stamp`, present the **Phase 1 Review Packet**, and **wait for explicit human approval** (`verify_gate.mjs approve`) before merging/committing `P1_SHA` and starting [Phase 2](./phase-2-roadmap.md).
