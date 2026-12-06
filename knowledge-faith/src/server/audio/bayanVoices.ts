/**
 * Agent 07 Bayan dual-voice TTS routing.
 * EN/TA → ElevenLabs eleven_v3 (Chris presenter / Brian narrator).
 * SI → Google Gemini-TTS gemini-2.5-flash-tts (si-LK), with ElevenLabs eleven_v3 fallback.
 * Honors LEVENLABS_API_KEY alias.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Lang } from '../../shared/sources.ts';
import {
  prepSpokenBroadcastProsody,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';
import { persistRoot } from '../persist.ts';

export type BayanTtsProvider = 'elevenlabs' | 'google' | 'offline-synth';

export interface BayanVoiceClip {
  audioBase64: string;
  mimeType: string;
  provider: BayanTtsProvider;
  modelId: string;
  voiceId: string;
  role: BayanVoiceRole;
  lang: Lang;
  speakRate: number;
  cached: boolean;
}

const DEFAULT_PRESENTER_VOICE = 'iP95p4xoKVk53GoZ742B'; // Chris
const DEFAULT_NARRATOR_VOICE = 'nPczCjzI2devNBz1zQrb'; // Brian
const ELEVEN_V3 = 'eleven_v3';
/** Gemini-TTS voices (si-LK has no Classic Standard-A/B/C catalog entries). */
const SI_GEMINI_MODEL = 'gemini-2.5-flash-tts';
const SI_PRESENTER_VOICE = 'Charon';
const SI_NARRATOR_VOICE = 'Fenrir';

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

export function bayanPresenterVoiceId(): string {
  return (process.env.ELEVENLABS_PRESENTER_VOICE_ID || DEFAULT_PRESENTER_VOICE).trim();
}

export function bayanNarratorVoiceId(): string {
  return (process.env.ELEVENLABS_BAYAN_VOICE_ID || DEFAULT_NARRATOR_VOICE).trim();
}

export function bayanVoiceIdForRole(role: BayanVoiceRole): string {
  return role === 'presenter' ? bayanPresenterVoiceId() : bayanNarratorVoiceId();
}

function googleSpeakParams(role: BayanVoiceRole): { speakingRate: number; pitch: number } {
  if (role === 'presenter') return { speakingRate: 0.95, pitch: -1.0 };
  return { speakingRate: 0.88, pitch: -2.5 };
}

function elevenSpeakRate(role: BayanVoiceRole, requested?: number): number {
  if (typeof requested === 'number' && Number.isFinite(requested) && requested > 0) {
    return Math.min(1.2, Math.max(0.7, requested));
  }
  return role === 'narrator' ? 0.92 : 1;
}

function cacheDir(): string {
  const dir = path.join(persistRoot(), 'audio-cache', 'bayan-tts');
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  return dir;
}

function cacheHash(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

function readCache(hash: string): BayanVoiceClip | null {
  try {
    const file = path.join(cacheDir(), `${hash}.json`);
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as BayanVoiceClip;
    if (parsed?.audioBase64 && parsed.audioBase64.length > 32) {
      return { ...parsed, cached: true };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeCache(hash: string, entry: BayanVoiceClip): void {
  try {
    writeFileSync(path.join(cacheDir(), `${hash}.json`), JSON.stringify(entry), 'utf8');
  } catch {
    /* ignore */
  }
}

/** Honor client cancel AND a hard upstream timeout (routes always pass cancel.signal). */
function signalWithTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : timeout;
}

function offlineSynthWav(durationSec = 1.1, hz = 196): BayanVoiceClip {
  const sampleRate = 44100;
  const samples = Math.floor(sampleRate * durationSec);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.06) * Math.min(1, (durationSec - t) / 0.1);
    const sample = Math.sin(2 * Math.PI * hz * t) * 0.28 * env;
    buf.writeInt16LE((sample * 32767) | 0, 44 + i * 2);
  }
  return {
    audioBase64: buf.toString('base64'),
    mimeType: 'audio/wav',
    provider: 'offline-synth',
    modelId: 'offline-synth',
    voiceId: 'offline',
    role: 'narrator',
    lang: 'en',
    speakRate: 1,
    cached: false,
  };
}

async function synthesizeElevenV3(input: {
  text: string;
  role: BayanVoiceRole;
  lang: Lang;
  speakRate: number;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveElevenLabsApiKey();
  if (!elevenlabsConfigured(apiKey)) return null;
  const voiceId = bayanVoiceIdForRole(input.role);
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    voiceId,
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
        model_id: ELEVEN_V3,
        language_code: input.lang,
        voice_settings: {
          stability: 0.42,
          similarity_boost: 0.78,
          style: 0.35,
          use_speaker_boost: true,
          speed: input.speakRate,
        },
      }),
    });
    if (!res.ok) {
      console.warn(
        `[bayan-tts] ElevenLabs eleven_v3 HTTP ${res.status} role=${input.role} lang=${input.lang}`,
      );
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64) return null;
    console.info(
      `[bayan-tts] provider=elevenlabs model=${ELEVEN_V3} role=${input.role} lang=${input.lang} voice=${voiceId}`,
    );
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs',
      modelId: ELEVEN_V3,
      voiceId,
      role: input.role,
      lang: input.lang,
      speakRate: input.speakRate,
      cached: false,
    };
  } catch (err) {
    console.warn(
      `[bayan-tts] ElevenLabs error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

async function synthesizeGoogleSi(input: {
  text: string;
  role: BayanVoiceRole;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) {
    return null;
  }
  const { speakingRate, pitch } = googleSpeakParams(input.role);
  const voiceName = input.role === 'presenter' ? SI_PRESENTER_VOICE : SI_NARRATOR_VOICE;
  const pacePrompt =
    input.role === 'presenter'
      ? 'Speak in clear meditative Sinhala at a measured presenter pace, slightly soft and warm.'
      : 'Speak in warm scholarly Sinhala at a slow contemplative narration pace, deeper and calmer.';
  try {
    const res = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: signalWithTimeout(input.signal, 35_000),
        body: JSON.stringify({
          input: {
            prompt: `${pacePrompt} Target relative pace ${speakingRate}, pitch bias ${pitch}.`,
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
      console.warn(`[bayan-tts] Google Gemini-TTS HTTP ${res.status} role=${input.role} voice=${voiceName}`);
      return null;
    }
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent || json.audioContent.length < 32) return null;
    console.info(
      `[bayan-tts] provider=google model=${SI_GEMINI_MODEL} lang=si-LK voice=${voiceName} role=${input.role} rateHint=${speakingRate} pitchHint=${pitch}`,
    );
    return {
      audioBase64: json.audioContent,
      mimeType: 'audio/mpeg',
      provider: 'google',
      modelId: SI_GEMINI_MODEL,
      voiceId: voiceName,
      role: input.role,
      lang: 'si',
      speakRate: speakingRate,
      cached: false,
    };
  } catch (err) {
    console.warn(
      `[bayan-tts] Google Cloud TTS error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

/**
 * Synthesize one Bayan segment with language-aware provider routing.
 * SI prefers Google si-LK; falls back to ElevenLabs eleven_v3 and logs provider.
 */
export function bayanOfflineTtsAllowed(explicit?: boolean): boolean {
  if (explicit === true) return true;
  const flag = String(process.env.DD_BAYAN_OFFLINE_TTS || '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

export async function synthesizeBayanVoice(input: {
  text: string;
  role: BayanVoiceRole;
  lang?: Lang | string;
  speakRate?: number;
  signal?: AbortSignal;
  /** Verification fixtures only — production mixes must not emit beep tones. */
  allowOffline?: boolean;
}): Promise<BayanVoiceClip> {
  const cleaned = prepSpokenBroadcastProsody(input.text).slice(0, 2800);
  if (!cleaned) {
    throw new Error('Bayan text is required for voice synthesis.');
  }
  const langRaw = String(input.lang || 'en').toLowerCase();
  const lang: Lang = langRaw === 'ta' ? 'ta' : langRaw === 'si' ? 'si' : 'en';
  const role = input.role;
  const speakRate = elevenSpeakRate(role, input.speakRate);
  const voiceKey =
    lang === 'si'
      ? `google:${SI_GEMINI_MODEL}:${role === 'presenter' ? SI_PRESENTER_VOICE : SI_NARRATOR_VOICE}|eleven:${bayanVoiceIdForRole(role)}`
      : bayanVoiceIdForRole(role);
  const hash = cacheHash([
    'bayan-v2',
    role,
    lang,
    String(speakRate),
    voiceKey,
    cleaned,
  ]);
  const cached = readCache(hash);
  // Never treat offline placeholder tones as durable speech cache hits.
  if (cached && cached.provider !== 'offline-synth') return cached;

  if (lang === 'si') {
    const google = await synthesizeGoogleSi({ text: cleaned, role, signal: input.signal });
    if (google) {
      writeCache(hash, google);
      return google;
    }
    console.warn(
      '[bayan-tts] Google Gemini-TTS absent/failed for si-LK; falling back to ElevenLabs eleven_v3',
    );
  }

  // EN / TA primary, and SI fallback: ElevenLabs eleven_v3
  const eleven = await synthesizeElevenV3({
    text: cleaned,
    role,
    lang,
    speakRate: lang === 'si'
      ? (role === 'presenter' ? 0.95 : 0.88)
      : speakRate,
    signal: input.signal,
  });
  if (eleven) {
    writeCache(hash, eleven);
    return eleven;
  }

  if (!bayanOfflineTtsAllowed(input.allowOffline)) {
    throw new Error(
      'Bayan TTS unavailable (ElevenLabs/Google failed). Set DD_BAYAN_OFFLINE_TTS=1 only for verification fixtures.',
    );
  }

  console.warn(
    `[bayan-tts] provider=offline-synth role=${role} lang=${lang} (ephemeral fixture — not cached)`,
  );
  // Do NOT persist offline tones — a transient outage must not poison the speech cache.
  return {
    ...offlineSynthWav(role === 'presenter' ? 0.9 : 1.25, role === 'presenter' ? 240 : 170),
    role,
    lang,
    speakRate,
  };
}

export function googleTtsConfigured(): boolean {
  const key = resolveGoogleTtsApiKey();
  return key.length >= 16 && !/^replace|^your_|^xxx/i.test(key);
}

export function bayanTtsRouteSummary(lang: Lang): {
  primary: BayanTtsProvider;
  model: string;
  fallback?: BayanTtsProvider;
} {
  if (lang === 'si') {
    return googleTtsConfigured()
      ? { primary: 'google', model: SI_GEMINI_MODEL, fallback: 'elevenlabs' }
      : { primary: 'elevenlabs', model: ELEVEN_V3 };
  }
  return { primary: 'elevenlabs', model: ELEVEN_V3 };
}

export const BAYAN_SI_GEMINI_VOICES = {
  model: SI_GEMINI_MODEL,
  presenter: SI_PRESENTER_VOICE,
  narrator: SI_NARRATOR_VOICE,
} as const;
