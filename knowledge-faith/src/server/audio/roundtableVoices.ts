/**
 * 7-Agent + Host Roundtable cast — voices from the canonical agentRegistry.
 * EN/TA: ElevenLabs eleven_v3. SI: Google Gemini-TTS si-LK with distinct pitch/rate + ElevenLabs fallback.
 */

import type { Lang } from '../../shared/sources.ts';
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
import { elevenlabsConfigured } from '../elevenlabsTts.ts';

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

export interface RoundtableStudioVoice {
  seat: StudioCastId;
  label: string;
  elevenLabsVoiceId: string;
  elevenLabsName: string;
  /** Google si-LK speaking rate */
  siRate: number;
  /** Google si-LK pitch */
  siPitch: number;
  siVoiceName: string;
}

function voiceFromRegistry(id: StudioCastId): RoundtableStudioVoice {
  const entry = AGENT_REGISTRY[id];
  return {
    seat: id,
    label: entry.name,
    elevenLabsVoiceId: entry.elevenLabsVoiceId,
    elevenLabsName: entry.elevenLabsName,
    siRate: entry.siGoogle.rate,
    siPitch: entry.siGoogle.pitch,
    siVoiceName: entry.siGoogle.voiceName,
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
    console.warn(
      `[roundtable-tts] ElevenLabs error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

const SI_GEMINI_MODEL = 'gemini-2.5-flash-tts';

async function synthesizeGoogleSiSeat(input: {
  text: string;
  seat: StudioCastId;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const voiceName = cast.siVoiceName;
  const pacePrompt =
    `Speak natural conversational Sinhala for a scholarly roundtable. `
    + `Seat=${input.seat}. Relative pace ${cast.siRate}, pitch bias ${cast.siPitch}.`;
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
            text: input.text,
          },
          voice: {
            languageCode: 'si-LK',
            name: voiceName,
            model_name: SI_GEMINI_MODEL,
          },
          audioConfig: {
            audioEncoding: 'MP3',
            sampleRateHertz: 44100,
          },
        }),
      },
    );
    if (!res.ok) {
      console.warn(`[roundtable-tts] Google Gemini-TTS HTTP ${res.status} seat=${input.seat} voice=${voiceName}`);
      return null;
    }
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent || json.audioContent.length < 32) return null;
    console.info(
      `[roundtable-tts] provider=google model=${SI_GEMINI_MODEL} lang=si-LK voice=${voiceName} seat=${input.seat} rateHint=${cast.siRate} pitchHint=${cast.siPitch}`,
    );
    return {
      audioBase64: json.audioContent,
      mimeType: 'audio/mpeg',
      provider: 'google',
      modelId: SI_GEMINI_MODEL,
      voiceId: voiceName,
      role: 'narrator',
      lang: 'si',
      speakRate: cast.siRate,
      cached: false,
    };
  } catch (err) {
    console.warn(
      `[roundtable-tts] Google error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

/**
 * Synthesize one roundtable turn with language-aware routing for Host + Agents 01–07.
 */
export async function synthesizeRoundtableStudioVoice(input: {
  text: string;
  speaker: string;
  lang?: Lang | string;
  signal?: AbortSignal;
  /** Verification fixtures only — production mixes must not emit beep tones. */
  allowOffline?: boolean;
}): Promise<BayanVoiceClip> {
  const cleaned = prepSpokenBroadcastProsody(input.text).slice(0, 2800);
  if (!cleaned) throw new Error('Roundtable text is required for voice synthesis.');
  const langRaw = String(input.lang || 'en').toLowerCase();
  const lang: Lang = langRaw === 'ta' ? 'ta' : langRaw === 'si' ? 'si' : 'en';
  const cast = roundtableVoiceForSpeaker(input.speaker);

  if (lang === 'si') {
    const google = await synthesizeGoogleSiSeat({
      text: cleaned,
      seat: cast.seat,
      signal: input.signal,
    });
    if (google) return google;
    console.warn(
      `[roundtable-tts] Google Cloud TTS absent/failed for si-LK seat=${cast.seat}; falling back to ElevenLabs eleven_v3 (${cast.elevenLabsName})`,
    );
  }

  const eleven = await synthesizeElevenV3Voice({
    text: cleaned,
    voiceId: cast.elevenLabsVoiceId,
    lang,
    speed: 1,
    signal: input.signal,
  });
  if (eleven) return eleven;

  // Last resort: reuse Bayan offline path via narrator synth (fixtures only).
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
  const cast = STUDIO_CAST_ORDER.map(seat => ({
    seat,
    voice:
      lang === 'si' && googleTtsConfigured()
        ? `gemini-si:${ROUNDTABLE_STUDIO_CAST[seat].siVoiceName}`
        : ROUNDTABLE_STUDIO_CAST[seat].elevenLabsName,
  }));
  if (lang === 'si') {
    return googleTtsConfigured()
      ? { primary: 'google', model: SI_GEMINI_MODEL, cast }
      : { primary: 'elevenlabs', model: 'eleven_v3', cast };
  }
  return { primary: 'elevenlabs', model: 'eleven_v3', cast };
}

export function assertDistinctRoundtableVoiceIds(): string[] {
  return assertDistinctElevenLabsVoiceIds();
}
