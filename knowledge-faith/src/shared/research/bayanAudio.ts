/**
 * Agent 07 dual-voice Bayan audio — shared script parsing + movement labels.
 * Headings are spoken by the presenter; narration by the scholar.
 * Cue tags / markdown are never spoken.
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
  /** Clean speakable text — never markdown or cue tags. */
  text: string;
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

/** Strip markdown / studio cue tags so TTS never speaks markup. */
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
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Light broadcast prosody for eleven_v3 (EN/TA) and Google si-LK.
 * Preserves conversational breath pauses (...) and em dashes (—); never injects SSML.
 */
export function prepSpokenBroadcastProsody(raw: string): string {
  let text = cleanSpeakableBayanText(raw);
  if (!text) return '';
  // Normalize spaced hyphens / en-dashes used as asides into em dashes.
  text = text.replace(/\s+[–-]\s+/g, ' — ');
  // Collapse runaway dots into a single breath ellipsis.
  text = text.replace(/\.{4,}/g, '...');
  // Keep ellipsis + dash spacing readable for TTS.
  text = text.replace(/\s*\.\.\.\s*/g, '... ').replace(/\s*—\s*/g, ' — ');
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
  role: BayanVoiceRole,
  lang: Lang = 'en',
): string {
  if (lang === 'ta') {
    return role === 'presenter' ? 'முன்வைப்பாளர்' : 'அறிஞர்';
  }
  if (lang === 'si') {
    return role === 'presenter' ? 'ඉදිරිපත්කරු' : 'විද්වතා';
  }
  return role === 'presenter' ? 'Presenter' : 'Scholar';
}

export function bayanAmbientPillLabel(lang: Lang = 'en'): string {
  if (lang === 'ta') return 'குரல் & டஃப்';
  if (lang === 'si') return 'කටහඬ සහ ඩෆ්';
  return 'Vocal & Duff';
}

/** Parse 4-movement Bayan into dual-voice heading + narration segments. */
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
    const heading = cleanSpeakableBayanText(movement.heading);
    const narration = cleanSpeakableBayanText(movement.narration);
    if (!heading && !narration) continue;
    const chapterLabel = heading || bayanMovementHeading(movement.id, lang);

    if (heading) {
      segments.push({
        id: `bayan:${movement.id}:heading`,
        movementId: movement.id,
        role: 'presenter',
        text: heading,
        speakRate: 1,
        chapterLabel,
      });
    }
    if (narration) {
      segments.push({
        id: `bayan:${movement.id}:narration`,
        movementId: movement.id,
        role: 'narrator',
        text: narration,
        speakRate: 0.92,
        chapterLabel,
      });
    }
  }

  return segments;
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
