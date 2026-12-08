-- Persistent Turath.io classical-text search cache (Agent 04).
-- Identical query hashes return cached passages instead of re-hitting api.turath.io.
-- Migration: 20261208_turath_lookup_cache.sql

CREATE TABLE IF NOT EXISTS public.turath_lookup_cache (
  query_hash TEXT PRIMARY KEY,
  query_text TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hit_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_turath_lookup_cache_endpoint_created
  ON public.turath_lookup_cache (endpoint, created_at DESC);

COMMENT ON TABLE public.turath_lookup_cache IS
  'Caches Turath.io search responses keyed by sha256(normalized query).';
