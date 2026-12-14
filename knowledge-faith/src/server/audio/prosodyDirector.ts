/**
 * Prosodic Performance Director — sanitize excess bracket tags, inject ≤1–2
 * context-sensitive micro-cues per TTS batch when intention changes, and apply
 * beat presets (hook_hype, firm_challenge, warm_wit, deep_empathy,
 * thoughtful_reflection, closing_dua, quran_tarteel). Ordinary sentences may
 * stay untagged. Hard-caps `[clears throat]` to ≤1 in the first 10s of an
 * episode arc and 0 thereafter. Human mushaf / quran_tarteel never gets
 * vernacular performance tags.
 */

import {
  cleanBayanTextKeepingExpressiveCues,
  ELEVEN_AUDIO_DELIVERY_TAGS,
  isElevenAudioDeliveryTag,
  isElevenPauseDeliveryTag,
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
    // Invitation / hook — warm, not theatrical. Throat capped separately.
    microCues: ['[warmly]', '[brief pause]'],
    voiceSettings: { stability: 0.52, style: 0.35, speed: 1 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  firm_challenge: {
    id: 'firm_challenge',
    microCues: ['[firmly]', '[brief pause]'],
    voiceSettings: { stability: 0.58, style: 0.32, speed: 1 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  warm_wit: {
    id: 'warm_wit',
    // Host curiosity / light moderator energy — not canned laughter.
    microCues: ['[curious]', '[warmly]'],
    voiceSettings: { stability: 0.55, style: 0.3, speed: 1 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  deep_empathy: {
    id: 'deep_empathy',
    microCues: ['[softly]', '[gently]'],
    voiceSettings: { stability: 0.6, style: 0.3, speed: 0.95 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  thoughtful_reflection: {
    id: 'thoughtful_reflection',
    // Evidence / specialist response — measured; slow when qualifying uncertainty.
    microCues: ['[thoughtfully]', '[brief pause]'],
    voiceSettings: { stability: 0.62, style: 0.26, speed: 0.94 },
    preSilenceMs: 0,
    postSilenceMs: 0,
    forbidEmotionTags: false,
  },
  closing_dua: {
    id: 'closing_dua',
    microCues: ['[gently]', '[softly]'],
    voiceSettings: { stability: 0.68, style: 0.2, speed: 0.9 },
    preSilenceMs: 120,
    postSilenceMs: 280,
    forbidEmotionTags: false,
  },
  quran_tarteel: {
    id: 'quran_tarteel',
    microCues: [],
    voiceSettings: {
      // Dedicated Arabic / tarteel seat — slower, stable, restrained style.
      // Performance tags are forbidden; human mushaf bypasses this path's cues.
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
  'curious',
  'sighs',
  'earnestly',
  'gently',
  'softly',
  'calmly',
  'firmly',
  'thoughtful',
  'thoughtfully',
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
      if (
        normalized === 'short pause'
        || normalized === 'brief pause'
        || normalized === 'long pause'
        || normalized === 'reverent'
      ) {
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
 * Intention / manner performance cues that should short-circuit further inference
 * when already authored. Excludes pause tags and non-intention garnish
 * (`clears throat`, `reverent`) which must not block warmly/curious/thoughtfully.
 */
function isIntentionPerformanceTag(label: string): boolean {
  if (!isElevenAudioDeliveryTag(label) || isElevenPauseDeliveryTag(label)) return false;
  const normalized = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return normalized !== 'clears throat' && normalized !== 'reverent';
}

function countIntentionPerformanceTags(text: string): number {
  let n = 0;
  String(text || '').replace(BRACKET_TAG_RE, (_full, label: string) => {
    if (isIntentionPerformanceTag(label)) n += 1;
    return _full;
  });
  return n;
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
 * Detect whether this batch's meaning/intention warrants a delivery cue.
 * Ordinary statements return null so they stay untagged.
 */
export function inferIntentionCues(input: {
  text: string;
  beat: ProsodyBeatId;
  role?: ProsodyDeliveryRole;
}): string[] {
  const body = String(input.text || '');
  const plain = body.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return [];

  const asks = /[?؟]/.test(plain);
  const uncertain =
    /\b(uncertain|not (?:entirely )?sure|without overclaim|would not invent|may|might|possibly|qualify|tentative|if the evidence)\b/i.test(
      plain,
    );
  // Lexical only — beat id must not retag every ordinary sentence in hook/close batches.
  const invites =
    /\b(dear seeker|assalam|peace be|welcome|invite|come (?:with|closer)|bismillah)\b/i.test(plain);
  const closes =
    /\b(ameen|āmīn|oh allah|ya allah|make dua|hold that|return to your day|with hope)\b/i.test(
      plain,
    );
  const responds =
    /\b(we begin|as you said|to your (?:point|question)|in response|building on|answering)\b/i.test(
      plain,
    );
  const isHost = input.role === 'host' || input.beat === 'warm_wit';

  const cues: string[] = [];
  if (closes) {
    cues.push('[gently]');
  } else if (asks && isHost) {
    cues.push('[curious]');
  } else if (asks) {
    cues.push('[thoughtfully]', '[brief pause]');
  } else if (uncertain) {
    // Slow/qualify uncertain evidence — calm + brief hold, never exaggerated certainty.
    cues.push('[calmly]', '[brief pause]');
  } else if (responds) {
    cues.push('[thoughtfully]');
  } else if (invites) {
    cues.push('[warmly]');
  } else if (input.beat === 'firm_challenge' && /\b(wait|cannot|must|careful)\b/i.test(plain)) {
    cues.push('[firmly]');
  }
  // else: ordinary sentence → stay untagged
  return cues.filter(c => isElevenAudioDeliveryTag(c.replace(/^\[|\]$/g, ''))).slice(0, 2);
}

/**
 * Keep ≤1–2 micro-cues per batch. Prefer existing authored performance tags;
 * pause tags alone do not block intention inference. Inject cues on the
 * sentence that triggers the intention change (not unconditionally on #0).
 */
export function applyMicroCuesToBatch(
  batchText: string,
  beat: ProsodyBeatId,
  opts?: {
    lang?: string;
    langKind?: TtsLangKind;
    episodeElapsedSec?: number;
    allowClearsThroat?: boolean;
    role?: ProsodyDeliveryRole;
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
    // Human mushaf path strips even this before synth; ar-XA may keep [reverent].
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

  const existingTotal = countDeliveryTags(text);
  const existingIntention = countIntentionPerformanceTags(text);
  // Authored intention/manner cues win — do not duplicate or override them.
  // Pause / clears-throat / reverent alone still allow intention inference.
  // Total allowlisted budget stays ≤2.
  if (existingIntention >= 1 || existingTotal >= 2) {
    return capTags(text, 2);
  }
  const slotsLeft = Math.max(0, 2 - existingTotal);

  const allowThroat =
    opts?.allowClearsThroat === true
    && (typeof opts?.episodeElapsedSec !== 'number'
      || opts.episodeElapsedSec <= CLEARS_THROAT_WINDOW_SEC);

  const parts = text.split(/(?<=[.!?۔؟।])\s+/).filter(Boolean);
  if (!parts.length) return text;

  // Per-sentence intention: place cues on the triggering sentence(s).
  // Single-sentence batches keep every inferred cue (e.g. thoughtfully + brief pause).
  const planned = parts.map(part =>
    inferIntentionCues({ text: part, beat, role: opts?.role }),
  );
  const anyLexical = planned.some(cues => cues.length > 0);
  let remaining = slotsLeft;
  const out: string[] = [];
  let placedAny = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (remaining <= 0) {
      out.push(part);
      continue;
    }
    let partCues = planned[i]!.slice(0, remaining);

    // Beat fallback only when no sentence in the batch has lexical intention —
    // hook → sentence 0; closing → final sentence. Never retag ordinary middles.
    if (
      !anyLexical
      && !partCues.length
      && !placedAny
      && (
        (beat === 'hook_hype' && i === 0)
        || (beat === 'closing_dua' && i === parts.length - 1)
      )
    ) {
      partCues = preset.microCues
        .filter(c => isElevenAudioDeliveryTag(c.replace(/^\[|\]$/g, '')))
        .slice(0, Math.min(1, remaining));
    }

    // Throat is optional garnish — never replace the intention cue when budget is tight.
    if (
      beat === 'hook_hype'
      && allowThroat
      && !CLEARS_THROAT_RE.test(text)
      && partCues.length > 0
      && !placedAny
      && remaining > partCues.length
    ) {
      partCues = ['[clears throat]', ...partCues].slice(0, remaining);
    }

    if (partCues.length) {
      out.push(`${partCues.join(' ')} ${part}`.replace(/\s+/g, ' ').trim());
      remaining -= partCues.length;
      placedAny = true;
    } else {
      out.push(part);
    }
  }

  return capClearsThroat(capTags(out.join(' ').replace(/\s+/g, ' ').trim(), 2), {
    episodeElapsedSec: opts?.episodeElapsedSec,
    allowClearsThroat: opts?.allowClearsThroat ?? allowThroat,
  });
}

/**
 * Cap allowlisted delivery tags to `max`, preferring performance/intention cues
 * over breath pause tags so later intention cues are not dropped after breath prep.
 */
function capTags(text: string, max: number): string {
  type Hit = { normalized: string; isPause: boolean; keep: boolean };
  const hits: Hit[] = [];
  String(text || '').replace(BRACKET_TAG_RE, (_full, label: string) => {
    const normalized = String(label || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    if (!isElevenAudioDeliveryTag(normalized)) return _full;
    hits.push({
      normalized,
      isPause: isElevenPauseDeliveryTag(normalized),
      keep: false,
    });
    return _full;
  });

  let keptPerf = 0;
  for (const hit of hits) {
    if (!hit.isPause && keptPerf < max) {
      hit.keep = true;
      keptPerf += 1;
    }
  }
  let keptPause = 0;
  const pauseRoom = Math.max(0, max - keptPerf);
  // Prefer intention-inferred [brief pause] over breath-inserted [short/long pause].
  for (const hit of hits) {
    if (hit.isPause && hit.normalized === 'brief pause' && keptPause < pauseRoom) {
      hit.keep = true;
      keptPause += 1;
    }
  }
  for (const hit of hits) {
    if (hit.isPause && !hit.keep && keptPause < pauseRoom) {
      hit.keep = true;
      keptPause += 1;
    }
  }

  let idx = 0;
  return text
    .replace(BRACKET_TAG_RE, (_full, label: string) => {
      const normalized = String(label || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      if (!isElevenAudioDeliveryTag(normalized)) return ' ';
      const hit = hits[idx++];
      if (!hit?.keep) return ' ';
      return `[${hit.normalized}]`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export type ProsodyDeliveryRole = BayanVoiceRole | 'host' | 'scholar' | 'narrator';

/**
 * Full director pass for one TTS batch: sanitize → optional intention micro-cues →
 * shared ElevenLabs / Google prep.
 *
 * Pass `episodeElapsedSec` (speech timeline offset) so clears-throat can be
 * hard-capped to the first 10 seconds of the episode.
 * Vernacular performance tags are stripped for Google / non-tag engines.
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
    role: input.role,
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
  // Host asking / curious moderator energy.
  if (
    input.isHost
    || /feroz|host/i.test(String(input.speaker || ''))
  ) {
    return 'warm_wit';
  }
  // Specialists answering prior point or measuring evidence → reflection.
  if (
    /yusuf|layla|imran|tariq|farhan|amina|zainab/i.test(String(input.speaker || ''))
    || /[?؟]/.test(body)
    || /\b(uncertain|would not invent|without overclaim|may|might)\b/i.test(body)
  ) {
    return 'thoughtful_reflection';
  }
  return 'thoughtful_reflection';
}
