# Free Walls — Documentation, Specs & Plan Registry

Central index for all architecture guides, audits, engineering rules, handoffs, and phased implementation plans in this repository. Keep any new planning, audit, handoff, or architectural Markdown document inside [`docs/`](./README.md) (or its domain folder) and register it here so every Antigravity or Codex session stays in sync.

## Current Baseline & Active Branch

- **Workspace Branch:** `hotfix` (branched cleanly from `main` @ `276d5dc` = `P1_SHA`).
- **Completed & Pushed Checkpoints:**
  - `main` (`276d5dc`, Phase 1 complete) — `FW-01`–`FW-19` integrated and fast-forward merged into `main`.
  - `hotfix` (`823fe5b`, Judge `95/100`) — `R8` eligibility/recovery, `R2` EXIF details, `R1` photographer profiles (`R4` removed).
  - `hotfix` (`c26565d`, Judge `96/100`) — `R6` palette extraction/URL filters & `R7` related photographs.
- **Sibling Active Branch:** `feature` (`2ffe94a` in `D:/Study/freewalls/freewalls-feature` — another agent's workspace; keep disjoint).
- **Active Handoff Guide:** [`docs/handoff.md`](./handoff.md)

## Phase Plans ([`docs/phases/`](./phases/phase-1-audit-fixes.md))

| Phase | Document | Scope | Execution Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | [`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md) | Fix 19 web/media/accessibility/discovery/SEO audit issues (`FW-01` – `FW-19`) | **19/19 Implemented & Merged to `main` (`276d5dc` / `P1_SHA`)** |
| **Phase 2** | [`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md) | Implement 7 roadmap features (`R1`–`R3`, `R5`–`R8`: profiles, EXIF, download details, crops, color filters, related photos, publication lifecycle; `R4` removed) | **7/7 Done on `hotfix` (`R1`, `R2`, `R3`, `R5`, `R6`, `R7`, `R8`; pending final `R3`+`R5` commit / `P2_SHA`)** |
| **Phase 3** | [`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md) | De-vibe-code UI/UX, copy, leftover starter branding/assets, and oversized monoliths (`VC-01` – `VC-10`) | **Pending (`0/10`; queued after `hotfix` -> `main` merge / `P2_SHA`)** |

## Architecture, Handoff & Audits

| Document | Purpose |
| :--- | :--- |
| [`docs/handoff.md`](./handoff.md) | Inter-model / inter-session handoff state, active branch/worktree inventory, pre-flight checklist, and copy-paste starter prompt |
| [`docs/codebase-walkthrough.md`](./codebase-walkthrough.md) | End-to-end visual walkthrough with 6 Mermaid diagrams and complete file-by-file inventory synchronized to `659138b` |
| [`docs/vibe-coded-audit.md`](./vibe-coded-audit.md) | Component-by-component audit marking Red (Heavy), Yellow (Moderate), and Green (Clean) components feeding Phase 3 |
| [`docs/ui-experience-audit.md`](./ui-experience-audit.md) | Prioritized web and Expo UI improvements, observed route behavior, and acceptance checks |
| [`docs/ui-agent-tasks.md`](./ui-agent-tasks.md) | Agent-ready UI task briefs with phase dependencies, file ownership, and acceptance checks |
| [`architecture.md`](../architecture.md) | Technical system architecture reference covering schemas, Expo Go OAuth relay, 3-tier media pipeline (`thumbnailUrl` / `previewUrl` / `imageUrl`), SSR, and mobile internals |
| [`security_spec.md`](../security_spec.md) | Cloud Firestore security invariants and the "Dirty Dozen" disallowed payloads |

## Engineering Rules, AI System & Memory

| Document | Purpose |
| :--- | :--- |
| [`AGENTS.md`](../AGENTS.md) | Canonical rules shared by Antigravity & Codex: memory + branch/worktree pre-flight, live phase checklists, disjoint sharding, edge cases, 6 verify checks, Judge (`>= 85`), and Human Review Gate |
| [`CLAUDE.md`](../CLAUDE.md) | Client routing note connecting Antigravity's `dev-orchestrator` plugin and Codex roles/scripts to `AGENTS.md` |
| [`.agent-memory/mistakes.md`](../.agent-memory/mistakes.md) | Persistent ledger (`M-0001`–`M-0011`+) queried before planning work and updated on every verify/judge failure |
| [`.agents/skills/orchestrate/SKILL.md`](../.agents/skills/orchestrate/SKILL.md) | Multi-worker sharding, bounded repairs, and integration workflow skill |
| [`.agents/skills/eval-and-judge/SKILL.md`](../.agents/skills/eval-and-judge/SKILL.md) | Rubric judging (`>= 85/100`) and human sign-off procedure |
| [`.agents/skills/memory-loop/SKILL.md`](../.agents/skills/memory-loop/SKILL.md) | CLI usage for querying and logging deduplicated engineering lessons |
| [`tools/dev-orchestrator/README.md`](../tools/dev-orchestrator/README.md) | Repo-local Codex hooks, roles, planner, and gate runner guide |
| [`mobile/README.md`](../mobile/README.md) | Windows Expo Go setup, `/api/mobile-auth` OAuth relay config, and EAS build workflow |
| [`mobile/task.md`](../mobile/task.md) | Historical 4-phase mobile privacy, navigation, screen, and upload overhaul checklist |
| [`README.md`](../README.md) | Top-level one-line repository summary |

> [!TIP]
> Ephemeral interactive HTML widgets (such as standalone Antigravity UI explorers) and active worker progress scratchpads stay outside the repo in Antigravity's conversation artifacts folder so they do not add Git diff churn.
