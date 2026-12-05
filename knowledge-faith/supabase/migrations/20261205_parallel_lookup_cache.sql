-- Persistent Parallel Search API cache.
-- Identical (query, endpoint) hashes return at $0.00 instead of re-billing Parallel.ai.
-- Migration: 20261205_parallel_lookup_cache.sql

CREATE TABLE IF NOT EXISTS public.parallel_lookup_cache (
  query_hash TEXT PRIMARY KEY,
  query_text TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hit_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_parallel_lookup_cache_endpoint_created
  ON public.parallel_lookup_cache (endpoint, created_at DESC);

COMMENT ON TABLE public.parallel_lookup_cache IS
  'Caches Parallel.ai Search API responses keyed by sha256(query|endpoint).';
