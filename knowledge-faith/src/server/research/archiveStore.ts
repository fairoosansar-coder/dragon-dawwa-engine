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

const MAX_INLINE_AUDIO_CHARS = 6_000_000; // ~4.5MB base64 ceiling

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
  let audioBase64 =
    typeof body.audioBase64 === 'string' && body.audioBase64.length <= MAX_INLINE_AUDIO_CHARS
      ? body.audioBase64
      : null;
  if (typeof body.audioBase64 === 'string' && body.audioBase64.length > MAX_INLINE_AUDIO_CHARS) {
    audioBase64 = null; // oversized — persist to disk via writeStudioAudio instead
  }
  const ready =
    body.ready === true
    || Boolean(audioBase64)
    || Boolean(audioUrl || bayanAudioUrl || podcastAudioUrl || mp3Key);
  if (!script && !scriptDigest && !audioBase64 && !audioUrl && !bayanAudioUrl && !podcastAudioUrl && !mp3Key) {
    return null;
  }
  return {
    script,
    scriptDigest,
    audioUrl: audioUrl || bayanAudioUrl || podcastAudioUrl || null,
    bayanAudioUrl: kind === 'bayan' ? bayanAudioUrl || audioUrl || null : undefined,
    podcastAudioUrl: kind === 'podcast' ? podcastAudioUrl || audioUrl || null : undefined,
    mp3Key,
    mimeType: mimeType || (audioBase64 || mp3Key || audioUrl ? 'audio/mpeg' : undefined),
    audioBase64,
    ready,
    updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : new Date().toISOString(),
  };
}

function writeStudioAudio(
  sessionId: string,
  kind: 'bayan' | 'podcast',
  payload: ArchiveStudioPayload | null | undefined,
): ArchiveStudioPayload | null {
  if (!payload) return null;
  ensureDirs();
  let next = { ...payload };
  if (payload.audioBase64 && payload.audioBase64.length > 0) {
    const key = `archive/${safeId(sessionId)}-${kind}.mp3.b64`;
    try {
      fs.writeFileSync(audioPath(sessionId, kind), payload.audioBase64, 'utf8');
      next = {
        ...next,
        mp3Key: key,
        audioBase64: undefined, // keep JSON lean — serve via audio route
        audioUrl: `/api/archive/${encodeURIComponent(sessionId)}/audio/${kind}`,
        bayanAudioUrl:
          kind === 'bayan' ? `/api/archive/${encodeURIComponent(sessionId)}/audio/bayan` : next.bayanAudioUrl,
        podcastAudioUrl:
          kind === 'podcast'
            ? `/api/archive/${encodeURIComponent(sessionId)}/audio/podcast`
            : next.podcastAudioUrl,
        ready: true,
        mimeType: next.mimeType || 'audio/mpeg',
        updatedAt: new Date().toISOString(),
      };
    } catch {
      /* keep inline if disk write fails */
    }
  } else if (next.mp3Key || next.audioUrl || next.bayanAudioUrl || next.podcastAudioUrl) {
    next = {
      ...next,
      audioUrl:
        next.audioUrl
        || next.bayanAudioUrl
        || next.podcastAudioUrl
        || `/api/archive/${encodeURIComponent(sessionId)}/audio/${kind}`,
      bayanAudioUrl:
        kind === 'bayan'
          ? next.bayanAudioUrl || next.audioUrl || `/api/archive/${encodeURIComponent(sessionId)}/audio/bayan`
          : next.bayanAudioUrl,
      podcastAudioUrl:
        kind === 'podcast'
          ? next.podcastAudioUrl || next.audioUrl || `/api/archive/${encodeURIComponent(sessionId)}/audio/podcast`
          : next.podcastAudioUrl,
      ready: true,
    };
  }
  return next;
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

export function upsertArchiveSession(input: UpsertArchiveInput): ArchiveSession {
  const existing = input.id ? readSessionFile(input.id) : null;
  if (existing && existing.userId !== input.userId) {
    const err = new Error('Archive session belongs to another account.') as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  const id = existing?.id || input.id || newSessionId();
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

  const bayanIn =
    input.bayanPayload !== undefined
      ? asStudioPayload(input.bayanPayload, 'bayan')
      : existing?.bayanPayload ?? null;
  const podcastIn =
    input.podcastPayload !== undefined
      ? asStudioPayload(input.podcastPayload, 'podcast')
      : existing?.podcastPayload ?? null;

  const bayanPayload = writeStudioAudio(id, 'bayan', bayanIn);
  const podcastPayload = writeStudioAudio(id, 'podcast', podcastIn);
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
  return writeSessionFile(session);
}

export function getArchiveSession(id: string): ArchiveSession | null {
  return readSessionFile(id);
}

export function listArchiveSessionsForUser(userId: string): ArchiveSessionSummary[] {
  ensureDirs();
  const files = fs.readdirSync(sessionsDir()).filter(name => name.endsWith('.json'));
  const items: ArchiveSession[] = [];
  for (const file of files) {
    const session = readSessionFile(file.replace(/\.json$/, ''));
    if (session && session.userId === userId) items.push(session);
  }
  return items
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map(toArchiveSummary);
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
