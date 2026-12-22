# Freewalls dev-orchestrator

Open this Git checkout in local Codex with Node.js and Git on PATH. Start a new thread so Codex
loads the [shared rules](../../AGENTS.md). No Gemini installation, API key for Gemini, Python
workflow or global Codex configuration is needed.

**One-time setup:** Review [the project hooks](../../.codex/hooks.json) and
[their handler](scripts/codex_hook.mjs). In the Codex CLI, use `/hooks` in the trusted project
to review and trust both definitions. Codex skips untrusted hooks and asks for review again
when their definitions change. See [Codex hooks](https://learn.chatgpt.com/docs/hooks).

Try: **`$orchestrate Plan a web and mobile change to wallpaper titles. Show file ownership and tests; don't edit yet.`**

- [Roles](../../.codex/agents/): orchestrator, shard_worker, verifier, judge and memory.
  The worker has a distinct name so Codex's built-in worker stays available.
- [Skills](../../.agents/skills/): `$orchestrate`, `$memory-loop` and `$eval-and-judge`.
  When a client lacks custom roles, the main thread can supply the role instructions directly.
- SessionStart retrieves up to five recent workspace and user mistakes. PreToolUse checks direct
  shell commands for the protected Git operations listed in the shared rules. It does not
  intercept other clients, arbitrary scripts or every shell alias. Verification before a normal
  commit is an instruction, not a hook prompt. Neither the hook nor a stamp proves a human reviewed
  the work; the coordinator must obtain explicit approval.

Antigravity continues to run its installed plugin. The planner, memory format and rubric here
are adapted from that plugin. Both clients use the same project memory and ignored review stamp;
the Codex gate also validates the numeric score and requires a separate approval step.
No application runtime imports this directory.

Run `node tools/dev-orchestrator/scripts/eval_runner.mjs` from the repository root to test the
planner, memory, configured hook commands and gate in disposable repositories. This does not
stamp or approve your checkout. Use `node tools/dev-orchestrator/scripts/verify_gate.mjs status`
to check the current review state.
