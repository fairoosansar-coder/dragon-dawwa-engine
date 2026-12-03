/**
 * Comparative Studio multi-voice cast (Second Descent blueprint).
 * Prefer ElevenLabs Multilingual / Flash when configured; Gemini prebuilt names as neural fallback.
 * Consecutive / distinct roles never share the same ElevenLabs voiceId.
 */

import type { Lang } from '../../shared/sources.ts';
import {
  geminiVoiceNameForSpeaker,
  type GeminiPrebuiltVoiceName,
} from '../../shared/geminiVoices.ts';

export type ComparativeStudioRole = 'host' | 'islamic' | 'tradition' | 'comparative';

export interface ComparativeStudioVoice {
  role: ComparativeStudioRole;
  /** ElevenLabs voice UUID — unique per role. */
  elevenLabsVoiceId: string;
  /** Gemini prebuilt fallback name. */
  geminiVoice: GeminiPrebuiltVoiceName;
  label: string;
  style: string;
}

/** Distinct ElevenLabs Multilingual cast (shared across en/ta/si with language-aware TTS). */
const CAST: Record<ComparativeStudioRole, ComparativeStudioVoice> = {
  host: {
    role: 'host',
    elevenLabsVoiceId: 'onwK4e9ZLuTAKqWW03F9', // warm documentary host (Tariq pool)
    geminiVoice: 'Puck',
    label: 'Brother Feroz (Host)',
    style:
      'Warm, grounded, conversational documentary host. Measured pacing, intimate storytelling tone — never rushed, never robotic.',
  },
  islamic: {
    role: 'islamic',
    elevenLabsVoiceId: 'N2lVS1w4EtoT3dr4eOWO', // deep scholarly male (Yusuf pool)
    geminiVoice: 'Fenrir',
    label: 'Islamic Scholar Desk',
    style: 'Deep, authoritative, calm scholarly male voice. Clear Qur’an and Hadith diction.',
  },
  tradition: {
    role: 'tradition',
    elevenLabsVoiceId: 'VR6AewLTigWG4xSOukaG', // contrasting mid male / calm
    geminiVoice: 'Charon',
    label: 'Tradition Desk',
    style: 'Thoughtful, articulate, calm measured voice clearly differentiated from the Islamic desk.',
  },
  comparative: {
    role: 'comparative',
    elevenLabsVoiceId: 'XB0fDUnXU5powFXDhCwa', // Noor — crisp analytical female
    geminiVoice: 'Kore',
    label: 'Comparative Editor',
    style: 'Crisp, analytical, inquisitive voice that stress-tests analogies and guards boundaries.',
  },
};

export function comparativeStudioCast(_lang: Lang = 'en'): Record<ComparativeStudioRole, ComparativeStudioVoice> {
  // Voice IDs stay distinct; language is applied by the TTS model, not by remapping IDs.
  return { ...CAST };
}

export function comparativeStudioRoleForSpeaker(speaker: string): ComparativeStudioRole {
  const s = speaker.toLowerCase();
  if (/comparative editor|common.?seat|common \/ comparative|common researcher/i.test(s)) {
    return 'comparative';
  }
  if (/islamic scholar|\bislam\b.*desk|islam desk/i.test(s)) return 'islamic';
  if (/buddh|christian|hindu|tradition desk|tradition researcher/i.test(s)) return 'tradition';
  if (/host|feroz|brother|anchor|moderator/i.test(s)) return 'host';
  return 'host';
}

export function comparativeStudioVoiceForSpeaker(speaker: string, lang: Lang = 'en'): ComparativeStudioVoice {
  const role = comparativeStudioRoleForSpeaker(speaker);
  const cast = comparativeStudioCast(lang)[role];
  // Keep Gemini name aligned with speaker-label mapping when present.
  const gemini = geminiVoiceNameForSpeaker(speaker);
  return { ...cast, geminiVoice: gemini };
}

/** Assert cast uniqueness for tests / startup. */
export function assertDistinctComparativeVoiceIds(): string[] {
  const ids = Object.values(CAST).map(v => v.elevenLabsVoiceId);
  const unique = new Set(ids);
  if (unique.size !== ids.length) {
    throw new Error('Comparative studio cast has duplicate ElevenLabs voiceIds');
  }
  return ids;
}
