/**
 * Card B Roundtable parallel Google TTS + ffmpeg premix cache.
 * Synthesizes clips with concurrency ~5, masters one continuous MP3
 * (−16 LUFS speech, −19 dB continuous a cappella hum/duff bed, −15 dB chapter chimes).
 * Arabic script blocks → dedicated ar-XA clips before vernacular translation.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STUDIO_CAST_ORDER } from '../../shared/agentRegistry.ts';
import { ELEVENLABS_STUDIO_MODEL_ID } from '../../shared/hadithVoices.ts';
import type { Lang } from '../../shared/sources.ts';
import { coalesceSpeechPartsForSynthesis } from '../../shared/research/bayanAudio.ts';
import {
  buildGuaranteedSevenAgentStudioCues,
} from '../../shared/research/sevenAgentStudioCues.ts';
import {
  groupSegmentsIntoBatches,
  splitIntoSentenceAtoms,
  TURN_GAP_AFTER_QURAN_MS,
  TURN_GAP_QURAN_TARTEEL_POST_MS,
} from '../../shared/research/ttsBatching.ts';
import {
  stampRoundtableChapters,
  type RoundtableTurn,
} from '../../shared/sevenAgentTypes.ts';
import { persistRoot } from '../persist.ts';
import { synthesizeArabicVerseClip } from './arabicVerseTts.ts';
import {
  bayanOfflineTtsAllowed,
  type BayanTtsProvider,
} from './bayanVoices.ts';
import {
  mixComparativeEpisode,
  type ComparativeMixReport,
  type MixSpeechClip,
} from './comparativeEpisodeMix.ts';
import {
  ayahHintsFromPassages,
  resolveHumanAyahClip,
  STUDIO_QURAN_RECITER_NAME,
  type AyahHint,
} from './humanAyahAudio.ts';
import {
  directProsodyBatch,
  inferRoundtableBeat,
} from './prosodyDirector.ts';
import {
  mapWithConcurrency,
  ROUNDTABLE_STUDIO_CAST,
  ROUNDTABLE_TTS_CONCURRENCY,
  RoundtableMixCancelledError,
  synthesizeRoundtableStudioVoice,
} from './roundtableVoices.ts';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';
import {
  normalizeTextForTts,
  splitArabicAndVernacular,
} from './ttsNormalizer.ts';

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
  route: 'elevenlabs-parallel-premix' | 'google-parallel-premix';
}

type CachedPremixPayload = Omit<RoundtablePremixResult, 'timingMs' | 'cached'> & {
  scriptDigest: string;
  cachedAt: string;
};

/** In-flight dedupe so Stage-2 schedule + client prefetch share one Google fan-out. */
const inflightPremix = new Map<string, Promise<RoundtablePremixResult>>();

/** Bump when voice map / model / mastering / digest shape changes so stale disk caches miss. */
const PREMIX_CACHE_VERSION = 'rt-premix-v22-human-ayah-no-seat';

export {
  GOOGLE_TTS_MAX_INPUT_BYTES,
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  chunkSpeechForGoogleTts,
  truncateUtf8Bytes,
} from './ttsUtf8.ts';

import {
  GOOGLE_TTS_MAX_INPUT_BYTES,
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  chunkSpeechForGoogleTts,
} from './ttsUtf8.ts';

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
    const cast = ROUNDTABLE_STUDIO_CAST[seat];
    const g = cast.google[lang];
    return [
      seat,
      cast.elevenLabsVoiceId,
      g.voiceName,
      g.fallbackVoiceName || '',
      g.rate,
      g.pitch,
    ].join(':');
  }).join('|');
}

export function roundtableScriptDigest(
  turns: RoundtableTurn[],
  lang: Lang,
  /** Actual synthesized provider — never fingerprint Google mixes as ElevenLabs. */
  actualProvider?: 'elevenlabs' | 'google',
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
  const provider = actualProvider
    ?? (elevenlabsConfigured() ? 'elevenlabs' : 'google');
  return createHash('sha256')
    .update(
      [
        PREMIX_CACHE_VERSION,
        lang,
        `provider=${provider}`,
        // Fingerprint studio EL model so eleven_v3 → eleven_v4 (etc.) cannot cache-hit.
        `elModel=${ELEVENLABS_STUDIO_MODEL_ID}`,
        'bed=-19',
        'chime=-15',
        'gaps=180-320-500',
        'batch4+prosody',
        'closing-hum-tail-handoff',
        'human-ayah+ar-xa-no-seat',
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
  kind: 'arabic' | 'vernacular';
  /** Full turn prose for Qur’an vs hadith classification / ayah hints. */
  surroundingText?: string;
  /** Explicit mixer gap after this clip (quran_tarteel post-silence = 650ms). */
  gapAfterMs?: number;
  /** Prosody beat voice_settings for ElevenLabs. */
  voiceSettings?: {
    stability?: number;
    style?: number;
    speed?: number;
  };
  /** Text already passed Prosodic Performance Director — skip re-prep. */
  alreadyDirected?: boolean;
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
  ayahHints?: readonly AyahHint[] | null;
}): Promise<RoundtablePremixResult> {
  const started = Date.now();
  const { lang, dossierId, digest } = input;
  const ayahHints = input.ayahHints || [];
  const stamped = stampRoundtableChapters(input.turns);
  const cues = buildGuaranteedSevenAgentStudioCues(stamped);

  const jobs: ClipJob[] = [];
  let episodeElapsedSec = 0;
  /** Episode-wide clears-throat budget (≤1 in first 10s). */
  let clearsThroatUsed = false;
  for (let turnIdx = 0; turnIdx < stamped.length; turnIdx++) {
    const turn = stamped[turnIdx]!;
    const lineId = turn.id || `rt:${turnIdx}`;
    const speechParts = splitArabicAndVernacular(turn.text);
    const parts = coalesceSpeechPartsForSynthesis(
      speechParts.length
        ? speechParts
        : [{ kind: 'vernacular' as const, text: turn.text }],
    );
    let clipIdx = 0;
    for (const part of parts) {
      if (part.kind === 'arabic') {
        const rawAr = String(part.text || '').trim();
        if (!rawAr) continue;
        // Google ar-XA cannot speak ElevenLabs bracket cues — sanitize via googlePath.
        const directed = directProsodyBatch({
          text: rawAr,
          beat: 'quran_tarteel',
          lang: 'ar',
          langKind: 'arabic',
          role: 'narrator',
          googlePath: true,
          episodeElapsedSec,
        });
        const text = String(directed.text || rawAr)
          .replace(/\[[^\]]*\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!text) continue;
        jobs.push({
          lineId: clipIdx === 0 ? lineId : `${lineId}#${clipIdx + 1}`,
          speaker: turn.speaker,
          text,
          kind: 'arabic',
          surroundingText: turn.text,
          // quran_tarteel post-silence (650ms) overrides the 500ms after-Qur’an schedule.
          gapAfterMs: directed.preset.postSilenceMs || TURN_GAP_QURAN_TARTEEL_POST_MS,
        });
        // Approximate wall-clock for clears-throat hard-cap (speech ≈ 14 chars/sec).
        episodeElapsedSec += Math.max(1.2, text.length / 14)
          + (directed.preset.preSilenceMs + directed.preset.postSilenceMs) / 1000;
        clipIdx += 1;
        continue;
      }
      const normalized = normalizeTextForTts(part.text, lang);
      // SI Gemini-TTS uses a tighter UTF-8 byte budget than classic Cloud TTS.
      const budgetChunks = chunkSpeechForGoogleTts(
        normalized || part.text,
        lang === 'si' ? GEMINI_CLOUD_TTS_MAX_INPUT_BYTES : GOOGLE_TTS_MAX_INPUT_BYTES,
      );
      // Skip blank / whitespace-only turns — never queue empty TTS that throws.
      if (!budgetChunks.length) continue;

      // 3–4 sentence rolling batches inside each byte-budget chunk (same speaker).
      for (const budgetChunk of budgetChunks) {
        const sentences = splitIntoSentenceAtoms(budgetChunk);
        const batches = groupSegmentsIntoBatches(
          (sentences.length ? sentences : [budgetChunk]).map(text => ({
            text,
            speaker: turn.speaker,
            langKind: 'vernacular' as const,
            sourceIndex: turnIdx,
          })),
        );
        for (const batch of batches) {
          const beat = inferRoundtableBeat({
            speaker: turn.speaker,
            text: batch.text,
            isHost: /feroz|host/i.test(turn.speaker),
            isHook: turnIdx === 0 && episodeElapsedSec < 10 && !clearsThroatUsed,
            isClosing: turn.actId === 'closing' || /closing|dua/i.test(String(turn.chapter || '')),
            actId: turn.actId,
            chapter: turn.chapter,
          });
          const allowThroat = !clearsThroatUsed && episodeElapsedSec <= 10;
          const directed = directProsodyBatch({
            text: batch.text,
            beat,
            lang,
            langKind: 'vernacular',
            role: /feroz|host/i.test(turn.speaker) ? 'host' : 'scholar',
            episodeElapsedSec,
            allowClearsThroat: allowThroat,
          });
          const text = String(directed.text || '').trim();
          // Skip tag-only remnants (Google strips tags → empty abort).
          if (!text || !text.replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim()) continue;
          if (/\[\s*clears\s+throat\s*\]/i.test(text)) {
            clearsThroatUsed = true;
          }
          jobs.push({
            lineId: clipIdx === 0 ? lineId : `${lineId}#${clipIdx + 1}`,
            speaker: turn.speaker,
            text,
            kind: 'vernacular',
            alreadyDirected: true,
            voiceSettings: directed.preset.voiceSettings,
          });
          episodeElapsedSec += Math.max(1.5, text.replace(/\[[^\]]*\]/g, '').length / 14);
          clipIdx += 1;
        }
      }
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
        gapMs: TURN_GAP_AFTER_QURAN_MS,
        cuesUsed: [],
        speechTimings: [],
        cueMarkers: [],
        detail: 'No roundtable speech clips to synthesize.',
        failCode: 'NO_SPEECH',
      },
      timingMs: Date.now() - started,
      cached: false,
      ttsConcurrency: ROUNDTABLE_TTS_CONCURRENCY,
      route: elevenlabsConfigured() ? 'elevenlabs-parallel-premix' : 'google-parallel-premix',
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
        if (job.kind === 'arabic') {
          const arabicText = job.text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
          const human = await resolveHumanAyahClip({
            arabicText,
            surroundingText: job.surroundingText || job.text,
            hints: ayahHints,
            signal: poolSignal,
          });
          if (human) {
            console.info(
              `[roundtable-arabic] human_reciter ${human.match.surah}:${human.match.ayah} ${human.match.reciterId}`,
            );
            return {
              lineId: job.lineId,
              speaker: STUDIO_QURAN_RECITER_NAME,
              audioBase64: human.audioBase64,
              mimeType: human.mimeType,
              provider: human.provider,
              kind: 'arabic' as const,
              gapAfterMs: job.gapAfterMs,
            };
          }
          const arabic = await synthesizeArabicVerseClip({
            text: arabicText,
            signal: poolSignal,
          });
          if (arabic) {
            return {
              lineId: job.lineId,
              speaker: job.speaker,
              audioBase64: arabic.audioBase64,
              mimeType: arabic.mimeType,
              provider: arabic.provider,
              kind: 'arabic' as const,
              gapAfterMs: job.gapAfterMs,
            };
          }
          // Eliminate Arabic→seat fallback. Offline CI only may use labeled fixtures.
          if (bayanOfflineTtsAllowed()) {
            const voice = await synthesizeRoundtableStudioVoice({
              text: arabicText,
              lang,
              speaker: job.speaker,
              signal: poolSignal,
              alreadyDirected: job.alreadyDirected === true,
              voiceSettings: job.voiceSettings,
            });
            return {
              lineId: job.lineId,
              speaker: job.speaker,
              audioBase64: voice.audioBase64,
              mimeType: voice.mimeType,
              provider: 'offline-synth',
              kind: 'arabic' as const,
              gapAfterMs: job.gapAfterMs,
            };
          }
          throw new Error(
            'Arabic Roundtable clip unavailable: no rights-cleared ayah match and ar-XA failed. Seat TTS is forbidden for Arabic.',
          );
        }
        const voice = await synthesizeRoundtableStudioVoice({
          text: job.text,
          lang,
          speaker: job.speaker,
          signal: poolSignal,
          alreadyDirected: job.alreadyDirected === true,
          voiceSettings: job.voiceSettings,
          // Never force fixtures here — offline synth only when DD_BAYAN_OFFLINE_TTS is set
          // (verification scripts / CI). Production must fail closed without paid Google speech.
        });
        return {
          lineId: job.lineId,
          speaker: job.speaker,
          audioBase64: voice.audioBase64,
          mimeType: voice.mimeType,
          provider: voice.provider,
          kind: job.kind,
          gapAfterMs: job.gapAfterMs,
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
  // Card B mastering: −16 LUFS speech, −19 dB continuous hum/duff bed, −15 dB chapter chimes.
  // Opening-hum loops under all acts; mixer ducks it into closing-hum to avoid stacking.
  const mix = await mixComparativeEpisode({
    clips,
    cues,
    signal: input.signal,
    bedDb: -19,
    chimeDb: -15,
    // Variable turn gaps: 180 same-speaker / 320 handoff / 500 after Qur’an.
    variableTurnGaps: true,
    gapMs: TURN_GAP_AFTER_QURAN_MS,
  });

  const timingMs = Date.now() - started;
  console.info(
    `[roundtable-premix] mastered ok=${mix.ok} totalMs=${timingMs} synthMs=${synthMs} detail=${mix.detail.slice(0, 120)}`,
  );

  // Only label/cache as ElevenLabs when every studio seat used EL.
  // Arabic ar-XA clips may still be Google without demoting a full EL cast;
  // partial seat fallback must never be stored as a full ElevenLabs mix.
  const studioProviders = clips
    .filter((_, i) => jobs[i]?.kind !== 'arabic')
    .map(c => c.provider);
  const allStudioElevenLabs =
    studioProviders.length > 0
    && studioProviders.every(p => p === 'elevenlabs');
  const actualProvider: 'elevenlabs' | 'google' = allStudioElevenLabs
    ? 'elevenlabs'
    : 'google';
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
    route: allStudioElevenLabs ? 'elevenlabs-parallel-premix' : 'google-parallel-premix',
  };

  const usedOffline = clips.some(c => c.provider === 'offline-synth');
  // Soft-skipped / silence-padded mixes can still be ok:true — do not durable-cache incomplete speech.
  const speechComplete =
    mix.ok
    && mix.speechTimings.length === jobs.length
    && !/soft-skipped|silence pad/i.test(mix.detail || '');
  const mixedStudioFallback =
    elevenlabsConfigured()
    && studioProviders.some(p => p === 'elevenlabs')
    && studioProviders.some(p => p !== 'elevenlabs');
  if (!input.bypassCache && !usedOffline && speechComplete && !mixedStudioFallback) {
    // Fingerprint by actual provider so Google/mixed never lands under an EL digest.
    const writeDigest = roundtableScriptDigest(input.turns, lang, actualProvider);
    writePremixCache(dossierId, lang, writeDigest, result);
  } else if (usedOffline || !speechComplete || mixedStudioFallback) {
    console.warn(
      `[roundtable-premix] skipping durable cache — offline=${usedOffline} complete=${speechComplete} mixedStudio=${mixedStudioFallback} timings=${mix.speechTimings.length}/${jobs.length}`,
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
  ayahHints?: readonly AyahHint[] | null;
  retrievedPassages?: ReadonlyArray<{ locator?: string | null; arabic?: string | null }> | null;
}): Promise<RoundtablePremixResult> {
  if (input.signal?.aborted) throw new RoundtableMixCancelledError();

  const lang = input.lang;
  const dossierId = input.dossierId?.trim() || null;
  const ayahHints = [
    ...(input.ayahHints || []),
    ...ayahHintsFromPassages(input.retrievedPassages),
  ];
  const stamped = stampRoundtableChapters(input.turns);
  // Prefer configured provider for lookup; reject Google mixes stored under an EL attempt path.
  const preferredProvider: 'elevenlabs' | 'google' = elevenlabsConfigured()
    ? 'elevenlabs'
    : 'google';
  const digest = roundtableScriptDigest(stamped, lang, preferredProvider);

  if (!input.bypassCache) {
    const cached = readPremixCache(dossierId, lang, digest);
    const cacheMatchesPreferred =
      cached
      && (
        preferredProvider === 'google'
          ? cached.route !== 'elevenlabs-parallel-premix'
          : cached.route === 'elevenlabs-parallel-premix'
      );
    if (cacheMatchesPreferred) {
      console.info(
        `[roundtable-premix] cache-hit dossier=${dossierId} lang=${lang} digest=${digest}`,
      );
      return cached;
    }
    if (cached && !cacheMatchesPreferred) {
      console.warn(
        `[roundtable-premix] ignoring stale cache route=${cached.route} preferred=${preferredProvider}`,
      );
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
    ayahHints,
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
  retrievedPassages?: ReadonlyArray<{ locator?: string | null; arabic?: string | null }> | null;
}): void {
  if (!input.turns?.length) return;
  void buildClassicRoundtablePremix({
    turns: input.turns,
    lang: input.lang,
    dossierId: input.dossierId,
    retrievedPassages: input.retrievedPassages,
  }).catch(err => {
    if (err instanceof RoundtableMixCancelledError) return;
    console.warn(
      `[roundtable-premix] background premix failed: ${
        err instanceof Error ? err.message.slice(0, 160) : 'error'
      }`,
    );
  });
}
