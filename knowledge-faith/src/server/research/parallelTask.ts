/**
 * Parallel Search API (cost-controlled).
 *
 * Replaces the expensive Task API processors (pro / ultra / ultra8x / core / pro-fast)
 * with the lightweight Search endpoint (`fast` / `basic`, ~$0.001–$0.005 per call).
 * Responses are cached in Postgres (`parallel_lookup_cache`) so identical queries cost $0.00.
 *
 * Confidence returned here is provider metadata. It is not a hadith grade,
 * a religious certainty score, or human approval.
 */

import {
  PARALLEL_SEARCH_ENDPOINT,
  clearParallelLookupMemoryCache,
  readParallelLookupCache,
  writeParallelLookupCache,
  type ParallelCachePorts,
} from './parallelLookupCache.ts';

export interface ParallelFinding {
  claim: string;
  excerpt: string;
  url: string;
  title: string;
  /** Provider metadata such as high, medium, or low. Not a hadith grade. */
  providerConfidence: string | null;
}

/** One agent's slice of a single Parallel search. Empty when that agent cited nothing. */
export interface ParallelAgentReport {
  id: string;
  status: 'ran' | 'not_run';
  finding: string;
  sources: { title: string; url: string; excerpt: string }[];
}

export interface ParallelAgentBrief {
  id: string;
  role: string;
  goal: string;
  sourceTarget: string;
}

export type ParallelSearchMode = 'fast' | 'basic' | 'turbo';

export interface ParallelConsult {
  status: 'credentials_missing' | 'running' | 'completed' | 'failed';
  liveCallMade: boolean;
  runId: string | null;
  findings: ParallelFinding[];
  /** Present when the one task was asked to report each configured agent. */
  agentReports?: ParallelAgentReport[];
  setup: string | null;
  /** Search mode used (`fast` / `basic` / `turbo`). Never a Task processor. */
  processor: string | null;
  durationMs: number;
  /**
   * Set when Parallel returns HTTP 402 (billing) or 429 (rate limit).
   * Callers must warn and continue via direct primary-scripture adapters —
   * never halt Agent 7 / comparative lookup on Parallel billing alone.
   */
  billingOrRateLimited?: boolean;
  httpStatus?: number | null;
  /** True when the response was served from Postgres/memory cache (no Parallel bill). */
  cacheHit?: boolean;
  endpoint?: string;
}

const SETUP =
  'Set PARALLEL_AI_API_KEY or PARALLEL_API_KEY in the server environment. The browser never receives it. Direct source adapters still run. No Parallel verification is claimed until a search returns.';

const CONFIDENCE_NOTE = 'Parallel confidence is provider metadata. It is not a hadith grade, a religious certainty score, or human approval.';

/** Hard cap — never request more than 5 Search results. */
export const PARALLEL_SEARCH_MAX_RESULTS = 5;

/** Allowed low-cost Search modes only. Task processors are rejected. */
const ALLOWED_SEARCH_MODES = new Set<ParallelSearchMode>(['fast', 'basic', 'turbo']);

/** Expensive Task API processors that must never be used. */
const BLOCKED_TASK_PROCESSORS = /^(pro|ultra|ultra8x|core|pro-fast|lite-base|base)(-|$)/i;

export function parallelApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const dedicated = env.PARALLEL_AI_API_KEY?.trim();
  if (dedicated) return dedicated;
  const key = env.PARALLEL_API_KEY?.trim();
  return key ? key : null;
}

export function parallelCredentialStatus(env: NodeJS.ProcessEnv = process.env): { configured: boolean; liveCallMade: false; setup: string } {
  const configured = Boolean(parallelApiKey(env));
  return { configured, liveCallMade: false, setup: configured ? 'A Parallel API key is set on the server. A Search call is required before any Parallel finding is cited.' : SETUP };
}

/** Tests / fixture runs must never touch PARALLEL_API_KEY. */
export function parallelLiveCallsBlocked(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === 'test') return true;
  if (env.NODE_TEST_CONTEXT) return true;
  if (env.PARALLEL_LIVE === '0' || env.PARALLEL_LIVE === 'false') return true;
  if (env.DD_PARALLEL_DISABLE === '1' || env.DD_PARALLEL_DISABLE === 'true') return true;
  return false;
}

export function resolveParallelSearchMode(requested?: string | null, env: NodeJS.ProcessEnv = process.env): ParallelSearchMode {
  const fromEnv = (env.PARALLEL_SEARCH_MODE || '').trim().toLowerCase();
  const candidate = (requested || fromEnv || 'fast').trim().toLowerCase();
  if (BLOCKED_TASK_PROCESSORS.test(candidate)) return 'fast';
  if (ALLOWED_SEARCH_MODES.has(candidate as ParallelSearchMode)) return candidate as ParallelSearchMode;
  return 'fast';
}

/** True when Parallel failed for billing (402) or rate-limit (429). */
export function isParallelBillingOrRateLimit(consult: Pick<ParallelConsult, 'billingOrRateLimited' | 'httpStatus' | 'setup'> | null | undefined): boolean {
  if (!consult) return false;
  if (consult.billingOrRateLimited) return true;
  if (consult.httpStatus === 402 || consult.httpStatus === 429) return true;
  return /HTTP\s*402|HTTP\s*429|billing|payment|rate.?limit|quota/i.test(consult.setup ?? '');
}

/** Localized Parallel billing/rate-limit notice (composed from DD-230 / #167). */
export function parallelBillingFallbackWarning(httpStatus: number, language = 'en'): string {
  if (language === 'ta') {
    return (
      `எச்சரிக்கை: Parallel HTTP ${httpStatus} `
      + `(பில்லிங்/வரம்பு). சரிபார்ப்பு QuranEnc, SuttaCentral, IITK Gita Supersite, API.Bible, Sunnah.com நேரடி மூலங்களால் தொடர்கிறது. HadeethEnc மாறாது.`
    );
  }
  if (language === 'si') {
    return (
      `අනතුරු ඇඟවීම: Parallel HTTP ${httpStatus} `
      + `(බිල්/සීමාව). සත්‍යාපනය QuranEnc, SuttaCentral, IITK Gita Supersite, API.Bible, Sunnah.com සෘජු මූලාශ්‍ර හරහා ඉදිරියට යයි. HadeethEnc නොවෙනස්ව පවතී.`
    );
  }
  return (
    `Warning: Parallel returned HTTP ${httpStatus} (billing/rate limit). `
    + `Verification/lookup continues via direct primary scripture adapters `
    + `(QuranEnc, SuttaCentral, IITK Gita Supersite, API.Bible, Sunnah.com). HadeethEnc retrieval is unchanged.`
  );
}

interface SearchResultRow {
  url?: string;
  title?: string;
  excerpts?: string[];
  publish_date?: string | null;
}

interface SearchResponseBody {
  search_id?: string;
  results?: SearchResultRow[];
  warnings?: unknown;
}

function findingsFromSearch(body: SearchResponseBody): ParallelFinding[] {
  const findings: ParallelFinding[] = [];
  for (const row of body.results ?? []) {
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const excerpt = (row.excerpts ?? []).map(text => text.trim()).find(text => text.length > 20) ?? '';
    if (!url || !excerpt) continue;
    // Claim must stay distinct from excerpt: materialCoverage.discussesApplication
    // strips passage.text out of context, so an identical claim would lose keywords
    // such as "modern application".
    const discussesModernApplication = /modern application|applied today|applies today|contemporary application/i.test(excerpt);
    const claim = [
      title || 'Cited page',
      discussesModernApplication ? 'discusses modern application' : null,
      excerpt.slice(0, 160),
    ].filter(Boolean).join(' — ').slice(0, 240);
    findings.push({
      claim,
      excerpt,
      url,
      title: title || url,
      providerConfidence: null,
    });
    if (findings.length >= PARALLEL_SEARCH_MAX_RESULTS) break;
  }
  const seen = new Set<string>();
  return findings.filter(finding => {
    const key = `${finding.url}\n${finding.excerpt}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Build short keyword queries (3–6 words) from the reader question — never send the full sentence as the only query. */
export function buildParallelSearchQueries(question: string, language: string): string[] {
  const cleaned = question.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').filter(Boolean);
  const primary = words.slice(0, 6).join(' ') || cleaned.slice(0, 80);
  const queries = [primary];
  if (words.length > 6) {
    queries.push(words.slice(0, 3).concat(words.slice(-3)).join(' '));
  }
  if (language && language !== 'en') {
    queries.push(`${primary} ${language}`);
  }
  return [...new Set(queries.map(q => q.trim()).filter(Boolean))].slice(0, 3);
}

function searchObjective(question: string, taskInput?: string): string {
  const base = question.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!taskInput?.trim()) {
    return `Find primary scripture passages, classical commentary, and reputable reference pages that answer: ${base}`;
  }
  // Keep objective short — Search docs cap context; do not dump the full multi-agent brief.
  return `Find primary sources and reputable reference pages for this research question: ${base}`;
}

function cacheKeyMaterial(objective: string, searchQueries: readonly string[], mode: string): string {
  return JSON.stringify({ objective, search_queries: searchQueries, mode, max_results: PARALLEL_SEARCH_MAX_RESULTS });
}

/**
 * Low-cost Parallel Search. Never calls the Task API.
 * Hard-caps max_results at 5. Does not retry on 402 / 429 / 5xx.
 */
export async function consultParallel(input: {
  question: string;
  language: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  apiKey?: string | null;
  /** Ignored — Search is synchronous. Kept for call-site compatibility. */
  pollMs?: number;
  /**
   * Search mode only (`fast` / `basic` / `turbo`).
   * Task processors such as `pro`, `ultra`, `ultra8x`, `core`, or `pro-fast` are coerced to `fast`.
   */
  processor?: string;
  /** Optional long brief — only the question drives Search objective/queries (cost control). */
  taskInput?: string;
  /** Kept for API compatibility; Search does not emit per-agent structured reports. */
  agents?: readonly ParallelAgentBrief[];
  /** When false, skip live Parallel even if a key is present (unauthenticated routes). */
  allowLive?: boolean;
  cache?: ParallelCachePorts;
}): Promise<ParallelConsult> {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const mode = resolveParallelSearchMode(input.processor);
  const endpoint = PARALLEL_SEARCH_ENDPOINT;

  if (input.allowLive === false) {
    return {
      status: 'credentials_missing',
      liveCallMade: false,
      runId: null,
      findings: [],
      setup: 'Parallel live calls are blocked for unauthenticated requests. Direct source adapters still run.',
      processor: mode,
      durationMs: elapsed(),
      endpoint,
    };
  }

  // Tests/fixtures never read PARALLEL_API_KEY from the environment.
  // Unit tests may still inject fetchImpl + apiKey so mocked Search responses stay covered.
  const injectedClient = input.fetchImpl != null && input.apiKey !== undefined;
  if (parallelLiveCallsBlocked() && !injectedClient) {
    return {
      status: 'credentials_missing',
      liveCallMade: false,
      runId: null,
      findings: [],
      setup: 'Parallel live calls are disabled in test/fixture runs. PARALLEL_API_KEY was not used.',
      processor: mode,
      durationMs: elapsed(),
      endpoint,
    };
  }

  const apiKey = input.apiKey === undefined ? parallelApiKey() : input.apiKey;
  if (!apiKey) {
    return { status: 'credentials_missing', liveCallMade: false, runId: null, findings: [], setup: SETUP, processor: null, durationMs: elapsed(), endpoint };
  }

  const objective = searchObjective(input.question, input.taskInput);
  const searchQueries = buildParallelSearchQueries(input.question, input.language);
  const cacheQuery = cacheKeyMaterial(objective, searchQueries, mode);

  const cached = await readParallelLookupCache(cacheQuery, endpoint, input.cache);
  if (cached.hit) {
    const body = cached.response as SearchResponseBody;
    const findings = findingsFromSearch(body);
    console.info(
      `[parallel-search] cache-hit mode=${mode} findings=${findings.length} hash=${cached.queryHash.slice(0, 12)} source=${cached.source}`,
    );
    return {
      status: 'completed',
      liveCallMade: false,
      runId: typeof body.search_id === 'string' ? body.search_id : `cache_${cached.queryHash.slice(0, 16)}`,
      findings,
      agentReports: [],
      setup: null,
      processor: mode,
      durationMs: elapsed(),
      cacheHit: true,
      endpoint,
    };
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const payload = {
    objective,
    search_queries: searchQueries,
    mode,
    advanced_settings: {
      max_results: PARALLEL_SEARCH_MAX_RESULTS,
    },
  };

  try {
    console.info(`[parallel-search] LIVE mode=${mode} max_results=${PARALLEL_SEARCH_MAX_RESULTS} queries=${searchQueries.length}`);
    const created = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
      signal: input.signal,
      body: JSON.stringify(payload),
    });

    // No automatic retries on 402 / 429 / 5xx — fail once and let callers use primary adapters.
    if (!created.ok) {
      const billingOrRateLimited = created.status === 402 || created.status === 429;
      const setup = billingOrRateLimited
        ? `${parallelBillingFallbackWarning(created.status, input.language)} No Parallel finding was invented.`
        : `Parallel Search returned HTTP ${created.status}. No finding was invented.`;
      console.warn(`[parallel-search] FAIL status=${created.status} billingOrRateLimited=${billingOrRateLimited}`);
      return {
        status: 'failed',
        liveCallMade: true,
        runId: null,
        findings: [],
        setup,
        processor: mode,
        durationMs: elapsed(),
        billingOrRateLimited,
        httpStatus: created.status,
        endpoint,
      };
    }

    const body = (await created.json()) as SearchResponseBody;
    const findings = findingsFromSearch(body);
    void writeParallelLookupCache(cacheQuery, endpoint, body, input.cache);
    console.info(
      `[parallel-search] OK mode=${mode} findings=${findings.length} search_id=${body.search_id ?? 'n/a'} (cached for replay)`,
    );
    return {
      status: 'completed',
      liveCallMade: true,
      runId: typeof body.search_id === 'string' ? body.search_id : null,
      findings,
      agentReports: [],
      setup: null,
      processor: mode,
      durationMs: elapsed(),
      cacheHit: false,
      endpoint,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return {
      status: 'failed',
      liveCallMade: true,
      runId: null,
      findings: [],
      setup: err instanceof Error ? err.message : 'Parallel Search did not respond. No finding was invented.',
      processor: mode,
      durationMs: elapsed(),
      endpoint,
    };
  }
}

/**
 * Search is synchronous — there is nothing to poll.
 * Kept so engine / jobs / orchestrator call sites compile without Task API retries.
 * Never hits Parallel again (avoids billed retry loops on 402/429/5xx).
 */
export async function awaitParallelResult(input: {
  runId: string;
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  processor?: string | null;
  timeoutSec?: number;
  /** Ignored — retries disabled to stop billed loops. */
  attempts?: number;
}): Promise<ParallelConsult> {
  const started = Date.now();
  const mode = resolveParallelSearchMode(input.processor);
  if (input.signal?.aborted) {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    throw abort;
  }
  // Search results were already delivered by consultParallel. Do not re-bill or poll Task runs.
  return {
    status: 'completed',
    liveCallMade: false,
    runId: input.runId,
    findings: [],
    setup: 'Parallel Search is synchronous; no Task poll was performed.',
    processor: mode,
    durationMs: Date.now() - started,
    cacheHit: true,
    endpoint: PARALLEL_SEARCH_ENDPOINT,
  };
}

/** Legacy Task-shaped helpers retained for unit tests that parse agent report JSON. */
interface TaskRun {
  run_id?: string;
  status?: string;
  output?: { content?: unknown; basis?: BasisItem[] } | string;
  basis?: BasisItem[];
}

interface BasisItem {
  confidence?: string;
  reasoning?: string;
  citations?: { url?: string; title?: string; excerpts?: string[] }[];
}

function contentObject(body: TaskRun): Record<string, unknown> | null {
  const content = body.output && typeof body.output === 'object' ? body.output.content : body.output;
  return content && typeof content === 'object' ? content as Record<string, unknown> : null;
}

function sourceRows(value: unknown): { title: string; url: string; excerpt: string }[] {
  if (!Array.isArray(value)) return [];
  const sources: { title: string; url: string; excerpt: string }[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const excerpt = typeof record.excerpt === 'string' ? record.excerpt.trim() : '';
    const url = typeof record.url === 'string' ? record.url.trim() : '';
    const title = typeof record.title === 'string' ? record.title.trim() : '';
    if (!url || excerpt.length <= 20) continue;
    sources.push({ title: title || url, url, excerpt });
  }
  return sources;
}

/** Agent slices of one task. A report without a cited excerpt did not run. */
export function agentReportsFrom(body: TaskRun): ParallelAgentReport[] {
  const content = contentObject(body);
  const rows = content && Array.isArray(content.agents) ? content.agents : [];
  const reports: ParallelAgentReport[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    if (!id) continue;
    const sources = sourceRows(record.sources);
    const finding = typeof record.finding === 'string' ? record.finding.trim() : '';
    const ran = Boolean(finding) && sources.length > 0;
    reports.push({ id, status: ran ? 'ran' : 'not_run', finding: ran ? finding : '', sources: ran ? sources : [] });
  }
  return reports;
}

export { CONFIDENCE_NOTE, clearParallelLookupMemoryCache, PARALLEL_SEARCH_ENDPOINT };
