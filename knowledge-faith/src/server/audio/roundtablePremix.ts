/**
 * Card B Roundtable parallel Google TTS + ffmpeg premix cache.
 * Synthesizes clips with concurrency ~5, masters one continuous MP3
 * (−16 LUFS speech, −21 dB cached duff/vocal bed, −15 dB chapter chimes).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Lang } from '../../shared/sources.ts';
import {
  buildGuaranteedSevenAgentStudioCues,
} from '../../shared/research/sevenAgentStudioCues.ts';
import {
  stampRoundtableChapters,
  type RoundtableTurn,
} from '../../shared/sevenAgentTypes.ts';
import { chunkSpeechForTts } from '../research/comparative/routes.ts';
import { persistRoot } from '../persist.ts';
import {
  mixComparativeEpisode,
  type ComparativeMixReport,
  type MixSpeechClip,
} from './comparativeEpisodeMix.ts';
import {
  mapWithConcurrency,
  ROUNDTABLE_TTS_CONCURRENCY,
  synthesizeRoundtableStudioVoice,
} from './roundtableVoices.ts';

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

export function roundtableScriptDigest(
  turns: RoundtableTurn[],
  lang: Lang,
): string {
  const body = turns
    .map(t => `${t.speaker}|${String(t.text || '').trim()}`)
    .join('\n');
  return createHash('sha256')
    .update(`${lang}|${body}`)
    .digest('hex')
    .slice(0, 28);
}

function cachePath(dossierId: string, lang: Lang, digest: string): string {
  const safeId = dossierId.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'anon';
  return path.join(cacheDir(), `${safeId}.${lang}.${digest}.json`);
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

/**
 * Parallel-synthesize all Roundtable turns and ffmpeg-master one continuous MP3.
 */
export async function buildClassicRoundtablePremix(input: {
  turns: RoundtableTurn[];
  lang: Lang;
  dossierId?: string | null;
  signal?: AbortSignal;
  /** Skip disk cache (timing benches). */
  bypassCache?: boolean;
}): Promise<RoundtablePremixResult> {
  const started = Date.now();
  const lang = input.lang;
  const dossierId = input.dossierId?.trim() || null;
  const stamped = stampRoundtableChapters(input.turns);
  const digest = roundtableScriptDigest(stamped, lang);
  const cues = buildGuaranteedSevenAgentStudioCues(stamped);

  if (!input.bypassCache) {
    const cached = readPremixCache(dossierId, lang, digest);
    if (cached) {
      console.info(
        `[roundtable-premix] cache-hit dossier=${dossierId} lang=${lang} digest=${digest}`,
      );
      return cached;
    }
  }

  const jobs: ClipJob[] = [];
  for (let turnIdx = 0; turnIdx < stamped.length; turnIdx++) {
    const turn = stamped[turnIdx]!;
    const lineId = turn.id || `rt:${turnIdx}`;
    const chunks = chunkSpeechForTts(turn.text);
    const parts = chunks.length ? chunks : [String(turn.text || '')];
    for (let i = 0; i < parts.length; i++) {
      jobs.push({
        lineId: i === 0 ? lineId : `${lineId}#${i + 1}`,
        speaker: turn.speaker,
        text: parts[i]!,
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
      throw new Error('Studio mix cancelled by client.');
    }
  };

  assertNotCancelled();
  const synthStarted = Date.now();
  const clips = await mapWithConcurrency(
    jobs,
    ROUNDTABLE_TTS_CONCURRENCY,
    async (job): Promise<MixSpeechClip> => {
      assertNotCancelled();
      const voice = await synthesizeRoundtableStudioVoice({
        text: job.text,
        lang,
        speaker: job.speaker,
        signal: input.signal,
      });
      return {
        lineId: job.lineId,
        speaker: job.speaker,
        audioBase64: voice.audioBase64,
        mimeType: voice.mimeType,
      };
    },
  );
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
  writePremixCache(dossierId, lang, digest, result);
  return result;
}

/**
 * Fire-and-forget premix after Stage-2 dossier is ready (best-effort, never throws to callers).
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
    console.warn(
      `[roundtable-premix] background premix failed: ${
        err instanceof Error ? err.message.slice(0, 160) : 'error'
      }`,
    );
  });
}
