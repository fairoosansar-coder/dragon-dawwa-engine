export { buildSourceRegistry, registryPublicSummary, type SourceRegistry } from './registry.ts';
export {
  createIslamAdapter,
  islamFixtureRecords,
  ayahHint,
  parseQuranSurahCitation,
  parseExplicitHadithCitations,
  ISLAM_SOURCE_RIGHTS,
} from './islam.ts';
export { createBibleAdapter, bibleFixtureRecords, parseBibleLocator, BIBLE_SOURCE_RIGHTS } from './bible.ts';
export { createHinduAdapter, hinduFixtureRecords, parseGitaLocator, HINDU_SOURCE_RIGHTS } from './hindu.ts';
export {
  createSuttaCentralAdapter,
  buddhistFixtureRecords,
  parseSuttaLocator,
  toSuttaUid,
  rightsForBilaraEdition,
  BUDDHIST_SOURCE_RIGHTS,
  BUDDHIST_SOURCE_RIGHTS_RESTRICTED,
  SUTTACENTRAL_PINNED_REVISION,
} from './suttacentral.ts';
export type {
  AdapterAvailability,
  AdapterFetchResult,
  PrimaryTextQuery,
  SourceRegistryEntry,
  TraditionSourceAdapter,
} from './types.ts';
export { missingEditionResult, unavailableResult } from './types.ts';

/** Islamic Knowledge Hub primary connectors (not usul.ai). */
export {
  searchDorarHadith,
  parseDorarHtmlResult,
  classifyDorarGrade,
  detectFabricatedCitationWarnings,
  formatDorarEvidenceLines,
  DORAR_DEFAULT_API_URL,
  type DorarHadithHit,
  type DorarSearchResult,
} from './dorarClient.ts';
export {
  searchTurath,
  parseTurathSearchBody,
  formatTurathEvidenceLines,
  clearTurathMemoryCache,
  TURATH_DEFAULT_API_URL,
  type TurathPassage,
  type TurathSearchResult,
} from './turathClient.ts';
export {
  searchPubMed,
  parsePubMedEsummary,
  formatPubMedEvidenceLines,
  PUBMED_ESEARCH_URL,
  PUBMED_ESUMMARY_URL,
  type PubMedArticle,
  type PubMedSearchResult,
} from './pubmedClient.ts';
export {
  collectPrimarySourceEvidence,
  pubmedQueryFromQuestion,
  type PrimaryEvidencePacket,
} from './primaryEvidence.ts';
