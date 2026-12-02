/**
 * Opt-in Multi-Faith Comparative Research types.
 * Additive to the Islamic-only research contract — legacy jobs omit these fields.
 */

import { sha256Hex } from './revision.ts';

export type ResearchMode = 'islamic' | 'comparative';

export type FaithTradition = 'islam' | 'christianity' | 'hinduism' | 'buddhism';

export type IslamicDomainId = 'hadith' | 'quran' | 'fiqh' | 'seerah' | 'knowledge';

export type ComparativeRoleId =
  | 'planner'
  | 'islamic_researcher'
  | 'christian_researcher'
  | 'hindu_researcher'
  | 'buddhist_researcher'
  | 'comparative_editor'
  | 'independent_verifier';

export type ComparativeRoleRunStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'not_needed'
  | 'skipped';

export type ScriptCheckOutcome = 'pass' | 'fail' | 'abstain' | 'timeout' | 'stale' | 'not_run';

export type PipelineStageStatus = 'idle' | 'running' | 'done' | 'failed' | 'not_recorded';

export interface ComparativeRoleStatus {
  id: ComparativeRoleId;
  label: string;
  status: ComparativeRoleRunStatus;
  applicable: boolean;
  detail: string;
  completedAt: string | null;
}

export interface SourceRightsMeta {
  source: string;
  conditions: string;
  generatedWork: boolean;
  checkedOn: string;
  attributionRequired: boolean;
  fullTextStorageAllowed: boolean;
  narrationReuseAllowed: boolean;
  canonicalUrl: string | null;
}

export type SourceClass =
  | 'scripture'
  | 'translation'
  | 'commentary'
  | 'doctrine'
  | 'scholarship'
  | 'transliteration';

export interface ComparativeEvidenceRecord {
  id: string;
  tradition: FaithTradition;
  school: string | null;
  work: string;
  locator: string;
  edition: string | null;
  translatorOrAuthor: string | null;
  language: string;
  sourceClass: SourceClass;
  canonicalUrl: string | null;
  retrievedAt: string;
  revisionOrDigest: string | null;
  permittedExcerpt: string;
  context: string | null;
  rights: SourceRightsMeta;
  /** Original-language text when the adapter opened it (e.g. Arabic, Pāli). */
  originalText: string | null;
  /** Published translation — never model memory. */
  translationText: string | null;
}

export interface MaterialClaimLink {
  claimId: string;
  claimText: string;
  tradition: FaithTradition | 'comparative';
  evidenceIds: string[];
  spokenLineIds: string[];
  support: 'supported' | 'unsupported' | 'insufficient' | 'abstain';
  note: string;
}

export interface ScriptCheckBinding {
  runId: string;
  reportRevision: string;
  language: string;
  scriptDigest: string;
  evidenceRevision: string;
  checkedAt: string;
  outcome: ScriptCheckOutcome;
  repairedOnce: boolean;
  detail: string;
  failedClaims: string[];
}

export interface ComparativeJobMeta {
  researchMode: ResearchMode;
  traditions: FaithTradition[];
  islamicDomain: IslamicDomainId | null;
  roles: ComparativeRoleStatus[];
  completedRoleCount: number;
  applicableRoleCount: number;
  researchStatus: PipelineStageStatus;
  scriptCheckStatus: PipelineStageStatus;
  scriptCheck: ScriptCheckBinding | null;
  audioStatus: PipelineStageStatus;
  humanReviewStatus: PipelineStageStatus | 'not_recorded';
  personalPlaybackUnlocked: boolean;
  publicShareBlocked: boolean;
  ownerScope: string | null;
}

export const COMPARATIVE_ROLE_LABELS: Record<ComparativeRoleId, string> = {
  planner: 'Planner',
  islamic_researcher: 'Islamic Researcher',
  christian_researcher: 'Christian Researcher',
  hindu_researcher: 'Hindu Researcher',
  buddhist_researcher: 'Buddhist Researcher',
  comparative_editor: 'Comparative Editor & Podcast Writer',
  independent_verifier: 'Independent Automated Verifier',
};

export const TRADITION_LABELS: Record<FaithTradition, string> = {
  islam: 'Islam',
  christianity: 'Christianity',
  hinduism: 'Hinduism',
  buddhism: 'Buddhism',
};

/** Per-tradition excerpt length used when grounding the central comparative claim. */
export const CENTRAL_CLAIM_FRAGMENT_CHARS = 72;
/** Max central claimText length — must fit CENTRAL_CLAIM_FRAGMENT_CHARS × up to 4 traditions. */
export const CENTRAL_CLAIM_MAX_CHARS = 400;

/**
 * Exact raw chunk written into central claimText for one opened passage.
 * Slice the raw excerpt first; callers that normalize must normalize this same chunk
 * (never normalize-then-slice the full excerpt — prefixes diverge on punctuation/diacritics).
 * Locator is shortened (drop “· segment …” tails) so four traditions fit in CENTRAL_CLAIM_MAX_CHARS.
 */
export function centralClaimPassageChunk(locator: string, permittedExcerpt: string): string {
  const shortLocator = locator.split(/\s*·\s*/)[0]!.trim().slice(0, 48);
  const excerptChunk = permittedExcerpt.slice(0, CENTRAL_CLAIM_FRAGMENT_CHARS);
  return `${shortLocator} ${excerptChunk}`.trim();
}

/** Join passage chunks without cutting mid-chunk; returns only the chunks that fit. */
export function fitCentralClaimChunks(chunks: readonly string[], maxChars = CENTRAL_CLAIM_MAX_CHARS): string[] {
  const fitted: string[] = [];
  for (const chunk of chunks) {
    if (!chunk) continue;
    const next = fitted.length ? `${fitted.join(' · ')} · ${chunk}` : chunk;
    if (next.length > maxChars) break;
    fitted.push(chunk);
  }
  return fitted;
}

/** Feature flag — off by default; reversible without schema loss. */
export function comparativeResearchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.DD_COMPARATIVE_RESEARCH ?? env.COMPARATIVE_RESEARCH_ENABLED ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export function suggestTraditionsFromQuestion(question: string): FaithTradition[] {
  const text = question.replace(/\s+/g, ' ').trim();
  const selected: FaithTradition[] = ['islam'];
  if (/\b(?:bible|biblical|christian|christianity|gospel|jesus|christ|church|trinity|new testament|old testament|paul|micah|matthew|mark|luke|john|romans|psalm|isaiah|genesis|exodus)\b|வேதாகம|கிறிஸ்து|බයිබල්|ක්‍රිස්තු/i.test(text)) {
    selected.push('christianity');
  }
  if (/\b(?:hindu|hinduism|veda|vedanta|gita|bhagavad|upanishad|brahman|krishna|shiva|vishnu)\b|இந்து|கிதா|வேத|හින්දු|ගීතා/i.test(text)) {
    selected.push('hinduism');
  }
  if (
    /\b(?:buddhism|buddhist|buddhists|buddha|theravada|theravāda|theravadin|mahayana|sutta|sutra|dhamma|dharma|pali|pāli|nirvana|nirvāṇa|compassion|karuna|mett[aā])\b|பௌத்த|தர்ம|බුද්ධ|ධර්ම|මෙත්තා/i.test(
      text,
    )
  ) {
    selected.push('buddhism');
  }
  return [...new Set(selected)];
}

export function scriptDigest(scriptText: string): string {
  return sha256Hex(scriptText.replace(/\s+/g, ' ').trim());
}

export function evidenceRevisionDigest(records: readonly ComparativeEvidenceRecord[]): string {
  const payload = records
    .map(r => `${r.id}|${r.revisionOrDigest ?? ''}|${r.permittedExcerpt.slice(0, 120)}`)
    .sort()
    .join('\n');
  return sha256Hex(payload);
}

export function emptyComparativeMeta(input: {
  researchMode?: ResearchMode;
  traditions?: FaithTradition[];
  islamicDomain?: IslamicDomainId | null;
  ownerScope?: string | null;
}): ComparativeJobMeta {
  const mode = input.researchMode ?? 'islamic';
  const traditions: FaithTradition[] =
    mode === 'comparative' ? (input.traditions?.length ? [...input.traditions] : ['islam']) : ['islam'];
  return {
    researchMode: mode,
    traditions,
    islamicDomain: input.islamicDomain ?? null,
    roles: [],
    completedRoleCount: 0,
    applicableRoleCount: 0,
    researchStatus: 'idle',
    scriptCheckStatus: 'idle',
    scriptCheck: null,
    audioStatus: 'idle',
    humanReviewStatus: 'not_recorded',
    personalPlaybackUnlocked: false,
    publicShareBlocked: true,
    ownerScope: input.ownerScope ?? null,
  };
}
