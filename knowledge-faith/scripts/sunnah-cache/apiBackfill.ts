import type { DatabaseSync } from 'node:sqlite';
import { HADITH_TABLE_COLUMNS, type HadithTableRow } from './columns.ts';
import { DAILY_LIMIT } from './apiBudget.ts';

const API_BASE = 'https://api.sunnah.com/v1';
/** Stay under the public 5 req/sec ceiling. */
const MIN_INTERVAL_MS = 250;

export { DAILY_LIMIT };

export interface ApiBackfillOptions {
  apiKey: string;
  collections: string[];
  db: DatabaseSync;
  /** Max API requests this run (default remaining daily budget). */
  maxRequests?: number;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
}

export interface ApiBackfillResult {
  collections: string[];
  inserted: number;
  requests: number;
  skipped: string[];
}

/** Error that still reports how many API requests were consumed before failure. */
export class ApiBackfillError extends Error {
  readonly requests: number;
  constructor(message: string, requests: number, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'ApiBackfillError';
    this.requests = requests;
  }
}

interface ApiHadith {
  collection: string;
  bookNumber: string;
  chapterId?: string;
  hadithNumber: string;
  hadith: Array<{
    lang: string;
    chapterNumber?: string;
    chapterTitle?: string;
    urn: number;
    body?: string;
    grades?: Array<{ grade?: string; graded_by?: string }>;
  }>;
}

interface Paginated<T> {
  data: T[];
  total?: number;
  limit?: number;
  next?: number | null;
  page?: number;
}

export class RateLimiter {
  private last = 0;
  private requests = 0;
  constructor(
    private readonly minIntervalMs: number,
    private readonly maxRequests: number,
  ) {}

  get count(): number {
    return this.requests;
  }

  async slot(): Promise<void> {
    if (this.requests >= this.maxRequests) {
      throw new Error(`API daily/request budget exhausted (${this.maxRequests})`);
    }
    const now = Date.now();
    const wait = this.last + this.minIntervalMs - now;
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    this.last = Date.now();
    this.requests += 1;
  }
}

async function apiGet<T>(
  path: string,
  apiKey: string,
  limiter: RateLimiter,
  fetchImpl: typeof fetch,
): Promise<T> {
  await limiter.slot();
  const res = await fetchImpl(`${API_BASE}${path}`, {
    headers: {
      Accept: 'application/json',
      'X-API-Key': apiKey,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Sunnah API ${path} → ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

function gradeText(
  grades: Array<{ grade?: string; graded_by?: string }> | undefined,
): string {
  if (!grades?.length) return '';
  return grades
    .map(g => [g.graded_by, g.grade].filter(Boolean).join(': '))
    .filter(Boolean)
    .join('; ');
}

function apiHadithToRow(h: ApiHadith): HadithTableRow {
  const en = h.hadith?.find(x => x.lang === 'en');
  const ar = h.hadith?.find(x => x.lang === 'ar');
  const arabicURN = ar?.urn ?? en?.urn;
  const englishURN = en?.urn ?? ar?.urn;
  if (arabicURN == null || englishURN == null) {
    throw new Error(`Hadith ${h.collection}:${h.hadithNumber} missing URN`);
  }
  return {
    collection: String(h.collection),
    bookNumber: String(h.bookNumber ?? ''),
    babID: String(h.chapterId ?? ''),
    englishBabNumber: en?.chapterNumber != null ? String(en.chapterNumber) : null,
    arabicBabNumber: ar?.chapterNumber != null ? String(ar.chapterNumber) : null,
    // Preserve printed forms like "8 a" / "402b" as strings.
    hadithNumber: String(h.hadithNumber),
    ourHadithNumber: Number.parseInt(String(h.hadithNumber).replace(/[^\d].*$/, ''), 10) || 0,
    arabicURN,
    arabicBabName: ar?.chapterTitle ?? null,
    arabicText: ar?.body ?? null,
    arabicgrade1: gradeText(ar?.grades),
    englishURN,
    englishBabName: en?.chapterTitle ?? null,
    englishText: en?.body ?? null,
    englishgrade1: gradeText(en?.grades),
    last_updated: new Date().toISOString(),
    xrefs: null,
  };
}

function insertRow(db: DatabaseSync, row: HadithTableRow): void {
  const placeholders = HADITH_TABLE_COLUMNS.map(() => '?').join(',');
  const cols = HADITH_TABLE_COLUMNS.join(',');
  db.prepare(`INSERT OR REPLACE INTO HadithTable (${cols}) VALUES (${placeholders})`).run(
    ...HADITH_TABLE_COLUMNS.map(c => row[c]),
  );
}

/**
 * Rate-limited backfill of collections missing from the SQL dump (e.g. malik)
 * into the same offline SQLite cache. Server request paths never call this.
 */
export async function backfillMissingCollections(opts: ApiBackfillOptions): Promise<ApiBackfillResult> {
  const log = opts.log ?? console.log;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const key = opts.apiKey.trim();
  if (!key) throw new Error('SUNNAH_API_KEY is required for --api-backfill');

  const present = new Set(
    (
      opts.db.prepare('SELECT DISTINCT collection FROM HadithTable').all() as Array<{
        collection: string;
      }>
    ).map(r => r.collection),
  );

  const wanted = opts.collections.filter(c => !present.has(c));
  const skipped = opts.collections.filter(c => present.has(c));
  if (!wanted.length) {
    log('[api-backfill] all requested collections already present in dump cache');
    return { collections: [], inserted: 0, requests: 0, skipped };
  }

  const limiter = new RateLimiter(MIN_INTERVAL_MS, opts.maxRequests ?? DAILY_LIMIT);
  let inserted = 0;

  try {
    for (const collection of wanted) {
      log(`[api-backfill] fetching books for ${collection}`);
      const books = await apiGet<Paginated<{ bookNumber: string }>>(
        `/collections/${encodeURIComponent(collection)}/books?limit=100`,
        key,
        limiter,
        fetchImpl,
      );
      const bookNumbers = (books.data ?? []).map(b => String(b.bookNumber));
      for (const bookNumber of bookNumbers) {
        let page = 1;
        for (;;) {
          const path = `/collections/${encodeURIComponent(collection)}/books/${encodeURIComponent(bookNumber)}/hadiths?limit=100&page=${page}`;
          const batch = await apiGet<Paginated<ApiHadith>>(path, key, limiter, fetchImpl);
          const rows = batch.data ?? [];
          for (const hadith of rows) {
            insertRow(opts.db, apiHadithToRow({ ...hadith, collection: hadith.collection || collection }));
            inserted += 1;
          }
          if (!batch.next || !rows.length) break;
          page = batch.next;
        }
      }
      log(`[api-backfill] ${collection}: done (${inserted} rows so far, ${limiter.count} requests)`);
    }
  } catch (err) {
    throw new ApiBackfillError(
      err instanceof Error ? err.message : String(err),
      limiter.count,
      err,
    );
  }

  return { collections: wanted, inserted, requests: limiter.count, skipped };
}

/** Collections in OP classic reader that are often absent from the public SQL dump. */
export const DEFAULT_BACKFILL_COLLECTIONS = ['malik'];
