/**
 * Prosodic Performance Director — sanitize excess bracket tags, inject ≤1–2
 * micro-cues per TTS batch at sentence boundaries, and apply beat presets
 * (hook_hype, firm_challenge, warm_wit, deep_empathy, thoughtful_reflection,
 * closing_dua, quran_tarteel). Hard-caps `[clears throat]` to ≤1 in the first
 * 10s of an episode arc and 0 thereafter.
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
  | 'deep_empathy'
  | 'thoughtful_reflection'
  | 'closing_dua'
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
    // No [clears throat] here — hard-capped separately (≤1 in first 10s).
    microCues: ['[thoughtful]', '[earnestly]'],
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
  deep_empathy: {
    id: 'deep_empathy',
    microCues: ['[softly]', '[warmly]'],
    voiceSettings: { stability: 0.6, style: 0.32, speed: 0.95 },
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
  closing_dua: {
    id: 'closing_dua',
    microCues: ['[reverent]', '[softly]'],
    voiceSettings: { stability: 0.68, style: 0.22, speed: 0.9 },
    preSilenceMs: 120,
    postSilenceMs: 280,
    forbidEmotionTags: false,
  },
  quran_tarteel: {
    id: 'quran_tarteel',
    microCues: [],
    voiceSettings: {
      // Dedicated Arabic / tarteel seat — slower, stable, restrained style.
      speed: 0.86,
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
const CLEARS_THROAT_RE = /\[\s*clears\s+throat\s*\]/gi;

/** Episode-wall-clock window where a single clears-throat cue is allowed. */
export const CLEARS_THROAT_WINDOW_SEC = 10;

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
 * Hard-cap `[clears throat]`: ≤1 when episodeElapsedSec ≤ 10, else 0.
 * Keeps the first occurrence inside the window; strips the rest.
 */
export function capClearsThroat(
  text: string,
  opts?: { episodeElapsedSec?: number; allowClearsThroat?: boolean },
): string {
  const elapsed = opts?.episodeElapsedSec;
  // Explicit false always strips. True only allows when still inside the window
  // (or when elapsed is unknown — caller must also track episode one-shot budget).
  if (opts?.allowClearsThroat === false) {
    return text.replace(CLEARS_THROAT_RE, ' ').replace(/\s+/g, ' ').trim();
  }
  const withinWindow =
    typeof elapsed !== 'number' || elapsed <= CLEARS_THROAT_WINDOW_SEC;
  const allow = opts?.allowClearsThroat === true && withinWindow;

  if (!allow) {
    return text.replace(CLEARS_THROAT_RE, ' ').replace(/\s+/g, ' ').trim();
  }

  let kept = 0;
  return text
    .replace(CLEARS_THROAT_RE, () => {
      kept += 1;
      return kept === 1 ? '[clears throat]' : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Keep ≤1–2 micro-cues per batch. Prefer existing authored tags; otherwise
 * inject beat cues at the first 1–2 sentence boundaries.
 */
export function applyMicroCuesToBatch(
  batchText: string,
  beat: ProsodyBeatId,
  opts?: {
    lang?: string;
    langKind?: TtsLangKind;
    episodeElapsedSec?: number;
    allowClearsThroat?: boolean;
  },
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
    // Cap to 1 cue on Arabic — never clears throat on tarteel.
    return capTags(capClearsThroat(text, { allowClearsThroat: false }), 1);
  }

  text = capClearsThroat(text, {
    episodeElapsedSec: opts?.episodeElapsedSec,
    allowClearsThroat: opts?.allowClearsThroat,
  });

  const existing = countDeliveryTags(text);
  if (existing >= 2) return capTags(text, 2);
  if (existing === 1) return text;

  let cues = preset.microCues.filter(c => {
    const label = c.replace(/^\[|\]$/g, '');
    return isElevenAudioDeliveryTag(label);
  });

  // Opening hook only: optionally place a single clears-throat when the caller
  // still has episode budget (allowClearsThroat) and we are inside the window.
  const allowThroat =
    opts?.allowClearsThroat === true
    && (typeof opts?.episodeElapsedSec !== 'number'
      || opts.episodeElapsedSec <= CLEARS_THROAT_WINDOW_SEC);
  if (
    beat === 'hook_hype'
    && allowThroat
    && !CLEARS_THROAT_RE.test(text)
  ) {
    cues = ['[clears throat]', ...cues].slice(0, 2);
  }

  if (!cues.length) return text;

  // Split on sentence end; place up to 2 cues at boundaries.
  const parts = text.split(/(?<=[.!?۔؟।])\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return capClearsThroat(`${cues[0]} ${text}`.replace(/\s+/g, ' ').trim(), {
      episodeElapsedSec: opts?.episodeElapsedSec,
      allowClearsThroat: opts?.allowClearsThroat ?? allowThroat,
    });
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
  return capClearsThroat(capTags(out.join(' ').replace(/\s+/g, ' ').trim(), 2), {
    episodeElapsedSec: opts?.episodeElapsedSec,
    allowClearsThroat: opts?.allowClearsThroat ?? allowThroat,
  });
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
 *
 * Pass `episodeElapsedSec` (speech timeline offset) so clears-throat can be
 * hard-capped to the first 10 seconds of the episode.
 */
export function directProsodyBatch(input: {
  text: string;
  beat?: ProsodyBeatId;
  lang?: string;
  langKind?: TtsLangKind;
  role?: ProsodyDeliveryRole;
  /** When true, strip tags for Google / Chirp. */
  googlePath?: boolean;
  /** Wall-clock offset of this batch in the episode (seconds). */
  episodeElapsedSec?: number;
  /** Force-allow one clears throat even without elapsed (first hook only). */
  allowClearsThroat?: boolean;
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
    episodeElapsedSec: input.episodeElapsedSec,
    allowClearsThroat: input.allowClearsThroat,
  });

  if (input.googlePath) {
    text = prepSpokenBroadcastProsody(text);
  } else {
    const role: ProsodyDeliveryRole = input.role ?? 'narrator';
    // Director already capped cues — prep must not re-flood clears throat.
    text = prepElevenLabsDeliverySpeech(text, role, { skipClearsThroatInject: true });
    text = sanitizeProsodyTags(text, {
      lang: input.lang,
      langKind,
      forbidEmotionTags: preset.forbidEmotionTags,
    });
    text = capClearsThroat(capTags(text, langKind === 'arabic' ? 1 : 2), {
      episodeElapsedSec: input.episodeElapsedSec,
      allowClearsThroat: input.allowClearsThroat,
    });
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
  isClosing?: boolean;
  isEmpathy?: boolean;
  actId?: string | null;
  chapter?: string | null;
}): ProsodyBeatId {
  if (input.isArabic || /[\u0600-\u06FF]{2,}/.test(String(input.text || ''))) {
    return 'quran_tarteel';
  }
  const act = String(input.actId || '').toLowerCase();
  const chapter = String(input.chapter || '').toLowerCase();
  const body = String(input.text || '');
  if (
    input.isClosing
    || act === 'closing'
    || /dua|du'?a|closing|naseehah|sign[- ]?off|ameen|āmīn/i.test(chapter)
    || /\b(ameen|āmīn|oh allah|ya allah|make dua|closing)\b/i.test(body)
  ) {
    return 'closing_dua';
  }
  if (input.isHook) return 'hook_hype';
  if (input.isPushback || (/feroz|host/i.test(String(input.speaker || '')) && input.isPushback)) {
    return 'firm_challenge';
  }
  if (
    input.isEmpathy
    || /amina|zainab|mercy|heart|grief|comfort|empathy|softly/i.test(
      `${input.speaker || ''} ${body}`,
    )
  ) {
    return 'deep_empathy';
  }
  if (/feroz|host/i.test(String(input.speaker || ''))) {
    return 'warm_wit';
  }
  if (/yusuf|layla|imran/i.test(String(input.speaker || ''))) {
    return 'thoughtful_reflection';
  }
  return 'warm_wit';
}
