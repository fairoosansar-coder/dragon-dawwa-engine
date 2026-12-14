/**
 * Agent 07 Bayan audio — shared script parsing + movement labels.
 * Chapter-heading Presenter (cute female ElevenLabs voice + heading bed/SFX)
 * + deep meditative Narrator (male Shaykh Yusuf). Content remains Shaykh
 * Yusuf’s Bayan — never a Host+Yusuf dual-cast split. Cue tags / markdown
 * are never spoken on-screen.
 */

import type { Lang } from '../sources.ts';
import {
  islamicBayanSectionsComplete,
  type IslamicBayanDiscourse,
} from '../sevenAgentTypes.ts';

export type BayanMovementId = 'opening' | 'anchor' | 'hikmah' | 'naseehah';
export type BayanVoiceRole = 'presenter' | 'narrator';

export interface BayanScriptSegment {
  /** Stable id for mix timing / UI chapter seek (`bayan:opening:heading`). */
  id: string;
  movementId: BayanMovementId;
  role: BayanVoiceRole;
  /**
   * TTS text — markdown/SFX stripped but expressive cues (`[warmly]` etc.) preserved
   * for eleven_v3 delivery conditioning.
   */
  text: string;
  /** On-screen reading text — expressive cues stripped. */
  displayText: string;
  /** ElevenLabs / Google speaking rate hint (narration ≈ 0.92). */
  speakRate: number;
  /** Short UI chapter label. */
  chapterLabel: string;
}

export interface BayanMovementCopy {
  id: BayanMovementId;
  heading: string;
  narration: string;
}

export const BAYAN_BED_PROMPT =
  'Soft meditative Islamic vocal humming drone and gentle slow heart-like frame drum duff pulse, sparse contemplative atmosphere under speech, no melody, no string instruments, no wind instruments, no melodic instruments';

export const BAYAN_HEADING_CHIME_PROMPT =
  'warm soft acoustic meditation chime with gentle wooden resonance and short natural decay, quiet reverent studio tone under a light female chapter-heading bed, subtle airy room tone, no string instruments, no wind instruments, no melodic instruments';

export const BAYAN_MOVEMENT_CHIME_PROMPT =
  'subtle 1.2-second warm acoustic chapter transition chime and gentle studio breath, soft room tone, no string instruments, no wind instruments';

/**
 * Expressive ElevenLabs v3/v4 bracket audio tags — condition delivery, never shown
 * on-screen, and always stripped before Google / Gemini / non-v3/v4 fallbacks.
 * Keep tags in Latin brackets even when vernacular speech is Tamil or Sinhala.
 *
 * Prefer short, sparse cues only when meaning or speaker intention changes.
 * Ordinary sentences may stay untagged. Never use canned gasps/laughter or
 * exaggerated certainty. Human mushaf recitation bypasses these tags entirely.
 */
export const ELEVEN_AUDIO_DELIVERY_TAGS = [
  'warmly',
  'thoughtful',
  'thoughtfully',
  'curious',
  'reverent',
  'earnestly',
  'clears throat',
  'softly',
  'firmly',
  'gently',
  'calmly',
  'sighs',
  'short pause',
  'brief pause',
  'long pause',
] as const;

/** @deprecated Prefer ELEVEN_AUDIO_DELIVERY_TAGS — kept for older imports/tests. */
export const BAYAN_EXPRESSIVE_CUES = ELEVEN_AUDIO_DELIVERY_TAGS;

const ELEVEN_AUDIO_DELIVERY_TAG_ALT = ELEVEN_AUDIO_DELIVERY_TAGS.map(tag =>
  tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'),
).join('|');

/** Matches allowlisted bracket delivery tags (case-insensitive). */
export const ELEVEN_AUDIO_DELIVERY_TAG_RE = new RegExp(
  `\\[(?:${ELEVEN_AUDIO_DELIVERY_TAG_ALT})\\]`,
  'gi',
);

export function normalizeElevenAudioDeliveryTagLabel(label: string): string {
  return String(label || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function isElevenAudioDeliveryTag(label: string): boolean {
  const normalized = normalizeElevenAudioDeliveryTagLabel(label);
  return (ELEVEN_AUDIO_DELIVERY_TAGS as readonly string[]).includes(normalized);
}

/** True for short/brief pause tags (breath + Google SSML mapping). */
export function isElevenPauseDeliveryTag(label: string): boolean {
  const normalized = normalizeElevenAudioDeliveryTagLabel(label);
  return (
    normalized === 'short pause'
    || normalized === 'brief pause'
    || normalized === 'long pause'
  );
}

/** Prompt craft block for Bayan + Roundtable script writers (Agents 01–07 + Host). */
export const EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT = `
EXPRESSIVE ELEVENLABS TTS DELIVERY TAGS (Bayan narration + multi-speaker Podcast — EN/TA/SI):
Embed short Latin bracket audio tags that ElevenLabs v3/v4 understand. Tags condition delivery only; UI captions and quoted source text strip them; Google/non-tag models strip them. Human mushaf/recitation paths never receive performance tags.
Allowed ONLY: [warmly] [thoughtfully] [curious] [reverent] [earnestly] [clears throat] [softly] [firmly] [gently] [calmly] [sighs] [brief pause] [short pause] [long pause] (also accept legacy [thoughtful])
Rules — context-sensitive, sparse:
- Choose a cue ONLY when meaning or speaker intention changes. Ordinary sentences may go untagged.
- Bayan: [warmly] for invitation openings; [thoughtfully] + [brief pause] before a central question; measured/calm cues for evidence; [gently]/[softly] for a hopeful close.
- Podcast: Host/moderator [curious] when genuinely asking; specialists answer the previous point with [thoughtfully]; slow/calm when qualifying uncertain evidence — never canned gasps, laughter, or exaggerated certainty.
- Prefer pause tags over dash punctuation. NEVER write em dashes (—), en dashes (–), or spaced hyphen asides (" - ") in speakable lines (ElevenLabs reads those as “dashhhhh”).
- Before Arabic Qur’an/Hadith handoffs use [reverent] (optional [clears throat]) plus a pause tag — never tag the recorded human mushaf clip itself.
- Keep tags in Latin brackets even when spoken vernacular is Tamil or Sinhala.
- FORBIDDEN in spoken text: [whispering] / whisper* tags, [SFX] [MUSIC] [PAUSE] [CUE] [BED] [CHIME], atmosphere prompts, or any bracket tag outside the allowlist.
`.trim();

const STAGE_DIRECTION_PREFIX_RE =
  /^(?:sfx|music|pause|pauses|pausing|cue|bed|chime|ambience|ambient|crossfade|fade\s+(?:in|out)|intro|outro|sting|whisper|whispers|whispering|whispered)\b/i;

const CUE_COLON_PREFIX_RE =
  /^(?:tone|pace|delivery|voice|sound|audio|stage|direction|emotion|tempo|mood)\s*:/i;

const DELIVERY_PHRASE_RE =
  /^(?:(?:[a-z-]+\s+){0,2}(?:pause|pauses|pausing)|(?:(?:short|brief|long|slight|soft|quiet|dramatic|thoughtful|momentary|reverent)\s+)?(?:beat|silence)|moment\s+of\s+silence|(?:(?:deep|soft|short|quick|sharp|slow|gentle|quiet|heavy)\s+)?(?:breath|sigh|sighs|sighing|gasp|gasps|gasping|laugh|laughs|laughing|chuckle|chuckles|chuckling|giggle|giggles|giggling|cough|coughs|coughing)|takes?\s+a\s+(?:(?:deep|short|slow|quick)\s+)?breath|clears?\s+throat|clearing\s+throat|throat\s+clear|voice\s+(?:drops|breaks|softens|lowers|rises)|(?:lowers?|raises?)\s+voice|chokes?\s+up|slows?\s+down|speeds?\s+up|(?:in\s+a\s+)?(?:[a-z-]+\s+){1,2}(?:tone|voice|pace|delivery|cadence|tempo|manner)|with\s+(?:a\s+)?(?:warmth|reverence|empathy|emphasis|conviction|emotion|awe|wonder|humor|irony|sarcasm|care|tenderness|gravitas|sincerity|humility|curiosity|hesitation|urgency|smile|sigh|chuckle|laugh)|speaking\s+[a-z-]+(?:\s+and\s+[a-z-]+)?)$/i;

const DELIVERY_CUE_WORDS = new Set<string>([
  'warm', 'warmly', 'thoughtful', 'thoughtfully', 'curious', 'curiously',
  'reverent', 'reverently', 'earnest', 'earnestly', 'soft', 'softly', 'softer',
  'firm', 'firmly', 'gentle', 'gently', 'calm', 'calmly', 'quiet', 'quietly', 'quieter',
  'loud', 'loudly', 'louder', 'slow', 'slowly', 'slower', 'fast', 'faster',
  'brisk', 'briskly', 'steady', 'steadily', 'measured', 'measuredly',
  'deliberate', 'deliberately', 'unhurried', 'unhurriedly', 'rushed',
  'solemn', 'solemnly', 'serious', 'seriously', 'somber', 'somberly',
  'grave', 'gravely', 'tender', 'tenderly', 'humble', 'humbly',
  'sincere', 'sincerely', 'respectful', 'respectfully', 'reflective', 'reflectively',
  'meditative', 'meditatively', 'contemplative', 'contemplatively', 'pensive', 'pensively',
  'empathetic', 'empathetically', 'sympathetic', 'sympathetically',
  'compassionate', 'compassionately', 'reassuring', 'reassuringly',
  'encouraging', 'encouragingly', 'hopeful', 'hopefully', 'excited', 'excitedly',
  'enthusiastic', 'enthusiastically', 'cheerful', 'cheerfully', 'bright', 'brightly',
  'happy', 'happily', 'amused', 'amusedly', 'playful', 'playfully',
  'lighthearted', 'lightheartedly', 'lightly', 'wry', 'wryly', 'dry', 'dryly',
  'ironic', 'ironically', 'sarcastic', 'sarcastically', 'skeptical', 'skeptically',
  'concerned', 'worried', 'worriedly', 'anxious', 'anxiously', 'nervous', 'nervously',
  'hesitant', 'hesitantly', 'uncertain', 'uncertainly', 'tentative', 'tentatively',
  'confident', 'confidently', 'assertive', 'assertively', 'emphatic', 'emphatically',
  'urgent', 'urgently', 'intense', 'intensely', 'dramatic', 'dramatically',
  'passionate', 'passionately', 'emotional', 'emotionally', 'moved', 'teary',
  'sad', 'sadly', 'sorrowful', 'sorrowfully', 'melancholy', 'wistful', 'wistfully',
  'weary', 'wearily', 'angry', 'angrily', 'frustrated', 'annoyed',
  'surprised', 'shocked', 'awed', 'intimate', 'intimately',
  'conversational', 'conversationally', 'matter-of-fact', 'deadpan',
  'understated', 'restrained', 'hushed', 'breathy', 'airy', 'crisp',
  'flat', 'neutral', 'energetic', 'energetically', 'upbeat', 'careful', 'carefully',
  'laugh', 'laughs', 'laughing', 'chuckle', 'chuckles', 'chuckling',
  'giggle', 'giggles', 'giggling', 'sigh', 'sighs', 'sighing',
  'gasp', 'gasps', 'gasping', 'snicker', 'snickers', 'snickering',
  'snort', 'snorts', 'snorting', 'cough', 'coughs', 'coughing',
  'inhale', 'inhales', 'inhaling', 'exhale', 'exhales', 'exhaling',
  'breath', 'breathes', 'breathing', 'smile', 'smiles', 'smiling',
  'grin', 'grins', 'grinning', 'nod', 'nods', 'nodding',
  'mumble', 'mumbles', 'mumbling', 'mutter', 'mutters', 'muttering',
  'shout', 'shouts', 'shouting', 'yell', 'yells', 'yelling',
  'cry', 'cries', 'crying', 'sob', 'sobs', 'sobbing',
  'weep', 'weeps', 'weeping', 'groan', 'groans', 'groaning',
  'moan', 'moans', 'moaning', 'hum', 'hums', 'humming',
  'stammer', 'stammers', 'stammering', 'stutter', 'stutters', 'stuttering',
  'hesitate', 'hesitates', 'hesitating', 'scoff', 'scoffs', 'scoffing',
  'yawn', 'yawns', 'yawning', 'sniffle', 'sniffles', 'sniffling', 'sniffs',
]);

const DELIVERY_CUE_CONNECTORS = new Set<string>([
  'and', 'very', 'more', 'slightly', 'then',
]);

/**
 * True for stage / atmosphere directions and non-allowlisted delivery cues
 * (e.g. `[SFX soft bed]`, `[quietly]`, `[laughs]`, `[thoughtful pause]`, `[slow and measured]`),
 * while leaving translator/source insertions (e.g. `[who is]`, `[O Muhammad]`) untouched.
 */
function isDeliveryOrStageCueLabel(label: string): boolean {
  const normalized = normalizeElevenAudioDeliveryTagLabel(label).replace(/[.,;!?]+$/g, '');
  if (!normalized) return false;
  if (STAGE_DIRECTION_PREFIX_RE.test(normalized) || CUE_COLON_PREFIX_RE.test(normalized)) {
    return true;
  }
  if (DELIVERY_PHRASE_RE.test(normalized)) {
    return true;
  }
  const tokens = normalized.split(/[\s,/]+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 5) return false;
  let hasCueWord = false;
  for (const token of tokens) {
    if (DELIVERY_CUE_WORDS.has(token)) {
      hasCueWord = true;
    } else if (!DELIVERY_CUE_CONNECTORS.has(token)) {
      return false;
    }
  }
  return hasCueWord;
}

/** Strip markdown / studio cue tags so on-screen reading never shows markup. */
export function cleanSpeakableBayanText(raw: string): string {
  return stripGoogleProsodyDoneMarker(String(raw || ''))
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|$)/g, '$1$2')
    // Delivery + stage cues only — preserve translator/source brackets like `[who is]`.
    .replace(/\[([^\]]+)\]/g, (full, label: string) =>
      isElevenAudioDeliveryTag(label) || isDeliveryOrStageCueLabel(label) ? ' ' : full,
    )
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clean Bayan/roundtable text for eleven_v3/v4 while keeping allowlisted delivery tags.
 * Strips markdown / SFX tags but preserves `[warmly]` `[thoughtful]` `[clears throat]` etc.
 * Translator/source brackets (e.g. `[who is]`) are preserved — only stage/delivery junk is dropped.
 */
export function cleanBayanTextKeepingExpressiveCues(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, (_, label: string) => {
      const trimmed = String(label || '').trim();
      if (isElevenAudioDeliveryTag(trimmed)) {
        return `[${normalizeElevenAudioDeliveryTagLabel(trimmed)}]`;
      }
      return ` ${trimmed} `;
    })
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|$)/g, '$1$2')
    // Normalize allowlisted tags; keep translator/source brackets; drop stage/delivery leftovers.
    .replace(/\[([^\]]+)\]/g, (full, label: string) => {
      if (isElevenAudioDeliveryTag(label)) {
        return `[${normalizeElevenAudioDeliveryTagLabel(label)}]`;
      }
      if (isDeliveryOrStageCueLabel(label)) {
        return ' ';
      }
      return full;
    })
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type BreathProsodyMode = 'eleven' | 'google';

const SHORT_PAUSE_TAG = '[short pause]';
const LONG_PAUSE_TAG = '[long pause]';
/** Marks Google prosody as already applied — stripped before SSML / display. */
const GOOGLE_PROSODY_DONE = '\u200B\u200B';

/** True when the next speakable token is already a pause tag or ellipsis breath. */
function alreadyHasBreathMarker(after: string): boolean {
  return /^\s*(?:\[(?:short|brief|long)\s+pause\]|\.{2,}|…)/i.test(after);
}

function stripGoogleProsodyDoneMarker(text: string): string {
  return String(text || '').split(GOOGLE_PROSODY_DONE).join('');
}

/**
 * Protect title abbreviations so sentence-break injection does not split them.
 * - Dr./Mr./Mrs./Prof. only when the dot is NOT part of an ellipsis (`Dr...`).
 * - No. only when followed by a digit (`No. 5`), so a sentence-final “No.” still
 *   gets a breath and `No...` ellipsis stays three dots for pause conversion.
 */
const TITLE_ABBREV_DOT = '\uE000';
function shieldTitleAbbreviations(text: string): string {
  return text
    .replace(/\b(?:Dr|Mr|Mrs|Prof)\.(?!\.)/gi, m => `${m.slice(0, -1)}${TITLE_ABBREV_DOT}`)
    .replace(/\bNo\.(?=\s*\d)/gi, m => `${m.slice(0, -1)}${TITLE_ABBREV_DOT}`);
}
function restoreTitleAbbreviations(text: string): string {
  return text.replace(new RegExp(TITLE_ABBREV_DOT, 'g'), '.');
}

/**
 * Strip em/en dashes and spaced hyphen asides (ElevenLabs reads them as “dashhhhh”),
 * then place audible breaths. Eleven path uses allowlisted pause tags; Google path
 * uses ellipses that SSML / Chirp treat as breaks. Safe to re-run: existing pause
 * markers are preserved (google `....` long holds are not collapsed to `...`).
 */
function applyBreathProsody(text: string, mode: BreathProsodyMode = 'eleven'): string {
  let out = shieldTitleAbbreviations(stripGoogleProsodyDoneMarker(text));
  const googleAlreadyDone = mode === 'google' && text.includes(GOOGLE_PROSODY_DONE);
  // Em dash / en dash / spaced hyphen asides → short pause (never leave dash glyphs).
  out = out.replace(/\s*[—–]\s*/g, mode === 'eleven' ? ` ${SHORT_PAUSE_TAG} ` : ' ... ');
  out = out.replace(/\s+-\s+/g, mode === 'eleven' ? ` ${SHORT_PAUSE_TAG} ` : ' ... ');

  if (mode === 'eleven') {
    // Collapse runaway / unicode dots, then prefer pause tags over bare ellipses.
    out = out.replace(/\.{4,}/g, '...');
    out = out.replace(/…+/g, '...');
    out = out.replace(/\s*\.\.\.\s*/g, ` ${SHORT_PAUSE_TAG} `);
    // Liberally breathe between sentences / strong clause breaks.
    // Never treat a `.` inside `...` / `....` as a sentence end (lookaround).
    out = out.replace(/(?<!\.)([.!?؟।])(?!\.)(\s+)(?!\s*$)/g, (full, punct: string, space: string, offset: number, source: string) => {
      const after = source.slice(offset + full.length);
      if (alreadyHasBreathMarker(after)) return `${punct}${space}`;
      // Questions and section-like beats get a longer hold.
      if (punct === '?' || punct === '؟') return `${punct} ${LONG_PAUSE_TAG} `;
      return `${punct} ${SHORT_PAUSE_TAG} `;
    });
    out = out.replace(/([;:])(\s+)(?!\s*$)/g, (full, punct: string, space: string, offset: number, source: string) => {
      const after = source.slice(offset + full.length);
      if (alreadyHasBreathMarker(after)) return `${punct}${space}`;
      return `${punct} ${SHORT_PAUSE_TAG} `;
    });
    // Collapse duplicate pause tags (brief pause ≡ short pause).
    out = out.replace(/(?:\[(?:short|brief) pause\]\s*){2,}/gi, `${SHORT_PAUSE_TAG} `);
    out = out.replace(/(?:\[long pause\]\s*){2,}/gi, `${LONG_PAUSE_TAG} `);
    out = out.replace(/\[(?:short|brief) pause\]\s*\[long pause\]/gi, LONG_PAUSE_TAG);
    out = out.replace(/\[long pause\]\s*\[(?:short|brief) pause\]/gi, LONG_PAUSE_TAG);
  } else {
    // Google: `...` = short break, `....` = long break (see toGoogleCloudSsml).
    // Tokenize ellipsis runs so a short `...` matcher cannot eat inside `....`.
    out = out.replace(/…{2,}/g, '....');
    out = out.replace(/…/g, '...');
    out = out.replace(/\.{4,}/g, '§LONG§');
    out = out.replace(/\.{3}/g, '§SHORT§');
    if (!googleAlreadyDone) {
      // Liberally breathe between sentences — never split ellipsis runs.
      out = out.replace(/(?<!\.)([.!?؟।])(?!\.)(\s+)(?!\s*$)/g, (full, punct: string, space: string, offset: number, source: string) => {
        const after = source.slice(offset + full.length);
        if (/^\s*(?:§(?:LONG|SHORT)§|\[(?:short|brief|long)\s+pause\]|\.{2,}|…)/i.test(after)) {
          return `${punct}${space}`;
        }
        if (punct === '?' || punct === '؟') return `${punct} §LONG§ `;
        return `${punct} §SHORT§ `;
      });
      out = out.replace(/([;:])(\s+)(?!\s*$)/g, (full, punct: string, _space: string, offset: number, source: string) => {
        const after = source.slice(offset + full.length);
        if (/^\s*(?:§(?:LONG|SHORT)§|\[(?:short|brief|long)\s+pause\]|\.{2,}|…)/i.test(after)) {
          return `${punct} `;
        }
        return `${punct} §SHORT§ `;
      });
    }
    // Expand tokens with surrounding spaces — never run a short `...` regex over
    // raw `....` (it can match inside the long hold and leave a stray `.`).
    out = out.replace(/§LONG§/g, ' .... ').replace(/§SHORT§/g, ' ... ');
    out = `${restoreTitleAbbreviations(out).replace(/\s+/g, ' ').trim()}${GOOGLE_PROSODY_DONE}`;
    return out;
  }

  return restoreTitleAbbreviations(out).replace(/\s+/g, ' ').trim();
}

/**
 * Map allowlisted pause tags to Google ellipsis holds before cue-stripping.
 * `[long pause]` → `....` (800ms), `[short pause]` → `...` (450ms).
 */
function mapPauseTagsToGoogleEllipsis(raw: string): string {
  return String(raw || '')
    .replace(/\[long\s+pause\]/gi, ' .... ')
    .replace(/\[(?:short|brief)\s+pause\]/gi, ' ... ');
}

/**
 * Light broadcast prosody for Card B Google Cloud TTS / shared studio prep.
 * Strips expressive cues (Google would speak them literally) and keeps breath pauses.
 * Idempotent: a second call keeps long `....` holds (done-marker survives cleanSpeakable).
 */
export function prepSpokenBroadcastProsody(raw: string): string {
  const alreadyDone = String(raw || '').includes(GOOGLE_PROSODY_DONE);
  // Convert pause tags → ellipsis BEFORE cleanSpeakable strips delivery tags.
  const text = cleanSpeakableBayanText(mapPauseTagsToGoogleEllipsis(raw));
  if (!text) return '';
  // Re-attach the done marker so applyBreathProsody skips sentence re-injection.
  return applyBreathProsody(alreadyDone ? `${text}${GOOGLE_PROSODY_DONE}` : text, 'google');
}

function escapeXmlForSsml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Convert breath-marked plain speech into Google Cloud Classic SSML.
 * Chirp3-HD rejects SSML — callers must keep plain `text` for Chirp voices.
 *
 * Callers (Card A/B Google synth) usually pass text already run through
 * `prepSpokenBroadcastProsody`. This converter must NOT re-inject sentence
 * pauses — a second `applyBreathProsody` pass would collapse `....` long holds
 * and glue dots onto `.` / `?`. Only strip tags + leftover dashes, then map markers.
 */
export function toGoogleCloudSsml(raw: string): string {
  // Pause tags → ellipsis before strip, so authored [short/long pause] survive Google.
  let plain = stripGoogleProsodyDoneMarker(
    cleanSpeakableBayanText(mapPauseTagsToGoogleEllipsis(raw)),
  );
  if (!plain) return '';
  // Safety net — never leave speakable dash glyphs for Classic voices.
  plain = plain.replace(/\s*[—–]\s*/g, ' ... ').replace(/\s+-\s+/g, ' ... ');
  plain = stripGoogleProsodyDoneMarker(plain).replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  let body = escapeXmlForSsml(plain);
  // Long hold first (`....`), then short (`...`) — order matters.
  body = body.replace(/\.\.\.\./g, '<break time="800ms"/>');
  body = body.replace(/\.\.\./g, '<break time="450ms"/>');
  body = body.replace(/\?\s+/g, '?<break time="320ms"/> ');
  body = body.replace(/!\s+/g, '!<break time="220ms"/> ');
  body = body.replace(/\s+/g, ' ').trim();
  return `<speak>${body}</speak>`;
}

/** True when Google Cloud voice cannot take SSML / speakingRate / pitch. */
export function isChirp3HdVoice(voiceName: string | null | undefined): boolean {
  return /Chirp3/i.test(String(voiceName || ''));
}

export type ElevenDeliverySpeechRole = BayanVoiceRole | 'host' | 'scholar';

/**
 * Shared eleven_v3/v4 conditioning for Bayan + Roundtable + agent Listen.
 * Keeps allowlisted tags, injects natural cues when missing (esp. Arabic handoffs),
 * and never leaves tags for Google/UI (callers must strip via prepSpokenBroadcastProsody).
 */
export function prepElevenLabsDeliverySpeech(
  raw: string,
  role: ElevenDeliverySpeechRole = 'narrator',
  opts?: {
    /**
     * When true (Prosody Director path), do not auto-inject `[clears throat]`.
     * Director hard-caps throat cues to ≤1 in the first 10s of an episode.
     */
    skipClearsThroatInject?: boolean;
  },
): string {
  let text = cleanBayanTextKeepingExpressiveCues(raw);
  if (!text) return '';
  text = applyBreathProsody(text, 'eleven');
  const hasArabic = /[\u0600-\u06FF]/.test(text);
  const skipThroat = opts?.skipClearsThroatInject === true;

  // Prefer [reverent] immediately before the first Arabic span when absent.
  if (hasArabic && !/\[reverent\]/i.test(text)) {
    text = text.replace(/([\u0600-\u06FF])/, '[reverent] $1');
  }

  // Arabic ayah/hadith handoffs: optional clears-throat pair (skipped when director owns cues).
  if (!skipThroat && hasArabic && !/\[clears\s+throat\]/i.test(text)) {
    if (/\[reverent\]/i.test(text)) {
      text = text.replace(/\[reverent\]/i, '[reverent] [clears throat]');
    } else {
      text = text.replace(/([\u0600-\u06FF])/, '[clears throat] $1');
    }
  }

  // Sparse defaults: only when intention is clear and no performance cue exists yet.
  // Ordinary statements stay untagged; Prosody Director owns denser cue placement.
  const hasPerformanceTag =
    /\[(?:warmly|thoughtful(?:ly)?|curious|reverent|earnestly|clears\s+throat|softly|firmly|gently|calmly|sighs)\]/i.test(
      text,
    );
  if (!hasPerformanceTag && !skipThroat) {
    const asks = /[?؟]/.test(text);
    const invites = /\b(dear seeker|assalam|peace be|come|invite|welcome)\b/i.test(text);
    const closes = /\b(ameen|āmīn|oh allah|ya allah|make dua|closing|hold that)\b/i.test(text);
    if (role === 'presenter' || role === 'host') {
      if (asks) text = `[curious] ${text}`;
      else if (invites) text = `[warmly] ${text}`;
    } else if (asks) {
      text = `[thoughtfully] ${text}`;
    } else if (closes) {
      text = `[gently] ${text}`;
    } else if (role === 'scholar') {
      // Leave ordinary scholar lines untagged unless director injects.
    }
  }

  // Long vernacular hooks: thoughtful + clears throat — only when director is not owning cues.
  if (
    !skipThroat
    && text.length > 160
    && !/\[clears\s+throat\]/i.test(text)
    && (role === 'narrator' || role === 'host' || role === 'scholar')
    && /[?؟]|uncertain|not invent|without overclaim/i.test(text)
  ) {
    if (/\[thoughtful(?:ly)?\]/i.test(text)) {
      text = text.replace(/\[thoughtful(?:ly)?\]/i, '[thoughtfully] [clears throat]');
    } else if (/^\s*\[[^\]]+\]/.test(text)) {
      text = text.replace(/^(\s*\[[^\]]+\])/, '$1 [clears throat]');
    } else {
      text = `[thoughtfully] [clears throat] ${text}`;
    }
  }

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Card A Bayan eleven_v3/v4 conditioning: pause tags, expressive cues (never dash asides).
 * Cues are injected when missing so delivery stays emotional without showing on-screen.
 * Arabic scripture spans stay intact for native-language Bayan with Arabic reads.
 */
export function prepBayanElevenV3Speech(raw: string, role: BayanVoiceRole = 'narrator'): string {
  return prepElevenLabsDeliverySpeech(raw, role);
}

/**
 * Preserve author/script delivery tags + breath prosody without injecting new
 * leading tags. Used before Arabic/vernacular split so we never create a
 * tag-only vernacular clip ahead of an Arabic Bayan passage.
 */
export function prepBayanSpeechKeepingExistingTags(raw: string): string {
  const text = cleanBayanTextKeepingExpressiveCues(raw);
  if (!text) return '';
  return applyBreathProsody(text, 'eleven');
}

/** True when speech is only allowlisted EL delivery tags (no speakable prose). */
export function isElevenDeliveryTagsOnlySpeech(raw: string): boolean {
  const source = String(raw || '').trim();
  if (!source) return false;
  const stripped = source
    .replace(ELEVEN_AUDIO_DELIVERY_TAG_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  ELEVEN_AUDIO_DELIVERY_TAG_RE.lastIndex = 0;
  return !stripped && ELEVEN_AUDIO_DELIVERY_TAG_RE.test(source);
}

/**
 * After Arabic/vernacular split: fold tag-only vernacular fragments into the
 * next vernacular part (never onto Arabic ar-XA text). Drops orphan tags when
 * no vernacular remains — avoids empty Google TTS jobs that abort the package.
 */
export function coalesceSpeechPartsForSynthesis<
  T extends { kind: 'arabic' | 'vernacular'; text: string },
>(parts: readonly T[]): T[] {
  const out: T[] = [];
  let carry = '';
  for (const part of parts) {
    const text = String(part.text || '').trim();
    if (!text) continue;
    if (part.kind === 'vernacular' && isElevenDeliveryTagsOnlySpeech(text)) {
      carry = `${carry} ${text}`.trim();
      continue;
    }
    if (part.kind === 'vernacular') {
      out.push({ ...part, text: carry ? `${carry} ${text}`.trim() : text });
      carry = '';
      continue;
    }
    // Keep Arabic free of Latin delivery tags for ar-XA.
    out.push({ ...part, text });
  }
  if (carry) {
    for (let i = out.length - 1; i >= 0; i -= 1) {
      if (out[i]!.kind === 'vernacular') {
        out[i] = { ...out[i]!, text: `${carry} ${out[i]!.text}`.trim() };
        return out;
      }
    }
  }
  return out;
}

export function bayanMovementHeading(
  movementId: BayanMovementId,
  lang: Lang = 'en',
): string {
  if (lang === 'ta') {
    switch (movementId) {
      case 'opening':
        return 'திறப்பு அழைப்பும் ஆன்மீகத் தொடக்கமும்';
      case 'anchor':
        return 'குர்ஆன் மற்றும் நபிமொழி நங்கூரம்';
      case 'hikmah':
        return 'நடைமுறை ஃபிக்ஹ் மற்றும் ஹிக்மா';
      case 'naseehah':
        return 'நவீன முன்னோடியும் நஸீஹாவும்';
    }
  }
  if (lang === 'si') {
    switch (movementId) {
      case 'opening':
        return 'ආරම්භක ආයාචනය සහ ආධ්‍යාත්මික ඇමතුම';
      case 'anchor':
        return 'කුර්ආන් සහ නබිවදන් නංගුරම';
      case 'hikmah':
        return 'ප්‍රායෝගික ෆික්හ් සහ හික්මා';
      case 'naseehah':
        return 'නවීන දැක්ම සහ නසීහා';
    }
  }
  switch (movementId) {
    case 'opening':
      return 'Opening Invocation and Spiritual Hook';
    case 'anchor':
      return 'Quranic and Prophetic Anchor';
    case 'hikmah':
      return 'Practical Fiqh and Higher Wisdom';
    case 'naseehah':
      return 'Modern Foresight and Heartfelt Naseehah';
  }
}

export function bayanSpeakerBadge(
  role: BayanVoiceRole = 'narrator',
  lang: Lang = 'en',
): string {
  if (role === 'presenter') {
    if (lang === 'ta') return 'அத்தியாயத் தலைப்பு · பெண் குரல் + SFX';
    if (lang === 'si') return 'පරිච්ඡේද ශීර්ෂය · ස්ත්‍රී හඬ + SFX';
    return 'Chapter heading · Female voice + SFX';
  }
  if (lang === 'ta') return 'ஷெய்க் யூசுப் · தியான பயான்';
  if (lang === 'si') return 'ෂෙයික් යූසුෆ් · භාවනා බයාන්';
  return 'Shaykh Yusuf · Meditative Bayan';
}

export function bayanAmbientPillLabel(lang: Lang = 'en'): string {
  if (lang === 'ta') return 'குரல் & டஃப்';
  if (lang === 'si') return 'කටහඬ සහ ඩෆ්';
  return 'Vocal & Duff';
}

/**
 * Segment speakRate aligned with BAYAN_GOOGLE_VOICES warmer defaults
 * (presenter ~0.96–0.97, narrator ~0.91–0.93). bayanPackage forwards these
 * explicitly — keep them in sync with the Google profile map.
 */
export function bayanSegmentSpeakRate(role: BayanVoiceRole, lang: Lang = 'en'): number {
  if (role === 'presenter') {
    return lang === 'si' ? 0.96 : 0.97;
  }
  if (lang === 'ta') return 0.92;
  if (lang === 'si') return 0.91;
  return 0.93;
}

/**
 * Parse 4-movement Bayan into dual-voice TTS segments:
 * Presenter (female heading + bed/SFX) speaks each chapter heading;
 * Narrator (male Yusuf) speaks the Bayan body.
 * Content remains one scholarly Bayan (never Host+Yusuf dual cast).
 */
export function parseBayanDualVoiceScript(input: {
  lang?: Lang;
  islamicBayan?: IslamicBayanDiscourse | null;
  verdictHeadline?: string;
  executiveSummary?: string;
}): BayanScriptSegment[] {
  const lang = input.lang ?? 'en';
  const movements = collectMovements(input, lang);
  const segments: BayanScriptSegment[] = [];

  for (const movement of movements) {
    const chapterLabel =
      cleanSpeakableBayanText(movement.heading) || bayanMovementHeading(movement.id, lang);
    // Keep EL pause tags on heading speech; Google strip happens at synth time.
    const headingSpeak = prepBayanElevenV3Speech(chapterLabel, 'presenter');
    if (headingSpeak) {
      segments.push({
        id: `bayan:${movement.id}:heading`,
        movementId: movement.id,
        role: 'presenter',
        text: headingSpeak,
        displayText: chapterLabel,
        speakRate: bayanSegmentSpeakRate('presenter', lang),
        chapterLabel,
      });
    }

    // Keep existing tags; inject new ones later at vernacular synth — not before Arabic split.
    const narrationSpeak = prepBayanSpeechKeepingExistingTags(movement.narration);
    const narrationDisplay = cleanSpeakableBayanText(movement.narration);
    if (!narrationSpeak) continue;
    segments.push({
      id: `bayan:${movement.id}:narration`,
      movementId: movement.id,
      role: 'narrator',
      text: narrationSpeak,
      displayText: narrationDisplay || cleanSpeakableBayanText(narrationSpeak),
      speakRate: bayanSegmentSpeakRate('narrator', lang),
      chapterLabel,
    });
  }

  return segments;
}

/** @deprecated Prefer parseBayanDualVoiceScript — female Presenter + male Narrator. */
export function parseBayanSingleVoiceScript(input: {
  lang?: Lang;
  islamicBayan?: IslamicBayanDiscourse | null;
  verdictHeadline?: string;
  executiveSummary?: string;
}): BayanScriptSegment[] {
  return parseBayanDualVoiceScript(input);
}

function collectMovements(
  input: {
    islamicBayan?: IslamicBayanDiscourse | null;
    verdictHeadline?: string;
    executiveSummary?: string;
  },
  lang: Lang,
): BayanMovementCopy[] {
  const bayan = input.islamicBayan;
  if (islamicBayanSectionsComplete(bayan)) {
    return [
      {
        id: 'opening',
        heading: bayanMovementHeading('opening', lang),
        narration: bayan!.openingInvocation,
      },
      {
        id: 'anchor',
        heading: bayanMovementHeading('anchor', lang),
        narration: bayan!.quranicPropheticAnchor,
      },
      {
        id: 'hikmah',
        heading: bayanMovementHeading('hikmah', lang),
        narration: bayan!.fiqhHikmah,
      },
      {
        id: 'naseehah',
        heading: bayanMovementHeading('naseehah', lang),
        narration: bayan!.modernForesightNaseehah,
      },
    ];
  }

  const fallbackNarration = cleanSpeakableBayanText(
    [input.verdictHeadline, input.executiveSummary].filter(Boolean).join('. '),
  );
  return [
    {
      id: 'opening',
      heading: bayanMovementHeading('opening', lang),
      narration:
        fallbackNarration
        || (lang === 'ta'
          ? 'முழு பயானும் இப்போது கிடைக்கவில்லை.'
          : lang === 'si'
            ? 'සම්පූර්ණ බයානය දැන් නොමැත.'
            : 'The full Bayan is not available yet.'),
    },
  ];
}

/** True when text still contains markup / cue labels that must not be spoken. */
export function containsUnspeakableBayanMarkup(text: string): boolean {
  return /\[(?:SFX|MUSIC|PAUSE|CUE)|\*\*|__|```|^#{1,6}\s/m.test(text);
}
