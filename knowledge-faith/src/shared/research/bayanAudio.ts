/**
 * Agent 07 dual-male Bayan audio — shared script parsing + movement labels.
 * Chapter-heading Presenter (male Google voice) + deep meditative Narrator
 * (distinct male Google voice). Content remains Shaykh Yusuf’s Bayan — never
 * a Host+Yusuf dual-cast split. Cue tags / markdown are never spoken on-screen.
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
  'warm soft acoustic meditation chime with gentle wooden resonance and short natural decay, quiet reverent studio tone, no string instruments, no wind instruments, no melodic instruments';

export const BAYAN_MOVEMENT_CHIME_PROMPT =
  'subtle 1.2-second warm acoustic chapter transition chime and gentle studio breath, soft room tone, no string instruments, no wind instruments';

/** Expressive eleven_v3/v4 delivery cues — spoken by Card A TTS, never shown on-screen. */
export const BAYAN_EXPRESSIVE_CUES = [
  'warmly',
  'thoughtful',
  'reverent',
  'earnestly',
] as const;

const BAYAN_EXPRESSIVE_CUE_RE = /\[(?:warmly|thoughtful|reverent|earnestly)\]/gi;

/** Strip markdown / studio cue tags so on-screen reading never shows markup. */
export function cleanSpeakableBayanText(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|$)/g, '$1$2')
    .replace(/\[(?:SFX|MUSIC|PAUSE|CUE|BED|CHIME)[^\]]*\]/gi, ' ')
    .replace(BAYAN_EXPRESSIVE_CUE_RE, ' ')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clean Bayan text for eleven_v3/v4 while keeping expressive delivery cues.
 * Strips markdown / SFX tags but preserves `[warmly]` `[thoughtful]` `[reverent]` `[earnestly]`.
 */
export function cleanBayanTextKeepingExpressiveCues(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, (_, label: string) => {
      const trimmed = String(label || '').trim();
      if (/^(warmly|thoughtful|reverent|earnestly)$/i.test(trimmed)) {
        return `[${trimmed.toLowerCase()}]`;
      }
      return ` ${trimmed} `;
    })
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|$)/g, '$1$2')
    .replace(/\[(?:SFX|MUSIC|PAUSE|CUE|BED|CHIME)[^\]]*\]/gi, ' ')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function applyBreathProsody(text: string): string {
  let out = text;
  // Normalize spaced hyphens / en-dashes used as asides into em dashes.
  out = out.replace(/\s+[–-]\s+/g, ' — ');
  // Collapse runaway dots into a single breath ellipsis.
  out = out.replace(/\.{4,}/g, '...');
  // Keep ellipsis + dash spacing readable for TTS.
  out = out.replace(/\s*\.\.\.\s*/g, '... ').replace(/\s*—\s*/g, ' — ');
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Light broadcast prosody for Card B Google Cloud TTS / shared studio prep.
 * Strips expressive cues (Google would speak them literally) and keeps breath pauses.
 */
export function prepSpokenBroadcastProsody(raw: string): string {
  const text = cleanSpeakableBayanText(raw);
  if (!text) return '';
  return applyBreathProsody(text);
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
 * Ellipses / em dashes become audible breaks; question marks get a short tail pause.
 */
export function toGoogleCloudSsml(raw: string): string {
  const plain = prepSpokenBroadcastProsody(raw);
  if (!plain) return '';
  let body = escapeXmlForSsml(plain);
  body = body.replace(/\.\.\./g, '<break time="450ms"/>');
  body = body.replace(/\s*—\s*/g, ' <break time="280ms"/> ');
  body = body.replace(/\?\s+/g, '?<break time="320ms"/> ');
  body = body.replace(/!\s+/g, '!<break time="220ms"/> ');
  body = body.replace(/\s+/g, ' ').trim();
  return `<speak>${body}</speak>`;
}

/** True when Google Cloud voice cannot take SSML / speakingRate / pitch. */
export function isChirp3HdVoice(voiceName: string | null | undefined): boolean {
  return /Chirp3/i.test(String(voiceName || ''));
}

/**
 * Card A Bayan eleven_v3/v4 conditioning: warm pauses, emphasis dashes, expressive cues.
 * Cues are injected when missing so delivery stays emotional without showing on-screen.
 * Arabic scripture spans stay intact for native-language Bayan with Arabic reads.
 */
export function prepBayanElevenV3Speech(raw: string, role: BayanVoiceRole = 'narrator'): string {
  let text = cleanBayanTextKeepingExpressiveCues(raw);
  if (!text) return '';
  text = applyBreathProsody(text);
  // Prefer a reverent cue when the line carries Arabic scripture; otherwise emotional warmth.
  if (!/\[(?:warmly|thoughtful|reverent|earnestly)\]/i.test(text)) {
    const hasArabic = /[\u0600-\u06FF]/.test(text);
    const cue =
      hasArabic ? '[reverent]' : role === 'presenter' ? '[warmly]' : '[earnestly]';
    text = `${cue} ${text}`;
  }
  return text.replace(/\s+/g, ' ').trim();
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
    if (lang === 'ta') return 'அத்தியாயத் தலைப்பு · ஆண் குரல்';
    if (lang === 'si') return 'පරිච්ඡේද ශීර්ෂය · පුරුෂ හඬ';
    return 'Chapter heading · Male voice';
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
 * Parse 4-movement Bayan into dual-male TTS segments:
 * Presenter speaks each chapter heading; Narrator speaks the Bayan body.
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
    const headingSpeak = prepSpokenBroadcastProsody(chapterLabel);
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

    const narrationSpeak = cleanBayanTextKeepingExpressiveCues(movement.narration);
    const narrationDisplay = cleanSpeakableBayanText(movement.narration);
    if (!narrationSpeak) continue;
    segments.push({
      id: `bayan:${movement.id}:narration`,
      movementId: movement.id,
      role: 'narrator',
      text: narrationSpeak,
      displayText: narrationDisplay || narrationSpeak,
      speakRate: bayanSegmentSpeakRate('narrator', lang),
      chapterLabel,
    });
  }

  return segments;
}

/** @deprecated Prefer parseBayanDualVoiceScript — dual male Presenter + Narrator. */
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
