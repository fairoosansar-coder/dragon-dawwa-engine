import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ResearchJobResponse, ResearchScope } from '../shared/contracts/v1.ts';
import { buildReportModel, renderReportHtml } from '../shared/research/report.ts';
import { ContentText } from '../components/ContentText.tsx';
import { materialPartLabel } from '../shared/research/materialCoverage.ts';
import { researchOutcome } from '../shared/research/outcomes.ts';
import { toLang, type Lang } from '../shared/sources.ts';
import { trackEvent } from '../client/lib/analytics.ts';
import { fetchWithNetworkRetry, postJson, useRemote } from '../lib/api.ts';
import {
  beginResearch,
  noticeText,
  readResearchHistory,
  rememberResearch,
  researchDeskHref,
  researchHref,
  researchRoot,
  type StoredResearch,
} from '../lib/researchDesk.ts';
import type { ResearchDeskName } from '../lib/route.ts';
import { PodcastHostChip } from '../components/PodcastHostChip.tsx';
import { IlluminatedFolioCard } from '../components/research/IlluminatedFolioCard.tsx';
import { RecentSevenAgentDossiers } from '../components/research/RecentSevenAgentDossiers.tsx';
import { SevenAgentCountdownCard } from '../components/research/SevenAgentCountdownCard.tsx';
import { SevenAgentResearchBoard } from '../components/research/SevenAgentResearchBoard.tsx';
import { ResearchActionRow, ResearchFrame } from '../engine/ResearchFrame.tsx';
import { SAMPLE_HADITHS } from '../engine/data/sampleHadiths.ts';
import { useDossier } from '../engine/DossierContext.tsx';
import type { SavedResearchRecord } from '../engine/utils/savedResearch.ts';
import { researchQuestionsAlign } from '../shared/modernWorldBenchmarks.ts';
import {
  isSourcesOnlyOrUnavailable,
  scholarlyMatrixReady,
  type SevenAgentResearchDossier,
} from '../shared/sevenAgentTypes.ts';
import type { ArchiveSession } from '../shared/research/archiveSession.ts';
import { getArchiveSession, getPlatformResearch } from '../lib/archiveApi.ts';
import { stopLeftoverBayanPlayback } from '../components/research/UnifiedStudioPack.tsx';
import { DomainResearchForm } from './DomainResearchForm.tsx';
import { questionsToResearch, separateQuestions } from '../shared/research/questions.ts';
import { useApp } from '../lib/store.tsx';
import { profileFontClass, wallFontClass } from '../lib/typography.ts';
import { Button, ErrorNote, Loading, Notice } from '../components/ui.tsx';
import { FullReport } from './FullReport.tsx';
import {
  ComparativeResearchPanel,
  type ComparativePanelResult,
} from '../components/research/ComparativeResearchPanel.tsx';
import {
  suggestTraditionsFromQuestion,
  type FaithTradition,
  type ResearchMode,
} from '../shared/research/comparative.ts';
import {
  SEVEN_AGENT_ASYNC_MAX_POLLS,
  SEVEN_AGENT_ASYNC_POLL_MS,
  SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS,
  SEVEN_AGENT_ASYNC_TERMINAL,
  type SevenAgentAsyncStage,
} from '../shared/research/sevenAgentAsync.ts';

const DossierWorkbench = lazy(() => import('../engine/DossierWorkbench.tsx'));

/** Keep isnad on one line so questionsToResearch / separateQuestions do not split it. */
function withInlineIsnad(question: string, isnad: string): string {
  const asked = question.trim();
  const notes = isnad.trim();
  if (!asked) return notes;
  if (!notes) return asked;
  if (asked.toLowerCase().includes(notes.toLowerCase())) return asked;
  return `${asked} [Isnad: ${notes}]`;
}

function evidenceBlob(row: object): string {
  const r = row as Record<string, unknown>;
  return [
    r.provider,
    r.collection,
    r.sunnahCollection,
    r.locator,
    r.work,
    r.edition,
    r.canonicalUrl,
    r.url,
    r.source,
    r.tradition,
  ]
    .map(v => (v == null ? '' : String(v)))
    .join(' ');
}

/** Count PubMed / Turath hits from Islamic passages or comparative evidence rows. */
function countSourceHits(
  rows: readonly object[] | null | undefined,
  kind: 'pubmed' | 'turath',
): number {
  if (!rows?.length) return 0;
  const needle =
    kind === 'pubmed'
      ? /pubmed|pmid[:\s-]?\d+/i
      : /turath(\.io)?|turāth|turath\.io/i;
  return rows.filter(row => needle.test(evidenceBlob(row))).length;
}

/** Session-scoped dedupe so remount/reload of the same research job does not inflate completions. */
const dossierCompletedKeys = new Set<string>();

function markDossierCompletedOnce(key: string): boolean {
  if (!key || dossierCompletedKeys.has(key)) return false;
  dossierCompletedKeys.add(key);
  return true;
}

function clearDossierCompletedKey(key: string): void {
  if (key) dossierCompletedKeys.delete(key);
}

function deskFrameCopy(
  desk: ResearchDeskName,
  t: { researchDeskTitle: string; researchDeskSubtitle: string; hadithDeskSubtitle: string },
): { title: string; arabic: string; subtitle: string } {
  const sharedAsk = {
    en: 'Ask in your own words. A photo, a file, or the microphone can fill the box.',
    // Localized frames for knowledge/hadith desks; other desks keep concise EN ask copy unless UI lang supplies desk titles.
  };
  const frames: Record<ResearchDeskName, { title: string; arabic: string; subtitle: string }> = {
    quran: {
      title: 'Explore a verse, understand its reading',
      arabic: 'القرآن',
      subtitle: sharedAsk.en,
    },
    knowledge: {
      title: t.researchDeskTitle,
      arabic: 'طلب العلم فريضة',
      subtitle: t.researchDeskSubtitle,
    },
    hadith: {
      title: t.researchDeskTitle,
      arabic: 'طلب العلم فريضة',
      subtitle: t.hadithDeskSubtitle,
    },
    books: {
      title: 'Explore a book, understand its sources',
      arabic: 'الكتاب',
      subtitle: sharedAsk.en,
    },
    fiqh: {
      title: 'Explore a practice, understand its sources',
      arabic: 'الفقه',
      subtitle: 'Ask in your own words. The sources are read, and the answer stays with those sources.',
    },
    seerah: {
      title: 'Explore an event in the life of the Prophet',
      arabic: 'السيرة',
      subtitle: sharedAsk.en,
    },
  };
  return frames[desk];
}

export function ResearchDesk({ entry, desk = entry, params }: { entry: ResearchScope; desk?: ResearchDeskName; params: URLSearchParams }) {
  const { t, lang, setLang } = useApp();
  const dossierWorkbench = useDossier();
  const paramLang = params.get('lang');
  const bookParam = params.get('book') ?? '';
  const bookId = Number(bookParam);
  const selectedBook = Number.isInteger(bookId) && bookId > 0 ? bookId : null;
  const [question, setQuestion] = useState(params.get('q') ?? '');
  /** Device-saved Hadith workbench report restored into the unified desk. */
  const [restoredWorkbench, setRestoredWorkbench] = useState<SavedResearchRecord | null>(null);
  /** One-shot guard so legacy page-query seeds do not rewrite the box after the seeker clears it. */
  const pageQuerySeededRef = useRef(false);

  function dismissRestoredWorkbench() {
    if (!restoredWorkbench) return;
    setRestoredWorkbench(null);
    dossierWorkbench.clear();
  }
  const askedParam = params.get('q');
  const jobParam = params.get('job');
  const [jobId, setJobId] = useState<string | null>(jobParam);
  const [notice, setNotice] = useState<string | null>(null);
  const [clarify, setClarify] = useState(false);
  const [clarified, setClarified] = useState(params.get('clarified') === '1');
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<StoredResearch[]>([]);
  const [chapters, setChapters] = useState<{ id: string; scope: ResearchScope; question: string; forwarded?: boolean }[]>([]);
  const [roundtableOpen, setRoundtableOpen] = useState(() => params.get('roundtable') === '1');
  const reportIdParam = params.get('reportId');
  const archiveIdParam = params.get('archiveId');
  const platformAuditView = params.get('audit') === '1';
  /**
   * Sticky in-flight lock. Seed true when the route already names a run so the first paint
   * after Hub→research navigation / reload is countdown, not idle studio chrome.
   */
  const [researchInFlight, setResearchInFlight] = useState(
    () => Boolean(jobParam || reportIdParam || askedParam?.trim()),
  );
  /** Hydrated Saved Archive / Platform Audit session (dossier + Card A/B masters). */
  const [hydratedArchive, setHydratedArchive] = useState<ArchiveSession | null>(null);
  /** Re-clicking the current archiveId still needs a fetch after we drop leftover masters. */
  const [archiveHydrateGen, setArchiveHydrateGen] = useState(0);
  /** True from Ask click until route/remotes take over the new run. */
  const [askPending, setAskPending] = useState(false);
  /** Question for the Ask in flight — invalidates a prior board until the new run matches. */
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  /** Route fingerprint at Ask click — hash takeover must wait for a *new* job/q/reportId. */
  const askStartedRouteRef = useRef<string | null>(null);
  const researchRouteKey = (job: string | null, q: string | null, reportId: string | null) =>
    `${job ?? ''}|${q?.trim() ?? ''}|${reportId ?? ''}`;
  const [instantDossier, setInstantDossier] = useState<SevenAgentResearchDossier | null>(null);
  const [comparativeEnabled, setComparativeEnabled] = useState(false);
  const [researchMode, setResearchMode] = useState<ResearchMode>('islamic');
  const [comparativeTraditions, setComparativeTraditions] = useState<FaithTradition[]>(['islam']);
  const [traditionsTouched, setTraditionsTouched] = useState(false);
  const [comparativeBusy, setComparativeBusy] = useState(false);
  /** In-flight comparative question for countdown chrome — never feeds Islamic seven-agents. */
  const [comparativePendingQuestion, setComparativePendingQuestion] = useState<string | null>(null);
  const [comparativeError, setComparativeError] = useState<string | null>(null);
  const [comparativeResult, setComparativeResult] = useState<ComparativePanelResult | null>(null);
  /** Bumped to ignore late comparative responses after dossier select / mode leave / newer submit. */
  const comparativeSubmitGenerationRef = useRef(0);
  const comparativeAbortRef = useRef<AbortController | null>(null);
  /** Bumped to ignore late Islamic Deep Research async polls after newer Ask / retry. */
  const sevenAgentAsyncGenerationRef = useRef(0);
  const sevenAgentAsyncAbortRef = useRef<AbortController | null>(null);
  /** Latest known async synthesis job id (sync) — Cancel can abort even before React state commits. */
  const sevenAgentAsyncJobIdRef = useRef<string | null>(null);
  /** Bumped to ignore late beginResearch continuations after Cancel. */
  const askSubmitGenerationRef = useRef(0);
  const [sevenAgentAsyncBusy, setSevenAgentAsyncBusy] = useState(false);
  const [sevenAgentAsyncStage, setSevenAgentAsyncStage] = useState<SevenAgentAsyncStage | null>(null);
  const [sevenAgentAsyncJobId, setSevenAgentAsyncJobId] = useState<string | null>(null);
  /** Bumped to (re)start question-based async 7-agent synthesis (Ask / retry / evidence hydrate). */
  const [sevenAgentAsyncStartToken, setSevenAgentAsyncStartToken] = useState(0);
  const sevenAgentAsyncStartKeyRef = useRef<string | null>(null);
  /** Blocks sticky in-flight re-arm while Cancel clears the route + server jobs. */
  const cancelGuardRef = useRef(false);
  const [cancelPending, setCancelPending] = useState(false);
  /** Wall-clock stamps for research_dossier_completed latency_ms (Islamic / comparative). */
  const islamicResearchStartedAtRef = useRef<number | null>(null);
  const comparativeResearchStartedAtRef = useRef<number | null>(null);
  // Comparative mode must not poll leftover Islamic research jobs from a stale ?job= URL.
  const remote = useRemote<ResearchJobResponse>(
    researchMode === 'comparative' ? null : jobId ? `/api/research/jobs/${jobId}` : null,
  );

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/config')
      .then(res => res.json())
      .then((body: { comparativeResearch?: boolean }) => {
        if (!cancelled) setComparativeEnabled(body.comparativeResearch === true);
      })
      .catch(() => {
        if (!cancelled) setComparativeEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const roundtableParam = params.get('roundtable') === '1';
  // Prefer hash lang for fetches so dossier reopen does not start a wrong-lang live run
  // before setLang(paramLang) commits on the next effect tick.
  const researchLang: Lang =
    paramLang === 'en' || paramLang === 'ta' || paramLang === 'si' ? paramLang : lang;

  const activeResearchQuery = useMemo(() => {
    // Prefer the in-flight Ask so a prior dossier cannot keep matching the old URL question.
    if (pendingQuestion?.trim()) return pendingQuestion.trim();
    if (instantDossier?.question) return instantDossier.question;
    // Prefer the URL question so hub-card opens cannot inherit a prior job's gold-ring prompt.
    if (askedParam?.trim()) return askedParam.trim();
    const fromJob = remote.data?.job.question?.trim();
    if (fromJob) return fromJob;
    return '';
  }, [pendingQuestion, instantDossier?.question, remote.data?.job.question, askedParam]);

  // Comparative mode must never kick the Islamic seven-agent pipeline.
  // Question-based Deep Research uses async create + /api/research/status/:jobId poll
  // (avoids Railway HTTP timeouts). Sync GET remains only for archived reportId reopen.
  const sevenAgentRemote = useRemote<SevenAgentResearchDossier>(
    researchMode === 'comparative'
      ? null
      : reportIdParam
        ? `/api/research/seven-agents/${encodeURIComponent(reportIdParam)}?lang=${researchLang}${
            jobParam ? `&job=${encodeURIComponent(jobParam)}` : ''
          }`
        : null,
  );
  const dossierMatchesActiveQuestion = (dossier: SevenAgentResearchDossier | null | undefined) => {
    if (!dossier || dossier.lang !== researchLang) return false;
    // Clicked `q` wins over reused report/archive ids (gold-ring / modern-world collisions).
    if (activeResearchQuery) {
      return researchQuestionsAlign(dossier.question, activeResearchQuery);
    }
    if (reportIdParam) {
      // Report GET is already keyed by reportId. Lookup can rewrite the dossier
      // id (modern-world / gold-ring / lang), so do not require id equality.
      return true;
    }
    return false;
  };
  // While Ask is pending, ignore any still-mounted prior board — only the new query counts.
  const sevenAgentDossier = askPending
    ? null
    : (instantDossier && dossierMatchesActiveQuestion(instantDossier) ? instantDossier : null) ??
      (dossierMatchesActiveQuestion(sevenAgentRemote.data) ? sevenAgentRemote.data : null);

  useEffect(() => {
    // Drop any prior card's instant payload when the URL question/report changes.
    // Keep archive-hydrated boards when archiveId is the reopen source.
    if (!archiveIdParam) setInstantDossier(null);
  }, [askedParam, reportIdParam, jobParam, researchLang, archiveIdParam]);

  useEffect(() => {
    let cancelled = false;
    // Drop leftover Card A (Bayan) mix immediately so the next session cannot
    // inherit Qul audio / orbs while copy already shows the new episode.
    setHydratedArchive(null);
    if (!archiveIdParam) {
      return;
    }
    stopLeftoverBayanPlayback();
    void (async () => {
      const session = platformAuditView
        ? await getPlatformResearch(archiveIdParam)
        : await getArchiveSession(archiveIdParam);
      if (cancelled) return;
      if (!session?.dossier) {
        setHydratedArchive(null);
        return;
      }
      setHydratedArchive(session);
      dismissRestoredWorkbench();
      clearComparativeChrome();
      setAskPending(false);
      setPendingQuestion(null);
      setResearchInFlight(false);
      setQuestion(session.question);
      setInstantDossier(session.dossier);
      if (session.researchScope === 'comparative') setResearchMode('comparative');
      else setResearchMode('islamic');
      if (session.language && session.language !== lang) setLang(session.language);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate per archiveId / list reselection
  }, [archiveIdParam, platformAuditView, archiveHydrateGen]);

  useEffect(() => {
    // One-shot open from ?roundtable=1 (Hadith dossier reopen). Never force-close when absent —
    // job/report param changes must not wipe a locally opened roundtable.
    if (roundtableParam) setRoundtableOpen(true);
  }, [askedParam, reportIdParam, jobParam, roundtableParam]);

  // After hash-only navigation (no remount), clear askPending only when the route moved
  // off the Ask-start snapshot — stale prior job/q/reportId must not unlock mid-POST.
  useEffect(() => {
    if (!askPending) return;
    const started = askStartedRouteRef.current;
    if (started == null) return;
    const current = researchRouteKey(jobParam, askedParam, reportIdParam);
    if (current === started) return;
    if (!(jobParam || askedParam?.trim() || reportIdParam)) return;
    askStartedRouteRef.current = null;
    setAskPending(false);
    setPendingQuestion(null);
    setResearchInFlight(true);
  }, [askPending, jobParam, askedParam, reportIdParam]);

  const jobStatus = remote.data?.job.status;
  const jobIsLive = jobStatus === 'running' || jobStatus === 'queued';

  // Auto-select traditions from the question while Comparative is active (unless user edited chips).
  useEffect(() => {
    if (!comparativeEnabled || researchMode !== 'comparative' || traditionsTouched) return;
    const suggested = suggestTraditionsFromQuestion(question);
    setComparativeTraditions(suggested.includes('islam') ? suggested : ['islam', ...suggested]);
  }, [comparativeEnabled, researchMode, question, traditionsTouched]);

  // After Cancel navigates to an idle desk hash, drop the guard so a new Ask can arm again.
  useEffect(() => {
    if (!cancelGuardRef.current) return;
    if (jobParam || askedParam?.trim() || reportIdParam) return;
    cancelGuardRef.current = false;
    setCancelPending(false);
  }, [jobParam, askedParam, reportIdParam]);

  // Enter sticky flight when a run is clearly underway (Ask, reload into live job, or 7-agent fetch).
  useEffect(() => {
    if (cancelGuardRef.current) return;
    if (researchMode === 'comparative') {
      if (comparativeBusy) setResearchInFlight(true);
      return;
    }
    if (sevenAgentAsyncBusy) {
      setResearchInFlight(true);
      return;
    }
    if (sevenAgentDossier) return;
    if (askPending || sevenAgentRemote.loading || jobIsLive) setResearchInFlight(true);
  }, [
    researchMode,
    comparativeBusy,
    sevenAgentAsyncBusy,
    sevenAgentDossier,
    askPending,
    sevenAgentRemote.loading,
    jobIsLive,
  ]);

  // Leave sticky countdown when a board arrives, or when the run settled without one.
  // Job / Parallel polling stays independent of board arrival (see jobPollNeeded below).
  useEffect(() => {
    if (researchMode === 'comparative') {
      if (!comparativeBusy && researchInFlight) {
        setResearchInFlight(false);
        setPendingQuestion(null);
      }
      return;
    }
    if (askPending || sevenAgentAsyncBusy) return;
    if (sevenAgentDossier) {
      setResearchInFlight(false);
      setPendingQuestion(null);
      return;
    }
    if (!researchInFlight) return;
    if (sevenAgentRemote.loading || jobIsLive || remote.loading) return;
    const settledWithoutBoard =
      Boolean(sevenAgentRemote.error) ||
      jobStatus === 'done' ||
      jobStatus === 'error' ||
      jobStatus === 'cancelled' ||
      (!activeResearchQuery && !reportIdParam && !jobId);
    if (settledWithoutBoard) {
      setResearchInFlight(false);
      setPendingQuestion(null);
    }
  }, [
    researchMode,
    comparativeBusy,
    sevenAgentAsyncBusy,
    sevenAgentDossier,
    researchInFlight,
    askPending,
    sevenAgentRemote.loading,
    sevenAgentRemote.error,
    jobIsLive,
    jobStatus,
    remote.loading,
    activeResearchQuery,
    reportIdParam,
    jobId,
  ]);

  const suggestedTraditions = useMemo(
    () => suggestTraditionsFromQuestion(question),
    [question],
  );
  const showComparativeSuggestion =
    comparativeEnabled &&
    researchMode === 'islamic' &&
    suggestedTraditions.length > 1;

  const scholarlyReady = scholarlyMatrixReady(sevenAgentDossier);
  const isCountdownActive =
    researchMode === 'comparative'
      ? comparativeBusy || askPending
      : (sevenAgentAsyncBusy && !scholarlyReady) ||
        askPending ||
        (!sevenAgentDossier &&
          (researchInFlight || sevenAgentRemote.loading || jobIsLive));

  // Parallel / job completion poll independently of seven-agent board arrival.
  const parallelPending =
    remote.data?.job.status === 'done' && remote.data.job.parallel?.status === 'running';
  const jobPollNeeded = jobIsLive || parallelPending;

  useEffect(() => {
    if (paramLang === 'en' || paramLang === 'ta' || paramLang === 'si') setLang(paramLang);
  }, [paramLang, setLang]);

  useEffect(() => {
    setJobId(jobParam);
    if (!askedParam) return;
    const parts = separateQuestions(askedParam);
    setQuestion(parts[0] ?? askedParam);
  }, [jobParam, askedParam]);

  useEffect(() => {
    try {
      const parsed = JSON.parse(sessionStorage.getItem('kf-research-chapters') || '[]') as { id: string; scope: ResearchScope; question: string; forwarded?: boolean }[];
      setChapters(Array.isArray(parsed) ? parsed : []);
    } catch {
      setChapters([]);
    }
  }, [jobId]);

  useEffect(() => {
    setHistory(readResearchHistory().filter(item => item.scope === entry));
  }, [entry, remote.data?.job.status]);

  useEffect(() => {
    // Countdown chrome and unfinished job/Parallel revisions both need reloads.
    if (!isCountdownActive && !jobPollNeeded) return;
    const timer = window.setInterval(() => remote.reload(), parallelPending ? 2000 : 700);
    return () => window.clearInterval(timer);
  }, [isCountdownActive, jobPollNeeded, parallelPending, remote.reload]);

  // When the research job or Parallel revision finishes, re-fetch seven-agent so
  // board retrievedPassages stay shared with the job report — but never abort an
  // in-flight synthesis (useRemote.reload bumps nonce and drops that response).
  // Live synthesis already re-hydrates freshPassages after buildDynamicDossier.
  // If we skip due to loading, leave priorEvidenceSyncRef untouched so the settle
  // stays pending and this effect retries when loading flips false.
  const parallelStatus = remote.data?.job.parallel?.status;
  const priorEvidenceSyncRef = useRef<{ job?: string; parallel?: string }>({});
  useEffect(() => {
    const prior = priorEvidenceSyncRef.current;
    const jobSettled =
      prior.job !== jobStatus && (jobStatus === 'done' || jobStatus === 'error');
    const parallelSettled =
      prior.parallel === 'running' &&
      parallelStatus !== 'running' &&
      Boolean(parallelStatus);
    if (!jobSettled && !parallelSettled) {
      // Track intermediate states (e.g. parallel → running) so transitions stay detectable.
      priorEvidenceSyncRef.current = {
        job: jobStatus,
        parallel: parallelStatus,
      };
      return;
    }
    // Settlement pending — do not consume until we can act (or decide no refresh).
    if (sevenAgentRemote.loading || sevenAgentAsyncBusy) return;
    priorEvidenceSyncRef.current = {
      job: jobStatus,
      parallel: parallelStatus,
    };
    const needsHydrationRefresh =
      !sevenAgentDossier ||
      isSourcesOnlyOrUnavailable(sevenAgentDossier) ||
      !(sevenAgentDossier.retrievedPassages?.length);
    if (!needsHydrationRefresh) return;
    // Archived reportId reopen stays on sync GET; live Ask path restarts async poll.
    if (reportIdParam) sevenAgentRemote.reload();
    else if (activeResearchQuery) setSevenAgentAsyncStartToken(token => token + 1);
  }, [
    jobStatus,
    parallelStatus,
    sevenAgentDossier,
    sevenAgentRemote.loading,
    sevenAgentRemote.reload,
    sevenAgentAsyncBusy,
    reportIdParam,
    activeResearchQuery,
  ]);

  useEffect(() => {
    const response = remote.data;
    const job = response?.job;
    const dossier = response?.dossier;
    if (!response || !job || !dossier || (job.status !== 'done' && job.status !== 'error' && job.status !== 'cancelled')) return;
    rememberResearch({
      id: job.id,
      question: job.question,
      language: job.language,
      scope: job.assignment?.scope ?? entry,
      savedAt: job.finishedAt ?? new Date().toISOString(),
      response,
    });
    setHistory(readResearchHistory().filter(item => item.scope === entry));
  }, [remote.data, entry]);

  useEffect(() => {
    const id = remote.data?.job.assignment?.noticeId;
    const text = noticeText(id, t as unknown as Record<string, string>);
    if (text) setNotice(text);
  }, [remote.data?.job.assignment?.noticeId, t]);

  function bookForRequest(): number | null {
    return selectedBook;
  }

  function hrefFor(scope: ResearchScope, id: string, forwarded: boolean, asked: string) {
    const bookId = bookForRequest();
    if ((desk === 'fiqh' || desk === 'seerah') && !forwarded) return researchDeskHref(desk, entry, id, lang, false, null, asked);
    return researchHref(scope, id, lang, forwarded, bookId, asked);
  }

  async function researchOne(asked: string, extra?: { clarified?: boolean; prior?: string | null; force?: boolean }) {
    return beginResearch({
      question: asked,
      entry,
      desk,
      lang,
      bookId: desk === 'books' ? bookForRequest() : selectedBook,
      forwarded: params.get('fwd') === '1',
      clarified: extra?.clarified ?? clarified,
      priorQuestion: extra?.clarified ? extra.prior ?? null : null,
      force: extra?.force,
    });
  }

  function applySuggestedTraditions(
    next: FaithTradition[],
    mode: 'auto' | 'user' | 'sync' = 'auto',
  ) {
    const normalized = next.includes('islam') ? next : (['islam', ...next] as FaithTradition[]);
    setComparativeTraditions(normalized);
    // 'sync' preserves an existing user edit lock; 'user' locks; 'auto' unlocks for question-driven suggest.
    if (mode === 'user') setTraditionsTouched(true);
    else if (mode === 'auto') setTraditionsTouched(false);
  }

  function switchToComparativeFromSuggestion() {
    if (!comparativeEnabled) {
      setComparativeError(null);
      setResearchMode('islamic');
      return;
    }
    applySuggestedTraditions(suggestedTraditions);
    setResearchMode('comparative');
    setComparativeError(null);
  }

  // Legacy Hadith share links put q/preset/hadith on the page query with #/screen-15.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pageQuerySeededRef.current) return;
    // Hash q/job/reportId already owns the desk — never rewrite from the page query.
    if (params.get('q')?.trim() || params.get('job') || params.get('reportId')) {
      pageQuerySeededRef.current = true;
      return;
    }
    const page = new URLSearchParams(window.location.search);
    const pageQ = (page.get('q') || page.get('hadith') || '').trim();
    const presetId = page.get('preset');
    if (!pageQ && !presetId) {
      pageQuerySeededRef.current = true;
      return;
    }
    pageQuerySeededRef.current = true;
    const seed = pageQ
      ? pageQ
      : SAMPLE_HADITHS.find(item => item.id === presetId)?.hadith_text ?? '';
    if (!seed.trim()) return;
    setQuestion(current => (current.trim() ? current : seed.slice(0, 4000)));
  }, [params]);

  /** Drop in-flight comparative work so a late fetch cannot rewrite Islamic dossier chrome. */
  function invalidateComparativeSubmit() {
    comparativeSubmitGenerationRef.current += 1;
    comparativeAbortRef.current?.abort();
    comparativeAbortRef.current = null;
    setComparativePendingQuestion(null);
    setComparativeBusy(false);
  }

  function clearComparativeChrome() {
    invalidateComparativeSubmit();
    setResearchMode('islamic');
    setComparativeResult(null);
    setComparativeError(null);
  }

  async function suggestComparativeFromApi() {
    setComparativeError(null);
    try {
      const res = await fetch('/api/research/comparative/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ question }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Suggest failed');
      const next = (body.suggestions as FaithTradition[]) ?? ['islam'];
      applySuggestedTraditions(next);
      if (typeof body.retainedQuestion === 'string') setQuestion(body.retainedQuestion);
    } catch (err) {
      setComparativeError(err instanceof Error ? err.message : 'Suggest failed');
    }
  }

  function applyComparativeBody(body: Record<string, unknown>, fallbackQuestion: string) {
    const episode = (body.episode ?? {}) as Record<string, unknown>;
    const traditions = Array.isArray(body.traditions) ? (body.traditions as FaithTradition[]) : comparativeTraditions;
    setComparativeResult({
      runId: String(body.runId ?? ''),
      question:
        typeof body.question === 'string' && body.question.trim()
          ? body.question.trim()
          : fallbackQuestion,
      traditions,
      roles: Array.isArray(body.roles) ? (body.roles as ComparativePanelResult['roles']) : [],
      pipelineStatuses: (body.pipelineStatuses as ComparativePanelResult['pipelineStatuses']) ?? {
        research: 'idle',
        scriptCheck: 'idle',
        audio: 'idle',
        humanReview: 'not_recorded',
      },
      asyncStage: body.asyncStage as ComparativePanelResult['asyncStage'],
      personalPlaybackUnlocked: Boolean(body.personalPlaybackUnlocked),
      scriptText: typeof episode.scriptText === 'string' ? episode.scriptText : '',
      showNotes: typeof episode.showNotes === 'string' ? episode.showNotes : '',
      spokenLines: Array.isArray(episode.spokenLines)
        ? (episode.spokenLines as ComparativePanelResult['spokenLines'])
        : [],
      studioCues: Array.isArray(episode.studioCues)
        ? (episode.studioCues as ComparativePanelResult['studioCues'])
        : [],
      dossier: (episode.dossier as ComparativePanelResult['dossier']) ?? null,
      evidence: Array.isArray(body.evidence)
        ? (body.evidence as ComparativePanelResult['evidence'])
        : [],
      limitations: Array.isArray(body.limitations) ? (body.limitations as string[]) : [],
      verificationNote: typeof body.verificationNote === 'string' ? body.verificationNote : '',
    });
    if (traditions.length) {
      applySuggestedTraditions(traditions, 'sync');
    }
  }

  function invalidateSevenAgentAsyncSubmit() {
    sevenAgentAsyncGenerationRef.current += 1;
    sevenAgentAsyncAbortRef.current?.abort();
    sevenAgentAsyncAbortRef.current = null;
    setSevenAgentAsyncBusy(false);
    setSevenAgentAsyncStage(null);
    setSevenAgentAsyncJobId(null);
    sevenAgentAsyncJobIdRef.current = null;
  }

  function idleResearchHash(): string {
    const next = new URLSearchParams({ lang });
    const bookId = bookForRequest();
    if (desk === 'books' && bookId) next.set('book', String(bookId));
    if (desk === 'fiqh' || desk === 'seerah') return `#/hub/${desk}?${next.toString()}`;
    return `#/${researchRoot(entry)}/research?${next.toString()}`;
  }

  function cancelServerAsyncJob(asyncId: string | null | undefined) {
    if (!asyncId) return;
    void postJson(`/api/research/status/${encodeURIComponent(asyncId)}/cancel`, {}).catch(() => null);
  }

  /**
   * Mid-search Cancel: stop client polling, abort Islamic async + shared research jobs when
   * ids exist, and return the desk to idle chrome with the question kept in the form.
   */
  async function cancelInFlightResearch() {
    if (cancelPending || cancelGuardRef.current) return;
    cancelGuardRef.current = true;
    setCancelPending(true);
    // Prefer the sync ref so Cancel during create still knows the server job id once learned.
    const asyncId = sevenAgentAsyncJobIdRef.current || sevenAgentAsyncJobId;
    const researchId = jobId;
    const comparative = researchMode === 'comparative';
    const keptQuestion =
      question.trim() ||
      comparativePendingQuestion?.trim() ||
      activeResearchQuery.trim() ||
      '';

    // Invalidate late Ask / beginResearch continuations and async polls first.
    askSubmitGenerationRef.current += 1;
    askStartedRouteRef.current = null;

    if (comparative) {
      invalidateComparativeSubmit();
      setComparativeResult(null);
      setComparativeError(null);
    } else {
      invalidateSevenAgentAsyncSubmit();
      // Sentinel blocks the Islamic start effect from re-arming on the still-live q/job route.
      sevenAgentAsyncStartKeyRef.current = '__cancelled__';
    }
    setAskPending(false);
    setPendingQuestion(null);
    setResearchInFlight(false);
    setError(null);
    setInstantDossier(null);
    setJobId(null);
    if (keptQuestion) setQuestion(keptQuestion);

    const cancels: Promise<unknown>[] = [];
    if (asyncId) {
      cancels.push(
        postJson(`/api/research/status/${encodeURIComponent(asyncId)}/cancel`, {}).catch(() => null),
      );
    }
    if (researchId && !comparative) {
      cancels.push(
        postJson(`/api/research/jobs/${encodeURIComponent(researchId)}/cancel`, {}).catch(() => null),
      );
    }
    void Promise.all(cancels);

    const hash = idleResearchHash();
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    } else {
      cancelGuardRef.current = false;
      setCancelPending(false);
    }
  }

  /**
   * Islamic Deep Research: create async 7-agent job immediately, poll status every 2s.
   * Keeps the Unified Command Center alive past Railway HTTP edge timeouts.
   */
  async function runSevenAgentAsync(asked: string, opts?: { researchJobId?: string | null; keepBoard?: boolean }) {
    const trimmed = asked.trim();
    if (trimmed.length < 3) return;
    if (cancelGuardRef.current) return;
    if (!opts?.keepBoard) setInstantDossier(null);
    setError(null);
    setResearchInFlight(true);
    setSevenAgentAsyncBusy(true);
    setSevenAgentAsyncStage('opening_quran_tafsir');
    islamicResearchStartedAtRef.current = performance.now();
    const generation = ++sevenAgentAsyncGenerationRef.current;
    sevenAgentAsyncAbortRef.current?.abort();
    const controller = new AbortController();
    sevenAgentAsyncAbortRef.current = controller;
    try {
      // Do not abort the create POST — Cancel must still learn the server jobId to stop synthesis.
      // Never auto-retry POST: a lost response can already have started a paid job (Codex P2).
      const res = await fetch('/api/research/seven-agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          question: trimmed,
          lang: researchLang,
          jobId: opts?.researchJobId ?? jobParam ?? null,
          async: true,
        }),
      });
      const body = (await res.json()) as {
        jobId?: string;
        asyncStage?: SevenAgentAsyncStage;
        dossier?: SevenAgentResearchDossier | null;
        error?: string;
      };
      if (!res.ok && res.status !== 202) {
        if (generation !== sevenAgentAsyncGenerationRef.current) return;
        throw new Error(body.error || 'Islamic Deep Research failed to start');
      }
      const asyncJobId = String(body.jobId ?? '');
      if (!asyncJobId) {
        if (generation !== sevenAgentAsyncGenerationRef.current) return;
        throw new Error('Islamic Deep Research did not return a job id');
      }
      sevenAgentAsyncJobIdRef.current = asyncJobId;
      // Cancel (or a newer Ask) raced the create — abandon client work and abort the server job.
      if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) {
        cancelServerAsyncJob(asyncJobId);
        return;
      }
      setSevenAgentAsyncJobId(asyncJobId);
      let stage = (body.asyncStage ?? 'opening_quran_tafsir') as SevenAgentAsyncStage;
      setSevenAgentAsyncStage(stage);

      let polls = 0;
      let sseReachedTerminal = false;
      // Wall-clock deadlines match the poll path (soft ~3 min / hard ~6 min at 2s cadence).
      const softDeadlineMs = SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS * SEVEN_AGENT_ASYNC_POLL_MS;
      const hardDeadlineMs = SEVEN_AGENT_ASYNC_MAX_POLLS * SEVEN_AGENT_ASYNC_POLL_MS;
      const waitStartedAt = performance.now();
      let softNoticeShown = false;

      // Prefer SSE with heartbeats (mobile LTE ~30s idle). Fall back to 2s poll + network retry.
      try {
        const streamRes = await fetchWithNetworkRetry(
          `/api/research/status/${encodeURIComponent(asyncJobId)}/stream`,
          { credentials: 'include', signal: controller.signal, headers: { Accept: 'text/event-stream' } },
          { retries: 1, backoffMs: 600 },
        );
        if (streamRes.ok && streamRes.body && /text\/event-stream/i.test(streamRes.headers.get('content-type') || '')) {
          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let streamDone = false;
          // Soft notice must fire even while blocked inside a hung reader.read().
          const softTimer = window.setTimeout(() => {
            if (
              softNoticeShown
              || cancelGuardRef.current
              || generation !== sevenAgentAsyncGenerationRef.current
              || SEVEN_AGENT_ASYNC_TERMINAL.has(stage)
            ) {
              return;
            }
            softNoticeShown = true;
            setError(
              `Still synthesizing on the server (job ${asyncJobId}). Leave this page open — 7-Agent Bayan will appear when ready.`,
            );
          }, Math.max(0, softDeadlineMs - (performance.now() - waitStartedAt)));
          const clearSoftTimer = () => {
            window.clearTimeout(softTimer);
          };
          // Idle cap per read (~LTE heartbeat window) — leave budget for poll fallback / final GET.
          const SSE_IDLE_MS = 45_000;
          try {
          while (!streamDone) {
            if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) {
              cancelServerAsyncJob(asyncJobId);
              try { await reader.cancel(); } catch { /* ignore */ }
              clearSoftTimer();
              return;
            }
            const remainingHardMs = hardDeadlineMs - (performance.now() - waitStartedAt);
            if (remainingHardMs <= 0) {
              try { await reader.cancel(); } catch { /* ignore */ }
              break;
            }
            // Race stalled read against stream-idle + cancel — not the full hard deadline
            // (so poll/final status GET still has budget after a hung socket).
            const idleMs = Math.min(SSE_IDLE_MS, remainingHardMs);
            const raced = await new Promise<
              | { kind: 'chunk'; result: ReadableStreamReadResult<Uint8Array> }
              | { kind: 'idle' }
              | { kind: 'cancel' }
            >((resolve, reject) => {
              let settled = false;
              const finish = (value: Parameters<typeof resolve>[0]) => {
                if (settled) return;
                settled = true;
                window.clearTimeout(idleTimer);
                window.clearInterval(cancelWatch);
                resolve(value);
              };
              const idleTimer = window.setTimeout(() => finish({ kind: 'idle' }), idleMs);
              const cancelWatch = window.setInterval(() => {
                if (
                  cancelGuardRef.current
                  || generation !== sevenAgentAsyncGenerationRef.current
                  || controller.signal.aborted
                ) {
                  finish({ kind: 'cancel' });
                }
              }, 250);
              reader.read().then(
                result => finish({ kind: 'chunk', result }),
                err => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(idleTimer);
                  window.clearInterval(cancelWatch);
                  reject(err);
                },
              );
            });
            if (raced.kind === 'cancel') {
              cancelServerAsyncJob(asyncJobId);
              try { await reader.cancel(); } catch { /* ignore */ }
              clearSoftTimer();
              return;
            }
            if (raced.kind === 'idle') {
              try { await reader.cancel(); } catch { /* ignore */ }
              break;
            }
            const { done, value } = raced.result;
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split('\n\n');
            buffer = chunks.pop() ?? '';
            for (const chunk of chunks) {
              const lines = chunk.split('\n');
              let eventName = 'message';
              const dataLines: string[] = [];
              for (const line of lines) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
              }
              if (!dataLines.length) continue; // heartbeat comments
              let polled: {
                asyncStage?: SevenAgentAsyncStage;
                dossier?: SevenAgentResearchDossier | null;
                error?: string;
                synthesisFailCode?: string | null;
              };
              try {
                polled = JSON.parse(dataLines.join('\n')) as typeof polled;
              } catch {
                continue;
              }
              if (eventName === 'heartbeat') {
                polls += 1;
                continue;
              }
              if (polled.asyncStage) {
                stage = polled.asyncStage as SevenAgentAsyncStage;
                setSevenAgentAsyncStage(stage);
              }
              if (polled.dossier && dossierMatchesActiveQuestion(polled.dossier)) {
                setInstantDossier(polled.dossier);
              }
              polls += 1;
              if (eventName === 'error') {
                throw new Error(polled.error || 'Islamic Deep Research stream failed');
              }
              if (SEVEN_AGENT_ASYNC_TERMINAL.has(stage) || eventName === 'done') {
                streamDone = true;
                sseReachedTerminal = true;
                if (stage === 'cancelled') {
                  setError(null);
                  break;
                }
                if (stage === 'failed') {
                  const failCode =
                    polled.dossier?.synthesisFailCode
                    || polled.synthesisFailCode
                    || null;
                  throw new Error(
                    failCode
                      ? `Islamic Deep Research failed (${failCode})${polled.error ? `: ${polled.error}` : ''}`
                      : polled.error || 'Islamic Deep Research failed',
                  );
                }
                setError(null);
                if (polled.dossier) {
                  setInstantDossier(polled.dossier);
                  const startedAt = islamicResearchStartedAtRef.current;
                  islamicResearchStartedAtRef.current = null;
                  const completionKey = `islamic:${researchLang}:${trimmed.toLowerCase()}`;
                  if (polls > 0 && markDossierCompletedOnce(completionKey)) {
                    const passages = polled.dossier.retrievedPassages ?? [];
                    trackEvent('research_dossier_completed', {
                      language: researchLang,
                      research_scope: 'islamic',
                      pubmed_hits_count: countSourceHits(passages, 'pubmed'),
                      turath_hits_count: countSourceHits(passages, 'turath'),
                      latency_ms:
                        startedAt == null ? 0 : Math.max(0, Math.round(performance.now() - startedAt)),
                    });
                  }
                }
                break;
              }
            }
          }
          } finally {
            clearSoftTimer();
          }
        }
      } catch (streamErr) {
        if (controller.signal.aborted || generation !== sevenAgentAsyncGenerationRef.current) throw streamErr;
        if (sseReachedTerminal) throw streamErr;
        // Stream dropped mid-flight — resume with poll + network retry.
      }

      // After SSE idle/cancel/drop: always allow one immediate status GET even if wall-clock
      // hard deadline already elapsed, so a job that finished during a silent socket is not
      // misreported as timed out (Copilot / Bugbot).
      let finalStatusReserved = !sseReachedTerminal && !SEVEN_AGENT_ASYNC_TERMINAL.has(stage);

      while (
        !sseReachedTerminal
        && !SEVEN_AGENT_ASYNC_TERMINAL.has(stage)
        && (
          (performance.now() - waitStartedAt) < hardDeadlineMs
          || finalStatusReserved
        )
        && polls < SEVEN_AGENT_ASYNC_MAX_POLLS
      ) {
        const pastHard = (performance.now() - waitStartedAt) >= hardDeadlineMs;
        const oneShotFinal = finalStatusReserved && pastHard;
        if (oneShotFinal) finalStatusReserved = false;
        if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) {
          cancelServerAsyncJob(asyncJobId);
          return;
        }
        // Skip the 2s cadence sleep for the reserved post-SSE final status GET.
        if (!oneShotFinal) {
          await new Promise(r => setTimeout(r, SEVEN_AGENT_ASYNC_POLL_MS));
        }
        if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) {
          cancelServerAsyncJob(asyncJobId);
          return;
        }
        const poll = await fetchWithNetworkRetry(
          `/api/research/status/${encodeURIComponent(asyncJobId)}`,
          {
            credentials: 'include',
            signal: controller.signal,
          },
          { retries: 1, backoffMs: 700 },
        );
        if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) {
          cancelServerAsyncJob(asyncJobId);
          return;
        }
        const polled = (await poll.json()) as {
          asyncStage?: SevenAgentAsyncStage;
          dossier?: SevenAgentResearchDossier | null;
          error?: string;
          synthesisFailCode?: string | null;
        };
        if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) {
          cancelServerAsyncJob(asyncJobId);
          return;
        }
        if (!poll.ok) throw new Error(polled.error || 'Islamic Deep Research poll failed');
        stage = (polled.asyncStage ?? stage) as SevenAgentAsyncStage;
        setSevenAgentAsyncStage(stage);
        if (polled.dossier && dossierMatchesActiveQuestion(polled.dossier)) {
          setInstantDossier(polled.dossier);
        }
        polls += 1;
        // Soft notice only — keep polling through Anthropic→Gemini failover + Stage-2 roundtable.
        if (
          !softNoticeShown
          && (performance.now() - waitStartedAt) >= softDeadlineMs
          && !SEVEN_AGENT_ASYNC_TERMINAL.has(stage)
        ) {
          softNoticeShown = true;
          setError(
            `Still synthesizing on the server (job ${asyncJobId}). Leave this page open — 7-Agent Bayan will appear when ready.`,
          );
        }
        if (SEVEN_AGENT_ASYNC_TERMINAL.has(stage)) {
          if (stage === 'cancelled') {
            setError(null);
            break;
          }
          if (stage === 'failed') {
            const failCode =
              polled.dossier?.synthesisFailCode
              || polled.synthesisFailCode
              || null;
            throw new Error(
              failCode
                ? `Islamic Deep Research failed (${failCode})${polled.error ? `: ${polled.error}` : ''}`
                : polled.error || 'Islamic Deep Research failed',
            );
          }
          setError(null);
          if (polled.dossier) {
            setInstantDossier(polled.dossier);
            const startedAt = islamicResearchStartedAtRef.current;
            islamicResearchStartedAtRef.current = null;
            // Only count a completion when this client run observed live progress
            // (polls > 0). Immediate terminal responses are usually cache/reopen.
            // Dedupe by question+lang so remounts that spawn a new job id do not inflate.
            const completionKey = `islamic:${researchLang}:${trimmed.toLowerCase()}`;
            if (polls > 0 && markDossierCompletedOnce(completionKey)) {
              const passages = polled.dossier.retrievedPassages ?? [];
              trackEvent('research_dossier_completed', {
                language: researchLang,
                research_scope: 'islamic',
                pubmed_hits_count: countSourceHits(passages, 'pubmed'),
                turath_hits_count: countSourceHits(passages, 'turath'),
                latency_ms:
                  startedAt == null ? 0 : Math.max(0, Math.round(performance.now() - startedAt)),
              });
            }
          }
          break;
        }
      }
      if (!SEVEN_AGENT_ASYNC_TERMINAL.has(stage)) {
        setError(
          `Timed out waiting for synthesis (job ${asyncJobId}). Use Retry Synthesis, or refresh this page — the server may still finish.`,
        );
      }
    } catch (err) {
      if (generation !== sevenAgentAsyncGenerationRef.current || cancelGuardRef.current) return;
      if (controller.signal.aborted) return;
      const raw = err instanceof Error ? err.message : 'Islamic Deep Research failed';
      // Kill raw WebKit "! Load failed" while the server is still working.
      const friendly =
        /load failed|failed to fetch|networkerror|network request failed/i.test(raw)
          ? 'Connection interrupted while research was still running. Tap Retry — the server may already have results.'
          : raw;
      setError(friendly);
    } finally {
      if (generation !== sevenAgentAsyncGenerationRef.current) return;
      if (sevenAgentAsyncAbortRef.current === controller) sevenAgentAsyncAbortRef.current = null;
      setSevenAgentAsyncBusy(false);
      setResearchInFlight(false);
      setPendingQuestion(null);
    }
  }

  // Question-based Islamic Deep Research: async create + 2s status poll (not sync GET).
  useEffect(() => {
    if (researchMode === 'comparative' || reportIdParam || archiveIdParam) {
      // Leave Islamic async work when Comparative is armed, an archived reportId is open,
      // or a Saved Archive / Platform Audit session is being hydrated (no agent re-run).
      if (sevenAgentAsyncAbortRef.current || sevenAgentAsyncJobId || sevenAgentAsyncJobIdRef.current) {
        sevenAgentAsyncGenerationRef.current += 1;
        sevenAgentAsyncAbortRef.current?.abort();
        sevenAgentAsyncAbortRef.current = null;
        setSevenAgentAsyncBusy(false);
        setSevenAgentAsyncStage(null);
        setSevenAgentAsyncJobId(null);
        sevenAgentAsyncJobIdRef.current = null;
      }
      sevenAgentAsyncStartKeyRef.current = null;
      return;
    }
    // Mid-search Cancel holds this until the idle hash lands — do not restart synthesis.
    if (cancelGuardRef.current) return;
    if (askPending) return;
    const asked = activeResearchQuery.trim();
    if (asked.length < 3) return;
    const startKey = `${asked}|${researchLang}|${jobParam ?? ''}|${sevenAgentAsyncStartToken}`;
    if (sevenAgentAsyncStartKeyRef.current === startKey) return;
    if (sevenAgentAsyncStartKeyRef.current === '__cancelled__') {
      // Stay idle after Cancel until the seeker starts a new Ask (token bump / new submit).
      return;
    }
    sevenAgentAsyncStartKeyRef.current = startKey;
    const keepBoard = Boolean(
      sevenAgentDossier && isSourcesOnlyOrUnavailable(sevenAgentDossier),
    );
    void runSevenAgentAsync(asked, {
      researchJobId: jobParam,
      keepBoard,
    });
    // runSevenAgentAsync closes over latest desk state; token/query drive restarts.
  }, [
    researchMode,
    reportIdParam,
    archiveIdParam,
    askPending,
    activeResearchQuery,
    researchLang,
    jobParam,
    sevenAgentAsyncStartToken,
    sevenAgentAsyncJobId,
    sevenAgentDossier,
  ]);

  async function submitComparative(asked: string) {
    const trimmed = asked.trim();
    if (trimmed.length < 3) return;
    dismissRestoredWorkbench();
    setError(null);
    setComparativeError(null);
    // Keep the prior comparativeResult until a successful response replaces it.
    setInstantDossier(null);
    setComparativePendingQuestion(trimmed);
    setResearchInFlight(true);
    setComparativeBusy(true);
    comparativeResearchStartedAtRef.current = performance.now();
    // Generation token: dossier select / mode leave / newer submit bumps this so late success is ignored.
    const generation = ++comparativeSubmitGenerationRef.current;
    comparativeAbortRef.current?.abort();
    const controller = new AbortController();
    comparativeAbortRef.current = controller;
    try {
      let traditions = comparativeTraditions.length ? comparativeTraditions : suggestTraditionsFromQuestion(trimmed);
      if (!traditions.includes('islam')) traditions = ['islam', ...traditions];
      const res = await fetch('/api/research/comparative/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          question: trimmed,
          // New comparative runs follow the language chip (`lang`), not a stale URL ?lang= reopen override.
          lang,
          traditions,
          async: true,
        }),
      });
      if (generation !== comparativeSubmitGenerationRef.current) return;
      const body = await res.json();
      if (generation !== comparativeSubmitGenerationRef.current) return;
      if (!res.ok && res.status !== 202) throw new Error(body.error || 'Comparative research failed');
      const runId = String(body.runId ?? '');
      if (!runId) throw new Error('Comparative research did not return a run id');
      applyComparativeBody(
        {
          ...body,
          roles: body.roles ?? [],
          pipelineStatuses: body.pipelineStatuses ?? {
            research: 'running',
            scriptCheck: 'idle',
            audio: 'idle',
            humanReview: 'not_recorded',
          },
          asyncStage: body.asyncStage ?? 'planning',
          episode: body.episode ?? {},
          evidence: body.evidence ?? [],
          limitations: body.limitations ?? [],
        },
        trimmed,
      );
      setQuestion(trimmed);

      // Poll progressive stages until ready / failed.
      // Allow long live synthesis (≈10 min) and keep runId on the result so a late finish can be reopened.
      const terminal = new Set(['ready', 'failed']);
      let stage = String(body.asyncStage ?? 'planning');
      let polls = 0;
      const maxPolls = 600; // 600 × 1s ≈ 10 minutes
      let lastEvidence: Array<{ provider?: string }> = Array.isArray(body.evidence)
        ? (body.evidence as Array<{ provider?: string }>)
        : [];
      while (!terminal.has(stage) && polls < maxPolls) {
        if (generation !== comparativeSubmitGenerationRef.current) return;
        await new Promise(r => setTimeout(r, 1000));
        if (generation !== comparativeSubmitGenerationRef.current) return;
        const poll = await fetch(`/api/research/comparative/jobs/${encodeURIComponent(runId)}`, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (generation !== comparativeSubmitGenerationRef.current) return;
        const polled = await poll.json();
        if (generation !== comparativeSubmitGenerationRef.current) return;
        if (!poll.ok) throw new Error(polled.error || 'Comparative research poll failed');
        applyComparativeBody(polled, trimmed);
        if (Array.isArray(polled.evidence)) {
          lastEvidence = polled.evidence as Array<{ provider?: string }>;
        }
        stage = String(polled.asyncStage ?? stage);
        polls += 1;
        if (terminal.has(stage)) break;
      }
      if (stage === 'ready') {
        const startedAt = comparativeResearchStartedAtRef.current;
        comparativeResearchStartedAtRef.current = null;
        const completionKey = `comparative:${lang}:${trimmed.toLowerCase()}`;
        if (polls > 0 && markDossierCompletedOnce(completionKey)) {
          trackEvent('research_dossier_completed', {
            language: lang,
            research_scope: 'comparative',
            pubmed_hits_count: countSourceHits(lastEvidence, 'pubmed'),
            turath_hits_count: countSourceHits(lastEvidence, 'turath'),
            latency_ms:
              startedAt == null ? 0 : Math.max(0, Math.round(performance.now() - startedAt)),
          });
        }
      }
      if (!terminal.has(stage)) {
        // Soft timeout: keep the runId/result so the desk can keep showing live stage or reopen later.
        setComparativeError(
          `Still running on the server (run ${runId}). Waiting for Role 7 — leave this page open or reopen this run id shortly.`,
        );
        return;
      }
    } catch (err) {
      if (generation !== comparativeSubmitGenerationRef.current) return;
      if (controller.signal.aborted) return;
      setComparativeError(err instanceof Error ? err.message : 'Comparative research failed');
    } finally {
      if (generation !== comparativeSubmitGenerationRef.current) return;
      if (comparativeAbortRef.current === controller) comparativeAbortRef.current = null;
      setComparativePendingQuestion(null);
      setComparativeBusy(false);
      setResearchInFlight(false);
    }
  }

  async function submit(event?: FormEvent, extra?: { clarified?: boolean; prior?: string | null; force?: boolean; asked?: string }) {
    event?.preventDefault();
    const clarifying = extra?.clarified === true;
    const field = extra?.asked ?? question;
    // Comparative chrome without the deployment flag must not block Islamic Ask / board fetch.
    const runComparative = researchMode === 'comparative' && comparativeEnabled;
    if (researchMode === 'comparative' && !comparativeEnabled) {
      setResearchMode('islamic');
    }
    const submittedQuery = field.trim();
    if (submittedQuery.length >= 3) {
      // Fresh Ask may re-run the same question — allow a new completion event.
      clearDossierCompletedKey(`islamic:${researchLang}:${submittedQuery.toLowerCase()}`);
      clearDossierCompletedKey(`comparative:${lang}:${submittedQuery.toLowerCase()}`);
      trackEvent('research_query_submitted', {
        language: runComparative ? lang : researchLang,
        research_scope: runComparative ? 'comparative' : 'islamic',
        query_length: submittedQuery.length,
      });
    }
    if (runComparative) {
      await submitComparative(field);
      return;
    }
    const pieces = questionsToResearch(field, clarifying ? null : remote.data?.job.question ?? null, clarifying);
    if (!pieces.length) return;
    dismissRestoredWorkbench();
    setError(null);
    setComparativeResult(null);
    setInstantDossier(null);
    setPendingQuestion(pieces[0] ?? field);
    setResearchInFlight(true);
    // A fresh Ask clears Cancel sentinel / guard so synthesis may start again.
    cancelGuardRef.current = false;
    setCancelPending(false);
    if (sevenAgentAsyncStartKeyRef.current === '__cancelled__') {
      sevenAgentAsyncStartKeyRef.current = null;
    }
    askStartedRouteRef.current = researchRouteKey(jobParam, askedParam, reportIdParam);
    const submitGeneration = ++askSubmitGenerationRef.current;
    setAskPending(true);
    try {
      const startedChapters: { id: string; scope: ResearchScope; question: string; forwarded: boolean }[] = [];
      for (const piece of pieces) {
        if (submitGeneration !== askSubmitGenerationRef.current) return;
        const started = await researchOne(piece, extra).catch(() => ({
          action: 'research' as const,
          id: `7agent-${Date.now()}`,
          scope: entry,
        }));
        if (submitGeneration !== askSubmitGenerationRef.current) {
          // Cancel raced beginResearch — stop the shared job if we already have an id.
          if (started.id) {
            void postJson(`/api/research/jobs/${encodeURIComponent(started.id)}/cancel`, {}).catch(() => null);
          }
          return;
        }
        const resolvedId = started.id || `7agent-${Date.now()}`;
        const resolvedScope = started.scope || entry;
        startedChapters.push({
          id: resolvedId,
          scope: resolvedScope,
          question: piece,
          forwarded: started.action === 'forward',
        });
      }
      if (submitGeneration !== askSubmitGenerationRef.current) return;
      setClarify(false);
      setQuestion(startedChapters[0].question);
      if (startedChapters.length > 1) {
        sessionStorage.setItem('kf-research-chapters', JSON.stringify(startedChapters));
        setChapters(startedChapters);
      }
      const first = startedChapters[0];
      const href = hrefFor(first.scope, first.id, first.forwarded, first.question);
      if (window.location.hash !== href) {
        // Route params will clear askPending via effect (works with or without remount).
        window.location.hash = href;
        return;
      }
      setJobId(first.id);
      remote.reload();
      // Job/seven-agent remotes now own the in-flight lock.
      askStartedRouteRef.current = null;
      setAskPending(false);
      setPendingQuestion(null);
    } catch (err) {
      if (submitGeneration !== askSubmitGenerationRef.current) return;
      askStartedRouteRef.current = null;
      setAskPending(false);
      setPendingQuestion(null);
      setResearchInFlight(false);
      setError(err instanceof Error ? err.message : 'The research job could not be started.');
    }
  }

  async function researchSeparate(piece: string) {
    dismissRestoredWorkbench();
    setError(null);
    const submitGeneration = ++askSubmitGenerationRef.current;
    cancelGuardRef.current = false;
    setCancelPending(false);
    if (sevenAgentAsyncStartKeyRef.current === '__cancelled__') {
      sevenAgentAsyncStartKeyRef.current = null;
    }
    try {
      const started = await researchOne(piece, { force: true });
      if (submitGeneration !== askSubmitGenerationRef.current) {
        if (started.id) {
          void postJson(`/api/research/jobs/${encodeURIComponent(started.id)}/cancel`, {}).catch(() => null);
        }
        return;
      }
      if (started.action === 'clarify' || !started.id || !started.scope) {
        setClarify(true);
        setQuestion(piece);
        return;
      }
      setClarify(false);
      setQuestion(piece);
      const href = hrefFor(started.scope, started.id, started.action === 'forward', piece);
      if (window.location.hash !== href) {
        window.location.hash = href;
        return;
      }
      setJobId(started.id);
      remote.reload();
    } catch (err) {
      if (submitGeneration !== askSubmitGenerationRef.current) return;
      setError(err instanceof Error ? err.message : 'The research job could not be started.');
    }
  }

  const savedReport = useMemo(() => history.find(item => item.id === jobId) ?? null, [history, jobId]);
  const job = remote.data?.job ?? (remote.loading ? undefined : savedReport?.response.job);
  const dossier = remote.data?.dossier ?? (remote.loading ? null : savedReport?.response.dossier ?? null);
  const model = job ? buildReportModel(job, dossier) : null;
  const finished = job?.status === 'done' || job?.status === 'error' || job?.status === 'cancelled';
  const outcome = job && finished
    ? researchOutcome({
        question: job.question,
        queryCount: job.subquestions.reduce((total, sub) => total + sub.queries.length, 0),
        passageCount: dossier?.passages.length ?? 0,
        coverage: job.coverage,
        investigation: job.investigation,
        parallelStatus: job.parallel?.status,
        jobStatus: job.status,
      })
    : null;
  const frame = deskFrameCopy(desk, t);

  function download() {
    if (!model || !job) return;
    const blob = new Blob([renderReportHtml(model)], { type: 'text/html' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = `dragon-dawwa-report-${job.id}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 0);
  }

  const liveModel = model ?? (savedReport && !remote.loading ? buildReportModel(savedReport.response.job, savedReport.response.dossier) : null);
  const citedPassages = (liveModel?.passages ?? []).filter(
    passage => !passage.context?.startsWith('Neighbouring') && (liveModel?.citationIds.length ? liveModel.citationIds.includes(passage.id) : true),
  );
  const otherQuestions = job ? separateQuestions(job.question).slice(1) : [];
  const offersPodcast = job?.investigation !== 'blocked' && otherQuestions.length === 0 && (dossier?.passages.length ?? savedReport?.response.dossier?.passages.length ?? 0) > 0;
  /** Pending / sources_only boards stay inside Unified 7-Agent Command Center — never legacy FullReport. */
  const sourcesOnlyBoard = isSourcesOnlyOrUnavailable(sevenAgentDossier);
  const awaitingSevenAgentSynthesis =
    sevenAgentAsyncBusy || sevenAgentRemote.loading || Boolean(sevenAgentAsyncJobId && sevenAgentAsyncBusy);
  const showCompletedJobReport = Boolean(
    liveModel &&
      finished &&
      !isCountdownActive &&
      !awaitingSevenAgentSynthesis &&
      !sevenAgentDossier,
  );
  /** Keep opened source texts visible on sources_only boards without requiring Expand. */
  const openedPassagesForSourcesOnly =
    sourcesOnlyBoard && sevenAgentDossier?.retrievedPassages?.length
      ? sevenAgentDossier.retrievedPassages
      : null;
  const supportedClaims = (dossier?.claims ?? []).filter(claim => claim.support === 'supported');
  const jumpToProofPassageIds = new Set(supportedClaims.flatMap(claim => claim.passageIds));
  const archiveMatchesActiveBoard = Boolean(
    hydratedArchive
    && sevenAgentDossier
    && researchQuestionsAlign(hydratedArchive.question, sevenAgentDossier.question)
    && (
      !hydratedArchive.dossier?.id
      || hydratedArchive.dossier.id === sevenAgentDossier.id
    ),
  );

  const stopLeftoverStudioPlayback = () => {
    stopLeftoverBayanPlayback();
  };

  return (
    <div className="space-y-6" data-testid="unified-research-command-center" data-research-desk={desk}>
      {frame && (
        <ResearchFrame
          title={frame.title}
          arabic={frame.arabic}
          subtitle={frame.subtitle}
          actions={
            <>
              <PodcastHostChip tone="plate" />
              {/* Idle: input + primary Ask only. Legacy full-report row appears only when
                  a finished desk report exists without a 7-agent board (board owns CTAs).
                  Hide while countdown/Ask/async synthesis is active — sources_only retry
                  must stay inside Unified 7-Agent Command Center (no knowledge · quran card). */}
              {!sevenAgentDossier &&
              !awaitingSevenAgentSynthesis &&
              !isCountdownActive &&
              liveModel &&
              finished ? (
                <ResearchActionRow
                  onFullReport={() => {
                    const target =
                      document.querySelector('[data-testid="seven-agent-research-board"]') ??
                      document.getElementById('research-full-report');
                    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  // Sources-only / unavailable boards lock Roundtable — hide CTA (don't no-op or divert to podcast).
                  onRoundtable={
                    sourcesOnlyBoard
                      ? undefined
                      : () => {
                          if (!activeResearchQuery && question.trim().length >= 3) {
                            setRoundtableOpen(true);
                            void submit(undefined, { asked: question.trim() });
                            return;
                          }
                          setRoundtableOpen(true);
                          window.setTimeout(() => {
                            // Expand Card B if minimized, then play (play-path owns expand+play).
                            const pathBtn = document.querySelector(
                              '[data-testid="play-path-podcast-btn"]',
                            ) as HTMLButtonElement | null;
                            if (pathBtn) {
                              pathBtn.click();
                              return;
                            }
                            const cardB =
                              document.getElementById('studio-pack-card-roundtable')
                              ?? document.querySelector(
                                '[data-testid="studio-pack-card-roundtable"]',
                              );
                            if (cardB) {
                              cardB.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              return;
                            }
                            if (job && offersPodcast) {
                              window.location.hash = `#/podcast?job=${job.id}&lang=${lang}`;
                            }
                          }, 80);
                        }
                  }
                />
              ) : null}
            </>
          }
        >
          <DomainResearchForm
            desk={desk}
            question={question}
            running={isCountdownActive}
            clarify={clarify}
            clarifyText={t.clarifyMeaning}
            researchMode={researchMode}
            onQuestion={setQuestion}
            onSubmit={(event, asked) => {
              if (clarify) {
                setClarified(true);
                void submit(event, { clarified: true, prior: question, asked });
                return;
              }
              void submit(event, { asked });
            }}
            onStarter={asked => {
              setQuestion(asked);
              setClarify(false);
              void submit(undefined, { asked });
            }}
          />
          {showComparativeSuggestion && (
            <div
              data-testid="comparative-mode-suggestion"
              className={`${profileFontClass(lang)} mt-2 flex flex-wrap items-center gap-2 rounded-2xl border border-gold/45 bg-parchment px-3 py-2 text-[13px] text-ink`}
            >
              <span className="font-medium text-pine">{t.suggestComparativeMode}</span>
              <button
                type="button"
                data-testid="switch-to-comparative-pill"
                className="rounded-full border border-pine bg-pine px-3 py-1 text-[11px] font-semibold text-[#F9E7B9]"
                onClick={switchToComparativeFromSuggestion}
              >
                {t.switchToComparative}
              </button>
            </div>
          )}
          <ComparativeResearchPanel
            // Always show the Command Center scope toggle; comparative runs still respect the flag.
            enabled
            comparativeAvailable={comparativeEnabled}
            question={question}
            mode={researchMode}
            traditions={comparativeTraditions}
            result={comparativeResult}
            error={comparativeError}
            busy={comparativeBusy}
            onModeChange={next => {
              // Scope toggle stays visible, but Interfaith Comparative cannot arm without the flag.
              if (next === 'comparative' && !comparativeEnabled) {
                setComparativeError(null);
                setResearchMode('islamic');
                return;
              }
              // Only when actually leaving Comparative: bump generation / abort, and drop the
              // comparative-held sticky lock (finally skips clearing after the generation bump).
              // Do not clear researchInFlight on a no-op Islamic re-click — that lock is shared.
              if (researchMode === 'comparative' && next !== 'comparative') {
                invalidateComparativeSubmit();
                setResearchInFlight(false);
              }
              setResearchMode(next);
              setComparativeError(null);
              if (next === 'comparative') {
                if (!traditionsTouched) applySuggestedTraditions(suggestTraditionsFromQuestion(question));
              }
            }}
            onTraditionsChange={next => applySuggestedTraditions(next, 'user')}
            onQuestionRetain={retained => setQuestion(retained)}
            onSuggest={() => void suggestComparativeFromApi()}
          />
        </ResearchFrame>
      )}
      {restoredWorkbench && (
        <section
          data-testid="restored-hadith-workbench"
          className="space-y-2 rounded-3xl border border-gold/40 bg-parchment p-3 sm:p-4"
        >
          <header className="px-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-pine/70">
              Device-saved Hadith workbench report
            </p>
            <p className={`${profileFontClass(lang)} mt-1 text-sm text-ink/80`}>
              Restored the original saved analysis and audio for this question — not a fresh live synthesis.
            </p>
          </header>
          <Suspense fallback={<Loading />}>
            <DossierWorkbench />
          </Suspense>
        </section>
      )}
      <div className="space-y-4">
        {otherQuestions.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm leading-relaxed text-ink/75">This record joined more than one question. Each question keeps its own research.</p>
            {otherQuestions.map(item => (
              <Button key={item} type="button" variant="soft" onClick={() => void researchSeparate(item)}>
                {item}
              </Button>
            ))}
          </div>
        )}
        {chapters.length > 1 && (
          <ul className="space-y-2">
            {chapters.map((chapter, index) => (
              <li key={chapter.id}>
                <a href={hrefFor(chapter.scope, chapter.id, chapter.forwarded === true, chapter.question)} className="text-sm font-medium text-pine hover:underline">
                  Chapter {index + 1}. {chapter.question}
                </a>
              </li>
            ))}
          </ul>
        )}
        {notice && <Notice>{notice}</Notice>}
        {error && <ErrorNote message={error} />}
      </div>

      {isCountdownActive && (
        <SevenAgentCountdownCard
          key={`${researchMode}:${
            researchMode === 'comparative'
              ? comparativePendingQuestion || question || 'in-flight'
              : activeResearchQuery || question || 'in-flight'
          }`}
          question={
            researchMode === 'comparative'
              ? comparativePendingQuestion || question
              : activeResearchQuery || question
          }
          lang={lang}
          researchMode={researchMode}
          traditions={comparativeTraditions}
          // Compose #169 elapsed timeline with #170 async synthesis stages.
          backendStep={
            researchMode === 'comparative'
              ? comparativeResult?.asyncStage ?? null
              : sevenAgentAsyncStage ??
                (sevenAgentAsyncBusy
                  ? 'composing_spoken_bayan'
                  : remote.data?.job.progress?.step ?? null)
          }
          asyncStage={researchMode === 'comparative' ? null : sevenAgentAsyncStage}
          totalSeconds={researchMode === 'comparative' ? 12 : 120}
          onCancel={() => void cancelInFlightResearch()}
          cancelDisabled={cancelPending}
        />
      )}

      {platformAuditView && hydratedArchive && (
        <div
          data-testid="platform-audit-session-banner"
          className="rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-950"
          role="status"
        >
          Viewing Platform Audit Session · User ID: {hydratedArchive.userId}
          {hydratedArchive.userEmail ? ` · ${hydratedArchive.userEmail}` : ''}
        </div>
      )}

      {/* Keep sources_only / partial boards visible during async retry — never drop to legacy card. */}
      {sevenAgentDossier &&
        researchMode !== 'comparative' &&
        (!isCountdownActive || sourcesOnlyBoard || sevenAgentAsyncBusy) && (
        <SevenAgentResearchBoard
          key={`islamic:${sevenAgentDossier.id}:${researchLang}:${(sevenAgentDossier.question || '').trim()}:${archiveIdParam || reportIdParam || ''}`}
          dossier={sevenAgentDossier}
          lang={lang}
          researchScope={hydratedArchive?.researchScope || researchMode || 'islamic'}
          archiveSessionId={hydratedArchive?.id || archiveIdParam}
          initialBayanPayload={archiveMatchesActiveBoard ? hydratedArchive?.bayanPayload ?? null : null}
          initialPodcastPayload={hydratedArchive?.podcastPayload ?? null}
          onArchiveSessionSaved={id => {
            setHydratedArchive(prev => (prev ? { ...prev, id } : prev));
          }}
          roundtableOpen={sourcesOnlyBoard ? false : roundtableOpen}
          onToggleRoundtable={sourcesOnlyBoard ? undefined : setRoundtableOpen}
          onRetrySynthesis={
            sourcesOnlyBoard
              ? () => {
                  const q =
                    sevenAgentDossier?.question?.trim() ||
                    activeResearchQuery ||
                    askedParam?.trim() ||
                    '';
                  if (!q) {
                    setSevenAgentAsyncStartToken(token => token + 1);
                    return;
                  }
                  // Never reopen an archived reportId stub — force question-based async synthesis.
                  const next = new URLSearchParams(params.toString());
                  next.delete('reportId');
                  next.set('q', q);
                  next.set('lang', researchLang);
                  if (jobParam) next.set('job', jobParam);
                  else next.delete('job');
                  const hashBase = window.location.hash.split('?')[0] || '#/research/knowledge';
                  const href = `${hashBase}?${next.toString()}`;
                  if (window.location.hash !== href) {
                    window.location.hash = href;
                    return;
                  }
                  setSevenAgentAsyncStartToken(token => token + 1);
                }
              : undefined
          }
        />
      )}
      {comparativeResult && researchMode === 'comparative' && (
        <SevenAgentResearchBoard
          dossier={null}
          lang={lang}
          comparativeRoles={comparativeResult.roles}
          pipelineStatuses={comparativeResult.pipelineStatuses}
          comparativeScript={
            comparativeResult.personalPlaybackUnlocked ? comparativeResult.scriptText : null
          }
          comparativeQuestion={comparativeResult.question}
          comparativeVerificationNote={comparativeResult.verificationNote}
          comparativeAsyncStage={comparativeResult.asyncStage}
          comparativeDossier={comparativeResult.dossier}
          comparativeSpokenLines={comparativeResult.spokenLines}
          comparativeStudioCues={comparativeResult.studioCues ?? []}
          comparativePlaybackUnlocked={comparativeResult.personalPlaybackUnlocked}
          comparativeRunId={comparativeResult.runId}
          comparativeEvidence={comparativeResult.evidence.map(item => ({
            id: item.id,
            tradition: item.tradition,
            work: item.work,
            locator: item.locator,
            permittedExcerpt: item.permittedExcerpt,
            originalText: item.originalText,
            translationText: item.translationText,
            canonicalUrl: item.canonicalUrl,
            fullTextStorageAllowed: item.rights?.fullTextStorageAllowed,
            narrationReuseAllowed: item.rights?.narrationReuseAllowed,
          }))}
        />
      )}
      {remote.error && !savedReport && !sevenAgentDossier && !isCountdownActive && (
        <ErrorNote message={remote.error} onRetry={remote.reload} />
      )}
      {outcome && !sevenAgentDossier && !isCountdownActive && (
        <Notice>
          <span className="font-semibold">{outcome.title} </span>
          {outcome.detail}
          {outcome.retry && (
            <span className="mt-3 block">
              <Button type="button" variant="soft" onClick={() => void submit(undefined, { force: true, asked: job?.question ?? question })}>
                {t.retry}
              </Button>
            </span>
          )}
        </Notice>
      )}

      {openedPassagesForSourcesOnly && !isCountdownActive && (
        <section
          data-testid="sources-only-opened-passages"
          className={`${profileFontClass(lang)} space-y-3 rounded-3xl border border-gold/60 bg-parchment p-5 text-[13px] text-ink`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={`${wallFontClass(lang)} text-xl font-bold text-pine`}>Illuminated Folios · Opened passages</h2>
            <span
              data-testid="sources-only-desk-badge"
              className="rounded-full border border-gold/55 bg-sand px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-pine"
            >
              SOURCES ONLY
            </span>
          </div>
          <p className="text-[13px] leading-relaxed text-muted sm:text-[14px]">
            {lang === 'ta'
              ? 'இந்தக் கேள்விக்கு மூலங்கள் கிடைத்தன. நேரலைத் தொகுப்பு முடியும் வரை நிர்வாகத் தீர்ப்பு கிடைக்கவில்லை — நம்பிக்கை விழுக்காடு கூறப்படவில்லை.'
              : lang === 'si'
                ? 'මෙම ප්‍රශ්නයට මූලාශ්‍ර හමු විය. සජීවී සංශ්ලේෂණය අවසන් වන තුරු විධායක තීන්දුව නොමැත — විශ්වාස ප්‍රතිශතයක් නිවේදනය නොකෙරේ.'
                : 'Sources found for this question. The executive verdict is unavailable until live synthesis completes — no confidence percentage is claimed.'}
            {sevenAgentDossier?.synthesisFailCode
              ? ` [${sevenAgentDossier.synthesisFailCode}]`
              : ''}
          </p>
          {supportedClaims.length > 0 && (
            <div data-testid="supported-claims-jump-list" className="flex flex-wrap gap-2">
              {supportedClaims.map((claim, idx) => {
                const targetId = claim.passageIds.find(id =>
                  openedPassagesForSourcesOnly.some(passage => passage.id === id),
                );
                if (!targetId) return null;
                return (
                  <button
                    key={`${claim.claim}-${idx}`}
                    type="button"
                    data-testid={`jump-to-proof-claim-${idx}`}
                    className="rounded-full border border-[#C89D54]/55 bg-[#073C30] px-3 py-1 text-[11px] font-extrabold text-[#F9E7B9] cursor-pointer"
                    onClick={() => {
                      document
                        .getElementById(`proof-passage-${targetId}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                  >
                    Jump to Proof · Claim {idx + 1}
                  </button>
                );
              })}
            </div>
          )}
          <ul className="space-y-3 text-sm">
            {openedPassagesForSourcesOnly.map(passage => (
              <li key={passage.id}>
                <IlluminatedFolioCard
                  passage={passage}
                  meaningLang={lang}
                  showJumpToProof={false}
                  supportedClaim={jumpToProofPassageIds.has(passage.id)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {showCompletedJobReport && liveModel && (
        <div id="research-full-report" className="space-y-4" data-testid="completed-job-report">
          <section
            className="rounded-3xl border border-gold bg-parchment p-5 text-ink shadow-sm"
            data-research-answer
          >
            <h2 className={`${wallFontClass(lang)} text-xl font-bold text-pine sm:text-2xl`}>Answer</h2>
            {job?.interpretation?.meaning && (
              <p className={`${profileFontClass(lang)} mt-2 text-[13px] leading-relaxed text-muted sm:text-[14px]`}>
                <ContentText text={job.interpretation.meaning} />
              </p>
            )}
            {job?.interpretation?.scopes?.length ? (
              <ul className={`${profileFontClass(lang)} mt-3 list-disc space-y-1 pl-5 text-[13px] text-ink/85 sm:text-[14px]`}>
                {job.interpretation.scopes.map(scope => (
                  <li key={scope.id}><ContentText text={scope.text} /></li>
                ))}
              </ul>
            ) : null}
            {liveModel.answer ? (
              <p className={`${profileFontClass(lang)} mt-3 whitespace-pre-wrap text-[13px] leading-relaxed text-ink sm:text-[14px]`}>
                <ContentText text={liveModel.answer} />
              </p>
            ) : (
              <p className={`${profileFontClass(lang)} mt-3 text-[13px] text-muted`}>No answer was written from the retrieved passages.</p>
            )}
            {job?.materialParts?.some(part => part.status === 'unresolved') && (
              <ul className={`${profileFontClass(lang)} mt-3 space-y-1 text-[13px] text-ink/85 sm:text-[14px]`} data-material-coverage>
                {job.materialParts.filter(part => part.status === 'unresolved').map(part => (
                  <li key={part.id}><span className="font-semibold text-pine">{materialPartLabel(part.kind)}. </span><ContentText text={part.note} /></li>
                ))}
              </ul>
            )}
            {job?.parallel?.liveCallMade && job.parallel.status === 'running' && (
              <p className={`${profileFontClass(lang)} mt-3 text-[13px] leading-relaxed text-muted sm:text-[14px]`} data-parallel-status>
                Further sources are still being read. Findings already supported stay on this page. A later revision will not replace audio that is playing.
              </p>
            )}
            {job?.parallel?.liveCallMade && job.parallel.status === 'failed' && (
              <p className={`${profileFontClass(lang)} mt-3 text-[13px] leading-relaxed text-muted sm:text-[14px]`} data-parallel-status>
                One research source failed. That is a source failure, not a finding that the subject is absent.
              </p>
            )}
            {job?.parallel && !job.parallel.liveCallMade && (
              <p className={`${profileFontClass(lang)} mt-3 text-[13px] leading-relaxed text-muted sm:text-[14px]`} data-parallel-status>
                Further source research was not called.
              </p>
            )}
            {liveModel.answerArabic && (
              <p className="mt-3 font-arabic text-2xl leading-loose text-ink" dir="rtl" lang="ar">{liveModel.answerArabic}</p>
            )}
            <h3 className={`${wallFontClass(lang)} mt-4 text-lg font-bold text-pine`}>Citations</h3>
            {citedPassages.length === 0 && <p className={`${profileFontClass(lang)} mt-2 text-[13px] text-muted`}>No passage was kept.</p>}
            <ul className={`${profileFontClass(lang)} mt-2 space-y-2 text-[13px] sm:text-[14px]`}>
              {citedPassages.map(passage => (
                <li key={passage.id}>
                  <span className="font-semibold text-pine">{passage.locator}</span>
                  <span className="text-muted"> · {passage.source.provider}{passage.publishedGrade ? ` · ${passage.publishedGrade}` : ''}</span>
                </li>
              ))}
            </ul>
          </section>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={download}>Download Full Report</Button>
            {job && offersPodcast && (
              <a href={`#/podcast?job=${job.id}&lang=${lang}`} className="inline-flex items-center rounded-full border border-pine/20 px-4 py-2 text-sm font-medium text-pine">
                Make a roundtable episode
              </a>
            )}
          </div>
          <FullReport model={liveModel} />
        </div>
      )}
      {job && finished && (
        <details className="rounded-3xl border border-pine/10 bg-parchment p-5">
          <summary className="cursor-pointer font-display text-xl font-bold text-pine">{t.researchProgress}</summary>
          <ResearchActivity job={job} />
        </details>
      )}

      {/* Tier 4 footer: one Saved Research Archive drawer (no duplicate Hub/Hadith lists). */}
      <RecentSevenAgentDossiers
        activeQuestion={sevenAgentDossier?.question || activeResearchQuery}
        jobHistory={history.map(item => ({
          id: item.id,
          question: item.question,
          language: item.language,
          href: researchHref(entry, item.id, item.language as Lang, false, selectedBook),
        }))}
        onOpenLocalSaved={record => {
          const asked = withInlineIsnad(record.question, record.isnad || '').slice(0, 4000);
          // Local saved workbench records are Islamic Hadith desk archives, not comparative runs.
          trackEvent('archive_item_opened', {
            language: record.language || lang,
            research_scope: 'islamic',
          });
          setQuestion(asked);
          setRestoredWorkbench(null);
          // Restore the persisted Hadith workbench analysis/audio instead of re-running synthesis.
          if (record.status === 'ready' && record.analysis) {
            clearComparativeChrome();
            setAskPending(false);
            setPendingQuestion(null);
            setResearchInFlight(false);
            setInstantDossier(null);
            setRestoredWorkbench(record);
            dossierWorkbench.openSaved(record);
            window.setTimeout(() => {
              document
                .getElementById('dossier-results-anchor')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 60);
            return;
          }
          window.location.hash = `#/hub/research?lang=${encodeURIComponent(record.language)}&q=${encodeURIComponent(asked)}`;
        }}
        onResearchLocalAgain={record => {
          const asked = withInlineIsnad(record.question, record.isnad || '');
          setRestoredWorkbench(null);
          setQuestion(asked);
          void submit(undefined, { asked });
        }}
        onSelectDossier={selected => {
          // Archived Islamic dossiers must leave Comparative chrome so the board can render.
          // Also bump the submit generation / abort so a late comparative success cannot overwrite this dossier.
          trackEvent('archive_item_opened', {
            language: selected.lang || lang,
            research_scope: 'islamic',
          });
          if (selected.id === archiveIdParam) {
            if (!hydratedArchive) setArchiveHydrateGen(n => n + 1);
          } else {
            stopLeftoverStudioPlayback();
            setHydratedArchive(null);
          }
          // Prefer durable /api/archive hydrate (Card A/B masters) when a session exists.
          // Fresh params — never keep leftover job/reportId that would keep the prior Bayan.
          const hashBase = window.location.hash.split('?')[0] || '#/hub/research';
          const next = new URLSearchParams();
          next.set('archiveId', selected.id);
          next.set('lang', selected.lang || researchLang);
          next.set('q', selected.question);
          window.location.hash = `${hashBase}?${next.toString()}`;
          dismissRestoredWorkbench();
          clearComparativeChrome();
          setAskPending(false);
          setPendingQuestion(null);
          setResearchInFlight(false);
          setQuestion(selected.question);
          setInstantDossier(selected);
          setRoundtableOpen(false);
          window.setTimeout(() => {
            document
              .querySelector('[data-testid="seven-agent-research-board"]')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        }}
        onOpenRoundtable={selected => {
          trackEvent('archive_item_opened', {
            language: selected.lang || lang,
            research_scope: 'islamic',
          });
          if (selected.id === archiveIdParam) {
            if (!hydratedArchive) setArchiveHydrateGen(n => n + 1);
          } else {
            stopLeftoverStudioPlayback();
            setHydratedArchive(null);
          }
          const hashBase = window.location.hash.split('?')[0] || '#/hub/research';
          const next = new URLSearchParams();
          next.set('archiveId', selected.id);
          next.set('lang', selected.lang || researchLang);
          next.set('q', selected.question);
          next.set('roundtable', '1');
          window.location.hash = `${hashBase}?${next.toString()}`;
          dismissRestoredWorkbench();
          clearComparativeChrome();
          setAskPending(false);
          setPendingQuestion(null);
          setResearchInFlight(false);
          setQuestion(selected.question);
          setInstantDossier(selected);
          setRoundtableOpen(true);
          window.setTimeout(() => {
            const pathBtn = document.querySelector(
              '[data-testid="play-path-podcast-btn"]',
            ) as HTMLButtonElement | null;
            if (pathBtn) {
              pathBtn.click();
              return;
            }
            document
              .getElementById('studio-pack-card-roundtable')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
        }}
      />
    </div>
  );
}

function ResearchActivity({ job }: { job: ResearchJobResponse['job'] }) {
  return (
    <>
      <p className="mt-2 text-sm text-ink/80">
        {job.status === 'running' ? job.progress.step : job.status} · {job.progress.completed}/{job.progress.total}
        {job.language ? ` · ${job.language}` : ''}
      </p>
      <ul className="mt-3 space-y-2 text-sm">
        {(job.agents ?? []).map(agent => (
          <li key={agent.id}>
            <span className="font-medium text-pine">{agent.role}</span>
            <span className="text-muted"> · {agent.status === 'ran' ? 'contributed' : agent.status === 'unavailable' ? 'source unavailable' : 'did not run'}</span>
          </li>
        ))}
      </ul>
      {job.subquestions.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-ink/75">
          {job.subquestions.map(sub => (
            <li key={sub.id}>{sub.text}{sub.queries.length ? ` · ${sub.queries.join(' · ')}` : ''}</li>
          ))}
        </ul>
      )}
    </>
  );
}

export function openResearchLanguage(value: string | null): Lang | null {
  if (value === 'en' || value === 'ta' || value === 'si') return toLang(value);
  return null;
}
