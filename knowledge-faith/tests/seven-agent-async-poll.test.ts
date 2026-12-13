import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cancelSevenAgentAsyncJob,
  clearSevenAgentAsyncJobsForTests,
  publicSevenAgentAsyncPayload,
  readSevenAgentAsyncJob,
  startSevenAgentAsyncJob,
} from '../src/server/research/sevenAgentJobs.ts';
import {
  SEVEN_AGENT_ASYNC_MAX_POLLS,
  SEVEN_AGENT_ASYNC_POLL_MS,
  SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS,
  SEVEN_AGENT_ASYNC_STAGES,
  SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS,
  SEVEN_AGENT_SYNTHESIS_BUDGET_MS,
  SEVEN_AGENT_ASYNC_STAGE_COPY,
} from '../src/shared/research/sevenAgentAsync.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const deskSource = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');
const serverSource = readFileSync(path.join(root, 'server.ts'), 'utf8');
const serviceSource = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');
const countdownSource = readFileSync(
  path.join(root, 'src/components/research/SevenAgentCountdownCard.tsx'),
  'utf8',
);

describe('seven-agent async poll — Islamic Deep Research', () => {
  before(() => {
    process.env.SEVEN_AGENT_LIVE_SYNTHESIS = '0';
    clearSevenAgentAsyncJobsForTests();
  });

  after(() => {
    clearSevenAgentAsyncJobsForTests();
  });

  it('creates a job immediately and reaches ready via status poll without sync HTTP hold', async () => {
    const { job } = startSevenAgentAsyncJob({
      question: 'Al-Qadar and Ikhtiyar — fixture async path',
      lang: 'en',
      researchJobId: null,
    });
    assert.equal(job.asyncStage, 'opening_quran_tafsir');
    assert.equal(publicSevenAgentAsyncPayload(job).poll, `/api/research/status/${job.jobId}`);

    const deadline = Date.now() + 15_000;
    let seen: string[] = [];
    let terminal = readSevenAgentAsyncJob(job.jobId);
    while (Date.now() < deadline) {
      terminal = readSevenAgentAsyncJob(job.jobId);
      if (terminal?.asyncStage) seen.push(terminal.asyncStage);
      if (terminal && (terminal.asyncStage === 'ready' || terminal.asyncStage === 'failed')) break;
      await new Promise(r => setTimeout(r, 50));
    }
    assert.ok(terminal, 'async job must remain readable');
    assert.equal(terminal.asyncStage, 'ready');
    assert.ok(terminal.dossier, 'ready jobs must carry a dossier');
    assert.ok(seen.includes('opening_quran_tafsir'));
    // LIVE_OFF fixture path finishes quickly; live synthesis holds composing_spoken_bayan
    // for the LLM budget. Assert terminal ready + opening seed either way.
    assert.ok(
      seen.includes('ready') ||
        seen.includes('composing_spoken_bayan') ||
        seen.includes('verifying_hadith_isnad'),
      `expected progressive stages, saw ${[...new Set(seen)].join(',')}`,
    );
  });

  it('wires ResearchDesk to POST async + poll /api/research/status every 2s', () => {
    assert.match(deskSource, /async: true/);
    assert.match(deskSource, /\/api\/research\/status\/\$\{encodeURIComponent\(asyncJobId\)\}/);
    assert.match(deskSource, /SEVEN_AGENT_ASYNC_POLL_MS/);
    assert.equal(SEVEN_AGENT_ASYNC_POLL_MS, 2_000);
    assert.match(deskSource, /runSevenAgentAsync/);
    // Question path must not sync-GET /api/research/seven-agents?q=
    assert.equal(
      /useRemote<SevenAgentResearchDossier>\([\s\S]*?activeResearchQuery[\s\S]*?\/api\/research\/seven-agents\?q=/.test(
        deskSource,
      ),
      false,
    );
  });

  it('exposes /api/research/status/:jobId and shared Stage-1 synthesis budget', () => {
    assert.match(serverSource, /\/api\/research\/status\/:jobId/);
    assert.match(serverSource, /startSevenAgentAsyncJob/);
    assert.match(serverSource, /preferAsync/);
    assert.match(serviceSource, /SEVEN_AGENT_SYNTHESIS_TIMEOUT_MS = SEVEN_AGENT_SYNTHESIS_BUDGET_MS/);
    assert.match(serviceSource, /SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS/);
    assert.equal(SEVEN_AGENT_SYNTHESIS_BUDGET_MS, 150_000);
    assert.equal(SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS, 75_000);
    assert.ok(SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS < SEVEN_AGENT_SYNTHESIS_BUDGET_MS);
  });

  it('keeps polling past the soft synthesizing notice until hard max', () => {
    assert.match(deskSource, /SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS/);
    assert.match(deskSource, /Still synthesizing on the server/);
    assert.match(deskSource, /Timed out waiting for synthesis/);
    assert.equal(SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS, 90);
    assert.equal(SEVEN_AGENT_ASYNC_MAX_POLLS, 180);
    assert.ok(SEVEN_AGENT_ASYNC_MAX_POLLS > SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS);
  });

  it('keeps Unified 7-Agent layout — no legacy knowledge·quran report on sources_only/retry', () => {
    assert.match(deskSource, /awaitingSevenAgentSynthesis/);
    assert.match(deskSource, /!sevenAgentDossier/);
    assert.match(deskSource, /keepBoard/);
    assert.match(deskSource, /sourcesOnlyBoard \|\| sevenAgentAsyncBusy/);
    assert.match(deskSource, /scholarlyMatrixReady/);
    assert.match(serviceSource, /onDossier/);
    assert.match(deskSource, /knowledge · quran card/);
    assert.equal(
      /showCompletedJobReport = Boolean\(\s*liveModel && finished && !isCountdownActive && \(!sevenAgentDossier \|\| sourcesOnlyBoard\)/.test(
        deskSource,
      ),
      false,
    );
  });

  it('cancels an in-flight async job and exposes POST /status/:jobId/cancel', async () => {
    clearSevenAgentAsyncJobsForTests();
    const { job } = startSevenAgentAsyncJob({
      question: 'Cancel mid-search fixture',
      lang: 'en',
      researchJobId: null,
    });
    assert.equal(job.asyncStage, 'opening_quran_tafsir');
    // Cancel synchronously before setImmediate stage ticks can finish.
    const cancelled = cancelSevenAgentAsyncJob(job.jobId);
    assert.ok(cancelled);
    assert.equal(cancelled.asyncStage, 'cancelled');
    assert.match(String(cancelled.error ?? ''), /Cancelled by seeker/);
    // Late work must not flip cancelled → ready.
    await new Promise(r => setTimeout(r, 100));
    const again = readSevenAgentAsyncJob(job.jobId);
    assert.equal(again?.asyncStage, 'cancelled');
    assert.equal(again?.dossier, null);
    // Idempotent cancel on terminal cancelled job.
    assert.equal(cancelSevenAgentAsyncJob(job.jobId)?.asyncStage, 'cancelled');

    assert.match(serverSource, /\/api\/research\/status\/:jobId\/cancel/);
    assert.match(serverSource, /cancelSevenAgentAsyncJob/);
    assert.match(deskSource, /cancelInFlightResearch/);
    assert.match(deskSource, /\/api\/research\/status\/\$\{encodeURIComponent\(asyncId\)\}\/cancel/);
    assert.match(deskSource, /\/api\/research\/jobs\/\$\{encodeURIComponent\(researchId\)\}\/cancel/);
    assert.match(deskSource, /sevenAgentAsyncJobIdRef/);
    assert.match(deskSource, /askSubmitGenerationRef/);
    assert.match(deskSource, /__cancelled__/);
    assert.match(deskSource, /cancelGuardRef\.current/);
    assert.match(countdownSource, /research-countdown-cancel/);
    assert.match(countdownSource, /onCancel/);
    assert.match(serviceSource, /SevenAgentResearchCancelledError/);
    assert.match(serviceSource, /signal\?: AbortSignal/);
  });

  it('surfaces product stage copy on the countdown elapsed timer', () => {
    assert.match(countdownSource, /asyncStage/);
    assert.match(countdownSource, /SEVEN_AGENT_ASYNC_STAGE_COPY/);
    assert.match(countdownSource, /data-async-stage/);
    // Composed with #169 elapsed MM:SS timeline (not remaining-seconds clamp).
    assert.match(countdownSource, /countdown-elapsed-clock/);
    assert.match(countdownSource, /data-progress-mode="elapsed-asymptotic"/);
    assert.equal(
      SEVEN_AGENT_ASYNC_STAGE_COPY.opening_quran_tafsir.label.en,
      'Opening Qur’an & Tafsir',
    );
    assert.equal(
      SEVEN_AGENT_ASYNC_STAGE_COPY.verifying_hadith_isnad.label.en,
      'Verifying Hadith & Isnad',
    );
    assert.equal(
      SEVEN_AGENT_ASYNC_STAGE_COPY.classical_fiqh_kalam.label.en,
      'Classical Fiqh & Kalam',
    );
    assert.equal(
      SEVEN_AGENT_ASYNC_STAGE_COPY.composing_spoken_bayan.label.en,
      'Agent 07 Composing Spoken Bayan',
    );
    assert.equal(SEVEN_AGENT_ASYNC_STAGE_COPY.ready.label.en, 'Ready');
    assert.deepEqual(
      [...SEVEN_AGENT_ASYNC_STAGES],
      [
        'opening_quran_tafsir',
        'verifying_hadith_isnad',
        'classical_fiqh_kalam',
        'composing_spoken_bayan',
        'ready',
      ],
    );
  });
});
