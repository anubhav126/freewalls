# Free Walls · Phase 2 Plan — Eight Roadmap Features (`R1` – `R8`)

Execute **Phase 2** only after [Phase 1](./phase-1-audit-fixes.md) passes all checks, Judge scoring, and Human Review Gate sign-off (`P1_SHA`). Branch a clean Phase 2 integration worktree from `P1_SHA` (leaving original checkout and `P1_SHA` untouched), query `memory_store.mjs` for Phase 1 lessons, balance **8 disjoint shards** with `shard_planner.mjs --workers 8`, and run Phase 2 via `dev-orchestrator`.

> [!NOTE]
> **R4 Reconciliation:** Keeping landing/editorial overview pages free of lock/home marketing clutter, **R4** implements reversible phone lock-screen & desktop preview overlays **strictly inside an opt-in viewer stage preview toggle** (`Original` default), never altering downloaded files or counting as downloads.

## Live Phase 2 Ticket Checklist (`0 / 8 Done` — Blocked on Phase 1 `P1_SHA`)

- [ ] **R1** — Shareable photographer profiles & unified credit links
- [ ] **R2** — Richer verified EXIF details (raw focal length, 35mm equiv only when verified, orientation-correct ratio)
- [ ] **R3** — File details at download across Original, JPEG, and `R5` crop
- [ ] **R4** — Opt-in reversible Lock-Screen & Desktop preview toggle inside detail stage
- [ ] **R5** — Opt-in locked-ratio crop & sanitized resize export (`9:19.5`, `16:9`, `16:10`, `21:9`)
- [ ] **R6** — Deterministic palette extraction & accessible color/tone filters
- [ ] **R7** — Bounded related-photographs selector preserving gallery filter/scroll/focus
- [ ] **R8** — Full publication check & recovery lifecycle (`processing`/`ready`/`failed`) + backward compatibility

*(Rule in [`AGENTS.md`](../../AGENTS.md): Update these checkboxes with branch, SHA, and test counts before running `verify_gate.mjs stamp`.)*

---

## 1. Shared Boundary Contracts (Coordinator-Owned Wiring)

| Boundary | Producers -> Consumers & Central Integration |
| :--- | :--- |
| **Public Catalog Eligibility** | `R8` defines one backward-compatible helper (`ready`/legacy valid vs `processing`/`failed`/private); `R1`, `R6`, `R7` consume it; Coordinator enforces it in public feeds, `/wallpaper/:id`, SSR `api/render.ts`, `api/sitemap.ts`, and search. |
| **Photo Metadata & Exports** | `R2` supplies normalized EXIF/35mm equivalent facts; `R5` exposes locked aspect-ratio crop geometry & exported file details; `R3` consumes actual variant sizes/formats wired to the single download handler. |
| **Detail Viewer Composition** | `R4` (device overlays), `R5` (crop & export UI), `R7` (related photos), and `R3` (download variant details) stay modular; Coordinator composes tabs/panels, focus order, and navigation once in `WallpaperDetailModal`. |
| **Upload Processing Pipeline** | `R8` owns `processing`/`ready`/`failed` state + idempotent owner retry; `R6` owns dominant palette extraction; Coordinator wires both so palette failure **never** hides or blocks publishing a valid photo. |

---

## 2. The 8 Roadmap Worker Shards (`R1` – `R8`, Prioritizing `R8`, `R5`, `R2` if Capped)

- **`R1` · Photographer profiles:** Shareable profile route using stable public identity, unified credit link component on both cards and viewer reaching the same reloadable URL, eligible public grid, camera gear summary, and total public downloads (excluding unpublished records); test duplicate names, missing gear, zero uploads, unknown profiles, and Back restoration.
- **`R2` · Richer EXIF details:** Display file format, orientation-correct aspect ratio, raw focal length, and 35mm equivalent **only** from verified EXIF metadata or known sensor data (omit unknown equivalents cleanly; never display estimates as measured; keep location private); test rotated portrait, landscape, known equivalent, and corrupt/empty EXIF.
- **`R3` · File details at download:** Reuse FW-05's single accessible download button to inspect dimensions, format, and size across Selected Original, optional JPEG, and `R5` crop export—explicitly distinguishing exact bytes vs. estimates; test single count per download, zero on previews/switches, keyboard access, and `390×844` visibility.
- **`R4` · Lock-screen and desktop previews:** Opt-in reversible preview toggle strictly inside the viewer stage (`Original` | `Phone Lock Screen` sample clock overlay | `Desktop` dock/taskbar overlay) consuming `R5` crop geometry cleanly when active, with keyboard switching, light/dark contrast, portrait/landscape handling, unobstructed original default, and zero effect on downloads/counts.
- **`R5` · Crop and resize downloads:** Opt-in crop preview & sanitized export for `9:19.5`, `16:9`, `16:10`, and `21:9` respecting orientation, locked aspect ratios, repositioning, bounded canvas/RAM usage, privacy-stripped filename, uncropped original default, Reset with zero download side effects, plus portrait/landscape, rotated source, small source, and failed export tests.
- **`R6` · Palette extraction and color filters:** Deterministic dominant-color extraction during upload stored cleanly with tone filters (`dark`, `warm`, `pastel`, etc.), accessible keyboard-navigable color swatches + labels, non-blocking upload fallback on extraction error, and an idempotent dry-run backfill script (disposable data only); test missing palettes, combined search/orientation, reset, zero matches, reload, and Back.
- **`R7` · Related photographs:** Bounded deterministic selector via shared tags or same photographer excluding current ID and unpublished records, omitted cleanly when empty, restoring original filtered result set/focus/scroll when navigating and avoiding recursive modal stack leaks; test ties, duplicates, unpublished items, and items outside current filter.
- **`R8` · Publication checks and recovery:** Explicit `processing`, `ready`, and `failed` states plus backward-compatible path so legacy valid records remain visible; publish publicly only when thumbnail and preview both validate; owner-only visibility + permission-checked idempotent retry preserving last valid published version on replacement; simulate failed derivative, partial completion, duplicate delivery, out-of-order retry races, and wrong-owner (`403`) checks.

---

## 3. Combined Regression Verification, Judging & Human Review Gate

1. Merge `R1`–`R8` serially onto the Phase 2 integration branch (`R8`, `R2` -> `R1`, `R6`, `R7` -> `R5`, `R4`, `R3`), integrate shared catalog/viewer/upload hooks cleanly, and test upgrades from `P1_SHA` disposable fixtures.
2. Execute end-to-end cross-phase scenarios (`upload failure -> owner retry -> publish -> profile/palette/related discovery`, `EXIF -> R4 preview toggle -> R5 crop export -> R3 size/count`, keyboard-only & 200% zoom) + **all 19 Phase 1 checks** + **all 6 repository verification commands**.
3. Dispatch `verifier` (max 3 repair cycles + `memory_store.mjs log`) -> dispatch independent `judge` (`evals/rubric.json >= 85/100`, 0 auto-fails) -> `verify_gate.mjs stamp`.
4. **STOP at the Phase 2 Human Review Gate:** Present the Combined Review Packet (`P1_SHA`, Phase 2 commit SHA, per-phase worker counts/concurrency, `FW-01`–`FW-19` & `R1`–`R8` evidence matrix, full command outputs, Judge score, mistakes logged) and obtain explicit human approval (`ask_question` -> `verify_gate.mjs approve`) before merging or pushing (or advancing to [Phase 3](./phase-3-craft-cleanup.md)).
