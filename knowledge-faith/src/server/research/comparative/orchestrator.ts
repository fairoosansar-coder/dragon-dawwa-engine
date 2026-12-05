/**
 * 7-role Comparative Research orchestrator.
 * Roles 2–5 run concurrently for selected traditions; non-selected marked "Not needed".
 * Role counts never imply verification — Role 7 runs independently after Role 6.
 * Persists progressive async stages for UI polling.
 */

import { randomUUID } from 'node:crypto';
import {
  COMPARATIVE_ROLE_LABELS,
  TRADITION_LABELS,
  centralClaimPassageChunk,
  emptyComparativeMeta,
  evidenceRevisionDigest,
  fitCentralClaimChunks,
  quoteWithoutMidSentenceTruncate,
  scriptDigest,
  type ComparativeAsyncStage,
  type ComparativeJobMeta,
  type ComparativeRoleId,
  type ComparativeRoleStatus,
  type ComparativeEvidenceRecord,
  type ComparativeScholarlyDossier,
  type FaithTradition,
  type IslamicDomainId,
  type MaterialClaimLink,
  type ResearchMode,
} from '../../../shared/research/comparative.ts';
import { auditCanonicalBounds } from '../../../shared/research/canonicalBounds.ts';
import type { ResearchPorts } from '../engine.ts';
import { buildSourceRegistry, type SourceRegistry } from '../sources/registry.ts';
import { archiveComparativeRun } from './archive.ts';
import {
  writeComparativeEpisode,
  type ComparativeEpisodeDraft,
} from './dossierWriter.ts';
import { audioRenderIdentity, releaseJobClaim, tryClaimJob } from './jobClaim.ts';
import {
  isScriptCheckCurrent,
  reportRevisionFrom,
  runIndependentScriptCheck,
  type SpokenLineForCheck,
} from './scriptVerifier.ts';

export interface ComparativeRunRequest {
  question: string;
  language: 'en' | 'ta' | 'si';
  traditions: FaithTradition[];
  islamicDomain?: IslamicDomainId | null;
  ownerScope?: string | null;
  fixtureMode?: boolean;
  workerId?: string;
  /** Pre-allocated run id (async HTTP path). */
  runId?: string;
  /** Test hooks */
  forceVerifierTimeout?: boolean;
  forceVerifierOutage?: boolean;
  ports?: ResearchPorts;
  registry?: SourceRegistry;
  signal?: AbortSignal;
  /** Called whenever the progressive stage advances (for archive/UI polling). */
  onStage?: (snapshot: ComparativeRunResult) => void;
}

export interface ComparativeRoleFinding {
  roleId: ComparativeRoleId;
  tradition: FaithTradition | 'meta' | 'comparative';
  status: ComparativeRoleStatus['status'];
  summary: string;
  evidenceIds: string[];
}

export type { ComparativeEpisodeDraft };

export interface ComparativeRunResult {
  runId: string;
  question: string;
  language: 'en' | 'ta' | 'si';
  meta: ComparativeJobMeta;
  evidence: ComparativeEvidenceRecord[];
  findings: ComparativeRoleFinding[];
  episode: ComparativeEpisodeDraft;
  personalPlaybackUnlocked: boolean;
  audioRenderKey: string | null;
  limitations: string[];
}

function roleStatus(
  id: ComparativeRoleId,
  status: ComparativeRoleStatus['status'],
  applicable: boolean,
  detail: string,
): ComparativeRoleStatus {
  return {
    id,
    label: COMPARATIVE_ROLE_LABELS[id],
    status,
    applicable,
    detail,
    completedAt: status === 'completed' || status === 'failed' || status === 'not_needed' ? new Date().toISOString() : null,
  };
}

function ensureIslam(traditions: FaithTradition[]): FaithTradition[] {
  const unique = [...new Set(traditions)];
  if (!unique.includes('islam')) unique.unshift('islam');
  return unique;
}

function researcherRoleFor(tradition: FaithTradition): ComparativeRoleId {
  switch (tradition) {
    case 'islam':
      return 'islamic_researcher';
    case 'christianity':
      return 'christian_researcher';
    case 'hinduism':
      return 'hindu_researcher';
    case 'buddhism':
      return 'buddhist_researcher';
  }
}

function plannerSummary(question: string, traditions: FaithTradition[], language: 'en' | 'ta' | 'si'): string {
  const falsePremise = /\b(?:all|every)\s+(?:christians|hindus|buddhists|muslims)\b/i.test(question)
    ? ' Flagged a possible over-general premise; researchers must stay within named schools/sources.'
    : '';
  const bounds = auditCanonicalBounds(question);
  const boundsFlag = bounds.hasInvalidCitation
    ? ` ${bounds.noticeBlock[language] || bounds.noticeBlock.en} Do not open keyword/thematic substitutes as answers to these fake citations.`
    : '';
  return [
    `Question retained: “${question.trim()}”.`,
    `Scope: Islam + ${traditions.filter(t => t !== 'islam').map(t => TRADITION_LABELS[t]).join(', ') || 'no other tradition'}.`,
    `Output language: ${language} (independent of input language).`,
    'Evidence required: primary-text locators for each selected tradition before comparative inference.',
    falsePremise,
    boundsFlag,
  ].join(' ');
}

function buildClaims(
  evidence: ComparativeEvidenceRecord[],
  traditions: FaithTradition[],
  question: string,
): MaterialClaimLink[] {
  const byTradition = new Map<FaithTradition, ComparativeEvidenceRecord[]>();
  for (const record of evidence) {
    const list = byTradition.get(record.tradition) ?? [];
    list.push(record);
    byTradition.set(record.tradition, list);
  }
  const claims: MaterialClaimLink[] = [];
  for (const tradition of traditions) {
    const records = byTradition.get(tradition) ?? [];
    if (!records.length) {
      claims.push({
        claimId: `claim:${tradition}:missing`,
        claimText: `${TRADITION_LABELS[tradition]} primary text for this question`,
        tradition,
        evidenceIds: [],
        spokenLineIds: [],
        support: 'insufficient',
        note: 'No primary edition opened for this tradition.',
      });
      continue;
    }
    const record = records[0]!;
    claims.push({
      claimId: `claim:${tradition}:${record.locator}`,
      // Full quote for tradition claims — never mid-sentence truncate.
      claimText: quoteWithoutMidSentenceTruncate(record.permittedExcerpt),
      tradition,
      evidenceIds: records.map(r => r.id),
      spokenLineIds: [`line:${tradition}`],
      support: 'supported',
      note: `Bound to ${records.map(r => `${r.work} ${r.locator}`).join('; ')}`,
    });
  }
  if (traditions.length >= 2 && evidence.length >= 2) {
    // Full chunks only — never mid-chunk truncate claimText while keeping extra evidenceIds.
    const primary = evidence.slice(0, 4);
    const allChunks = primary.map(r => centralClaimPassageChunk(r.locator, r.permittedExcerpt));
    const fittedChunks = fitCentralClaimChunks(allChunks);
    const included = primary.slice(0, fittedChunks.length);
    const claimText =
      fittedChunks.join(' · ')
      || included.map(r => r.locator.split(/\s*·\s*/)[0]!).join(' · ')
      || primary.map(r => r.locator.split(/\s*·\s*/)[0]!).join(' · ');
    claims.push({
      claimId: 'claim:comparative:central',
      claimText,
      tradition: 'comparative',
      evidenceIds: included.map(r => r.id),
      spokenLineIds: included.map(r => `line:${r.tradition}`),
      support: 'supported',
      note: `Central comparison grounded in opened locators (${included
        .map(r => `${r.work} ${r.locator}`)
        .join('; ')}). Question retained separately: ${quoteWithoutMidSentenceTruncate(question.trim(), 200)}`,
    });
  }
  return claims;
}

function tallyRoles(roles: ComparativeRoleStatus[]): Pick<ComparativeJobMeta, 'completedRoleCount' | 'applicableRoleCount'> {
  const applicable = roles.filter(r => r.applicable);
  const completed = applicable.filter(r => r.status === 'completed' || r.status === 'failed' || r.status === 'not_needed');
  return { completedRoleCount: completed.length, applicableRoleCount: applicable.length };
}

function emptyEpisode(): ComparativeEpisodeDraft {
  return {
    scriptText: '',
    showNotes: '',
    spokenLines: [] as SpokenLineForCheck[],
    studioCues: [],
    claims: [],
    dossier: {
      executiveVerdict: '',
      sections: [],
      islamicSynthesis: '',
      markdown: '',
    } satisfies ComparativeScholarlyDossier,
    synthesisOrigin: 'deterministic_fallback',
  };
}

function snapshotResult(input: {
  runId: string;
  question: string;
  language: 'en' | 'ta' | 'si';
  traditions: FaithTradition[];
  islamicDomain: IslamicDomainId | null;
  ownerScope: string | null;
  asyncStage: ComparativeAsyncStage;
  roles: ComparativeRoleStatus[];
  evidence: ComparativeEvidenceRecord[];
  findings: ComparativeRoleFinding[];
  episode: ComparativeEpisodeDraft;
  limitations: string[];
  personalPlaybackUnlocked?: boolean;
  audioRenderKey?: string | null;
  scriptCheck?: ComparativeJobMeta['scriptCheck'];
  scriptCheckStatus?: ComparativeJobMeta['scriptCheckStatus'];
  researchStatus?: ComparativeJobMeta['researchStatus'];
  audioStatus?: ComparativeJobMeta['audioStatus'];
}): ComparativeRunResult {
  const tallies = tallyRoles(input.roles);
  const meta: ComparativeJobMeta = {
    ...emptyComparativeMeta({
      researchMode: 'comparative' satisfies ResearchMode,
      traditions: input.traditions,
      islamicDomain: input.islamicDomain,
      ownerScope: input.ownerScope,
    }),
    roles: input.roles,
    ...tallies,
    asyncStage: input.asyncStage,
    researchStatus: input.researchStatus ?? (input.asyncStage === 'planning' || input.asyncStage === 'retrieving_sources' ? 'running' : 'done'),
    scriptCheckStatus: input.scriptCheckStatus ?? 'idle',
    scriptCheck: input.scriptCheck ?? null,
    audioStatus: input.audioStatus ?? 'idle',
    humanReviewStatus: 'not_recorded',
    personalPlaybackUnlocked: Boolean(input.personalPlaybackUnlocked),
    publicShareBlocked: true,
  };
  return {
    runId: input.runId,
    question: input.question,
    language: input.language,
    meta,
    evidence: input.evidence,
    findings: input.findings,
    episode: input.episode,
    personalPlaybackUnlocked: meta.personalPlaybackUnlocked,
    audioRenderKey: input.audioRenderKey ?? null,
    limitations: input.limitations,
  };
}

/**
 * Execute the full comparative pipeline for a single question.
 * Islamic-only callers should keep using the existing seven-agent / Parallel path.
 */
export async function runComparativeResearch(req: ComparativeRunRequest): Promise<ComparativeRunResult> {
  const runId = req.runId ?? randomUUID();
  const workerId = req.workerId ?? `worker-${runId.slice(0, 8)}`;
  const traditions = ensureIslam(req.traditions);
  const registry = req.registry ?? buildSourceRegistry(req.ports);
  const limitations: string[] = [];
  const fingerprint = `${req.question}|${req.language}|${traditions.join(',')}|comparative`;
  const islamicDomain = req.islamicDomain ?? null;
  const ownerScope = req.ownerScope ?? null;

  const claimed = tryClaimJob({
    jobId: runId,
    workerId,
    stage: 'comparative-research',
    fingerprint,
    ownerScope,
  });
  if (!claimed) {
    throw new Error('Could not claim comparative research job (another worker holds a live claim).');
  }

  const roles: ComparativeRoleStatus[] = [];
  const findings: ComparativeRoleFinding[] = [];
  const evidence: ComparativeEvidenceRecord[] = [];
  let episode = emptyEpisode();

  const publish = (partial: {
    asyncStage: ComparativeAsyncStage;
    researchStatus?: ComparativeJobMeta['researchStatus'];
    scriptCheckStatus?: ComparativeJobMeta['scriptCheckStatus'];
    scriptCheck?: ComparativeJobMeta['scriptCheck'];
    audioStatus?: ComparativeJobMeta['audioStatus'];
    personalPlaybackUnlocked?: boolean;
    audioRenderKey?: string | null;
  }) => {
    const snap = snapshotResult({
      runId,
      question: req.question,
      language: req.language,
      traditions,
      islamicDomain,
      ownerScope,
      asyncStage: partial.asyncStage,
      roles: [...roles],
      evidence: [...evidence],
      findings: [...findings],
      episode,
      limitations: [...limitations],
      researchStatus: partial.researchStatus,
      scriptCheckStatus: partial.scriptCheckStatus,
      scriptCheck: partial.scriptCheck,
      audioStatus: partial.audioStatus,
      personalPlaybackUnlocked: partial.personalPlaybackUnlocked,
      audioRenderKey: partial.audioRenderKey,
    });
    archiveComparativeRun(snap);
    req.onStage?.(snap);
    return snap;
  };

  try {
    const boundsAudit = auditCanonicalBounds(req.question);
    if (boundsAudit.hasInvalidCitation) {
      for (const notice of boundsAudit.notices[req.language].length
        ? boundsAudit.notices[req.language]
        : boundsAudit.notices.en) {
        limitations.push(notice);
      }
    }

    // Stage: planning — Role 1
    publish({ asyncStage: 'planning', researchStatus: 'running' });
    const planSummary = plannerSummary(req.question, traditions, req.language);
    roles.push(roleStatus('planner', 'completed', true, planSummary));
    findings.push({
      roleId: 'planner',
      tradition: 'meta',
      status: 'completed',
      summary: planSummary,
      evidenceIds: [],
    });
    publish({ asyncStage: 'planning', researchStatus: 'running' });

    // Stage: retrieving_sources — Roles 2–5 concurrent
    publish({ asyncStage: 'retrieving_sources', researchStatus: 'running' });
    const researcherTraditions: FaithTradition[] = ['islam', 'christianity', 'hinduism', 'buddhism'];
    const researcherJobs = researcherTraditions.map(async tradition => {
      const roleId = researcherRoleFor(tradition);
      if (!traditions.includes(tradition)) {
        return {
          role: roleStatus(roleId, 'not_needed', false, 'Not needed for this question scope.'),
          finding: {
            roleId,
            tradition,
            status: 'not_needed' as const,
            summary: 'Not needed',
            evidenceIds: [] as string[],
          },
          records: [] as ComparativeEvidenceRecord[],
        };
      }
      const result = await registry.fetchTradition(tradition, {
        question: req.question,
        language: req.language,
        fixtureMode: req.fixtureMode,
        schoolHint: tradition === 'buddhism' && /theravad|sri\s*lanka/i.test(req.question) ? 'Theravāda' : null,
        signal: req.signal,
      });
      if (result.availability === 'missing_edition' || result.availability === 'unavailable') {
        limitations.push(`${TRADITION_LABELS[tradition]}: ${result.detail}`);
      }
      if (result.availability === 'simulated') {
        limitations.push(`${TRADITION_LABELS[tradition]} exercised with simulated/fixture adapter (not live).`);
      }
      const ok = result.records.length > 0;
      return {
        role: roleStatus(
          roleId,
          ok ? 'completed' : 'failed',
          true,
          result.detail,
        ),
        finding: {
          roleId,
          tradition,
          status: ok ? ('completed' as const) : ('failed' as const),
          summary: result.detail,
          evidenceIds: result.records.map(r => r.id),
        },
        records: result.records,
      };
    });

    const researcherResults = await Promise.all(researcherJobs);
    for (const item of researcherResults) {
      roles.push(item.role);
      findings.push(item.finding);
      evidence.push(...item.records);
    }
    publish({ asyncStage: 'retrieving_sources', researchStatus: 'running' });

    // Stage: synthesizing_dossier — Role 6
    publish({ asyncStage: 'synthesizing_dossier', researchStatus: 'running' });
    const claims = buildClaims(evidence, traditions, req.question);
    episode = await writeComparativeEpisode({
      question: req.question,
      language: req.language,
      traditions,
      evidence,
      claims,
      signal: req.signal,
    });
    roles.push(
      roleStatus(
        'comparative_editor',
        'completed',
        true,
        episode.synthesisOrigin === 'live'
          ? 'Live synthesis from opened records (Anthropic/Gemini) — dossier + broadcast roundtable.'
          : 'Deterministic grounded dossier + broadcast roundtable from opened records (offline / test fallback).',
      ),
    );
    findings.push({
      roleId: 'comparative_editor',
      tradition: 'comparative',
      status: 'completed',
      summary: 'Editor dossier + roundtable ready for independent verification.',
      evidenceIds: evidence.map(e => e.id),
    });
    publish({ asyncStage: 'synthesizing_dossier', researchStatus: 'done' });

    // Stage: verifying_script — Role 7
    publish({ asyncStage: 'verifying_script', scriptCheckStatus: 'running' });
    const reportRevision = reportRevisionFrom(req.question, evidence, episode.scriptText);
    let verification = runIndependentScriptCheck({
      runId,
      reportRevision,
      language: req.language,
      finalSpeechText: episode.scriptText,
      evidence,
      claims: episode.claims,
      spokenLines: episode.spokenLines,
      forceTimeout: req.forceVerifierTimeout,
      forceOutage: req.forceVerifierOutage,
    });

    if (verification.repairedSpeechText) {
      episode = {
        ...episode,
        scriptText: verification.repairedSpeechText,
        // Keep studio transcript/TTS aligned with the Role-7-verified speech.
        spokenLines: verification.repairedSpokenLines ?? episode.spokenLines,
      };
    }

    const finalSpeechDigest = scriptDigest(episode.scriptText);
    const finalEvidenceRevision = evidenceRevisionDigest(evidence);
    let unlockOk = verification.binding.outcome === 'pass';
    if (
      unlockOk
      && !isScriptCheckCurrent(verification.binding, {
        runId,
        reportRevision: verification.binding.reportRevision,
        language: req.language,
        scriptDigest: finalSpeechDigest,
        evidenceRevision: finalEvidenceRevision,
      })
    ) {
      verification = {
        ...verification,
        binding: {
          ...verification.binding,
          outcome: 'stale',
          detail: 'Script check became stale before unlock — final speech digest no longer matches the verified binding.',
        },
      };
      unlockOk = false;
    }

    roles.push(
      roleStatus(
        'independent_verifier',
        verification.binding.outcome === 'timeout'
          || verification.binding.outcome === 'fail'
          || verification.binding.outcome === 'stale'
          ? 'failed'
          : verification.binding.outcome === 'abstain'
            ? 'failed'
            : 'completed',
        true,
        verification.binding.detail,
      ),
    );
    findings.push({
      roleId: 'independent_verifier',
      tradition: 'meta',
      status: unlockOk ? 'completed' : 'failed',
      summary: verification.binding.detail,
      evidenceIds: evidence.map(e => e.id),
    });

    const audioRenderKey = unlockOk
      ? audioRenderIdentity({
          runId,
          language: req.language,
          scriptDigest: finalSpeechDigest,
          ownerScope,
          voiceConfig: 'second-descent-multivoice-v1',
        })
      : null;
    // Studio player can render Role-7-verified lines via line-by-line TTS when unlocked.
    // Structured studioCues (sfx/music) travel with the episode for the mix engine.
    const audioStatus = unlockOk && episode.spokenLines.length > 0 ? 'done' : 'idle';

    // Attach Non-Existent Citation Notices after Role 7 so the verifier does not
    // treat the guardrail prose as an unsupported scripture claim.
    if (boundsAudit.hasInvalidCitation) {
      const notice = boundsAudit.noticeBlock[req.language] || boundsAudit.noticeBlock.en;
      episode = {
        ...episode,
        showNotes: [notice, episode.showNotes].filter(Boolean).join('\n\n'),
        dossier: {
          ...episode.dossier,
          executiveVerdict: [notice, episode.dossier.executiveVerdict].filter(Boolean).join('\n\n'),
          markdown: [notice, episode.dossier.markdown].filter(Boolean).join('\n\n'),
        },
      };
    }

    const finalSnap = publish({
      asyncStage: unlockOk ? 'ready' : 'failed',
      researchStatus: 'done',
      scriptCheckStatus: unlockOk ? 'done' : 'failed',
      scriptCheck: verification.binding,
      audioStatus,
      personalPlaybackUnlocked: unlockOk,
      audioRenderKey,
    });
    return finalSnap;
  } catch (err) {
    limitations.push(err instanceof Error ? err.message : 'Comparative research failed.');
    publish({
      asyncStage: 'failed',
      researchStatus: 'failed',
      scriptCheckStatus: 'failed',
      audioStatus: 'idle',
      personalPlaybackUnlocked: false,
      audioRenderKey: null,
    });
    throw err;
  } finally {
    releaseJobClaim(runId, workerId);
  }
}
