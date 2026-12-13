/**
 * Platform Audit index: durable logging of completed research into archive sessions,
 * plus one-shot backfill from seven-agent-cache (history / saved dossiers / hash files).
 */
import fs from 'node:fs';
import path from 'node:path';
import { persistRoot } from '../persist.ts';
import type { SevenAgentResearchDossier } from '../../shared/sevenAgentTypes.ts';
import { toLang, type Lang } from '../../shared/sources.ts';
import {
  findArchiveSessionForUserDossier,
  getArchiveSession,
  hasArchiveSessionForDossier,
  listAllArchiveSessions,
  ownerScopedArchiveId,
  upsertArchiveSession,
} from './archiveStore.ts';
import type { ArchiveSession } from '../../shared/research/archiveSession.ts';

const LEGACY_USER_ID = 'legacy-unattributed';
const LEGACY_USER_EMAIL = 'legacy@local';

let backfillRan = false;

function sevenAgentCacheDir(): string {
  return path.join(persistRoot(), 'seven-agent-cache');
}

function readJsonArray(file: string): SevenAgentResearchDossier[] {
  try {
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? (parsed as SevenAgentResearchDossier[]) : [];
  } catch {
    return [];
  }
}

function isDossier(value: unknown): value is SevenAgentResearchDossier {
  if (!value || typeof value !== 'object') return false;
  const body = value as Record<string, unknown>;
  return typeof body.id === 'string' && typeof body.question === 'string' && Array.isArray(body.agents);
}

function dossierQuality(dossier: SevenAgentResearchDossier | null | undefined): number {
  if (!dossier) return -1;
  const status = String(dossier.status || '').toLowerCase();
  if (status === 'unavailable') return 0;
  if (status === 'sources_only') return 1;
  const agentsOk = Array.isArray(dossier.agents) && dossier.agents.length >= 6;
  if (status === 'live_synthesis' || status === 'authored') return agentsOk ? 4 : 3;
  if (agentsOk) return 2;
  return 1;
}

function hasStudioMasters(session: ArchiveSession | null | undefined): boolean {
  if (!session) return false;
  const ready = (payload: ArchiveSession['bayanPayload']) =>
    Boolean(
      payload?.ready
        || payload?.audioUrl
        || payload?.bayanAudioUrl
        || payload?.podcastAudioUrl
        || payload?.mp3Key
        || payload?.audioBase64,
    );
  return ready(session.bayanPayload) || ready(session.podcastPayload);
}

/** Persist a completed (or partial) research run into the Platform Audit archive index. */
export function recordCompletedResearchForAudit(input: {
  dossier: SevenAgentResearchDossier;
  userId?: string | null;
  userEmail?: string | null;
  researchScope?: string;
}): void {
  const dossier = input.dossier;
  if (!dossier?.id || !dossier.question) return;
  const userId = String(input.userId || '').trim() || LEGACY_USER_ID;
  const userEmail = String(input.userEmail || '').trim().toLowerCase() || LEGACY_USER_EMAIL;
  const language = toLang(dossier.lang || 'en');
  try {
    const sameDossier = findArchiveSessionForUserDossier(userId, dossier.id);
    // Language-independent dossier ids (e.g. modern benchmarks) must not clobber
    // a saved EN session with a TA/SI rerun — keep a lang-suffixed audit row.
    if (sameDossier && toLang(sameDossier.language) !== language) {
      const variantKey = `${dossier.id}__lang_${language}`;
      const variantExisting = getArchiveSession(ownerScopedArchiveId(userId, variantKey));
      if (variantExisting) {
        const incomingQ = dossierQuality(dossier);
        const existingQ = dossierQuality(variantExisting.dossier);
        const worsening =
          incomingQ < existingQ
          || (incomingQ <= 1 && (existingQ >= 2 || hasStudioMasters(variantExisting)));
        if (worsening) return;
      }
      upsertArchiveSession({
        sessionKey: variantKey,
        userId,
        userEmail,
        question: dossier.question,
        language,
        researchScope: input.researchScope || sameDossier.researchScope || 'islamic',
        createdAt: variantExisting?.createdAt || dossier.createdAt,
        dossier,
        bayanPayload: variantExisting?.bayanPayload,
        podcastPayload: variantExisting?.podcastPayload,
        // Do not inherit studio payloads from the other-language base row.
      });
      return;
    }

    const existing =
      sameDossier
      || getArchiveSession(ownerScopedArchiveId(userId, dossier.id))
      || (userId !== LEGACY_USER_ID ? null : getArchiveSession(dossier.id));

    if (existing) {
      const incomingQ = dossierQuality(dossier);
      const existingQ = dossierQuality(existing.dossier);
      const worsening =
        incomingQ < existingQ
        || (incomingQ <= 1 && (existingQ >= 2 || hasStudioMasters(existing)));
      if (worsening) {
        // Failed / empty rerun must not wipe a saved complete/partial session.
        return;
      }
    }

    upsertArchiveSession({
      id: existing?.id,
      userId,
      userEmail,
      question: dossier.question,
      language,
      researchScope: input.researchScope || existing?.researchScope || 'islamic',
      createdAt: existing?.createdAt || dossier.createdAt,
      dossier,
      bayanPayload: existing?.bayanPayload,
      podcastPayload: existing?.podcastPayload,
    });
  } catch (err) {
    console.error('[platform-audit-index] record failed', err instanceof Error ? err.message : err);
  }
}

function collectCachedDossiers(): SevenAgentResearchDossier[] {
  const dir = sevenAgentCacheDir();
  const byId = new Map<string, SevenAgentResearchDossier>();
  const push = (dossier: SevenAgentResearchDossier | null | undefined) => {
    if (!dossier?.id || !dossier.question) return;
    const prev = byId.get(dossier.id);
    if (!prev) {
      byId.set(dossier.id, dossier);
      return;
    }
    const prevQ = dossierQuality(prev);
    const nextQ = dossierQuality(dossier);
    if (nextQ > prevQ) {
      byId.set(dossier.id, dossier);
      return;
    }
    if (nextQ < prevQ) return;
    const prevAt = Date.parse(prev.createdAt || '') || 0;
    const nextAt = Date.parse(dossier.createdAt || '') || 0;
    if (nextAt >= prevAt) byId.set(dossier.id, dossier);
  };

  for (const dossier of readJsonArray(path.join(dir, 'history-index.json'))) push(dossier);
  for (const dossier of readJsonArray(path.join(dir, 'saved-dossiers.json'))) push(dossier);

  try {
    if (!fs.existsSync(dir)) return [...byId.values()];
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      if (name === 'history-index.json' || name === 'saved-dossiers.json') continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        if (isDossier(raw)) push(raw);
      } catch {
        /* ignore bad cache file */
      }
    }
  } catch {
    /* ignore */
  }
  return [...byId.values()];
}

/**
 * Materialize missing archive sessions from seven-agent-cache so Platform Audit
 * lists historical completed/partial research even when Save was never clicked.
 * Safe to call repeatedly; skips any dossier already indexed under any owner.
 */
export function backfillPlatformAuditFromLocalCaches(): { scanned: number; created: number } {
  const dossiers = collectCachedDossiers();
  let created = 0;
  for (const dossier of dossiers) {
    if (hasArchiveSessionForDossier(dossier.id)) continue;
    try {
      upsertArchiveSession({
        userId: LEGACY_USER_ID,
        userEmail: LEGACY_USER_EMAIL,
        question: dossier.question,
        language: toLang((dossier.lang as Lang) || 'en'),
        researchScope: 'islamic',
        createdAt: dossier.createdAt,
        dossier,
      });
      created += 1;
    } catch {
      /* skip one bad dossier */
    }
  }
  return { scanned: dossiers.length, created };
}

/** Run backfill at most once per process, then list all archive sessions. */
export function listPlatformAuditSessions(
  filters: Parameters<typeof listAllArchiveSessions>[0] = {},
): ReturnType<typeof listAllArchiveSessions> {
  if (!backfillRan) {
    backfillRan = true;
    try {
      const result = backfillPlatformAuditFromLocalCaches();
      const after = listAllArchiveSessions({ limit: 1 });
      console.info('[platform-audit-index] backfill', {
        ...result,
        archiveTotal: after.total,
        persistRoot: persistRoot(),
      });
    } catch (err) {
      console.error('[platform-audit-index] backfill failed', err instanceof Error ? err.message : err);
    }
  }
  return listAllArchiveSessions(filters);
}

/** Boot-time inventory for ops (safe — counts only). */
export function logPlatformAuditStoreInventory(): void {
  try {
    const cacheDir = sevenAgentCacheDir();
    const archiveDir = path.join(persistRoot(), 'archive', 'sessions');
    const cacheFiles = fs.existsSync(cacheDir)
      ? fs.readdirSync(cacheDir).filter(n => n.endsWith('.json')).length
      : 0;
    const archiveFiles = fs.existsSync(archiveDir)
      ? fs.readdirSync(archiveDir).filter(n => n.endsWith('.json')).length
      : 0;
    console.info('[platform-audit-index] inventory', {
      persistRoot: persistRoot(),
      archiveSessionFiles: archiveFiles,
      sevenAgentCacheJsonFiles: cacheFiles,
    });
  } catch (err) {
    console.error('[platform-audit-index] inventory failed', err instanceof Error ? err.message : err);
  }
}

/** Test helper — allow re-running backfill. */
export function resetPlatformAuditBackfillFlagForTests(): void {
  backfillRan = false;
}
