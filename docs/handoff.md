# Free Walls — Cross-Model Session Handoff

Use this document when continuing work in a new session or another AI model (Codex, Antigravity, Claude, Gemini) so every tool starts from the exact same Git branch, checklist state, and verification baseline.

---

## 1. Exact Git & Branch State

| Item | State |
| :--- | :--- |
| **Main Checkout (`d:\Study\freewalls\freewalls`)** | Checked out on **`miscellaneous`**, reconciling `cd72b28` (Phase 3 `VC-01`–`VC-10`) + `feature` (`dbab161`, including `9f5ea57` & `b28afc8`) ahead of `main` (`91d6564`). |
| **Completed `main` Baseline (`P1_SHA` -> `P2_SHA`)** | `276d5dc` (Phase 1 `FW-01`–`FW-19`) -> `91d6564` (Phase 2 `R1`–`R3`, `R5`–`R8`; `R4` removed; fast-forward merged to `main` and `miscellaneous`). |
| **Reconciled State on `miscellaneous`** | Includes Phase 3 (`VC-01`–`VC-10`), `firestore.rules` `M-0010`/`M-0013` fix, `api/process-upload.ts` `ownsWallpaperForUpload`, `/photographer/:id` SSR, `tools/palette-backfill.ts`, Task 9 (`galleryLoad.ts` recovery + Retry UI), `M-0011` replacement capture reset, `viewerNavigation` depth unwind (`M-0012`/`M-0015`), and mobile `retryWallpaper`/`Related photographs`/`focalLength35mm`/direct `View photo` parity. |
| **Sibling Branch (`D:\Study\freewalls\freewalls-feature`)** | `feature` (`dbab161`) — source worktree inspected read-only during reconciliation. |

---

## 2. Live Progress Summary

- **Phase 1 ([`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md)):** **`19 / 19` Done (`FW-01`–`FW-19`)** — merged on `main` @ `276d5dc`.
- **Phase 2 ([`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md)):** **`7 / 7` Done (`R1`, `R2`, `R3`, `R5`, `R6`, `R7`, `R8`; `R4` removed)** — web merged on `main` @ `91d6564`; mobile parity & `M-0011`/`M-0013`/rules fixes reconciled onto `miscellaneous`.
- **Phase 3 ([`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md)):** **`10 / 10` Done (`VC-01`–`VC-10` on `miscellaneous` `cd72b28`)**.
- **Audit Follow-ups ([`docs/ui-agent-tasks.md`](./ui-agent-tasks.md)):** **Task 9 Done** (`galleryLoad.ts` + retry recovery reconciled onto `miscellaneous`); **Tasks `10`–`12`** queued after `main` merge, `firestore.rules` deploy, and live browser verification.

### Next Step
- Complete verification & Human Review Gate on reconciled `miscellaneous`, merge `miscellaneous` -> `main`, deploy updated `firestore.rules` & run live browser check (`VC-10`), then implement Tasks `10`–`12` in [`docs/ui-agent-tasks.md`](./ui-agent-tasks.md).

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
