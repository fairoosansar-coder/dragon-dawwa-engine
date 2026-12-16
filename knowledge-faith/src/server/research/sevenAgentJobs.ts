/**
 * In-memory Islamic Deep Research (7-Agent) async jobs.
 * Create returns immediately; clients poll /api/research/status/:jobId.
 */

import { randomUUID } from 'node:crypto';
import type { Lang } from '../../shared/sources.ts';
import type { SevenAgentResearchDossier } from '../../shared/sevenAgentTypes.ts';
import {
  SEVEN_AGENT_ASYNC_TERMINAL,
  type SevenAgentAsyncStage,
} from '../../shared/research/sevenAgentAsync.ts';
import { scheduleRoundtablePremix } from '../audio/roundtablePremix.ts';
import { shouldSkipPaidStudioMix } from '../../shared/research/dossierLanguage.ts';
import {
  isSevenAgentResearchCancelled,
  runSevenAgentResearch,
} from '../sevenAgentService.ts';
import { recordCompletedResearchForAudit } from './platformAuditIndex.ts';

const MAX_JOBS = 40;
const TTL_MS = 15 * 60 * 1000;

export type SevenAgentAsyncJobRecord = {
  jobId: string;
  question: string;
  lang: Lang;
  researchJobId: string | null;
  asyncStage: SevenAgentAsyncStage;
  startedAt: number;
  updatedAt: number;
  dossier: SevenAgentResearchDossier | null;
  error: string | null;
  controller: AbortController;
};

const jobs = new Map<string, SevenAgentAsyncJobRecord>();
const inflight = new Map<string, Promise<void>>();

function prune(): void {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (now - job.updatedAt > TTL_MS) {
      jobs.delete(id);
      inflight.delete(id);
    }
  }
  while (jobs.size > MAX_JOBS) {
    const oldest = [...jobs.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
    if (!oldest) break;
    jobs.delete(oldest[0]);
    inflight.delete(oldest[0]);
  }
}

function publish(jobId: string, patch: Partial<SevenAgentAsyncJobRecord>): SevenAgentAsyncJobRecord {
  const current = jobs.get(jobId);
  if (!current) {
    throw new Error(`Seven-agent async job missing: ${jobId}`);
  }
  // Never overwrite a seeker cancel with a late stage / ready publish.
  if (current.asyncStage === 'cancelled' && patch.asyncStage && patch.asyncStage !== 'cancelled') {
    return current;
  }
  const next: SevenAgentAsyncJobRecord = {
    ...current,
    ...patch,
    // Preserve the abort controller unless an explicit replacement is passed.
    controller: patch.controller ?? current.controller,
    updatedAt: Date.now(),
  };
  jobs.set(jobId, next);
  return next;
}

function isCancelled(jobId: string): boolean {
  const current = jobs.get(jobId);
  return !current || current.asyncStage === 'cancelled' || current.controller.signal.aborted;
}

export function readSevenAgentAsyncJob(jobId: string): SevenAgentAsyncJobRecord | undefined {
  prune();
  return jobs.get(jobId);
}

export function clearSevenAgentAsyncJobsForTests(): void {
  jobs.clear();
  inflight.clear();
}

export function publicSevenAgentAsyncPayload(job: SevenAgentAsyncJobRecord) {
  return {
    jobId: job.jobId,
    question: job.question,
    lang: job.lang,
    researchJobId: job.researchJobId,
    asyncStage: job.asyncStage,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt,
    elapsedMs: Math.max(0, Date.now() - job.startedAt),
    error: job.error,
    dossier: job.dossier,
    poll: `/api/research/status/${job.jobId}`,
  };
}

/**
 * Abort an in-flight Islamic Deep Research async job and mark it cancelled.
 * Idempotent for already-terminal jobs.
 */
export function cancelSevenAgentAsyncJob(jobId: string): SevenAgentAsyncJobRecord | undefined {
  prune();
  const job = jobs.get(jobId);
  if (!job) return undefined;
  // Already terminal (ready / failed / cancelled) — leave status as-is.
  if (SEVEN_AGENT_ASYNC_TERMINAL.has(job.asyncStage)) return job;
  if (!job.controller.signal.aborted) {
    job.controller.abort();
  }
  return publish(jobId, {
    asyncStage: 'cancelled',
    error: 'Cancelled by seeker.',
    dossier: null,
  });
}

async function advanceStages(
  jobId: string,
  run: () => Promise<SevenAgentResearchDossier>,
): Promise<SevenAgentResearchDossier | null> {
  if (isCancelled(jobId)) return null;
  publish(jobId, { asyncStage: 'opening_quran_tafsir', error: null });
  // Yield so the first poll can observe Opening Qur'an & Tafsir before retrieval work.
  await new Promise<void>(resolve => setImmediate(resolve));
  if (isCancelled(jobId)) return null;

  publish(jobId, { asyncStage: 'verifying_hadith_isnad' });
  await new Promise<void>(resolve => setImmediate(resolve));
  if (isCancelled(jobId)) return null;

  publish(jobId, { asyncStage: 'classical_fiqh_kalam' });
  await new Promise<void>(resolve => setImmediate(resolve));
  if (isCancelled(jobId)) return null;

  publish(jobId, { asyncStage: 'composing_spoken_bayan' });
  if (isCancelled(jobId)) return null;
  const dossier = await run();
  if (isCancelled(jobId)) return null;
  return dossier;
}

export function startSevenAgentAsyncJob(input: {
  question: string;
  lang: Lang;
  researchJobId?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  researchScope?: string;
}): { job: SevenAgentAsyncJobRecord; created: boolean } {
  prune();
  const jobId = randomUUID();
  const startedAt = Date.now();
  const controller = new AbortController();
  const seed: SevenAgentAsyncJobRecord = {
    jobId,
    question: input.question,
    lang: input.lang,
    researchJobId: input.researchJobId?.trim() || null,
    asyncStage: 'opening_quran_tafsir',
    startedAt,
    updatedAt: startedAt,
    dossier: null,
    error: null,
    controller,
  };
  jobs.set(jobId, seed);

  const work = (async () => {
    let lastDossier: SevenAgentResearchDossier | null = null;
    const finishReady = (dossier: SevenAgentResearchDossier) => {
      if (isCancelled(jobId)) return;
      publish(jobId, {
        asyncStage: 'ready',
        dossier,
        error: null,
      });
      // Durable Platform Audit row — every completed research, not only Save.
      recordCompletedResearchForAudit({
        dossier,
        userId: input.userId,
        userEmail: input.userEmail,
        researchScope: input.researchScope || 'islamic',
      });
      // Stage-7 scripts complete → background Google TTS + ffmpeg premix for Card B.
      // Never premix sources_only / unavailable placeholder boards (paid TTS guard).
      const status = String(dossier.status || '').toLowerCase();
      const allowPremix =
        dossier.roundtableTurns?.length
        && status !== 'sources_only'
        && status !== 'unavailable'
        && !shouldSkipPaidStudioMix(dossier, input.lang);
      if (allowPremix) {
        scheduleRoundtablePremix({
          turns: dossier.roundtableTurns,
          lang: input.lang,
          dossierId: dossier.id,
          retrievedPassages: dossier.retrievedPassages,
        });
      }
    };
    try {
      const dossier = await advanceStages(jobId, () =>
        runSevenAgentResearch(input.question, input.lang, {
          jobId: input.researchJobId?.trim() || null,
          ownerId: input.userId,
          signal: controller.signal,
          onAsyncStage: stage => {
            if (isCancelled(jobId)) return;
            if (SEVEN_AGENT_ASYNC_TERMINAL.has(stage)) return;
            publish(jobId, { asyncStage: stage });
          },
          onDossier: partial => {
            if (isCancelled(jobId)) return;
            lastDossier = partial;
            // Unlock the 7-Agent matrix while Stage-7 cards still run in the background.
            publish(jobId, { dossier: partial });
          },
        }),
      );
      if (!dossier || isCancelled(jobId)) return;
      lastDossier = dossier;
      finishReady(dossier);
      return;
    } catch (err) {
      if (isCancelled(jobId) || isSevenAgentResearchCancelled(err, jobs.get(jobId)?.controller.signal)) {
        if (!isCancelled(jobId)) {
          publish(jobId, {
            asyncStage: 'cancelled',
            error: 'Cancelled by seeker.',
            dossier: null,
          });
        }
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      // Never leave the job running at 96% — complete with the Stage-1 dossier + fallback scripts.
      if (lastDossier) {
        console.error('[seven-agent-async-stage7-fallback]', { jobId, error: message });
        const prior = lastDossier.pipelineTiming;
        finishReady({
          ...lastDossier,
          pipelineTiming: {
            totalMs: prior?.totalMs ?? Math.max(0, Date.now() - startedAt),
            stage1Ms: prior?.stage1Ms ?? 0,
            stage7Ms: prior?.stage7Ms ?? 0,
            fallbackReason: prior?.fallbackReason || `Stage 7 error — ${message.slice(0, 160)}`,
            bayanSource: prior?.bayanSource ?? 'fallback',
            roundtableSource: prior?.roundtableSource ?? 'fallback',
            stage7Complete: true,
          },
        });
        return;
      }
      console.error('[seven-agent-async-failed]', { jobId, error: message });
      publish(jobId, {
        asyncStage: 'failed',
        error: message.slice(0, 400),
        dossier: null,
      });
    } finally {
      inflight.delete(jobId);
    }
  })();

  inflight.set(jobId, work);
  void work;
  return { job: seed, created: true };
}
