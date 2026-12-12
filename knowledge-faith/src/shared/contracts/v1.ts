/**
 * Shared research contract v1 for Dragon Dawwa Studio.
 *
 * Studio should start work with POST /api/research/jobs and read GET /api/research/jobs/:id.
 * Cancel shared research with POST /api/research/jobs/:id/cancel.
 * Cancel Islamic Deep Research async synthesis with POST /api/research/status/:jobId/cancel.
 * Playback stays in Studio. This contract does not start audio.
 * Do not send the raw question to one literal search box. The job returns the subquestions and queries it actually ran.
 */
export const RESEARCH_CONTRACT_VERSION = '1.0.0' as const;

export type ContractVersion = typeof RESEARCH_CONTRACT_VERSION;

export type ContentLanguage = 'en' | 'ta' | 'si';

export type ContentKind = 'article' | 'book' | 'audio' | 'video' | 'pdf' | 'quran' | 'hadith' | 'name' | 'science' | 'other';

export type PassageRole = 'source_text' | 'translation' | 'commentary' | 'generated' | 'empirical';

export type ResearchStatus = 'queued' | 'running' | 'done' | 'cancelled' | 'error';

export type ResearchScope = 'knowledge' | 'quran' | 'hadith' | 'books';

export type ResearchTeamId = 'quran' | 'hadith' | 'books';

/** Opt-in Multi-Faith mode. Legacy jobs omit this and are treated as islamic. */
export type ResearchMode = 'islamic' | 'comparative';

export type FaithTradition = 'islam' | 'christianity' | 'hinduism' | 'buddhism';

export type IslamicDomainField = 'hadith' | 'quran' | 'fiqh' | 'seerah' | 'knowledge';

export type AgentRunStatus = 'ran' | 'not_run' | 'unavailable';

export type ResearchNoticeId = 'forward-hadith' | 'forward-quran' | 'forward-books' | 'forward-knowledge';

/** What one specialist actually did on this job. A role that did not run is not a finding. */
export interface AgentContribution {
  id: string;
  team: ResearchTeamId;
  role: string;
  status: AgentRunStatus;
  detail: string;
}

export interface ResearchAssignmentView {
  scope: ResearchScope;
  teams: ResearchTeamId[];
  bookId: number | null;
  noticeId: ResearchNoticeId | null;
  forwardedFrom: ResearchScope | null;
  /** One of the 14 category labels, or null when the question still needs classification. */
  domainContext?: string | null;
  /** selected: a category card. classified: read from the question. unclassified: Parallel is asked to classify. */
  domainSource?: 'selected' | 'classified' | 'unclassified';
}

export type QuestionDomain = 'scripture' | 'explanation' | 'practice' | 'history' | 'science' | 'mixed';

export type CoverageKind =
  | 'evidence_found'
  | 'no_relevant_evidence'
  | 'source_unavailable'
  | 'language_unavailable'
  | 'budget_exhausted'
  | 'conflicting_evidence'
  | 'scholarly_review_required'
  | 'science_not_configured';

export type ClaimSupport = 'supported' | 'unsupported' | 'unfaithful' | 'citation_missing' | 'insufficient';

export interface RightsMetadata {
  source: string;
  conditions: string;
  /** True only for text Dragon Dawwa wrote. Source passages stay false. */
  generatedWork: boolean;
  checkedOn: string;
}

export interface SourceCredit {
  role: string;
  name: string | null;
}

export interface SourceRecord {
  contractVersion: ContractVersion;
  id: string;
  provider: string;
  language: string;
  edition: string | null;
  version: string | null;
  title: string;
  credits: SourceCredit[];
  canonicalUrl: string;
  contentType: ContentKind;
  rights: RightsMetadata;
  retrievedAt: string;
  contentHash: string | null;
}

export interface EvidencePassage {
  contractVersion: ContractVersion;
  id: string;
  source: SourceRecord;
  text: string;
  originalLanguage: string;
  arabic: string | null;
  locator: string;
  context: string | null;
  readerRoute: string | null;
  role: PassageRole;
  /** Grade string published on the source record. Null when the source omitted it. */
  publishedGrade: string | null;
  /** Optional Sunnah.com dual-ref when linked_reader matched (additive). */
  sunnahCollection?: string | null;
  sunnahNumber?: string | null;
  arabicURN?: string | null;
  collection?: string | null;
  number?: string | null;
  isnad?: string | null;
}

export interface ResearchSubquestion {
  id: string;
  text: string;
  domain: QuestionDomain;
  queries: string[];
}

export interface CoverageNote {
  kind: CoverageKind;
  provider: string;
  detail: string;
}

export interface ResearchProgress {
  step: string;
  completed: number;
  total: number;
}

export interface ResearchTimings {
  totalMs: number;
  sources: Record<string, number>;
}

export interface QuestionInterpretationView {
  meaning: string;
  scopes: { id: string; text: string }[];
}

export interface ResearchJobView {
  contractVersion: ContractVersion;
  id: string;
  question: string;
  language: ContentLanguage;
  subquestions: ResearchSubquestion[];
  status: ResearchStatus;
  progress: ResearchProgress;
  coverage: CoverageNote[];
  errors: { provider: string; message: string }[];
  startedAt: string;
  finishedAt: string | null;
  timingsMs: ResearchTimings;
  /** Present when the coordinating agent assigned this job. Older jobs omit it. */
  assignment?: ResearchAssignmentView | null;
  /** Roles that were assigned. Includes roles that did not run, marked not_run. */
  agents?: AgentContribution[];
  /** Readings of the question, recorded before search. Older jobs omit it. */
  interpretation?: QuestionInterpretationView | null;
  /** complete, partial, or blocked. Older jobs omit it and are read as finished when passages exist. */
  investigation?: 'complete' | 'partial' | 'blocked';
  /** Parts of the question that must be answered or left open before a podcast. */
  materialParts?: { id: string; kind: string; text: string; status: 'answered' | 'unresolved'; note: string }[];
  /** Spoken studio partner for the episode script. Older jobs omit it. */
  hostName?: string;
  /** Parallel Task API status. Confidence inside findings is provider metadata, not a grade. */
  parallel?: {
    status: 'credentials_missing' | 'running' | 'completed' | 'failed';
    liveCallMade: boolean;
    runId: string | null;
    setup: string | null;
    processor: string | null;
    /** 1 is the first result. A later Parallel result increments this and does not replace audio that is playing. */
    revision?: number;
  };
  /**
   * Additive Multi-Faith Comparative Research fields (PR comparative engine).
   * Omitted on legacy Islamic-only jobs. Feature-flagged via DD_COMPARATIVE_RESEARCH.
   */
  researchMode?: ResearchMode;
  traditions?: FaithTradition[];
  islamicDomain?: IslamicDomainField | null;
  /** Completed vs applicable role tallies — never imply verification by themselves. */
  comparativeRoleCounts?: { completed: number; applicable: number };
  /** Distinct pipeline statuses: research / automated script check / audio / human review. */
  pipelineStatuses?: {
    research: 'idle' | 'running' | 'done' | 'failed';
    scriptCheck: 'idle' | 'running' | 'done' | 'failed';
    audio: 'idle' | 'running' | 'done' | 'failed';
    humanReview: 'idle' | 'running' | 'done' | 'failed' | 'not_recorded';
  };
  /** True only after independent automated script check passes — human review must not gate this. */
  personalPlaybackUnlocked?: boolean;
  /** Opaque comparative run payload reference (server archive id). */
  comparativeRunId?: string | null;
}

export interface ClaimEvidence {
  claim: string;
  passageIds: string[];
  support: ClaimSupport;
  citationExists: boolean;
  quotationFaithful: boolean | null;
  citationRelevant: boolean | null;
  note: string;
}

export interface ResearchAnswerParagraph {
  text: string;
  citations: string[];
}

/** A readable answer written only from retrieved passages. */
export interface ResearchAnswer {
  paragraphs: ResearchAnswerParagraph[];
  insufficientEvidence: boolean;
  /** assistant: the study model wrote from the packet. retrieved: the packet was quoted because the model did not write. */
  writer: 'assistant' | 'retrieved';
}

export interface ResearchDossierView {
  contractVersion: ContractVersion;
  jobId: string;
  passages: EvidencePassage[];
  claims: ClaimEvidence[];
  unresolved: string[];
  disagreements: string[];
  verificationNote: string;
  /** Older jobs omit this. Null when nothing was retrieved to write from. */
  answer?: ResearchAnswer | null;
}

export interface ResearchJobResponse {
  contractVersion: ContractVersion;
  job: ResearchJobView;
  dossier: ResearchDossierView | null;
}
