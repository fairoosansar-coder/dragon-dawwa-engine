/**
 * 7-role Comparative Research orchestrator.
 * Roles 2–5 run concurrently for selected traditions; non-selected marked "Not needed".
 * Role counts never imply verification — Role 7 runs independently after Role 6.
 */

import { randomUUID } from 'node:crypto';
import {
  COMPARATIVE_ROLE_LABELS,
  TRADITION_LABELS,
  centralClaimPassageChunk,
  emptyComparativeMeta,
  evidenceRevisionDigest,
  fitCentralClaimChunks,
  scriptDigest,
  type ComparativeJobMeta,
  type ComparativeRoleId,
  type ComparativeRoleStatus,
  type ComparativeEvidenceRecord,
  type FaithTradition,
  type IslamicDomainId,
  type MaterialClaimLink,
  type ResearchMode,
} from '../../../shared/research/comparative.ts';
import type { ResearchPorts } from '../engine.ts';
import { buildSourceRegistry, type SourceRegistry } from '../sources/registry.ts';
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
  /** Test hooks */
  forceVerifierTimeout?: boolean;
  forceVerifierOutage?: boolean;
  ports?: ResearchPorts;
  registry?: SourceRegistry;
  signal?: AbortSignal;
}

export interface ComparativeRoleFinding {
  roleId: ComparativeRoleId;
  tradition: FaithTradition | 'meta' | 'comparative';
  status: ComparativeRoleStatus['status'];
  summary: string;
  evidenceIds: string[];
}

export interface ComparativeEpisodeDraft {
  scriptText: string;
  showNotes: string;
  spokenLines: SpokenLineForCheck[];
  claims: MaterialClaimLink[];
}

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

function plannerSummary(question: string, traditions: FaithTradition[], language: string): string {
  const falsePremise = /\b(?:all|every)\s+(?:christians|hindus|buddhists|muslims)\b/i.test(question)
    ? ' Flagged a possible over-general premise; researchers must stay within named schools/sources.'
    : '';
  return [
    `Question retained: “${question.trim()}”.`,
    `Scope: Islam + ${traditions.filter(t => t !== 'islam').map(t => TRADITION_LABELS[t]).join(', ') || 'no other tradition'}.`,
    `Output language: ${language} (independent of input language).`,
    'Evidence required: primary-text locators for each selected tradition before comparative inference.',
    falsePremise,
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
      claimText: record.permittedExcerpt.slice(0, 180),
      tradition,
      evidenceIds: [record.id],
      spokenLineIds: [`line:${tradition}`],
      support: 'supported',
      note: `Bound to ${record.work} ${record.locator}`,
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
      // Bound to tradition desk lines (opened excerpts), not host/editor framing.
      spokenLineIds: included.map(r => `line:${r.tradition}`),
      support: 'supported',
      note: `Central comparison grounded in opened locators (${included
        .map(r => `${r.work} ${r.locator}`)
        .join('; ')}). Question retained separately: ${question.trim().slice(0, 120)}`,
    });
  }
  return claims;
}

function writeEpisode(
  question: string,
  language: 'en' | 'ta' | 'si',
  traditions: FaithTradition[],
  evidence: ComparativeEvidenceRecord[],
  claims: MaterialClaimLink[],
): ComparativeEpisodeDraft {
  const lines: SpokenLineForCheck[] = [];
  const hostIntro =
    language === 'ta'
      ? 'அஸ்ஸலாமு அலைக்கும். இன்று ஒப்பீட்டு ஆய்வில் திறந்த மூலங்களை மட்டும் பேசுகிறோம்.'
      : language === 'si'
        ? 'අස්සලාමු අලයිකුම්. අද සංසන්දනාත්මක අධ්‍යයනයේදී විවෘත කළ මූලාශ්‍ර පමණක් කතා කරමු.'
        : 'Assalamu alaikum. Today we compare only from opened primary sources — never from memory.';
  // Framing only — not a material comparative assertion for Role 7.
  lines.push({ id: 'line:host', speaker: 'Brother Feroz (Host)', text: hostIntro, claimIds: [] });

  for (const tradition of traditions) {
    const record = evidence.find(e => e.tradition === tradition);
    if (!record) {
      lines.push({
        id: `line:${tradition}`,
        speaker: `${TRADITION_LABELS[tradition]} desk`,
        text:
          language === 'ta'
            ? `${TRADITION_LABELS[tradition]} பதிப்பு திறக்கப்படவில்லை. மாதிரி நினைவிலிருந்து எதுவும் சேர்க்கப்படவில்லை.`
            : language === 'si'
              ? `${TRADITION_LABELS[tradition]} සංස්කරණය විවෘත කළේ නැත. ආකෘති මතකයෙන් කිසිවක් එකතු කළේ නැත.`
              : `${TRADITION_LABELS[tradition]} edition was not opened. Nothing was substituted from model memory.`,
        claimIds: [`claim:${tradition}:missing`],
      });
      continue;
    }
    const excerpt = record.permittedExcerpt.slice(0, 320);
    const publishedLangNote =
      language !== 'en' && record.language === 'en'
        ? language === 'ta'
          ? ' (வெளியிடப்பட்ட ஆங்கிலப் பதிப்பு — இது தமிழ் மொழிபெயர்ப்பு அல்ல.)'
          : ' (ප්‍රකාශිත ඉංග්‍රීසි සංස්කරණය — මෙය සිංහල පරිවර්තනයක් නොවේ.)'
        : '';
    lines.push({
      id: `line:${tradition}`,
      speaker: `${TRADITION_LABELS[tradition]} desk`,
      text: `${record.work} ${record.locator}: ${excerpt}${publishedLangNote}`,
      claimIds: [`claim:${tradition}:${record.locator}`],
    });
  }

  const editor =
    language === 'ta'
      ? `கேள்வி: ${question.trim()}. ஒவ்வொரு மரபின் சொல்லும் அதன் சொந்தச் சொற்களில்; இஸ்லாமியப் பார்வை தெளிவாகக் கூறப்படுகிறது. மேற்கோள்கள் மூலங்களில்.`
      : language === 'si'
        ? `ප්‍රශ්නය: ${question.trim()}. එක් එක් සම්ප්‍රදාය එහිම යෙදුම්වලින්; ඉස්ලාමීය දෘෂ්ටිය පැහැදිලිව කියැවේ. සම්පූර්ණ උපුටා දැක්වීම් පිටපතේ.`
        : `Question: ${question.trim()}. Each tradition is presented on its own terms before the Islamic perspective is stated. Full citations stay in the transcript.`;
  // Framing / question restatement — verified via tradition desk lines + grounded central claim text.
  lines.push({ id: 'line:editor', speaker: 'Comparative Editor', text: editor, claimIds: [] });

  const scriptText = lines.map(l => `${l.speaker}: ${l.text}`).join('\n');
  const showNotes = evidence
    .map(e => `- [${e.tradition}] ${e.work} ${e.locator} (${e.edition ?? 'edition n/a'}) — ${e.canonicalUrl ?? 'no URL'}`)
    .join('\n');

  // Rebind spoken line ids onto claims
  const rebound = claims.map(c => ({
    ...c,
    spokenLineIds: lines.filter(l => l.claimIds.includes(c.claimId)).map(l => l.id),
  }));

  return { scriptText, showNotes, spokenLines: lines, claims: rebound };
}

function tallyRoles(roles: ComparativeRoleStatus[]): Pick<ComparativeJobMeta, 'completedRoleCount' | 'applicableRoleCount'> {
  const applicable = roles.filter(r => r.applicable);
  const completed = applicable.filter(r => r.status === 'completed' || r.status === 'failed' || r.status === 'not_needed');
  return { completedRoleCount: completed.length, applicableRoleCount: applicable.length };
}

/**
 * Execute the full comparative pipeline for a single question.
 * Islamic-only callers should keep using the existing seven-agent / Parallel path.
 */
export async function runComparativeResearch(req: ComparativeRunRequest): Promise<ComparativeRunResult> {
  const runId = randomUUID();
  const workerId = req.workerId ?? `worker-${runId.slice(0, 8)}`;
  const traditions = ensureIslam(req.traditions);
  const registry = req.registry ?? buildSourceRegistry(req.ports);
  const limitations: string[] = [];
  const fingerprint = `${req.question}|${req.language}|${traditions.join(',')}|comparative`;

  const claimed = tryClaimJob({
    jobId: runId,
    workerId,
    stage: 'comparative-research',
    fingerprint,
    ownerScope: req.ownerScope ?? null,
  });
  if (!claimed) {
    throw new Error('Could not claim comparative research job (another worker holds a live claim).');
  }

  const roles: ComparativeRoleStatus[] = [];
  const findings: ComparativeRoleFinding[] = [];
  const evidence: ComparativeEvidenceRecord[] = [];

  try {
    // Role 1 — Planner
    roles.push(roleStatus('planner', 'completed', true, plannerSummary(req.question, traditions, req.language)));
    findings.push({
      roleId: 'planner',
      tradition: 'meta',
      status: 'completed',
      summary: plannerSummary(req.question, traditions, req.language),
      evidenceIds: [],
    });

    // Roles 2–5 — concurrent researchers; non-selected => Not needed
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

    // Role 6 — Comparative editor & podcast writer
    const claims = buildClaims(evidence, traditions, req.question);
    let episode = writeEpisode(req.question, req.language, traditions, evidence, claims);
    roles.push(
      roleStatus(
        'comparative_editor',
        'completed',
        true,
        'Produced sourced answer, spoken dialogue, and show notes from opened records only.',
      ),
    );
    findings.push({
      roleId: 'comparative_editor',
      tradition: 'comparative',
      status: 'completed',
      summary: 'Editor draft ready for independent verification.',
      evidenceIds: evidence.map(e => e.id),
    });

    // Role 7 — Independent verifier (separate; direct source access; no Role 6 self-assessment)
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
      };
    }

    // Stale-check against the *final* speech text (post-repair). Compare the live
    // speech digest to the binding — do not re-hash a new reportRevision here or a
    // successful repair would falsely look stale.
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

    const tallies = tallyRoles(roles);
    const personalPlaybackUnlocked = unlockOk;
    const audioRenderKey = personalPlaybackUnlocked
      ? audioRenderIdentity({
          runId,
          language: req.language,
          scriptDigest: finalSpeechDigest,
          ownerScope: req.ownerScope ?? null,
          voiceConfig: 'script-constrained-v1',
        })
      : null;

    const meta: ComparativeJobMeta = {
      ...emptyComparativeMeta({
        researchMode: 'comparative' satisfies ResearchMode,
        traditions,
        islamicDomain: req.islamicDomain ?? null,
        ownerScope: req.ownerScope ?? null,
      }),
      roles,
      ...tallies,
      researchStatus: 'done',
      scriptCheckStatus: unlockOk ? 'done' : 'failed',
      scriptCheck: verification.binding,
      // Script check unlock enables listening; audio stays idle until a renderer produces playable media.
      audioStatus: 'idle',
      humanReviewStatus: 'not_recorded',
      personalPlaybackUnlocked: unlockOk,
      publicShareBlocked: true,
    };

    return {
      runId,
      question: req.question,
      language: req.language,
      meta,
      evidence,
      findings,
      episode,
      personalPlaybackUnlocked: meta.personalPlaybackUnlocked,
      audioRenderKey,
      limitations,
    };
  } finally {
    releaseJobClaim(runId, workerId);
  }
}
