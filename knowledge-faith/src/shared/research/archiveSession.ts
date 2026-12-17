import { createHash } from 'node:crypto';
import type { Lang } from '../sources.ts';
import type {
  SevenAgentPipelineTiming,
  SevenAgentResearchDossier,
} from '../sevenAgentTypes.ts';
import { islamicBayanSectionsComplete, scholarlyMatrixReady } from '../sevenAgentTypes.ts';

/** Desk mode when the session was saved. */
export type ArchiveResearchScope = 'islamic' | 'comparative' | 'knowledge' | 'fiqh' | 'seerah' | string;

export type ArchiveSessionStatus = 'complete' | 'partial' | 'error';

export type StudioTrackKind = 'bayan' | 'roundtable';

export type StudioAudioReadiness = 'ready' | 'mismatch' | 'unknown';

/**
 * Distinct playback states for Live Acoustic Studio + archive chips.
 * Legacy rows derive these at read time — never rewrite archives or paid backfill.
 * - ready: script is speakable (LBL allowed)
 * - playable: warm audio artifact present (may be speech-only)
 * - master: mastered mix validated against digest/lang/episode
 * - failed: mismatch or explicit mix failure
 */
export type StudioPlaybackState = 'ready' | 'playable' | 'master' | 'failed';

export function deriveStudioPlaybackState(input: {
  scriptReady: boolean;
  payload?: ArchiveStudioPayload | null;
  audioReadiness: StudioAudioReadiness;
  /** Explicit mix failure from a prior job (optional). */
  mixFailed?: boolean;
}): StudioPlaybackState {
  if (input.mixFailed || input.audioReadiness === 'mismatch') return 'failed';
  if (input.audioReadiness === 'ready' && payloadHasAudioArtifact(input.payload)) {
    return 'master';
  }
  if (payloadHasAudioArtifact(input.payload)) return 'playable';
  if (input.scriptReady) return 'ready';
  return 'failed';
}

/** Card A / Card B mastered audio envelope (script + playable URL or MP3 key). */
export interface ArchiveStudioPayload {
  script?: string;
  scriptDigest?: string;
  /** Studio cache identity includes segment ids and Podcast speakers as well as text. */
  renderDigest?: string;
  /** Absolute or same-origin URL for instant Play / Download. */
  audioUrl?: string | null;
  /** Alias fields used by client Save / hydrate contracts. */
  bayanAudioUrl?: string | null;
  podcastAudioUrl?: string | null;
  /** Persist-dir or R2 object key for the mastered MP3. */
  mp3Key?: string | null;
  mimeType?: string;
  /** Optional inline master (tests / small clips). Prefer URL/key in production. */
  audioBase64?: string | null;
  /** Speech timings for chapter seek / teleprompter after archive reopen. */
  timings?: Array<{
    lineId?: string;
    segmentId?: string;
    offsetSec: number;
    durationSec: number;
    voiceRms40ms?: string;
    role?: string;
    movementId?: string;
  }>;
  cueMarkers?: unknown[];
  ready?: boolean;
  updatedAt?: string;
  /** Language the mastered audio was generated for. */
  language?: Lang | string | null;
  /** Episode / programme id the master belongs to. */
  episodeId?: string | null;
  /** Which studio track this payload masters. */
  trackKind?: StudioTrackKind | string | null;
  /**
   * Warm-master route stamp (e.g. BAYAN_MASTER_REVISION). Missing / mismatched
   * values force remaster after TTS routing flips (same-narrator Arabic).
   */
  masterRevision?: string | null;
}

/** Full hydrated research session for Saved Archive + Platform Audit. */
export interface ArchiveSession {
  id: string;
  question: string;
  language: Lang;
  researchScope: ArchiveResearchScope;
  userId: string;
  userEmail: string;
  createdAt: string;
  updatedAt: string;
  status: ArchiveSessionStatus;
  dossier: SevenAgentResearchDossier;
  bayanPayload?: ArchiveStudioPayload | null;
  podcastPayload?: ArchiveStudioPayload | null;
}

/**
 * Five independent readiness states (written / Bayan script / Bayan audio /
 * Roundtable script / Roundtable audio). Legacy sessions derive these at read
 * time — never rewrite production archives or trigger paid TTS backfill.
 */
export interface ArchiveReadinessFlags {
  writtenReady: boolean;
  bayanScriptReady: boolean;
  bayanAudioReady: boolean;
  roundtableScriptReady: boolean;
  roundtableAudioReady: boolean;
}

/** List-row summary for auditor feed / Saved Archive index. */
export interface ArchiveSessionSummary {
  id: string;
  question: string;
  language: Lang;
  researchScope: ArchiveResearchScope;
  userId: string;
  userEmail: string;
  createdAt: string;
  updatedAt: string;
  status: ArchiveSessionStatus;
  /**
   * Legacy conflated flags (script ∪ audio). Kept for older UI consumers.
   * Prefer the five independent readiness fields below.
   */
  bayanReady: boolean;
  podcastReady: boolean;
  writtenReady: boolean;
  bayanScriptReady: boolean;
  bayanAudioReady: boolean;
  roundtableScriptReady: boolean;
  roundtableAudioReady: boolean;
  /** Distinct studio playback states (derived at read time). */
  bayanPlaybackState: StudioPlaybackState;
  roundtablePlaybackState: StudioPlaybackState;
  dossierId?: string;
  /** Stage-1 vs Stage-7 wall-clock for Platform Audit (copied from the dossier). */
  pipelineTiming?: SevenAgentPipelineTiming | null;
}

function payloadHasAudioArtifact(payload?: ArchiveStudioPayload | null): boolean {
  return Boolean(
    payload?.audioUrl
      || payload?.bayanAudioUrl
      || payload?.podcastAudioUrl
      || payload?.mp3Key
      || payload?.audioBase64
      || (payload?.ready && (payload?.audioUrl || payload?.mp3Key || payload?.audioBase64)),
  );
}

function payloadHasUsableScript(payload?: ArchiveStudioPayload | null): boolean {
  return Boolean(String(payload?.script ?? '').trim().length >= 24);
}

export function computeScriptDigest(script: string): string {
  return createHash('sha256').update(String(script || '')).digest('hex').slice(0, 16);
}

/**
 * Validate mastered audio against the expected episode / track / language /
 * current script digest. Legacy payloads missing metadata return `unknown`
 * (do not rewrite or trigger paid backfill).
 */
export function validateStudioAudioReadiness(
  payload: ArchiveStudioPayload | null | undefined,
  expected: {
    language?: Lang | string | null;
    scriptDigest?: string | null;
    episodeId?: string | null;
    trackKind?: StudioTrackKind | string | null;
  },
): StudioAudioReadiness {
  if (!payload || !payloadHasAudioArtifact(payload)) return 'unknown';
  const hasMeta = Boolean(
    payload.language
      || payload.scriptDigest
      || payload.episodeId
      || payload.trackKind,
  );
  if (!hasMeta) return 'unknown';

  if (expected.trackKind && payload.trackKind && payload.trackKind !== expected.trackKind) {
    return 'mismatch';
  }
  if (expected.language && payload.language && payload.language !== expected.language) {
    return 'mismatch';
  }
  if (expected.episodeId && payload.episodeId && payload.episodeId !== expected.episodeId) {
    return 'mismatch';
  }
  if (expected.scriptDigest && payload.scriptDigest && payload.scriptDigest !== expected.scriptDigest) {
    return 'mismatch';
  }
  // Self-consistency: stored digest must match the payload's own script text.
  if (payload.script && payload.scriptDigest) {
    if (computeScriptDigest(payload.script) !== payload.scriptDigest) return 'mismatch';
  }
  // Script present: digest must match current expected script when both sides known.
  if (payload.script && expected.scriptDigest) {
    const live = payload.scriptDigest || computeScriptDigest(payload.script);
    if (live !== expected.scriptDigest) return 'mismatch';
  } else if (expected.scriptDigest && payload.scriptDigest
    && payload.scriptDigest !== expected.scriptDigest) {
    return 'mismatch';
  }
  return 'ready';
}

/**
 * Derive five independent readiness flags at read time from dossier + studio
 * payloads. Safe for legacy rows that lack the new fields on disk.
 * Executive summary alone must NOT unlock Bayan script readiness.
 */
export function deriveArchiveReadiness(input: {
  dossier?: SevenAgentResearchDossier | null;
  bayanPayload?: ArchiveStudioPayload | null;
  podcastPayload?: ArchiveStudioPayload | null;
  /** Optional expected audio validation context (language / digest / episode). */
  audioExpected?: {
    language?: Lang | string | null;
    bayanDigest?: string | null;
    roundtableDigest?: string | null;
    episodeId?: string | null;
  };
}): ArchiveReadinessFlags {
  const dossier = input.dossier;
  const writtenReady = Boolean(
    dossier
      && (scholarlyMatrixReady(dossier)
        || ((dossier.agents?.length ?? 0) >= 6
          && (dossier.status === 'live_synthesis' || dossier.status === 'authored'))),
  );
  const bayanScriptReady = Boolean(
    islamicBayanSectionsComplete(dossier?.islamicBayan)
      || payloadHasUsableScript(input.bayanPayload),
  );
  const roundtableScriptReady = Boolean(
    (dossier?.roundtableTurns ?? []).some(t => t.text?.trim())
      || Boolean(dossier?.roundtableScriptText?.trim())
      || payloadHasUsableScript(input.podcastPayload),
  );

  const bayanExpected = {
    language: input.audioExpected?.language ?? dossier?.lang,
    scriptDigest: input.audioExpected?.bayanDigest,
    episodeId: input.audioExpected?.episodeId,
    trackKind: 'bayan' as const,
  };
  const rtExpected = {
    language: input.audioExpected?.language ?? dossier?.lang,
    scriptDigest: input.audioExpected?.roundtableDigest,
    episodeId: input.audioExpected?.episodeId,
    trackKind: 'roundtable' as const,
  };

  // Presence of an audio artifact counts for the boolean flag; validation
  // state (ready/mismatch/unknown) is available via validateStudioAudioReadiness.
  const bayanAudioReady = payloadHasAudioArtifact(input.bayanPayload)
    && validateStudioAudioReadiness(input.bayanPayload, bayanExpected) !== 'mismatch';
  const roundtableAudioReady = payloadHasAudioArtifact(input.podcastPayload)
    && validateStudioAudioReadiness(input.podcastPayload, rtExpected) !== 'mismatch';

  return {
    writtenReady,
    bayanScriptReady,
    bayanAudioReady,
    roundtableScriptReady,
    roundtableAudioReady,
  };
}

export function deriveArchiveStatus(input: {
  dossier?: SevenAgentResearchDossier | null;
  bayanPayload?: ArchiveStudioPayload | null;
  podcastPayload?: ArchiveStudioPayload | null;
}): ArchiveSessionStatus {
  const dossier = input.dossier;
  if (!dossier) return 'error';
  if (dossier.status === 'unavailable') return 'error';
  const flags = deriveArchiveReadiness(input);
  const agentsOk = Array.isArray(dossier.agents) && dossier.agents.length >= 6;
  const synthOk =
    dossier.status === 'live_synthesis' || dossier.status === 'authored';
  const anyStudio =
    flags.bayanAudioReady
      || flags.roundtableAudioReady
      || flags.roundtableScriptReady
      || flags.bayanScriptReady;
  if (agentsOk && synthOk && (anyStudio || Boolean(dossier.roundtableTurns?.length))) {
    if (
      flags.writtenReady
      && flags.bayanAudioReady
      && flags.roundtableAudioReady
    ) {
      return 'complete';
    }
    return 'partial';
  }
  if (agentsOk || synthOk || flags.writtenReady) return 'partial';
  return 'error';
}

export function toArchiveSummary(session: ArchiveSession): ArchiveSessionSummary {
  // Compare audio against the current script digest / episode when available so
  // stale masters do not stay “ready” on Platform Audit / Saved Archive rows.
  const bayanDigest = session.bayanPayload?.script
    ? computeScriptDigest(session.bayanPayload.script)
    : session.bayanPayload?.scriptDigest ?? null;
  const roundtableDigest = session.podcastPayload?.script
    ? computeScriptDigest(session.podcastPayload.script)
    : session.podcastPayload?.scriptDigest ?? null;
  const flags = deriveArchiveReadiness({
    ...session,
    audioExpected: {
      language: session.language,
      bayanDigest,
      roundtableDigest,
      episodeId:
        session.bayanPayload?.episodeId
        ?? session.podcastPayload?.episodeId
        ?? null,
    },
  });
  // Legacy chips: "ready" meant script∪audio — preserve that union for old UI.
  const bayanReady = flags.bayanScriptReady || flags.bayanAudioReady;
  const podcastReady = flags.roundtableScriptReady || flags.roundtableAudioReady;
  const bayanExpected = {
    language: session.language,
    scriptDigest: bayanDigest,
    episodeId: session.bayanPayload?.episodeId ?? null,
    trackKind: 'bayan' as const,
  };
  const rtExpected = {
    language: session.language,
    scriptDigest: roundtableDigest,
    episodeId: session.podcastPayload?.episodeId ?? null,
    trackKind: 'roundtable' as const,
  };
  const bayanPlaybackState = deriveStudioPlaybackState({
    scriptReady: flags.bayanScriptReady,
    payload: session.bayanPayload,
    audioReadiness: validateStudioAudioReadiness(session.bayanPayload, bayanExpected),
  });
  const roundtablePlaybackState = deriveStudioPlaybackState({
    scriptReady: flags.roundtableScriptReady,
    payload: session.podcastPayload,
    audioReadiness: validateStudioAudioReadiness(session.podcastPayload, rtExpected),
  });
  return {
    id: session.id,
    question: session.question,
    language: session.language,
    researchScope: session.researchScope,
    userId: session.userId,
    userEmail: session.userEmail,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    status: session.status,
    bayanReady,
    podcastReady,
    ...flags,
    bayanPlaybackState,
    roundtablePlaybackState,
    dossierId: session.dossier?.id,
    pipelineTiming: session.dossier?.pipelineTiming ?? null,
  };
}
