# Free Walls UI implementation tasks

Use this dispatch guide with the [UI audit](./ui-experience-audit.md), [handoff](./handoff.md), and live phase checklists. The audit reviewed `659138b`. Preflight for this guide found `60fa5b8` on `phase-1/audit-fixes` with FW-06 and FW-07 committed, and FW-08 and FW-09 present in working-tree edits with pending commits. Verify the live state before assigning work.

## Copy into your agent

> Work from the Free Walls repository root. Read AGENTS.md, docs/handoff.md, and docs/ui-agent-tasks.md. Run branch, worktree, and memory preflight. Start with Task 0, then take the next eligible task in the active phase. Reconcile existing edits and sibling worktrees before writing. For each task, use its owned files, preserve existing behavior outside the task, and return verification evidence against its acceptance checks. The coordinator owns shared integration files and review state. Follow the repo's six checks, independent judging, and human review gate for applicable Git operations.

## Phase 1

| Task | Scope and ownership | Acceptance |
| --- | --- | --- |
| **0. Reconcile current discovery work** | FW-06–FW-09. Review existing `App.tsx`, `FilterToolbar.tsx`, `WallpaperGrid.tsx`, `seo.ts`, and existing task tests. Start with verification of the pending FW-08/FW-09 tree. | One search clear control restores focus and preserves filters. Reset clears the intended scope. Queries survive reload and a pasted URL. Back and Forward restore gallery and detail state without an entry per keystroke. Cover blank queries, percent signs, Unicode, and the 390 px first-photo target. |
| **1. Finish shell and filter accessibility** | FW-10, FW-13, FW-16, FW-17, FW-18. Own `Header.tsx`, `FilterToolbar.tsx`, `index.html`. Coordinator wires skip link and footer positioning in `App.tsx`. Task 2 owns viewer position and download grammar. Start after Task 0. | Theme control exposes a coherent name and state. Browser theme color matches on initial load and toggles. Tags visibly scroll and keyboard focus follows. Skip link reaches results. Footer links stay reachable at 320 px and 200% zoom in both themes. |
| **2. Finish viewer, download, and legal access** | FW-10 grammar, FW-12, FW-15, FW-16 viewer position. Own `WallpaperDetailModal.tsx`, `wallpaperDownload.ts`, `LegalPage.tsx`, and `legalContent.ts`. Coordinator wires filtered position and server-rendered Terms anchor. | Viewer shows position in filtered results and returns focus on close. Original download exposes format and dimensions. Verify Chrome, Safari, and Firefox link behavior, filename, and single count. Usage text links to the Terms section on a direct load and client navigation. Reporting is keyboard accessible and includes the photo URL. |
| **3. Align public content and sharing** | FW-14, FW-19. Own `src/data/seoContent.ts` and `public/og-default.png`. Coordinator owns `api/render.ts` and `src/utils/seo.ts`. | Match web and native sign-in claims to shipped behavior. Gallery social card is 1200 × 630. Valid photo routes retain individual previews. Check SSR and React parity and preserve metadata bounds. |
| **4. Finish legacy media coverage** | FW-11. Use the media boundary in the [Phase 1 plan](./phases/phase-1-audit-fixes.md). This remains part of Phase 1 completion. | Dry-run detects legacy thumbnail and preview gaps. Exercise repeat runs against disposable fixtures. Existing originals stay downloadable through failed or missing derivatives. |

After Task 0, Tasks 1–4 can proceed as independent component patches. The coordinator serializes shared `App.tsx`, `api/render.ts`, and `seo.ts` changes.

## Phase 2 and Phase 3

Keep the sequence and prerequisites in the [Phase 2 roadmap](./phases/phase-2-roadmap.md) and [Phase 3 plan](./phases/phase-3-craft-cleanup.md). Use these briefs to assign the UI work within those phases.

| Task | Scope and ownership | Acceptance |
| --- | --- | --- |
| **5. Contributor review and publish recovery** | Build on R8 and coordinate with VC-03/VC-04. Own the web and native `UploadModal.tsx` components. Coordinator wires the publication status contract and success actions in each app root. | Preserve selected photo and manual edits through dismissed sign-in and recoverable failures. Explain public credit and location handling before Publish. Show processing, failure with retry, and published states. Successful publication offers a direct view action. Duplicate retries yield one publication. |
| **6. Viewer features and photo details** | Follow R1–R3, R5, and R7 dependencies. R4 was removed from Phase 2. Use dedicated viewer subcomponents or helpers per roadmap shard and one owner per platform viewer for final composition. After feature integration, apply VC-07. | Original image is the initial view. Show verified metadata, format choices, and their file details. Adjusting a crop does not register a download. Related photos preserve the user’s route back to their results. |
| **7. Editorial and account cleanup** | VC-01/02/04/05/06/09. Use the Phase 3 ownership matrix. Recheck remaining VC-01 scope against FW-07 before editing. Group native profile and splash changes apart from web editorial components. | First photo remains visible within the Phase 1 target. Editorial copy remains available in server and client output. Profile centers on identity, uploads, and preferences. Startup and shared branding feel consistent across platforms. |
| **8. Cross-platform release verification** | VC-10 plus end-to-end checks from the audit. Verification owner gathers evidence from desktop web, narrow web, and native. | In both themes, verify focus, readable controls, Back and reload, download, guest save/sign-in, and interrupted upload recovery. Check 320 px, 390 × 844, 1440 × 900, 200% zoom, reduced motion, native safe areas, and larger type. Record unavailable environments explicitly. |

## Audit follow-ups to schedule explicitly

These items go beyond the current phase tickets. The proposed order is feed recovery, gallery navigation, then scope decisions for pagination and Favorites. Schedule them with the phase coordinator to avoid overlapping existing work.

| Task | Scope and ownership | Acceptance |
| --- | --- | --- |
| **9. Recover from failed data loads** | Implemented & reconciled onto `miscellaneous`. `WallpaperGrid.tsx` presents recovery/retry state and `src/lib/firebase.ts` returns authoritative vs cached snapshots (`galleryLoad.ts`). | Distinguish initial load, authoritative empty catalog, no matches, offline cache, and failed request. Retry is reachable. Cached cards survive an empty cache-only snapshot. Account views independently distinguish empty from failed. |
| **10. Improve gallery reading order and return behavior** | Implemented & verified on `miscellaneous` (`199/199` web tests; `WallpaperGrid.tsx`, `WallpaperCard.tsx`, `PhotographerProfileView.tsx`, `UnavailableWallpaperModal.tsx`, `viewerNavigation.ts`, `modalFocus.ts`, `WallpaperDetailModal.tsx`, `firebase.ts`, `App.tsx`; awaiting review/commit). | Row-ordered direct CSS grid matches sort & Tab order, focusable `Load more` rescues final-batch focus (click & observer), corner actions gate hover hiding on `(hover:hover) and (pointer:fine)`, `filterKey`/`restoreRevision` preserves visible count across cache hydration & `popstate`, and missing/offline/error recovery stays mounted on retry without Back-button traps. |
| **11. Decide and implement archive pagination** | Confirm whether Explore should expose every eligible photo. If approved, assign `src/lib/firebase.ts` and any agreed server query changes, with coordinator wiring in `App.tsx`. Take after Tasks 9 and 10. | With more than 80 eligible test records, reach later pages with no duplicates or missing records. Define filters and counts across pages. Cover equal sort keys, retry, and initial server-rendered content. |
| **12. Define guest Favorites behavior** | Decide whether local saves merge into the account or stay separate. Coordinator owns account wiring in `App.tsx` and `mobile/App.tsx`; workers own guest state messaging in the respective views. | Explain the policy on guest Favorites, retain access to local saves after sign-in according to the chosen policy, and verify empty cloud state, duplicates, offline, retries, and signing out. |

## Worker handoff

Return the task and phase IDs, starting SHA, changed paths, acceptance evidence, verification commands and counts, and any blockers. Run relevant shard checks and the six project checks after the final integrated edit. Use disposable fixtures for account, upload, and media scenarios. The coordinator updates phase ledger and handoff and presents the review packet under AGENTS.md.
