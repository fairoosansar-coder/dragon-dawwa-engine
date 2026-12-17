/**
 * Card B — 8-Voice Roundtable cast TTS.
 * Download MP3 uses the same ElevenLabs registry voice_ids as live Play
 * (Host + Agents 01–07). Google Cloud TTS remains a fallback; beds/chimes stay
 * in roundtablePremix / comparativeEpisodeMix mastering.
 */

import { toLang, type Lang } from '../../shared/sources.ts';
import {
  AGENT_REGISTRY,
  STUDIO_CAST_ORDER,
  assertDistinctElevenLabsVoiceIds,
  studioCastIdForSpeaker,
  type StudioCastId,
} from '../../shared/agentRegistry.ts';
import {
  isChirp3HdVoice,
  prepElevenLabsDeliverySpeech,
  prepSpokenBroadcastProsody,
  toGoogleCloudSsml,
} from '../../shared/research/bayanAudio.ts';
import {
  googleTtsConfigured,
  bayanOfflineTtsAllowed,
  offlineSynthWav,
  synthesizeBayanVoice,
  type BayanTtsProvider,
  type BayanVoiceClip,
} from './bayanVoices.ts';
import {
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  GOOGLE_TTS_MAX_INPUT_BYTES,
  STUDIO_TTS_MAX_CHARS,
  chunkSpeechForGoogleTts,
  truncateUtf8Bytes,
} from './ttsUtf8.ts';
import { normalizeTextForTts } from './ttsNormalizer.ts';
import { geminiConfigured, narrate } from '../gemini.ts';
import { ELEVENLABS_STUDIO_MODEL_ID } from '../../shared/hadithVoices.ts';
import {
  elevenlabsConfigured,
  synthesizeRegistryElevenLabsVoice,
  synthesizeHadithVoice,
} from '../elevenlabsTts.ts';
import { stitchMonoWavBase64 } from '../wav.ts';
import { stitchMp3Parts } from './ffmpegTools.ts';

/** @deprecated Prefer StudioCastId — kept for older 4-seat call sites. */
export type RoundtableSeat = StudioCastId;

/** Honor client cancel AND a hard upstream timeout (routes always pass cancel.signal). */
function signalWithTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : timeout;
}

export class RoundtableMixCancelledError extends Error {
  readonly code = 'CANCELLED' as const;
  constructor(message = 'Studio mix cancelled by client.') {
    super(message);
    this.name = 'RoundtableMixCancelledError';
  }
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = String((err as { name?: string }).name || '');
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  if (err instanceof RoundtableMixCancelledError) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /aborted|cancelled by client|The operation was aborted/i.test(msg);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new RoundtableMixCancelledError();
}

export interface RoundtableGoogleLangVoice {
  voiceName: string;
  fallbackVoiceName?: string;
  rate: number;
  pitch: number;
}

function isClassicGoogleVoice(voiceName: string): boolean {
  return /^(?:en-US|ta-IN|si-LK|ar-XA)-/i.test(voiceName);
}

function isGeminiPrebuiltVoice(voiceName: string): boolean {
  return !isClassicGoogleVoice(voiceName) && /^[A-Z][a-z]+$/.test(voiceName);
}

export interface RoundtableStudioVoice {
  seat: StudioCastId;
  label: string;
  elevenLabsVoiceId: string;
  elevenLabsName: string;
  google: {
    en: RoundtableGoogleLangVoice;
    ta: RoundtableGoogleLangVoice;
    si: RoundtableGoogleLangVoice;
  };
}

function voiceFromRegistry(id: StudioCastId): RoundtableStudioVoice {
  const entry = AGENT_REGISTRY[id];
  return {
    seat: id,
    label: entry.name,
    elevenLabsVoiceId: entry.elevenLabsVoiceId,
    elevenLabsName: entry.elevenLabsName,
    google: {
      en: { ...entry.googleCloud.en },
      ta: { ...entry.googleCloud.ta },
      si: {
        voiceName: entry.googleCloud.si.voiceName,
        fallbackVoiceName: entry.googleCloud.si.fallbackVoiceName,
        rate: entry.googleCloud.si.rate,
        pitch: entry.googleCloud.si.pitch,
      },
    },
  };
}

/** Host + Agents 01–07 — canonical scholarly cast (no Chris/Daniel/Bill/Sarah labels). */
export const ROUNDTABLE_STUDIO_CAST: Record<StudioCastId, RoundtableStudioVoice> =
  Object.fromEntries(
    STUDIO_CAST_ORDER.map(id => [id, voiceFromRegistry(id)]),
  ) as Record<StudioCastId, RoundtableStudioVoice>;

export function roundtableSeatForSpeaker(speaker: string): StudioCastId {
  return studioCastIdForSpeaker(speaker);
}

export function roundtableVoiceForSpeaker(speaker: string): RoundtableStudioVoice {
  return ROUNDTABLE_STUDIO_CAST[roundtableSeatForSpeaker(speaker)];
}

function resolveGoogleTtsApiKey(): string {
  return (
    process.env.GOOGLE_TTS_API_KEY
    ?? process.env.GOOGLE_API_KEY
    ?? ''
  ).trim();
}

function languageCodeFor(lang: Lang): string {
  if (lang === 'ta') return 'ta-IN';
  if (lang === 'si') return 'si-LK';
  return 'en-US';
}

type GoogleAttempt = {
  voiceName: string;
  /** Chirp3-HD rejects speakingRate/pitch — omit both for those voices. */
  speakingRate?: number;
  pitch?: number;
  /** Gemini-TTS prebuilt path (si-LK Classic unavailable). */
  geminiTts?: boolean;
};

function buildGoogleAttempts(profile: RoundtableGoogleLangVoice): GoogleAttempt[] {
  const attempts: GoogleAttempt[] = [];
  const pushAttempt = (voiceName: string) => {
    if (!voiceName || attempts.some(a => a.voiceName === voiceName)) return;
    if (isGeminiPrebuiltVoice(voiceName)) {
      attempts.push({
        voiceName,
        speakingRate: profile.rate,
        pitch: profile.pitch,
        geminiTts: true,
      });
      return;
    }
    if (isChirp3HdVoice(voiceName)) {
      attempts.push({ voiceName });
    } else {
      attempts.push({
        voiceName,
        speakingRate: profile.rate,
        pitch: profile.pitch,
      });
    }
  };
  pushAttempt(profile.voiceName);
  if (profile.fallbackVoiceName) pushAttempt(profile.fallbackVoiceName);
  return attempts;
}

const SI_GEMINI_MODEL = 'gemini-2.5-flash-tts';

/**
 * Gemini-TTS si-LK with a prebuilt voice when Classic si-LK-Standard-* is unavailable.
 */
async function synthesizeGoogleGeminiSiSeat(input: {
  text: string;
  seat: StudioCastId;
  voiceName: string;
  rate: number;
  pitch: number;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  throwIfAborted(input.signal);
  const pacePrompt = truncateUtf8Bytes(
    `Speak warm, lively conversational Sinhala (Kathā Sinhala) for a scholarly roundtable — `
      + `natural cadence, emotional energy, soft emphasis, breath between thoughts. `
      + `Seat=${input.seat}. Relative pace ${input.rate}, pitch bias ${input.pitch}.`,
    GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  );
  const spoken = truncateUtf8Bytes(input.text, GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
  if (!spoken) return null;
  try {
    const res = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: signalWithTimeout(input.signal, 35_000),
        body: JSON.stringify({
          input: {
            prompt: pacePrompt,
            text: spoken,
          },
          voice: {
            languageCode: 'si-LK',
            name: input.voiceName,
            model_name: SI_GEMINI_MODEL,
          },
          audioConfig: {
            audioEncoding: 'MP3',
            sampleRateHertz: 24000,
          },
        }),
      },
    );
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(
        `[roundtable-tts] Google Gemini-TTS HTTP ${res.status} seat=${input.seat} voice=${input.voiceName} detail=${errBody.slice(0, 180)}`,
      );
      return null;
    }
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent || json.audioContent.length < 32) return null;
    console.info(
      `[roundtable-tts] provider=google model=${SI_GEMINI_MODEL} lang=si-LK voice=${input.voiceName} seat=${input.seat} rateHint=${input.rate} pitchHint=${input.pitch}`,
    );
    return {
      audioBase64: json.audioContent,
      mimeType: 'audio/mpeg',
      provider: 'google',
      modelId: SI_GEMINI_MODEL,
      voiceId: input.voiceName,
      role: 'narrator',
      lang: 'si',
      speakRate: input.rate,
      cached: false,
    };
  } catch (err) {
    if (isAbortError(err) || input.signal?.aborted) {
      throw new RoundtableMixCancelledError();
    }
    console.warn(
      `[roundtable-tts] Google Gemini-TTS error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

/**
 * Gemini AI neural speech (GEMINI_API_KEY) — rescue when Cloud TTS Classic/Gemini-TTS
 * reject API-key auth. Uses registry Gemini prebuilt fallback names (gender-correct).
 * Oversized text is split + WAV-stitched — never silently truncated.
 */
async function synthesizeGeminiAiSeat(input: {
  text: string;
  seat: StudioCastId;
  lang: Lang;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  if (!geminiConfigured()) return null;
  throwIfAborted(input.signal);
  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const si = cast.google.si;
  const voiceName =
    (si.fallbackVoiceName && isGeminiPrebuiltVoice(si.fallbackVoiceName)
      ? si.fallbackVoiceName
      : isGeminiPrebuiltVoice(si.voiceName)
        ? si.voiceName
        : 'Puck');
  const pieces = chunkSpeechForGoogleTts(
    input.text.slice(0, STUDIO_TTS_MAX_CHARS),
    GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  );
  if (!pieces.length) return null;
  const style =
    input.lang === 'si'
      ? `Speak warm, lively conversational Sinhala (Kathā Sinhala) for a scholarly Islamic roundtable — natural rise/fall, emotional energy, breath between thoughts. Relative pace ${si.rate}, pitch bias ${si.pitch}.`
      : input.lang === 'ta'
        ? 'Speak warm, lively conversational Tamil (Pechu Tamizh) for a scholarly Islamic roundtable — natural rise/fall, emotional energy, breath between thoughts.'
        : 'Speak warm, lively conversational English for a scholarly Islamic roundtable — natural rise/fall, emotional energy, breath between thoughts.';
  try {
    const wavParts: string[] = [];
    let modelUsed = 'gemini-ai-tts';
    for (const piece of pieces) {
      throwIfAborted(input.signal);
      const generated = await narrate(piece, voiceName, style, input.lang, input.signal);
      if (!generated?.audioBase64 || generated.audioBase64.length < 32) return null;
      wavParts.push(generated.audioBase64);
      modelUsed = generated.model || modelUsed;
    }
    const audioBase64 =
      wavParts.length === 1 ? wavParts[0]! : stitchMonoWavBase64(wavParts);
    console.info(
      `[roundtable-tts] provider=gemini-ai model=${modelUsed} lang=${input.lang} voice=${voiceName} seat=${input.seat} pieces=${wavParts.length}`,
    );
    return {
      audioBase64,
      mimeType: 'audio/wav',
      provider: 'google',
      modelId: modelUsed,
      voiceId: voiceName,
      role: 'narrator',
      lang: input.lang,
      speakRate: cast.google[input.lang]?.rate ?? 1,
      cached: false,
    };
  } catch (err) {
    if (isAbortError(err) || input.signal?.aborted) {
      throw new RoundtableMixCancelledError();
    }
    console.warn(
      `[roundtable-tts] Gemini AI narrate error seat=${input.seat} (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

async function synthesizeGoogleCloudSeat(input: {
  text: string;
  seat: StudioCastId;
  lang: Lang;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  throwIfAborted(input.signal);

  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const profile = cast.google[input.lang];
  const languageCode = languageCodeFor(input.lang);
  const attempts = buildGoogleAttempts(profile);

  for (const attempt of attempts) {
    throwIfAborted(input.signal);

    // Gemini prebuilt → Gemini-TTS path (si Classic unavailable on some keys).
    if (attempt.geminiTts || (input.lang === 'si' && isGeminiPrebuiltVoice(attempt.voiceName))) {
      const gemini = await synthesizeGoogleGeminiSiSeat({
        text: input.text,
        seat: input.seat,
        voiceName: attempt.voiceName,
        rate: attempt.speakingRate ?? profile.rate,
        pitch: attempt.pitch ?? profile.pitch,
        signal: input.signal,
      });
      if (gemini) return gemini;
      continue;
    }

    const audioConfig: Record<string, unknown> = {
      audioEncoding: 'MP3',
      sampleRateHertz: 44100,
    };
    const chirp = isChirp3HdVoice(attempt.voiceName);
    if (!chirp && typeof attempt.speakingRate === 'number') {
      audioConfig.speakingRate = attempt.speakingRate;
    }
    if (!chirp && typeof attempt.pitch === 'number') {
      audioConfig.pitch = attempt.pitch;
    }
    if (!chirp) {
      audioConfig.effectsProfileId = ['headphone-class-device'];
    }
    try {
      const budget = GOOGLE_TTS_MAX_INPUT_BYTES;
      // Chunk by final SSML (or plain Chirp) byte size so breath expansion never overshoots.
      const pieces = chirp
        ? chunkSpeechForGoogleTts(input.text, budget)
        : chunkSpeechForGoogleTts(input.text, budget, toGoogleCloudSsml);
      if (!pieces.length) continue;
      const mp3Parts: Buffer[] = [];
      for (const piece of pieces) {
        throwIfAborted(input.signal);
        const requestInput = chirp
          ? { text: piece }
          : (() => {
              const ssml = toGoogleCloudSsml(piece);
              return ssml ? { ssml } : { text: piece };
            })();
        const res = await fetch(
          `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: signalWithTimeout(input.signal, 35_000),
            body: JSON.stringify({
              input: requestInput,
              voice: {
                languageCode,
                name: attempt.voiceName,
              },
              audioConfig,
            }),
          },
        );
        if (!res.ok) {
          console.warn(
            `[roundtable-tts] Google Cloud TTS HTTP ${res.status} seat=${input.seat} lang=${input.lang} voice=${attempt.voiceName}`,
          );
          mp3Parts.length = 0;
          break;
        }
        const json = (await res.json()) as { audioContent?: string };
        if (!json.audioContent || json.audioContent.length < 32) {
          mp3Parts.length = 0;
          break;
        }
        mp3Parts.push(Buffer.from(json.audioContent, 'base64'));
      }
      if (!mp3Parts.length) continue;
      const stitched = await stitchMp3Parts(mp3Parts, input.signal, '[roundtable-tts]');
      if (!stitched || stitched.length < 64) continue;
      console.info(
        `[roundtable-tts] provider=google lang=${languageCode} voice=${attempt.voiceName} seat=${input.seat} rate=${attempt.speakingRate ?? 'default'} pitch=${attempt.pitch ?? 'default'} pieces=${mp3Parts.length}`,
      );
      return {
        audioBase64: stitched.toString('base64'),
        mimeType: 'audio/mpeg',
        provider: 'google',
        modelId: attempt.voiceName,
        voiceId: attempt.voiceName,
        role: 'narrator',
        lang: input.lang,
        speakRate: attempt.speakingRate ?? profile.rate,
        cached: false,
      };
    } catch (err) {
      if (isAbortError(err) || input.signal?.aborted) {
        throw new RoundtableMixCancelledError();
      }
      console.warn(
        `[roundtable-tts] Google error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
      );
    }
  }
  return null;
}

/**
 * Synthesize one roundtable turn — ElevenLabs registry voices first (match live Play),
 * then Google Cloud / Gemini rescue. Beds/chimes are applied by the premix masterer.
 */
export async function synthesizeRoundtableStudioVoice(input: {
  text: string;
  speaker: string;
  lang?: Lang | string;
  signal?: AbortSignal;
  /** Verification fixtures only — production mixes must not emit beep tones. */
  allowOffline?: boolean;
  /** Arabic and vernacular in one turn must share this exact voice. */
  requirePodcastSeatVoice?: boolean;
  /**
   * When true, skip prepElevenLabsDeliverySpeech — caller already ran Prosodic
   * Performance Director (≤1–2 cues). Re-prep would re-inject pause/throat tags.
   */
  alreadyDirected?: boolean;
  /** Prosody beat voice_settings overrides (stability / style / speed). */
  voiceSettings?: {
    stability?: number;
    style?: number;
    speed?: number;
  };
}): Promise<BayanVoiceClip> {
  throwIfAborted(input.signal);
  const lang = toLang(input.lang);
  const normalized = normalizeTextForTts(input.text, lang) || input.text;
  const cast = roundtableVoiceForSpeaker(input.speaker);
  const deliveryRole = cast.seat === 'host' ? 'host' : 'scholar';
  // Keep allowlisted EL delivery tags for eleven_v4; strip before Google/Gemini.
  // Directed batches already carry capped cues — do not re-run role prep.
  const forEleven = (
    input.alreadyDirected
      ? normalized
      : prepElevenLabsDeliverySpeech(normalized, deliveryRole)
  ).slice(0, STUDIO_TTS_MAX_CHARS);
  const forGoogle = prepSpokenBroadcastProsody(normalized).slice(0, STUDIO_TTS_MAX_CHARS);
  if (!forEleven && !forGoogle) {
    throw new Error('Roundtable text is required for voice synthesis.');
  }

  if (input.requirePodcastSeatVoice) {
    if (bayanOfflineTtsAllowed() && !elevenlabsConfigured()) return offlineSynthWav();
    const clip = await synthesizeHadithVoice({
      text: forEleven,
      lang,
      speaker: input.speaker,
      requirePodcastSeatVoice: true,
      modelId: ELEVENLABS_STUDIO_MODEL_ID,
      signal: input.signal,
      speed: input.voiceSettings?.speed ?? cast.google[lang]?.rate ?? 1,
      voiceSettings: input.voiceSettings,
    });
    if (!clip.voiceId) throw new Error('Podcast voice identity is missing from the synthesized clip.');
    return {
      audioBase64: clip.audioBase64,
      mimeType: clip.mimeType,
      provider: 'elevenlabs',
      modelId: clip.modelUsed,
      voiceId: clip.voiceId,
      role: cast.seat === 'host' ? 'presenter' : 'narrator',
      lang,
      speakRate: cast.google[lang]?.rate ?? 1,
      cached: clip.cached,
    };
  }

  if (elevenlabsConfigured() && forEleven) {
    try {
      throwIfAborted(input.signal);
      // Strict registry voice_id only — null on failure (never alternate EL / neural tone).
      const el = await synthesizeRegistryElevenLabsVoice({
        text: forEleven,
        lang,
        voiceId: cast.elevenLabsVoiceId,
        modelId: ELEVENLABS_STUDIO_MODEL_ID,
        speed: input.voiceSettings?.speed ?? cast.google[lang]?.rate ?? 1,
        signal: input.signal,
        voiceSettings: input.voiceSettings,
      });
      throwIfAborted(input.signal);
      if (el?.audioBase64 && el.audioBase64.length > 32) {
        return {
          audioBase64: el.audioBase64,
          mimeType: el.mimeType || 'audio/mpeg',
          provider: 'elevenlabs',
          modelId: el.modelUsed || ELEVENLABS_STUDIO_MODEL_ID,
          voiceId: el.voiceId || cast.elevenLabsVoiceId,
          role: cast.seat === 'host' ? 'presenter' : 'narrator',
          lang,
          speakRate: cast.google[lang]?.rate ?? 1,
          cached: false,
        };
      }
    } catch (err) {
      // Caller cancel only — EL request timeouts fall through to Google.
      if (err instanceof RoundtableMixCancelledError || input.signal?.aborted) {
        throw new RoundtableMixCancelledError();
      }
      console.warn(
        `[roundtable-tts] ElevenLabs failed seat=${cast.seat} (${err instanceof Error ? err.message.slice(0, 120) : 'error'}); falling back to Google`,
      );
    }
  }
  throwIfAborted(input.signal);

  const google = await synthesizeGoogleCloudSeat({
    text: forGoogle || forEleven,
    seat: cast.seat,
    lang,
    signal: input.signal,
  });
  if (google) return google;
  throwIfAborted(input.signal);

  console.warn(
    `[roundtable-tts] Google Cloud TTS absent/failed seat=${cast.seat} lang=${lang}; trying Gemini AI narrate rescue`,
  );
  const geminiAi = await synthesizeGeminiAiSeat({
    text: forGoogle || forEleven,
    seat: cast.seat,
    lang,
    signal: input.signal,
  });
  if (geminiAi) return geminiAi;
  throwIfAborted(input.signal);

  console.warn(
    `[roundtable-tts] provider=fallback-bayan-google seat=${cast.seat} lang=${lang}`,
  );
  return synthesizeBayanVoice({
    text: forGoogle || forEleven,
    role: cast.seat === 'host' ? 'presenter' : 'narrator',
    lang,
    speakRate: cast.google[lang]?.rate ?? 1,
    signal: input.signal,
    allowOffline: input.allowOffline,
  });
}

export function roundtableTtsRouteSummary(lang: Lang): {
  primary: BayanTtsProvider;
  model: string;
  cast: Array<{ seat: StudioCastId; voice: string }>;
} {
  if (elevenlabsConfigured()) {
    return {
      primary: 'elevenlabs',
      model: ELEVENLABS_STUDIO_MODEL_ID,
      cast: STUDIO_CAST_ORDER.map(seat => ({
        seat,
        voice: ROUNDTABLE_STUDIO_CAST[seat].elevenLabsVoiceId,
      })),
    };
  }
  const cast = STUDIO_CAST_ORDER.map(seat => {
    const profile = ROUNDTABLE_STUDIO_CAST[seat].google[lang];
    return {
      seat,
      voice: profile.voiceName,
    };
  });
  const sample = ROUNDTABLE_STUDIO_CAST.host.google[lang].voiceName;
  return { primary: 'google', model: sample, cast };
}

export function assertDistinctRoundtableVoiceIds(): string[] {
  return assertDistinctElevenLabsVoiceIds();
}

/**
 * Bounded parallel map — keeps Google TTS fan-out ~5 concurrent.
 * On the first worker failure, stop dequeuing further jobs (in-flight workers
 * may still finish; callers should also abort their AbortSignal when possible).
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  const results = new Array<R>(items.length);
  let cursor = 0;
  let failed: unknown = null;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (!failed && cursor < items.length) {
        const idx = cursor++;
        if (failed) return;
        try {
          results[idx] = await worker(items[idx]!, idx);
        } catch (err) {
          failed = err;
          return;
        }
      }
    }),
  );
  if (failed) throw failed;
  return results;
}

export const ROUNDTABLE_TTS_CONCURRENCY = 5;
