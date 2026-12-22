#!/usr/bin/env node
/**
 * Equal task sharding planner for multi-agent orchestration.
 * Balances work items across N workers using greedy LPT scheduling
 * (by estimated weight / file size) and guarantees strictly disjoint ownership.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Estimate relative weight of a task target (bytes if file exists, or item count fallback).
 */
export function estimateTargetWeight(target, cwd = process.cwd()) {
  if (Number.isFinite(target?.weight)) {
    return Math.max(1, target.weight);
  }
  const targetPath = typeof target === 'string' ? target : target?.path;
  if (!targetPath) return 100;
  try {
    const resolved = path.isAbsolute(targetPath) ? targetPath : path.resolve(cwd, targetPath);
    const stat = fs.statSync(resolved);
    if (stat.isFile()) return Math.max(100, stat.size);
    if (stat.isDirectory()) return 2000;
  } catch {
    // Non-file task unit (e.g., module name or requirement ID)
  }
  return 500;
}

/**
 * Divide items evenly across `agentCount` worker buckets with balanced total weight
 * and deterministic ordering.
 */
export function planEqualShards(items, agentCount = 2, cwd = process.cwd()) {
  const normalizedItems = Array.isArray(items) ? items : [];
  if (normalizedItems.length === 0) {
    return [];
  }

  const workerCount = Math.max(1, Math.min(Math.floor(Number(agentCount)) || 1, normalizedItems.length));
  const owners = new Set();
  const weighted = normalizedItems.map((item, idx) => {
    const id = String(typeof item === 'string' ? item : item?.id || item?.path || '').trim();
    if (!id) throw new Error(`Missing target at position ${idx + 1}`);
    const resolved = path.resolve(cwd, id.replaceAll('\\', '/'));
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (owners.has(key)) throw new Error(`Duplicate shard target: ${id}`);
    owners.add(key);
    return {
      index: idx,
      item,
      id,
      weight: estimateTargetWeight(item, cwd),
    };
  });

  // Sort descending by weight for balanced longest-processing-time-first distribution
  weighted.sort((a, b) => b.weight - a.weight || a.index - b.index);

  const shards = Array.from({ length: workerCount }, (_, idx) => ({
    shardId: `worker-${idx + 1}`,
    workerIndex: idx + 1,
    totalWeight: 0,
    items: [],
  }));

  for (const entry of weighted) {
    let minIdx = 0;
    for (let i = 1; i < shards.length; i++) {
      if (
        shards[i].totalWeight < shards[minIdx].totalWeight ||
        (shards[i].totalWeight === shards[minIdx].totalWeight &&
          shards[i].items.length < shards[minIdx].items.length)
      ) {
        minIdx = i;
      }
    }
    shards[minIdx].items.push(entry.id);
    shards[minIdx].totalWeight += entry.weight;
  }

  return shards.map((shard) => ({
    ...shard,
    itemCount: shard.items.length,
  }));
}

function parseCliArgs(argv) {
  const out = { workers: 2, cwd: process.cwd(), items: [], jsonFile: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--workers' && argv[i + 1]) {
      out.workers = Number(argv[++i]);
    } else if (arg === '--cwd' && argv[i + 1]) {
      out.cwd = path.resolve(argv[++i]);
    } else if (arg === '--file' && argv[i + 1]) {
      out.jsonFile = path.resolve(argv[++i]);
    } else if (!arg.startsWith('--')) {
      out.items.push(arg);
    }
  }
  return out;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  let items = opts.items;
  if (opts.jsonFile) {
    items = JSON.parse(fs.readFileSync(opts.jsonFile, 'utf8'));
  }
  const shards = planEqualShards(items, opts.workers, opts.cwd);
  console.log(JSON.stringify({ workerCount: shards.length, shards }, null, 2));
}
