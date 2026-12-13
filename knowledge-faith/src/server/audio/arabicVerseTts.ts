/**
 * Native Arabic Qur’an / Hadith TTS clips (ar-XA).
 * Deep reverent voice stitched before Tamil / Sinhala / English translation.
 */

import type { BayanVoiceClip } from './bayanVoices.ts';
import { googleTtsConfigured } from './bayanVoices.ts';

const ARABIC_PRIMARY = 'ar-XA-Wavenet-B';
const ARABIC_FALLBACK = 'ar-XA-Standard-B';
/** Align with Prosodic Performance Director `quran_tarteel` speed (0.86). */
const ARABIC_RATE = 0.86;
const ARABIC_PITCH = -2.0;

function resolveGoogleTtsApiKey(): string {
  return (
    process.env.GOOGLE_TTS_API_KEY
    ?? process.env.GOOGLE_API_KEY
    ?? ''
  ).trim();
}

function signalWithTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : timeout;
}

async function synthesizeArabicAttempt(
  text: string,
  voiceName: string,
  signal?: AbortSignal,
): Promise<BayanVoiceClip | null> {
  const apiKey = resolveGoogleTtsApiKey();
  if (!apiKey || apiKey.length < 16 || /^replace|^your_|^xxx/i.test(apiKey)) return null;
  if (signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  const spoken = text.replace(/\s+/g, ' ').trim();
  if (!spoken || !/[\u0600-\u06FF]{2,}/.test(spoken)) return null;

  try {
    const res = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: signalWithTimeout(signal, 35_000),
        body: JSON.stringify({
          input: { text: spoken },
          voice: {
            languageCode: 'ar-XA',
            name: voiceName,
          },
          audioConfig: {
            audioEncoding: 'MP3',
            sampleRateHertz: 44100,
            speakingRate: ARABIC_RATE,
            pitch: ARABIC_PITCH,
          },
        }),
      },
    );
    if (!res.ok) {
      console.warn(
        `[arabic-tts] Google ar-XA HTTP ${res.status} voice=${voiceName}`,
      );
      return null;
    }
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent || json.audioContent.length < 32) return null;
    console.info(
      `[arabic-tts] provider=google lang=ar-XA voice=${voiceName} rate=${ARABIC_RATE} pitch=${ARABIC_PITCH}`,
    );
    return {
      audioBase64: json.audioContent,
      mimeType: 'audio/mpeg',
      provider: 'google',
      modelId: voiceName,
      voiceId: voiceName,
      role: 'narrator',
      lang: 'en', // container lang unused for arabic clip metadata
      speakRate: ARABIC_RATE,
      cached: false,
    };
  } catch (err) {
    // Only the caller's cancel aborts the pool — per-attempt timeouts fall through
    // so ar-XA-Standard-B / narrator rescue can still run.
    if (signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    console.warn(
      `[arabic-tts] Google error (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`,
    );
    return null;
  }
}

/**
 * Synthesize a dedicated Arabic verse / short Hadith clip.
 * Primary: ar-XA-Wavenet-B · Fallback: ar-XA-Standard-B.
 */
export async function synthesizeArabicVerseClip(input: {
  text: string;
  signal?: AbortSignal;
}): Promise<BayanVoiceClip | null> {
  if (!googleTtsConfigured()) return null;
  const primary = await synthesizeArabicAttempt(input.text, ARABIC_PRIMARY, input.signal);
  if (primary) return primary;
  return synthesizeArabicAttempt(input.text, ARABIC_FALLBACK, input.signal);
}

export const ARABIC_TTS_VOICE = {
  primary: ARABIC_PRIMARY,
  fallback: ARABIC_FALLBACK,
  speakingRate: ARABIC_RATE,
  pitch: ARABIC_PITCH,
} as const;
