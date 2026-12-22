---
name: orchestrate
description: Coordinate multi-file Freewalls changes with balanced worker assignments, bounded repairs, independent verification and review. Use for cross-cutting work or explicit orchestration requests.
---

# Orchestrate

Work from the repository root. The main thread can coordinate directly or ask `orchestrator` for a plan.

1. Run the [memory preflight](../memory-loop/SKILL.md). Include relevant rules in worker and verifier briefs.
2. Settle shared contracts. Group coupled changes, normalize and deduplicate target paths, and reserve shared files for the coordinator. Run `node tools/dev-orchestrator/scripts/shard_planner.mjs --workers 3 pathA pathB pathC`, adjusting the count to available slots. For weighted units, pass `--file` with a JSON array of `{"id":"unit","weight":1}` objects. Map each unit back to explicit file ownership.
3. Dispatch one `shard_worker` per independent shard with the goal, owned paths, exclusions and acceptance tests. Use isolated worktrees if available; in a shared checkout never overlap edits. If depth limits apply, return the assignments to the parent for dispatch. If custom roles are unavailable, give ordinary subagents the corresponding [role instructions](../../../.codex/agents/). Without delegation, execute the shards serially and report that limitation.
4. Have `verifier` check each shard. Collect results and integrate patches only if not already in the shared tree. Run the full [project checks](../../../AGENTS.md) on the integrated result.
5. On failure, log the mistake, return the evidence to its owner, and reverify after repair. After three unsuccessful repair attempts, stop and report the unresolved failure. Never weaken checks.
6. Follow [eval-and-judge](../eval-and-judge/SKILL.md) for independent scoring and the human review gate. Orchestration alone does not authorize a commit, merge or push.
