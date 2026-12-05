import { randomUUID } from 'node:crypto';
import type { ResearchAssignmentView, ResearchJobResponse, ResearchJobView } from '../../shared/contracts/v1.ts';
import { researchQuestionsAlign } from '../../shared/modernWorldBenchmarks.ts';
import { sanitizePodcastHostName } from '../../shared/podcastHost.ts';
import { researchFingerprint } from '../../shared/research/coordinator.ts';
import type { Lang } from '../../shared/sources.ts';
import { UpstreamError } from '../http.ts';
import { parallelRequestForDesk } from './agentConfig.ts';
import { executeResearch, publishParallelRevision, type ResearchPorts } from './engine.ts';
import { awaitParallelResult } from './parallelTask.ts';
import { defaultResearchPorts } from './ports.ts';
import { archiveResearchJob, readArchivedResearchJob } from './savedWork.ts';

interface StoredJob extends ResearchJobResponse {
  controller: AbortController;
  createdAt: number;
  fingerprint: string;
}

const jobs = new Map<string, StoredJob>();
const JOB_TTL_MS = 15 * 60_000;
const MAX_JOBS = 30;
const MAX_RUNNING = 3;

function prune(now = Date.now()) {
  for (const [id, job] of jobs) {
    if (now - job.createdAt > JOB_TTL_MS) jobs.delete(id);
  }
  while (jobs.size > MAX_JOBS) {
    const oldest = jobs.keys().next().value;
    if (!oldest) break;
    jobs.delete(oldest);
  }
}

export function clearSharedResearchJobs() {
  for (const job of jobs.values()) job.controller.abort();
  jobs.clear();
}

function persisted(stored: StoredJob): ResearchJobResponse {
  return { contractVersion: '1.0.0', job: stored.job, dossier: stored.dossier };
}

function remember(stored: StoredJob) {
  archiveResearchJob(stored.fingerprint, persisted(stored));
}

/** Publish a finished shared dossier without calling Gemini or Parallel. */
export function rememberCompletedSharedJob(response: ResearchJobResponse, assignment: ResearchAssignmentView | null): void {
  prune();
  const current = jobs.get(response.job.id);
  if (current && (current.job.status === 'running' || current.job.status === 'queued')) return;
  const fingerprint = researchFingerprint(
    response.job.question,
    response.job.language,
    assignment ?? { scope: 'knowledge', teams: [], bookId: null },
  );
  const stored: StoredJob = {
    contractVersion: '1.0.0',
    controller: new AbortController(),
    createdAt: Date.now(),
    fingerprint,
    dossier: response.dossier,
    job: { ...response.job, status: 'done' },
  };
  jobs.set(response.job.id, stored);
  remember(stored);
}

export function getSharedResearchJob(id: string): ResearchJobResponse | undefined {
  prune();
  const job = jobs.get(id);
  if (job) return persisted(job);
  return readArchivedResearchJob(id);
}

/**
 * Find an in-memory (or archived-by-id) research job whose question aligns with
 * the seven-agent query so both endpoints share the same retrieved passages.
 */
export function findSharedResearchJobByQuestion(
  question: string,
  language?: Lang,
): ResearchJobResponse | undefined {
  prune();
  const needle = question.trim();
  if (!needle) return undefined;
  let best: StoredJob | undefined;
  for (const stored of jobs.values()) {
    if (!researchQuestionsAlign(stored.job.question, needle)) continue;
    if (language && stored.job.language !== language) continue;
    if (!stored.dossier?.passages?.length) continue;
    if (!best || (stored.createdAt ?? 0) > (best.createdAt ?? 0)) best = stored;
  }
  return best ? persisted(best) : undefined;
}

export function cancelSharedResearchJob(id: string): ResearchJobResponse | undefined {
  const job = jobs.get(id);
  if (!job) return undefined;
  if (job.job.status !== 'running' && job.job.status !== 'queued') return getSharedResearchJob(id);
  job.controller.abort();
  job.job = { ...job.job, status: 'cancelled', finishedAt: new Date().toISOString() };
  remember(job);
  return getSharedResearchJob(id);
}

function keepHost(job: ResearchJobView, hostName: string | undefined): ResearchJobView {
  return hostName ? { ...job, hostName } : job;
}

export function startSharedResearchJob(
  question: string,
  language: Lang,
  ports: ResearchPorts = defaultResearchPorts(),
  options?: { assignment?: ResearchAssignmentView | null; force?: boolean; desk?: string | null; hostName?: string | null },
): string {
  prune();
  const assignment = options?.assignment ?? null;
  const fingerprint = researchFingerprint(question, language, assignment ?? { scope: 'knowledge', teams: [], bookId: null });
  if (!options?.force) {
    for (const existing of jobs.values()) {
      if (existing.fingerprint === fingerprint && existing.job.status !== 'cancelled' && existing.job.status !== 'error') return existing.job.id;
    }
  }
  let running = 0;
  for (const job of jobs.values()) {
    if (job.job.status === 'running' || job.job.status === 'queued') running += 1;
  }
  if (running >= MAX_RUNNING) throw new UpstreamError('Too many research jobs are already running.', 429);
  const id = randomUUID();
  const controller = new AbortController();
  const hostName = typeof options?.hostName === 'string' && options.hostName.trim() ? sanitizePodcastHostName(options.hostName) : undefined;
  const stored: StoredJob = {
    contractVersion: '1.0.0',
    controller,
    createdAt: Date.now(),
    fingerprint,
    dossier: null,
    job: {
      contractVersion: '1.0.0',
      id,
      question,
      language,
      subquestions: [],
      status: 'running',
      progress: { step: 'understand', completed: 0, total: 4 },
      coverage: [],
      errors: [],
      startedAt: new Date().toISOString(),
      finishedAt: null,
      timingsMs: { totalMs: 0, sources: {} },
      assignment,
      agents: [],
      hostName,
    },
  };
  jobs.set(id, stored);
  const parallel = parallelRequestForDesk(options?.desk, question, language);
  void executeResearch({
    id,
    question,
    language,
    signal: controller.signal,
    ports,
    assignment,
    parallel: parallel ?? undefined,
    onProgress: snapshot => {
      const current = jobs.get(id);
      if (!current || current.job.status === 'cancelled') return;
      if (current.job.status !== 'running' && current.job.status !== 'queued') return;
      current.job = keepHost({ ...snapshot, id, status: 'running' }, current.job.hostName);
    },
  })
    .then(result => {
      const current = jobs.get(id);
      if (!current) return;
      if (current.job.status === 'cancelled') {
        current.dossier = result.dossier;
        current.job = keepHost({ ...result.job, id, status: 'cancelled' }, current.job.hostName);
        remember(current);
        return;
      }
      current.job = keepHost(result.job, current.job.hostName);
      current.dossier = result.dossier;
      remember(current);
      const runId = result.job.parallel?.status === 'running' ? result.job.parallel.runId : null;
      if (runId) resumeParallel(id, runId);
    })
    .catch((err: unknown) => {
      const current = jobs.get(id);
      if (!current || current.job.status === 'cancelled') return;
      current.job = keepHost(
        {
          ...current.job,
          status: 'error',
          finishedAt: new Date().toISOString(),
          errors: [...current.job.errors, { provider: 'research', message: err instanceof Error ? err.message : 'Research failed.' }],
        },
        current.job.hostName,
      );
      remember(current);
    });
  return id;
}

function resumeParallel(id: string, runId: string) {
  // Search API is synchronous — consultParallel never returns status "running".
  // Keep this hook as a no-op poll that never re-bills Parallel (no Task retry loops).
  const stored = jobs.get(id);
  if (!stored) return;
  void awaitParallelResult({
    runId,
    signal: stored.controller.signal,
    attempts: 1,
    timeoutSec: 1,
  })
    .then(consult => {
      const current = jobs.get(id);
      if (!current || current.job.status === 'cancelled' || !current.dossier) return;
      if (consult.status === 'running' || consult.status === 'credentials_missing') return;
      // Empty findings from the no-op poll must not wipe the first revision.
      if (!consult.findings.length) return;
      const revised = publishParallelRevision({ job: current.job, dossier: current.dossier }, consult);
      current.job = keepHost(revised.job, current.job.hostName);
      current.dossier = revised.dossier;
      remember(current);
    })
    .catch(() => {
      /* A failed continuation leaves the first revision in place. It does not invent findings. */
    });
}
