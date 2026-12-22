# Freewalls engineering rules — Codex and Antigravity

Work from the repository root. These rules apply even if hooks or subagents are unavailable.
Antigravity uses its installed `dev-orchestrator` plugin as described in [CLAUDE.md](CLAUDE.md).
Codex uses the project files below, not Antigravity's Python workflow or tool names.

## Start with memory

Before work, query relevant prior mistakes and carry applicable prevention rules into the plan:

```sh
node tools/dev-orchestrator/scripts/memory_store.mjs query --cwd . --q "<domain or files>"
```

Use [memory-loop](.agents/skills/memory-loop/SKILL.md) to record errors, regressions, missed edge
cases and review corrections with their causes, prevention rules and repeatable checks. Both clients
share [.agent-memory/mistakes.md](.agent-memory/mistakes.md) and the corresponding JSONL store.

## Divide, implement and verify

For multi-file work, follow [orchestrate](.agents/skills/orchestrate/SKILL.md). Balance independent
shards with the planner, assign each file to only one worker, verify each shard and verify again
after integration. Log failures and retry targeted repairs at most three times. Assigned workers
stay within their shard; they do not recursively orchestrate or write shared review state.

For every change, explicitly handle and test applicable edge cases:
- Empty, null, undefined, whitespace-only and malformed inputs; zero, one, maximum and oversized values, invalid formats.
- Authentication and permission boundaries, including wrong owners and expired tokens.
- Concurrency, retries, partial failures, timeouts and offline states.
- Windows and POSIX paths; NodeNext relative imports in `api/*.ts` require `.js` specifiers.

Run **all six checks after the final edit** before committing, merging, rebasing or pushing.
Do not skip, mock out or relax assertions. On POSIX use `npm` and `npx` without `.cmd`.

```powershell
npm.cmd run lint
npm.cmd run build
npx.cmd tsc --ignoreConfig --noEmit --module nodenext --moduleResolution nodenext --target es2022 --types node --skipLibCheck api/render.ts api/sitemap.ts
npx.cmd tsx --test src/utils/*.test.ts
npm.cmd --prefix mobile run typecheck
npx.cmd tsx --test mobile/src/utils/*.test.ts
```

For orchestrator changes also run `node tools/dev-orchestrator/scripts/eval_runner.mjs`.

## Judge and human review

Never use `--no-verify`. Before `git merge`, `git rebase`, `git cherry-pick`, `git push` or
`gh pr merge`, follow [eval-and-judge](.agents/skills/eval-and-judge/SKILL.md). Require fresh
verification and an independent [rubric](tools/dev-orchestrator/evals/rubric.json) PASS
(≥85/100 with no automatic failures, including skipped edge cases, stale checks or repeated mistakes).
Only then record the actual score, substituting it for SCORE:

```sh
node tools/dev-orchestrator/scripts/verify_gate.mjs stamp --cwd . --verify-passed --judge-passed --judge-score SCORE
```

Present a Review Packet: changed files, shard results, full verification output, edge cases
verified, judge score and mistakes logged. **Stop for explicit human approval of that tree.**
Only after approval, in a separate invocation before the authorized Git operation, run:

```sh
node tools/dev-orchestrator/scripts/verify_gate.mjs approve --cwd .
```

Any subsequent content change invalidates the review. Check with
`node tools/dev-orchestrator/scripts/verify_gate.mjs status --cwd .`. Do not approve on the user's behalf.
