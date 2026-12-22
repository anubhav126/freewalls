#!/usr/bin/env node
/**
 * Persistent cross-session Memory & Mistake-Log store.
 * Stores structured lessons and mistakes in workspace `.agent-memory/`
 * and optionally mirrors global entries to `~/.agent-memory/`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function getGlobalMemoryDir() {
  return path.join(os.homedir(), '.agent-memory');
}

export function getMemoryPaths(workspaceDir = process.cwd(), useGlobal = false) {
  const baseDir = useGlobal
    ? getGlobalMemoryDir()
    : path.join(path.resolve(workspaceDir), '.agent-memory');
  return {
    baseDir,
    markdownPath: path.join(baseDir, 'mistakes.md'),
    jsonlPath: path.join(baseDir, 'mistakes.jsonl'),
  };
}

export function ensureMemoryStore(workspaceDir = process.cwd(), useGlobal = false) {
  const paths = getMemoryPaths(workspaceDir, useGlobal);
  fs.mkdirSync(paths.baseDir, { recursive: true });
  if (!fs.existsSync(paths.markdownPath)) {
    fs.writeFileSync(
      paths.markdownPath,
      [
        '# Mistake & Engineering Memory Log',
        '',
        'Logged automatically by the Memory Agent whenever verification, eval judging, or human review catches an error or missed edge case.',
        'Every agent reads matching entries before starting new work.',
        '',
      ].join('\n'),
      'utf8',
    );
  }
  if (!fs.existsSync(paths.jsonlPath)) {
    fs.writeFileSync(paths.jsonlPath, '', 'utf8');
  }
  return paths;
}

export function readEntries(jsonlPath) {
  if (!fs.existsSync(jsonlPath)) return [];
  const raw = fs.readFileSync(jsonlPath, 'utf8');
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const entry = JSON.parse(trimmed);
      if (entry && typeof entry.fingerprint === 'string' &&
          typeof entry.mistake === 'string' && typeof entry.preventionRule === 'string' &&
          (!entry.files || Array.isArray(entry.files))) {
        entries.push(entry);
      }
    } catch {
      // Skip corrupted lines without crashing memory retrieval
    }
  }
  return entries;
}

function makeFingerprint(domain, mistake, rootCause) {
  return crypto
    .createHash('sha256')
    .update(`${domain.trim().toLowerCase()}|${mistake.trim().toLowerCase()}|${rootCause.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * Append a mistake record with deduplication by fingerprint.
 */
export function logMistake(workspaceDir, input, options = {}) {
  const { syncGlobal = true } = options;
  const domain = String(input.domain || 'general').trim();
  const mistake = String(input.mistake || '').trim();
  const rootCause = String(input.rootCause || '').trim();
  const preventionRule = String(input.preventionRule || '').trim();
  const verifyCheck = String(input.verifyCheck || '').trim();
  const source = String(input.source || 'verifier').trim();
  const files = Array.isArray(input.files)
    ? input.files.map((f) => String(f).trim()).filter(Boolean)
    : [];

  if (!mistake || !preventionRule) {
    throw new Error('Both "mistake" and "preventionRule" are required.');
  }

  const fingerprint = makeFingerprint(domain, mistake, rootCause);
  const nowIso = new Date().toISOString();

  const appendToStore = (useGlobal) => {
    const paths = ensureMemoryStore(workspaceDir, useGlobal);
    const existing = readEntries(paths.jsonlPath);
    const duplicate = existing.find((e) => e.fingerprint === fingerprint);
    if (duplicate) {
      return { deduplicated: true, entry: duplicate, paths };
    }

    const nextNumber = existing.length + 1;
    const entry = {
      id: `M-${String(nextNumber).padStart(4, '0')}`,
      fingerprint,
      recordedAt: nowIso,
      domain,
      source,
      files,
      mistake,
      rootCause: rootCause || 'Not specified',
      preventionRule,
      verifyCheck: verifyCheck || 'Run full project verification suite',
    };

    fs.appendFileSync(paths.jsonlPath, `${JSON.stringify(entry)}\n`, 'utf8');

    const mdBlock = [
      `## ${entry.id}: ${entry.mistake}`,
      `- **Date:** ${entry.recordedAt}`,
      `- **Domain:** ${entry.domain} | **Caught by:** ${entry.source}`,
      ...(entry.files.length ? [`- **Files:** ${entry.files.map((f) => `\`${f}\``).join(', ')}`] : []),
      `- **Root Cause:** ${entry.rootCause}`,
      `- **Prevention Rule:** ${entry.preventionRule}`,
      `- **Verify Check:** ${entry.verifyCheck}`,
      '',
    ].join('\n');

    fs.appendFileSync(paths.markdownPath, `${mdBlock}\n`, 'utf8');
    return { deduplicated: false, entry, paths };
  };

  const localResult = appendToStore(false);
  if (syncGlobal) {
    appendToStore(true);
  }
  return localResult;
}

/**
 * Retrieve relevant past mistakes matching keywords/domains/files (local + global merged & deduplicated).
 */
export function queryMistakes(workspaceDir, query = '', limit = 10, options = {}) {
  const { includeGlobal = true } = options;
  const localPaths = getMemoryPaths(workspaceDir, false);
  const globalPaths = getMemoryPaths(workspaceDir, true);
  const mergedMap = new Map();

  const sources = includeGlobal
    ? [...readEntries(localPaths.jsonlPath), ...readEntries(globalPaths.jsonlPath)]
    : readEntries(localPaths.jsonlPath);

  for (const entry of sources) {
    if (!mergedMap.has(entry.fingerprint)) {
      mergedMap.set(entry.fingerprint, entry);
    }
  }

  const allEntries = Array.from(mergedMap.values());
  const tokens = String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9._/-]+/)
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) {
    return allEntries
      .sort((a, b) => String(b.recordedAt || '').localeCompare(String(a.recordedAt || '')))
      .slice(0, limit);
  }

  const scored = allEntries
    .map((entry) => {
      const haystack = [
        entry.domain,
        entry.mistake,
        entry.rootCause,
        entry.preventionRule,
        entry.verifyCheck,
        ...(entry.files || []),
      ]
        .join(' ')
        .toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) score += 1;
      }
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || String(b.entry.recordedAt).localeCompare(String(a.entry.recordedAt)));

  return scored.slice(0, limit).map((item) => item.entry);
}

function parseFlags(argv) {
  const cmd = argv[0] || 'list';
  const flags = { _: [] };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      flags._.push(a);
    }
  }
  return { cmd, flags };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { cmd, flags } = parseFlags(process.argv.slice(2));
  const cwd = flags.cwd ? path.resolve(String(flags.cwd)) : process.cwd();

  if (cmd === 'init') {
    const localPaths = ensureMemoryStore(cwd, false);
    console.log(JSON.stringify({ ok: true, ...localPaths }, null, 2));
  } else if (cmd === 'log') {
    const res = logMistake(
      cwd,
      {
        domain: flags.domain,
        source: flags.source,
        mistake: flags.mistake,
        rootCause: flags.cause,
        preventionRule: flags.rule,
        verifyCheck: flags.verify,
        files: flags.files ? String(flags.files).split(',') : [],
      },
      { syncGlobal: flags['no-global'] !== true },
    );
    console.log(JSON.stringify(res, null, 2));
  } else if (cmd === 'query') {
    const q = flags.q || flags._.join(' ');
    const results = queryMistakes(cwd, String(q || ''), Number(flags.limit || 10));
    console.log(JSON.stringify({ count: results.length, entries: results }, null, 2));
  } else {
    const entries = queryMistakes(cwd, '', Number(flags.limit || 20));
    console.log(JSON.stringify({ count: entries.length, entries }, null, 2));
  }
}
