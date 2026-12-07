/**
 * Card A — Agent 07 Meditative Bayan single-voice TTS.
 * EN / TA / SI → ElevenLabs primary (`ELEVENLABS_BAYAN_MODEL_ID` || eleven_v3)
 * with automatic fast Google Cloud TTS fallback when ElevenLabs exceeds 12s or errors.
 * One expressive narrator (Brian / Shaykh Yusuf); presenter role maps to the
 * same narrator voice so leftover dual-voice segments never split cast.
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { toLang, type Lang } from '../../shared/sources.ts';
import {
  prepBayanElevenV3Speech,
  prepSpokenBroadcastProsody,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';
import { geminiConfigured, narrate } from '../gemini.ts';
import { persistRoot } from '../persist.ts';
import {
  ffmpegAvailable,
  runFfmpeg,
} from './ffmpegTools.ts';
import {
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  GOOGLE_TTS_MAX_INPUT_BYTES,
  STUDIO_TTS_MAX_CHARS,
  chunkSpeechForGoogleTts,
} from './ttsUtf8.ts';
import { stitchMonoWavBase64 } from '../wav.ts';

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
const DEFAULT_BAYAN_MODEL = 'eleven_v3';
/** Hard ceiling for Card A ElevenLabs — then fall through to Google Cloud TTS. */
export const BAYAN_ELEVENLABS_TIMEOUT_MS = 12_000;

const BAYAN_GOOGLE_VOICES: Record<
  Lang,
  { primary: string; fallback: string; languageCode: string; rate: number; pitch: number }
> = {
  en: {
    primary: 'en-US-Neural2-J',
    fallback: 'en-US-Standard-J',
    languageCode: 'en-US',
    rate: 0.92,
    pitch: -1.0,
  },
  ta: {
    primary: 'ta-IN-Wavenet-B',
    fallback: 'ta-IN-Standard-B',
    languageCode: 'ta-IN',
    rate: 0.92,
    pitch: -1.0,
  },
  si: {
    primary: 'Leda',
    fallback: 'Puck',
    languageCode: 'si-LK',
    rate: 0.92,
    pitch: -1.0,
  },
};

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

export function bayanModelId(): string {
  return (process.env.ELEVENLABS_BAYAN_MODEL_ID || DEFAULT_BAYAN_MODEL).trim() || DEFAULT_BAYAN_MODEL;
}

export function bayanPresenterVoiceId(): string {
  return (process.env.ELEVENLABS_PRESENTER_VOICE_ID || DEFAULT_PRESENTER_VOICE).trim();
}

export function bayanNarratorVoiceId(): string {
  return (process.env.ELEVENLABS_BAYAN_VOICE_ID || DEFAULT_NARRATOR_VOICE).trim();
}

export function bayanVoiceIdForRole(role: BayanVoiceRole): string {
  // Single-voice Bayan — always narrator (Brian), even if a legacy presenter segment appears.
  void role;
  return bayanNarratorVoiceId();
}

function elevenSpeakRate(role: BayanVoiceRole, requested?: number): number {
  if (typeof requested === 'number' && Number.isFinite(requested) && requested > 0) {
    return Math.min(1.2, Math.max(0.7, requested));
  }
  return role === 'narrator' ? 0.92 : 1;
}

function voiceSettingsForRole(role: BayanVoiceRole, speakRate: number) {
  if (role === 'presenter') {
    return {
      stability: 0.52,
      similarity_boost: 0.78,
      style: 0.25,
      use_speaker_boost: true,
      speed: speakRate,
    };
  }
  return {
    stability: 0.4,
    similarity_boost: 0.78,
    style: 0.4,
    use_speaker_boost: true,
    speed: speakRate,
  };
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

/**
 * Join Google Cloud TTS MP3 frames safely. Raw Buffer.concat drops later frames
 * in toPcmWav / ffmpeg demux — use concat demuxer (copy, then re-encode fallback).
 */
async function stitchMp3Parts(
  parts: Buffer[],
  signal?: AbortSignal,
): Promise<Buffer | null> {
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0]!;
  if (!ffmpegAvailable()) {
    console.warn(
      '[bayan-tts] ffmpeg unavailable — cannot stitch multi-chunk Google MP3 fallback',
    );
    return null;
  }
  const work = mkdtempSync(path.join(tmpdir(), 'bayan-mp3-'));
  try {
    const listLines: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const file = path.join(work, `p${i}.mp3`);
      writeFileSync(file, parts[i]!);
      listLines.push(`file '${file.replace(/'/g, "'\\''")}'`);
    }
    const listFile = path.join(work, 'concat.txt');
    writeFileSync(listFile, listLines.join('\n'), 'utf8');
    const out = path.join(work, 'out.mp3');
    let result = await runFfmpeg(
      ['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out],
      signal,
    );
    if (result.code !== 0 || !existsSync(out)) {
      try {
        rmSync(out, { force: true });
      } catch {
        /* ignore */
      }
      result = await runFfmpeg(
        [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listFile,
          '-c:a',
          'libmp3lame',
          '-b:a',
          '128k',
          '-ar',
          '44100',
          '-ac',
          '1',
          out,
        ],
        signal,
      );
    }
    if (result.code !== 0 || !existsSync(out)) {
      console.warn(
        `[bayan-tts] MP3 stitch failed (${result.stderr.slice(0, 160)})`,
      );
      return null;
    }
    return readFileSync(out);
  } finally {
    try {
      rmSync(work, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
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
  const modelId = bayanModelId();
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
      signal: signalWithTimeout(input.signal, BAYAN_ELEVENLABS_TIMEOUT_MS),
      body: JSON.stringify({
        text: input.text,
        model_id: modelId,
        language_code: input.lang,
        voice_settings: voiceSettingsForRole(input.role, input.speakRate),
      }),
    });
    if (!res.ok) {
      console.warn(
        `[bayan-tts] ElevenLabs ${modelId} HTTP ${res.status} role=${input.role} lang=${input.lang}`,
      );
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64) return null;
    console.info(
      `[bayan-tts] provider=elevenlabs model=${modelId} role=${input.role} lang=${input.lang} voice=${voiceId}`,
    );
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs',
      modelId,
      voiceId,
      role: input.role,
      lang: input.lang,
      speakRate: input.speakRate,
      cached: false,
    };
  } catch (err) {
    // Client cancel → abort the whole Bayan package.
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    // 12s hard ceiling / network abort → fall through to Google Cloud TTS.
    const name = String((err as { name?: string })?.name || '');
    if (
      name === 'AbortError'
      || name === 'TimeoutError'
      || /aborted|The operation was aborted|timeout/i.test(
        err instanceof Error ? err.message : String(err),
      )
    ) {
      console.warn(
        `[bayan-tts] ElevenLabs exceeded ${BAYAN_ELEVENLABS_TIMEOUT_MS}ms or aborted — trying Google Cloud TTS`,
      );
      return null;
    }
    console.warn(
      `[bayan-tts] ElevenLabs error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

/**
 * Synthesize one Bayan segment — ElevenLabs for en/ta/si (no Google si-LK branch).
 */
export function bayanOfflineTtsAllowed(explicit?: boolean): boolean {
  if (explicit === true) return true;
  const flag = String(process.env.DD_BAYAN_OFFLINE_TTS || '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

/**
 * Fast Google Cloud TTS rescue when ElevenLabs times out (12s) or errors.
 * TA/EN use Classic Wavenet/Neural2; SI uses Gemini-TTS prebuilts (no Classic catalog).
 * Input is cue-stripped and split by UTF-8 byte budget before synthesize.
 */
async function synthesizeBayanGoogleCloudFallback(input: {
  text: string;
  role: BayanVoiceRole;
  lang: Lang;
  speakRate: number;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  // Strip [earnestly]/[warmly]/… so Google never speaks ElevenLabs delivery tags.
  const spoken = prepSpokenBroadcastProsody(input.text);
  if (!spoken) return null;
  const profile = BAYAN_GOOGLE_VOICES[input.lang];
  const budget =
    input.lang === 'si' ? GEMINI_CLOUD_TTS_MAX_INPUT_BYTES : GOOGLE_TTS_MAX_INPUT_BYTES;
  const pieces = chunkSpeechForGoogleTts(spoken, budget);
  if (!pieces.length) return null;
  const attempts = [profile.primary, profile.fallback];

  for (const voiceName of attempts) {
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    try {
      const mp3Parts: Buffer[] = [];
      for (const piece of pieces) {
        if (input.signal?.aborted) {
          throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
        const body =
          input.lang === 'si'
            ? {
                input: {
                  prompt:
                    'Speak a warm meditative Sinhala Bayan (Kathā Sinhala). Reverent, unhurried scholarly cadence.',
                  text: piece,
                },
                voice: {
                  languageCode: 'si-LK',
                  name: voiceName,
                  model_name: 'gemini-2.5-flash-tts',
                },
                audioConfig: {
                  audioEncoding: 'MP3',
                  sampleRateHertz: 24000,
                },
              }
            : {
                input: { text: piece },
                voice: {
                  languageCode: profile.languageCode,
                  name: voiceName,
                },
                audioConfig: {
                  audioEncoding: 'MP3',
                  sampleRateHertz: 44100,
                  speakingRate: input.speakRate || profile.rate,
                  pitch: profile.pitch,
                },
              };
        const res = await fetch(
          `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: signalWithTimeout(input.signal, 35_000),
            body: JSON.stringify(body),
          },
        );
        if (!res.ok) {
          console.warn(
            `[bayan-tts] Google Cloud TTS HTTP ${res.status} role=${input.role} lang=${input.lang} voice=${voiceName}`,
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
      const stitched = await stitchMp3Parts(mp3Parts, input.signal);
      if (!stitched || stitched.length < 64) continue;
      const audioBase64 = stitched.toString('base64');
      console.info(
        `[bayan-tts] provider=google role=${input.role} lang=${input.lang} voice=${voiceName} pieces=${mp3Parts.length} (ElevenLabs fallback)`,
      );
      return {
        audioBase64,
        mimeType: 'audio/mpeg',
        provider: 'google',
        modelId: voiceName,
        voiceId: voiceName,
        role: input.role,
        lang: input.lang,
        speakRate: input.speakRate,
        cached: false,
      };
    } catch (err) {
      // Caller cancel aborts the package; per-voice timeouts try the next voice / Gemini.
      if (input.signal?.aborted) {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      console.warn(
        `[bayan-tts] Google Cloud TTS error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
      );
    }
  }
  return null;
}

async function synthesizeBayanGeminiAiFallback(input: {
  text: string;
  role: BayanVoiceRole;
  lang: Lang;
  speakRate: number;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  if (!geminiConfigured()) return null;
  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  // Keep Card A primary on ElevenLabs; Gemini AI is SI (and general) rescue only.
  // Leda is in gemini VOICES — narrator stays distinct from Kore (Agent 01).
  const voiceName = input.role === 'presenter' ? 'Puck' : 'Leda';
  const pieces = chunkSpeechForGoogleTts(
    input.text.slice(0, STUDIO_TTS_MAX_CHARS),
    GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  );
  if (!pieces.length) return null;
  const style =
    input.lang === 'si'
      ? 'Speak a warm meditative Sinhala Bayan (Kathā Sinhala). Reverent, unhurried scholarly cadence.'
      : input.lang === 'ta'
        ? 'Speak a warm meditative Tamil Bayan. Reverent, unhurried scholarly cadence.'
        : 'Speak a warm meditative Islamic Bayan. Reverent, unhurried scholarly cadence.';
  try {
    const wavParts: string[] = [];
    let modelUsed = 'gemini-ai-tts';
    for (const piece of pieces) {
      if (input.signal?.aborted) {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      const generated = await narrate(piece, voiceName, style, input.lang, input.signal);
      if (!generated?.audioBase64 || generated.audioBase64.length < 32) return null;
      wavParts.push(generated.audioBase64);
      modelUsed = generated.model || modelUsed;
    }
    const audioBase64 =
      wavParts.length === 1 ? wavParts[0]! : stitchMonoWavBase64(wavParts);
    console.info(
      `[bayan-tts] provider=gemini-ai model=${modelUsed} role=${input.role} lang=${input.lang} voice=${voiceName} pieces=${wavParts.length}`,
    );
    return {
      audioBase64,
      mimeType: 'audio/wav',
      provider: 'google',
      modelId: modelUsed,
      voiceId: voiceName,
      role: input.role,
      lang: input.lang,
      speakRate: input.speakRate,
      cached: false,
    };
  } catch (err) {
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    console.warn(
      `[bayan-tts] Gemini AI fallback error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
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
  const lang = toLang(input.lang);
  // Do not byte-truncate here — upstream bayanPackage already splits by chars;
  // Gemini AI rescue splits+stitches on its own UTF-8 budget without dropping tails.
  const cleaned = prepBayanElevenV3Speech(input.text, input.role).slice(0, STUDIO_TTS_MAX_CHARS);
  if (!cleaned) {
    throw new Error('Bayan text is required for voice synthesis.');
  }
  const role = input.role;
  const speakRate = elevenSpeakRate(role, input.speakRate);
  const modelId = bayanModelId();
  const voiceKey = `${modelId}:${bayanVoiceIdForRole(role)}`;
  const hash = cacheHash([
    'bayan-v4-eleven-12s-google',
    role,
    lang,
    String(speakRate),
    voiceKey,
    cleaned,
  ]);
  const cached = readCache(hash);
  // Never treat offline placeholder tones as durable speech cache hits.
  if (cached && cached.provider !== 'offline-synth') return cached;

  const eleven = await synthesizeElevenV3({
    text: cleaned,
    role,
    lang,
    speakRate,
    signal: input.signal,
  });
  if (eleven) {
    writeCache(hash, eleven);
    return eleven;
  }

  // If the outer client aborted, do not start paid Google / Gemini rescue.
  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }

  // Fast Google Cloud TTS when ElevenLabs exceeds 12s or errors.
  // Pass raw cleaned text; fallback strips expressive cues + splits by UTF-8 budget.
  const google = await synthesizeBayanGoogleCloudFallback({
    text: cleaned,
    role,
    lang,
    speakRate,
    signal: input.signal,
  });
  if (google) {
    writeCache(hash, google);
    return google;
  }

  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }

  // Last paid rescue: Gemini AI narrate (SI-friendly).
  const gemini = await synthesizeBayanGeminiAiFallback({
    text: cleaned,
    role,
    lang,
    speakRate,
    signal: input.signal,
  });
  if (gemini) {
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    writeCache(hash, gemini);
    return gemini;
  }

  if (!bayanOfflineTtsAllowed(input.allowOffline)) {
    throw new Error(
      'Bayan TTS unavailable (ElevenLabs + Google Cloud TTS + Gemini AI failed). Set DD_BAYAN_OFFLINE_TTS=1 only for verification fixtures.',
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

/** Shared Google key probe — Card B Roundtable uses this; Card A Bayan does not. */
export function googleTtsConfigured(): boolean {
  const key = resolveGoogleTtsApiKey();
  return key.length >= 16 && !/^replace|^your_|^xxx/i.test(key);
}

export function bayanTtsRouteSummary(lang: Lang): {
  primary: BayanTtsProvider;
  model: string;
  fallback?: BayanTtsProvider;
} {
  void lang;
  return {
    primary: 'elevenlabs',
    model: bayanModelId(),
    fallback: googleTtsConfigured() ? 'google' : undefined,
  };
}
