/**
 * Card B — 8-Voice Roundtable cast TTS.
 * Primary: Google Cloud TTS (en Chirp3-HD/Neural2, ta Wavenet/Standard,
 * si Gemini-TTS gemini-2.5-flash-tts) with distinct pitch/rate per seat.
 * ElevenLabs eleven_v3 is fallback only.
 * Card A Meditative Bayan stays on ElevenLabs (see bayanVoices.ts).
 */

import { toLang, type Lang } from '../../shared/sources.ts';
import {
  AGENT_REGISTRY,
  STUDIO_CAST_ORDER,
  assertDistinctElevenLabsVoiceIds,
  studioCastIdForSpeaker,
  type StudioCastId,
} from '../../shared/agentRegistry.ts';
import { prepSpokenBroadcastProsody } from '../../shared/research/bayanAudio.ts';
import {
  googleTtsConfigured,
  synthesizeBayanVoice,
  type BayanTtsProvider,
  type BayanVoiceClip,
} from './bayanVoices.ts';
import {
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  STUDIO_TTS_MAX_CHARS,
  chunkSpeechForGoogleTts,
  truncateUtf8Bytes,
} from './ttsUtf8.ts';
import { normalizeTextForTts } from './ttsNormalizer.ts';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';
import { geminiConfigured, narrate } from '../gemini.ts';
import { stitchMonoWavBase64 } from '../wav.ts';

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
      si: { ...entry.googleCloud.si },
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

function resolveElevenLabsApiKey(): string {
  return (
    process.env.ELEVENLABS_API_KEY
    ?? process.env.LEVENLABS_API_KEY
    ?? process.env.ELEVEN_LABS_API_KEY
    ?? ''
  ).trim();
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

async function synthesizeElevenV3Voice(input: {
  text: string;
  voiceId: string;
  lang: Lang;
  speed?: number;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveElevenLabsApiKey();
  if (!elevenlabsConfigured(apiKey)) return null;
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    input.voiceId,
  )}?output_format=mp3_44100_128`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': apiKey,
        Accept: 'audio/mpeg',
      },
      signal: signalWithTimeout(input.signal, 35_000),
      body: JSON.stringify({
        text: input.text,
        model_id: 'eleven_v3',
        language_code: input.lang,
        voice_settings: {
          stability: 0.42,
          similarity_boost: 0.78,
          style: 0.4,
          use_speaker_boost: true,
          speed: input.speed ?? 1,
        },
      }),
    });
    if (!res.ok) {
      console.warn(`[roundtable-tts] ElevenLabs eleven_v3 HTTP ${res.status} voice=${input.voiceId}`);
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64) return null;
    console.info(
      `[roundtable-tts] provider=elevenlabs model=eleven_v3 lang=${input.lang} voice=${input.voiceId}`,
    );
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs',
      modelId: 'eleven_v3',
      voiceId: input.voiceId,
      role: 'narrator',
      lang: input.lang,
      speakRate: input.speed ?? 1,
      cached: false,
    };
  } catch (err) {
    if (isAbortError(err) || input.signal?.aborted) {
      throw new RoundtableMixCancelledError();
    }
    console.warn(
      `[roundtable-tts] ElevenLabs error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

type GoogleAttempt = {
  voiceName: string;
  /** Chirp3-HD rejects speakingRate/pitch — omit both for those voices. */
  speakingRate?: number;
  pitch?: number;
};

function buildGoogleAttempts(profile: RoundtableGoogleLangVoice): GoogleAttempt[] {
  const isChirp = /Chirp3/i.test(profile.voiceName);
  const attempts: GoogleAttempt[] = [];
  if (isChirp) {
    // Chirp3-HD: voice only (no speakingRate / pitch) so the primary cast actually lands.
    attempts.push({ voiceName: profile.voiceName });
  } else {
    attempts.push({
      voiceName: profile.voiceName,
      speakingRate: profile.rate,
      pitch: profile.pitch,
    });
  }
  if (profile.fallbackVoiceName && profile.fallbackVoiceName !== profile.voiceName) {
    attempts.push({
      voiceName: profile.fallbackVoiceName,
      speakingRate: profile.rate,
      pitch: profile.pitch,
    });
  }
  return attempts;
}

const SI_GEMINI_MODEL = 'gemini-2.5-flash-tts';

/**
 * Sinhala has no Classic Standard/Wavenet catalog — use Gemini-TTS si-LK
 * with distinct prebuilt voices + rate/pitch hints (same path as prior production).
 */
async function synthesizeGoogleGeminiSiSeat(input: {
  text: string;
  seat: StudioCastId;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  throwIfAborted(input.signal);
  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const profile = cast.google.si;
  const pacePrompt = truncateUtf8Bytes(
    `Speak natural conversational Sinhala (Kathā Sinhala) for a scholarly roundtable. `
      + `Seat=${input.seat}. Relative pace ${profile.rate}, pitch bias ${profile.pitch}.`,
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
            name: profile.voiceName,
            model_name: SI_GEMINI_MODEL,
          },
          audioConfig: {
            audioEncoding: 'MP3',
            // Docs examples use 24 kHz for Gemini-TTS; 44.1 can be rejected on some keys.
            sampleRateHertz: 24000,
          },
        }),
      },
    );
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(
        `[roundtable-tts] Google Gemini-TTS HTTP ${res.status} seat=${input.seat} voice=${profile.voiceName} detail=${errBody.slice(0, 180)}`,
      );
      return null;
    }
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent || json.audioContent.length < 32) return null;
    console.info(
      `[roundtable-tts] provider=google model=${SI_GEMINI_MODEL} lang=si-LK voice=${profile.voiceName} seat=${input.seat} rateHint=${profile.rate} pitchHint=${profile.pitch}`,
    );
    return {
      audioBase64: json.audioContent,
      mimeType: 'audio/mpeg',
      provider: 'google',
      modelId: SI_GEMINI_MODEL,
      voiceId: profile.voiceName,
      role: 'narrator',
      lang: 'si',
      speakRate: profile.rate,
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
 * Gemini AI neural speech (GEMINI_API_KEY) — reliable Sinhala fallback when
 * Cloud TTS Gemini-TTS rejects API keys / exceeds byte limits, and when ElevenLabs fails.
 * Seat voice names (Puck/Kore/Leda/…) are the same Gemini prebuilts.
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
  // Registry SI prebuilts are the Gemini neural cast (Puck/Kore/…/Leda) for every seat.
  const voiceName = cast.google.si.voiceName || 'Puck';
  const pieces = chunkSpeechForGoogleTts(
    input.text.slice(0, STUDIO_TTS_MAX_CHARS),
    GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  );
  if (!pieces.length) return null;
  const style =
    input.lang === 'si'
      ? 'Speak natural conversational Sinhala (Kathā Sinhala) for a scholarly Islamic roundtable. Short clauses; clear diction.'
      : input.lang === 'ta'
        ? 'Speak natural conversational Tamil for a scholarly Islamic roundtable.'
        : 'Speak clearly for a scholarly Islamic roundtable.';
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

  // SI: Gemini-TTS only (no Classic Standard-A/B catalog entries).
  if (input.lang === 'si') {
    return synthesizeGoogleGeminiSiSeat({
      text: input.text,
      seat: input.seat,
      signal: input.signal,
    });
  }

  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const profile = cast.google[input.lang];
  const languageCode = languageCodeFor(input.lang);
  const attempts = buildGoogleAttempts(profile);

  for (const attempt of attempts) {
    throwIfAborted(input.signal);
    const audioConfig: Record<string, unknown> = {
      audioEncoding: 'MP3',
      sampleRateHertz: 44100,
    };
    if (typeof attempt.speakingRate === 'number') {
      audioConfig.speakingRate = attempt.speakingRate;
    }
    if (typeof attempt.pitch === 'number') {
      audioConfig.pitch = attempt.pitch;
    }
    try {
      const res = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: signalWithTimeout(input.signal, 35_000),
          body: JSON.stringify({
            input: { text: input.text },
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
        continue;
      }
      const json = (await res.json()) as { audioContent?: string };
      if (!json.audioContent || json.audioContent.length < 32) continue;
      console.info(
        `[roundtable-tts] provider=google lang=${languageCode} voice=${attempt.voiceName} seat=${input.seat} rate=${attempt.speakingRate ?? 'default'} pitch=${attempt.pitch ?? 'default'}`,
      );
      return {
        audioBase64: json.audioContent,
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
 * Synthesize one roundtable turn — Google Cloud TTS primary for Host + Agents 01–07.
 */
export async function synthesizeRoundtableStudioVoice(input: {
  text: string;
  speaker: string;
  lang?: Lang | string;
  signal?: AbortSignal;
  /** Verification fixtures only — production mixes must not emit beep tones. */
  allowOffline?: boolean;
}): Promise<BayanVoiceClip> {
  throwIfAborted(input.signal);
  const lang = toLang(input.lang);
  // Do not byte-truncate here — upstream premix already splits; Gemini Cloud/AI
  // paths enforce their own budgets without discarding sibling chunks.
  // Numbers / Islamic names are normalized upstream in premix; re-apply lightly for direct callers.
  const normalized = normalizeTextForTts(input.text, lang);
  const cleaned = prepSpokenBroadcastProsody(normalized || input.text).slice(0, STUDIO_TTS_MAX_CHARS);
  if (!cleaned) throw new Error('Roundtable text is required for voice synthesis.');
  const cast = roundtableVoiceForSpeaker(input.speaker);

  const google = await synthesizeGoogleCloudSeat({
    text: cleaned,
    seat: cast.seat,
    lang,
    signal: input.signal,
  });
  if (google) return google;
  throwIfAborted(input.signal);

  console.warn(
    `[roundtable-tts] Google Cloud TTS absent/failed seat=${cast.seat} lang=${lang}; falling back to ElevenLabs eleven_v3 (${cast.elevenLabsName})`,
  );

  const eleven = await synthesizeElevenV3Voice({
    text: cleaned,
    voiceId: cast.elevenLabsVoiceId,
    lang,
    speed: 1,
    signal: input.signal,
  });
  if (eleven) return eleven;
  throwIfAborted(input.signal);

  // Sinhala (and other langs): Gemini AI narrate works with GEMINI_API_KEY when
  // Cloud TTS rejects API-key auth and ElevenLabs is unavailable / permission-denied.
  console.warn(
    `[roundtable-tts] ElevenLabs absent/failed seat=${cast.seat} lang=${lang}; trying Gemini AI narrate (${cast.google.si.voiceName})`,
  );
  const geminiAi = await synthesizeGeminiAiSeat({
    text: cleaned,
    seat: cast.seat,
    lang,
    signal: input.signal,
  });
  if (geminiAi) return geminiAi;
  throwIfAborted(input.signal);

  console.warn(
    `[roundtable-tts] provider=fallback-bayan-synth seat=${cast.seat} lang=${lang}`,
  );
  return synthesizeBayanVoice({
    text: cleaned,
    role: cast.seat === 'host' ? 'presenter' : 'narrator',
    lang,
    speakRate: 1,
    signal: input.signal,
    allowOffline: input.allowOffline,
  });
}

export function roundtableTtsRouteSummary(lang: Lang): {
  primary: BayanTtsProvider;
  model: string;
  cast: Array<{ seat: StudioCastId; voice: string }>;
} {
  const cast = STUDIO_CAST_ORDER.map(seat => {
    const profile = ROUNDTABLE_STUDIO_CAST[seat].google[lang];
    return {
      seat,
      voice: googleTtsConfigured()
        ? profile.voiceName
        : ROUNDTABLE_STUDIO_CAST[seat].elevenLabsName,
    };
  });
  if (googleTtsConfigured()) {
    const sample = ROUNDTABLE_STUDIO_CAST.host.google[lang].voiceName;
    return { primary: 'google', model: sample, cast };
  }
  return { primary: 'elevenlabs', model: 'eleven_v3', cast };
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
