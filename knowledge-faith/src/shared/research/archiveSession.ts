import type { Lang } from '../sources.ts';
import type {
  SevenAgentPipelineTiming,
  SevenAgentResearchDossier,
} from '../sevenAgentTypes.ts';
import { islamicBayanSectionsComplete, scholarlyMatrixReady } from '../sevenAgentTypes.ts';

/** Desk mode when the session was saved. */
export type ArchiveResearchScope = 'islamic' | 'comparative' | 'knowledge' | 'fiqh' | 'seerah' | string;

export type ArchiveSessionStatus = 'complete' | 'partial' | 'error';

/** Card A / Card B mastered audio envelope (script + playable URL or MP3 key). */
export interface ArchiveStudioPayload {
  script?: string;
  scriptDigest?: string;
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
    role?: string;
    movementId?: string;
  }>;
  cueMarkers?: unknown[];
  ready?: boolean;
  updatedAt?: string;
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
  dossierId?: string;
  /** Stage-1 vs Stage-7 wall-clock for Platform Audit (copied from the dossier). */
  pipelineTiming?: SevenAgentPipelineTiming | null;
}

function payloadHasAudio(payload?: ArchiveStudioPayload | null): boolean {
  return Boolean(
    payload?.audioUrl
      || payload?.bayanAudioUrl
      || payload?.podcastAudioUrl
      || payload?.mp3Key
      || payload?.audioBase64
      // Legacy: `ready: true` only when an artifact existed (archiveStore).
      || (payload?.ready && (payload?.audioUrl || payload?.mp3Key || payload?.audioBase64)),
  );
}

function payloadHasScript(payload?: ArchiveStudioPayload | null): boolean {
  return Boolean(String(payload?.script ?? '').trim().length >= 24);
}

/**
 * Derive five independent readiness flags at read time from dossier + studio
 * payloads. Safe for legacy rows that lack the new fields on disk.
 */
export function deriveArchiveReadiness(input: {
  dossier?: SevenAgentResearchDossier | null;
  bayanPayload?: ArchiveStudioPayload | null;
  podcastPayload?: ArchiveStudioPayload | null;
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
      || payloadHasScript(input.bayanPayload)
      || Boolean(dossier?.executiveSummary?.trim()),
  );
  const bayanAudioReady = payloadHasAudio(input.bayanPayload);
  const roundtableScriptReady = Boolean(
    (dossier?.roundtableTurns ?? []).some(t => t.text?.trim())
      || Boolean(dossier?.roundtableScriptText?.trim())
      || payloadHasScript(input.podcastPayload),
  );
  const roundtableAudioReady = payloadHasAudio(input.podcastPayload);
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
    // Complete only when written + both audio tracks exist (scripts alone stay partial).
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
  const flags = deriveArchiveReadiness(session);
  // Legacy chips: "ready" meant script∪audio — preserve that union for old UI.
  const bayanReady = flags.bayanScriptReady || flags.bayanAudioReady;
  const podcastReady = flags.roundtableScriptReady || flags.roundtableAudioReady;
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
    dossierId: session.dossier?.id,
    pipelineTiming: session.dossier?.pipelineTiming ?? null,
  };
}
