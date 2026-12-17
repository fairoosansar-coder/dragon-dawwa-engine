import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { persistRoot } from '../persist.ts';
import { toLang, type Lang } from '../../shared/sources.ts';
import type { SevenAgentResearchDossier } from '../../shared/sevenAgentTypes.ts';
import {
  deriveArchiveStatus,
  toArchiveSummary,
  type ArchiveResearchScope,
  type ArchiveSession,
  type ArchiveSessionStatus,
  type ArchiveSessionSummary,
  type ArchiveStudioPayload,
} from '../../shared/research/archiveSession.ts';

/** Cap for keeping base64 inside the session JSON (after disk write we always strip it). */
const MAX_INLINE_AUDIO_CHARS = 6_000_000; // ~4.5MB base64 ceiling for emergency inline fallback

function sessionsDir(): string {
  return path.join(persistRoot(), 'archive', 'sessions');
}

function audioDir(): string {
  return path.join(persistRoot(), 'archive', 'audio');
}

function ensureDirs(): void {
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.mkdirSync(audioDir(), { recursive: true });
}

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160);
}

function sessionPath(id: string): string {
  return path.join(sessionsDir(), `${safeId(id)}.json`);
}

function audioPath(sessionId: string, kind: 'bayan' | 'podcast'): string {
  return path.join(audioDir(), `${safeId(sessionId)}-${kind}.mp3.b64`);
}

function newSessionId(): string {
  return `arc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function asStudioPayload(raw: unknown, kind: 'bayan' | 'podcast'): ArchiveStudioPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const script = typeof body.script === 'string' ? body.script : undefined;
  const scriptDigest = typeof body.scriptDigest === 'string' ? body.scriptDigest : undefined;
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType : undefined;
  const mp3Key = typeof body.mp3Key === 'string' ? body.mp3Key : null;
  // Keep inbound URLs provisional — writeStudioAudio sanitizes against session id.
  const audioUrl = typeof body.audioUrl === 'string' ? body.audioUrl : null;
  const bayanAudioUrl =
    kind === 'bayan'
      ? typeof body.bayanAudioUrl === 'string'
        ? body.bayanAudioUrl
        : audioUrl
      : undefined;
  const podcastAudioUrl =
    kind === 'podcast'
      ? typeof body.podcastAudioUrl === 'string'
        ? body.podcastAudioUrl
        : audioUrl
      : undefined;
  // Always keep inbound base64 (including large masters) so writeStudioAudio can persist to disk.
  const audioBase64 = typeof body.audioBase64 === 'string' && body.audioBase64.length > 0 ? body.audioBase64 : null;
  const timings = Array.isArray(body.timings) ? body.timings : undefined;
  const cueMarkers = Array.isArray(body.cueMarkers) ? body.cueMarkers : undefined;
  const hasArtifact = Boolean(audioBase64 || audioUrl || bayanAudioUrl || podcastAudioUrl || mp3Key);
  // Never trust client `ready: true` alone — requires an actual audio artifact.
  const ready = hasArtifact;
  if (!script && !scriptDigest && !hasArtifact) {
    return null;
  }
  const masterRevision =
    typeof body.masterRevision === 'string' ? body.masterRevision.trim() : undefined;
  const language =
    typeof body.language === 'string' ? body.language : undefined;
  const episodeId =
    typeof body.episodeId === 'string' ? body.episodeId : undefined;
  const trackKind =
    typeof body.trackKind === 'string' ? body.trackKind : kind === 'bayan' ? 'bayan' : 'roundtable';
  return {
    script,
    scriptDigest,
    renderDigest: typeof body.renderDigest === 'string' ? body.renderDigest : undefined,
    audioUrl: audioUrl || bayanAudioUrl || podcastAudioUrl || null,
    bayanAudioUrl: kind === 'bayan' ? bayanAudioUrl || audioUrl || null : undefined,
    podcastAudioUrl: kind === 'podcast' ? podcastAudioUrl || audioUrl || null : undefined,
    mp3Key,
    mimeType: mimeType || (hasArtifact ? 'audio/mpeg' : undefined),
    audioBase64,
    timings: timings as ArchiveStudioPayload['timings'],
    cueMarkers,
    ready,
    updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : new Date().toISOString(),
    masterRevision: masterRevision || null,
    language: language || null,
    episodeId: episodeId || null,
    trackKind,
  };
}

function studioAudioKey(sessionId: string, kind: 'bayan' | 'podcast'): string {
  return `archive/${safeId(sessionId)}-${kind}.mp3.b64`;
}

/** Copy disk master from a prior session id when migrating onto owner-scoped ids. */
function migrateStudioAudioFile(
  fromId: string,
  toId: string,
  kind: 'bayan' | 'podcast',
): boolean {
  if (!fromId || !toId || fromId === toId) return false;
  ensureDirs();
  const src = audioPath(fromId, kind);
  const dest = audioPath(toId, kind);
  if (!fs.existsSync(src)) return false;
  if (!fs.existsSync(dest)) {
    try {
      fs.copyFileSync(src, dest);
    } catch {
      return false;
    }
  }
  return fs.existsSync(dest);
}

function deleteStudioAudioFile(sessionId: string, kind: 'bayan' | 'podcast'): void {
  try {
    const file = audioPath(sessionId, kind);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    /* ignore */
  }
}

function writeStudioAudio(
  sessionId: string,
  kind: 'bayan' | 'podcast',
  payload: ArchiveStudioPayload | null | undefined,
  previousSessionIds: string[] = [],
): ArchiveStudioPayload | null {
  if (!payload) return null;
  ensureDirs();
  let next = { ...payload };
  const canonicalUrl = `/api/archive/${encodeURIComponent(sessionId)}/audio/${kind}`;
  const key = studioAudioKey(sessionId, kind);
  if (payload.audioBase64 && payload.audioBase64.length > 0) {
    try {
      fs.writeFileSync(audioPath(sessionId, kind), payload.audioBase64, 'utf8');
      next = {
        ...next,
        mp3Key: key,
        // Always strip base64 from JSON after a successful disk write (including large masters).
        audioBase64: undefined,
        audioUrl: canonicalUrl,
        bayanAudioUrl: kind === 'bayan' ? canonicalUrl : undefined,
        podcastAudioUrl: kind === 'podcast' ? canonicalUrl : undefined,
        ready: true,
        mimeType: next.mimeType || 'audio/mpeg',
        updatedAt: new Date().toISOString(),
      };
      return next;
    } catch {
      // Disk write failed — keep a small inline only if it fits; otherwise mark not ready.
      if (payload.audioBase64.length <= MAX_INLINE_AUDIO_CHARS) {
        return {
          ...next,
          audioUrl: null,
          bayanAudioUrl: kind === 'bayan' ? null : undefined,
          podcastAudioUrl: kind === 'podcast' ? null : undefined,
          mp3Key: null,
          ready: true,
        };
      }
      return {
        ...next,
        audioBase64: undefined,
        audioUrl: null,
        bayanAudioUrl: kind === 'bayan' ? null : undefined,
        podcastAudioUrl: kind === 'podcast' ? null : undefined,
        mp3Key: null,
        ready: false,
      };
    }
  }

  // Id migration (bare → owner-scoped): copy prior disk masters before we rewrite URLs.
  for (const priorId of previousSessionIds) {
    if (migrateStudioAudioFile(priorId, sessionId, kind)) break;
  }

  const destExists = fs.existsSync(audioPath(sessionId, kind));
  if (destExists) {
    return {
      ...next,
      mp3Key: key,
      audioUrl: canonicalUrl,
      bayanAudioUrl: kind === 'bayan' ? canonicalUrl : undefined,
      podcastAudioUrl: kind === 'podcast' ? canonicalUrl : undefined,
      ready: true,
      mimeType: next.mimeType || 'audio/mpeg',
      audioBase64: undefined,
    };
  }

  // Never mark ready from a prior URL alone — rewriting it onto this id without
  // a successful disk copy would leave Play/Download pointing at a missing file.
  return {
    ...next,
    audioUrl: null,
    bayanAudioUrl: kind === 'bayan' ? null : undefined,
    podcastAudioUrl: kind === 'podcast' ? null : undefined,
    mp3Key: null,
    ready: false,
    audioBase64: undefined,
  };
}

function readSessionFile(id: string): ArchiveSession | null {
  try {
    const raw = JSON.parse(fs.readFileSync(sessionPath(id), 'utf8')) as ArchiveSession;
    if (!raw?.id || !raw.dossier) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeSessionFile(session: ArchiveSession): ArchiveSession {
  ensureDirs();
  fs.writeFileSync(sessionPath(session.id), JSON.stringify(session), 'utf8');
  return session;
}

export function readArchiveAudioBase64(
  sessionId: string,
  kind: 'bayan' | 'podcast',
): { audioBase64: string; mimeType: string } | null {
  try {
    const file = audioPath(sessionId, kind);
    if (!fs.existsSync(file)) {
      const session = readSessionFile(sessionId);
      const payload = kind === 'bayan' ? session?.bayanPayload : session?.podcastPayload;
      if (payload?.audioBase64) {
        return { audioBase64: payload.audioBase64, mimeType: payload.mimeType || 'audio/mpeg' };
      }
      return null;
    }
    const audioBase64 = fs.readFileSync(file, 'utf8');
    if (!audioBase64) return null;
    return { audioBase64, mimeType: 'audio/mpeg' };
  } catch {
    return null;
  }
}

export interface UpsertArchiveInput {
  id?: string;
  /**
   * Optional key used for owner-scoped file naming instead of `dossier.id`.
   * Keeps language variants (same modern-benchmark dossier id, different lang)
   * from colliding while leaving `dossier.id` unchanged for hydrate/reopen.
   */
  sessionKey?: string;
  question?: string;
  language?: Lang | string;
  researchScope?: ArchiveResearchScope;
  userId: string;
  userEmail: string;
  createdAt?: string;
  dossier?: SevenAgentResearchDossier;
  bayanPayload?: unknown;
  podcastPayload?: unknown;
  status?: ArchiveSessionStatus;
}

/** Owner-scoped archive id so two seekers can save the same dossier hash without colliding. */
export function ownerScopedArchiveId(userId: string, dossierId: string): string {
  return safeId(`u_${userId}__${dossierId}`);
}

export function findArchiveSessionForUserDossier(
  userId: string,
  dossierId: string,
): ArchiveSession | null {
  const scoped = readSessionFile(ownerScopedArchiveId(userId, dossierId));
  if (scoped && scoped.userId === userId) return scoped;
  // Legacy: earlier builds keyed the file by bare dossier id.
  const legacy = readSessionFile(dossierId);
  if (legacy && legacy.userId === userId) return legacy;
  return null;
}

/**
 * Resolve an archive id for a requester: prefer the caller's owner-scoped
 * session (and owned legacy bare-id) before any other file at that path.
 * Prevents bare dossier ids from 403ing on another account's leftover file
 * or serving a stale legacy session when the scoped file has newer masters.
 */
export function resolveArchiveSessionForUser(
  userId: string,
  rawId: string,
): ArchiveSession | null {
  const owned = findArchiveSessionForUserDossier(userId, rawId);
  if (owned) return owned;
  const exact = readSessionFile(rawId);
  if (exact && exact.userId === userId) return exact;
  return null;
}

function deleteSessionFile(id: string): void {
  try {
    const file = sessionPath(id);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    /* ignore */
  }
}

export function upsertArchiveSession(input: UpsertArchiveInput): ArchiveSession {
  const dossierHint =
    input.dossier && typeof input.dossier === 'object' && typeof input.dossier.id === 'string'
      ? input.dossier.id
      : undefined;

  // Prefer the caller's owned scoped/legacy session for THIS dossier over a
  // bare-id leftover. Never treat an unrelated older archive id as the source
  // session when the payload carries a different dossier.
  // sessionKey rows are language/variant forks — do not inherit the base dossier file.
  let existing: ArchiveSession | null = null;
  if (dossierHint && !String(input.sessionKey || '').trim()) {
    existing = findArchiveSessionForUserDossier(input.userId, dossierHint);
  }
  if (!existing && input.sessionKey) {
    const keyed = readSessionFile(ownerScopedArchiveId(input.userId, String(input.sessionKey).trim()));
    if (keyed && keyed.userId === input.userId) existing = keyed;
  }
  if (!existing && input.id) {
    const byId = readSessionFile(input.id);
    if (byId && byId.userId === input.userId) {
      const byDossierId = typeof byId.dossier?.id === 'string' ? byId.dossier.id : '';
      if (!dossierHint || !byDossierId || safeId(byDossierId) === safeId(dossierHint)) {
        existing = byId;
      }
    } else if (byId && byId.userId !== input.userId) {
      // Shared bare dossier leftovers are skipped — we write owner-scoped below.
      // Only forbid when the client names a foreign session with no dossier remapping.
      if (!dossierHint) {
        const err = new Error('Archive session belongs to another account.') as Error & { status?: number };
        err.status = 403;
        throw err;
      }
    }
  }

  const language = toLang(input.language ?? existing?.language ?? input.dossier?.lang ?? 'en');
  const dossier = (input.dossier ?? existing?.dossier) as SevenAgentResearchDossier | undefined;
  if (!dossier || typeof dossier !== 'object') {
    const err = new Error('dossier is required') as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const question = String(input.question ?? existing?.question ?? dossier.question ?? '').trim();
  if (!question) {
    const err = new Error('question is required') as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const dossierId = typeof dossier.id === 'string' && dossier.id ? dossier.id : dossierHint;
  const explicitSessionKey = String(input.sessionKey || '').trim();
  const sessionKey = explicitSessionKey || dossierId;
  // Language/variant forks use a distinct sessionKey — never migrate/delete the
  // base-language row that still owns the bare dossier id.
  const isVariantKey = Boolean(explicitSessionKey && dossierId && safeId(explicitSessionKey) !== safeId(dossierId));
  // Always write owner-scoped when we know the dossier id — never keep growing
  // the bare-id collision surface.
  const id =
    (sessionKey ? ownerScopedArchiveId(input.userId, sessionKey) : undefined)
    || (existing?.id && existing.userId === input.userId ? existing.id : undefined)
    || (input.id ? safeId(input.id) : undefined)
    || newSessionId();

  // Only migrate audio/JSON from prior ids that belong to THIS dossier
  // (bare dossier id or same-dossier existing), never from an unrelated save.
  // Variant sessionKey writes stay isolated — do not pull or delete the base row.
  const previousSessionIds: string[] = [];
  if (!isVariantKey) {
    const sameDossierExisting =
      existing?.id
      && existing.id !== id
      && existing.userId === input.userId
      && dossierId
      && typeof existing.dossier?.id === 'string'
      && safeId(existing.dossier.id) === safeId(dossierId);
    if (sameDossierExisting) {
      previousSessionIds.push(existing!.id);
    }
    if (dossierId) {
      const legacyId = safeId(dossierId);
      if (legacyId !== id && !previousSessionIds.includes(legacyId)) {
        const legacy = readSessionFile(legacyId);
        if (legacy && legacy.userId === input.userId) {
          previousSessionIds.push(legacyId);
        }
      }
    }
  }

  const bayanIn =
    input.bayanPayload !== undefined
      ? asStudioPayload(input.bayanPayload, 'bayan')
      : existing?.bayanPayload ?? null;
  const podcastIn =
    input.podcastPayload !== undefined
      ? asStudioPayload(input.podcastPayload, 'podcast')
      : existing?.podcastPayload ?? null;

  const bayanPayload = writeStudioAudio(id, 'bayan', bayanIn, previousSessionIds);
  const podcastPayload = writeStudioAudio(id, 'podcast', podcastIn, previousSessionIds);
  const now = new Date().toISOString();
  const status =
    input.status
    || deriveArchiveStatus({ dossier, bayanPayload, podcastPayload });

  const session: ArchiveSession = {
    id,
    question,
    language,
    researchScope: input.researchScope ?? existing?.researchScope ?? 'islamic',
    userId: input.userId,
    userEmail: (input.userEmail || existing?.userEmail || '').trim().toLowerCase(),
    createdAt: existing?.createdAt || input.createdAt || dossier.createdAt || now,
    updatedAt: now,
    status,
    dossier: { ...dossier, question: dossier.question || question, lang: dossier.lang || language },
    bayanPayload,
    podcastPayload,
  };
  const written = writeSessionFile(session);

  // Drop same-dossier leftovers only after every prior master for that id has
  // landed on the new session (or never existed). Keep the prior JSON when any
  // kind failed to copy — the audio route needs the session record to serve bytes.
  for (const priorId of previousSessionIds) {
    let allMastersMigrated = true;
    for (const kind of ['bayan', 'podcast'] as const) {
      const priorHad = fs.existsSync(audioPath(priorId, kind));
      if (!priorHad) continue;
      if (fs.existsSync(audioPath(id, kind))) {
        deleteStudioAudioFile(priorId, kind);
      } else {
        allMastersMigrated = false;
      }
    }
    if (allMastersMigrated) {
      deleteSessionFile(priorId);
    }
  }

  return written;
}

export function getArchiveSession(id: string): ArchiveSession | null {
  return readSessionFile(id);
}

/** True when any archive session (any owner) already indexes this dossier id. */
export function hasArchiveSessionForDossier(dossierId: string): boolean {
  const id = String(dossierId || '').trim();
  if (!id) return false;
  if (readSessionFile(id)) return true;
  ensureDirs();
  try {
    for (const name of fs.readdirSync(sessionsDir())) {
      if (!name.endsWith('.json')) continue;
      const session = readSessionFile(name.replace(/\.json$/, ''));
      if (session?.dossier?.id && safeId(session.dossier.id) === safeId(id)) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function ownedArchiveSessions(userId: string): ArchiveSession[] {
  ensureDirs();
  const files = fs.readdirSync(sessionsDir()).filter(name => name.endsWith('.json'));
  const items: ArchiveSession[] = [];
  for (const file of files) {
    const session = readSessionFile(file.replace(/\.json$/, ''));
    if (session && session.userId === userId) items.push(session);
  }
  return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function listArchiveSessionsForUser(userId: string): ArchiveSessionSummary[] {
  return ownedArchiveSessions(userId).map(toArchiveSummary);
}

export interface ListAllArchiveFilters {
  language?: string;
  email?: string;
  status?: string;
  limit?: number;
  offset?: number;
}

export function listAllArchiveSessions(filters: ListAllArchiveFilters = {}): {
  items: ArchiveSessionSummary[];
  total: number;
  limit: number;
  offset: number;
} {
  ensureDirs();
  const files = fs.readdirSync(sessionsDir()).filter(name => name.endsWith('.json'));
  let items: ArchiveSession[] = [];
  for (const file of files) {
    const session = readSessionFile(file.replace(/\.json$/, ''));
    if (session) items.push(session);
  }
  items.sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  );

  const language = filters.language?.trim().toLowerCase();
  const email = filters.email?.trim().toLowerCase();
  const status = filters.status?.trim().toLowerCase();
  if (language) {
    items = items.filter(item => String(item.language).toLowerCase() === language);
  }
  if (email) {
    items = items.filter(item => item.userEmail.toLowerCase().includes(email));
  }
  if (status) {
    items = items.filter(item => item.status === status);
  }

  const total = items.length;
  const limit = Math.min(Math.max(Number(filters.limit) || 50, 1), 200);
  const offset = Math.max(Number(filters.offset) || 0, 0);
  const page = items.slice(offset, offset + limit).map(toArchiveSummary);
  return { items: page, total, limit, offset };
}

/** Test helper — wipe archive sessions under the current persist root. */
export function clearArchiveSessionsForTests(): void {
  try {
    const dir = sessionsDir();
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      fs.unlinkSync(path.join(dir, name));
    }
  } catch {
    /* ignore */
  }
  try {
    const dir = audioDir();
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      fs.unlinkSync(path.join(dir, name));
    }
  } catch {
    /* ignore */
  }
}
