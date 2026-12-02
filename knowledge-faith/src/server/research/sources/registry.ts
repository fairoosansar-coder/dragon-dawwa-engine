/**
 * Typed Source Registry for Multi-Faith Comparative Research.
 * Rights/attribution metadata is mandatory. Missing editions are surfaced truthfully.
 */

import type { FaithTradition } from '../../../shared/research/comparative.ts';
import type { ResearchPorts } from '../engine.ts';
import { createBibleAdapter } from './bible.ts';
import { createHinduAdapter } from './hindu.ts';
import { createIslamAdapter } from './islam.ts';
import { createSuttaCentralAdapter } from './suttacentral.ts';
import type {
  AdapterFetchResult,
  PrimaryTextQuery,
  SourceRegistryEntry,
  TraditionSourceAdapter,
} from './types.ts';

export interface SourceRegistry {
  entries: SourceRegistryEntry[];
  get(tradition: FaithTradition): TraditionSourceAdapter | null;
  fetchTradition(tradition: FaithTradition, query: PrimaryTextQuery): Promise<AdapterFetchResult>;
  list(): SourceRegistryEntry[];
}

export function buildSourceRegistry(ports?: ResearchPorts): SourceRegistry {
  const adapters: TraditionSourceAdapter[] = [
    createIslamAdapter(ports),
    createBibleAdapter(),
    createHinduAdapter(),
    createSuttaCentralAdapter(),
  ];
  const entries: SourceRegistryEntry[] = adapters.map(adapter => ({
    id: adapter.providerId,
    tradition: adapter.tradition,
    adapter,
    enabled: true,
    notes: adapter.rights.conditions,
  }));
  const byTradition = new Map(entries.map(e => [e.tradition, e]));

  return {
    entries,
    get(tradition) {
      return byTradition.get(tradition)?.adapter ?? null;
    },
    async fetchTradition(tradition, query) {
      const entry = byTradition.get(tradition);
      if (!entry || !entry.enabled) {
        return {
          availability: 'unavailable',
          records: [],
          detail: `No enabled primary-text adapter for tradition "${tradition}".`,
          provider: 'registry',
          liveCallMade: false,
        };
      }
      return entry.adapter.fetchPrimary(query);
    },
    list() {
      return entries.map(e => ({
        ...e,
        adapter: e.adapter,
      }));
    },
  };
}

export function registryPublicSummary(registry: SourceRegistry) {
  return registry.list().map(entry => ({
    id: entry.id,
    tradition: entry.tradition,
    displayName: entry.adapter.displayName,
    enabled: entry.enabled,
    rights: entry.adapter.rights,
    notes: entry.notes,
  }));
}
