import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  ELEVENLABS_HADITH_MODELS,
  ELEVENLABS_STUDIO_MODEL_ID,
  HADITH_VOICE_PROFILES,
  resolveHadithVoiceProfile,
  type HadithPlaybackSpeed,
  type HadithSpeechLang,
  type HadithTtsResponse,
  type HadithTtsStatusResponse,
} from '../shared/hadithVoices.ts';
import {
  geminiVoiceNameForSpeaker,
  isGeminiPrebuiltVoiceName,
  type GeminiPrebuiltVoiceName,
} from '../shared/geminiVoices.ts';
import type { Lang } from '../shared/sources.ts';
import { synthesizeRoundtableVoice } from '../engine/server/geminiTtsService.ts';
import { geminiConfigured, narrate } from './gemini.ts';
import { persistRoot } from './persist.ts';
import { createR2Client } from './r2Audio.ts';
import { pcmToWav } from './wav.ts';
import {
  comparativeStudioVoiceForSpeaker,
} from './audio/comparativeStudioVoices.ts';
import { AGENT_REGISTRY, agentRegistryEntryForSpeaker, recognizedStudioCastIdForSpeaker } from '../shared/agentRegistry.ts';
import { ELEVEN_AUDIO_DELIVERY_TAG_RE } from '../shared/research/bayanAudio.ts';
import { detectTtsLangKind } from '../shared/research/ttsBatching.ts';
import {
  directProsodyBatch,
  inferRoundtableBeat,
} from './audio/prosodyDirector.ts';
import {
  prepareWallHadithDialogue,
  splitWallHadithPassages,
  WALL_HADITH_ARABIC_MODEL,
  WALL_HADITH_ARABIC_VOICE,
  WALL_HADITH_NARRATION_REVISION,
  WALL_HADITH_PASSAGE_LIMIT,
} from '../shared/wallHadithNarration.ts';
import { STUDIO_ARABIC_REVISION, type StudioArabicMode } from '../shared/studioArabicNarration.ts';
import { stitchMp3Parts } from './audio/ffmpegTools.ts';
import { UpstreamError } from './http.ts';
import { resolveHumanAyahClip } from './audio/humanAyahAudio.ts';
import { synthesizeArabicVerseClip } from './audio/arabicVerseTts.ts';

const memoryTtsCache = new Map<string, HadithTtsResponse>();

function resolveElevenLabsApiKey(explicit?: string): string {
  return (
    explicit ??
    process.env.ELEVENLABS_API_KEY ??
    process.env.LEVENLABS_API_KEY ??
    process.env.ELEVEN_LABS_API_KEY ??
    ''
  ).trim();
}

export function elevenlabsConfigured(key?: string): boolean {
  const trimmed = resolveElevenLabsApiKey(key);
  return trimmed.length >= 16 && !/^replace|^your_|^xxx/i.test(trimmed);
}

export function getHadithTtsStatus(): HadithTtsStatusResponse {
  const hasEleven = elevenlabsConfigured();
  const hasGemini = geminiConfigured();
  return {
    configured: true,
    elevenlabsConfigured: hasEleven,
    geminiConfigured: hasGemini,
    defaultModel: 'eleven_v4',
    fallbackModels: ['eleven_v3', 'eleven_multilingual_v2'],
    voices: HADITH_VOICE_PROFILES,
    supportedLanguages: ['ar', 'en', 'ta', 'si'],
  };
}

function normalizeHadithSpeechLang(raw: unknown): HadithSpeechLang {
  if (raw === 'ar' || raw === 'arabic') return 'ar';
  if (raw === 'ta' || raw === 'tamil') return 'ta';
  if (raw === 'si' || raw === 'sinhala') return 'si';
  const normalized = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  if (normalized === 'ar' || normalized.startsWith('ar-') || normalized === 'arabic') return 'ar';
  if (normalized === 'ta' || normalized.startsWith('ta-') || normalized === 'tamil') return 'ta';
  if (
    normalized === 'si'
    || normalized.startsWith('si-')
    || normalized === 'sinhala'
    || normalized === 'sin'
  ) {
    return 'si';
  }
  return 'en';
}

function normalizeSpeed(raw: unknown): HadithPlaybackSpeed {
  const num = Number(raw);
  if (num <= 0.9) return 0.85;
  if (num >= 1.1) return 1.15;
  return 1;
}

/** Bracket audio tags shared by ElevenLabs v3/v4 — keep so Bayan expressive cues reach the model. */

/** True when the model accepts Bayan bracket audio tags (eleven_v3 / eleven_v4). */
export function modelPreservesAudioDeliveryTags(modelId?: string | null): boolean {
  const id = String(modelId || ELEVENLABS_STUDIO_MODEL_ID).trim();
  return /eleven_v[34]\b/i.test(id);
}

/**
 * Strip non-speech bracket metadata. When `preserveDeliveryTags` is true (eleven_v3 / eleven_v4),
 * keep supported emotional delivery cues that prepBayanElevenV3Speech injects.
 */
export function cleanHadithTextForSpeech(
  text: string,
  opts?: { preserveDeliveryTags?: boolean },
): string {
  let t = String(text || '');
  const preserved: string[] = [];
  if (opts?.preserveDeliveryTags) {
    t = t.replace(ELEVEN_AUDIO_DELIVERY_TAG_RE, match => {
      const token = `__ELAUDIOTAG${preserved.length}__`;
      preserved.push(match);
      return token;
    });
  }
  t = t
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (preserved.length) {
    t = t.replace(/__ELAUDIOTAG(\d+)__/g, (_, idx) => preserved[Number(idx)] ?? '');
  }
  return t.slice(0, 2800);
}

function computeCacheHash(
  voiceId: string,
  lang: HadithSpeechLang,
  speed: HadithPlaybackSpeed,
  text: string,
  withTimestamps = false,
): string {
  return createHash('sha256')
    .update(`hadith-v4|${voiceId}|${lang}|${speed}|ts=${withTimestamps ? 1 : 0}|${text}`)
    .digest('hex')
    .slice(0, 32);
}

function diskCachePath(hash: string): string {
  const dir = path.join(persistRoot(), 'hadith-tts-cache');
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  return path.join(dir, `${hash}.json`);
}

function readDiskCache(hash: string): HadithTtsResponse | null {
  try {
    const file = diskCachePath(hash);
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as HadithTtsResponse;
    if (parsed && typeof parsed.audioBase64 === 'string' && parsed.audioBase64.length > 32) {
      return { ...parsed, cached: true };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeDiskCache(hash: string, entry: HadithTtsResponse): void {
  try {
    const file = diskCachePath(hash);
    writeFileSync(file, JSON.stringify(entry), 'utf8');
  } catch {
    /* ignore */
  }
}

async function readR2Cache(hash: string): Promise<{ audioBase64: string; mimeType: string } | null> {
  const bucket = process.env.R2_BUCKET ?? '';
  if (!bucket || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) return null;
  try {
    const client = createR2Client();
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: `hadith-tts/${hash}.mp3`,
      }),
    );
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    if (!bytes || bytes.length < 32) return null;
    return {
      audioBase64: Buffer.from(bytes).toString('base64'),
      mimeType: res.ContentType || 'audio/mpeg',
    };
  } catch {
    return null;
  }
}

async function writeR2Cache(hash: string, audioBase64: string, mimeType: string): Promise<void> {
  const bucket = process.env.R2_BUCKET ?? '';
  if (!bucket || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) return;
  try {
    const client = createR2Client();
    const ext = mimeType.includes('wav') ? 'wav' : 'mp3';
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: `hadith-tts/${hash}.${ext}`,
        Body: Buffer.from(audioBase64, 'base64'),
        ContentType: mimeType,
      }),
    );
  } catch {
    /* non-blocking R2 cache write */
  }
}

/**
 * Primary Tier: ElevenLabs v4 API with automatic fallback to eleven_v3 -> eleven_multilingual_v2.
 */
function elevenLabsFetchSignal(outer?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(25_000);
  if (!outer) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([outer, timeout]) : outer;
}

type ElevenLabsSynthResult = {
  audioBase64: string;
  mimeType: string;
  modelUsed: string;
  engine: 'elevenlabs-v4' | 'elevenlabs';
  alignment?: {
    characters: string[];
    character_start_times_seconds: number[];
    character_end_times_seconds: number[];
  } | null;
};

async function synthesizeWithElevenLabs(
  text: string,
  voiceProfileId: string,
  lang: HadithSpeechLang,
  speed: HadithPlaybackSpeed,
  requestedModel?: string,
  apiKey?: string,
  /** Override profile UUID — used for distinct Comparative Studio cast. */
  voiceIdOverride?: string,
  signal?: AbortSignal,
  /** Prefer `/with-timestamps` for Live Teleprompter line sync inside batches. */
  withTimestamps?: boolean,
  /** Prosody director voice_settings overrides (e.g. quran_tarteel). */
  voiceSettingsOverride?: {
    stability?: number;
    style?: number;
    speed?: number;
  },
): Promise<ElevenLabsSynthResult | null> {
  const resolvedKey = resolveElevenLabsApiKey(apiKey);
  if (!elevenlabsConfigured(resolvedKey)) return null;
  if (signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  const profile = resolveHadithVoiceProfile(voiceProfileId);
  const voiceId = (voiceIdOverride || profile.elevenlabsVoiceId).trim();
  // Prefer Multilingual v2 / Flash for comparative multi-voice when override is set.
  const comparativeModels = [
    'eleven_multilingual_v2',
    'eleven_flash_v2_5',
    'eleven_turbo_v2_5',
    'eleven_v4',
    'eleven_v3',
  ];
  const models = voiceIdOverride
    ? (requestedModel
        ? [requestedModel, ...comparativeModels.filter(m => m !== requestedModel)]
        : comparativeModels)
    : requestedModel
      ? [requestedModel, ...ELEVENLABS_HADITH_MODELS.filter(m => m !== requestedModel)]
      : [...ELEVENLABS_HADITH_MODELS];

  const preferTimestamps = withTimestamps === true;

  for (const modelId of models) {
    if (signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    try {
      // Keep Bayan audio tags only for eleven_v3/v4 — strip before multilingual/flash/turbo
      // so fallback models never vocalize "[warmly]" / "[earnestly]".
      const speechText = modelPreservesAudioDeliveryTags(modelId)
        ? text
        : cleanHadithTextForSpeech(text, { preserveDeliveryTags: false });
      if (!speechText) continue;
      const voiceSettings = {
        stability:
          voiceSettingsOverride?.stability
          ?? (lang === 'ar' ? 0.65 : 0.58),
        similarity_boost: 0.82,
        style:
          voiceSettingsOverride?.style
          ?? (lang === 'ar' ? 0.25 : 0.25),
        use_speaker_boost: true,
        speed: voiceSettingsOverride?.speed ?? speed,
      };
      const pathSuffix = preferTimestamps ? '/with-timestamps' : '';
      const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
        voiceId,
      )}${pathSuffix}?output_format=mp3_44100_128`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'xi-api-key': resolvedKey,
          Accept: preferTimestamps ? 'application/json' : 'audio/mpeg',
        },
        signal: elevenLabsFetchSignal(signal),
        body: JSON.stringify({
          text: speechText,
          model_id: modelId,
          language_code: lang,
          voice_settings: voiceSettings,
        }),
      });
      if (!response.ok) {
        // with-timestamps may 404/400 on some models — fall through to plain TTS.
        if (preferTimestamps) {
          const plain = await synthesizeWithElevenLabs(
            text,
            voiceProfileId,
            lang,
            speed,
            modelId,
            resolvedKey,
            voiceIdOverride,
            signal,
            false,
            voiceSettingsOverride,
          );
          if (plain) return plain;
          continue;
        }
        continue;
      }
      if (preferTimestamps) {
        const json = (await response.json()) as {
          audio_base64?: string;
          alignment?: {
            characters?: string[];
            character_start_times_seconds?: number[];
            character_end_times_seconds?: number[];
          };
          normalized_alignment?: {
            characters?: string[];
            character_start_times_seconds?: number[];
            character_end_times_seconds?: number[];
          };
        };
        const b64 = String(json.audio_base64 || '').trim();
        if (b64.length < 64) continue;
        const rawAlign = json.alignment || json.normalized_alignment;
        const alignment =
          rawAlign?.characters?.length
          && rawAlign.character_start_times_seconds?.length
          && rawAlign.character_end_times_seconds?.length
            ? {
                characters: [...rawAlign.characters],
                character_start_times_seconds: [...rawAlign.character_start_times_seconds],
                character_end_times_seconds: [...rawAlign.character_end_times_seconds],
              }
            : null;
        return {
          audioBase64: b64,
          mimeType: 'audio/mpeg',
          modelUsed: modelId,
          engine: modelId === 'eleven_v4' ? 'elevenlabs-v4' : 'elevenlabs',
          alignment,
        };
      }
      const arrayBuf = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length < 64) continue;
      return {
        audioBase64: buffer.toString('base64'),
        mimeType: 'audio/mpeg',
        modelUsed: modelId,
        engine: modelId === 'eleven_v4' ? 'elevenlabs-v4' : 'elevenlabs',
        alignment: null,
      };
    } catch (err) {
      // Only rethrow on caller cancel — request timeouts continue remaining models.
      if (signal?.aborted) {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      continue;
    }
  }
  return null;
}

/** True when speech came from real ElevenLabs (not neural-stream tone / Gemini). */
export function isElevenLabsSpeechEngine(engine: string | null | undefined): boolean {
  return engine === 'elevenlabs' || engine === 'elevenlabs-v4';
}

/**
 * Strict Download-path helper: only the requested registry voice_id via ElevenLabs.
 * Returns null on failure — never Gemini, neural-stream tones, or alternate Hadith profile voices.
 */
export async function synthesizeRegistryElevenLabsVoice(input: {
  text: string;
  lang?: unknown;
  voiceId: string;
  modelId?: string;
  speed?: unknown;
  signal?: AbortSignal;
  voiceSettings?: {
    stability?: number;
    style?: number;
    speed?: number;
  };
}): Promise<{
  audioBase64: string;
  mimeType: string;
  modelUsed: string;
  engine: 'elevenlabs' | 'elevenlabs-v4';
  voiceId: string;
} | null> {
  const voiceId = String(input.voiceId || '').trim();
  if (!voiceId) return null;
  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  const modelId = typeof input.modelId === 'string' ? input.modelId.trim() : '';
  const requestedModel = modelId || ELEVENLABS_STUDIO_MODEL_ID;
  const preserveDeliveryTags = modelPreservesAudioDeliveryTags(requestedModel);
  const cleaned = cleanHadithTextForSpeech(input.text, { preserveDeliveryTags });
  if (!cleaned) return null;
  const lang = normalizeHadithSpeechLang(input.lang);
  const speed = normalizeSpeed(input.speed);
  const result = await synthesizeWithElevenLabs(
    cleaned,
    'yusuf',
    lang,
    speed,
    requestedModel,
    undefined,
    voiceId,
    input.signal,
    false,
    input.voiceSettings,
  );
  if (!result || !isElevenLabsSpeechEngine(result.engine)) return null;
  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  return { ...result, voiceId };
}

/**
 * Secondary Tier: Gemini Multilingual Neural Speech Engine (supports Classical Arabic, English, Tamil, Sinhala).
 */
async function synthesizeWithGeminiFallback(
  text: string,
  voiceProfileId: string,
  lang: HadithSpeechLang,
): Promise<{ audioBase64: string; mimeType: string; modelUsed: string; engine: 'gemini-tts' } | null> {
  if (!geminiConfigured()) return null;
  const profile = resolveHadithVoiceProfile(voiceProfileId);
  const styleDirection =
    lang === 'ar'
      ? `${profile.arabicStyle} Recite in clear Classical Arabic (al-Fusha) with accurate harakat.`
      : profile.translationStyle;
  const targetLang: Lang = lang === 'ta' ? 'ta' : lang === 'si' ? 'si' : 'en';
  try {
    const generated = await narrate(text, profile.geminiVoiceName, styleDirection, targetLang);
    if (generated?.audioBase64) {
      return {
        audioBase64: generated.audioBase64,
        mimeType: generated.mimeType || 'audio/wav',
        modelUsed: generated.model || 'gemini-3.8-flash-tts',
        engine: 'gemini-tts',
      };
    }
  } catch {
    /* fall through to tertiary neural stream */
  }
  return null;
}

function splitSpeechChunks(text: string, maxLen = 175): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxLen);
    } else if (current.length + 1 + word.length <= maxLen) {
      current += ` ${word}`;
    } else {
      chunks.push(current);
      current = word.slice(0, maxLen);
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 12);
}

/**
 * Tertiary Tier: Neural Speech Stream for Arabic (`ar`), English (`en`), Tamil (`ta`), and Sinhala (`si`),
 * with a deterministic synthesized chime WAV fallback if offline.
 */
async function synthesizeWithNeuralStreamFallback(
  text: string,
  lang: HadithSpeechLang,
  requireNarration = false,
): Promise<{ audioBase64: string; mimeType: string; modelUsed: string; engine: 'neural-stream' }> {
  const tl = lang === 'ar' ? 'ar' : lang === 'ta' ? 'ta' : lang === 'si' ? 'si' : 'en';
  const chunks = splitSpeechChunks(text, 175);
  const buffers: Buffer[] = [];
  try {
    for (const chunk of chunks) {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(
        tl,
      )}&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) break;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 64) buffers.push(buf);
    }
  } catch {
    /* offline or blocked */
  }

  if (buffers.length > 0 && (!requireNarration || buffers.length === chunks.length)) {
    return {
      audioBase64: Buffer.concat(buffers).toString('base64'),
      mimeType: 'audio/mpeg',
      modelUsed: `eleven_v4-neural-${tl}`,
      engine: 'neural-stream',
    };
  }

  if (requireNarration) throw new Error('Narration unavailable for this section.');

  // Deterministic clean 1.2s soft harmonic WAV buffer when completely offline (e.g. unit tests)
  const sampleRate = 24000;
  const samples = Math.floor(sampleRate * 1.2);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const envelope = Math.min(1, t / 0.08) * Math.max(0, 1 - t / 1.2);
    const wave =
      Math.sin(2 * Math.PI * 432 * t) * 0.55 +
      Math.sin(2 * Math.PI * 648 * t) * 0.25;
    const sample = Math.max(-32767, Math.min(32767, Math.round(wave * envelope * 9000)));
    pcm.writeInt16LE(sample, i * 2);
  }
  return {
    audioBase64: pcmToWav(pcm, sampleRate).toString('base64'),
    mimeType: 'audio/wav',
    modelUsed: 'eleven_v4-offline-synth',
    engine: 'neural-stream',
  };
}

function resolveSpeakerGeminiVoice(
  speaker?: string,
  voiceName?: string,
): { speaker: string; voice: GeminiPrebuiltVoiceName } | null {
  const label = typeof speaker === 'string' ? speaker.trim().slice(0, 80) : '';
  if (!label) return null;
  const voice = isGeminiPrebuiltVoiceName(voiceName)
    ? voiceName
    : geminiVoiceNameForSpeaker(label);
  return { speaker: label, voice };
}

interface PendingArabicDialogue {
  controller: AbortController;
  work: Promise<HadithTtsResponse>;
  listeners: number;
}
const arabicDialogueInflight = new Map<string, PendingArabicDialogue>();

async function synthesizeWallHadithArabic(raw: string, signal?: AbortSignal): Promise<HadithTtsResponse> {
  if (raw.length > WALL_HADITH_PASSAGE_LIMIT) {
    throw new UpstreamError('Split the Arabic reading into shorter passages.', 400);
  }
  const text = prepareWallHadithDialogue(raw);
  if (!text || detectTtsLangKind(text) !== 'arabic') {
    throw new UpstreamError('An Arabic Hadith passage is required.', 400);
  }

  return synthesizeArabicDialogue(text, {
    revision: WALL_HADITH_NARRATION_REVISION,
    voiceId: WALL_HADITH_ARABIC_VOICE,
    voiceProfile: 'wall-hadith-arabic',
    voiceLabel: 'Faith Wall Arabic narrator',
  }, signal);
}

interface ArabicDialogueVoice {
  revision: string;
  voiceId: string;
  voiceLabel: string;
  voiceProfile: 'wall-hadith-arabic' | 'studio-arabic';
}

async function synthesizeArabicDialogue(
  text: string,
  voice: ArabicDialogueVoice,
  signal?: AbortSignal,
): Promise<HadithTtsResponse> {
  signal?.throwIfAborted();
  const identity = [voice.revision, WALL_HADITH_ARABIC_MODEL, voice.voiceId].join(':');
  const hash = computeCacheHash(identity, 'ar', 1, text);
  const cached = memoryTtsCache.get(hash) ?? readDiskCache(hash);
  if (cached) return { ...cached, cached: true };

  const generate = async (sharedSignal: AbortSignal): Promise<HadithTtsResponse> => {
    let clip = await readR2Cache(hash);
    sharedSignal.throwIfAborted();
    const fromStorage = Boolean(clip);
    if (!clip) {
      const key = resolveElevenLabsApiKey();
      if (!elevenlabsConfigured(key)) throw new UpstreamError('The Arabic narrator is unavailable.', 503);
      const timeout = AbortSignal.timeout(100_000);
      const response = await fetch('https://api.elevenlabs.io/v1/text-to-dialogue?output_format=mp3_44100_128', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'xi-api-key': key, Accept: 'audio/mpeg' },
        signal: AbortSignal.any([sharedSignal, timeout]),
        body: JSON.stringify({
          model_id: WALL_HADITH_ARABIC_MODEL,
          language_code: 'ar',
          inputs: [{ voice_id: voice.voiceId, text }],
        }),
      });
      if (!response.ok) throw new UpstreamError(`The Arabic narrator is unavailable (HTTP ${response.status}).`);
      const contentType = response.headers.get('content-type') || '';
      if (/^(text\/|application\/json)/i.test(contentType)) {
        throw new UpstreamError('The Arabic narrator returned an invalid clip.');
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 64) throw new UpstreamError('The Arabic narrator returned an empty clip.');
      clip = { audioBase64: bytes.toString('base64'), mimeType: 'audio/mpeg' };
    }
    const entry: HadithTtsResponse = {
      ...clip,
      lang: 'ar',
      voiceProfile: voice.voiceProfile,
      voiceLabel: voice.voiceLabel,
      voiceId: voice.voiceId,
      engine: 'elevenlabs-v4',
      modelUsed: WALL_HADITH_ARABIC_MODEL,
      cached: fromStorage,
    };
    if (memoryTtsCache.size >= 150) {
      const oldest = memoryTtsCache.keys().next().value;
      if (oldest) memoryTtsCache.delete(oldest);
    }
    memoryTtsCache.set(hash, entry);
    writeDiskCache(hash, entry);
    if (!fromStorage) void writeR2Cache(hash, entry.audioBase64, entry.mimeType);
    return entry;
  };

  let pending = arabicDialogueInflight.get(hash);
  if (!pending) {
    const controller = new AbortController();
    const work = generate(controller.signal).finally(() => {
      if (arabicDialogueInflight.get(hash)?.controller === controller) arabicDialogueInflight.delete(hash);
    });
    pending = { controller, work, listeners: 0 };
    arabicDialogueInflight.set(hash, pending);
  }
  pending.listeners++;
  let onAbort: (() => void) | undefined;
  try {
    if (!signal) return await pending.work;
    const sharedWork = pending.work;
    return await new Promise<HadithTtsResponse>((resolve, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      sharedWork.then(resolve, reject);
    });
  } finally {
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    // A stop on one player leaves other listeners' shared generation running.
    if (--pending.listeners === 0 && arabicDialogueInflight.get(hash) === pending) {
      arabicDialogueInflight.delete(hash);
      pending.controller.abort();
    }
  }
}

export function studioPodcastArabicVoice(speaker: string) {
  const comparative = comparativeStudioVoiceForSpeaker(speaker);
  if (comparative) return { voiceId: comparative.elevenLabsVoiceId, voiceLabel: comparative.label };
  const id = recognizedStudioCastIdForSpeaker(speaker);
  if (!id) throw new UpstreamError('A recognized Podcast speaker is required for Arabic narration.', 400);
  const seat = AGENT_REGISTRY[id];
  return { voiceId: seat.elevenLabsVoiceId, voiceLabel: seat.name };
}

export async function synthesizeStudioArabic(input: {
  text: string;
  mode: StudioArabicMode;
  speaker?: string;
  signal?: AbortSignal;
}): Promise<HadithTtsResponse & { voiceId: string; studioArabicMode: StudioArabicMode }> {
  const { mode, signal } = input;
  signal?.throwIfAborted();
  if (detectTtsLangKind(input.text) !== 'arabic') throw new UpstreamError('An Arabic passage is required.', 400);
  const cast = mode === 'podcast'
    ? studioPodcastArabicVoice(input.speaker?.trim() ?? '')
    : { voiceId: WALL_HADITH_ARABIC_VOICE, voiceLabel: 'Studio Arabic narrator' };
  const voice: ArabicDialogueVoice = {
    ...cast,
    revision: STUDIO_ARABIC_REVISION,
    voiceProfile: 'studio-arabic',
  };
  // Remove production notes before splitting so a cut cannot leave half a cue
  // in the spoken text. Leave Arabic source brackets and diacritics intact.
  const source = input.text.replace(/\[[A-Za-z][^\]\n]*\]/g, cue =>
    /^\[(?:thoughtful|short pause|calm|informative)\]$/i.test(cue) ? cue : '',
  );
  const passages = splitWallHadithPassages(source);
  const clips: HadithTtsResponse[] = [];
  for (const passage of passages) {
    const text = prepareWallHadithDialogue(passage);
    clips.push(await synthesizeArabicDialogue(text, voice, signal));
  }
  const first = { ...clips[0]!, ...cast, studioArabicMode: mode };
  if (clips.length === 1) return first;
  const parts = clips.map(clip => Buffer.from(clip.audioBase64, 'base64'));
  const mp3 = await stitchMp3Parts(parts, signal, '[studio-arabic]');
  signal?.throwIfAborted();
  if (!mp3?.length) throw new UpstreamError('Could not assemble the complete Arabic passage.');
  return { ...first, audioBase64: mp3.toString('base64'), cached: clips.every(clip => clip.cached) };
}

export async function synthesizeHadithVoice(input: {
  text: string;
  lang?: unknown;
  voiceProfile?: string;
  speed?: unknown;
  modelId?: string;
  /** Roundtable / 7-agent speaker label → distinct Gemini voice (bypasses single Hadith profile). */
  speaker?: string;
  voiceName?: string;
  /** Canonical ElevenLabs voice_id (7-agent registry / Card B studio cast). */
  voiceId?: string;
  /**
   * Legacy Bayan clients pin Arabic to their explicitly supplied narrator.
   * Current studio clients send studioArabicMode for Arabic spans.
   */
  sameNarratorArabic?: boolean;
  wallHadithArabic?: boolean;
  studioArabicMode?: StudioArabicMode;
  /** Keep vernacular beside an Arabic Podcast quote in the very same cast voice. */
  requirePodcastSeatVoice?: boolean;
  requireNarration?: boolean;
  /** Cancel in-flight ElevenLabs / fallback attempts (Download mix abort). */
  signal?: AbortSignal;
  /** Prefer ElevenLabs with-timestamps for teleprompter line sync inside TTS batches. */
  withTimestamps?: boolean;
  /** Prosody director voice_settings (e.g. quran_tarteel) — never blanket-applied by lang. */
  voiceSettings?: {
    stability?: number;
    style?: number;
    speed?: number;
  };
}): Promise<HadithTtsResponse> {
  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  if (input.studioArabicMode) {
    return synthesizeStudioArabic({ text: input.text, mode: input.studioArabicMode, speaker: input.speaker, signal: input.signal });
  }
  if (input.wallHadithArabic === true && normalizeHadithSpeechLang(input.lang) === 'ar') {
    return synthesizeWallHadithArabic(input.text.trim(), input.signal);
  }
  const modelId = typeof input.modelId === 'string' ? input.modelId.trim() : '';
  const preserveDeliveryTags = modelPreservesAudioDeliveryTags(modelId);
  let cleaned = cleanHadithTextForSpeech(input.text, { preserveDeliveryTags });
  if (!cleaned) {
    throw new Error('Hadith text is required for voice synthesis.');
  }
  const profile = resolveHadithVoiceProfile(input.voiceProfile);
  const lang = normalizeHadithSpeechLang(input.lang);
  const speed = normalizeSpeed(input.speed);
  const wantTimestamps = input.withTimestamps === true;

  const strictPodcastSeat = input.requirePodcastSeatVoice
    ? studioPodcastArabicVoice(input.speaker ?? '')
    : null;
  if (strictPodcastSeat && detectTtsLangKind(cleaned) === 'arabic') {
    return synthesizeStudioArabic({ text: input.text, mode: 'podcast', speaker: input.speaker, signal: input.signal });
  }

  // Arabic-majority LBL / batches:
  // - Card A Bayan only (`sameNarratorArabic` + voiceId) → same-identity ElevenLabs
  //   with language_code ar (cadence/pauses only). Never silent voice substitute.
  // - Roundtable / Hadith (voiceId alone is NOT enough) → human mushaf or ar-XA.
  if (detectTtsLangKind(cleaned) === 'arabic') {
    const sameNarratorVoiceId = typeof input.voiceId === 'string' ? input.voiceId.trim() : '';
    const bayanSameNarrator = input.sameNarratorArabic === true && Boolean(sameNarratorVoiceId);
    if (bayanSameNarrator) {
      const effectiveModel = modelId || ELEVENLABS_STUDIO_MODEL_ID;
      // Include model so eleven_v4 vs multilingual_v2 requests never share a cache entry.
      const arabicCacheId =
        `arabic-lbl-v4-bayan-same-narrator:${sameNarratorVoiceId}:${effectiveModel}:${cleaned}`;
      const arabicHash = computeCacheHash(arabicCacheId, 'ar', speed, cleaned, wantTimestamps);
      const arabicMem = memoryTtsCache.get(arabicHash);
      if (arabicMem) return { ...arabicMem, cached: true };
      const arabicDisk = readDiskCache(arabicHash);
      if (arabicDisk) {
        memoryTtsCache.set(arabicHash, arabicDisk);
        return arabicDisk;
      }

      const beat = inferRoundtableBeat({
        speaker: input.speaker,
        text: cleaned,
        isArabic: true,
      });
      const directed = directProsodyBatch({
        text: cleaned,
        beat: beat === 'quran_tarteel' ? beat : 'quran_tarteel',
        lang: 'ar',
        langKind: 'arabic',
        role: 'narrator',
      });
      const speakText = String(directed.text || cleaned).trim() || cleaned;
      const el = await synthesizeRegistryElevenLabsVoice({
        text: speakText,
        // Always ar for Arabic text — never vernacular episode language_code.
        lang: 'ar',
        voiceId: sameNarratorVoiceId,
        modelId: effectiveModel,
        speed,
        signal: input.signal,
        voiceSettings: directed.preset.voiceSettings,
      });
      if (!el?.audioBase64) {
        throw new Error(
          `Arabic same-narrator speech unavailable for voice ${sameNarratorVoiceId}. ` +
            'Refusing human mushaf / ar-XA silent substitute on the Bayan LBL handoff path.',
        );
      }
      const entry: HadithTtsResponse = {
        audioBase64: el.audioBase64,
        mimeType: el.mimeType || 'audio/mpeg',
        voiceProfile: profile.id,
        voiceLabel: `Same narrator · ${sameNarratorVoiceId}`,
        modelUsed: el.modelUsed || effectiveModel,
        engine: 'elevenlabs-same-narrator',
        lang: 'ar',
        cached: false,
        alignment: null,
      };
      memoryTtsCache.set(arabicHash, entry);
      writeDiskCache(arabicHash, entry);
      return entry;
    }

    const arabicCacheId = `arabic-lbl:${cleaned}`;
    const arabicHash = computeCacheHash(arabicCacheId, lang, speed, cleaned, false);
    const arabicMem = memoryTtsCache.get(arabicHash);
    if (arabicMem) return { ...arabicMem, cached: true };
    const arabicDisk = readDiskCache(arabicHash);
    if (arabicDisk) {
      memoryTtsCache.set(arabicHash, arabicDisk);
      return arabicDisk;
    }

    const human = await resolveHumanAyahClip({
      arabicText: cleaned,
      surroundingText: cleaned,
      signal: input.signal,
    });
    if (human?.audioBase64) {
      const entry: HadithTtsResponse = {
        audioBase64: human.audioBase64,
        mimeType: human.mimeType || 'audio/mpeg',
        voiceProfile: profile.id,
        voiceLabel: `${human.match.reciterName} · mushaf`,
        modelUsed: human.modelId || human.match.reciterId,
        engine: 'human-reciter',
        lang,
        cached: false,
        alignment: null,
      };
      memoryTtsCache.set(arabicHash, entry);
      writeDiskCache(arabicHash, entry);
      return entry;
    }

    const arXa = await synthesizeArabicVerseClip({
      text: cleaned,
      signal: input.signal,
    });
    if (arXa?.audioBase64) {
      const entry: HadithTtsResponse = {
        audioBase64: arXa.audioBase64,
        mimeType: arXa.mimeType || 'audio/mpeg',
        voiceProfile: profile.id,
        voiceLabel: `Google ${arXa.voiceId || 'ar-XA'}`,
        modelUsed: arXa.modelId || arXa.voiceId || 'ar-XA',
        engine: 'google-ar-xa',
        lang,
        cached: false,
        alignment: null,
      };
      memoryTtsCache.set(arabicHash, entry);
      writeDiskCache(arabicHash, entry);
      return entry;
    }

    throw new Error(
      'Arabic speech unavailable: no rights-cleared ayah match and ar-XA failed. Seat/Hadith TTS is forbidden for Arabic without an explicit same-narrator voiceId.',
    );
  }

  // Live LBL / teleprompter batches: Prosodic Performance Director (≤1–2 cues).
  let resolvedVoiceSettings = input.voiceSettings;
  if (wantTimestamps && !input.voiceSettings) {
    const langKind = detectTtsLangKind(cleaned);
    const beat = inferRoundtableBeat({
      speaker: input.speaker,
      text: cleaned,
      isArabic: langKind === 'arabic',
      isHost: /feroz|host/i.test(String(input.speaker || '')),
    });
    const directed = directProsodyBatch({
      text: cleaned,
      beat,
      lang,
      langKind,
      role: /feroz|host/i.test(String(input.speaker || '')) ? 'host' : 'narrator',
    });
    cleaned = directed.text;
    resolvedVoiceSettings = directed.preset.voiceSettings;
  }
  const speakerVoice = resolveSpeakerGeminiVoice(input.speaker, input.voiceName);
  const comparativeCast = input.speaker
    ? comparativeStudioVoiceForSpeaker(
        input.speaker,
        lang === 'ta' || lang === 'si' ? lang : 'en',
      )
    : null;
  // Card B / Listen-to-This-Agent: explicit voiceId, or Islamic 7-agent persona → registry.
  const sevenAgentRegistryVoice = strictPodcastSeat?.voiceId ?? (() => {
    const explicit = typeof input.voiceId === 'string' ? input.voiceId.trim() : '';
    if (explicit) return explicit;
    if (!input.speaker || comparativeCast) return '';
    const s = input.speaker.toLowerCase();
    if (
      /layla|kasimi|qasimi|tariq|mansoor|imran|hasani|farhan|rashed|amina|kindi|zainab|mubarak|yusuf|azhari|feroz|agent\s*0[1-7]|\(host\)/i.test(
        s,
      )
    ) {
      return agentRegistryEntryForSpeaker(input.speaker).elevenLabsVoiceId;
    }
    return '';
  })();
  // Include speaker + Gemini fallback voice so tradition desks that share an
  // ElevenLabs ID (Buddhism/Christianity/Hinduism) never replay each other's cache.
  const cacheIdentity = strictPodcastSeat
    ? [STUDIO_ARABIC_REVISION, 'podcast-seat', strictPodcastSeat.voiceId, modelId || ELEVENLABS_STUDIO_MODEL_ID,
       JSON.stringify(resolvedVoiceSettings ?? {})].join(':')
    : sevenAgentRegistryVoice
    ? `7agent:${sevenAgentRegistryVoice}:${input.speaker ?? ''}:${input.modelId || ELEVENLABS_STUDIO_MODEL_ID}`
    : comparativeCast
      ? `cmp:${comparativeCast.role}:${comparativeCast.elevenLabsVoiceId}:${input.speaker ?? ''}:${comparativeCast.geminiVoice}`
      : speakerVoice
        ? `speaker:${speakerVoice.speaker}:${speakerVoice.voice}`
        : profile.id;
  const hash = computeCacheHash(cacheIdentity, lang, speed, cleaned, wantTimestamps);

  // Cache keys already isolate ts=0 vs ts=1. Serve hits even without character
  // alignment — teleprompter falls back to proportional member fractions; skipping
  // would re-bill the provider for the same audio.
  const memHit = memoryTtsCache.get(hash);
  if (memHit && (!input.requireNarration || memHit.modelUsed !== 'eleven_v4-offline-synth')) {
    return { ...memHit, cached: true };
  }

  const diskHit = readDiskCache(hash);
  if (diskHit && (!input.requireNarration || diskHit.modelUsed !== 'eleven_v4-offline-synth')) {
    memoryTtsCache.set(hash, diskHit);
    return diskHit;
  }

  // R2 stores mp3 only (no alignment). Fine for plain TTS; for withTimestamps
  // prefer memory/disk (may carry alignment) and avoid poisoning ts=1 with mp3-only.
  // The legacy object cache holds only bytes, so it cannot attest the model used.
  if (!wantTimestamps && !strictPodcastSeat) {
    const r2Hit = await readR2Cache(hash);
    if (r2Hit) {
      const entry: HadithTtsResponse = {
        audioBase64: r2Hit.audioBase64,
        mimeType: r2Hit.mimeType,
        voiceProfile: profile.id,
        voiceLabel: speakerVoice ? `${speakerVoice.speaker} · ${speakerVoice.voice}` : profile.label,
        modelUsed: speakerVoice ? speakerVoice.voice : 'eleven_v4',
        engine: speakerVoice ? 'gemini-tts' : 'elevenlabs-v4',
        lang,
        cached: true,
      };
      memoryTtsCache.set(hash, entry);
      writeDiskCache(hash, entry);
      return entry;
    }
  }

  // Card B / 7-agent Listen: canonical registry voice_id via eleven_v4 (same as studio-mix).
  if (sevenAgentRegistryVoice) {
    const elevenAgent = await synthesizeWithElevenLabs(
      cleaned,
      profile.id,
      lang,
      speed,
      input.modelId || ELEVENLABS_STUDIO_MODEL_ID,
      undefined,
      sevenAgentRegistryVoice,
      input.signal,
      wantTimestamps,
      resolvedVoiceSettings,
    );
    if (elevenAgent) {
      const entry: HadithTtsResponse = {
        audioBase64: elevenAgent.audioBase64,
        mimeType: elevenAgent.mimeType,
        voiceId: sevenAgentRegistryVoice,
        voiceProfile: profile.id,
        voiceLabel: input.speaker
          ? `${input.speaker} · ${sevenAgentRegistryVoice}`
          : profile.label,
        modelUsed: elevenAgent.modelUsed,
        engine: elevenAgent.engine,
        lang,
        cached: false,
        alignment: elevenAgent.alignment ?? null,
      };
      if (memoryTtsCache.size >= 150) {
        const oldest = memoryTtsCache.keys().next().value;
        if (oldest) memoryTtsCache.delete(oldest);
      }
      memoryTtsCache.set(hash, entry);
      writeDiskCache(hash, entry);
      if (!wantTimestamps && !strictPodcastSeat) void writeR2Cache(hash, entry.audioBase64, entry.mimeType);
      return entry;
    }
  }

  if (strictPodcastSeat) {
    throw new UpstreamError('The selected Podcast voice is unavailable for this passage.');
  }

  // Comparative Studio cast only — never remap seven-agent speakers to host.
  if (comparativeCast) {
    const elevenCast = await synthesizeWithElevenLabs(
      cleaned,
      profile.id,
      lang,
      speed,
      input.modelId || 'eleven_multilingual_v2',
      undefined,
      comparativeCast.elevenLabsVoiceId,
      input.signal,
      wantTimestamps,
      resolvedVoiceSettings,
    );
    if (elevenCast) {
      const entry: HadithTtsResponse = {
        audioBase64: elevenCast.audioBase64,
        mimeType: elevenCast.mimeType,
        voiceProfile: profile.id,
        voiceLabel: `${comparativeCast.label} · ${comparativeCast.role}`,
        modelUsed: elevenCast.modelUsed,
        engine: elevenCast.engine,
        lang,
        cached: false,
        alignment: elevenCast.alignment ?? null,
      };
      if (memoryTtsCache.size >= 150) {
        const oldest = memoryTtsCache.keys().next().value;
        if (oldest) memoryTtsCache.delete(oldest);
      }
      memoryTtsCache.set(hash, entry);
      writeDiskCache(hash, entry);
      if (!wantTimestamps) void writeR2Cache(hash, entry.audioBase64, entry.mimeType);
      return entry;
    }
  }

  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }

  // Gemini / neural never understand bracket audio tags — always strip before fallback.
  const plainSpeech = cleanHadithTextForSpeech(cleaned, { preserveDeliveryTags: false });

  // Speaker-aware Gemini fallback (distinct prebuilt voices when ElevenLabs unavailable).
  if (speakerVoice) {
    const targetLang: Lang = lang === 'ta' ? 'ta' : lang === 'si' ? 'si' : 'en';
    try {
      const generated = await synthesizeRoundtableVoice(
        plainSpeech || cleaned,
        speakerVoice.speaker,
        speakerVoice.voice,
        targetLang,
      );
      if (generated?.audioBase64) {
        const entry: HadithTtsResponse = {
          audioBase64: generated.audioBase64,
          mimeType: generated.mimeType || 'audio/wav',
          voiceProfile: profile.id,
          voiceLabel: `${speakerVoice.speaker} · ${generated.voiceName}`,
          modelUsed: generated.modelUsed || generated.voiceName,
          engine: 'gemini-tts',
          lang,
          cached: false,
        };
        if (memoryTtsCache.size >= 150) {
          const oldest = memoryTtsCache.keys().next().value;
          if (oldest) memoryTtsCache.delete(oldest);
        }
        memoryTtsCache.set(hash, entry);
        writeDiskCache(hash, entry);
        if (!wantTimestamps) void writeR2Cache(hash, entry.audioBase64, entry.mimeType);
        return entry;
      }
    } catch {
      /* fall through to Hadith profile path */
    }
  }

  // 1. Try ElevenLabs v4 -> v3 -> multilingual_v2
  const eleven = await synthesizeWithElevenLabs(
    cleaned,
    profile.id,
    lang,
    speed,
    input.modelId,
    undefined,
    undefined,
    input.signal,
    wantTimestamps,
    resolvedVoiceSettings,
  );
  if (eleven) {
    const entry: HadithTtsResponse = {
      audioBase64: eleven.audioBase64,
      mimeType: eleven.mimeType,
      voiceProfile: profile.id,
      voiceLabel: profile.label,
      modelUsed: eleven.modelUsed,
      engine: eleven.engine,
      lang,
      cached: false,
      alignment: eleven.alignment ?? null,
    };
    if (memoryTtsCache.size >= 150) {
      const oldest = memoryTtsCache.keys().next().value;
      if (oldest) memoryTtsCache.delete(oldest);
    }
    memoryTtsCache.set(hash, entry);
    writeDiskCache(hash, entry);
        if (!wantTimestamps) void writeR2Cache(hash, entry.audioBase64, entry.mimeType);
    return entry;
  }

  // 2. Try Gemini Multilingual Neural TTS
  const gemini = await synthesizeWithGeminiFallback(plainSpeech || cleaned, profile.id, lang);
  if (gemini) {
    const entry: HadithTtsResponse = {
      audioBase64: gemini.audioBase64,
      mimeType: gemini.mimeType,
      voiceProfile: profile.id,
      voiceLabel: profile.label,
      modelUsed: gemini.modelUsed,
      engine: gemini.engine,
      lang,
      cached: false,
    };
    if (memoryTtsCache.size >= 150) {
      const oldest = memoryTtsCache.keys().next().value;
      if (oldest) memoryTtsCache.delete(oldest);
    }
    memoryTtsCache.set(hash, entry);
    writeDiskCache(hash, entry);
        if (!wantTimestamps) void writeR2Cache(hash, entry.audioBase64, entry.mimeType);
    return entry;
  }

  if (input.signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }

  // 3. Neural Speech Stream / Offline Synth fallback
  const fallback = await synthesizeWithNeuralStreamFallback(plainSpeech || cleaned, lang, input.requireNarration);
  const entry: HadithTtsResponse = {
    audioBase64: fallback.audioBase64,
    mimeType: fallback.mimeType,
    voiceProfile: profile.id,
    voiceLabel: profile.label,
    modelUsed: fallback.modelUsed,
    engine: fallback.engine,
    lang,
    cached: false,
  };
  memoryTtsCache.set(hash, entry);
  writeDiskCache(hash, entry);
  return entry;
}
