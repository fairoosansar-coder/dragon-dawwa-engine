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
    label: 'Brother Feroz (Comparative Host)',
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

/**
 * True only for Comparative Studio seat labels.
 * Seven-agent personas (Layla, Tariq, Yusuf, …) must NOT match — they keep
 * their own Gemini / Hadith voice path.
 */
export function isRecognizedComparativeStudioSpeaker(speaker: string): boolean {
  const s = speaker.toLowerCase().trim();
  if (!s) return false;
  if (/comparative editor|common.?seat|common \/ comparative|common researcher/i.test(s)) {
    return true;
  }
  if (/islamic scholar|\bislam\b.*desk|islam desk/i.test(s)) return true;
  if (
    /buddhism desk|buddhist|christianity desk|christian desk|hinduism desk|hindu desk|tradition desk|tradition researcher/i.test(
      s,
    )
  ) {
    return true;
  }
  // Host seat — unambiguous comparative labels only. Bare "Brother Feroz (Host)"
  // belongs to Islamic Card B; callers should normalize via normalizeComparativeSpeakerLabel.
  if (/comparative host|brother feroz \(comparative host\)/i.test(s)) return true;
  return false;
}

/** Map legacy comparative host labels onto the unambiguous Comparative Host seat. */
export function normalizeComparativeSpeakerLabel(speaker: string): string {
  const s = (speaker || '').trim();
  if (!s) return s;
  if (/^brother feroz \(host\)$/i.test(s) || /^brother feroz$/i.test(s)) {
    return 'Brother Feroz (Comparative Host)';
  }
  return s;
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

/**
 * Resolve Comparative Studio cast only for recognized comparative speakers.
 * Returns null for seven-agent / Hadith-only labels so they keep Gemini personas.
 */
export function comparativeStudioVoiceForSpeaker(
  speaker: string,
  lang: Lang = 'en',
): ComparativeStudioVoice | null {
  if (!isRecognizedComparativeStudioSpeaker(speaker)) return null;
  const role = comparativeStudioRoleForSpeaker(speaker);
  const cast = comparativeStudioCast(lang)[role];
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
