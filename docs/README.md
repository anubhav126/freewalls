# Free Walls — Documentation, Specs & Plan Registry

Central index for all architecture guides, audits, engineering rules, handoffs, and phased implementation plans in this repository. Keep any new planning, audit, handoff, or architectural Markdown document inside [`docs/`](./README.md) (or its domain folder) and register it here so every Antigravity or Codex session stays in sync.

## Current Baseline & Active Branch

- **Workspace Branch:** `miscellaneous` (`fce74f4` == `main`, with local Task 10 changes awaiting review/commit).
- **Completed & Pushed Checkpoints:**
  - `main` (`276d5dc` = `P1_SHA`) — Phase 1 (`FW-01`–`FW-19`) integrated and fast-forward merged into `main`.
  - `hotfix` -> `main` (`823fe5b`, `c26565d`, `91d6564` = `P2_SHA`) — Phase 2 (`R1`–`R3`, `R5`–`R8`; `R4` removed) integrated and fast-forward merged into `main` and `miscellaneous`.
  - `miscellaneous` -> `main` (`fce74f4`) — Phase 3 (`VC-01`–`VC-10`) + `feature` (`dbab161`) reconciliation + Task 9 (`galleryLoad.ts` recovery, `firestore.rules` `M-0010`/`M-0013` fix, `/photographer/:id` SSR, `tools/palette-backfill.ts`, `M-0011` replacement capture reset, `viewerNavigation` depth unwind, mobile Phase 2 parity).
  - Working tree (`miscellaneous`): Task 10 (gallery row reading order, focusable Load more with click/observer focus rescue, `filterKey`/`restoreRevision` hydration safety, fine-pointer quick-action hover gating, reload/Back/vanished-card/offline/error recovery & return focus) implemented & verified (`199/199` web tests, `31/31` mobile tests, `6/6` rules tests, `4/4` evals; pending review/commit).
- **Sibling Worktree:** `feature` (`dbab161` in `D:/Study/freewalls/freewalls-feature` — kept read-only during reconciliation).
- **Active Handoff Guide:** [`docs/handoff.md`](./handoff.md)

## Phase Plans ([`docs/phases/`](./phases/phase-1-audit-fixes.md))

| Phase | Document | Scope | Execution Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | [`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md) | Fix 19 web/media/accessibility/discovery/SEO audit issues (`FW-01` – `FW-19`) | **19/19 Implemented & Merged to `main` (`276d5dc` / `P1_SHA`)** |
| **Phase 2** | [`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md) | Implement 7 roadmap features (`R1`–`R3`, `R5`–`R8`: profiles, EXIF, download details, crops, color filters, related photos, publication lifecycle; `R4` removed) | **7/7 Reconciled & Merged on `main` (`91d6564` -> `fce74f4`)** |
| **Phase 3** | [`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md) | De-vibe-code UI/UX, copy, leftover starter branding/assets, and oversized monoliths (`VC-01` – `VC-10`) | **10/10 Merged on `main` (`fce74f4`)** |

## Architecture, Handoff & Audits

| Document | Purpose |
| :--- | :--- |
| [`docs/handoff.md`](./handoff.md) | Inter-model / inter-session handoff state, active branch/worktree inventory, pre-flight checklist, and copy-paste starter prompt |
| [`docs/codebase-walkthrough.md`](./codebase-walkthrough.md) | End-to-end visual walkthrough with 6 Mermaid diagrams and complete file-by-file inventory synchronized to `659138b` |
| [`docs/vibe-coded-audit.md`](./vibe-coded-audit.md) | Component-by-component audit marking Red (Heavy), Yellow (Moderate), and Green (Clean) components feeding Phase 3 |
| [`docs/ui-experience-audit.md`](./ui-experience-audit.md) | Prioritized web and Expo UI improvements, observed route behavior, and acceptance checks |
| [`docs/ui-agent-tasks.md`](./ui-agent-tasks.md) | Agent-ready UI task briefs with phase dependencies, file ownership, and acceptance checks |
| [`docs/architecture-interview-guide.md`](./architecture-interview-guide.md) | Newcomer-first architectural map, subsystem deep-dive (incl. 5-photo batch uploads), resume bullets, and system design interview talking points |
| [`architecture.md`](../architecture.md) | Technical system architecture reference covering schemas, Expo Go OAuth relay, 3-tier media pipeline (`thumbnailUrl` / `previewUrl` / `imageUrl`), SSR, and mobile internals |
| [`security_spec.md`](../security_spec.md) | Cloud Firestore security invariants and the "Dirty Dozen" disallowed payloads |

## Engineering Rules, AI System & Memory

| Document | Purpose |
| :--- | :--- |
| [`AGENTS.md`](../AGENTS.md) | Canonical rules shared by Antigravity & Codex: memory + branch/worktree pre-flight, live phase checklists, disjoint sharding, edge cases, 6 verify checks, Judge (`>= 85`), and Human Review Gate |
| [`CLAUDE.md`](../CLAUDE.md) | Client routing note connecting Antigravity's `dev-orchestrator` plugin and Codex roles/scripts to `AGENTS.md` |
| [`.agent-memory/mistakes.md`](../.agent-memory/mistakes.md) | Persistent ledger (`M-0001`–`M-0012`+) queried before planning work and updated on every verify/judge failure |
| [`.agents/skills/orchestrate/SKILL.md`](../.agents/skills/orchestrate/SKILL.md) | Multi-worker sharding, bounded repairs, and integration workflow skill |
| [`.agents/skills/eval-and-judge/SKILL.md`](../.agents/skills/eval-and-judge/SKILL.md) | Rubric judging (`>= 85/100`) and human sign-off procedure |
| [`.agents/skills/memory-loop/SKILL.md`](../.agents/skills/memory-loop/SKILL.md) | CLI usage for querying and logging deduplicated engineering lessons |
| [`tools/dev-orchestrator/README.md`](../tools/dev-orchestrator/README.md) | Repo-local Codex hooks, roles, planner, and gate runner guide |
| [`mobile/README.md`](../mobile/README.md) | Windows Expo Go setup, `/api/mobile-auth` OAuth relay config, and EAS build workflow |
| [`mobile/task.md`](../mobile/task.md) | Historical 4-phase mobile privacy, navigation, screen, and upload overhaul checklist |
| [`README.md`](../README.md) | Top-level one-line repository summary |

> [!TIP]
> Ephemeral interactive HTML widgets (such as standalone Antigravity UI explorers) and active worker progress scratchpads stay outside the repo in Antigravity's conversation artifacts folder so they do not add Git diff churn.
