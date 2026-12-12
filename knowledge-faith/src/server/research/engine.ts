import { randomUUID } from 'node:crypto';
import type {
  CoverageNote,
  EvidencePassage,
  ClaimEvidence,
  ResearchAnswer,
  ResearchDossierView,
  ResearchJobView,
  ResearchSubquestion,
  SourceRecord,
} from '../../shared/contracts/v1.ts';
import type { Lang } from '../../shared/sources.ts';
import type { Evidence } from '../../shared/types.ts';
import { contentTokens, passageSupportsTopic } from '../../shared/research.ts';
import { verifyClaim } from '../../shared/research/claims.ts';
import {
  claimAssertionFromQuestion,
  linkAnswerCitationsToPassages,
  linkClaimToRetrievedPassages,
  passagesReferencedInText,
} from './claimPassageLink.ts';
import { asksScience, decomposeQuestion } from '../../shared/research/decompose.ts';
import {
  acceptedCampaign,
  capOccurrences,
  corpusPassageContext,
  distinctWordings,
  fallbackWordings,
  formatCorpusCount,
  groupCampaigns,
  occurrenceContext,
  wordingInText,
  type CampaignGroup,
  type WordingOccurrence,
} from '../../shared/research/counts.ts';
import { interpretQuestion, type QuestionInterpretation } from '../../shared/research/scopes.ts';
import { ayahsMentioned } from '../../shared/research.ts';
import { ISLAMHOUSE_RIGHTS } from '../../shared/sourceRegistry.ts';
import { UpstreamError } from '../http.ts';
import { classifyResearchTask, namedStudyCollections } from '../../shared/research/coordinator.ts';
import { questionInvitesScripture, themeAyahs, themeWordingSupports } from '../../shared/research/themes.ts';
import { HADITH_COLLECTIONS } from '../../shared/sources.ts';
import { contentHash, createContentIndex, type ContentIndex } from './contentIndex.ts';
import { buildAgentContributions, type OpenedBook, type TafsirAttempt } from './contributions.ts';
import { openHadeethEncForQuestion } from './hadeethOpen.ts';
import { dedupePassages } from '../../shared/research/corroboration.ts';
import { asksWhen, commentaryAccompaniesOpenedAyah, discussesApplication, isOpenedAyah, materialParts, passageMatchesLanguage, recordsPractice, retainRelevantPassages, reviewMaterialCoverage, timingClause, wrongLanguageCoverageNote } from '../../shared/research/materialCoverage.ts';
import { auditCanonicalBounds } from '../../shared/research/canonicalBounds.ts';
import {
  CONFIDENCE_NOTE,
  consultParallel,
  isParallelBillingOrRateLimit,
  parallelBillingFallbackWarning,
  type ParallelConsult,
} from './parallelTask.ts';
import {
  matchFiqhCanonicalAnchors,
  passageMatchesFiqhConcepts,
} from '../../shared/research/fiqhCanonicalAnchors.ts';
import { expandSemanticQuery, mergeExpansionQueries } from './semanticExpansion.ts';
import { parseRefs } from '../../shared/refs.ts';
import type { ScienceWork } from './science.ts';
import type { ResearchAssignmentView } from '../../shared/contracts/v1.ts';

const VERSION = '1.0.0' as const;
const BUDGET = { queries: 6, opens: 4, callsPerSource: 12, timeMs: 20_000, concurrency: 2 } as const;

/**
 * Scholarly depth invariants for research-job retrieval (engine path):
 * - Non-hadith deep retrieval: Parallel.ai; Hadith lookup: HadeethEnc.
 * - Final synthesis: Claude Sonnet primary + Gemini fallback; never xAI/Grok.
 * - Qur’an answers expect Arabic + translation + Surah:Ayah when an ayah is opened.
 * - Hadith answers expect collection / book / number / grade (+ Sunnah.com locator when linked).
 * - Offline / incomplete synthesis stays sources_only with null confidence (seven-agent board).
 */
/** Exported for tests / docs asserting scholarly routing invariants. */
export const SCHOLARLY_DEPTH_INVARIANTS = {
  primarySynthesis: 'claude-sonnet',
  synthesisFallback: 'gemini',
  nonHadithRetrieval: 'parallel',
  hadithLookup: 'hadeethenc',
  forbidGrok: true,
} as const;

const HADEETH_RIGHTS = {
  source: 'HadeethEnc.com',
  conditions: ISLAMHOUSE_RIGHTS.conditions,
  generatedWork: false,
  checkedOn: '2026-10-21',
} as const;

const QURAN_RIGHTS = {
  source: 'QuranEnc.com',
  conditions: ISLAMHOUSE_RIGHTS.conditions,
  generatedWork: false,
  checkedOn: '2026-10-21',
} as const;

const ALQURAN_RIGHTS = {
  source: 'AlQuran Cloud',
  conditions: 'Ayah text retrieved from the AlQuran Cloud search edition. The wording is quoted as stored.',
  generatedWork: false,
  checkedOn: '2026-10-25',
} as const;

const STUDY_RIGHTS = {
  source: 'hadith-api (fawazahmed0)',
  conditions:
    'English and Arabic text retrieved from the hadith-api edition files. The wording is quoted as stored. No words were added where an edition file ends.',
  generatedWork: false,
  checkedOn: '2026-10-24',
} as const;

const SCIENCE_RIGHTS = {
  source: 'OpenAlex',
  conditions:
    'OpenAlex describes its catalogue as CC0 at https://openalex.org/about. This is the bibliographic record returned by the API. The full paper was not read. It is not a religious verdict.',
  generatedWork: false,
  checkedOn: '2026-10-21',
} as const;

const PUBMED_RIGHTS = {
  source: 'PubMed / NCBI E-utilities',
  conditions:
    'Bibliographic metadata from NCBI PubMed (esearch/esummary). This is a catalogue record only — the full paper/abstract was not fetched unless a mechanism field is present. It is not a religious verdict.',
  generatedWork: false,
  checkedOn: '2026-12-08',
} as const;

const SPELLING: Record<string, readonly string[]> = {
  neighbor: ['neighbor', 'neighbour'],
  neighbour: ['neighbor', 'neighbour'],
  neighbors: ['neighbors', 'neighbours'],
  neighbours: ['neighbors', 'neighbours'],
  zakah: ['zakah', 'zakat'],
  zakat: ['zakah', 'zakat'],
};

export interface HadithHit {
  id: string;
  title: string;
}

export interface HadithRecord {
  id: string;
  title: string;
  text: string;
  arabic: string | null;
  grade: string | null;
  attribution: string | null;
  explanation: string | null;
  url: string;
  /** HadeethEnc spreadsheet edition, when the record was opened from the imported collection. */
  version?: string | null;
}

export interface VerseRecord {
  surah: number;
  ayah: number;
  arabic: string;
  translation: string;
  translator: string;
  version: string | null;
  edition: string | null;
  url: string;
}

export interface StudyHadithRecord {
  id: string;
  collectionName: string;
  number: number;
  book: number;
  inBook: number;
  section: string | null;
  text: string;
  arabic: string | null;
  grade: string | null;
  url: string;
}

export interface ResearchPorts {
  searchHadeeth(lang: Lang, phrase: string, page: number, signal: AbortSignal): Promise<HadithHit[]>;
  loadHadeeth(lang: Lang, id: string, signal: AbortSignal): Promise<HadithRecord>;
  searchStudyHadith?(
    lang: Lang,
    question: string,
    phrases: string[],
    collectionIds: string[],
    signal: AbortSignal,
  ): Promise<StudyHadithRecord[]>;
  getVerses(refs: { surah: number; ayah: number }[], lang: Lang, signal: AbortSignal): Promise<VerseRecord[]>;
  searchScience(query: string, signal: AbortSignal): Promise<ScienceWork[] | 'not_configured'>;
  suggestSearch?(
    question: string,
    lang: Lang,
    signal: AbortSignal,
  ): Promise<{ available: boolean; failed: boolean; phrases: string[]; ayahs: { surah: number; ayah: number }[] }>;
  searchQuran?(
    phrase: string,
    signal: AbortSignal,
  ): Promise<{ total: number; refs: { surah: number; ayah: number }[]; hits?: { surah: number; ayah: number; text: string }[] }>;
  listWordings?(
    question: string,
    subject: string,
    signal: AbortSignal,
  ): Promise<{ available: boolean; failed: boolean; english: string[]; arabic: string[] }>;
  assessRelevance?(
    question: string,
    meaning: string,
    passages: { id: string; text: string }[],
    signal: AbortSignal,
  ): Promise<{ available: boolean; failed: boolean; keep: string[]; events?: { id: string; campaign: string }[] }>;
  writeAnswer?(
    question: string,
    lang: Lang,
    evidence: Evidence[],
    signal: AbortSignal,
  ): Promise<{ paragraphs: { text: string; citations: string[] }[]; insufficientEvidence: boolean }>;
  loadCommentary?(
    lang: Lang,
    surah: number,
    ayahs: number[],
    signal: AbortSignal,
  ): Promise<{ ok: true; spans: { locator: string; text: string; url: string }[] } | { ok: false; detail: string }>;
  searchBooks?(lang: Lang, question: string, signal: AbortSignal): Promise<{ id: number; title: string }[]>;
  readBook?(lang: Lang, id: number, signal: AbortSignal): Promise<BookRead>;
  /**
   * When a catalogue opens English/Arabic prose for ta/si, localize into the selected
   * script before the language gate discards it. Missing/failed localization stays honest.
   */
  localizeText?(text: string, targetLang: Lang, sourceLang?: string, signal?: AbortSignal): Promise<string>;
}

export interface BookRead {
  id: number;
  title: string;
  availability: 'readable' | 'partial' | 'language_unavailable' | 'source_unavailable';
  limitation: string | null;
  url: string | null;
  language: string | null;
  blocks: { id: string; text: string }[];
}

export interface ResearchRun {
  job: ResearchJobView;
  dossier: ResearchDossierView;
  /** Set when this run asked Parallel for the configured agents. Omitted on the default path. */
  parallelConsult?: ParallelConsult | null;
}

function abortError(): Error {
  return Object.assign(new Error('aborted'), { name: 'AbortError' });
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted || (err instanceof Error && err.name === 'AbortError'));
}

async function attempt<T>(fn: () => Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw abortError();
  try {
    return await fn();
  } catch (err) {
    if (isAbort(err, signal)) throw abortError();
    const status = err instanceof UpstreamError ? err.status : 0;
    if (status !== 429 && status !== 504) throw err;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 300);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(abortError());
        },
        { once: true },
      );
    });
    if (signal.aborted) throw abortError();
    return fn();
  }
}

function variants(token: string): string[] {
  return [...(SPELLING[token] ?? [token])];
}

function supportsNarration(question: string, text: string): boolean {
  const torah = /\b(?:torah|tawrah|taurat|tawrat)\b/i.test(question);
  const hebrew = /\bhebrew\b/i.test(question);
  if (torah && hebrew) return /torah|tawrah|taurat|tawrat/i.test(text) && /hebrew/i.test(text);
  if (passageSupportsTopic(question, text)) return true;
  // Tamil/Sinhala seeker tokens often miss EN catalogue matn — fall back to Fiqh concept keywords.
  const fiqh = matchFiqhCanonicalAnchors(question);
  return Boolean(fiqh && passageMatchesFiqhConcepts(fiqh, text));
}

function refFromJudgement(value: string): string | null {
  const match = value.match(/(\d{1,3})\s*[:/\-]\s*(\d{1,3})/);
  if (!match) return null;
  const surah = Number(match[1]);
  const ayah = Number(match[2]);
  if (surah < 1 || surah > 114 || ayah < 1 || ayah > 286) return null;
  return `${surah}:${ayah}`;
}

function score(question: string, text: string): number {
  const haystack = text.toLocaleLowerCase('en');
  return contentTokens(question).reduce((total, token) => {
    return variants(token).some(variant => haystack.includes(variant)) ? total + token.length : total;
  }, 0);
}

function source(partial: Omit<SourceRecord, 'contractVersion'>): SourceRecord {
  return { contractVersion: VERSION, ...partial };
}

async function pool<T>(items: readonly T[], limit: number, signal: AbortSignal, run: (item: T) => Promise<void>) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!signal.aborted) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await run(items[index]);
    }
  });
  await Promise.all(workers);
}

export async function executeResearch(input: {
  id?: string;
  question: string;
  language: Lang;
  signal?: AbortSignal;
  ports: ResearchPorts;
  index?: ContentIndex;
  now?: () => Date;
  onProgress?: (job: ResearchJobView) => void;
  assignment?: ResearchAssignmentView | null;
  parallel?: {
    apiKey?: string | null;
    fetchImpl?: typeof fetch;
    pollMs?: number;
    /** One task brief. When omitted, Parallel receives the question alone. */
    taskInput?: string;
    agents?: { id: string; role: string; goal: string; sourceTarget: string }[];
  };
}): Promise<ResearchRun> {
  const signal = input.signal ?? new AbortController().signal;
  const interpretation = interpretQuestion(input.question);
  const budget =
    interpretation.kind === 'corpus-count'
      ? { queries: 6, opens: 4, callsPerSource: 16, timeMs: 35_000, concurrency: 2 }
      : input.assignment && input.assignment.teams.length > 1
        ? { queries: 8, opens: 6, callsPerSource: 16, timeMs: 45_000, concurrency: 2 }
        : BUDGET;
  const useHadith = !input.assignment || input.assignment.teams.includes('hadith');
  const useQuran = !input.assignment || input.assignment.teams.includes('quran');
  const useBooks = Boolean(input.assignment?.teams.includes('books'));
  const consultHadith =
    interpretation.corpus === 'quran'
      ? false
      : interpretation.corpus === 'hadith'
        ? true
        : useHadith || interpretation.consultHadith;
  const plan = decomposeQuestion(input.question);
  const scienceRequested = asksScience(input.question) || plan.subquestions.some(sub => sub.domain === 'science' || asksScience(sub.text));
  const useScience = scienceRequested || !input.assignment;
  const index = input.index ?? createContentIndex();
  const clock = input.now ?? (() => new Date());
  const started = clock();
  const startedMs = started.getTime();
  let sourceStartedMs = startedMs;
  const calls: Record<string, number> = {};
  const timings: Record<string, number> = {};
  const coverage: CoverageNote[] = [];
  const errors: { provider: string; message: string }[] = [];
  const passages: EvidencePassage[] = [];
  const booksOpened: OpenedBook[] = [];
  const tafsirAttempts: TafsirAttempt[] = [];
  const ranQueries: string[] = [];
  let contextCount = 0;
  let researchAnswer: ResearchAnswer | null = null;
  let investigation: ResearchJobView['investigation'];
  let hadeethProviderFailed = false;
  let directSourceFailed = false;
  let sharedSourceNotes: string[] = [];
  let parallelConsult: ParallelConsult | null = null;
  const boundsAudit = auditCanonicalBounds(input.question);
  const blockThematicAyahFallback = boundsAudit.hasInvalidCitation;
  let materialReview: ReturnType<typeof reviewMaterialCoverage> | null = null;
  const occurrenceItems: WordingOccurrence[] = [];
  let occurrenceUnlisted = 0;
  let searchTruncated = false;
  let countedEnglish: string[] = [];
  let countedArabic: string[] = [];
  const campaignHits: { key: string; label: string; surah: number; ayah: number }[] = [];
  const unnamedEvents: { surah: number; ayah: number }[] = [];
  let corpusSplit: {
    english: string[];
    arabic: string[];
    occurrences: WordingOccurrence[];
    campaigns: CampaignGroup[];
    unnamed: { surah: number; ayah: number }[];
    unlisted: number;
    truncated?: boolean;
  } | null = null;
  const publishSplit = () => {
    const capped = capOccurrences(occurrenceItems);
    corpusSplit = {
      english: countedEnglish,
      arabic: countedArabic,
      occurrences: capped.listed,
      campaigns: groupCampaigns(campaignHits),
      unnamed: [...unnamedEvents].sort((a, b) => a.surah - b.surah || a.ayah - b.ayah),
      unlisted: occurrenceUnlisted + capped.unlisted,
      truncated: searchTruncated,
    };
    return corpusSplit;
  };
  const job: ResearchJobView = {
    contractVersion: VERSION,
    id: input.id ?? randomUUID(),
    question: input.question,
    language: input.language,
    subquestions: plan.subquestions,
    status: 'running',
    progress: { step: 'understand', completed: 1, total: 4 },
    coverage,
    errors,
    startedAt: started.toISOString(),
    finishedAt: null,
    timingsMs: { totalMs: 0, sources: timings },
    assignment: input.assignment ?? null,
    agents: [],
    interpretation: interpretation.meaning
      ? { meaning: interpretation.meaning, scopes: interpretation.scopes.map(scope => ({ id: scope.id, text: scope.text })) }
      : null,
  };
  const publish = (step: string, completed: number) => {
    job.progress = { step, completed, total: 4 };
    input.onProgress?.(job);
  };
  publish('understand', 1);

  const finish = (status: ResearchJobView['status']): ResearchRun => {
    job.status = status;
    job.finishedAt = clock().toISOString();
    job.timingsMs = { totalMs: Math.max(0, clock().getTime() - startedMs), sources: { ...timings } };
    job.coverage = coverage;
    job.errors = errors;
    job.investigation = investigation;
    job.materialParts = materialReview?.parts;
    job.parallel = parallelConsult
      ? {
          status: parallelConsult.status,
          liveCallMade: parallelConsult.liveCallMade,
          runId: parallelConsult.runId,
          setup: parallelConsult.setup,
          processor: parallelConsult.processor,
          revision: 1,
        }
      : undefined;
    const rawClaims = plan.subquestions.map(sub => claimFor(sub, passages, coverage, interpretation, corpusSplit));
    // Auto-link non-science claims/answers that name verses in the opened packet (e.g. 49:6 ↔ Q49-6).
    // Science subquestions keep claimFor empirical-only diagnostics untouched.
    const claims = rawClaims.map((claim, index) => {
      const sub = plan.subquestions[index];
      if (sub && (sub.domain === 'science' || asksScience(sub.text))) return claim;
      return linkClaimToRetrievedPassages(claim, passages);
    });
    const linkedAnswer = linkAnswerCitationsToPassages(researchAnswer, passages);
    const unresolved = claims.filter(claim => claim.support !== 'supported').map(claim => `${claim.claim} — ${claim.note}`);
    for (const note of materialReview?.unresolved ?? []) {
      if (!unresolved.includes(note)) unresolved.push(note);
    }
    if (status === 'cancelled') unresolved.unshift('The research job was cancelled. Any passages below are partial.');
    const disagreements: string[] = [...sharedSourceNotes];
    if (input.assignment?.teams.includes('hadith')) {
      const grades = [...new Set(passages.filter(item => item.source.provider === 'HadeethEnc' && item.publishedGrade).map(item => item.publishedGrade as string))];
      if (grades.length > 1) {
        disagreements.push(`The opened records print different grades: ${grades.join(', ')}. No grade was chosen from that difference.`);
      }
    }
    if (input.assignment) {
      job.assignment = input.assignment;
      const teams = [...input.assignment.teams];
      if (consultHadith && !teams.includes('hadith')) teams.push('hadith');
      job.agents = buildAgentContributions({
        teams,
        question: input.question,
        passages,
        coverage,
        claims,
        queries: ranQueries,
        books: booksOpened,
        tafsir: tafsirAttempts,
        contextCount,
      });
    }
    const parallelStatus = parallelConsult?.status;
    const parallelBillingFallback = isParallelBillingOrRateLimit(parallelConsult);
    const directOpened = passages.filter(
      item =>
        item.source.provider === 'QuranEnc'
        || item.source.provider === 'AlQuran'
        || item.source.provider === 'HadeethEnc'
        || item.source.provider === 'hadith-api'
        || item.source.provider === 'IslamHouse'
        || /suttacentral|heritage|bible|sunnah/i.test(`${item.source.provider} ${item.source.canonicalUrl ?? ''}`),
    );
    const agent7Status =
      parallelStatus === 'completed'
        ? 'ran'
        : parallelBillingFallback && directOpened.length
          ? 'ran'
          : parallelStatus === 'failed'
            ? 'unavailable'
            : 'not_run';
    const agent7Detail = parallelBillingFallback
      ? [
          parallelConsult?.setup
            ?? parallelBillingFallbackWarning(parallelConsult?.httpStatus ?? 402, input.language),
          directOpened.length
            ? `Agent 7 continued via ${directOpened.length} direct primary scripture open(s); HadeethEnc path unchanged.`
            : 'Direct primary adapters were consulted; no Parallel finding was invented.',
          boundsAudit.hasInvalidCitation
            ? (boundsAudit.noticeBlock[input.language] || boundsAudit.noticeBlock.en)
            : '',
        ].filter(Boolean).join(' ')
      : parallelConsult?.setup
        ?? (parallelConsult?.findings.length
          ? 'Parallel returned findings. Its confidence is provider metadata, not a hadith grade.'
          : parallelConsult?.liveCallMade
            ? 'Parallel was called. No finding is cited until the task returns one.'
            : 'Parallel was not called.');
    job.agents = [
      ...(job.agents ?? []),
      {
        id: 'deep-research',
        team: input.assignment?.teams[0] ?? 'hadith',
        role: 'Deep Research & Source Verification (Agent 7)',
        status: agent7Status,
        detail: agent7Detail,
      },
    ];
    const result: ResearchRun = {
      job,
      dossier: {
        contractVersion: VERSION,
        jobId: job.id,
        passages,
        claims,
        unresolved,
        disagreements,
        verificationNote: [
          'Citation existence, quotation fidelity and claim support are checked separately. A citation id alone is not support. This is not a scholarly verdict and not a claim of complete coverage.',
          parallelConsult?.setup ?? (parallelConsult?.liveCallMade ? CONFIDENCE_NOTE : ''),
        ].filter(Boolean).join(' '),
        answer: linkedAnswer,
      },
    };
    if (input.parallel?.agents?.length) result.parallelConsult = parallelConsult;
    return result;
  };

  const timed = async <T>(provider: string, fn: () => Promise<T>): Promise<T> => {
    const began = clock().getTime();
    try {
      return await fn();
    } finally {
      timings[provider] = (timings[provider] ?? 0) + Math.max(0, clock().getTime() - began);
    }
  };

  const allow = (provider: string) => {
    if (signal.aborted) return false;
    if (clock().getTime() - sourceStartedMs > budget.timeMs) {
      pushCoverage({ kind: 'budget_exhausted', provider, detail: 'The time budget ended before every planned request ran.' });
      return false;
    }
    calls[provider] = (calls[provider] ?? 0) + 1;
    if (calls[provider] > budget.callsPerSource) {
      pushCoverage({ kind: 'budget_exhausted', provider, detail: `The per-source request budget (${budget.callsPerSource}) was reached.` });
      calls[provider] -= 1;
      return false;
    }
    return true;
  };

  function pushCoverage(note: CoverageNote) {
    const key = `${note.kind}|${note.provider}|${note.detail}`;
    if (coverage.some(item => `${item.kind}|${item.provider}|${item.detail}` === key)) return;
    coverage.push(note);
  }

  const remember = (provider: string, id: string, version: string, text: string) => {
    const hash = contentHash(text);
    const key = `${provider}:${id}:${input.language}`;
    const status = index.status(key, version, hash);
    const stored = index.put(key, version, hash, text, clock().toISOString());
    if (status === 'stale' || stored.replacedStale) {
      pushCoverage({
        kind: 'evidence_found',
        provider,
        detail: `The indexed copy of ${provider} ${id} was replaced because its version or text changed. The previous text is not cited.`,
      });
    }
    return hash;
  };

  try {
    const religious = plan.subquestions.filter(sub => sub.domain !== 'science' && !asksScience(sub.text));
    const host = religious[0];
    const suggestedAyahs: { surah: number; ayah: number }[] = [];
    const suggestedPhrases: string[] = [];
    // Pre-flight: flag non-existent Surah/Chapter citations before thematic ayah hints.
    if (boundsAudit.hasInvalidCitation) {
      for (const notice of boundsAudit.notices[input.language].length
        ? boundsAudit.notices[input.language]
        : boundsAudit.notices.en) {
        pushCoverage({
          kind: 'no_relevant_evidence',
          provider: 'planner',
          detail: notice,
        });
      }
    }
    // Pre-retrieval semantic expansion (Gemini Flash + deterministic Fiqh anchors)
    // before HadeethEnc / Parallel catalogue opens. Fiqh house-fire/adhan asks must
    // still get Q 2:195 / 4:29 seeds when Gemini is offline or local keyword hits are 0.
    try {
      const expansion = await expandSemanticQuery(input.question, input.language, signal);
      if (host && expansion.available) {
        const merged = mergeExpansionQueries(host.queries, expansion, input.language, 12);
        host.queries.splice(0, host.queries.length, ...merged);
        for (const phrase of expansion.thematicPhrases) {
          if (phrase && !suggestedPhrases.includes(phrase)) suggestedPhrases.push(phrase);
        }
        // Never silently substitute eschatology/keyword ayahs as answers to fake citations.
        if (!blockThematicAyahFallback) {
          for (const hint of expansion.ayahHints) {
            for (const ayah of parseRefs(hint)) suggestedAyahs.push(ayah);
          }
        }
      } else if (host) {
        // Gemini skipped/failed — still inject deterministic Fiqh EN/AR seeds for ta/si desks.
        const fiqhOnly = matchFiqhCanonicalAnchors(input.question);
        if (fiqhOnly) {
          const merged = mergeExpansionQueries(
            host.queries,
            {
              arabicRoots: [...fiqhOnly.arabicRoots],
              keywordsEn: [...fiqhOnly.keywordsEn],
              keywordsTa: [...fiqhOnly.keywordsTa],
              keywordsSi: [...fiqhOnly.keywordsSi],
              thematicPhrases: [...fiqhOnly.thematicPhrases],
              ayahHints: fiqhOnly.ayahs.map(a => `${a.surah}:${a.ayah}`),
              model: null,
              available: true,
              fiqhMatch: fiqhOnly,
            },
            input.language,
            12,
          );
          host.queries.splice(0, host.queries.length, ...merged);
          for (const phrase of fiqhOnly.thematicPhrases) {
            if (phrase && !suggestedPhrases.includes(phrase)) suggestedPhrases.push(phrase);
          }
          if (!blockThematicAyahFallback) {
            for (const ayah of fiqhOnly.ayahs) suggestedAyahs.push({ surah: ayah.surah, ayah: ayah.ayah });
          }
        }
      }
    } catch (err) {
      if (isAbort(err, signal)) return finish('cancelled');
      /* Expansion is best-effort; catalogue search continues on the question’s own words. */
    }
    if (host && input.ports.suggestSearch) {
      try {
        const suggestion = await timed('Gemini', () => attempt(() => input.ports.suggestSearch!(input.question, input.language, signal), signal));
        if (!suggestion.available) {
          pushCoverage({
            kind: 'scholarly_review_required',
            provider: 'Gemini',
            detail: 'Live Gemini is not configured, so extra searches in other languages were not added. Real spoken audio is not available. The words in the question are still searched.',
          });
        } else if (suggestion.failed) {
          pushCoverage({
            kind: 'source_unavailable',
            provider: 'Gemini',
            detail: 'A source could not be reached. The study assistant did not prepare extra searches. Research continued with the words in the question.',
          });
        } else {
          for (const phrase of suggestion.phrases) {
            if (phrase && !host.queries.includes(phrase) && !suggestedPhrases.includes(phrase)) suggestedPhrases.push(phrase);
          }
          if (!blockThematicAyahFallback) {
            for (const ayah of suggestion.ayahs) suggestedAyahs.push(ayah);
          }
        }
      } catch (err) {
        if (isAbort(err, signal)) return finish('cancelled');
        pushCoverage({
          kind: 'source_unavailable',
          provider: 'Gemini',
          detail: 'A source could not be reached. The study assistant did not prepare extra searches. Research continued with the words in the question.',
        });
      }
    }
    if (host && interpretation.searchPhrases.length) {
      const merged = [...interpretation.searchPhrases, ...host.queries];
      host.queries = [];
      for (const phrase of merged) {
        if (phrase && !host.queries.includes(phrase) && host.queries.length < 6) host.queries.push(phrase);
      }
    }
    // Planning is optional. It must not consume the time kept for opening sources.
    sourceStartedMs = clock().getTime();
    const queries: { sub: ResearchSubquestion; phrase: string }[] = [];
    for (const sub of plan.subquestions) {
      if (sub.domain === 'science' || asksScience(sub.text)) continue;
      for (const phrase of sub.queries) {
        if (queries.length >= budget.queries) break;
        if (!queries.some(item => item.phrase === phrase)) queries.push({ sub, phrase });
      }
    }
    if (host) {
      for (const phrase of suggestedPhrases) {
        if (queries.length >= budget.queries) break;
        if (!queries.some(item => item.phrase === phrase)) queries.push({ sub: host, phrase });
      }
    }
    const unprocessed = consultHadith && religious.length > 0 && queries.length === 0;
    if (unprocessed) {
      pushCoverage({
        kind: 'no_relevant_evidence',
        provider: 'planner',
        detail: `We could not process the question. It is still here: ${input.question}`,
      });
    }
    publish('search', 2);
    if (consultHadith && queries.length) {
      try {
        const opened = await openHadeethEncForQuestion({
          question: input.question,
          language: input.language,
          queries: queries.map(item => item.phrase),
          search: async (language, phrase) => {
            ranQueries.push(phrase);
            if (!allow('HadeethEnc')) return [];
            return timed('HadeethEnc', () => attempt(() => input.ports.searchHadeeth(language, phrase, 1, signal), signal));
          },
          load: async (language, id) => {
            if (!allow('HadeethEnc')) return null;
            const record = await timed('HadeethEnc', () => attempt(() => input.ports.loadHadeeth(language, id, signal), signal));
            return { ...record, lessons: [] };
          },
        });
        hadeethProviderFailed = opened.providerFailed;
        if (opened.providerFailed) directSourceFailed = true;
        for (const failure of opened.errors) {
          errors.push(failure);
          pushCoverage({
            kind: 'source_unavailable',
            provider: 'HadeethEnc',
            detail: `A source could not be reached. ${failure.message} This is not a finding that the subject is absent.`,
          });
        }
        const fiqhKeep = matchFiqhCanonicalAnchors(input.question);
        for (const record of opened.records) {
          let localized = record;
          let keptPrimaryDespiteMissingTranslation = false;
          if (!passageMatchesLanguage({ text: localized.text, role: 'source_text' }, input.language)) {
            const next = await localizeHadithRecordForLanguage(localized, input.language, input.ports, signal);
            if (!next || !passageMatchesLanguage({ text: next.text, role: 'source_text' }, input.language)) {
              pushCoverage({
                kind: 'language_unavailable',
                provider: 'HadeethEnc',
                detail: `HadeethEnc ${record.id} was opened in another language. The ${input.language} translation is missing. That is not a finding that the subject is absent.`,
              });
              // Keep ar/en primary when ta/si row/MT is missing — Stage-1/2 synthesize into ta/si.
              // Never discard primary evidence for Fiqh Darurah / Hifz al-Nafs asks.
              if (!fiqhKeep && input.language !== 'ta' && input.language !== 'si') continue;
              keptPrimaryDespiteMissingTranslation = true;
            } else {
              localized = { ...record, ...next };
            }
          }
          // Relevance uses original + localized wording so EN seeker phrasing still matches after ta/si MT.
          const blob = `${localized.text}\n${record.text}\n${localized.arabic ?? ''}`;
          const supported = supportsNarration(input.question, blob) || plan.subquestions.some(sub => supportsNarration(sub.text, blob));
          if (!supported) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'HadeethEnc',
              detail: `HadeethEnc ${localized.id} was opened. Its text did not contain a content term from the question, so it is not cited.`,
            });
            continue;
          }
          const hash = remember('HadeethEnc', localized.id, contentHash(localized.text), localized.text);
          // Provenance must reflect the opened edition language when we keep ar/en for a ta/si ask.
          const provenanceLang = keptPrimaryDespiteMissingTranslation
            ? hadithSourceLanguage(localized.text, record.arabic)
            : input.language;
          const passage = hadithPassage(localized, provenanceLang, clock().toISOString(), hash, 'source_text');
          if (keptPrimaryDespiteMissingTranslation) {
            passage.context = [
              passage.context,
              `Primary ${record.id} kept in ${provenanceLang}; ${input.language} open-text was missing and will be synthesized.`,
            ].filter(Boolean).join(' ');
          }
          passages.push(passage);
        }
        if (!opened.records.length && !opened.providerFailed) {
          pushCoverage({
            kind: 'no_relevant_evidence',
            provider: 'HadeethEnc',
            detail: opened.recovery.length
              ? `Search returned no records for the question’s own words. ${opened.recovery.length} shorter phrase(s) were tried. This empty catalogue result is not a provider failure.`
              : `Search returned no records for “${queries[0]?.phrase ?? input.question}”. Other searches still run.`,
          });
        }
      } catch (err) {
        if (isAbort(err, signal)) return finish('cancelled');
        const message = err instanceof Error ? err.message : 'HadeethEnc search failed.';
        hadeethProviderFailed = true;
        directSourceFailed = true;
        errors.push({ provider: 'HadeethEnc', message });
        pushCoverage({
          kind: 'source_unavailable',
          provider: 'HadeethEnc',
          detail: `A source could not be reached. HadeethEnc search failed: ${message} This is not a finding that the subject is absent.`,
        });
      }
    }
    publish('read', 3);
    if (signal.aborted) return finish('cancelled');

    const verifyNarration = classifyResearchTask(input.question) === 'verify-narration';
    const encyclopediaKept = passages.filter(item => item.source.provider === 'HadeethEnc');
    const numberedReference = encyclopediaKept.some(item =>
      /(?:bukh\w*|muslim|dawud|tirmidh\w*|nasai|majah|malik)\s+\d{2,}/i.test(`${item.locator} ${item.source.title} ${item.context ?? ''}`),
    );
    const encyclopediaLacksNarration = encyclopediaKept.length === 0;
    if (hadeethProviderFailed && encyclopediaLacksNarration) {
      pushCoverage({
        kind: 'source_unavailable',
        provider: 'hadith-api',
        detail: 'The study collections were not searched in place of a failed HadeethEnc response. A provider error is not absence of evidence.',
      });
    }
    if (
      consultHadith &&
      !hadeethProviderFailed &&
      input.ports.searchStudyHadith &&
      (encyclopediaLacksNarration || (verifyNarration && !numberedReference))
    ) {
      const named = namedStudyCollections(
        `${input.question}\n${encyclopediaKept.map(item => `${item.locator}\n${item.text}`).join('\n')}`,
      );
      const collectionIds = named.length ? named : HADITH_COLLECTIONS.map(item => item.id);
      if (allow('hadith-api')) {
        try {
          const rows = await timed('hadith-api', () =>
            attempt(
              () => input.ports.searchStudyHadith!(input.language, input.question, ranQueries, collectionIds, signal),
              signal,
            ),
          );
          if (!rows.length) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'hadith-api',
              detail: encyclopediaLacksNarration
                ? 'HadeethEnc did not return this narration. The study collections were searched next and no numbered record was kept.'
                : 'HadeethEnc did not print a collection number. The study collections were searched and no numbered record was kept.',
            });
          }
          for (const row of rows) {
            const blob = `${row.text}\n${row.arabic ?? ''}`;
            const supported =
              supportsNarration(input.question, blob) || plan.subquestions.some(sub => supportsNarration(sub.text, blob));
            if (!supported) {
              pushCoverage({
                kind: 'no_relevant_evidence',
                provider: 'hadith-api',
                detail: `${row.collectionName} ${row.number} was opened. Its text did not contain a content term from the question, so it is not cited.`,
              });
              continue;
            }
            const hash = remember('hadith-api', row.id, contentHash(row.text), `${row.text}\n${row.arabic ?? ''}`);
            passages.push(studyPassage(row, input.language, clock().toISOString(), hash));
          }
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
          const message = err instanceof Error ? err.message : 'The study collection could not be searched.';
          errors.push({ provider: 'hadith-api', message });
          pushCoverage({
            kind: 'source_unavailable',
            provider: 'hadith-api',
            detail: `A source could not be reached. hadith-api search failed: ${message} This is not a finding that the narration is absent.`,
          });
        }
      }
    }
    if (signal.aborted) return finish('cancelled');

    const countingCorpus = interpretation.kind === 'corpus-count' && interpretation.corpus !== 'hadith' && useQuran;
    if (countingCorpus) {
      const fallback = fallbackWordings(interpretation.subject);
      countedEnglish = fallback.english;
      countedArabic = fallback.arabic;
      if (input.ports.listWordings) {
        try {
          const listed = await timed('Gemini', () =>
            attempt(() => input.ports.listWordings!(input.question, interpretation.subject, signal), signal),
          );
          const cleaned = distinctWordings(listed.english, listed.arabic);
          if (!listed.available || listed.failed || (cleaned.english.length === 0 && cleaned.arabic.length === 0)) {
            pushCoverage({
              kind: 'scholarly_review_required',
              provider: 'Gemini',
              detail: 'A wording list was not returned. The subject’s own word and its singular or plural were counted instead.',
            });
          } else {
            countedEnglish = cleaned.english;
            countedArabic = cleaned.arabic;
          }
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
          pushCoverage({
            kind: 'scholarly_review_required',
            provider: 'Gemini',
            detail: 'A wording list was not returned. The subject’s own word and its singular or plural were counted instead.',
          });
        }
      }
      const wordings = [
        ...countedEnglish.map(wording => ({ wording, script: 'english' as const })),
        ...countedArabic.map(wording => ({ wording, script: 'arabic' as const })),
      ];
      if (input.ports.searchQuran) {
        for (const phrase of wordings) {
          if (!allow('AlQuran')) break;
          try {
            const found = await timed('AlQuran', () => attempt(() => input.ports.searchQuran!(phrase.wording, signal), signal));
            const hits = found.hits;
            if (hits) {
              if (hits.length < found.total) searchTruncated = true;
              for (const hit of hits) {
                if (!hit.text || !wordingInText(phrase.wording, hit.text)) continue;
                occurrenceItems.push({
                  surah: hit.surah,
                  ayah: hit.ayah,
                  wording: phrase.wording,
                  script: phrase.script,
                  text: hit.text,
                });
              }
            }
          } catch (err) {
            if (isAbort(err, signal)) return finish('cancelled');
            const message = err instanceof Error ? err.message : 'The Qur’an search did not respond.';
            errors.push({ provider: 'AlQuran', message });
            pushCoverage({
              kind: 'source_unavailable',
              provider: 'AlQuran',
              detail: `A source could not be reached. The Qur’an search failed: ${message} Passages already nominated are still opened. This is not a finding that the subject is absent.`,
            });
          }
        }
      }
      publishSplit();
    }
    const namedAyahs = useQuran ? ayahsMentioned(input.question) : [];
    const ayahs = [...namedAyahs];
    const themeKeys = new Set<string>();
    const searchKeys = new Set<string>();
    const suggestedKeys = new Set(suggestedAyahs.map(ayah => `${ayah.surah}:${ayah.ayah}`));
    const ayahCap = 8;
    if (useQuran) {
      for (const ayah of suggestedAyahs) {
        if (ayahs.length >= ayahCap) break;
        if (!ayahs.some(item => item.surah === ayah.surah && item.ayah === ayah.ayah)) ayahs.push(ayah);
      }
      // Theme ayahs (e.g. 81:1 eschatology) must not answer an out-of-range Surah citation.
      if (!blockThematicAyahFallback) {
        for (const ayah of themeAyahs(input.question)) {
          const key = `${ayah.surah}:${ayah.ayah}`;
          themeKeys.add(key);
          if (ayahs.length >= ayahCap) continue;
          if (!ayahs.some(item => item.surah === ayah.surah && item.ayah === ayah.ayah)) ayahs.push(ayah);
        }
      }
      // Keyword Qur’an search also stays off when the question names a fake citation —
      // otherwise “universe ends” silently opens 81:1 / 82:1 / 99:1 as if they were Surah 115.
      if (!blockThematicAyahFallback && !countingCorpus && input.ports.searchQuran) {
        const phrases = queries
          .map(item => item.phrase)
          .filter(phrase => phrase.length >= 3 && phrase.length <= 32);
        for (const phrase of phrases.slice(0, 3)) {
          if (ayahs.length >= ayahCap || !allow('AlQuran')) break;
          try {
            const found = await timed('AlQuran', () => attempt(() => input.ports.searchQuran!(phrase, signal), signal));
            for (const hit of (found.hits ?? []).slice(0, 2)) {
              if (!hit.surah || !hit.ayah) continue;
              searchKeys.add(`${hit.surah}:${hit.ayah}`);
              if (ayahs.length >= ayahCap) continue;
              if (!ayahs.some(item => item.surah === hit.surah && item.ayah === hit.ayah)) ayahs.push({ surah: hit.surah, ayah: hit.ayah });
            }
          } catch (err) {
            if (isAbort(err, signal)) return finish('cancelled');
            const message = err instanceof Error ? err.message : 'The Qur’an search did not respond.';
            pushCoverage({
              kind: 'source_unavailable',
              provider: 'AlQuran',
              detail: `A source could not be reached. The Qur’an search failed: ${message} Passages already nominated are still opened. This is not a finding that the subject is absent.`,
            });
          }
        }
      }
    }
    const namedKeys = new Set(namedAyahs.map(ayah => `${ayah.surah}:${ayah.ayah}`));
    if (ayahs.length && allow('QuranEnc')) {
      try {
        const verses = await timed('QuranEnc', () => attempt(() => input.ports.getVerses(ayahs, input.language, signal), signal));
        const found = new Set(verses.map(verse => `${verse.surah}:${verse.ayah}`));
        if (countingCorpus && input.ports.assessRelevance && verses.length) {
          try {
            const judged = await timed('Gemini', () =>
              attempt(
                () =>
                  input.ports.assessRelevance!(
                    input.question,
                    interpretation.meaning,
                    verses.map(verse => ({ id: `${verse.surah}:${verse.ayah}`, text: `${verse.arabic}\n${verse.translation}` })),
                    signal,
                  ),
                signal,
              ),
            );
            if (!judged.available || judged.failed) {
              pushCoverage({
                kind: 'scholarly_review_required',
                provider: 'Gemini',
                detail: 'Meaning review did not name a campaign. A verse is counted only when its text contains a counted wording.',
              });
            } else {
              const wordings = [...countedEnglish, ...countedArabic];
              for (const event of judged.events ?? []) {
                const ref = refFromJudgement(event.id);
                const verse = ref ? verses.find(item => `${item.surah}:${item.ayah}` === ref) : undefined;
                if (!verse || !ref) continue;
                const campaign = event.campaign.replace(/\s+/g, ' ').trim();
                if (!campaign || /^unnamed$/i.test(campaign)) {
                  const named = campaignHits.some(item => item.surah === verse.surah && item.ayah === verse.ayah);
                  if (!named && !unnamedEvents.some(item => item.surah === verse.surah && item.ayah === verse.ayah)) {
                    unnamedEvents.push({ surah: verse.surah, ayah: verse.ayah });
                  }
                  continue;
                }
                const accepted = acceptedCampaign(campaign, `${verse.translation}\n${verse.arabic}`, wordings);
                if (!accepted) continue;
                unnamedEvents.splice(
                  0,
                  unnamedEvents.length,
                  ...unnamedEvents.filter(item => item.surah !== verse.surah || item.ayah !== verse.ayah),
                );
                campaignHits.push({ key: accepted.key, label: accepted.label, surah: verse.surah, ayah: verse.ayah });
              }
            }
          } catch (err) {
            if (isAbort(err, signal)) return finish('cancelled');
            pushCoverage({
              kind: 'scholarly_review_required',
              provider: 'Gemini',
              detail: 'Meaning review did not name a campaign. A verse is counted only when its text contains a counted wording.',
            });
          }
        }
        if (countingCorpus) {
          for (const verse of verses) {
            for (const wording of countedEnglish) {
              if (!wordingInText(wording, verse.translation)) continue;
              occurrenceItems.push({ surah: verse.surah, ayah: verse.ayah, wording, script: 'english', text: verse.translation });
            }
            for (const wording of countedArabic) {
              if (!wordingInText(wording, verse.arabic)) continue;
              occurrenceItems.push({ surah: verse.surah, ayah: verse.ayah, wording, script: 'arabic', text: verse.arabic });
            }
          }
          publishSplit();
        }
        for (const verse of verses) {
          const key = `${verse.surah}:${verse.ayah}`;
          const named = namedKeys.has(key);
          const theme = themeKeys.has(key);
          const verseText = `${verse.arabic}\n${verse.translation}`;
          const inCount = Boolean(corpusSplit && splitMentions(corpusSplit, verse.surah, verse.ayah));
          const invited = questionInvitesScripture(input.question) || plan.subquestions.some(sub => questionInvitesScripture(sub.text));
          const nominated = named || theme || searchKeys.has(key) || (invited && suggestedKeys.has(key));
          const supported = countingCorpus
            ? inCount
            : nominated ||
              passageSupportsTopic(input.question, verseText) ||
              plan.subquestions.some(sub => passageSupportsTopic(sub.text, verseText)) ||
              themeWordingSupports(input.question, verseText) ||
              (theme && interpretation.synonyms.some(word => verseText.toLocaleLowerCase('en').includes(word.toLocaleLowerCase('en'))));
          if (!supported) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'QuranEnc',
              detail: countingCorpus
                ? `Qur’an ${key} was opened. It does not contain a counted wording and it does not narrate a named campaign, so it is in neither count. The source was available.`
                : `Qur’an ${key} was opened. Read for meaning and context, it does not address this question, so it is not cited. The source was available.`,
            });
            continue;
          }
          const hash = remember('QuranEnc', key, verse.version ?? contentHash(verse.translation), verse.translation);
          const passage = versePassage(verse, input.language, clock().toISOString(), hash);
          if (countingCorpus && corpusSplit) passage.context = corpusPassageContext(verse.surah, verse.ayah, corpusSplit);
          passages.push(passage);
        }
        for (const ayah of ayahs) {
          if (!found.has(`${ayah.surah}:${ayah.ayah}`)) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'QuranEnc',
              detail: `Qur’an ${ayah.surah}:${ayah.ayah} was not in the QuranEnc response for ${input.language}.`,
            });
          }
        }
      } catch (err) {
        if (isAbort(err, signal)) return finish('cancelled');
        const message = err instanceof Error ? err.message : 'QuranEnc did not respond.';
        directSourceFailed = true;
        errors.push({ provider: 'QuranEnc', message });
        pushCoverage({
          kind: 'source_unavailable',
          provider: 'QuranEnc',
          detail: `A source could not be reached. QuranEnc did not respond: ${message} The hadith search is not cancelled by this.`,
        });
      }
    }
    if (countingCorpus) {
      const split = corpusSplit ?? publishSplit();
      for (const group of groupOccurrenceVerses(split.occurrences)) {
        const key = `${group[0].surah}:${group[0].ayah}`;
        if (passages.some(passage => passage.role === 'translation' && passage.source.id === key)) continue;
        const hash = remember('AlQuran', key, contentHash(group.map(item => item.text).join('\n')), group[0].text);
        passages.push(occurrenceSnippet(group, input.language, clock().toISOString(), hash));
      }
    }

    if (useQuran && input.assignment && input.ports.getVerses) {
      const contextRefs: { surah: number; ayah: number }[] = [];
      for (const passage of passages) {
        if (passage.source.provider !== 'QuranEnc') continue;
        const [surah, ayah] = passage.source.id.split(':').map(Number);
        for (const next of [ayah - 1, ayah + 1]) {
          if (next < 1 || next > 286) continue;
          const key = `${surah}:${next}`;
          if (passages.some(item => item.source.id === key)) continue;
          if (!contextRefs.some(item => item.surah === surah && item.ayah === next) && contextRefs.length < 4) contextRefs.push({ surah, ayah: next });
        }
      }
      if (contextRefs.length && allow('QuranEnc')) {
        try {
          const verses = await timed('QuranEnc', () => attempt(() => input.ports.getVerses(contextRefs, input.language, signal), signal));
          for (const verse of verses) {
            const hash = remember('QuranEnc', `${verse.surah}:${verse.ayah}`, verse.version ?? contentHash(verse.translation), verse.translation);
            const passage = versePassage(verse, input.language, clock().toISOString(), hash);
            passage.context = 'Neighbouring ayah, opened so the cited verse is read in place. It is context, not a separate answer.';
            passages.push(passage);
            contextCount += 1;
          }
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
          const message = err instanceof Error ? err.message : 'QuranEnc did not respond.';
          pushCoverage({
            kind: 'source_unavailable',
            provider: 'QuranEnc',
            detail: `Neighbouring ayahs could not be opened: ${message}`,
          });
        }
      }
      if (input.ports.loadCommentary) {
        const bySurah = new Map<number, number[]>();
        for (const passage of passages) {
          if (passage.source.provider !== 'QuranEnc' || passage.context?.startsWith('Neighbouring')) continue;
          const [surah, ayah] = passage.source.id.split(':').map(Number);
          const list = bySurah.get(surah) ?? [];
          list.push(ayah);
          bySurah.set(surah, list);
        }
        for (const [surah, ayahList] of [...bySurah.entries()].slice(0, interpretation.kind === 'corpus-count' ? 4 : 2)) {
          if (!allow('QuranEnc')) break;
          try {
            const commentary = await timed('QuranEnc', () =>
              attempt(() => input.ports.loadCommentary!(input.language, surah, ayahList, signal), signal),
            );
            if (!commentary.ok) {
              tafsirAttempts.push({ surah, ok: false, detail: commentary.detail });
              pushCoverage({ kind: 'source_unavailable', provider: 'QuranEnc', detail: commentary.detail });
              continue;
            }
            tafsirAttempts.push({ surah, ok: true, detail: `${commentary.spans.length} commentary span(s).` });
            for (const span of commentary.spans) {
              const hash = remember('QuranEnc', `tafsir-${surah}-${span.locator}`, contentHash(span.text), span.text);
              passages.push({
                contractVersion: VERSION,
                id: `T${surah}-${contentHash(span.locator).slice(0, 8)}`,
                source: source({
                  id: `tafsir-${surah}`,
                  provider: 'QuranEnc',
                  language: input.language,
                  edition: 'mukhtasar',
                  version: null,
                  title: 'Al-Mukhtasar',
                  credits: [{ role: 'commentary', name: 'Al-Mukhtasar' }],
                  canonicalUrl: span.url,
                  contentType: 'quran',
                  rights: QURAN_RIGHTS,
                  retrievedAt: clock().toISOString(),
                  contentHash: hash,
                }),
                text: span.text,
                originalLanguage: input.language,
                arabic: null,
                locator: span.locator,
                context: 'Commentary opened from Al-Mukhtasar. It is not a new tafsir written for this question.',
                readerRoute: `#/quran/study`,
                role: 'commentary',
                publishedGrade: null,
              });
            }
          } catch (err) {
            if (isAbort(err, signal)) return finish('cancelled');
            const message = err instanceof Error ? err.message : 'Commentary could not be opened.';
            tafsirAttempts.push({ surah, ok: false, detail: message });
            pushCoverage({ kind: 'source_unavailable', provider: 'QuranEnc', detail: `Tafsir could not be opened for surah ${surah}: ${message}` });
          }
        }
      }
    }

    if (useBooks && input.assignment) {
      let bookIds = input.assignment.bookId ? [input.assignment.bookId] : [];
      if (!bookIds.length && input.ports.searchBooks) {
        try {
          const phrases = plan.subquestions.flatMap(sub => sub.queries);
          const bookQuery = phrases.find(phrase => phrase.split(' ').length > 1) ?? phrases[0] ?? input.question;
          const found = await timed('IslamHouse', () => attempt(() => input.ports.searchBooks!(input.language, bookQuery, signal), signal));
          const titled = found.filter(item => passageSupportsTopic(input.question, item.title) || passageSupportsTopic(bookQuery, item.title));
          bookIds = titled.slice(0, 2).map(item => item.id);
          if (found.length && !titled.length) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'IslamHouse',
              detail: 'The book catalogue returned titles. They do not address the question, so they are not cited.',
            });
          }
          if (!found.length) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'IslamHouse',
              detail: 'The book catalogue search ran. No item was selected from it. A failed title search is not the answer.',
            });
          }
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
          const message = err instanceof Error ? err.message : 'The book catalogue could not be searched.';
          directSourceFailed = true;
          pushCoverage({ kind: 'source_unavailable', provider: 'IslamHouse', detail: `A source could not be reached. ${message}` });
        }
      }
      for (const bookId of bookIds) {
        if (!input.ports.readBook || !allow('IslamHouse')) break;
        try {
          const book = await timed('IslamHouse', () => attempt(() => input.ports.readBook!(input.language, bookId, signal), signal));
          const matched = book.blocks.filter(block => passageSupportsTopic(input.question, block.text) || themeWordingSupports(input.question, block.text));
          booksOpened.push({
            id: book.id,
            title: book.title,
            availability: book.availability,
            limitation: book.limitation,
            matched: matched.length,
            blocks: book.blocks.length,
            url: book.url,
          });
          if (book.availability === 'language_unavailable' || book.availability === 'source_unavailable') {
            pushCoverage({
              kind: book.availability,
              provider: 'IslamHouse',
              detail: book.limitation ?? `Item ${book.id} could not be read.`,
            });
            continue;
          }
          if (!book.blocks.length) {
            pushCoverage({
              kind: 'source_unavailable',
              provider: 'IslamHouse',
              detail: book.limitation ?? `Item ${book.id} has no full text in the item API. The catalogue description is not cited as the book.`,
            });
            if (catalogueMayCite(input.question, book.title)) passages.push(cataloguePassage(book, input.language, clock().toISOString()));
            continue;
          }
          if (!matched.length) {
            pushCoverage({
              kind: 'no_relevant_evidence',
              provider: 'IslamHouse',
              detail: `Item ${book.id} was opened. Its paragraphs did not share a content term with the question, so none are cited.`,
            });
            continue;
          }
          for (const block of matched.slice(0, 4)) {
            const index = book.blocks.findIndex(item => item.id === block.id);
            const around = book.blocks.slice(Math.max(0, index - 1), index + 2).map(item => item.text).join('\n\n');
            const hash = remember('IslamHouse', String(book.id), contentHash(block.text), block.text);
            passages.push({
              contractVersion: VERSION,
              id: `B${book.id}-${block.id}`,
              source: source({
                id: String(book.id),
                provider: 'IslamHouse',
                language: book.language ?? input.language,
                edition: null,
                version: hash,
                title: book.title,
                credits: [],
                canonicalUrl: book.url ?? `https://islamhouse.com`,
                contentType: 'book',
                rights: ISLAMHOUSE_RIGHTS,
                retrievedAt: clock().toISOString(),
                contentHash: hash,
              }),
              text: block.text,
              originalLanguage: book.language ?? input.language,
              arabic: null,
              locator: `${book.title || `IslamHouse ${book.id}`} · ${block.id}`,
              context: around === block.text ? null : `Passage in context:\n${around}`,
              readerRoute: `#/books/item/${book.id}`,
              role: 'source_text',
              publishedGrade: null,
            });
          }
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
          const message = err instanceof Error ? err.message : 'The book could not be opened.';
          directSourceFailed = true;
          booksOpened.push({ id: bookId, title: '', availability: 'source_unavailable', limitation: message, matched: 0, blocks: 0, url: null });
          pushCoverage({ kind: 'source_unavailable', provider: 'IslamHouse', detail: `Item ${bookId} could not be opened: ${message}` });
        }
      }
    }

    const scienceQuestions = useScience ? plan.subquestions.filter(sub => sub.domain === 'science' || asksScience(sub.text)) : [];
    for (const sub of scienceQuestions) {
      if (!allow('OpenAlex')) break;
      const query = contentTokens(sub.text).slice(0, 8).join(' ');
      try {
        const works = await timed('OpenAlex', () => attempt(() => input.ports.searchScience(query, signal), signal));
        if (works === 'not_configured') {
          pushCoverage({
            kind: 'science_not_configured',
            provider: 'OpenAlex',
            detail: 'Scientific retrieval is not configured. No study was generated to fill the gap.',
          });
          continue;
        }
        if (!works.length) {
          pushCoverage({
            kind: 'no_relevant_evidence',
            provider: 'OpenAlex',
            detail: `OpenAlex returned no works for “${query}”. That is the search result, not a finding that nothing has been studied.`,
          });
          continue;
        }
        for (const work of works) {
          const text = [work.title, work.abstract].filter(Boolean).join('\n\n');
          const hash = remember('OpenAlex', work.id, String(work.year ?? 'undated'), text);
          passages.push(sciencePassage(work, text, clock().toISOString(), hash));
        }
      } catch (err) {
        if (isAbort(err, signal)) return finish('cancelled');
        const message = err instanceof Error ? err.message : 'OpenAlex did not respond.';
        directSourceFailed = true;
        errors.push({ provider: 'OpenAlex', message });
        pushCoverage({
          kind: 'source_unavailable',
          provider: 'OpenAlex',
          detail: `OpenAlex could not be read: ${message} No study was invented in its place.`,
        });
      }
    }

    if (passages.some(item => item.source.provider === 'HadeethEnc' && !item.publishedGrade)) {
      pushCoverage({
        kind: 'scholarly_review_required',
        provider: 'HadeethEnc',
        detail: 'At least one opened hadith had no published grade. No grade was inferred from the website.',
      });
    }
    if (passages.some(item => item.role === 'empirical') && passages.some(item => item.role !== 'empirical')) {
      pushCoverage({
        kind: 'scholarly_review_required',
        provider: 'OpenAlex',
        detail: 'Religious passages and empirical records were both retrieved. They are not treated as proof of each other.',
      });
    }
    if (passages.length) pushCoverage({ kind: 'evidence_found', provider: 'dossier', detail: `${passages.length} passage(s) were opened and kept.` });
    else if (unprocessed) {
      /* The processing note already names the question. A second “nothing matched” note would pretend a search ran. */
    } else if (coverage.some(note => note.kind === 'budget_exhausted')) {
      pushCoverage({
        kind: 'budget_exhausted',
        provider: 'dossier',
        detail: `Research stopped before every planned source was opened. This is incomplete research, not a finding that the sources are silent. The question is still here: ${input.question}`,
      });
    } else if (!coverage.some(note => note.kind === 'source_unavailable' || note.kind === 'science_not_configured' || note.kind === 'language_unavailable')) {
      const opened = coverage.some(note => /was opened/i.test(note.detail));
      pushCoverage({
        kind: 'no_relevant_evidence',
        provider: 'dossier',
        detail: opened
          ? `The opened passages do not address this question. The sources were available. Your question is still here: ${input.question}`
          : `Available evidence does not sufficiently support an answer. Your question is still here: ${input.question}`,
      });
    }
    const deduped = dedupePassages(passages);
    sharedSourceNotes = deduped.shared.map(item => item.note);
    passages.splice(0, passages.length, ...deduped.passages);
    for (const note of sharedSourceNotes) {
      pushCoverage({ kind: 'evidence_found', provider: 'dossier', detail: note });
    }
    try {
      parallelConsult = await consultParallel({
        question: input.question,
        language: input.language,
        signal,
        pollMs: input.parallel?.pollMs ?? 2_000,
        apiKey: input.parallel?.apiKey,
        fetchImpl: input.parallel?.fetchImpl,
        taskInput: input.parallel?.taskInput,
        agents: input.parallel?.agents,
      });
      timings.Parallel = parallelConsult.durationMs;
      for (const finding of parallelConsult.findings) {
        const text = finding.excerpt.trim();
        const hash = remember('Parallel', finding.url, 'parallel-task', text);
        passages.push(parallelPassage(finding, input.language, clock().toISOString(), hash));
      }
      if (parallelConsult.findings.length) {
        const withParallel = dedupePassages(passages);
        passages.splice(0, passages.length, ...withParallel.passages);
      }
      if (parallelConsult.status === 'failed') {
        const billing = isParallelBillingOrRateLimit(parallelConsult);
        pushCoverage({
          kind: billing ? 'scholarly_review_required' : 'source_unavailable',
          provider: 'Parallel',
          detail: parallelConsult.setup
            ?? (billing
              ? parallelBillingFallbackWarning(parallelConsult.httpStatus ?? 402, input.language)
              : 'Parallel did not return findings.'),
        });
      } else if (parallelConsult.status === 'running' && parallelConsult.runId) {
        // Await Parallel deep research before answer / dossier finalization.
        const { awaitParallelResult } = await import('./parallelTask.ts');
        parallelConsult = await awaitParallelResult({
          runId: parallelConsult.runId,
          apiKey: input.parallel?.apiKey,
          fetchImpl: input.parallel?.fetchImpl,
          processor: parallelConsult.processor,
          attempts: 8,
          timeoutSec: Math.max(8, Math.ceil((input.parallel?.pollMs ?? 8_000) / 1000)),
          signal,
        });
        timings.Parallel = (timings.Parallel ?? 0) + parallelConsult.durationMs;
        for (const finding of parallelConsult.findings) {
          const text = finding.excerpt.trim();
          const hash = remember('Parallel', finding.url, 'parallel-task', text);
          passages.push(parallelPassage(finding, input.language, clock().toISOString(), hash));
        }
        if (parallelConsult.findings.length) {
          const withParallel = dedupePassages(passages);
          passages.splice(0, passages.length, ...withParallel.passages);
        }
        if (parallelConsult.status === 'running') {
          pushCoverage({ kind: 'budget_exhausted', provider: 'Parallel', detail: parallelConsult.setup ?? 'External research is still in progress. Its citations are not in this revision.' });
        } else if (parallelConsult.status === 'failed') {
          pushCoverage({ kind: 'source_unavailable', provider: 'Parallel', detail: parallelConsult.setup ?? 'Parallel did not return findings.' });
        }
      } else if (parallelConsult.status === 'running') {
        pushCoverage({ kind: 'budget_exhausted', provider: 'Parallel', detail: parallelConsult.setup ?? 'External research is still in progress. Its citations are not in this revision.' });
      }
    } catch (err) {
      if (isAbort(err, signal)) return finish('cancelled');
      parallelConsult = { status: 'failed', liveCallMade: true, runId: null, findings: [], setup: err instanceof Error ? err.message : 'Parallel failed.', processor: null, durationMs: 0 };
    }
    const reviewedPassages = [...passages];
    const fiqhForKeep = matchFiqhCanonicalAnchors(input.question);
    const keptForLanguage = (passage: EvidencePassage, pool: readonly EvidencePassage[] = reviewedPassages) =>
      passageMatchesLanguage(passage, input.language)
      || commentaryAccompaniesOpenedAyah(passage, input.language, pool)
      // ta/si: keep ar/en primary for Fiqh concept matches so Supporting sources + Stage-1/2 are not empty.
      || (
        Boolean(fiqhForKeep)
        && (input.language === 'ta' || input.language === 'si')
        && passageMatchesFiqhConcepts(fiqhForKeep!, `${passage.text}\n${passage.arabic ?? ''}\n${passage.locator}`)
      );
    const sameLanguage = reviewedPassages.filter(passage => keptForLanguage(passage));
    if (reviewedPassages.length && sameLanguage.length !== reviewedPassages.length) {
      pushCoverage({
        kind: 'language_unavailable',
        provider: 'dossier',
        detail: `A retrieved passage is not in the selected language (${input.language}). The translation is missing. That is not a finding that the subject is absent.`,
      });
    }
    const selection = corpusSplit
      ? { kept: sameLanguage, rejected: [] as EvidencePassage[] }
      : retainRelevantPassages({
          question: input.question,
          subquestions: plan.subquestions.map(sub => sub.text),
          passages: sameLanguage,
          science: scienceQuestions.length > 0,
        });
    for (const dropped of selection.rejected) {
      if (dropped.context?.startsWith('Neighbouring')) continue;
      pushCoverage({
        kind: 'no_relevant_evidence',
        provider: dropped.source.provider,
        detail: `${dropped.locator} was opened. It does not address the question, so it is not cited. The source was available.`,
      });
    }
    passages.splice(0, passages.length, ...selection.kept);
    const writeFrom = async (pool: EvidencePassage[]) => {
      if (corpusSplit) {
        researchAnswer = {
          paragraphs: formatCorpusCount(corpusSplit),
          insufficientEvidence: false,
          writer: 'retrieved',
        };
        return;
      }
      if (!pool.length) {
        researchAnswer = null;
        return;
      }
      const packet = [
        ...answerPassages(input.question, pool),
        ...pool.filter(passage => passage.source.provider === 'Parallel' && !answerPassages(input.question, pool).some(item => item.id === passage.id)),
      ];
      const evidence = packet.map(passageToEvidence);
      let written: ResearchAnswer | null = null;
      if (input.ports.writeAnswer && evidence.length) {
        try {
          const result = await timed('Gemini', () => attempt(() => input.ports.writeAnswer!(input.question, input.language, evidence, signal), signal));
          written = acceptWrittenAnswer(input.question, result, packet, interpretation);
        } catch (err) {
          if (isAbort(err, signal)) throw err;
          written = null;
        }
      }
      researchAnswer = ensureParallelCited(written ?? retrievedAnswer(input.question, packet, interpretation, input.language), packet, input.question, interpretation, input.language);
    };
    try {
      await writeFrom(passages);
    } catch (err) {
      if (isAbort(err, signal)) return finish('cancelled');
    }
    const blockedEmpty = (directSourceFailed || hadeethProviderFailed) && sameLanguage.length === 0;
    materialReview = reviewMaterialCoverage({
      question: input.question,
      language: input.language,
      passages: reviewedPassages.length > 0 && sameLanguage.length === 0 ? reviewedPassages : passages,
      providerFailed: blockedEmpty,
    });
    investigation = materialReview.investigation;
    if (materialReview.investigation === 'partial' && !corpusSplit && !blockedEmpty && !signal.aborted) {
      const beforeIds = new Set(passages.map(passage => passage.id));
      let followCalls = 0;
      const unresolvedKinds = new Set(materialReview.parts.filter(part => part.status === 'unresolved').map(part => part.kind));
      const mayQuran = (!input.assignment || input.assignment.teams.includes('quran')) && Boolean(input.ports.loadCommentary);
      const mayHadith = consultHadith && !hadeethProviderFailed && (!input.assignment || input.assignment.teams.includes('hadith'));
      const needsMore = unresolvedKinds.has('meaning') || unresolvedKinds.has('application') || unresolvedKinds.has('explanation') || unresolvedKinds.has('practice') || unresolvedKinds.has('worship') || unresolvedKinds.has('hadith');
      if (mayQuran && (unresolvedKinds.has('meaning') || unresolvedKinds.has('application')) && followCalls < 2) {
        const verse = passages.find(passage =>
          (passage.source.provider === 'QuranEnc' || passage.source.provider === 'AlQuran')
          && !passage.context?.startsWith('Neighbouring')
          && !passages.some(item => item.role === 'commentary' && item.text.trim().length > 20),
        );
        const [surah, ayah] = verse?.source.id.split(':').map(Number) ?? [];
        if (verse && surah && ayah && allow('QuranEnc')) {
          followCalls += 1;
          try {
            const commentary = await timed('QuranEnc', () => attempt(() => input.ports.loadCommentary!(input.language, surah, [ayah], signal), signal));
            if (commentary.ok) {
              for (const span of commentary.spans) {
                if (passages.some(item => item.text.trim() === span.text.trim())) continue;
                const hash = remember('QuranEnc', `follow-${surah}-${span.locator}`, contentHash(span.text), span.text);
                passages.push({
                  contractVersion: VERSION,
                  id: `T${surah}-${hash.slice(0, 8)}`,
                  source: source({
                    id: `tafsir-${surah}`,
                    provider: 'QuranEnc',
                    language: input.language,
                    edition: 'mukhtasar',
                    version: null,
                    title: 'Al-Mukhtasar',
                    credits: [{ role: 'commentary', name: 'Al-Mukhtasar' }],
                    canonicalUrl: span.url,
                    contentType: 'quran',
                    rights: QURAN_RIGHTS,
                    retrievedAt: clock().toISOString(),
                    contentHash: hash,
                  }),
                  text: span.text,
                  originalLanguage: input.language,
                  arabic: null,
                  locator: span.locator,
                  context: 'Attributed explanation for an unresolved part. It is not a modern ruling.',
                  readerRoute: '#/quran/study',
                  role: 'commentary',
                  publishedGrade: null,
                });
              }
            }
          } catch (err) {
            if (isAbort(err, signal)) return finish('cancelled');
            pushCoverage({ kind: 'source_unavailable', provider: 'QuranEnc', detail: 'A bounded follow-up could not open commentary. That is a source failure, not a finding that the subject is absent.' });
          }
        }
      }
      const unused = plan.subquestions.flatMap(sub => sub.queries).find(phrase => phrase && !ranQueries.includes(phrase));
      if (unused && mayHadith && followCalls === 0 && needsMore && allow('HadeethEnc')) {
        followCalls += 1;
        try {
          ranQueries.push(unused);
          const found = await timed('HadeethEnc', () => attempt(() => input.ports.searchHadeeth(input.language, unused, 1, signal), signal));
          const candidate = found.find(item => !passages.some(passage => passage.source.id === item.id));
          if (candidate && allow('HadeethEnc')) {
            const opened = await timed('HadeethEnc', () => attempt(() => input.ports.loadHadeeth(input.language, candidate.id, signal), signal));
            let record: HadithRecord | null = opened;
            if (!passageMatchesLanguage({ text: opened.text, role: 'source_text' }, input.language)) {
              record = await localizeHadithRecordForLanguage(opened, input.language, input.ports, signal);
              if (!record) {
                pushCoverage({
                  kind: 'language_unavailable',
                  provider: 'HadeethEnc',
                  detail: `HadeethEnc ${opened.id} was opened in another language. The ${input.language} translation is missing. That is not a finding that the subject is absent.`,
                });
              }
            }
            if (record) {
              const blob = `${record.text}\n${record.arabic ?? ''}`;
              if (supportsNarration(input.question, blob) || plan.subquestions.some(sub => supportsNarration(sub.text, blob))) {
                const hash = remember('HadeethEnc', record.id, contentHash(record.text), record.text);
                const passage = hadithPassage(record, input.language, clock().toISOString(), hash, 'source_text');
                passage.context = `${passage.context ?? ''} Follow-up retrieval for an unresolved part. A recorded practice is not a new ruling.`.trim();
                passages.push(passage);
              }
            }
          }
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
          pushCoverage({ kind: 'source_unavailable', provider: 'HadeethEnc', detail: 'A bounded follow-up could not open another narration. That is a source failure, not a finding that the subject is absent.' });
        }
      }
      const added = passages.filter(passage => !beforeIds.has(passage.id));
      if (added.length) {
        const followed = dedupePassages(passages).passages.filter(passage => keptForLanguage(passage, passages));
        passages.splice(0, passages.length, ...followed);
        try {
          await writeFrom(passages);
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
        }
        materialReview = reviewMaterialCoverage({
          question: input.question,
          language: input.language,
          passages,
          providerFailed: false,
        });
        investigation = materialReview.investigation;
        pushCoverage({ kind: 'evidence_found', provider: 'dossier', detail: `A bounded follow-up kept ${added.length} passage(s) for a part that was still open.` });
      }
    }
    if (!passages.length && !corpusSplit && investigation !== 'blocked') {
      const opened = reviewedPassages.filter(passage => isOpenedAyah(passage) && passageMatchesLanguage(passage, input.language));
      if (opened.length) {
        passages.push(...opened);
        try {
          await writeFrom(passages);
        } catch (err) {
          if (isAbort(err, signal)) return finish('cancelled');
        }
      } else {
        const missingTranslation = coverage.some(note => note.kind === 'language_unavailable');
        researchAnswer = {
          paragraphs: [{
            text: missingTranslation
              ? `${wrongLanguageCoverageNote(input.language)} This is not a completed answer.`
              : 'A passage that answers the question was not opened. This is not a completed answer.',
            citations: [],
          }],
          insufficientEvidence: true,
          writer: 'retrieved',
        };
      }
    }
    const open = materialReview.parts.filter(part => part.status === 'unresolved');
    if (open.length) {
      const sentence = [...new Set(open.map(part => part.note))].join(' ');
      researchAnswer = {
        paragraphs: [...(researchAnswer?.paragraphs ?? []), { text: sentence, citations: [] }],
        insufficientEvidence: researchAnswer?.insufficientEvidence ?? true,
        writer: researchAnswer?.writer ?? 'retrieved',
      };
    }
    publish('verify', 4);
    if (signal.aborted) return finish('cancelled');
    return finish('done');
  } catch (err) {
    if (isAbort(err, signal)) return finish('cancelled');
    const message = err instanceof Error ? err.message : 'Research failed.';
    errors.push({ provider: 'research', message });
    job.status = 'error';
    return finish('error');
  }
}

function claimFor(
  sub: ResearchSubquestion,
  passages: EvidencePassage[],
  coverage: CoverageNote[],
  interpretation: QuestionInterpretation,
  split: {
    occurrences: readonly WordingOccurrence[];
    campaigns: readonly CampaignGroup[];
    unnamed: readonly { surah: number; ayah: number }[];
  } | null,
): ClaimEvidence {
  const assertion = claimAssertionFromQuestion(sub.text);
  if (sub.domain === 'science' || asksScience(sub.text)) {
    const papers = passages.filter(item => item.role === 'empirical');
    if (coverage.some(note => note.kind === 'science_not_configured')) {
      return {
        claim: sub.text,
        passageIds: [] as string[],
        support: 'insufficient' as const,
        citationExists: false,
        quotationFaithful: null,
        citationRelevant: false,
        note: 'Scientific retrieval is not configured. No study was generated.',
      };
    }
    if (!papers.length) {
      return {
        claim: sub.text,
        passageIds: [] as string[],
        support: 'insufficient' as const,
        citationExists: false,
        quotationFaithful: null,
        citationRelevant: false,
        note: 'No empirical record was retrieved for this part of the question. Religious passages were not used as scientific evidence.',
      };
    }
    const best = [...papers].sort((a, b) => score(sub.text, b.text) - score(sub.text, a.text))[0];
    const check = verifyClaim(sub.text, best.id, papers.map(item => ({ id: item.id, text: item.text })));
    return {
      ...check,
      note:
        check.support === 'supported'
          ? 'The OpenAlex record contains words from this question. The paper was not read. This is not causation and not a religious verdict.'
          : check.note,
    };
  }
  if (interpretation.kind === 'corpus-count') {
    const words = split?.occurrences.length ?? 0;
    const campaigns = split?.campaigns.length ?? 0;
    const unnamed = split?.unnamed.length ?? 0;
    if (!words && !campaigns && !unnamed) {
      const unavailable = coverage.some(note => note.kind === 'source_unavailable' || note.kind === 'language_unavailable');
      return {
        claim: assertion,
        passageIds: [] as string[],
        support: 'insufficient' as const,
        citationExists: false,
        quotationFaithful: null,
        citationRelevant: false,
        note: unavailable
          ? 'A source could not be reached, so this count was not finished.'
          : 'No counted wording and no named campaign was found in the retrieved text. The sources that responded were available.',
      };
    }
    const ids = [
      ...(split?.occurrences ?? []).map(item => `Q${item.surah}-${item.ayah}`),
      ...(split?.campaigns ?? []).flatMap(group => group.verses.map(verse => `Q${verse.surah}-${verse.ayah}`)),
      ...(split?.unnamed ?? []).map(verse => `Q${verse.surah}-${verse.ayah}`),
    ];
    return {
      claim: assertion,
      passageIds: [...new Set(ids)].filter(id => passages.some(passage => passage.id === id)).slice(0, 12),
      support: 'supported' as const,
      citationExists: true,
      quotationFaithful: true,
      citationRelevant: true,
      note: `Word occurrences and named campaigns are counted separately. ${words} wording occurrence(s) and ${campaigns} named campaign(s) are listed. Neither count is a sentence in the sources.`,
    };
  }
  if (!sub.queries.length) {
    return {
      claim: assertion,
      passageIds: [] as string[],
      support: 'insufficient' as const,
      citationExists: false,
      quotationFaithful: null,
      citationRelevant: false,
      note: 'We could not process the question. It is still here.',
    };
  }
  const related = passages.filter(item => {
    if (item.role === 'empirical' || item.context?.startsWith('Neighbouring')) return false;
    const blob = `${item.text}\n${item.arabic ?? ''}`;
    return (
      passageSupportsTopic(sub.text, blob) ||
      themeWordingSupports(sub.text, blob) ||
      passageSupportsTopic(assertion, blob) ||
      themeWordingSupports(assertion, blob)
    );
  });
  if (!related.length) {
    return {
      claim: assertion,
      passageIds: [] as string[],
      support: 'insufficient' as const,
      citationExists: false,
      quotationFaithful: null,
      citationRelevant: false,
      note: coverage.some(note => note.kind === 'source_unavailable' || note.kind === 'language_unavailable')
        ? 'A source could not be reached, so this part was not fully checked.'
        : coverage.some(note => note.kind === 'budget_exhausted')
          ? 'Research stopped before this part was fully checked. This is incomplete research, not a finding that the sources are silent.'
          : 'Available evidence does not sufficiently support an answer to this part of the question.',
    };
  }
  // Prefer verse passages named by the assertion (e.g. Q49-6) over neighbours/tafsir for support.
  const namedVerse = passagesReferencedInText(assertion, related);
  const ranked = [...related].sort((a, b) => score(assertion, b.text) - score(assertion, a.text));
  const preferred =
    namedVerse.find(item => item.role === 'translation' || item.role === 'source_text') ??
    namedVerse[0] ??
    ranked[0];
  const check = verifyClaim(
    assertion,
    preferred.id,
    related.map(item => ({ id: item.id, text: item.text })),
  );
  const linkedIds = namedVerse.map(item => item.id);
  // Verifier-supporting IDs first so the 8-cap cannot drop the establishing text.
  const passageIds = [
    ...new Set([...(check.passageIds ?? []), ...linkedIds, ...related.map(item => item.id)]),
  ].slice(0, 8);
  const onSubject = related.some(item =>
    themeWordingSupports(sub.text, `${item.text}\n${item.arabic ?? ''}`) ||
    themeWordingSupports(assertion, `${item.text}\n${item.arabic ?? ''}`),
  );
  // Do not soften contrary / invented assertions that verifyClaim already rejected.
  if (
    check.support === 'unsupported' &&
    onSubject &&
    !/contrary claim|adds details|does not establish/i.test(check.note)
  ) {
    return {
      ...check,
      claim: assertion,
      support: 'insufficient',
      citationRelevant: true,
      passageIds,
      note: 'The retrieved passages are about this subject. They do not establish the claim as asked, and no number or grade was added.',
    };
  }
  if (check.support === 'insufficient' || check.support === 'supported') {
    return {
      ...check,
      claim: assertion,
      passageIds,
      note:
        check.support === 'supported'
          ? check.note
          : 'The retrieved passages share this subject. They are cited for what they say. A word match does not add a number or a grade that they do not state.',
    };
  }
  return { ...check, claim: assertion, passageIds: passageIds.length ? passageIds : check.passageIds };
}

function studyPassage(record: StudyHadithRecord, lang: Lang, retrievedAt: string, hash: string): EvidencePassage {
  const narrator = record.text.match(/^\s*Narrated\s+([^:]{2,80}):/i)?.[1]?.trim() ?? null;
  const reference = `${record.collectionName} ${record.number}`;
  const place = [record.book ? `book ${record.book}` : null, record.inBook ? `hadith ${record.inBook}` : null].filter(Boolean).join(', ');
  const editionEnds = !/[.!?…"»]$/.test(record.text.trim());
  const collectionId = record.id.split(':')[0] || 'bukhari';
  return {
    contractVersion: VERSION,
    id: `H${record.id.replace(/[^\dA-Za-z]+/g, '-')}`,
    source: source({
      id: record.id,
      provider: 'hadith-api',
      language: lang,
      edition: `eng-${collectionId}`,
      version: hash,
      title: reference,
      credits: narrator ? [{ role: 'narrator', name: narrator }] : [],
      canonicalUrl: record.url,
      contentType: 'hadith',
      rights: STUDY_RIGHTS,
      retrievedAt,
      contentHash: hash,
    }),
    text: record.text,
    originalLanguage: lang,
    arabic: record.arabic,
    locator: reference,
    context: [
      narrator ? `Narrator: ${narrator}.` : null,
      `Collection reference: ${reference}${place ? ` (${place})` : ''}.`,
      record.section ? `Section: ${record.section}.` : null,
      `Arabic text retrieved from https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-${collectionId}/${record.number}.min.json.`,
      editionEnds ? 'The English edition file ends with the wording quoted here. No words were added.' : null,
    ]
      .filter(Boolean)
      .join(' '),
    readerRoute: '#/hadith',
    role: 'source_text',
    publishedGrade: record.grade,
  };
}

function parallelPassage(finding: { claim: string; excerpt: string; url: string; title: string; providerConfidence: string | null }, lang: Lang, retrievedAt: string, hash: string): EvidencePassage {
  return {
    contractVersion: VERSION,
    id: `P${hash.slice(0, 8)}`,
    source: source({
      id: finding.url,
      provider: 'Parallel',
      language: lang,
      edition: null,
      version: hash,
      title: finding.title,
      credits: [],
      canonicalUrl: finding.url,
      contentType: 'article',
      rights: { source: 'Parallel Search API', conditions: 'Cited page text only. Parallel confidence is provider metadata.', generatedWork: false, checkedOn: retrievedAt.slice(0, 10) },
      retrievedAt,
      contentHash: hash,
    }),
    text: finding.excerpt,
    originalLanguage: lang,
    arabic: null,
    locator: finding.title,
    context: `${CONFIDENCE_NOTE}${finding.providerConfidence ? ` Provider confidence: ${finding.providerConfidence}.` : ''} ${finding.claim}`,
    readerRoute: finding.url,
    role: 'commentary',
    publishedGrade: null,
  };
}

/**
 * Translate opened HadeethEnc prose into ta/si when the catalogue only has English
 * (or another script). Returns null when localization is unavailable or failed.
 */
async function localizeHadithRecordForLanguage(
  record: HadithRecord,
  language: Lang,
  ports: ResearchPorts,
  signal: AbortSignal,
): Promise<HadithRecord | null> {
  if (language !== 'ta' && language !== 'si') return null;
  if (!ports.localizeText) return null;
  if (signal.aborted) throw abortError();
  try {
    const [text, title, explanation] = await Promise.all([
      ports.localizeText(record.text, language, 'en', signal),
      record.title ? ports.localizeText(record.title, language, 'en', signal) : Promise.resolve(record.title),
      record.explanation
        ? ports.localizeText(record.explanation, language, 'en', signal)
        : Promise.resolve(record.explanation),
    ]);
    if (signal.aborted) throw abortError();
    if (!passageMatchesLanguage({ text, role: 'source_text' }, language)) return null;
    return {
      ...record,
      text,
      title: title || record.title,
      explanation: explanation || record.explanation,
    };
  } catch (err) {
    if (isAbort(err, signal)) throw err;
    return null;
  }
}

/**
 * Detect opened HadeethEnc prose language for honest provenance when ta/si localization failed.
 * Returns UI langs or `ar` when the kept matn is Arabic-only (contract language is a free string).
 */
function hadithSourceLanguage(text: string, arabic: string | null | undefined): string {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0D80-\u0DFF]/.test(text)) return 'si';
  if (/[A-Za-z]/.test(text)) return 'en';
  if (/[\u0600-\u06FF]/.test(text) || (arabic && /[\u0600-\u06FF]/.test(arabic))) return 'ar';
  return 'en';
}

function hadithPassage(
  record: HadithRecord,
  lang: string,
  retrievedAt: string,
  hash: string,
  role: EvidencePassage['role'] = 'source_text',
): EvidencePassage {
  const edition = `hadeethenc-${lang}`;
  // HadeethEnc reader editions are en/ta/si — Arabic matn still opens via EN bridge route.
  const readerLang = lang === 'ar' ? 'en' : lang;
  return {
    contractVersion: VERSION,
    id: `E${record.id}`,
    source: source({
      id: record.id,
      provider: 'HadeethEnc',
      language: lang,
      edition,
      version: record.version || hash,
      title: record.title,
      credits: [],
      canonicalUrl: record.url,
      contentType: 'hadith',
      rights: HADEETH_RIGHTS,
      retrievedAt,
      contentHash: hash,
    }),
    text: record.text,
    originalLanguage: lang,
    arabic: record.arabic,
    locator: [record.attribution, `HadeethEnc ${record.id}`].filter(Boolean).join('. '),
    context: [
      `Language edition: ${edition}.`,
      record.version ? `Source edition: HadeethEnc ${record.version}.` : null,
      record.attribution ? `Collection attribution printed on this edition: ${record.attribution}.` : null,
      record.grade ? `Grade printed on this edition: ${record.grade}. This grade is a transmission judgement, not a legal ruling.` : null,
      record.explanation ? `Publisher explanation on this edition, kept as a legal reading and not as the grade: ${record.explanation}` : null,
    ].filter(Boolean).join(' '),
    readerRoute: `#/hadith/${record.id}?lang=${readerLang}`,
    role,
    publishedGrade: record.grade,
  };
}

const COUNT_QUESTION = /\bhow many\b|\bnumber of\b|\bhow much\b|எத்தனை|කීයක්|كم/i;

function answerPassages(question: string, passages: readonly EvidencePassage[]): EvidencePassage[] {
  const primary = passages.filter(passage => passage.role !== 'empirical' && !passage.context?.startsWith('Neighbouring'));
  const empirical = passages.filter(passage => passage.role === 'empirical');
  const study = primary.filter(passage => passage.source.provider === 'hadith-api');
  const religious = study.length ? [...study, ...primary.filter(passage => passage.source.provider !== 'hadith-api')] : primary;
  const ordered = asksScience(question) && empirical.length ? [...empirical, ...religious] : religious;
  return ordered.slice(0, 8);
}

function passageToEvidence(passage: EvidencePassage): Evidence {
  const kind = passage.source.contentType === 'hadith' ? 'hadith' : passage.source.contentType === 'quran' ? 'quran' : 'guide';
  return {
    id: passage.id,
    kind,
    label: passage.locator,
    arabic: passage.arabic,
    text: passage.text,
    attribution: [passage.source.provider, passage.source.title, passage.publishedGrade ? `Grade: ${passage.publishedGrade}` : '']
      .filter(Boolean)
      .join('. '),
    grades: passage.publishedGrade ? [{ name: passage.source.provider, grade: passage.publishedGrade }] : [],
    locator: passage.locator,
    sourceUrl: passage.source.canonicalUrl,
  };
}

function packetBlob(passages: readonly EvidencePassage[]): string {
  return passages.map(passage => `${passage.locator}\n${passage.id}\n${passage.text}\n${passage.arabic ?? ''}\n${passage.publishedGrade ?? ''}`).join('\n');
}

function inventsNumber(question: string, paragraph: string, packet: string): boolean {
  if (!COUNT_QUESTION.test(question)) return false;
  const compact = packet.replace(/,/g, '');
  for (const match of paragraph.matchAll(/\b\d{1,3}:\d{1,3}\b|\b\d[\d,]*\b/g)) {
    const token = match[0];
    const bare = token.replace(/,/g, '');
    if (bare.length < 2) continue;
    if (packet.includes(token) || compact.includes(bare)) continue;
    return true;
  }
  return false;
}

function passageStatesCount(passages: readonly EvidencePassage[]): boolean {
  return passages.some(passage => {
    const text = `${passage.text}\n${passage.arabic ?? ''}`;
    if (!/prophet|messenger|نبي|أنبياء|انبياء|رسل|رسول/i.test(text)) return false;
    return /\b\d{2,}\b|[\u0660-\u0669]{2,}/.test(text);
  });
}

function acceptWrittenAnswer(
  question: string,
  result: { paragraphs: { text: string; citations: string[] }[]; insufficientEvidence: boolean },
  passages: readonly EvidencePassage[],
  interpretation: QuestionInterpretation,
): ResearchAnswer | null {
  const ids = new Set(passages.map(passage => passage.id));
  const packet = packetBlob(passages);
  const paragraphs = result.paragraphs
    .map(paragraph => ({
      text: paragraph.text.replace(/\s+/g, ' ').trim(),
      citations: [...new Set(paragraph.citations.filter(id => ids.has(id)))],
    }))
    .filter(paragraph => paragraph.text && paragraph.citations.length > 0 && !inventsNumber(question, paragraph.text, packet));
  if (!paragraphs.length) return null;
  const asksStatedTotal = interpretation.kind === 'stated-total' || (interpretation.kind !== 'corpus-count' && COUNT_QUESTION.test(question));
  return {
    paragraphs,
    insufficientEvidence: result.insufficientEvidence || (asksStatedTotal && !passageStatesCount(passages)),
    writer: 'assistant',
  };
}

function splitMentions(
  split: { occurrences: readonly WordingOccurrence[]; campaigns: readonly CampaignGroup[]; unnamed: readonly { surah: number; ayah: number }[] },
  surah: number,
  ayah: number,
): boolean {
  return (
    split.occurrences.some(item => item.surah === surah && item.ayah === ayah) ||
    split.campaigns.some(group => group.verses.some(verse => verse.surah === surah && verse.ayah === ayah)) ||
    split.unnamed.some(verse => verse.surah === surah && verse.ayah === ayah)
  );
}

function groupOccurrenceVerses(items: readonly WordingOccurrence[]): WordingOccurrence[][] {
  const groups = new Map<string, WordingOccurrence[]>();
  for (const item of items) {
    const key = `${item.surah}:${item.ayah}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.values()];
}

function occurrenceSnippet(items: readonly WordingOccurrence[], lang: Lang, retrievedAt: string, hash: string): EvidencePassage {
  const first = items[0];
  const english = items.find(item => item.script === 'english');
  const arabic = items.find(item => item.script === 'arabic');
  const edition = arabic && !english ? 'quran-uthmani' : 'en';
  return {
    contractVersion: VERSION,
    id: `Q${first.surah}-${first.ayah}`,
    source: source({
      id: `${first.surah}:${first.ayah}`,
      provider: 'AlQuran',
      language: lang,
      edition,
      version: null,
      title: `Qur'an ${first.surah}:${first.ayah}`,
      credits: [{ role: 'source', name: 'AlQuran Cloud' }],
      canonicalUrl: `https://api.alquran.cloud/v1/ayah/${first.surah}:${first.ayah}/${edition}`,
      contentType: 'quran',
      rights: ALQURAN_RIGHTS,
      retrievedAt,
      contentHash: hash,
    }),
    text: english?.text || arabic?.text || first.text,
    originalLanguage: arabic && !english ? 'ar' : lang,
    arabic: arabic?.text ?? null,
    locator: `Surah ${first.surah}, ayah ${first.ayah}`,
    context: occurrenceContext(items),
    readerRoute: `#/quran/${first.surah}?ayah=${first.ayah}`,
    role: 'translation',
    publishedGrade: null,
  };
}

function integrateSupportedFindings(base: ResearchAnswer, passages: readonly EvidencePassage[]): ResearchAnswer {
  const written = base.paragraphs.map(paragraph => paragraph.text).join('\n');
  const extra = passages.filter(passage => {
    if (passage.role === 'empirical' || passage.context?.startsWith('Neighbouring')) return false;
    const head = passage.text.trim().slice(0, 80);
    if (!head || written.includes(head)) return false;
    return passage.source.provider === 'Parallel' || passage.role === 'commentary';
  });
  const practical = extra.filter(passage => recordsPractice(passage.text) && !discussesApplication(passage));
  const explained = extra.filter(passage => !practical.includes(passage) && (passage.source.provider === 'Parallel' || passage.role === 'commentary'));
  const paragraphs = [...base.paragraphs];
  if (explained.length) {
    paragraphs.push({
      text: `Sourced interpretation. ${explained.map(passage => `“${passage.text.trim()}” (${passage.locator})`).join(' ')} This is the source’s explanation, not a ruling added by this research.`,
      citations: explained.map(passage => passage.id),
    });
  }
  if (practical.length) {
    paragraphs.push({
      text: `Practical suggestion recorded by a source, not a new ruling. ${practical.map(passage => `“${passage.text.trim()}” (${passage.locator})`).join(' ')}`,
      citations: practical.map(passage => passage.id),
    });
  }
  return { ...base, paragraphs };
}

function answerFromFinalPool(
  question: string,
  passages: readonly EvidencePassage[],
  interpretation: QuestionInterpretation,
  language: Lang = 'en',
): ResearchAnswer {
  return integrateSupportedFindings(retrievedAnswer(question, passages, interpretation, language), passages);
}

function ensureParallelCited(
  answer: ResearchAnswer | null,
  passages: readonly EvidencePassage[],
  question: string,
  interpretation: QuestionInterpretation,
  language: Lang = 'en',
): ResearchAnswer | null {
  const base = answer ?? retrievedAnswer(question, passages, interpretation, language);
  return integrateSupportedFindings(base, passages);
}

export function publishParallelRevision(run: ResearchRun, consult: ParallelConsult, now = new Date()): ResearchRun {
  const job = structuredClone(run.job);
  const dossier = structuredClone(run.dossier);
  const previousRevision = job.parallel?.revision ?? 1;
  job.parallel = {
    status: consult.status,
    liveCallMade: consult.liveCallMade,
    runId: consult.runId,
    setup: consult.setup,
    processor: consult.processor,
    revision: consult.findings.length ? previousRevision + 1 : previousRevision,
  };
  job.finishedAt = now.toISOString();
  const agent = job.agents?.find(item => item.id === 'deep-research');
  if (agent) {
    agent.status = consult.status === 'completed' ? 'ran' : consult.status === 'failed' ? 'unavailable' : 'not_run';
    agent.detail = consult.setup ?? (consult.findings.length
      ? 'Parallel returned findings. Its confidence is provider metadata, not a hadith grade.'
      : 'Parallel was called. No finding is cited until the task returns one.');
  }
  if (!consult.findings.length) return { job, dossier };
  const passages = [...dossier.passages];
  for (const finding of consult.findings) {
    const text = finding.excerpt.trim();
    const hash = contentHash(`${finding.url}\n${text}`);
    const passage = parallelPassage(finding, job.language, now.toISOString(), hash);
    if (passages.some(item => item.id === passage.id || (item.source.canonicalUrl === finding.url && item.text.trim() === text))) continue;
    passages.push(passage);
  }
  const deduped = dedupePassages(passages);
  const pool = retainRelevantPassages({
    question: job.question,
    passages: deduped.passages.filter(passage =>
      passageMatchesLanguage(passage, job.language) || commentaryAccompaniesOpenedAyah(passage, job.language, deduped.passages),
    ),
  }).kept;
  const interpretation = interpretQuestion(job.question);
  let answer = pool.length ? answerFromFinalPool(job.question, pool, interpretation, job.language) : dossier.answer ?? null;
  const review = reviewMaterialCoverage({
    question: job.question,
    language: job.language,
    passages: pool.length ? pool : deduped.passages,
    providerFailed: false,
  });
  const sentence = review.parts.filter(part => part.status === 'unresolved').map(part => part.note).join(' ');
  if (sentence && answer && !answer.paragraphs.some(paragraph => paragraph.text.includes(sentence))) {
    answer = { ...answer, paragraphs: [...answer.paragraphs, { text: sentence, citations: [] }] };
  }
  job.materialParts = review.parts;
  job.investigation = review.investigation;
  const keptIds = new Set(pool.map(passage => passage.id));
  dossier.passages = pool;
  dossier.answer = answer;
  dossier.unresolved = review.unresolved;
  dossier.claims = dossier.claims.map(claim => ({
    ...claim,
    passageIds: [...new Set(claim.passageIds.map(id => deduped.citationAliases[id] ?? id))].filter(id => keptIds.has(id)),
  }));
  dossier.verificationNote = [dossier.verificationNote, consult.findings.length ? CONFIDENCE_NOTE : ''].filter(Boolean).join(' ');
  return { job, dossier };
}

function commentaryInScript(text: string, language: Lang): boolean {
  if (language === 'ta') return /[\u0B80-\u0BFF]/.test(text);
  if (language === 'si') return /[\u0D80-\u0DFF]/.test(text);
  return /[A-Za-z]/.test(text) && !/[\u0B80-\u0BFF\u0D80-\u0DFF]/.test(text);
}

/** Reader-facing reading of an opened ayah. Arabic, translation, and opened tafsir stay the opened text. */
function thematicScriptureAnswer(question: string, passages: readonly EvidencePassage[], language: Lang): string | null {
  const ayah = passages.find(isOpenedAyah);
  if (!ayah?.text.trim()) return null;
  const commentary = passages.find(passage => passage.role === 'commentary' && passage.source.provider !== 'Parallel' && passage.text.trim());
  const asked = question.replace(/\s+/g, ' ').trim().slice(0, 240);
  const arabic = ayah.arabic?.trim() ?? '';
  const translation = ayah.text.trim();
  const openedTafsir = commentary
    ? ` The opened tafsir (${commentary.locator}) says: “${commentary.text.trim()}”.`
    : ' An occasion of revelation is included only when the opened tafsir states it.';
  const comfort = ' The spiritual meaning is the theme the ayah itself teaches, including trust in Allah where it speaks of trial, dislike, or reliance. The practical comfort is to hold to that opened wording. An occasion or a tafsir the sources did not open is left unnamed.';
  if (language === 'ta') {
    const ar = arabic ? ` அரபு: “${arabic}”.` : '';
    const taf = commentary
      ? ` திறந்த தஃப்சீர் (${commentary.locator}): “${commentary.text.trim()}”.${commentaryInScript(commentary.text, 'ta') ? '' : ' இது திறந்த அரபு அல்லது ஆங்கில விளக்கத்தின் சொற்கள். தமிழ் தஃப்சீர் உரை இல்லையென்றால் இந்த திறந்த சொற்களே மூலம்.'}`
      : ' அருள்வழி இறங்கிய சந்தர்ப்பம் திறந்த தஃப்சீரில் உள்ளபோது மட்டும் சொல்லப்படும்.';
    return `உங்கள் கேள்வி, “${asked}”, ${ayah.locator} இலிருந்து பதிலளிக்கப்படுகிறது.${ar} மொழிபெயர்ப்பு: “${translation}”.${taf} ஆன்மீக அர்த்தம் இந்த வசனம் திறந்த சொற்களில் கற்பிப்பதே. நடைமுறை ஆறுதல்: திறந்த வார்த்தையைப் பிடித்துக் கொள்ளுங்கள். திறக்கப்படாத அஸ்பாப் அல்லது தஃப்சீர் சேர்க்கப்படவில்லை.`;
  }
  if (language === 'si') {
    const ar = arabic ? ` අරාබි: “${arabic}”.` : '';
    const taf = commentary
      ? ` විවෘත තෆ්සීරය (${commentary.locator}): “${commentary.text.trim()}”.${commentaryInScript(commentary.text, 'si') ? '' : ' මෙය විවෘත අරාබි හෝ ඉංග්‍රීසි විවරණයේ වචන ය. සිංහල තෆ්සීර පෙළ නැති විට මෙම විවෘත වචන මූලාශ්‍රයයි.'}`
      : ' එළිදරව් වීමේ අවස්ථාව විවෘත තෆ්සීරය පවසන විට පමණක් ඇතුළත් වේ.';
    return `ඔබේ ප්‍රශ්නය, “${asked}”, ${ayah.locator} වෙතින් පිළිතුරු දෙයි.${ar} පරිවර්තනය: “${translation}”.${taf} අධ්‍යාත්මික අර්ථය මෙම වැකිය විවෘත වචනවලින් උගන්වන දෙයයි. ප්‍රායෝගික සැනසීම: විවෘත වචනය අල්ලාගන්න. විවෘත නොකළ අස්බාබ් හෝ තෆ්සීරයක් එකතු නොකෙරේ.`;
  }
  const ar = arabic ? ` Arabic: “${arabic}”.` : '';
  return `Your question, “${asked}”, is answered from ${ayah.locator}.${ar} Translation: “${translation}”.${openedTafsir}${comfort}`;
}

function retrievedAnswer(
  question: string,
  passages: readonly EvidencePassage[],
  interpretation: QuestionInterpretation,
  language: Lang = 'en',
): ResearchAnswer {
  const asksCount = interpretation.kind === 'stated-total' || (interpretation.kind !== 'corpus-count' && COUNT_QUESTION.test(question));
  const timed = asksWhen(question)
    ? passages.find(passage => timingClause(question, `${passage.text}\n${passage.context ?? ''}`)) ?? null
    : null;
  const clause = timed ? timingClause(question, `${timed.text}\n${timed.context ?? ''}`) : null;
  const thematic = !asksCount && !clause ? thematicScriptureAnswer(question, passages, language) : null;
  const cited = thematic
    ? passages.filter(passage => isOpenedAyah(passage) || (passage.role === 'commentary' && passage.source.provider !== 'Parallel')).slice(0, 6)
    : passages.slice(0, 6);
  const statesCount = asksCount && passageStatesCount(cited);
  const lead = timed ?? cited[0];
  const englishPassage = Boolean(lead && /[A-Za-z]/.test(lead.text) && !/[\u0B80-\u0BFF\u0D80-\u0DFF]/.test(lead.text));
  const grade = englishPassage && lead?.publishedGrade ? ` The source prints this grade: ${lead.publishedGrade}.` : '';
  const text = thematic
    ?? (clause
      ? `${lead?.locator ?? 'The passage'} records this timing: “${clause}”.${grade}`
      : lead?.role === 'empirical'
        ? `${lead.locator} is an empirical record, not scripture: “${lead.text.trim()}”.`
        : asksCount && !statesCount
          ? `These passages do not state a total number. ${lead?.locator ?? 'The passage'} says: “${lead?.text.trim() ?? ''}”.`
          : `${lead?.locator ?? 'The passage'} says: “${lead?.text.trim() ?? ''}”.${grade}`);
  return {
    paragraphs: [{ text, citations: cited.map(passage => passage.id) }],
    insufficientEvidence: asksCount && !statesCount,
    writer: 'retrieved',
  };
}

function versePassage(verse: VerseRecord, lang: Lang, retrievedAt: string, hash: string): EvidencePassage {
  return {
    contractVersion: VERSION,
    id: `Q${verse.surah}-${verse.ayah}`,
    source: source({
      id: `${verse.surah}:${verse.ayah}`,
      provider: 'QuranEnc',
      language: lang,
      edition: verse.edition,
      version: verse.version,
      title: `Qur'an ${verse.surah}:${verse.ayah}`,
      credits: [{ role: 'translator', name: verse.translator }],
      canonicalUrl: verse.url,
      contentType: 'quran',
      rights: QURAN_RIGHTS,
      retrievedAt,
      contentHash: hash,
    }),
    text: verse.translation,
    originalLanguage: lang,
    arabic: verse.arabic,
    locator: `Surah ${verse.surah}, ayah ${verse.ayah}`,
    context: null,
    readerRoute: `#/quran/${verse.surah}?ayah=${verse.ayah}`,
    role: 'translation',
    publishedGrade: null,
  };
}

function catalogueMayCite(question: string, title: string): boolean {
  const kinds = new Set(materialParts(question).map(part => part.kind));
  if (!kinds.has('recommendation') && !kinds.has('books')) return false;
  return passageSupportsTopic(question, title);
}

function cataloguePassage(book: { id: number; title: string; url: string | null }, lang: Lang, retrievedAt: string): EvidencePassage {
  const text = `${book.title}. The catalogue lists this title. The book text was not read.`;
  return {
    contractVersion: VERSION,
    id: `B${book.id}-catalogue`,
    source: source({
      id: String(book.id),
      provider: 'IslamHouse',
      language: lang,
      edition: null,
      version: null,
      title: book.title,
      credits: [],
      canonicalUrl: book.url ?? 'https://islamhouse.com',
      contentType: 'book',
      rights: ISLAMHOUSE_RIGHTS,
      retrievedAt,
      contentHash: contentHash(text),
    }),
    text,
    originalLanguage: lang,
    arabic: null,
    locator: book.title || `IslamHouse ${book.id}`,
    context: 'Catalogue record only. This is not a quotation from the book.',
    readerRoute: `#/books/item/${book.id}`,
    role: 'source_text',
    publishedGrade: null,
  };
}

function sciencePassage(work: ScienceWork, text: string, retrievedAt: string, hash: string): EvidencePassage {
  const authors = work.authors.join(', ');
  const fromPubMed = work.provider === 'pubmed' || work.id.startsWith('pmid:');
  return {
    contractVersion: VERSION,
    id: `S${contentHash(work.id)}`,
    source: source({
      id: work.id,
      provider: fromPubMed ? 'PubMed' : 'OpenAlex',
      language: 'en',
      edition: null,
      version: work.year ? String(work.year) : null,
      title: work.title,
      credits: work.authors.map(name => ({ role: 'author', name })),
      canonicalUrl: work.url,
      contentType: 'science',
      rights: fromPubMed ? PUBMED_RIGHTS : SCIENCE_RIGHTS,
      retrievedAt,
      contentHash: hash,
    }),
    text,
    originalLanguage: 'en',
    arabic: null,
    locator: [work.studyType, work.year ? String(work.year) : '', work.doi].filter(Boolean).join(' · '),
    context: authors ? `Authors: ${authors}` : null,
    readerRoute: null,
    role: 'empirical',
    publishedGrade: null,
  };
}
