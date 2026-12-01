import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Public documented daily ceiling for api.sunnah.com. */
export const DAILY_LIMIT = 5000;

export interface ApiBudgetState {
  /** UTC calendar day key YYYY-MM-DD */
  day: string;
  /** Requests already counted for `day`. */
  used: number;
}

function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function apiBudgetPath(outDir: string): string {
  return join(outDir, 'sunnah-api-budget.json');
}

export function readApiBudget(outDir: string, now = new Date()): ApiBudgetState {
  const path = apiBudgetPath(outDir);
  const today = utcDay(now);
  if (!existsSync(path)) return { day: today, used: 0 };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<ApiBudgetState>;
    if (raw.day === today && typeof raw.used === 'number' && Number.isFinite(raw.used) && raw.used >= 0) {
      return { day: today, used: Math.floor(raw.used) };
    }
  } catch {
    /* corrupt budget file → start fresh for today */
  }
  return { day: today, used: 0 };
}

export function writeApiBudget(outDir: string, state: ApiBudgetState): void {
  mkdirSync(outDir, { recursive: true });
  const path = apiBudgetPath(outDir);
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  renameSync(tmp, path);
}

/**
 * Validate a finite nonnegative integer run cap and clamp it to the remaining daily allowance.
 * Persists nothing; callers record usage after the run via `recordApiUsage`.
 */
export function resolveApiRequestCap(
  outDir: string,
  requested: unknown,
  now = new Date(),
): { cap: number; remaining: number; used: number; day: string } {
  const budget = readApiBudget(outDir, now);
  const remaining = Math.max(0, DAILY_LIMIT - budget.used);
  if (remaining <= 0) {
    throw new Error(
      `Sunnah API daily budget exhausted for ${budget.day} (${budget.used}/${DAILY_LIMIT}). Try again tomorrow (UTC).`,
    );
  }
  let want = DAILY_LIMIT;
  if (requested != null && requested !== '') {
    const n = typeof requested === 'number' ? requested : Number(requested);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      throw new Error(`--max-api-requests must be a finite nonnegative integer (got ${String(requested)})`);
    }
    want = n;
  }
  const cap = Math.min(want, remaining);
  if (cap <= 0) {
    throw new Error(`No Sunnah API request budget remaining for ${budget.day}`);
  }
  return { cap, remaining, used: budget.used, day: budget.day };
}

export function recordApiUsage(outDir: string, requests: number, now = new Date()): ApiBudgetState {
  const budget = readApiBudget(outDir, now);
  const next = {
    day: budget.day,
    used: Math.min(DAILY_LIMIT, budget.used + Math.max(0, Math.floor(requests))),
  };
  writeApiBudget(outDir, next);
  return next;
}
