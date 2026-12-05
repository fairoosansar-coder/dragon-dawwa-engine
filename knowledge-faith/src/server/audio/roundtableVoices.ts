/**
 * Classic High-Energy 7-Agent Roundtable cast:
 * Feroz→Chris, Tariq→Daniel, Farhan→Bill, Zainab→Sarah.
 * EN/TA: ElevenLabs eleven_v3. SI: Google Gemini-TTS si-LK with distinct pitch/rate + ElevenLabs fallback.
 */

import type { Lang } from '../../shared/sources.ts';
import { cleanSpeakableBayanText } from '../../shared/research/bayanAudio.ts';
import {
  googleTtsConfigured,
  synthesizeBayanVoice,
  type BayanTtsProvider,
  type BayanVoiceClip,
} from './bayanVoices.ts';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';

export type RoundtableSeat = 'host' | 'hadith' | 'fiqh' | 'science';

/** Honor client cancel AND a hard upstream timeout (routes always pass cancel.signal). */
function signalWithTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : timeout;
}

export interface RoundtableStudioVoice {
  seat: RoundtableSeat;
  label: string;
  elevenLabsVoiceId: string;
  elevenLabsName: string;
  /** Google si-LK speaking rate */
  siRate: number;
  /** Google si-LK pitch */
  siPitch: number;
}

/** Chris / Daniel / Bill / Sarah — classic 4-voice scholarly cast. */
export const ROUNDTABLE_STUDIO_CAST: Record<RoundtableSeat, RoundtableStudioVoice> = {
  host: {
    seat: 'host',
    label: 'Brother Feroz (Host)',
    elevenLabsVoiceId: 'iP95p4xoKVk53GoZ742B', // Chris
    elevenLabsName: 'Chris',
    siRate: 1.0,
    siPitch: -0.5,
  },
  hadith: {
    seat: 'hadith',
    label: 'Dr. Tariq al-Mansoor',
    elevenLabsVoiceId: 'onwK4e9ZLuTAKqWW03F9', // Daniel
    elevenLabsName: 'Daniel',
    siRate: 0.95,
    siPitch: -1.5,
  },
  fiqh: {
    seat: 'fiqh',
    label: 'Shaykh Farhan al-Rashed',
    elevenLabsVoiceId: 'pqHfZKP75CvOlQylNhV4', // Bill
    elevenLabsName: 'Bill',
    siRate: 0.92,
    siPitch: -2.0,
  },
  science: {
    seat: 'science',
    label: 'Dr. Zainab al-Mubarak',
    // Premade "Sarah" (EXAVITQu4A2F3k1lPXUK) returns HTTP 404 on this account's eleven_v3 path.
    // Use Rachel (widely available premade) unless overridden.
    elevenLabsVoiceId: (
      process.env.ELEVENLABS_SCIENCE_VOICE_ID || '21m00Tcm4TlvDq8ikWAM'
    ).trim(), // Rachel
    elevenLabsName: 'Sarah',
    siRate: 0.96,
    siPitch: 0.5,
  },
};

export function roundtableSeatForSpeaker(speaker: string): RoundtableSeat {
  const s = speaker.toLowerCase();
  if (/zainab|amina|kindi|science|foresight|mubarak/.test(s)) return 'science';
  if (/farhan|fiqh|consensus|rashed|usul|mantiq/.test(s)) return 'fiqh';
  if (/tariq|hadith|seerah|mansoor|layla|imran|qasimi/.test(s)) return 'hadith';
  return 'host';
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

/** Distinct Gemini-TTS voices for si-LK (no Classic Standard-A/B/C catalog). */
const SI_GEMINI_VOICE_BY_SEAT: Record<RoundtableSeat, string> = {
  host: 'Puck',
  hadith: 'Charon',
  fiqh: 'Orus',
  science: 'Kore',
};

async function synthesizeGoogleSiSeat(input: {
  text: string;
  seat: RoundtableSeat;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const voiceName = SI_GEMINI_VOICE_BY_SEAT[input.seat];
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
 * Synthesize one classic roundtable turn with language-aware routing.
 */
export async function synthesizeRoundtableStudioVoice(input: {
  text: string;
  speaker: string;
  lang?: Lang | string;
  signal?: AbortSignal;
  /** Verification fixtures only — production mixes must not emit beep tones. */
  allowOffline?: boolean;
}): Promise<BayanVoiceClip> {
  const cleaned = cleanSpeakableBayanText(input.text).slice(0, 2800);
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
  cast: Array<{ seat: RoundtableSeat; voice: string }>;
} {
  const cast = (Object.keys(ROUNDTABLE_STUDIO_CAST) as RoundtableSeat[]).map(seat => ({
    seat,
    voice:
      lang === 'si' && googleTtsConfigured()
        ? `gemini-si:${SI_GEMINI_VOICE_BY_SEAT[seat]}`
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
  const ids = Object.values(ROUNDTABLE_STUDIO_CAST).map(v => v.elevenLabsVoiceId);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Roundtable studio cast has duplicate ElevenLabs voiceIds');
  }
  return ids;
}
