/**
 * HTTP routes for opt-in Comparative Research (feature-flagged).
 * POST may return 202 + runId for progressive stage polling via GET.
 */

import { randomUUID } from 'node:crypto';
import express from 'express';
import {
  comparativeResearchEnabled,
  emptyComparativeMeta,
  suggestTraditionsFromQuestion,
  type FaithTradition,
  type IslamicDomainId,
} from '../../../shared/research/comparative.ts';
import type { Request } from 'express';
import { UpstreamError } from '../../http.ts';
import { getRequestSeeker } from '../../seekerAuth.ts';
import { defaultResearchPorts } from '../ports.ts';
import { buildSourceRegistry, registryPublicSummary } from '../sources/registry.ts';
import { mixComparativeEpisode } from '../../audio/comparativeEpisodeMix.ts';
import { normalizeComparativeSpeakerLabel } from '../../audio/comparativeStudioVoices.ts';
import { synthesizeHadithVoice } from '../../elevenlabsTts.ts';
import { comparativeHadithVoiceProfileForSpeaker } from '../../../shared/geminiVoices.ts';
import { archiveComparativeRun, readComparativeRun } from './archive.ts';
import { ensureGuaranteedStudioCues } from './dossierWriter.ts';
import { runComparativeResearch, type ComparativeRunResult } from './orchestrator.ts';

function ownerFromRequest(req: Request): string | null {
  const seeker = getRequestSeeker(req);
  return seeker?.id ?? null;
}

const TRADITIONS: FaithTradition[] = ['islam', 'christianity', 'hinduism', 'buddhism'];
const DOMAINS: IslamicDomainId[] = ['hadith', 'quran', 'fiqh', 'seerah', 'knowledge'];

/** In-flight async jobs so duplicate POSTs do not double-run. */
const inflight = new Map<string, Promise<ComparativeRunResult>>();

function text(value: unknown, max: number): string {
  return (typeof value === 'string' ? value.trim() : '').slice(0, max);
}

/** Split long turns so synthesizeHadithVoice (2800-char hard slice) does not drop tails. */
export function chunkSpeechForTts(raw: string, maxChars = 2500): string[] {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];
  const chunks: string[] = [];
  let remaining = cleaned;
  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars);
    const breakAt = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
      window.lastIndexOf('। '),
      window.lastIndexOf(' '),
    );
    const cut = breakAt > maxChars * 0.4 ? breakAt + 1 : maxChars;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function parseTraditions(raw: unknown): FaithTradition[] {
  if (!Array.isArray(raw)) return [];
  const out: FaithTradition[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && TRADITIONS.includes(item as FaithTradition)) {
      out.push(item as FaithTradition);
    }
  }
  return [...new Set(out)];
}

function parseLang(raw: unknown): 'en' | 'ta' | 'si' {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : 'en';
  if (v === 'ta' || v === 'si') return v;
  return 'en';
}

function publicJobPayload(result: ComparativeRunResult) {
  return {
    contractVersion: '1.0.0',
    researchMode: 'comparative' as const,
    runId: result.runId,
    question: result.question,
    language: result.language,
    traditions: result.meta.traditions,
    islamicDomain: result.meta.islamicDomain,
    asyncStage: result.meta.asyncStage,
    roles: result.meta.roles,
    comparativeRoleCounts: {
      completed: result.meta.completedRoleCount,
      applicable: result.meta.applicableRoleCount,
    },
    pipelineStatuses: {
      research: result.meta.researchStatus,
      scriptCheck: result.meta.scriptCheckStatus,
      audio: result.meta.audioStatus,
      humanReview: result.meta.humanReviewStatus,
    },
    scriptCheck: result.meta.scriptCheck,
    personalPlaybackUnlocked: result.personalPlaybackUnlocked,
    publicShareBlocked: result.meta.publicShareBlocked,
    episode: {
      scriptText: result.episode.scriptText,
      showNotes: result.episode.showNotes,
      spokenLines: result.episode.spokenLines,
      studioCues: result.episode.studioCues ?? [],
      dossier: result.episode.dossier,
      synthesisOrigin: result.episode.synthesisOrigin,
    },
    evidence: result.evidence,
    findings: result.findings,
    audioRenderKey: result.audioRenderKey,
    limitations: result.limitations,
    /** Role counts must never be read as verification. */
    verificationNote:
      'Completed/applicable role counts do not imply verification. Only the Independent Automated Verifier (Role 7) script check does.',
  };
}

export function comparativeResearchRouter(deps?: {
  requireAuth?: express.RequestHandler;
  /** Optional daily spend guard for Parallel-triggering comparative jobs. */
  dailyLimiter?: express.RequestHandler;
  fixtureModeDefault?: boolean;
}): express.Router {
  const router = express.Router();
  const auth = deps?.requireAuth ?? ((_req, _res, next) => next());
  const daily = deps?.dailyLimiter ?? ((_req, _res, next) => next());

  router.get('/api/research/comparative/status', (_req, res) => {
    res.json({
      enabled: comparativeResearchEnabled(),
      flag: 'DD_COMPARATIVE_RESEARCH',
      traditions: TRADITIONS,
      note: 'Islamic-only behaviour is unchanged when the flag is off or researchMode is islamic.',
    });
  });

  router.get('/api/research/comparative/sources', (_req, res) => {
    if (!comparativeResearchEnabled()) throw new UpstreamError('Comparative Research is disabled.', 404);
    const registry = buildSourceRegistry();
    res.json({ sources: registryPublicSummary(registry) });
  });

  router.post('/api/research/comparative/suggest', auth, (req, res, next) => {
    try {
      if (!comparativeResearchEnabled()) throw new UpstreamError('Comparative Research is disabled.', 404);
      const question = text(req.body?.question, 4000);
      if (!question) throw new UpstreamError('question is required', 400);
      res.json({
        suggestions: suggestTraditionsFromQuestion(question),
        retainedQuestion: question,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/research/comparative/jobs', auth, daily, async (req, res, next) => {
    try {
      if (!comparativeResearchEnabled()) throw new UpstreamError('Comparative Research is disabled.', 404);
      const question = text(req.body?.question, 4000);
      if (!question) throw new UpstreamError('question is required', 400);
      const language = parseLang(req.body?.lang ?? req.body?.language);
      let traditions = parseTraditions(req.body?.traditions);
      if (!traditions.length) traditions = suggestTraditionsFromQuestion(question);
      if (!traditions.includes('islam')) traditions = ['islam', ...traditions];
      const domainRaw = typeof req.body?.islamicDomain === 'string' ? req.body.islamicDomain : null;
      const islamicDomain = domainRaw && DOMAINS.includes(domainRaw as IslamicDomainId) ? (domainRaw as IslamicDomainId) : null;
      // Owner always comes from the authenticated seeker — never from a client-supplied body field.
      const ownerScope = ownerFromRequest(req);
      // Fixture mode only when explicitly requested in test/demo contexts — not by default for end users.
      const fixtureMode =
        (req.body?.fixtureMode === true
          && (deps?.fixtureModeDefault === true
            || process.env.NODE_TEST_CONTEXT === '1'
            || process.env.DD_COMPARATIVE_FIXTURE_DEMO === '1'))
        || (deps?.fixtureModeDefault === true && process.env.NODE_TEST_CONTEXT === '1');
      const ports = fixtureMode ? undefined : defaultResearchPorts();
      const preferAsync = req.body?.async === true || req.query.async === '1';
      const runId = randomUUID();

      const runOpts = {
        runId,
        question,
        language,
        traditions,
        islamicDomain,
        ownerScope,
        fixtureMode,
        ports,
        forceVerifierTimeout: req.body?.forceVerifierTimeout === true && process.env.NODE_TEST_CONTEXT === '1',
        forceVerifierOutage: req.body?.forceVerifierOutage === true && process.env.NODE_TEST_CONTEXT === '1',
      };

      if (preferAsync) {
        // Seed archive so the first poll sees planning immediately.
        archiveComparativeRun({
          runId,
          question,
          language,
          meta: {
            ...emptyComparativeMeta({
              researchMode: 'comparative',
              traditions,
              islamicDomain,
              ownerScope,
            }),
            asyncStage: 'planning',
            researchStatus: 'running',
          },
          evidence: [],
          findings: [],
          episode: {
            scriptText: '',
            showNotes: '',
            spokenLines: [],
            studioCues: [],
            claims: [],
            dossier: { executiveVerdict: '', sections: [], islamicSynthesis: '', markdown: '' },
            synthesisOrigin: 'deterministic_fallback',
          },
          personalPlaybackUnlocked: false,
          audioRenderKey: null,
          limitations: [],
        });

        const work = runComparativeResearch(runOpts).finally(() => {
          inflight.delete(runId);
        });
        inflight.set(runId, work);
        // Do not await — client polls GET for stage updates.
        void work.catch(err => {
          console.error('Comparative async job failed:', (err as Error)?.message ?? err);
        });

        res.status(202).json({
          contractVersion: '1.0.0',
          researchMode: 'comparative',
          runId,
          question,
          language,
          traditions,
          asyncStage: 'planning',
          personalPlaybackUnlocked: false,
          verificationNote:
            'Completed/applicable role counts do not imply verification. Only the Independent Automated Verifier (Role 7) script check does.',
          poll: `/api/research/comparative/jobs/${runId}`,
        });
        return;
      }

      const result = await runComparativeResearch(runOpts);
      archiveComparativeRun(result);
      res.status(201).json(publicJobPayload(result));
    } catch (error) {
      next(error);
    }
  });

  router.get('/api/research/comparative/jobs/:id', auth, (req, res, next) => {
    try {
      if (!comparativeResearchEnabled()) throw new UpstreamError('Comparative Research is disabled.', 404);
      const found = readComparativeRun(String(req.params.id));
      if (!found) throw new UpstreamError('Comparative run not found.', 404);
      const requester = ownerFromRequest(req);
      // Personal comparative runs are owner-scoped; publicShareBlocked never means world-readable.
      if (found.meta.ownerScope && found.meta.ownerScope !== requester) {
        throw new UpstreamError('This comparative run belongs to another account.', 403);
      }
      if (!found.meta.ownerScope && !requester && process.env.ALLOW_UNAUTHENTICATED_RESEARCH_FOR_TESTS !== '1') {
        throw new UpstreamError('Authentication required to read comparative runs.', 401);
      }
      res.json(publicJobPayload(found));
    } catch (error) {
      next(error);
    }
  });

  /**
   * Studio mix: synthesize distinct multi-voice TTS clips + overlay cached SFX / vocal-duff bed.
   * Requires Role-7 unlock. Returns mastered MP3/WAV + mix report (never reads [SFX:] aloud).
   */
  router.post('/api/research/comparative/jobs/:id/studio-mix', auth, async (req, res, next) => {
    try {
      if (!comparativeResearchEnabled()) throw new UpstreamError('Comparative Research is disabled.', 404);
      const found = readComparativeRun(String(req.params.id));
      if (!found) throw new UpstreamError('Comparative run not found.', 404);
      const requester = ownerFromRequest(req);
      if (found.meta.ownerScope && found.meta.ownerScope !== requester) {
        throw new UpstreamError('This comparative run belongs to another account.', 403);
      }
      // Match job GET: anonymous callers cannot mix ownerless unlocked runs (paid TTS).
      if (!found.meta.ownerScope && !requester && process.env.ALLOW_UNAUTHENTICATED_RESEARCH_FOR_TESTS !== '1') {
        throw new UpstreamError('Authentication required to mix comparative studio audio.', 401);
      }
      if (!found.personalPlaybackUnlocked) {
        throw new UpstreamError('Studio mix locked until Role 7 script check passes.', 403);
      }
      const lines = found.episode.spokenLines ?? [];
      if (!lines.length) throw new UpstreamError('No spoken lines to mix.', 400);

      const clips = [];
      for (const line of lines) {
        // Legacy saved episodes used "Brother Feroz (Host)" — keep comparative cast.
        const speaker = normalizeComparativeSpeakerLabel(line.speaker);
        const profile = comparativeHadithVoiceProfileForSpeaker(speaker);
        // synthesizeHadithVoice truncates at ~2800 chars — chunk long turns like line-by-line TTS.
        const chunks = chunkSpeechForTts(line.text);
        for (let i = 0; i < chunks.length; i++) {
          const voice = await synthesizeHadithVoice({
            text: chunks[i]!,
            lang: found.language,
            voiceProfile: profile,
            speaker,
            modelId: 'eleven_multilingual_v2',
          });
          clips.push({
            // Keep the base line id on the first chunk so studio cues with
            // beforeLineId still resolve; later chunks use #n suffixes.
            lineId: i === 0 ? line.id : `${line.id}#${i + 1}`,
            speaker,
            audioBase64: voice.audioBase64,
            mimeType: voice.mimeType,
          });
        }
      }

      const mix = await mixComparativeEpisode({
        clips,
        cues: ensureGuaranteedStudioCues(found.episode.studioCues ?? [], lines),
      });
      res.json({
        runId: found.runId,
        personalPlaybackUnlocked: true,
        voiceCast: clips.map(c => ({
          lineId: c.lineId,
          speaker: c.speaker,
        })),
        mix,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
