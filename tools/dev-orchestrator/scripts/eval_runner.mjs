import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { logMistake, queryMistakes } from './memory_store.mjs';
import { planEqualShards } from './shard_planner.mjs';
import { evaluateCommandGate } from './verify_gate.mjs';

const scripts = fileURLToPath(new URL('.', import.meta.url));
const hooks = JSON.parse(fs.readFileSync(new URL('../../../.codex/hooks.json', import.meta.url))).hooks;

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'freewalls eval '));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const cwd = path.join(tmp, 'repo');
  const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, GIT_CONFIG_NOSYSTEM: '1' };
  fs.mkdirSync(cwd);
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(cwd, '.gitignore'), '.agent-memory/.verify-stamp.json\n');
  const nested = path.join(cwd, 'a folder');
  fs.mkdirSync(nested);

  function gate(...args) {
    return spawnSync(process.execPath, [path.join(scripts, 'verify_gate.mjs'), ...args], {
      cwd: nested, encoding: 'utf8', env,
    });
  }
  function hook(event, command) {
    const config = hooks[event][0];
    if (event === 'PreToolUse') assert.match('Bash', new RegExp(config.matcher));
    const handler = config.hooks[0];
    const shellCommand = process.platform === 'win32' ? handler.commandWindows : handler.command;
    const input = JSON.stringify({ hook_event_name: event, cwd: nested, tool_name: 'Bash', tool_input: { command } });
    const result = spawnSync(shellCommand, { cwd: nested, shell: true, encoding: 'utf8', input, env });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  return { cwd, git, gate, hook };
}

test('planner balances disjoint shards and rejects ambiguous ownership', () => {
  assert.deepEqual(planEqualShards([], 3), []);
  assert.equal(planEqualShards(['one'], 9).length, 1);
  const units = [9, 8, 5, 4].map((weight, i) => ({ id: String(i), weight }));
  const shards = planEqualShards(units, 2);
  assert.deepEqual(shards.map(s => s.totalWeight), [13, 13]);
  assert.deepEqual(shards.flatMap(s => s.items).sort(), ['0', '1', '2', '3']);
  assert.throws(() => planEqualShards(['src/a', '.\\src\\a']), /Duplicate/);
  for (const item of [null, undefined, ' ', {}]) {
    assert.throws(() => planEqualShards([item]), /Missing/);
  }
});

test('actual configured hooks run in a nested directory, with isolated mistake memory', t => {
  const { cwd, hook } = fixture(t);
  // Exercise command quoting and Git root discovery against the real hook files.
  fs.cpSync(path.join(scripts, '..'), path.join(cwd, 'tools/dev-orchestrator'), { recursive: true });
  assert.deepEqual(hook('SessionStart'), {});
  const mistake = { domain: 'test', mistake: 'Wrong file', preventionRule: 'Check paths' };
  const options = { syncGlobal: false };
  assert.throws(() => logMistake(cwd, { ...mistake, mistake: ' ' }, options));
  logMistake(cwd, mistake, options);
  assert.equal(logMistake(cwd, mistake, options).deduplicated, true);
  fs.appendFileSync(path.join(cwd, '.agent-memory/mistakes.jsonl'), 'null\n{broken\n');
  assert.equal(queryMistakes(cwd, 'test', 5, { includeGlobal: false }).length, 1);
  const start = hook('SessionStart').hookSpecificOutput;
  assert.equal(start.hookEventName, 'SessionStart');
  assert.match(start.additionalContext, /Check paths/);
  assert.deepEqual(hook('PreToolUse', 'git status'), {});
  for (const cmd of [null, '  ', 'git push', 'git commit --no-verify']) {
    assert.equal(hook('PreToolUse', cmd).hookSpecificOutput.permissionDecision, 'deny');
  }
});

test('shell gate checks protected commands but permits routine Git inspection', t => {
  const { cwd } = fixture(t);
  for (const cmd of ['git merge feature', 'git rebase main', 'git cherry-pick abc', 'gh pr merge 1',
    'git.exe -C "a folder" push', 'git status; git push', 'git commit --no-verify']) {
    assert.equal(evaluateCommandGate(cmd, cwd).decision, 'deny', cmd);
  }
  for (const cmd of ['git diff', 'git status', 'git merge-base HEAD main', 'git log --oneline', 'npm run build']) {
    assert.equal(evaluateCommandGate(cmd, cwd).decision, 'allow', cmd);
  }
});

test('approval requires a passing score and the exact verified tree, including untracked files', t => {
  const { cwd, git, gate, hook } = fixture(t);
  fs.cpSync(path.join(scripts, '..'), path.join(cwd, 'tools/dev-orchestrator'), { recursive: true });
  const stamp = score => gate('stamp', '--verify-passed', '--judge-passed', '--judge-score', score);
  const decision = () => hook('PreToolUse', 'git push').hookSpecificOutput?.permissionDecision;
  assert.notEqual(gate('approve').status, 0);
  for (const score of ['84', '101', 'NaN']) assert.notEqual(stamp(score).status, 0);
  assert.notEqual(gate('stamp', '--verify-passed', '--judge-score', '99').status, 0);
  const pass = stamp('85');
  assert.equal(pass.status, 0, pass.stderr);
  assert.equal(JSON.parse(pass.stdout).humanReviewed, false);
  assert.equal(decision(), 'deny');
  assert.equal(gate('approve').status, 0);
  assert.equal(decision(), undefined);
  assert.equal(git('diff', '--cached', '--name-only'), '');
  git('add', '-A');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
  assert.equal(decision(), undefined);
  fs.writeFileSync(path.join(cwd, 'new.txt'), 'unreviewed');
  assert.equal(decision(), 'deny');
  assert.notEqual(gate('approve').status, 0);
  assert.equal(stamp('100').status, 0);
  assert.equal(decision(), 'deny');
  assert.equal(gate('approve').status, 0);
  fs.appendFileSync(path.join(cwd, '.gitignore'), '# changed\n');
  assert.equal(decision(), 'deny');
  fs.writeFileSync(path.join(cwd, '.agent-memory/.verify-stamp.json'), '{broken');
  assert.equal(decision(), 'deny');
});
