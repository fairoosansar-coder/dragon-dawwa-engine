/**
 * Card B — 8-Voice Roundtable cast TTS.
 * Primary: Google Cloud TTS (en Chirp3-HD/Neural2, ta Wavenet/Standard, si Standard)
 * with distinct pitch/rate per seat. ElevenLabs eleven_v3 is fallback only.
 * Card A Meditative Bayan stays on ElevenLabs (see bayanVoices.ts).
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
    console.warn(
      `[roundtable-tts] ElevenLabs error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

type GoogleAttempt = {
  voiceName: string;
  speakingRate: number;
  pitch?: number;
};

async function synthesizeGoogleCloudSeat(input: {
  text: string;
  seat: StudioCastId;
  lang: Lang;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  const cast = ROUNDTABLE_STUDIO_CAST[input.seat];
  const profile = cast.google[input.lang];
  const languageCode = languageCodeFor(input.lang);
  const attempts: GoogleAttempt[] = [
    { voiceName: profile.voiceName, speakingRate: profile.rate, pitch: profile.pitch },
  ];
  if (profile.fallbackVoiceName && profile.fallbackVoiceName !== profile.voiceName) {
    attempts.push({
      voiceName: profile.fallbackVoiceName,
      speakingRate: profile.rate,
      pitch: profile.pitch,
    });
  }
  // Chirp3-HD sometimes rejects pitch — retry primary without pitch before giving up.
  if (/Chirp3/i.test(profile.voiceName)) {
    attempts.push({
      voiceName: profile.voiceName,
      speakingRate: profile.rate,
    });
  }

  for (const attempt of attempts) {
    const audioConfig: Record<string, unknown> = {
      audioEncoding: 'MP3',
      sampleRateHertz: 44100,
      speakingRate: attempt.speakingRate,
    };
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
        `[roundtable-tts] provider=google lang=${languageCode} voice=${attempt.voiceName} seat=${input.seat} rate=${attempt.speakingRate} pitch=${attempt.pitch ?? 'default'}`,
      );
      return {
        audioBase64: json.audioContent,
        mimeType: 'audio/mpeg',
        provider: 'google',
        modelId: attempt.voiceName,
        voiceId: attempt.voiceName,
        role: 'narrator',
        lang: input.lang,
        speakRate: attempt.speakingRate,
        cached: false,
      };
    } catch (err) {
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
  const cleaned = prepSpokenBroadcastProsody(input.text).slice(0, 2800);
  if (!cleaned) throw new Error('Roundtable text is required for voice synthesis.');
  const langRaw = String(input.lang || 'en').toLowerCase();
  const lang: Lang = langRaw === 'ta' ? 'ta' : langRaw === 'si' ? 'si' : 'en';
  const cast = roundtableVoiceForSpeaker(input.speaker);

  const google = await synthesizeGoogleCloudSeat({
    text: cleaned,
    seat: cast.seat,
    lang,
    signal: input.signal,
  });
  if (google) return google;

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

/** Bounded parallel map — keeps Google TTS fan-out ~5 concurrent. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx]!, idx);
      }
    }),
  );
  return results;
}

export const ROUNDTABLE_TTS_CONCURRENCY = 5;
