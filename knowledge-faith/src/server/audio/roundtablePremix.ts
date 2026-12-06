/**
 * Card B Roundtable parallel Google TTS + ffmpeg premix cache.
 * Synthesizes clips with concurrency ~5, masters one continuous MP3
 * (−16 LUFS speech, −21 dB cached duff/vocal bed, −15 dB chapter chimes).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STUDIO_CAST_ORDER } from '../../shared/agentRegistry.ts';
import type { Lang } from '../../shared/sources.ts';
import {
  buildGuaranteedSevenAgentStudioCues,
} from '../../shared/research/sevenAgentStudioCues.ts';
import {
  stampRoundtableChapters,
  type RoundtableTurn,
} from '../../shared/sevenAgentTypes.ts';
import { persistRoot } from '../persist.ts';
import {
  mixComparativeEpisode,
  type ComparativeMixReport,
  type MixSpeechClip,
} from './comparativeEpisodeMix.ts';
import {
  mapWithConcurrency,
  ROUNDTABLE_STUDIO_CAST,
  ROUNDTABLE_TTS_CONCURRENCY,
  RoundtableMixCancelledError,
  synthesizeRoundtableStudioVoice,
} from './roundtableVoices.ts';
import type { BayanTtsProvider } from './bayanVoices.ts';

export interface RoundtablePremixResult {
  ok: boolean;
  dossierId: string | null;
  pack: 'classic-high-energy-roundtable';
  voiceCast: Array<{ lineId: string; speaker: string }>;
  cues: ReturnType<typeof buildGuaranteedSevenAgentStudioCues>;
  mix: ComparativeMixReport;
  timingMs: number;
  cached: boolean;
  ttsConcurrency: number;
  route: 'google-parallel-premix';
}

type CachedPremixPayload = Omit<RoundtablePremixResult, 'timingMs' | 'cached'> & {
  scriptDigest: string;
  cachedAt: string;
};

/** In-flight dedupe so Stage-2 schedule + client prefetch share one Google fan-out. */
const inflightPremix = new Map<string, Promise<RoundtablePremixResult>>();

/** Bump when voice map / mastering / digest shape changes so stale disk caches miss. */
const PREMIX_CACHE_VERSION = 'rt-premix-v3-google-chirp-bed21-ids';

/** Google Cloud TTS sync input budget is 5,000 bytes — leave headroom for UTF-8. */
export const GOOGLE_TTS_MAX_INPUT_BYTES = 4500;

function cacheDir(): string {
  const dir = path.join(persistRoot(), 'audio-cache', 'roundtable-premix');
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  return dir;
}

function voiceSettingsFingerprint(lang: Lang): string {
  return STUDIO_CAST_ORDER.map(seat => {
    const g = ROUNDTABLE_STUDIO_CAST[seat].google[lang];
    return [
      seat,
      g.voiceName,
      g.fallbackVoiceName || '',
      g.rate,
      g.pitch,
    ].join(':');
  }).join('|');
}

/**
 * Byte-aware splitter for Google Cloud TTS (5k byte sync limit).
 * Tamil/Sinhala UTF-8 can be 3 bytes/char — char-only chunkers can overshoot.
 */
export function chunkSpeechForGoogleTts(
  raw: string,
  maxBytes = GOOGLE_TTS_MAX_INPUT_BYTES,
): string[] {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const enc = new TextEncoder();
  if (enc.encode(cleaned).byteLength <= maxBytes) return [cleaned];

  const chunks: string[] = [];
  let remaining = cleaned;
  while (remaining) {
    if (enc.encode(remaining).byteLength <= maxBytes) {
      chunks.push(remaining);
      break;
    }
    let lo = 1;
    let hi = remaining.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (enc.encode(remaining.slice(0, mid)).byteLength <= maxBytes) lo = mid;
      else hi = mid - 1;
    }
    let cut = Math.max(1, lo);
    const window = remaining.slice(0, cut);
    const breakAt = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
      window.lastIndexOf('। '),
      window.lastIndexOf(' '),
    );
    if (breakAt > cut * 0.4) cut = breakAt + 1;
    const piece = remaining.slice(0, cut).trim();
    if (!piece) {
      chunks.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).trim();
      continue;
    }
    chunks.push(piece);
    remaining = remaining.slice(cut).trim();
  }
  return chunks.filter(Boolean);
}

export function roundtableScriptDigest(
  turns: RoundtableTurn[],
  lang: Lang,
): string {
  // Include stamped line ids + chapter/act so cue offsets / orb seeks stay aligned.
  const body = turns
    .map(t =>
      [
        t.id || '',
        t.chapter || '',
        t.actId || '',
        t.speaker,
        String(t.text || '').trim(),
      ].join('|'),
    )
    .join('\n');
  const voices = voiceSettingsFingerprint(lang);
  return createHash('sha256')
    .update(
      [
        PREMIX_CACHE_VERSION,
        lang,
        'bed=-21',
        'chime=-15',
        'gap=280',
        voices,
        body,
      ].join('\n'),
    )
    .digest('hex')
    .slice(0, 28);
}

function cachePath(dossierId: string, lang: Lang, digest: string): string {
  const safeId = dossierId.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'anon';
  return path.join(cacheDir(), `${safeId}.${lang}.${digest}.json`);
}

function inflightKey(dossierId: string | null, lang: Lang, digest: string): string {
  return `${dossierId || 'anon'}|${lang}|${digest}`;
}

function readPremixCache(
  dossierId: string | null,
  lang: Lang,
  digest: string,
): RoundtablePremixResult | null {
  if (!dossierId) return null;
  try {
    const file = cachePath(dossierId, lang, digest);
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as CachedPremixPayload;
    if (parsed.scriptDigest !== digest) return null;
    if (!parsed.mix?.ok || !parsed.mix.audioBase64) return null;
    return {
      ...parsed,
      timingMs: 0,
      cached: true,
    };
  } catch {
    return null;
  }
}

function writePremixCache(
  dossierId: string | null,
  lang: Lang,
  digest: string,
  result: RoundtablePremixResult,
): void {
  if (!dossierId || !result.mix.ok || !result.mix.audioBase64) return;
  try {
    const payload: CachedPremixPayload = {
      ok: result.ok,
      dossierId,
      pack: result.pack,
      voiceCast: result.voiceCast,
      cues: result.cues,
      mix: result.mix,
      ttsConcurrency: result.ttsConcurrency,
      route: result.route,
      scriptDigest: digest,
      cachedAt: new Date().toISOString(),
    };
    writeFileSync(cachePath(dossierId, lang, digest), JSON.stringify(payload), 'utf8');
  } catch {
    /* ignore */
  }
}

interface ClipJob {
  lineId: string;
  speaker: string;
  text: string;
}

interface SynthClip extends MixSpeechClip {
  provider: BayanTtsProvider;
}

async function buildClassicRoundtablePremixUncached(input: {
  turns: RoundtableTurn[];
  lang: Lang;
  dossierId: string | null;
  signal?: AbortSignal;
  digest: string;
  bypassCache?: boolean;
}): Promise<RoundtablePremixResult> {
  const started = Date.now();
  const { lang, dossierId, digest } = input;
  const stamped = stampRoundtableChapters(input.turns);
  const cues = buildGuaranteedSevenAgentStudioCues(stamped);

  const jobs: ClipJob[] = [];
  for (let turnIdx = 0; turnIdx < stamped.length; turnIdx++) {
    const turn = stamped[turnIdx]!;
    const lineId = turn.id || `rt:${turnIdx}`;
    const chunks = chunkSpeechForGoogleTts(turn.text);
    // Skip blank / whitespace-only turns — never queue empty TTS that throws.
    if (!chunks.length) continue;
    for (let i = 0; i < chunks.length; i++) {
      const text = String(chunks[i] || '').trim();
      if (!text) continue;
      jobs.push({
        lineId: i === 0 ? lineId : `${lineId}#${i + 1}`,
        speaker: turn.speaker,
        text,
      });
    }
  }

  if (!jobs.length) {
    return {
      ok: false,
      dossierId,
      pack: 'classic-high-energy-roundtable',
      voiceCast: [],
      cues,
      mix: {
        ok: false,
        engine: 'unavailable',
        mimeType: 'audio/mpeg',
        audioBase64: null,
        loudnessTargetLufs: -16,
        gapMs: 280,
        cuesUsed: [],
        speechTimings: [],
        detail: 'No roundtable speech clips to synthesize.',
        failCode: 'NO_SPEECH',
      },
      timingMs: Date.now() - started,
      cached: false,
      ttsConcurrency: ROUNDTABLE_TTS_CONCURRENCY,
      route: 'google-parallel-premix',
    };
  }

  const assertNotCancelled = () => {
    if (input.signal?.aborted) {
      throw new RoundtableMixCancelledError();
    }
  };

  assertNotCancelled();
  const synthStarted = Date.now();
  // Abort remaining TTS when one worker fails so we stop paying for a doomed mix.
  const poolAbort = new AbortController();
  const onOuterAbort = () => {
    if (!poolAbort.signal.aborted) poolAbort.abort();
  };
  input.signal?.addEventListener('abort', onOuterAbort, { once: true });
  const poolSignal =
    typeof AbortSignal.any === 'function' && input.signal
      ? AbortSignal.any([input.signal, poolAbort.signal])
      : poolAbort.signal;
  let clips: SynthClip[];
  try {
    clips = await mapWithConcurrency(
      jobs,
      ROUNDTABLE_TTS_CONCURRENCY,
      async (job): Promise<SynthClip> => {
        assertNotCancelled();
        if (poolAbort.signal.aborted) throw new RoundtableMixCancelledError();
        const voice = await synthesizeRoundtableStudioVoice({
          text: job.text,
          lang,
          speaker: job.speaker,
          signal: poolSignal,
        });
        return {
          lineId: job.lineId,
          speaker: job.speaker,
          audioBase64: voice.audioBase64,
          mimeType: voice.mimeType,
          provider: voice.provider,
        };
      },
    );
  } catch (err) {
    if (!poolAbort.signal.aborted) poolAbort.abort();
    throw err;
  } finally {
    input.signal?.removeEventListener('abort', onOuterAbort);
  }
  const synthMs = Date.now() - synthStarted;
  console.info(
    `[roundtable-premix] parallel-tts clips=${clips.length} concurrency=${ROUNDTABLE_TTS_CONCURRENCY} synthMs=${synthMs}`,
  );

  assertNotCancelled();
  // Card B mastering: −16 LUFS speech, −21 dB vocal/duff bed, −15 dB chapter chimes.
  const mix = await mixComparativeEpisode({
    clips,
    cues,
    signal: input.signal,
    bedDb: -21,
    chimeDb: -15,
    gapMs: 280,
  });

  const timingMs = Date.now() - started;
  console.info(
    `[roundtable-premix] mastered ok=${mix.ok} totalMs=${timingMs} synthMs=${synthMs} detail=${mix.detail.slice(0, 120)}`,
  );

  const result: RoundtablePremixResult = {
    ok: mix.ok,
    dossierId,
    pack: 'classic-high-energy-roundtable',
    voiceCast: clips.map(c => ({ lineId: c.lineId, speaker: c.speaker })),
    cues,
    mix,
    timingMs,
    cached: false,
    ttsConcurrency: ROUNDTABLE_TTS_CONCURRENCY,
    route: 'google-parallel-premix',
  };

  const usedOffline = clips.some(c => c.provider === 'offline-synth');
  // Soft-skipped / silence-padded mixes can still be ok:true — do not durable-cache incomplete speech.
  const speechComplete =
    mix.ok
    && mix.speechTimings.length === jobs.length
    && !/soft-skipped|silence pad/i.test(mix.detail || '');
  if (!input.bypassCache && !usedOffline && speechComplete) {
    writePremixCache(dossierId, lang, digest, result);
  } else if (usedOffline || !speechComplete) {
    console.warn(
      `[roundtable-premix] skipping durable cache — offline=${usedOffline} complete=${speechComplete} timings=${mix.speechTimings.length}/${jobs.length}`,
    );
  }

  return result;
}

/**
 * Parallel-synthesize all Roundtable turns and ffmpeg-master one continuous MP3.
 * Concurrent callers for the same dossier/lang/script share one in-flight build.
 */
export async function buildClassicRoundtablePremix(input: {
  turns: RoundtableTurn[];
  lang: Lang;
  dossierId?: string | null;
  signal?: AbortSignal;
  /** Skip disk cache (timing benches). */
  bypassCache?: boolean;
}): Promise<RoundtablePremixResult> {
  if (input.signal?.aborted) throw new RoundtableMixCancelledError();

  const lang = input.lang;
  const dossierId = input.dossierId?.trim() || null;
  const stamped = stampRoundtableChapters(input.turns);
  const digest = roundtableScriptDigest(stamped, lang);

  if (!input.bypassCache) {
    const cached = readPremixCache(dossierId, lang, digest);
    if (cached) {
      console.info(
        `[roundtable-premix] cache-hit dossier=${dossierId} lang=${lang} digest=${digest}`,
      );
      return cached;
    }
  }

  const key = inflightKey(dossierId, lang, digest);
  const existing = !input.bypassCache ? inflightPremix.get(key) : undefined;
  if (existing) {
    console.info(
      `[roundtable-premix] join-inflight dossier=${dossierId} lang=${lang} digest=${digest}`,
    );
    const shared = await existing;
    if (input.signal?.aborted) throw new RoundtableMixCancelledError();
    return shared;
  }

  // Shared builds omit the caller's AbortSignal so Stage-2 + prefetch can finish together.
  // Solo / bypass builds honor cancel so Play→seek does not keep paying for TTS.
  const honorSignal = Boolean(input.bypassCache || !dossierId);
  const work = buildClassicRoundtablePremixUncached({
    turns: stamped,
    lang,
    dossierId,
    signal: honorSignal ? input.signal : undefined,
    digest,
    bypassCache: input.bypassCache,
  }).finally(() => {
    if (inflightPremix.get(key) === work) inflightPremix.delete(key);
  });

  if (!input.bypassCache) {
    inflightPremix.set(key, work);
  }

  try {
    const result = await work;
    if (input.signal?.aborted) throw new RoundtableMixCancelledError();
    return result;
  } catch (err) {
    if (input.signal?.aborted || err instanceof RoundtableMixCancelledError) {
      throw err instanceof RoundtableMixCancelledError
        ? err
        : new RoundtableMixCancelledError();
    }
    throw err;
  }
}

/**
 * Fire-and-forget premix after Stage-2 dossier is ready (best-effort, never throws to callers).
 * Shares the in-flight map with Card B prefetch / Play.
 */
export function scheduleRoundtablePremix(input: {
  turns: RoundtableTurn[];
  lang: Lang;
  dossierId?: string | null;
}): void {
  if (!input.turns?.length) return;
  void buildClassicRoundtablePremix({
    turns: input.turns,
    lang: input.lang,
    dossierId: input.dossierId,
  }).catch(err => {
    if (err instanceof RoundtableMixCancelledError) return;
    console.warn(
      `[roundtable-premix] background premix failed: ${
        err instanceof Error ? err.message.slice(0, 160) : 'error'
      }`,
    );
  });
}
