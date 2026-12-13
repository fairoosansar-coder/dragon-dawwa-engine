import type { Lang } from '../sources.ts';
import type {
  SevenAgentPipelineTiming,
  SevenAgentResearchDossier,
} from '../sevenAgentTypes.ts';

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
  bayanReady: boolean;
  podcastReady: boolean;
  dossierId?: string;
  /** Stage-1 vs Stage-7 wall-clock for Platform Audit (copied from the dossier). */
  pipelineTiming?: SevenAgentPipelineTiming | null;
}

export function deriveArchiveStatus(input: {
  dossier?: SevenAgentResearchDossier | null;
  bayanPayload?: ArchiveStudioPayload | null;
  podcastPayload?: ArchiveStudioPayload | null;
}): ArchiveSessionStatus {
  const dossier = input.dossier;
  if (!dossier) return 'error';
  if (dossier.status === 'unavailable') return 'error';
  const agentsOk = Array.isArray(dossier.agents) && dossier.agents.length >= 6;
  const bayanReady = Boolean(
    input.bayanPayload?.ready
      || input.bayanPayload?.audioUrl
      || input.bayanPayload?.bayanAudioUrl
      || input.bayanPayload?.mp3Key
      || input.bayanPayload?.audioBase64,
  );
  const podcastReady = Boolean(
    input.podcastPayload?.ready
      || input.podcastPayload?.audioUrl
      || input.podcastPayload?.podcastAudioUrl
      || input.podcastPayload?.mp3Key
      || input.podcastPayload?.audioBase64,
  );
  const synthOk =
    dossier.status === 'live_synthesis' || dossier.status === 'authored';
  if (agentsOk && synthOk && (bayanReady || podcastReady || Boolean(dossier.roundtableTurns?.length))) {
    if (bayanReady && podcastReady) return 'complete';
    return 'partial';
  }
  if (agentsOk || synthOk) return 'partial';
  return 'error';
}

export function toArchiveSummary(session: ArchiveSession): ArchiveSessionSummary {
  const bayanReady = Boolean(
    session.bayanPayload?.ready
      || session.bayanPayload?.audioUrl
      || session.bayanPayload?.bayanAudioUrl
      || session.bayanPayload?.mp3Key
      || session.bayanPayload?.audioBase64,
  );
  const podcastReady = Boolean(
    session.podcastPayload?.ready
      || session.podcastPayload?.audioUrl
      || session.podcastPayload?.podcastAudioUrl
      || session.podcastPayload?.mp3Key
      || session.podcastPayload?.audioBase64,
  );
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
    dossierId: session.dossier?.id,
    pipelineTiming: session.dossier?.pipelineTiming ?? null,
  };
}
