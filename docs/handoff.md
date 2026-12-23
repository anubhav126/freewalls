# Free Walls — Cross-Model Session Handoff

Use this document when continuing work in a new session or another AI model (Codex, Antigravity, Claude, Gemini) so every tool starts from the exact same Git branch, checklist state, and verification baseline.

---

## 1. Exact Git & Branch State

| Item | State |
| :--- | :--- |
| **Main Checkout (`d:\Study\freewalls\freewalls`)** | Checked out on **`phase-1/audit-fixes`**, branched cleanly from `fix/fw03-fw05-audit` (`659138b`). |
| **Completed Branch #1 (GitHub)** | `fix/fw01-fw02-recovery` (`49c4a63`, Judge `98/100`) — delivered `FW-01` & `FW-02`. |
| **Completed Branch #2 (GitHub)** | `fix/fw03-fw05-audit` (integrated `919bab3`, Judge `100/100`; docs updated to `659138b`) — delivered `FW-03`, `FW-04`, `FW-05` (`52/52` web tests, `15/15` mobile tests reported at integration). |
| **Untouched `main` Branch** | `564d8a2` (strict ancestor of `659138b` / `phase-1/audit-fixes`). Merge only after explicit Human Review Gate approval. |
| **Cleaned Up Pre-FW-01 Leftovers** | Reverted redundant `main` prep edits (`package.json`, `src/types/wallpaper.ts`, untracked `api/_lib/libheif-js.d.ts`); `phase-1/audit-fixes` carries the committed `659138b` implementations cleanly. |
| **Legacy Sibling Folders on Disk** | Previous Codex/Antigravity sibling worktrees (`D:\Study\freewalls\freewalls-fw01-fw02`, `freewalls-fw03-*`, `C:\Users\aadhi\.gemini\antigravity\worktrees\7ef80488-...`, plus `D:\Study\freewalls\fw-audit-tests`) still exist on disk from earlier runs. **Do not edit inside those stale worktrees**; always start from `d:\Study\freewalls\freewalls` on `phase-1/audit-fixes` (unless asked to prune old worktrees). |

---

## 2. Live Progress Summary

- **Phase 1 ([`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md)):** **`7 / 19` Done (`FW-01`–`FW-07`)**, **`12` Queued (`FW-08`–`FW-19`)**.
- **Phase 2 ([`docs/phases/phase-2-roadmap.md`](./phases/phase-2-roadmap.md)):** **`0 / 8` Pending (`R1`–`R8`)** — blocked until `FW-06`–`FW-19` pass Phase 1 verification, Judge (`>= 85`), and `P1_SHA` Human Review Gate.
- **Phase 3 ([`docs/phases/phase-3-craft-cleanup.md`](./phases/phase-3-craft-cleanup.md)):** **`0 / 10` Pending (`VC-01`–`VC-10`)** — blocked until `P2_SHA` passes.

### Remaining Phase 1 Queue (`FW-08` – `FW-19`)
1. `FW-08` — Remove duplicate search clear (`×`) / reset controls while keeping focus & filter separation
2. `FW-09` — Shareable `?q=...` search URL history sync (Back/reload without per-keystroke history churn)
5. `FW-10` — Theme toggle aria semantics (`Switch to light mode` vs pressed state), `currentColor` SVGs, singular/plural download grammar
6. `FW-11` — Standardize `thumbnailUrl` + `previewUrl` delivery & idempotent dry-run backfill for legacy records
7. `FW-12` — Cross-browser original download verification & tests (single count, readable filename)
8. `FW-13` — Narrow `"Search wallpapers…"` placeholder + fading/chevron tag scroll cue + keyboard scroll-into-view
9. `FW-14` — Align About editorial copy honestly with web vs. mobile features (e.g. Google vs. Apple Sign-In)
10. `FW-15` — Viewer usage summary + `#terms-use` link + keyboard-accessible `Report issue` control
11. `FW-16` — `"Skip to gallery"` focus link, global visible focus rings, and filtered `index / total` viewer indicator
12. `FW-17` — Floating back-to-top clearance above Legal footer links
13. `FW-18` — Initial & dynamic `<meta name="theme-color">` matching resolved Light/Dark theme
14. `FW-19` — Dedicated `1200×630` landscape home social image (`og-default`) preserving photo previews on detail URLs

---

## 3. Mandatory Pre-Flight for the Next AI Model

Run these commands first from `d:\Study\freewalls\freewalls`:

```sh
git status --short
git worktree list
git log --all --oneline --decorate -n 15
node tools/dev-orchestrator/scripts/memory_store.mjs query --cwd . --q "api media seo thumb exif modal download mobile"
```

- Read [`AGENTS.md`](../AGENTS.md), [`docs/README.md`](./README.md), [`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md), and [`.agent-memory/mistakes.md`](../.agent-memory/mistakes.md) (`M-0001`–`M-0011`).
- Keep `FW-01`–`FW-05` regressions (`mediaRecovery.test.ts`, `modalFocus.test.ts`, `viewerRetryFocus.test.ts`, `fw03*.test.ts`, `fw04*.test.ts`, `fw05DownloadInfo.test.ts`) passing alongside all 6 mandatory repository checks in [`AGENTS.md`](../AGENTS.md).
- **Before `verify_gate.mjs stamp`**, check off completed tickets in [`docs/phases/phase-1-audit-fixes.md`](./phases/phase-1-audit-fixes.md), update [`docs/README.md`](./README.md) and this [`docs/handoff.md`](./handoff.md), run independent `judge` (`>= 85/100`), and **stop for explicit human approval** before `verify_gate.mjs approve`, `git merge`, or `git push`.

---

## 4. Ready-to-Paste Starter Prompt for the Next AI Model

```markdown
You are resuming Free Walls inside `d:\Study\freewalls\freewalls` on branch `phase-1/audit-fixes` (branched from `fix/fw03-fw05-audit` @ `659138b`).

First run pre-flight per AGENTS.md (`git status --short`, `git worktree list`, `git log --all --oneline --decorate -n 15`, and `node tools/dev-orchestrator/scripts/memory_store.mjs query --cwd . --q "api media seo thumb exif modal download mobile"`), and read `AGENTS.md`, `docs/handoff.md`, `docs/phases/phase-1-audit-fixes.md`, and `.agent-memory/mistakes.md` (`M-0001`–`M-0011`).

State:
- `FW-01` through `FW-05` are ALREADY DONE on this branch (`fix/fw01-fw02-recovery` @ `49c4a63` + `fix/fw03-fw05-audit` @ `659138b`). Do NOT redo them; keep all their regression tests passing.
- Legacy sibling worktrees (`freewalls-fw01-fw02`, `freewalls-fw03-*`, etc.) may still exist on disk — do not edit inside them; create any new worker worktrees cleanly from current `HEAD`.

Task:
Continue Phase 1 from `docs/phases/phase-1-audit-fixes.md` for the remaining 14 queued tickets (`FW-06` through `FW-19`) across disjoint parallel shards, integrating centrally, running all 6 verification commands + edge-case checks, updating the live checklist in `docs/phases/phase-1-audit-fixes.md` and `docs/handoff.md`, running independent `judge` (`>= 85/100`), and stopping with a Review Packet (`verify_gate.mjs stamp`) before any merge or push.
```
