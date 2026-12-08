/**
 * Turath.io classical Arabic search for Agent 04 (Fiqh / 4-madhhab passages).
 * Endpoint: https://api.turath.io/search?q=...
 * Results cached in Postgres (Supabase PostgREST) with in-memory fallback —
 * same pattern as Parallel lookup cache.
 */

import { createHash } from 'node:crypto';
import { UpstreamError } from '../../http.ts';
import {
  eqFilter,
  supabaseApiOrigin,
  supabaseResearchConfig,
} from '../../researchIdempotency.ts';

export const TURATH_DEFAULT_API_URL = 'https://api.turath.io/search';
export const TURATH_LOOKUP_CACHE_TABLE = 'turath_lookup_cache';

export interface TurathPassage {
  bookId: number | null;
  catId: number | null;
  authorId: number | null;
  bookName: string | null;
  authorName: string | null;
  volume: string | null;
  page: string | null;
  snip: string;
  text: string;
  provider: 'turath';
  sourceUrl: string;
}

export interface TurathSearchResult {
  ok: boolean;
  query: string;
  passages: TurathPassage[];
  detail: string;
  liveCallMade: boolean;
  cache: 'postgres' | 'memory' | 'miss' | 'fixture' | 'skipped';
}

export interface TurathClientPorts {
  fetchImpl?: typeof fetch;
  apiUrl?: string;
  fixturePassages?: TurathPassage[];
  /** Override Supabase config; null disables postgres. */
  cacheConfig?: { url: string; apiKey: string; table: string } | null;
  memory?: Map<string, { queryText: string; response: TurathSearchResult; hitCount: number }>;
}

const memoryFallback = new Map<string, { queryText: string; response: TurathSearchResult; hitCount: number }>();

function underTest(): boolean {
  return process.env.NODE_TEST_CONTEXT != null || process.env.NODE_ENV === 'test';
}

export function hashTurathLookup(query: string): string {
  return createHash('sha256')
    .update(query.replace(/\s+/g, ' ').trim().toLowerCase(), 'utf8')
    .digest('hex');
}

function resolveCacheConfig(ports?: TurathClientPorts) {
  if (ports && 'cacheConfig' in ports) return ports.cacheConfig ?? null;
  const research = supabaseResearchConfig();
  if (!research) return null;
  const table = (process.env.TURATH_LOOKUP_CACHE_TABLE || TURATH_LOOKUP_CACHE_TABLE).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) return null;
  return { url: research.url, apiKey: research.apiKey, table };
}

function memoryStore(ports?: TurathClientPorts) {
  return ports?.memory ?? memoryFallback;
}

function parseMeta(raw: unknown): {
  bookName: string | null;
  authorName: string | null;
  volume: string | null;
  page: string | null;
} {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      obj = null;
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }
  if (!obj) {
    return { bookName: null, authorName: null, volume: null, page: null };
  }
  return {
    bookName: typeof obj.book_name === 'string' ? obj.book_name : null,
    authorName: typeof obj.author_name === 'string' ? obj.author_name : null,
    volume: obj.vol != null ? String(obj.vol) : null,
    page: obj.page != null ? String(obj.page) : null,
  };
}

export function parseTurathSearchBody(
  body: unknown,
  query: string,
  sourceUrl: string,
): TurathPassage[] {
  const root = body && typeof body === 'object' ? (body as { data?: unknown }) : null;
  const rows = Array.isArray(root?.data) ? root!.data : Array.isArray(body) ? body : [];
  const passages: TurathPassage[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    const snip = typeof item.snip === 'string' ? item.snip.trim() : '';
    if (!text && !snip) continue;
    const meta = parseMeta(item.meta);
    passages.push({
      bookId: typeof item.book_id === 'number' ? item.book_id : null,
      catId: typeof item.cat_id === 'number' ? item.cat_id : null,
      authorId: typeof item.author_id === 'number' ? item.author_id : null,
      bookName: meta.bookName,
      authorName: meta.authorName,
      volume: meta.volume,
      page: meta.page,
      snip: snip || text.slice(0, 280),
      text: (text || snip).slice(0, 4000),
      provider: 'turath',
      sourceUrl: `${sourceUrl}${sourceUrl.includes('?') ? '&' : '?'}q=${encodeURIComponent(query)}`,
    });
    if (passages.length >= 6) break;
  }
  return passages;
}

async function readTurathCache(
  query: string,
  ports: TurathClientPorts,
): Promise<{ hit: true; result: TurathSearchResult; source: 'postgres' | 'memory' } | { hit: false }> {
  const queryHash = hashTurathLookup(query);
  const config = resolveCacheConfig(ports);
  const fetchImpl = ports.fetchImpl ?? fetch;
  if (config) {
    const origin = supabaseApiOrigin(config.url);
    if (origin) {
      const params = new URLSearchParams();
      params.set('select', 'response_json,hit_count');
      params.set('query_hash', eqFilter(queryHash));
      params.set('limit', '1');
      try {
        const response = await fetchImpl(`${origin}/rest/v1/${config.table}?${params.toString()}`, {
          headers: {
            apikey: config.apiKey,
            Authorization: `Bearer ${config.apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(5_000),
        });
        if (response.ok) {
          const rows = (await response.json()) as Array<{ response_json?: TurathSearchResult }>;
          const row = rows[0];
          if (row?.response_json?.passages) {
            return {
              hit: true,
              result: { ...row.response_json, cache: 'postgres', liveCallMade: false },
              source: 'postgres',
            };
          }
        }
      } catch {
        /* fall through */
      }
    }
  }
  const mem = memoryStore(ports).get(queryHash);
  if (mem) {
    mem.hitCount += 1;
    return {
      hit: true,
      result: { ...mem.response, cache: 'memory', liveCallMade: false },
      source: 'memory',
    };
  }
  return { hit: false };
}

async function writeTurathCache(
  query: string,
  result: TurathSearchResult,
  ports: TurathClientPorts,
): Promise<'postgres' | 'memory' | 'none'> {
  const queryHash = hashTurathLookup(query);
  memoryStore(ports).set(queryHash, { queryText: query, response: result, hitCount: 0 });
  const config = resolveCacheConfig(ports);
  if (!config) return 'memory';
  const origin = supabaseApiOrigin(config.url);
  if (!origin) return 'memory';
  const fetchImpl = ports.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${origin}/rest/v1/${config.table}`, {
      method: 'POST',
      headers: {
        apikey: config.apiKey,
        Authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        query_hash: queryHash,
        query_text: query.slice(0, 4000),
        endpoint: TURATH_DEFAULT_API_URL,
        response_json: result,
        updated_at: new Date().toISOString(),
        hit_count: 0,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok || response.status === 409) return 'postgres';
  } catch {
    /* keep memory */
  }
  return 'memory';
}

export async function searchTurath(
  query: string,
  signal?: AbortSignal,
  ports: TurathClientPorts = {},
): Promise<TurathSearchResult> {
  const phrase = String(query || '').trim().slice(0, 240);
  if (!phrase) {
    return {
      ok: false,
      query: '',
      passages: [],
      detail: 'Empty Turath query.',
      liveCallMade: false,
      cache: 'miss',
    };
  }

  if (ports.fixturePassages) {
    return {
      ok: true,
      query: phrase,
      passages: ports.fixturePassages,
      detail: `Fixture Turath passages=${ports.fixturePassages.length}`,
      liveCallMade: false,
      cache: 'fixture',
    };
  }

  const cached = await readTurathCache(phrase, ports);
  if (cached.hit) return cached.result;

  if (underTest() && !ports.fetchImpl) {
    return {
      ok: true,
      query: phrase,
      passages: [],
      detail: 'Turath live HTTP skipped under NODE_TEST_CONTEXT (inject fixturePassages / fetchImpl).',
      liveCallMade: false,
      cache: 'skipped',
    };
  }

  const apiBase = (ports.apiUrl || process.env.TURATH_API_URL || TURATH_DEFAULT_API_URL).trim();
  let url: URL;
  try {
    url = new URL(apiBase);
  } catch {
    return {
      ok: false,
      query: phrase,
      passages: [],
      detail: `Invalid Turath API URL: ${apiBase}`,
      liveCallMade: false,
      cache: 'miss',
    };
  }
  url.searchParams.set('q', phrase);
  const fetchImpl = ports.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      signal: signal
        ? (typeof AbortSignal.any === 'function'
          ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
          : signal)
        : AbortSignal.timeout(12_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DragonDawwa/1.0 (+research; turath classical fiqh)',
      },
    });
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    return {
      ok: false,
      query: phrase,
      passages: [],
      detail: `Turath request failed: ${err instanceof Error ? err.message : 'network error'}`,
      liveCallMade: true,
      cache: 'miss',
    };
  }
  if (!response.ok) {
    if (response.status >= 500) {
      throw new UpstreamError(`Turath returned ${response.status}.`, 502);
    }
    return {
      ok: false,
      query: phrase,
      passages: [],
      detail: `Turath returned HTTP ${response.status}.`,
      liveCallMade: true,
      cache: 'miss',
    };
  }
  const body = await response.json();
  const passages = parseTurathSearchBody(body, phrase, `${url.origin}${url.pathname}`);
  const result: TurathSearchResult = {
    ok: true,
    query: phrase,
    passages,
    detail: passages.length
      ? `Turath opened ${passages.length} classical passage(s).`
      : 'Turath returned no passages.',
    liveCallMade: true,
    cache: 'miss',
  };
  const stored = await writeTurathCache(phrase, result, ports);
  return { ...result, cache: stored === 'none' ? 'miss' : stored };
}

export function formatTurathEvidenceLines(result: TurathSearchResult): string[] {
  const lines: string[] = [];
  for (const p of result.passages.slice(0, 5)) {
    const locator = [p.bookName, p.authorName, p.volume ? `vol ${p.volume}` : null, p.page ? `p.${p.page}` : null]
      .filter(Boolean)
      .join(' · ');
    lines.push(
      `Turath (Agent 04 classical): ${locator || 'untitled'} — ${p.snip.replace(/<\/?em>/gi, '').slice(0, 320)}`,
    );
  }
  if (!result.ok && result.detail) lines.push(`Turath status: ${result.detail}`);
  return lines;
}

export function clearTurathMemoryCache(): void {
  memoryFallback.clear();
}
