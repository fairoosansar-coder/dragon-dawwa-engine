/**
 * Prosodic Performance Director — sanitize excess bracket tags, inject ≤1–2
 * micro-cues per TTS batch at sentence boundaries, and apply beat presets
 * (hook_hype, firm_challenge, warm_wit, thoughtful_reflection, quran_tarteel).
 */

import {
  cleanBayanTextKeepingExpressiveCues,
  ELEVEN_AUDIO_DELIVERY_TAGS,
  isElevenAudioDeliveryTag,
  prepElevenLabsDeliverySpeech,
  prepSpokenBroadcastProsody,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import type { TtsLangKind } from '../../shared/research/ttsBatching.ts';

export type ProsodyBeatId =
  | 'hook_hype'
  | 'firm_challenge'
  | 'warm_wit'
  | 'thoughtful_reflection'
  | 'quran_tarteel';

export interface ProsodyBeatPreset {
  id: ProsodyBeatId;
  /** Default micro-cue tags placed at sentence boundaries (max 2 applied). */
  microCues: readonly string[];
  /** ElevenLabs voice_settings overrides (ignored for Google ar-XA). */
  voiceSettings: {
    stability: number;
    style: number;
    speed: number;
  };
  /** Silence pad before the clip (quran_tarteel). */
  preSilenceMs: number;
  /** Silence pad after the clip (quran_tarteel). */
  postSilenceMs: number;
  /** Never inject humor / emotion tags (Arabic tarteel). */
  forbidEmotionTags: boolean;
}

/** Beat presets — Card A Bayan + Card B Roundtable performance direction. */
export const PROSODY_BEAT_PRESETS: Record<ProsodyBeatId, ProsodyBeatPreset> = {
  hook_hype: {
    id: 'hook_hype',
    microCues: ['[thoughtful]', '[clears throat]'],
    voiceSettings: { stability: 0.52, style: 0.4, speed: 1 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  firm_challenge: {
    id: 'firm_challenge',
    microCues: ['[firmly]', '[short pause]'],
    voiceSettings: { stability: 0.58, style: 0.35, speed: 1 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  warm_wit: {
    id: 'warm_wit',
    microCues: ['[warmly]', '[gently]'],
    voiceSettings: { stability: 0.55, style: 0.3, speed: 1 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  thoughtful_reflection: {
    id: 'thoughtful_reflection',
    microCues: ['[thoughtful]', '[softly]'],
    voiceSettings: { stability: 0.62, style: 0.28, speed: 0.96 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  quran_tarteel: {
    id: 'quran_tarteel',
    microCues: [],
    voiceSettings: {
      // Dedicated Arabic / tarteel seat — slower, stable, restrained style.
      speed: 0.87,
      stability: 0.65,
      style: 0.25,
    },
    preSilenceMs: 450,
    postSilenceMs: 650,
    forbidEmotionTags: true,
  },
};

/** Emotion / humor tags stripped from ta/si/ar when excess or unsupported. */
const EMOTION_HUMOR_TAGS = new Set([
  'warmly',
  'sighs',
  'earnestly',
  'gently',
  'softly',
  'calmly',
  'firmly',
  'thoughtful',
  'clears throat',
]);

const ALLOWED_TAG_SET = new Set<string>(ELEVEN_AUDIO_DELIVERY_TAGS as readonly string[]);

const BRACKET_TAG_RE = /\[([^\]]+)\]/g;

export function sanitizeProsodyTags(
  raw: string,
  opts?: {
    lang?: string;
    langKind?: TtsLangKind;
    forbidEmotionTags?: boolean;
  },
): string {
  const lang = String(opts?.lang || '').toLowerCase();
  const isVernacularScript = lang === 'ta' || lang === 'si' || lang === 'ar' || opts?.langKind === 'arabic';
  const forbidEmotion =
    opts?.forbidEmotionTags === true
    || opts?.langKind === 'arabic'
    || lang === 'ar';

  let out = cleanBayanTextKeepingExpressiveCues(raw);
  // Drop unsupported brackets (already mostly handled) + strip emotion on Arabic / when forbidden.
  out = out.replace(BRACKET_TAG_RE, (full, label: string) => {
    const normalized = String(label || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    if (!isElevenAudioDeliveryTag(normalized) || !ALLOWED_TAG_SET.has(normalized)) {
      return ' ';
    }
    if (forbidEmotion && EMOTION_HUMOR_TAGS.has(normalized)) {
      // Keep pause tags only on Arabic / tarteel.
      if (normalized === 'short pause' || normalized === 'long pause' || normalized === 'reverent') {
        return `[${normalized}]`;
      }
      return ' ';
    }
    // ta/si: keep allowlist but we will re-cap density in applyMicroCues.
    if (isVernacularScript && normalized === 'sighs') {
      return ' ';
    }
    return `[${normalized}]`;
  });

  return out.replace(/\s+/g, ' ').trim();
}

function countDeliveryTags(text: string): number {
  const matches = text.match(BRACKET_TAG_RE);
  return matches ? matches.length : 0;
}

/**
 * Keep ≤1–2 micro-cues per batch. Prefer existing authored tags; otherwise
 * inject beat cues at the first 1–2 sentence boundaries.
 */
export function applyMicroCuesToBatch(
  batchText: string,
  beat: ProsodyBeatId,
  opts?: { lang?: string; langKind?: TtsLangKind },
): string {
  const preset = PROSODY_BEAT_PRESETS[beat];
  const langKind = opts?.langKind ?? (opts?.lang === 'ar' ? 'arabic' : 'vernacular');
  let text = sanitizeProsodyTags(batchText, {
    lang: opts?.lang,
    langKind,
    forbidEmotionTags: preset.forbidEmotionTags,
  });

  if (preset.forbidEmotionTags || langKind === 'arabic') {
    // Arabic / tarteel: no humor/emotion injection — optional single [reverent] only.
    if (!/\[reverent\]/i.test(text) && /[\u0600-\u06FF]/.test(text)) {
      text = `[reverent] ${text}`.replace(/\s+/g, ' ').trim();
    }
    // Cap to 1 cue on Arabic.
    return capTags(text, 1);
  }

  const existing = countDeliveryTags(text);
  if (existing >= 2) return capTags(text, 2);
  if (existing === 1) return text;

  const cues = preset.microCues.filter(c => {
    const label = c.replace(/^\[|\]$/g, '');
    return isElevenAudioDeliveryTag(label);
  });
  if (!cues.length) return text;

  // Split on sentence end; place up to 2 cues at boundaries.
  const parts = text.split(/(?<=[.!?۔؟।])\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return `${cues[0]} ${text}`.replace(/\s+/g, ' ').trim();
  }

  const out: string[] = [];
  let placed = 0;
  for (let i = 0; i < parts.length; i++) {
    if (placed < 2 && placed < cues.length && (i === 0 || i === Math.min(1, parts.length - 1))) {
      out.push(`${cues[placed]} ${parts[i]}`);
      placed += 1;
    } else {
      out.push(parts[i]!);
    }
  }
  return capTags(out.join(' ').replace(/\s+/g, ' ').trim(), 2);
}

function capTags(text: string, max: number): string {
  let kept = 0;
  return text
    .replace(BRACKET_TAG_RE, (full, label: string) => {
      const normalized = String(label || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      if (!isElevenAudioDeliveryTag(normalized)) return ' ';
      kept += 1;
      if (kept > max) return ' ';
      return `[${normalized}]`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export type ProsodyDeliveryRole = BayanVoiceRole | 'host' | 'scholar' | 'narrator';

/**
 * Full director pass for one TTS batch: sanitize → optional beat micro-cues →
 * shared ElevenLabs / Google prep.
 */
export function directProsodyBatch(input: {
  text: string;
  beat?: ProsodyBeatId;
  lang?: string;
  langKind?: TtsLangKind;
  role?: ProsodyDeliveryRole;
  /** When true, strip tags for Google / Chirp. */
  googlePath?: boolean;
}): {
  text: string;
  beat: ProsodyBeatId;
  preset: ProsodyBeatPreset;
} {
  const langKind =
    input.langKind
    ?? (input.lang === 'ar' || /[\u0600-\u06FF]{2,}/.test(input.text) ? 'arabic' : 'vernacular');
  const beat: ProsodyBeatId =
    input.beat
    ?? (langKind === 'arabic' ? 'quran_tarteel' : 'thoughtful_reflection');
  const preset = PROSODY_BEAT_PRESETS[beat];

  let text = applyMicroCuesToBatch(input.text, beat, {
    lang: input.lang,
    langKind,
  });

  if (input.googlePath) {
    text = prepSpokenBroadcastProsody(text);
  } else {
    const role: ProsodyDeliveryRole = input.role ?? 'narrator';
    // Avoid re-injecting a flood of role-default tags — director already capped cues.
    text = prepElevenLabsDeliverySpeech(text, role);
    text = sanitizeProsodyTags(text, {
      lang: input.lang,
      langKind,
      forbidEmotionTags: preset.forbidEmotionTags,
    });
    text = capTags(text, langKind === 'arabic' ? 1 : 2);
  }

  return { text, beat, preset };
}

/** Resolve a Card B conversational beat from speaker / arc hints. */
export function inferRoundtableBeat(input: {
  speaker?: string | null;
  text?: string;
  isArabic?: boolean;
  isHost?: boolean;
  isPushback?: boolean;
  isHook?: boolean;
}): ProsodyBeatId {
  if (input.isArabic || /[\u0600-\u06FF]{2,}/.test(String(input.text || ''))) {
    return 'quran_tarteel';
  }
  if (input.isHook) return 'hook_hype';
  if (input.isPushback || /feroz|host/i.test(String(input.speaker || ''))) {
    return input.isPushback ? 'firm_challenge' : 'warm_wit';
  }
  if (/yusuf|amina|zainab/i.test(String(input.speaker || ''))) {
    return 'thoughtful_reflection';
  }
  return 'warm_wit';
}
