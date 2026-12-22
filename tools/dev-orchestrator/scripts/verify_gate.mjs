import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const rubric = JSON.parse(fs.readFileSync(new URL('../evals/rubric.json', import.meta.url), 'utf8'));
const stampFile = '.agent-memory/.verify-stamp.json';

function git(cwd, args, env = process.env) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function repositoryRoot(cwd = process.cwd()) {
  return git(cwd, ['rev-parse', '--show-toplevel']);
}

// Match Antigravity's working-tree signature, not HEAD or status. Never stage
// user changes or treat a failed Git operation as a reusable signature.
function signature(root) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freewalls-index-'));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index'), GIT_OBJECT_DIRECTORY: dir };
    git(root, ['add', '-A'], env);
    git(root, ['rm', '-f', '--cached', '--ignore-unmatch', stampFile], env);
    return git(root, ['write-tree'], env).slice(0, 16);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function readStamp(root) {
  const file = path.join(root, stampFile);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function validScore(score) {
  return Number.isFinite(score) && score >= rubric.passThreshold && score <= 100;
}

function checkReview(root, stamp) {
  if (!stamp || stamp.verifyPassed !== true) return 'Fresh verification is required.';
  if (stamp.judgePassed !== true || !validScore(stamp.judgeScore)) {
    return `Independent Judge PASS (${rubric.passThreshold}–100) required.`;
  }
  if (stamp.signature !== signature(root)) return 'Workspace changed. Verify, judge and review again.';
}

export function evaluateCommandGate(command, cwd) {
  // A guard for direct shell commands, not a general shell parser.
  if (/\bgit(?:\.exe)?\b[\s\S]*--no-verify\b/i.test(command)) {
    return { decision: 'deny', reason: 'Project rules forbid --no-verify.' };
  }
  // Allow global options and quoted arguments, but not longer command names like merge-base.
  const gitOperation = /\bgit(?:\.exe)?["']?\s+(?:-\S+\s+(?:(?:"[^"]*"|'[^']*'|[^\s'"-]\S*)\s+)?)*(?:merge|rebase|push|cherry-pick)(?![\w-])/i;
  const prMerge = /\bgh(?:\.exe)?["']?\s+(?:(?:-R|--repo)\s+\S+\s+)?pr\s+merge(?![\w-])/i;
  if (!gitOperation.test(command) && !prMerge.test(command)) return { decision: 'allow' };

  const root = repositoryRoot(cwd);
  const stamp = readStamp(root);
  const reason = checkReview(root, stamp);
  if (reason) return { decision: 'deny', reason };
  if (stamp.humanReviewed !== true) {
    return { decision: 'ask', reason: 'Present the Review Packet and record explicit human approval first.' };
  }
  return { decision: 'allow' };
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      cwd: { type: 'string' },
      'verify-passed': { type: 'boolean' },
      'judge-passed': { type: 'boolean' },
      'judge-score': { type: 'string' },
    },
  });
  const action = positionals[0] ?? 'status';
  if (positionals.length > 1 || !['status', 'stamp', 'approve'].includes(action)) {
    throw new Error('Expected status, stamp or approve.');
  }
  const root = repositoryRoot(values.cwd);
  if (action === 'status') {
    const stamp = readStamp(root);
    const currentSignature = signature(root);
    return { exists: !!stamp, currentSignature, stale: !!stamp && stamp.signature !== currentSignature, stamp };
  }

  let next;
  if (action === 'stamp') {
    const judgeScore = Number(values['judge-score']);
    if (!values['verify-passed'] || !values['judge-passed'] || !validScore(judgeScore)) {
      throw new Error('Require --verify-passed --judge-passed --judge-score with a passing score.');
    }
    next = { signature: signature(root), verifyPassed: true, judgePassed: true, judgeScore, humanReviewed: false };
  } else {
    const stamp = readStamp(root);
    const reason = checkReview(root, stamp);
    if (reason) throw new Error(reason);
    next = { ...stamp, humanReviewed: true };
  }
  next.updatedAt = new Date().toISOString();
  const file = path.join(root, stampFile);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  return next;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(main(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
