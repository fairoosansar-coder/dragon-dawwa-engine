import {
  agentRegistryEntryForSpeaker,
  type AgentRegistryEntry,
} from '../../shared/agentRegistry.ts';
import { sha256Hex } from '../../shared/research/revision.ts';
import type { ArchiveStudioPayload } from '../../shared/research/archiveSession.ts';

const DB_NAME = 'dragon-dawwa';
const STORE = 'episode-audio';
const MASTER_STORE = 'episode-master-audio';

export function episodeAudioKey(language: string, revision: string, question: string): string {
  return `${language}:${revision}:${question.trim().slice(0, 180)}`;
}

/** Resolve a roundtable speaker to the canonical Host/01–07 registry entry (voices 1:1). */
export function episodeSpeakerCast(speaker: string): AgentRegistryEntry {
  return agentRegistryEntryForSpeaker(speaker);
}

export function episodeSpeakerElevenLabsVoiceId(speaker: string): string {
  return episodeSpeakerCast(speaker).elevenLabsVoiceId;
}

/**
 * Card A Bayan female-voice ban list from product brief:
 * Classic suffix `*-A` / `*-C` / `*-E` / `*-F`, plus Lily / Alice / Sarah.
 * Does NOT ban `*-B` / `*-D` / `*-J` / `*-I` (male Classic seats).
 */
const FEMALE_BAYAN_NAME_RE = /^(?:Lily|Alice|Sarah)$/i;
const FEMALE_BAYAN_SUFFIX_RE = /-(?:A|C|E|F)$/i;
/** Known female Gemini / Chirp prebuilts that must never land on Card A. */
const FEMALE_BAYAN_PREBUILT_RE = /^(?:Kore|Aoede|Zephyr|Callirrhoe|Autonoe|Despina|Erinome|Gacrux|Laomedeia|Pulcherrima|Sulafat|Vindemiatrix|Leda)$/i;

/** Bare prebuilt leaf from `en-US-Chirp3-HD-Kore` → `Kore`, or bare `Kore`. */
export function bayanVoicePrebuiltLeaf(voiceName: string): string {
  const v = String(voiceName || '').trim();
  const chirp = v.match(/Chirp3-HD-([A-Za-z]+)$/i);
  if (chirp?.[1]) return chirp[1];
  // Trailing Classic letter suffix is not a Gemini prebuilt leaf.
  if (/^(?:en-US|ta-IN|si-LK|ar-XA)-/i.test(v)) return '';
  return v;
}

export function isFemaleBannedBayanVoice(voiceName: string | null | undefined): boolean {
  const v = String(voiceName || '').trim();
  if (!v) return false;
  if (FEMALE_BAYAN_NAME_RE.test(v)) return true;
  const leaf = bayanVoicePrebuiltLeaf(v);
  if (leaf && FEMALE_BAYAN_PREBUILT_RE.test(leaf)) return true;
  // Classic Google names like ta-IN-Wavenet-A / en-US-Neural2-F
  if (FEMALE_BAYAN_SUFFIX_RE.test(v)) return true;
  return false;
}

/**
 * Runtime assertion — Card A Bayan *narrator* (body) must stay male.
 * Chapter-heading Presenter may use a cute female voice; callers skip this
 * assert for `role === 'presenter'`.
 */
export function assertMaleOnlyBayanVoice(voiceName: string | null | undefined): void {
  const v = String(voiceName || '').trim();
  if (!v) return;
  if (isFemaleBannedBayanVoice(v)) {
    throw new Error(
      `Card A Bayan narrator forbids female voice "${v}" (*-A/*-C/*-E/*-F, Lily, Alice, Sarah, or female Gemini prebuilts).`,
    );
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(MASTER_STORE)) db.createObjectStore(MASTER_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

export async function loadEpisodeClips(key: string): Promise<Record<string, string>> {
  const db = await openDb();
  if (!db) return {};
  return new Promise(resolve => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => {
      const value = request.result as { clips?: Record<string, string> } | undefined;
      resolve(value?.clips ?? {});
    };
    request.onerror = () => resolve({});
  });
}

export async function saveEpisodeClip(key: string, index: number, audio: string): Promise<void> {
  const db = await openDb();
  if (!db || !audio) return;
  const clips = await loadEpisodeClips(key);
  clips[String(index)] = audio;
  await new Promise<void>(resolve => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ clips }, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** Short digest of the speech script that produced a master MP3. */
export function episodeMasterScriptDigest(scriptText: string): string {
  return sha256Hex(String(scriptText || '').replace(/\s+/g, ' ').trim()).slice(0, 16);
}

/** Called only after the archive has been matched to the open research board. */
export function canReuseStudioMaster(
  payload: ArchiveStudioPayload,
  current: {
    track: 'bayan' | 'roundtable';
    language: string;
    episodeId: string;
    revision: string;
    digest: string;
    script: string;
  },
): boolean {
  if (payload.trackKind && payload.trackKind !== current.track) return false;
  if (payload.language && payload.language !== current.language) return false;
  if (payload.episodeId && payload.episodeId !== current.episodeId) return false;
  const trackUrl = current.track === 'bayan' ? payload.bayanAudioUrl : payload.podcastAudioUrl;
  if (!(payload.audioBase64 || payload.audioUrl || trackUrl || payload.mp3Key)) return false;

  const script = current.script.trim();
  const archivedScript = payload.script?.trim();
  if (archivedScript && archivedScript !== script) return false;
  if (payload.renderDigest && payload.renderDigest !== current.digest) return false;
  // Archive readers store a digest of raw text. Older studio clients stored the
  // speaker-aware render digest in that same field.
  if (payload.scriptDigest && payload.scriptDigest !== current.digest
    && payload.scriptDigest !== sha256Hex(current.script).slice(0, 16)) return false;
  if (payload.masterRevision === current.revision) return true;

  // Older Podcast mixes with a known matching, non-Arabic script keep their original audio.
  return current.track === 'roundtable' && Boolean(script && (archivedScript || payload.scriptDigest))
    && !/\p{Script_Extensions=Arabic}/u.test(script);
}

export function episodeMasterKey(
  card: 'bayan' | 'roundtable',
  language: string,
  dossierId: string,
  revision: string,
  scriptDigest?: string,
): string {
  const digest = scriptDigest ? `:${scriptDigest}` : '';
  return `master:${card}:${language}:${revision}:${dossierId}${digest}`;
}

export interface EpisodeMasterPayload {
  audioBase64: string;
  mimeType: string;
  detail?: string | null;
  /** Digest of the script used to encode this master — reject stale edits. */
  scriptDigest?: string;
  /** Speech timing map for Play seek / teleprompter sync. */
  timings?: Array<{
    lineId?: string;
    segmentId?: string;
    offsetSec: number;
    durationSec: number;
    voiceRms40ms?: string;
    role?: string;
    movementId?: string;
  }>;
  /** Opaque cue marker rows from the master mix (shape matches StudioCueMarker). */
  cueMarkers?: unknown[];
}

/**
 * Cache the mastered episode MP3 so live Play and Download serve the same track.
 * When `expectedDigest` is set, rows with a mismatched / missing digest or empty
 * timings are treated as a miss so edited scripts remaster.
 */
export async function loadEpisodeMaster(
  key: string,
  expectedDigest?: string,
): Promise<EpisodeMasterPayload | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      if (!db.objectStoreNames.contains(MASTER_STORE)) {
        resolve(null);
        return;
      }
      const tx = db.transaction(MASTER_STORE, 'readonly');
      const request = tx.objectStore(MASTER_STORE).get(key);
      request.onsuccess = () => {
        const value = request.result as EpisodeMasterPayload | undefined;
        if (!value?.audioBase64) {
          resolve(null);
          return;
        }
        if (expectedDigest) {
          if (!value.scriptDigest || value.scriptDigest !== expectedDigest) {
            resolve(null);
            return;
          }
          if (!Array.isArray(value.timings) || value.timings.length === 0) {
            resolve(null);
            return;
          }
        }
        resolve(value);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveEpisodeMaster(key: string, payload: EpisodeMasterPayload): Promise<void> {
  const db = await openDb();
  if (!db || !payload.audioBase64) return;
  await new Promise<void>(resolve => {
    try {
      if (!db.objectStoreNames.contains(MASTER_STORE)) {
        resolve();
        return;
      }
      const tx = db.transaction(MASTER_STORE, 'readwrite');
      tx.objectStore(MASTER_STORE).put(payload, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
