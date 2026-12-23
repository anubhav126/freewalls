# Free Walls — Cross-Model Session Handoff

Use this document when continuing work in a new session or another AI model (Codex, Antigravity, Claude, Gemini) so every tool starts from the exact same Git branch, checklist state, and verification baseline.

---

## 1. Exact Git & Branch State

| Item | State |
| :--- | :--- |
| **Main Checkout (`d:\Study\freewalls\freewalls`)** | Checked out on **`hotfix`**, branched cleanly from `main` (`276d5dc`). |
| **Completed `main` Baseline (`P1_SHA`)** | `276d5dc` — Phase 1 (`FW-01`–`FW-19`) fast-forward merged to `main`. |
| **Phase 2 Batch 1 (`hotfix`)** | `823fe5b` (Judge `95/100`, pushed to `origin/hotfix`) — delivered `R8`, `R2`, `R1` (`R4` removed). |
| **Phase 2 Batch 2 (`hotfix`)** | `c26565d` (Judge `96/100`, pushed to `origin/hotfix`) — delivered `R6`, `R7`. |
| **Phase 2 Batch 3 (`hotfix`)** | Working tree verified (`159/159` web tests, `15/15` mobile tests, `5/5` rules tests, `4/4` evals) — delivers `R5` (cropped/resized exports) & `R3` (download file details), pending Judge/commit/push & `hotfix` -> `main` merge. |
| **Sibling Branch (`D:\Study\freewalls\freewalls-feature`)** | `feature` (`2ffe94a`) — active sibling worktree from another agent; do not modify its worktree or overwrite its commits. |

---

## 2. Live Progress Summary

- **Phase 1 ([`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md)):** **`19 / 19` Done (`FW-01`–`FW-19`)** — merged on `main` @ `276d5dc`.
- **Phase 2 ([`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md)):** **`7 / 7` Done (`R1`, `R2`, `R3`, `R5`, `R6`, `R7`, `R8` on `hotfix`; `R4` removed)** — **`0` Queued**.
- **Phase 3 ([`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md)):** **`0 / 10` Pending (`VC-01`–`VC-10`)** — ready once `hotfix` + `feature` are integrated onto `main` (`P2_SHA`).

### Next Step (`0` Remaining in Phase 2)
- After explicit Human Review Gate approval of `R5` + `R3` on `hotfix`, push to `origin/hotfix`, coordinate merge with `feature` into `main` (`P2_SHA`), and begin Phase 3 ([`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md)).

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
