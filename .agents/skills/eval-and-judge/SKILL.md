---
name: eval-and-judge
description: Evaluate a Freewalls change against the orchestrator rubric and prepare a review packet. Use for independent judging, verification evidence, or merge and push readiness.
---

# Evaluate and judge

Collect the final [verification output](../../../AGENTS.md) and edge-case evidence for each shard and the integrated result. The orchestrator self-test checks the tooling; it does not score the change.

Give an independent `judge` (or a fresh reviewer using the [judge role](../../../.codex/agents/judge.toml)) the request, staged, unstaged and untracked changes, memory brief and raw results. Require category scores, evidence, automatic failures and a verdict against the [rubric](../../../tools/dev-orchestrator/evals/rubric.json).

Missing independent review, stale evidence, an automatic failure or a score below 85/100 blocks a pass. Log corrections via [memory-loop](../memory-loop/SKILL.md). Verify and judge again after edits, including tracked memory changes.

After a pass, follow the project stamp and review procedure. A request to prepare a review, permission to use tools or approval of an earlier tree is not human sign-off for this tree.
