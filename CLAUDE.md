# CLAUDE.md — Antigravity Multi-Agent Engineering Rules

This repository is governed by **Antigravity** and the [`dev-orchestrator`](customization://dev-orchestrator) multi-agent plugin.

## Non-Negotiable Rules

1. **Always Run Verify Before Merge, Commit, or Push**
   - Never run `git merge`, `git rebase`, `git push`, or `gh pr merge` on unverified code.
   - Never use `--no-verify`.
   - Re-run verification **after the final edit** cleanly (no skipped, mocked-out, or relaxed assertions):
     - `npm.cmd run lint`
     - `npm.cmd run build`
     - `npx.cmd tsc --ignoreConfig --noEmit --module nodenext --moduleResolution nodenext --target es2022 --types node --skipLibCheck api/render.ts api/sitemap.ts`
     - `npx.cmd tsx --test src/utils/*.test.ts`
     - `npm.cmd --prefix mobile run typecheck`
     - `npx.cmd tsx --test mobile/src/utils/*.test.ts`
   - Stamp verification & Judge state before merge:
     ```powershell
     node "C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/verify_gate.mjs" stamp --cwd . --verify-passed --judge-passed --judge-score <SCORE>
     ```

2. **Never Skip Edge Cases**
   - Every feature, API endpoint, parser, filter, UI component, or security rule must explicitly handle and test:
     - Empty, `null`, `undefined`, whitespace-only, and malformed inputs
     - Boundary values (`0`, `1`, max sizes, oversized payloads, invalid file formats)
     - Authentication & permission boundaries (unauthenticated, wrong owner, expired tokens)
     - Concurrency, retries, partial failures, network timeouts, and offline states
     - Windows / POSIX path differences and NodeNext `.js` ESM specifiers (critical for `api/*.ts`)

3. **Equal Task Sharding & Auto Error-Correction Loop**
   - Use the `orchestrate` skill (`run_workflow`) or `orchestrator` subagent with `node "C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/shard_planner.mjs"` to divide multi-file work equally into disjoint shards.
   - Dispatch isolated `worker` subagents in `share`/`branch` workspaces (one shard per worker; zero overlapping file ownership).
   - Run `verifier` on every shard and again after integration. On failure, log the mistake via `memory` and run targeted error-fix retries (max 3 attempts).

4. **Evals, Judging & Mandatory Human Review Gate**
   - Before any merge or push, run `judge` against `evals/rubric.json` (`>= 85/100`; auto-fails immediately if edge cases were skipped or verification is missing/stale).
   - **Mandatory Human Review:** Stop and present a complete Review Packet (changed files, shard summary, full verification output, edge cases verified, Judge score, mistakes logged) and wait for explicit user approval before running:
     ```powershell
     node "C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/verify_gate.mjs" approve --cwd .
     ```

5. **Persistent Memory & Mistake Logging**
   - **Before starting work:** Query `memory` for matching prior mistakes in [`.agent-memory/mistakes.md`](./.agent-memory/mistakes.md):
     ```powershell
     node "C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/memory_store.mjs" query --cwd . --q "<domain-or-files>"
     ```
   - **Whenever an error, regression, missed edge case, or review correction happens:** Log it permanently:
     ```powershell
     node "C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/memory_store.mjs" log --cwd . --domain "<domain>" --source "<verifier|judge|human-review>" --mistake "<what went wrong>" --cause "<root cause>" --rule "<prevention rule>" --verify "<check>" --files "<comma-separated-files>"
     ```

6. **Self-Test the Orchestrator System**
   - Run the AI system's own eval suite anytime:
     ```powershell
     node "C:/Users/aadhi/.gemini/config/plugins/dev-orchestrator/scripts/eval_runner.mjs"
     ```
