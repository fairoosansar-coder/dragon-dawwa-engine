/**
 * Persist comparative run outputs for restart recovery and personal playback.
 */

import fs from 'node:fs';
import path from 'node:path';
import { persistRoot } from '../../persist.ts';
import type { ComparativeRunResult } from './orchestrator.ts';

function enabled(): boolean {
  return Boolean(process.env.DD_PERSIST_DIR);
}

function runDir(): string {
  return path.join(persistRoot(), 'research', 'comparative');
}

function safe(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
}

const memory = new Map<string, ComparativeRunResult>();

export function archiveComparativeRun(result: ComparativeRunResult): void {
  memory.set(result.runId, result);
  if (!enabled()) return;
  fs.mkdirSync(runDir(), { recursive: true });
  fs.writeFileSync(path.join(runDir(), `${safe(result.runId)}.json`), JSON.stringify({ savedAt: new Date().toISOString(), result }));
}

export function readComparativeRun(runId: string): ComparativeRunResult | undefined {
  const hit = memory.get(runId);
  if (hit) return hit;
  if (!enabled()) return undefined;
  try {
    const file = JSON.parse(fs.readFileSync(path.join(runDir(), `${safe(runId)}.json`), 'utf8')) as { result: ComparativeRunResult };
    memory.set(runId, file.result);
    return file.result;
  } catch {
    return undefined;
  }
}

export function clearComparativeArchiveMemory(): void {
  memory.clear();
}
