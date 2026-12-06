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
import { runSevenAgentResearch } from '../sevenAgentService.ts';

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
  const next: SevenAgentAsyncJobRecord = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  jobs.set(jobId, next);
  return next;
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

async function advanceStages(
  jobId: string,
  run: () => Promise<SevenAgentResearchDossier>,
): Promise<SevenAgentResearchDossier> {
  publish(jobId, { asyncStage: 'opening_quran_tafsir', error: null });
  // Yield so the first poll can observe Opening Qur'an & Tafsir before retrieval work.
  await new Promise<void>(resolve => setImmediate(resolve));

  publish(jobId, { asyncStage: 'verifying_hadith_isnad' });
  await new Promise<void>(resolve => setImmediate(resolve));

  publish(jobId, { asyncStage: 'classical_fiqh_kalam' });
  await new Promise<void>(resolve => setImmediate(resolve));

  publish(jobId, { asyncStage: 'composing_spoken_bayan' });
  const dossier = await run();
  return dossier;
}

export function startSevenAgentAsyncJob(input: {
  question: string;
  lang: Lang;
  researchJobId?: string | null;
}): { job: SevenAgentAsyncJobRecord; created: boolean } {
  prune();
  const jobId = randomUUID();
  const startedAt = Date.now();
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
  };
  jobs.set(jobId, seed);

  const work = (async () => {
    try {
      const dossier = await advanceStages(jobId, () =>
        runSevenAgentResearch(input.question, input.lang, {
          jobId: input.researchJobId?.trim() || null,
          onAsyncStage: stage => {
            if (SEVEN_AGENT_ASYNC_TERMINAL.has(stage)) return;
            publish(jobId, { asyncStage: stage });
          },
        }),
      );
      publish(jobId, {
        asyncStage: 'ready',
        dossier,
        error: null,
      });
      // Stage-2 complete → background Google TTS + ffmpeg premix for Card B (zero start delay).
      // Never premix sources_only / unavailable placeholder boards (paid TTS guard).
      const status = String(dossier.status || '').toLowerCase();
      const allowPremix =
        dossier.roundtableTurns?.length
        && status !== 'sources_only'
        && status !== 'unavailable';
      if (allowPremix) {
        scheduleRoundtablePremix({
          turns: dossier.roundtableTurns,
          lang: input.lang,
          dossierId: dossier.id,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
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
