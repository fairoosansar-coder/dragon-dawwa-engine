/**
 * Card A — Agent 07 Meditative Bayan TTS.
 * Download MP3 uses the same ElevenLabs registry voice pipeline as live Play
 * (Shaykh Yusuf / Agent 07 registry voice) so spoken identity matches what the user heard.
 * Google Cloud TTS remains a fallback; mastering/beds stay in bayanMeditativeMix.
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { AGENT_REGISTRY } from '../../shared/agentRegistry.ts';
import { toLang, type Lang } from '../../shared/sources.ts';
import {
  isChirp3HdVoice,
  prepBayanElevenV3Speech,
  prepSpokenBroadcastProsody,
  toGoogleCloudSsml,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import {
  assertMaleOnlyBayanVoice,
  isFemaleBannedBayanVoice,
} from '../../engine/utils/episodeAudio.ts';
import { geminiConfigured, narrate } from '../gemini.ts';
import { ELEVENLABS_STUDIO_MODEL_ID } from '../../shared/hadithVoices.ts';
import {
  elevenlabsConfigured,
  synthesizeStudioArabic,
  synthesizeRegistryElevenLabsVoice,
} from '../elevenlabsTts.ts';
import { persistRoot } from '../persist.ts';
import { stitchMp3Parts } from './ffmpegTools.ts';
import {
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  GOOGLE_TTS_MAX_INPUT_BYTES,
  STUDIO_TTS_MAX_CHARS,
  chunkSpeechForGoogleTts,
} from './ttsUtf8.ts';
import { normalizeTextForTts } from './ttsNormalizer.ts';
import { stitchMonoWavBase64 } from '../wav.ts';

export type BayanTtsProvider = 'elevenlabs' | 'google' | 'offline-synth' | 'human_reciter';

/** Live Play Bayan body = Shaykh Yusuf (Agent 07). Chapter headings use a cute female EL voice. */
export const BAYAN_ELEVENLABS_NARRATOR_VOICE_ID = AGENT_REGISTRY['07'].elevenLabsVoiceId;
/** Anika (Agent 01 / Dr. Layla) — warm cute female chapter-heading Presenter. */
export const BAYAN_ELEVENLABS_PRESENTER_VOICE_ID = AGENT_REGISTRY['01'].elevenLabsVoiceId;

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

export interface BayanGoogleRoleVoice {
  primary: string;
  fallback?: string;
  languageCode: string;
  rate: number;
  pitch: number;
}

/**
 * Card A Google voice map — Presenter = cute female chapter heading;
 * Narrator = deep meditative male Bayan body (gender-locked).
 * EN prefers Chirp3-HD for natural presence (Neural2 keeps rate/pitch fallback).
 * TA/SI use Classic + SSML breath breaks (no Chirp catalog).
 */
export const BAYAN_GOOGLE_VOICES: Record<
  BayanVoiceRole,
  Record<Lang, BayanGoogleRoleVoice>
> = {
  presenter: {
    ta: {
      primary: 'ta-IN-Wavenet-A',
      fallback: 'ta-IN-Standard-A',
      languageCode: 'ta-IN',
      rate: 0.97,
      pitch: 0.4,
    },
    si: {
      primary: 'si-LK-Standard-A',
      languageCode: 'si-LK',
      rate: 0.96,
      pitch: 0.3,
    },
    en: {
      primary: 'en-US-Chirp3-HD-Aoede',
      fallback: 'en-US-Neural2-C',
      languageCode: 'en-US',
      rate: 0.97,
      pitch: 0.5,
    },
  },
  narrator: {
    ta: {
      primary: 'ta-IN-Wavenet-D',
      fallback: 'ta-IN-Wavenet-B',
      languageCode: 'ta-IN',
      rate: 0.92,
      pitch: -1.6,
    },
    si: {
      primary: 'si-LK-Standard-B',
      languageCode: 'si-LK',
      rate: 0.91,
      pitch: -1.8,
    },
    en: {
      primary: 'en-US-Chirp3-HD-Charon',
      fallback: 'en-US-Neural2-J',
      languageCode: 'en-US',
      rate: 0.93,
      pitch: -1.6,
    },
  },
};

/** Narrator (body) stays male-only; Presenter (heading) may be female. */
function assertBayanVoiceForRole(role: BayanVoiceRole, voiceName: string | null | undefined): void {
  if (role === 'presenter') return;
  assertMaleOnlyBayanVoice(voiceName);
}

/** @deprecated ElevenLabs no longer serves Card A speech — kept for test/import compatibility. */
export const BAYAN_ELEVENLABS_TIMEOUT_MS = 0;

function resolveGoogleTtsApiKey(): string {
  return (
    process.env.GOOGLE_TTS_API_KEY
    ?? process.env.GOOGLE_API_KEY
    ?? ''
  ).trim();
}

export function bayanModelId(): string {
  return 'google-cloud-tts';
}

/** Legacy Presenter ElevenLabs id — Card A speech is Google-only. */
export function bayanPresenterVoiceId(): string {
  return BAYAN_GOOGLE_VOICES.presenter.en.primary;
}

/** Legacy Narrator ElevenLabs id — Card A speech is Google-only. */
export function bayanNarratorVoiceId(): string {
  return BAYAN_GOOGLE_VOICES.narrator.en.primary;
}

export function bayanVoiceIdForRole(role: BayanVoiceRole, lang: Lang = 'en'): string {
  return BAYAN_GOOGLE_VOICES[role][lang].primary;
}

export function bayanGoogleProfile(role: BayanVoiceRole, lang: Lang): BayanGoogleRoleVoice {
  return BAYAN_GOOGLE_VOICES[role][lang];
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
      // Female voices are allowed only on presenter (chapter heading) clips.
      if (
        parsed.role !== 'presenter'
        && (isFemaleBannedBayanVoice(parsed.voiceId) || isFemaleBannedBayanVoice(parsed.modelId))
      ) {
        return null;
      }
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

function signalWithTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : timeout;
}

export function offlineSynthWav(durationSec = 1.1, hz = 196): BayanVoiceClip {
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

/**
 * Offline beep fixtures require DD_BAYAN_OFFLINE_TTS.
 * An explicit allowOffline flag alone must NEVER bypass the env gate (production safety).
 */
export function bayanOfflineTtsAllowed(explicit?: boolean): boolean {
  void explicit;
  const flag = String(process.env.DD_BAYAN_OFFLINE_TTS || '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

export async function synthesizeStudioArabicMasterClip(input: Parameters<typeof synthesizeStudioArabic>[0]) {
  input.signal?.throwIfAborted();
  if (bayanOfflineTtsAllowed() && !elevenlabsConfigured()) return offlineSynthWav();
  const clip = await synthesizeStudioArabic(input);
  if (!clip.voiceId) throw new Error('Arabic voice identity is missing from the synthesized clip.');
  return {
    provider: 'elevenlabs' as const,
    modelId: clip.modelUsed,
    voiceId: clip.voiceId,
    audioBase64: clip.audioBase64,
    mimeType: clip.mimeType,
  };
}

function voiceAttemptList(profile: BayanGoogleRoleVoice): string[] {
  const names = [profile.primary, profile.fallback].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
  return [...new Set(names)];
}

function isChirpVoice(voiceName: string): boolean {
  return isChirp3HdVoice(voiceName);
}

/** Micro pitch sway across Classic pieces so long Bayans do not sound monotone. */
function piecePitchBias(basePitch: number, pieceIndex: number): number {
  const sway = ((pieceIndex % 3) - 1) * 0.28;
  return Math.max(-4.5, Math.min(1.5, basePitch + sway));
}

/**
 * Google Cloud TTS for one Bayan role — Classic first (exact map),
 * then parenthetical fallback in the same bullet.
 */
async function synthesizeBayanGoogleCloud(input: {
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

  const spoken = prepSpokenBroadcastProsody(
    normalizeTextForTts(input.text, input.lang) || input.text,
  );
  if (!spoken) return null;
  const profile = bayanGoogleProfile(input.role, input.lang);
  assertBayanVoiceForRole(input.role, profile.primary);
  if (profile.fallback) assertBayanVoiceForRole(input.role, profile.fallback);
  const speakRate = input.speakRate;

  const budget =
    input.lang === 'si' && /Standard|Wavenet|Neural/i.test(profile.primary)
      ? GOOGLE_TTS_MAX_INPUT_BYTES
      : input.lang === 'si'
        ? GEMINI_CLOUD_TTS_MAX_INPUT_BYTES
        : GOOGLE_TTS_MAX_INPUT_BYTES;
  // Measure final SSML payload so breath-break expansion stays under the Cloud byte ceiling.
  const pieces = chunkSpeechForGoogleTts(spoken, budget, toGoogleCloudSsml);
  if (!pieces.length) return null;

  for (const voiceName of voiceAttemptList(profile)) {
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    assertBayanVoiceForRole(input.role, voiceName);
    const chirp = isChirpVoice(voiceName);
    try {
      const mp3Parts: Buffer[] = [];
      for (let pieceIndex = 0; pieceIndex < pieces.length; pieceIndex++) {
        const piece = pieces[pieceIndex]!;
        if (input.signal?.aborted) {
          throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
        const audioConfig: Record<string, unknown> = {
          audioEncoding: 'MP3',
          sampleRateHertz: 44100,
        };
        // Chirp3-HD rejects speakingRate/pitch/SSML — plain text only.
        const requestInput = chirp
          ? { text: piece }
          : (() => {
              audioConfig.speakingRate = speakRate;
              audioConfig.pitch = piecePitchBias(profile.pitch, pieceIndex);
              audioConfig.effectsProfileId = ['headphone-class-device'];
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
                languageCode: profile.languageCode,
                name: voiceName,
              },
              audioConfig,
            }),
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
      const stitched = await stitchMp3Parts(mp3Parts, input.signal, '[bayan-tts]');
      if (!stitched || stitched.length < 64) continue;
      const audioBase64 = stitched.toString('base64');
      console.info(
        `[bayan-tts] provider=google role=${input.role} lang=${input.lang} voice=${voiceName} rate=${chirp ? 'default' : speakRate} pitch=${chirp ? 'default' : profile.pitch} pieces=${mp3Parts.length}`,
      );
      return {
        audioBase64,
        mimeType: 'audio/mpeg',
        provider: 'google',
        modelId: voiceName,
        voiceId: voiceName,
        role: input.role,
        lang: input.lang,
        speakRate,
        cached: false,
      };
    } catch (err) {
      // Caller cancel aborts the package; per-voice timeouts try the next voice / rescue.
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

/**
 * Last-resort Gemini AI narrate when Classic Google voices are unavailable
 * (e.g. si-LK Classic catalog missing on a key).
 * Presenter may use a female prebuilt; narrator stays male-only.
 */
async function synthesizeBayanGeminiAiRescue(input: {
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
  // Presenter = cute female heading (Aoede); narrator = male Bayan body (Charon).
  const voiceName = input.role === 'presenter' ? 'Aoede' : 'Charon';
  assertBayanVoiceForRole(input.role, voiceName);
  const profile = bayanGoogleProfile(input.role, input.lang);
  const speakRate = input.speakRate;
  const pieces = chunkSpeechForGoogleTts(
    prepSpokenBroadcastProsody(normalizeTextForTts(input.text, input.lang) || input.text)
      .slice(0, STUDIO_TTS_MAX_CHARS),
    GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  );
  if (!pieces.length) return null;
  const warmth =
    input.role === 'presenter'
      ? 'Warm, clear female chapter-heading presence'
      : 'Male scholarly warmth';
  const style =
    input.lang === 'si'
      ? `Speak a warm, living Sinhala Bayan (Kathā Sinhala) with natural rise and fall — emotional energy, soft emphasis on key words, breath between thoughts. ${warmth}, not a flat lecture. Relative pace ${speakRate}, pitch bias ${profile.pitch}.`
      : input.lang === 'ta'
        ? `Speak a warm, living Tamil Bayan (Pechu Tamizh) with natural rise and fall — emotional energy, soft emphasis on key words, breath between thoughts. ${warmth}, not a flat lecture. Relative pace ${speakRate}, pitch bias ${profile.pitch}.`
        : `Speak a warm, living Islamic Bayan with natural rise and fall — emotional energy, soft emphasis on key words, breath between thoughts. ${warmth}, not a flat lecture. Relative pace ${speakRate}, pitch bias ${profile.pitch}.`;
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
      `[bayan-tts] provider=google model=${modelUsed} role=${input.role} lang=${input.lang} voice=${voiceName} rate=${speakRate} pieces=${wavParts.length} (Classic catalog rescue)`,
    );
    return {
      audioBase64,
      mimeType: 'audio/wav',
      provider: 'google',
      modelId: modelUsed,
      voiceId: voiceName,
      role: input.role,
      lang: input.lang,
      speakRate,
      cached: false,
    };
  } catch (err) {
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    console.warn(
      `[bayan-tts] Gemini AI rescue error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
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
  /**
   * When true, Prosody Director already capped cues — skip re-prep that would
   * re-inject `[clears throat]` on every long segment.
   */
  alreadyDirected?: boolean;
}): Promise<BayanVoiceClip> {
  const lang = toLang(input.lang);
  const role = input.role;
  const profile = bayanGoogleProfile(role, lang);
  const normalized = normalizeTextForTts(input.text, lang) || input.text;
  // Keep allowlisted EL delivery tags for eleven_v4; strip before Google/Gemini.
  // Directed batches already carry capped cues — do not re-run role prep.
  const forEleven = (
    input.alreadyDirected
      ? normalized
      : prepBayanElevenV3Speech(normalized, role)
  ).slice(0, STUDIO_TTS_MAX_CHARS);
  const forGoogle = prepSpokenBroadcastProsody(normalized).slice(0, STUDIO_TTS_MAX_CHARS);
  if (!forEleven && !forGoogle) {
    throw new Error('Bayan text is required for voice synthesis.');
  }
  assertBayanVoiceForRole(role, profile.primary);

  const speakRate =
    typeof input.speakRate === 'number' && Number.isFinite(input.speakRate) && input.speakRate > 0
      ? Math.min(1.2, Math.max(0.7, input.speakRate))
      : profile.rate;
  const elVoiceId = role === 'presenter'
    ? BAYAN_ELEVENLABS_PRESENTER_VOICE_ID
    : BAYAN_ELEVENLABS_NARRATOR_VOICE_ID;
  const googleVoiceKey = `${profile.primary}:${profile.fallback || ''}:${profile.pitch}`;
  // Fingerprint by actual provider slot — never store Google under an ElevenLabs key.
  const elHash = cacheHash([
    'bayan-v12-same-narrator-arabic',
    role,
    lang,
    String(speakRate),
    'elevenlabs',
    `el:${elVoiceId}:${ELEVENLABS_STUDIO_MODEL_ID}`,
    forEleven,
  ]);
  const googleHash = cacheHash([
    'bayan-v12-same-narrator-arabic',
    role,
    lang,
    String(speakRate),
    'google',
    googleVoiceKey,
    forGoogle,
  ]);
  if (elevenlabsConfigured()) {
    const cachedEl = readCache(elHash);
    if (cachedEl?.provider === 'elevenlabs') {
      assertBayanVoiceForRole(role, cachedEl.voiceId);
      return cachedEl;
    }
  } else {
    const cachedGoogle = readCache(googleHash);
    if (cachedGoogle && cachedGoogle.provider !== 'offline-synth') {
      assertBayanVoiceForRole(role, cachedGoogle.voiceId);
      return cachedGoogle;
    }
  }

  // Strict registry-voice ElevenLabs only (same id as Card A live Play) — no alternate EL/tone.
  if (elevenlabsConfigured() && forEleven && !input.signal?.aborted) {
    try {
      const el = await synthesizeRegistryElevenLabsVoice({
        text: forEleven,
        lang,
        voiceId: elVoiceId,
        modelId: ELEVENLABS_STUDIO_MODEL_ID,
        speed: speakRate,
        signal: input.signal,
      });
      if (input.signal?.aborted) {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      if (el?.audioBase64 && el.audioBase64.length > 32) {
        const clip: BayanVoiceClip = {
          audioBase64: el.audioBase64,
          mimeType: el.mimeType || 'audio/mpeg',
          provider: 'elevenlabs',
          modelId: el.modelUsed || ELEVENLABS_STUDIO_MODEL_ID,
          voiceId: el.voiceId || elVoiceId,
          role,
          lang,
          speakRate,
          cached: false,
        };
        writeCache(elHash, clip);
        return clip;
      }
    } catch (err) {
      // Caller cancel only — request timeouts fall through to Google.
      if (input.signal?.aborted) {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      console.warn(
        `[bayan-tts] ElevenLabs failed (${err instanceof Error ? err.message.slice(0, 120) : 'error'}); falling back to Google`,
      );
    }
  }

  const google = await synthesizeBayanGoogleCloud({
    text: forGoogle || forEleven,
    role,
    lang,
    speakRate,
    signal: input.signal,
  });
  if (google) {
    assertBayanVoiceForRole(role, google.voiceId);
    writeCache(googleHash, google);
    return google;
  }

  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }

  const rescue = await synthesizeBayanGeminiAiRescue({
    text: forGoogle || forEleven,
    role,
    lang,
    speakRate,
    signal: input.signal,
  });
  if (rescue) {
    assertBayanVoiceForRole(role, rescue.voiceId);
    if (input.signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    writeCache(googleHash, rescue);
    return rescue;
  }

  if (!bayanOfflineTtsAllowed(input.allowOffline)) {
    throw new Error(
      'Bayan TTS unavailable (ElevenLabs + Google Cloud TTS failed). Set DD_BAYAN_OFFLINE_TTS=1 only for verification fixtures.',
    );
  }

  console.warn(
    `[bayan-tts] provider=offline-synth role=${role} lang=${lang} (ephemeral fixture — not cached)`,
  );
  return {
    ...offlineSynthWav(role === 'presenter' ? 0.9 : 1.25, role === 'presenter' ? 220 : 160),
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
  presenter: string;
  narrator: string;
} {
  if (elevenlabsConfigured()) {
    return {
      primary: 'elevenlabs',
      model: ELEVENLABS_STUDIO_MODEL_ID,
      fallback: 'google',
      presenter: BAYAN_ELEVENLABS_PRESENTER_VOICE_ID,
      narrator: BAYAN_ELEVENLABS_NARRATOR_VOICE_ID,
    };
  }
  const presenter = bayanGoogleProfile('presenter', lang).primary;
  const narrator = bayanGoogleProfile('narrator', lang).primary;
  return {
    primary: 'google',
    model: narrator,
    presenter,
    narrator,
  };
}

/**
 * Runtime gender lock for Card A Bayan body (narrator).
 * Chapter-heading Presenter is intentionally female and is not checked here.
 */
export function assertBayanCastIsMaleOnly(lang: Lang = 'en'): void {
  const profile = bayanGoogleProfile('narrator', lang);
  assertMaleOnlyBayanVoice(profile.primary);
  if (profile.fallback) assertMaleOnlyBayanVoice(profile.fallback);
}
