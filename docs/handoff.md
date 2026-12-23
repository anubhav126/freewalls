# Free Walls — Cross-Model Session Handoff

Use this document when continuing work in a new session or another AI model (Codex, Antigravity, Claude, Gemini) so every tool starts from the exact same Git branch, checklist state, and verification baseline.

---

## 1. Exact Git & Branch State

| Item | State |
| :--- | :--- |
| **Main Checkout (`d:\Study\freewalls\freewalls`)** | Checked out on **`miscellaneous`** (`fce74f4` == `main` == `origin/main` == `origin/miscellaneous`), with Task 10 implemented locally pending human review & commit. |
| **Completed `main` Baseline (`P1_SHA` -> `P2_SHA` -> `fce74f4`)** | `276d5dc` (Phase 1 `FW-01`–`FW-19`) -> `91d6564` (Phase 2 `R1`–`R3`, `R5`–`R8`; `R4` removed) -> `fce74f4` (Phase 3 `VC-01`–`VC-10` + `feature` reconciliation + Task 9). |
| **Reconciled State on `miscellaneous`** | Includes `fce74f4` baseline plus local Task 10 changes (`WallpaperGrid.tsx` row-ordered reading order, `filterKey`/`restoreRevision` hydration & final-batch Load more focus rescue, `WallpaperCard.tsx` fine-hover gating & `data-wallpaper-trigger`, `UnavailableWallpaperModal.tsx` not-found/offline/error recovery, `firebase.ts` `fetchPublicWallpaperLookup`, `viewerNavigation.ts` reload/vanished-card/focus helpers, `modalFocus.ts`, `App.tsx` wiring; `199/199` web tests, `31/31` mobile tests, `6/6` rules tests, `4/4` evals). |
| **Sibling Branch (`D:\Study\freewalls\freewalls-feature`)** | `feature` (`dbab161`) — reconciled into `fce74f4`. |

---

## 2. Live Progress Summary

- **Phase 1 ([`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md)):** **`19 / 19` Done (`FW-01`–`FW-19`)** — merged on `main` @ `276d5dc`.
- **Phase 2 ([`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md)):** **`7 / 7` Done (`R1`, `R2`, `R3`, `R5`, `R6`, `R7`, `R8`; `R4` removed)** — web merged on `main` @ `91d6564`; mobile parity & `M-0011`/`M-0013`/rules fixes merged @ `fce74f4`.
- **Phase 3 ([`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md)):** **`10 / 10` Done (`VC-01`–`VC-10` merged on `main` @ `fce74f4`)**.
- **Audit Follow-ups ([`docs/ui-agent-tasks.md`](./ui-agent-tasks.md)):** **Task 9 Done** (`fce74f4`); **Task 10 Implemented & Verified** (`199/199` web tests, pending review/commit); **Tasks `11`–`12`** awaiting explicit product confirmation (Explore pagination > 80; merge vs separate guest Favorites).

### Next Step
- Complete Human Review Gate & commit/merge Task 10 on `miscellaneous`/`main`.
- External user setup needed: publish `firestore.rules` in Firebase Console (or run `npx firebase login`) and enable `chrome://inspect/#remote-debugging` for live Chrome DevTools viewport verification (`VC-10`).
- Confirm Task 11 (Explore pagination > 80) and Task 12 (guest Favorites merge policy) product decisions before starting Tasks 11–12 in [`docs/ui-agent-tasks.md`](./ui-agent-tasks.md).

---

## 3. Mandatory Pre-Flight for the Next AI Model

Run these commands first from `d:\Study\freewalls\freewalls`:

```sh
git status --short
git worktree list
git log --all --oneline --decorate -n 15
node tools/dev-orchestrator/scripts/memory_store.mjs query --cwd . --q "api media seo thumb exif modal download crop mobile"
```

- Read [`AGENTS.md`](../AGENTS.md), [`docs/README.md`](./README.md), [`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md), and [`.agent-memory/mistakes.md`](../.agent-memory/mistakes.md) (`M-0001`–`M-0011`).
- Keep `FW-01`–`FW-19` and `R1`–`R3`, `R5`–`R8` regressions passing alongside all 6 mandatory repository checks + `firestore.rules.test.ts` + `eval_runner.mjs` in [`AGENTS.md`](../AGENTS.md).
- **Before `verify_gate.mjs stamp`**, check off completed tickets in the active `docs/phases/` file, update [`docs/README.md`](./README.md) and this [`docs/handoff.md`](./handoff.md), run independent `judge` (`>= 85/100`), and **stop for explicit human approval** before `verify_gate.mjs approve`, `git merge`, or `git push`.

---

## 4. Ready-to-Paste Starter Prompt for the Next AI Model

```markdown
You are resuming Free Walls inside `d:\Study\freewalls\freewalls`.

First run pre-flight per AGENTS.md (`git status --short`, `git worktree list`, `git log --all --oneline --decorate -n 15`, and `node tools/dev-orchestrator/scripts/memory_store.mjs query --cwd . --q "api media seo thumb exif modal download crop mobile"`), and read `AGENTS.md`, `docs/handoff.md`, `docs/phases/phase-2-roadmap.md`, `docs/phases/phase-3-craft-cleanup.md`, and `.agent-memory/mistakes.md` (`M-0001`–`M-0011`).

State:
- Phase 1 (`FW-01`–`FW-19`) is DONE and merged into `main` (`276d5dc`).
- Phase 2 (`R1`–`R3`, `R5`–`R8`; `R4` removed) is DONE on `hotfix`. Another agent is working on `feature` (`D:\Study\freewalls\freewalls-feature`) — do not touch its worktree.

Task:
Continue from the current Phase 2 / Phase 3 boundary (`docs/phases/phase-3-craft-cleanup.md`) across balanced disjoint parallel shards, integrating centrally, running all 6 verification commands + `firestore.rules.test.ts` + `eval_runner.mjs`, updating the live checklists and `docs/handoff.md`, running independent `judge` (`>= 85/100`), and stopping with a Review Packet (`verify_gate.mjs stamp`) before any merge or push.
```
