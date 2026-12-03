/**
 * Primary-text adapter contracts for Multi-Faith Comparative Research.
 * Adapters never substitute model memory or web snippets when an edition is missing.
 */

import type {
  ComparativeEvidenceRecord,
  FaithTradition,
  SourceRightsMeta,
} from '../../../shared/research/comparative.ts';

export type AdapterAvailability = 'live' | 'simulated' | 'unavailable' | 'missing_edition' | 'missing_permission';

export interface AdapterFetchResult {
  availability: AdapterAvailability;
  records: ComparativeEvidenceRecord[];
  detail: string;
  provider: string;
  liveCallMade: boolean;
}

export interface PrimaryTextQuery {
  question: string;
  language: 'en' | 'ta' | 'si';
  /** Optional explicit locator (book:chapter:verse, sutta id, etc.). */
  locatorHint?: string | null;
  schoolHint?: string | null;
  signal?: AbortSignal;
  /** Tests inject fixtures instead of live HTTP. */
  fixtureMode?: boolean;
}

export interface TraditionSourceAdapter {
  tradition: FaithTradition;
  providerId: string;
  displayName: string;
  rights: SourceRightsMeta;
  fetchPrimary(query: PrimaryTextQuery): Promise<AdapterFetchResult>;
}

export interface SourceRegistryEntry {
  id: string;
  tradition: FaithTradition;
  adapter: TraditionSourceAdapter;
  enabled: boolean;
  notes: string;
}

export function missingEditionResult(
  provider: string,
  edition: string,
  detail?: string,
): AdapterFetchResult {
  return {
    availability: 'missing_edition',
    records: [],
    detail:
      detail
      ?? `Edition "${edition}" is not available from ${provider}. No web snippet or model memory was substituted.`,
    provider,
    liveCallMade: false,
  };
}

export function unavailableResult(provider: string, reason: string): AdapterFetchResult {
  return {
    availability: 'unavailable',
    records: [],
    detail: reason,
    provider,
    liveCallMade: false,
  };
}
