# Free Walls · Phase 3 Plan — Craft, De-Vibe-Coding & Cleanup (`VC-01` – `VC-10`)

Execute **Phase 3** only after [Phase 1](./phase-1-audit-fixes.md) (`P1_SHA`) and [Phase 2](./phase-2-roadmap.md) (`P2_SHA`) are merged, verified, judged, and explicitly approved. Coordinate via Antigravity's installed **`dev-orchestrator`** system ([`AGENTS.md`](../../AGENTS.md), [`CLAUDE.md`](../../CLAUDE.md), `shard_planner.mjs`, `memory_store.mjs`, `verifier`, `judge`, `verify_gate.mjs`).

> [!IMPORTANT]
> **Goal:** Strip every UI/UX, copy, asset, and naming cliché identified in [`docs/vibe-coded-audit.md`](../vibe-coded-audit.md) so the web and mobile apps look **purpose-built, restrained, and photography-first**, without regressing any SEO bounds, accessibility traps (`FW-02`/`FW-16`), HEIC previews (`FW-01`), or Phase 2 features (`R1`–`R8`).

## Live Phase 3 Ticket Checklist (`10 / 10 Done` on `miscellaneous` · Automated Verified; Live Browser/Simulator Noted)

- [x] **VC-01** — Hero Masthead & SSR eyebrow cleanup (`HeroMasthead.tsx`, `seoContent.ts`, `api/render.ts`) — `miscellaneous` (pending commit; `FW-07` & `SEO` bounds preserved)
- [x] **VC-02** — Replace boxed 3-pillar bento (`EditorialSection.tsx` + `api/render.ts`) with flat typographic footer band (keeping `>= 300` semantic words) — `miscellaneous` (pending commit; `9/9` `seoEditorial.test.ts`)
- [x] **VC-03** — Strip Upload AI telemetry pills & `"Visual mood fallback..."` clutter (`UploadModal.tsx` Web & Mobile) — `miscellaneous` (pending commit)
- [x] **VC-04** — Flatten SaaS KPI cards in `FilterToolbar.tsx` (`My Uploads`) & align `SortFilterSheet.tsx` (`Captured with` / `Orientation`) — `miscellaneous` (pending commit; `FW-06` & `FW-08` preserved)
- [x] **VC-05** — Remove dev diagnostics (`Database`, `Media Storage`, raw `UID`, `"Synced"`) & KPI grid from mobile `ProfileView.tsx` (`phase3Display.ts`, `phase3Display.test.ts`) — `miscellaneous` (pending commit)
- [x] **VC-06** — Remove artificial mobile `SplashOverlay.tsx` theater & repetitive header subtitle (`mobile/App.tsx`, `ExploreListHeader.tsx`) — `miscellaneous` (pending commit)
- [x] **VC-07** — Simplify detail modal chrome, flatten grey EXIF boxes & remove hover instruction clutter (Web & Mobile `WallpaperDetailModal.tsx`, `LightboxOverlay.tsx`, `api/render.ts`) — `miscellaneous` (pending commit)
- [x] **VC-08** — Split oversized UI monoliths (`<LightboxOverlay>`, `<CameraDetailsFields>`, `<ExploreListHeader>`) — `miscellaneous` (pending commit)
- [x] **VC-09** — Remove unused `aistudio/`, `curatedWallpapers.ts`, starter JPEGs, `react-example`, and `"Aperture"` naming (`package.json`, `vite.config.ts`, `server.ts`, `security_spec.md`) — `miscellaneous` (pending commit)
- [x] **VC-10** — Automated cross-platform Light/Dark DOM & build checks passed (`vc10Phase3Craft.test.ts`, `phase3Display.test.ts`, `166/166` web tests, `20/20` mobile tests, `5/5` rules tests, `4/4` evals); live Chrome remote debugging (`DevToolsActivePort` inactive) & iOS/Android simulators unavailable on host Windows environment — `miscellaneous` (pending commit)

*(Rule in [`AGENTS.md`](../../AGENTS.md): Update these checkboxes with branch, SHA, and test counts before running `verify_gate.mjs stamp`.)*

---

## 1. Non-Negotiable Constraints & Compatibility Guardrails

1. **Memory Pre-Flight (`M-0001`–`M-0009`+):**
   Run `memory_store.mjs query --cwd . --q "seo editorial modal render mobile profile splash"` before planning edits. Enforce `.js` ESM imports in `api/*.ts`, `<= 68` / `<= 145` UTF-16 safe metadata bounds, single `decodeURIComponent`, and separate `verify_gate.mjs approve` before `git push`.
2. **Preserve Phase 1 & Phase 2 Contracts:**
   - **SEO Floor:** Redesigning `EditorialSection.tsx` + `api/render.ts` must preserve `>= 300` semantic editorial words (moving real photography/technical copy into a flat unboxed editorial strip), `<= 6` `<strong>` tags, unique safe HTTPS links, and React/SSR parity in [`seoEditorial.test.ts`](../../src/utils/seoEditorial.test.ts).
   - **Accessibility & Features:** Keep focus traps (`modalFocus`), `>= 44×44` tap targets, light/dark contrast, `FW-07` first-photo height (`<= 420px` on `390×844`), and Phase 2 `R1`–`R8` viewer controls intact.
   - **Infrastructure Safety:** **NEVER** rename live Firebase project/database IDs in [`firebase-applet-config.json`](../../firebase-applet-config.json) or break Vercel Blob URL rules in [`firestore.rules`](../../firestore.rules).
3. **Coordinator Exclusives:** `src/App.tsx`, `src/components/Header.tsx`, `api/render.ts`, `vite.config.ts`, `package.json`, `server.ts`, `security_spec.md`, unused asset deletions, shared cross-feature tests, verification, judging, and review gate.

---

## 2. Phase 3 Ticket Scope (`VC-01` – `VC-10`)

- **`VC-01` · Collapse Hero Masthead & Merge Global Controls:** Remove buzzword eyebrow (`"Community wallpaper archive · Free forever..."`), CSS `capitalize` override on `<h1>`, duplicated *"free forever"* copy, and decorative `totalCount` badge from [`HeroMasthead.tsx`](../../src/components/HeroMasthead.tsx); move Theme switcher & Google Sign-In cleanly into [`Header.tsx`](../../src/components/Header.tsx).
- **`VC-02` · Replace Boxed 3-Pillar Bento with Flat Typographic Editorial Band:** Strip the 3 `rounded-2xl` icon cards, `01/02/03` counters, bottom arrow pills, and boxed `"Spread Free Walls..."` prompt from [`EditorialSection.tsx`](../../src/components/EditorialSection.tsx) and SSR [`api/render.ts`](../../api/render.ts), replacing them with an unboxed 3-column typographic footer band + quiet inline share links. Clean up inaccurate `"Desktop 4K"` / web Apple Sign-In text in [`seoContent.ts`](../../src/data/seoContent.ts) and update [`seoEditorial.test.ts`](../../src/utils/seoEditorial.test.ts) without weakening SEO bounds.
- **`VC-03` · Strip Upload AI Telemetry Clutter (Web & Mobile):** Remove pulsing emerald/amber/blue dots, debug strings (`"Visual mood fallback..."`), `"AI vision"` / `"EXIF fallback"` sparkle pill badges, and extra bordered boxes around `"Credited as {name}"` across web & mobile `UploadModal.tsx`. Keep quiet analysis spinner + `Re-detect`.
- **`VC-04` · Flatten SaaS KPI Dashboards in Filters (Web & Mobile):** Replace [`FilterToolbar.tsx`](../../src/components/FilterToolbar.tsx)'s 3-card `Published | Favorites | Downloads` KPI row & `"Primary gear"` strip on `My Uploads` with one inline text summary; keep accessible radio groups (`FW-06`) aligned with [`SortFilterSheet.tsx`](../../mobile/src/components/SortFilterSheet.tsx).
- **`VC-05` · Remove Dev Diagnostics & Dashboards from Mobile Profile:** Strip **`Database: Cloud Firestore · Live`**, **`Media Storage: Vercel Blob`**, raw **`UID`**, green `"Synced"` pill, 2×2 `StatTile` grid, and promo rows from [`ProfileView.tsx`](../../mobile/src/components/ProfileView.tsx); keep clean profile header + inline stats + `My Uploads`, `Preferences`, Sign Out, and Legal links.
- **`VC-06` · Remove Artificial Mobile Splash Theater & Repetitive Header Tagline:** Remove the ~900ms corner-bracket animation & uppercase `"FREE FOREVER · ORIGINAL FULL QUALITY"` delay in [`SplashOverlay.tsx`](../../mobile/src/components/SplashOverlay.tsx), plus repetitive subtitle text in [`mobile/App.tsx`](../../mobile/App.tsx).
- **`VC-07` · Simplify Detail Modal Chrome & Fix Copy Grammar (Web & Mobile):** Strip `"Free forever"` detail eyebrow repetition, flatten nested grey EXIF boxes with hairlines, fix `"1 full-res downloads"` grammar (`FW-10`), and remove Lightbox hover instruction clutter.
- **`VC-08` · Modularize Oversized UI Monoliths:** Extract `<LightboxOverlay>` from web `WallpaperDetailModal.tsx`, `<CameraDetailsFields>` from web `UploadModal.tsx`, and `<ExploreListHeader>` from `mobile/App.tsx` cleanly without altering external props.
- **`VC-09` · Prune AI Studio Leftovers, Fake Personas & Stale Naming:** Verify zero active runtime references then delete `public/assets/aistudio/`, [`curatedWallpapers.ts`](../../src/data/curatedWallpapers.ts), and `src/assets/images/` (adjusting [`vite.config.ts`](../../vite.config.ts) if unused); rename `"name": "react-example"` -> `"freewalls"` in [`package.json`](../../package.json), and replace stale `"Aperture"` references in [`server.ts`](../../server.ts) & [`security_spec.md`](../../security_spec.md).
- **`VC-10` · Cross-Platform Visual & Automated Verification:** Verify Light/Dark themes at `1440×900` & `390×844`/`375×812` with zero layout clipping, dead asset paths, or SEO regression.

---

## 3. Balanced 4-Worker Shard Assignment (`shard_planner.mjs --workers 4`)

| Shard | Tickets | Strictly Owned Paths |
| :--- | :--- | :--- |
| **`01-web-hero-editorial`** | `VC-01`, `VC-02` | `src/data/seoContent.ts`, `src/components/HeroMasthead.tsx`, `src/components/EditorialSection.tsx`, `src/utils/seoEditorial.test.ts` |
| **`02-web-modals-filters`** | `VC-03`, `VC-04`, `VC-07`, `VC-08` | `src/components/FilterToolbar.tsx`, `src/components/UploadModal.tsx`, `src/components/CameraDetailsFields.tsx` (new), `src/components/WallpaperDetailModal.tsx`, `src/components/LightboxOverlay.tsx` (new) |
| **`03-mobile-profile-splash`** | `VC-05`, `VC-06`, `VC-08` | `mobile/src/components/ProfileView.tsx`, `mobile/src/components/SplashOverlay.tsx`, `mobile/src/components/ExploreListHeader.tsx` (new), `mobile/App.tsx` |
| **`04-mobile-modals`** | `VC-03`, `VC-04`, `VC-07` | `mobile/src/components/UploadModal.tsx`, `mobile/src/components/WallpaperDetailModal.tsx`, `mobile/src/components/SortFilterSheet.tsx` |
| **Coordinator (`inherit`)** | Integration, `VC-01`, `VC-02`, `VC-09`, `VC-10` | `src/App.tsx`, `src/components/Header.tsx`, `api/render.ts`, `vite.config.ts`, `package.json`, `server.ts`, `security_spec.md`, unused asset removal |

---

## 4. Verification, Judging & Human Review Gate

1. Integrate Shards `01`–`04` + Coordinator changes on an isolated Phase 3 branch/worktree.
2. Run **all six verification commands** cleanly after the final edit (`npm.cmd run lint`, `npm.cmd run build`, NodeNext `tsc` on `api/*.ts` & `server.ts`, `npx.cmd tsx --test src/utils/*.test.ts`, `npm.cmd --prefix mobile run typecheck`, `npx.cmd tsx --test mobile/src/utils/*.test.ts`) plus `node --test firestore.rules.test.ts` and desktop/mobile visual verification.
3. Dispatch `verifier` (<= 3 retry cycles + `memory_store.mjs log`) -> dispatch independent `judge` (`evals/rubric.json >= 85/100`, zero auto-fails) -> `verify_gate.mjs stamp`.
4. **STOP at the Human Review Gate:** Present the Phase 3 Review Packet and obtain explicit human approval (`ask_question` -> `verify_gate.mjs approve`) before merging or pushing.
