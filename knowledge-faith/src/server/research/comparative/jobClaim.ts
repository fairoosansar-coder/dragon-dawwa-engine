/**
 * Atomic job claims + restart recovery helpers for comparative research.
 * Process-local maps alone cannot coordinate workers — claims are persisted under DD_PERSIST_DIR.
 */

import fs from 'node:fs';
import path from 'node:path';
import { persistRoot } from '../../persist.ts';

export interface JobClaimRecord {
  jobId: string;
  workerId: string;
  claimedAt: string;
  expiresAt: string;
  stage: string;
  ownerScope: string | null;
  fingerprint: string;
}

function enabled(): boolean {
  return Boolean(process.env.DD_PERSIST_DIR);
}

function claimDir(): string {
  return path.join(persistRoot(), 'research', 'claims');
}

function safe(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
}

function claimPath(jobId: string): string {
  return path.join(claimDir(), `${safe(jobId)}.json`);
}

/** Attempt an atomic claim via O_EXCL create. Returns false if another worker holds a live claim. */
export function tryClaimJob(input: {
  jobId: string;
  workerId: string;
  stage: string;
  fingerprint: string;
  ownerScope?: string | null;
  ttlMs?: number;
}): boolean {
  if (!enabled()) {
    // Without persist dir, fall back to in-process exclusive Map (single worker only).
    return memoryClaim(input);
  }
  fs.mkdirSync(claimDir(), { recursive: true });
  const ttlMs = input.ttlMs ?? 10 * 60_000;
  const now = Date.now();
  const file = claimPath(input.jobId);
  try {
    if (fs.existsSync(file)) {
      const existing = JSON.parse(fs.readFileSync(file, 'utf8')) as JobClaimRecord;
      if (Date.parse(existing.expiresAt) > now && existing.workerId !== input.workerId) {
        return false;
      }
      // Expired or same worker — reclaim.
      fs.unlinkSync(file);
    }
  } catch {
    /* race: continue to exclusive create */
  }
  const record: JobClaimRecord = {
    jobId: input.jobId,
    workerId: input.workerId,
    claimedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
    stage: input.stage,
    ownerScope: input.ownerScope ?? null,
    fingerprint: input.fingerprint,
  };
  try {
    fs.writeFileSync(file, JSON.stringify(record), { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

export function releaseJobClaim(jobId: string, workerId: string): void {
  if (!enabled()) {
    memoryRelease(jobId, workerId);
    return;
  }
  try {
    const file = claimPath(jobId);
    if (!fs.existsSync(file)) return;
    const existing = JSON.parse(fs.readFileSync(file, 'utf8')) as JobClaimRecord;
    if (existing.workerId === workerId) fs.unlinkSync(file);
  } catch {
    /* ignore */
  }
}

export function readJobClaim(jobId: string): JobClaimRecord | null {
  if (!enabled()) return memoryRead(jobId);
  try {
    return JSON.parse(fs.readFileSync(claimPath(jobId), 'utf8')) as JobClaimRecord;
  } catch {
    return null;
  }
}

/** In-memory fallback when DD_PERSIST_DIR is unset (dev / tests). */
const memoryClaims = new Map<string, JobClaimRecord>();

function memoryClaim(input: {
  jobId: string;
  workerId: string;
  stage: string;
  fingerprint: string;
  ownerScope?: string | null;
  ttlMs?: number;
}): boolean {
  const now = Date.now();
  const existing = memoryClaims.get(input.jobId);
  if (existing && Date.parse(existing.expiresAt) > now && existing.workerId !== input.workerId) {
    return false;
  }
  const ttlMs = input.ttlMs ?? 10 * 60_000;
  memoryClaims.set(input.jobId, {
    jobId: input.jobId,
    workerId: input.workerId,
    claimedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
    stage: input.stage,
    ownerScope: input.ownerScope ?? null,
    fingerprint: input.fingerprint,
  });
  return true;
}

function memoryRelease(jobId: string, workerId: string): void {
  const existing = memoryClaims.get(jobId);
  if (existing?.workerId === workerId) memoryClaims.delete(jobId);
}

function memoryRead(jobId: string): JobClaimRecord | null {
  return memoryClaims.get(jobId) ?? null;
}

export function clearMemoryJobClaims(): void {
  memoryClaims.clear();
}

/** Idempotent audio render key — includes voice/render config so duplicates do not cross users. */
export function audioRenderIdentity(input: {
  runId: string;
  language: string;
  scriptDigest: string;
  ownerScope: string | null;
  voiceConfig: string;
}): string {
  return [input.runId, input.language, input.scriptDigest, input.ownerScope ?? 'anon', input.voiceConfig].join('|');
}
