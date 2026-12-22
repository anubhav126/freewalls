# Freewalls — Antigravity and Codex

Read and apply [AGENTS.md](./AGENTS.md) before working. It is the shared source of truth for
memory, the six verification commands, edge cases, bounded repairs, judging and human sign-off.

## Antigravity

Keep using the [dev-orchestrator](customization://dev-orchestrator) plugin and its native hooks.
Use the plugin's `orchestrate` skill (`run_workflow`) or `orchestrator` agent for multi-file work.
Use `shard_planner.mjs` to balance disjoint targets, dispatch one `worker` per isolated
`share` or `branch` workspace, and use `verifier`, `memory` and `judge` for the shared workflow.
Use the plugin's own skills in place of the Codex skill links. Run its self-tests with
`node "$HOME/.gemini/config/plugins/dev-orchestrator/scripts/eval_runner.mjs"` in PowerShell or a POSIX shell.

## Codex

Use [AGENTS.md](./AGENTS.md) directly. The [project setup](tools/dev-orchestrator/README.md)
uses native Codex roles, repository skills and hooks; no Antigravity installation is required.
