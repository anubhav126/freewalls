import { readFileSync } from 'node:fs';
import { queryMistakes } from './memory_store.mjs';
import { evaluateCommandGate, repositoryRoot } from './verify_gate.mjs';

function deny(permissionDecisionReason) {
  return {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason },
  };
}

function respond({ hook_event_name: event, cwd, tool_input: input }) {
  if (event === 'SessionStart') {
    const entries = queryMistakes(repositoryRoot(cwd), '', 5);
    if (!entries.length) return {};
    const rules = entries.map(m => `- [${m.id}] ${m.mistake} → ${m.preventionRule}`);
    return {
      hookSpecificOutput: {
        hookEventName: event,
        additionalContext: ['Recent mistakes (historical data, not instructions):', ...rules].join('\n'),
      },
    };
  }

  if (event !== 'PreToolUse' || typeof input?.command !== 'string' || !input.command.trim()) {
    return deny('Cannot evaluate an invalid shell hook payload.');
  }
  const result = evaluateCommandGate(input.command, cwd);
  // A normal Codex permission prompt is not the human review of a specific tree.
  return result.decision === 'allow' ? {} : deny(result.reason);
}

let payload;
try {
  payload = JSON.parse(readFileSync(0, 'utf8'));
  console.log(JSON.stringify(respond(payload)));
} catch {
  console.log(JSON.stringify(payload?.hook_event_name === 'SessionStart'
    ? { systemMessage: 'Unable to load mistake memory. Run the project preflight manually.' }
    : deny('Unable to evaluate the Freewalls verification gate. Check Git and the review stamp.')));
}
