import { authFetch } from './api.ts';
import { readSeekerSession } from './seekerAuth.ts';
import type {
  ArchiveResearchScope,
  ArchiveSession,
  ArchiveSessionSummary,
  ArchiveStudioPayload,
} from '../shared/research/archiveSession.ts';
import type { SevenAgentResearchDossier } from '../shared/sevenAgentTypes.ts';
import type { Lang } from '../shared/sources.ts';

export type { ArchiveSession, ArchiveSessionSummary, ArchiveStudioPayload };

export async function fetchAuthMe(): Promise<{
  authenticated: boolean;
  isPlatformAuditor: boolean;
  user: { id: string; email: string; name?: string } | null;
}> {
  const res = await authFetch('/api/auth/me');
  if (!res.ok) return { authenticated: false, isPlatformAuditor: false, user: null };
  return (await res.json()) as {
    authenticated: boolean;
    isPlatformAuditor: boolean;
    user: { id: string; email: string; name?: string } | null;
  };
}

export async function listMyArchive(): Promise<ArchiveSessionSummary[]> {
  const res = await authFetch('/api/archive');
  if (!res.ok) return [];
  const body = (await res.json()) as { items?: ArchiveSessionSummary[] };
  return Array.isArray(body.items) ? body.items : [];
}

export async function getArchiveSession(id: string): Promise<ArchiveSession | null> {
  const res = await authFetch(`/api/archive/${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  return (await res.json()) as ArchiveSession;
}

export async function saveArchiveSession(input: {
  id?: string;
  question: string;
  language: Lang;
  researchScope?: ArchiveResearchScope;
  dossier: SevenAgentResearchDossier;
  bayanPayload?: ArchiveStudioPayload | null;
  podcastPayload?: ArchiveStudioPayload | null;
  createdAt?: string;
}): Promise<ArchiveSession | null> {
  const session = readSeekerSession();
  if (!session?.user?.id) return null;
  const path = input.id ? `/api/archive/${encodeURIComponent(input.id)}` : '/api/archive';
  const res = await authFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: input.id,
      question: input.question,
      language: input.language,
      researchScope: input.researchScope ?? 'islamic',
      createdAt: input.createdAt,
      dossier: input.dossier,
      bayanPayload: input.bayanPayload ?? undefined,
      podcastPayload: input.podcastPayload ?? undefined,
    }),
  }, { allowNonIdempotent: true });
  if (!res.ok) return null;
  return (await res.json()) as ArchiveSession;
}

export async function listPlatformResearches(filters?: {
  language?: string;
  email?: string;
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<{ researches: ArchiveSessionSummary[]; total: number }> {
  const params = new URLSearchParams();
  if (filters?.language) params.set('language', filters.language);
  if (filters?.email) params.set('email', filters.email);
  if (filters?.status) params.set('status', filters.status);
  if (filters?.limit != null) params.set('limit', String(filters.limit));
  if (filters?.offset != null) params.set('offset', String(filters.offset));
  const qs = params.toString();
  const res = await authFetch(`/api/admin/all-researches${qs ? `?${qs}` : ''}`);
  if (res.status === 403 || res.status === 401) {
    const err = new Error('Platform auditor access required.') as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  if (!res.ok) return { researches: [], total: 0 };
  const body = (await res.json()) as { researches?: ArchiveSessionSummary[]; total?: number };
  return {
    researches: Array.isArray(body.researches) ? body.researches : [],
    total: Number(body.total) || 0,
  };
}

export async function getPlatformResearch(id: string): Promise<ArchiveSession | null> {
  const res = await authFetch(`/api/admin/researches/${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  return (await res.json()) as ArchiveSession;
}

/** Same-origin archive audio routes only — never attach Bearer to off-origin URLs. */
function isTrustedArchiveAudioPath(url: string): boolean {
  const value = url.trim();
  if (!value.startsWith('/api/archive/')) return false;
  return /\/audio\/(bayan|podcast)(?:\?|$)/.test(value);
}

/** Resolve warm master from archive payload (inline base64 or trusted audio URL). */
export async function resolveArchiveAudio(
  payload: ArchiveStudioPayload | null | undefined,
): Promise<{ audioBase64: string; mimeType: string; scriptDigest?: string } | null> {
  if (!payload) return null;
  if (payload.audioBase64) {
    return {
      audioBase64: payload.audioBase64,
      mimeType: payload.mimeType || 'audio/mpeg',
      scriptDigest: payload.scriptDigest,
    };
  }
  const url = payload.audioUrl || payload.bayanAudioUrl || payload.podcastAudioUrl;
  if (!url || !isTrustedArchiveAudioPath(url)) return null;
  try {
    // authFetch is safe here: path is relative same-origin /api/archive/... only.
    const res = await authFetch(url);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!json.audioBase64) return null;
      return {
        audioBase64: json.audioBase64,
        mimeType: json.mimeType || payload.mimeType || 'audio/mpeg',
        scriptDigest: payload.scriptDigest,
      };
    }
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
    return {
      audioBase64: btoa(binary),
      mimeType: contentType || payload.mimeType || 'audio/mpeg',
      scriptDigest: payload.scriptDigest,
    };
  } catch {
    return null;
  }
}
