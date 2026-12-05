/**
 * Persistent Postgres (Supabase PostgREST) cache for Parallel Search lookups.
 * Hash of (query, endpoint) → stored JSON so identical requests cost $0.00.
 */

import { createHash } from 'node:crypto';
import { supabaseApiOrigin, supabaseResearchConfig, eqFilter, type SupabaseResearchConfig } from '../researchIdempotency.ts';

export const PARALLEL_LOOKUP_CACHE_TABLE = 'parallel_lookup_cache';
export const PARALLEL_SEARCH_ENDPOINT = 'https://api.parallel.ai/v1/search';

export interface ParallelCacheConfig {
  url: string;
  apiKey: string;
  table: string;
}

export interface ParallelCachePorts {
  fetchImpl?: typeof fetch;
  config?: ParallelCacheConfig | null;
  /** In-memory fallback used when Supabase is unset (tests / local). */
  memory?: Map<string, { queryText: string; endpoint: string; response: unknown; hitCount: number }>;
}

const memoryFallback = new Map<string, { queryText: string; endpoint: string; response: unknown; hitCount: number }>();

export function hashParallelLookup(query: string, endpoint: string): string {
  const normalizedQuery = query.replace(/\s+/g, ' ').trim().toLowerCase();
  const normalizedEndpoint = endpoint.trim().toLowerCase();
  return createHash('sha256').update(`${normalizedQuery}\n${normalizedEndpoint}`, 'utf8').digest('hex');
}

export function parallelCacheConfig(env: NodeJS.ProcessEnv = process.env): ParallelCacheConfig | null {
  const research = supabaseResearchConfig(env);
  if (!research) return null;
  const table = (env.PARALLEL_LOOKUP_CACHE_TABLE || PARALLEL_LOOKUP_CACHE_TABLE).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) return null;
  return { url: research.url, apiKey: research.apiKey, table };
}

function resolveConfig(ports?: ParallelCachePorts): ParallelCacheConfig | null {
  if (ports && 'config' in ports) return ports.config ?? null;
  return parallelCacheConfig();
}

function memoryStore(ports?: ParallelCachePorts) {
  return ports?.memory ?? memoryFallback;
}

export async function readParallelLookupCache(
  query: string,
  endpoint: string,
  ports: ParallelCachePorts = {},
): Promise<{ hit: true; response: unknown; queryHash: string; source: 'postgres' | 'memory' } | { hit: false; queryHash: string }> {
  const queryHash = hashParallelLookup(query, endpoint);
  const config = resolveConfig(ports);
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
          const rows = (await response.json()) as Array<{ response_json?: unknown; hit_count?: number }>;
          const row = rows[0];
          if (row && row.response_json != null) {
            const nextHits = Math.max(0, Number(row.hit_count) || 0) + 1;
            void fetchImpl(`${origin}/rest/v1/${config.table}?query_hash=eq.${queryHash}`, {
              method: 'PATCH',
              headers: {
                apikey: config.apiKey,
                Authorization: `Bearer ${config.apiKey}`,
                'content-type': 'application/json',
                Prefer: 'return=minimal',
              },
              body: JSON.stringify({ hit_count: nextHits, updated_at: new Date().toISOString() }),
              signal: AbortSignal.timeout(5_000),
            }).catch(() => {
              /* Cache hit accounting is best-effort. */
            });
            console.info(`[parallel-cache] HIT postgres hash=${queryHash.slice(0, 12)} endpoint=${endpoint}`);
            return { hit: true, response: row.response_json, queryHash, source: 'postgres' };
          }
        }
      } catch {
        /* Fall through to memory / miss. */
      }
    }
  }

  const mem = memoryStore(ports).get(queryHash);
  if (mem) {
    mem.hitCount += 1;
    console.info(`[parallel-cache] HIT memory hash=${queryHash.slice(0, 12)} endpoint=${endpoint}`);
    return { hit: true, response: mem.response, queryHash, source: 'memory' };
  }
  return { hit: false, queryHash };
}

export async function writeParallelLookupCache(
  query: string,
  endpoint: string,
  responseBody: unknown,
  ports: ParallelCachePorts = {},
): Promise<{ queryHash: string; stored: 'postgres' | 'memory' | 'none' }> {
  const queryHash = hashParallelLookup(query, endpoint);
  const config = resolveConfig(ports);
  const fetchImpl = ports.fetchImpl ?? fetch;
  memoryStore(ports).set(queryHash, {
    queryText: query,
    endpoint,
    response: responseBody,
    hitCount: 0,
  });

  if (!config) {
    console.info(`[parallel-cache] STORE memory hash=${queryHash.slice(0, 12)} endpoint=${endpoint}`);
    return { queryHash, stored: 'memory' };
  }

  const origin = supabaseApiOrigin(config.url);
  if (!origin) {
    console.info(`[parallel-cache] STORE memory hash=${queryHash.slice(0, 12)} endpoint=${endpoint}`);
    return { queryHash, stored: 'memory' };
  }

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
        endpoint,
        response_json: responseBody,
        updated_at: new Date().toISOString(),
        hit_count: 0,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok || response.status === 409) {
      console.info(`[parallel-cache] STORE postgres hash=${queryHash.slice(0, 12)} endpoint=${endpoint}`);
      return { queryHash, stored: 'postgres' };
    }
  } catch {
    /* Keep memory copy. */
  }
  console.info(`[parallel-cache] STORE memory (postgres unavailable) hash=${queryHash.slice(0, 12)} endpoint=${endpoint}`);
  return { queryHash, stored: 'memory' };
}

/** Test helper — clear process-wide memory cache. */
export function clearParallelLookupMemoryCache(): void {
  memoryFallback.clear();
}

export type { SupabaseResearchConfig };
