/**
 * 4-line rolling TTS batcher — group 3–4 consecutive sentences (same speaker /
 * language) into one synth block. Split on speaker change or enter/exit ar-XA
 * (Qur’an / Hadith Arabic). Live Teleprompter keeps line-level perception via
 * timestamps or proportional character offsets inside each batch.
 */

/** Preferred sentences per TTS block (inclusive range). */
export const TTS_BATCH_MIN_SENTENCES = 3;
export const TTS_BATCH_MAX_SENTENCES = 4;

/** Soft char budget for a joined batch (under `/api/tts/hadith` 3000). */
export const TTS_BATCH_SOFT_MAX_CHARS = 900;

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;

export type TtsLangKind = 'arabic' | 'vernacular';

export interface BatchableSegment {
  text: string;
  speaker?: string | null;
  /** When omitted, inferred from Arabic script density. */
  langKind?: TtsLangKind;
  /** Original caller item index (turn / Bayan segment / paragraph). */
  sourceIndex?: number;
}

export interface SpeechBatch {
  /** Joined speakable text for one TTS request. */
  text: string;
  speaker: string | null;
  langKind: TtsLangKind;
  /** Member sentence texts (teleprompter line highlights). */
  memberTexts: string[];
  /** Original source index per member (parallel to memberTexts). */
  memberSourceIndices: number[];
  /** First original source index in this batch. */
  sourceIndex: number;
  /**
   * Cumulative character-weight fractions [0..1] marking where each member
   * ends inside the batch — used when EL with-timestamps is unavailable.
   */
  proportionalEndFractions: number[];
}

export function detectTtsLangKind(text: string): TtsLangKind {
  const cleaned = String(text || '').replace(/\[[^\]]*\]/g, ' ');
  const letters = cleaned.replace(/[^\p{L}\p{M}]/gu, '');
  if (!letters) return 'vernacular';
  const arabic = (letters.match(/[\u0600-\u06FF]/g) || []).length;
  return arabic / letters.length >= 0.45 ? 'arabic' : 'vernacular';
}

/**
 * Lightweight sentence atoms for server-side batching (mirrors LBL sentence split
 * without pulling the client React TTS controller).
 */
export function splitIntoSentenceAtoms(rawText: string, hardMax = 240): string[] {
  const cleaned = (rawText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean);

  const lines: string[] = [];
  for (const para of paragraphs) {
    const parts = para
      .split(/(?<=[.!?۔؟।;])\s+/)
      .map(s => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (part.length <= hardMax) {
        lines.push(part);
      } else {
        // Soft wrap on whitespace for oversized sentences.
        let rest = part;
        while (rest.length > hardMax) {
          const window = rest.slice(0, hardMax + 1);
          const breakAt = Math.max(window.lastIndexOf(' '), window.lastIndexOf('\u00a0'));
          const cut = breakAt >= Math.floor(hardMax * 0.45) ? breakAt : hardMax;
          lines.push(rest.slice(0, cut).trim());
          rest = rest.slice(cut).trim();
        }
        if (rest) lines.push(rest);
      }
    }
  }
  return lines.filter(Boolean);
}

function normalizeSpeaker(speaker?: string | null): string | null {
  return typeof speaker === 'string' && speaker.trim() ? speaker.trim() : null;
}

function speakableCharWeight(text: string): number {
  // Strip delivery tags so they do not skew teleprompter timing.
  const cleaned = String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Math.max(1, cleaned.length);
}

/**
 * Proportional end-fractions for member lines inside a batch (0 exclusive…1].
 * Prefer ElevenLabs with-timestamps when available; this is the fallback.
 */
export function computeProportionalEndFractions(memberTexts: readonly string[]): number[] {
  if (!memberTexts.length) return [];
  const weights = memberTexts.map(speakableCharWeight);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return weights.map(w => {
    acc += w;
    return Math.min(1, acc / total);
  });
}

/**
 * Map absolute character start/end times onto member-line end fractions.
 * `alignmentChars` / `startSec` / `endSec` come from ElevenLabs with-timestamps.
 */
export function fractionsFromCharacterAlignment(
  batchText: string,
  memberTexts: readonly string[],
  alignment: {
    characters: readonly string[];
    characterStartTimesSeconds: readonly number[];
    characterEndTimesSeconds: readonly number[];
  },
): number[] | null {
  if (!memberTexts.length) return [];
  const chars = alignment.characters;
  const starts = alignment.characterStartTimesSeconds;
  const ends = alignment.characterEndTimesSeconds;
  if (!chars.length || chars.length !== starts.length || chars.length !== ends.length) {
    return null;
  }
  const totalDur = Math.max(
    0.05,
    Number(ends[ends.length - 1]) || Number(starts[starts.length - 1]) || 0,
  );
  if (!(totalDur > 0)) return null;

  // Align against the synthesized (tag-stripped) text — EL fallback models drop tags.
  const plainBatch = String(batchText || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const alignmentPlain = chars.join('').replace(/\s+/g, ' ');
  const matchAgainst = alignmentPlain.length >= Math.floor(plainBatch.length * 0.5)
    ? alignmentPlain
    : plainBatch;
  let cursor = 0;
  const fractions: number[] = [];
  for (let i = 0; i < memberTexts.length; i++) {
    const member = String(memberTexts[i] || '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const needle = member.slice(0, Math.min(48, member.length));
    let endCharIdx = chars.length - 1;
    if (needle) {
      const found = matchAgainst.indexOf(needle, cursor);
      if (found >= 0) {
        const endAt = found + member.length;
        cursor = endAt;
        // Map string index → nearest alignment char index by cumulative printable walk.
        let walk = 0;
        for (let c = 0; c < chars.length; c++) {
          walk += String(chars[c] || '').length;
          if (walk >= endAt) {
            endCharIdx = c;
            break;
          }
        }
      } else {
        // Unreliable match — fall back to proportional timing for the whole batch.
        return computeProportionalEndFractions(memberTexts);
      }
    }
    const t = Number(ends[endCharIdx]) || Number(starts[endCharIdx]) || 0;
    fractions.push(Math.min(1, Math.max(0, t / totalDur)));
  }
  // Ensure strictly non-decreasing and last === 1.
  for (let i = 1; i < fractions.length; i++) {
    if (fractions[i]! < fractions[i - 1]!) fractions[i] = fractions[i - 1]!;
  }
  if (fractions.length) fractions[fractions.length - 1] = 1;
  return fractions;
}

function canAppendToBatch(
  batch: {
    speaker: string | null;
    langKind: TtsLangKind;
    memberTexts: string[];
    memberSourceIndices: number[];
    charLen: number;
  },
  next: {
    speaker: string | null;
    langKind: TtsLangKind;
    text: string;
    sourceIndex: number;
  },
): boolean {
  if (batch.memberTexts.length >= TTS_BATCH_MAX_SENTENCES) return false;
  if (batch.speaker !== next.speaker) return false;
  if (batch.langKind !== next.langKind) return false;
  // When speaker is unnamed (library paragraphs), keep source turns separate so
  // teleprompter / jumpToSource stay paragraph-accurate. Named speakers may
  // continue across adjacent sentence atoms; seekers map via memberSourceIndices.
  if (!batch.speaker) {
    const batchSource = batch.memberSourceIndices[0];
    if (
      typeof batchSource === 'number'
      && Number.isFinite(batchSource)
      && batchSource !== next.sourceIndex
    ) {
      return false;
    }
  }
  // Never merge Arabic with vernacular (enter/exit ar-XA boundary).
  if (batch.langKind === 'arabic' || next.langKind === 'arabic') {
    // Arabic clips stay atomic (one verse / matn span per batch) for ar-XA reverence.
    return false;
  }
  const nextLen = next.text.length;
  if (batch.charLen + 1 + nextLen > TTS_BATCH_SOFT_MAX_CHARS) return false;
  return true;
}

/**
 * Group consecutive sentence segments into 3–4 sentence TTS batches.
 * Splits immediately on speaker change or Arabic↔vernacular enter/exit.
 * Arabic (ar-XA) segments are never merged with neighbors.
 */
export function groupSegmentsIntoBatches(
  segments: readonly BatchableSegment[],
): SpeechBatch[] {
  const atoms: Array<{
    text: string;
    speaker: string | null;
    langKind: TtsLangKind;
    sourceIndex: number;
  }> = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const text = String(seg.text || '').trim();
    if (!text) continue;
    const speaker = normalizeSpeaker(seg.speaker);
    const langKind = seg.langKind ?? detectTtsLangKind(text);
    const sourceIndex =
      typeof seg.sourceIndex === 'number' && Number.isFinite(seg.sourceIndex)
        ? seg.sourceIndex
        : i;
    atoms.push({ text, speaker, langKind, sourceIndex });
  }

  const batches: SpeechBatch[] = [];
  let open: {
    speaker: string | null;
    langKind: TtsLangKind;
    memberTexts: string[];
    memberSourceIndices: number[];
    charLen: number;
  } | null = null;

  const flush = () => {
    if (!open || !open.memberTexts.length) {
      open = null;
      return;
    }
    // Prefer holding until MIN when possible — already flushed by boundary.
    const text = open.memberTexts.join(' ');
    batches.push({
      text,
      speaker: open.speaker,
      langKind: open.langKind,
      memberTexts: [...open.memberTexts],
      memberSourceIndices: [...open.memberSourceIndices],
      sourceIndex: open.memberSourceIndices[0] ?? 0,
      proportionalEndFractions: computeProportionalEndFractions(open.memberTexts),
    });
    open = null;
  };

  for (const atom of atoms) {
    if (!open) {
      open = {
        speaker: atom.speaker,
        langKind: atom.langKind,
        memberTexts: [atom.text],
        memberSourceIndices: [atom.sourceIndex],
        charLen: atom.text.length,
      };
      // Arabic stays single-member.
      if (atom.langKind === 'arabic') flush();
      continue;
    }

    if (
      canAppendToBatch(open, atom)
      && (open.memberTexts.length < TTS_BATCH_MIN_SENTENCES
        || open.memberTexts.length < TTS_BATCH_MAX_SENTENCES)
    ) {
      open.memberTexts.push(atom.text);
      open.memberSourceIndices.push(atom.sourceIndex);
      open.charLen += 1 + atom.text.length;
      if (open.memberTexts.length >= TTS_BATCH_MAX_SENTENCES) flush();
      continue;
    }

    flush();
    open = {
      speaker: atom.speaker,
      langKind: atom.langKind,
      memberTexts: [atom.text],
      memberSourceIndices: [atom.sourceIndex],
      charLen: atom.text.length,
    };
    if (atom.langKind === 'arabic') flush();
  }
  flush();
  return batches;
}

/**
 * Card B / mixer turn-gap schedule (ms).
 * Same-speaker vernacular → 180; speaker handoff → 320; after Qur’an/Hadith Arabic → 500.
 */
export const TURN_GAP_SAME_SPEAKER_MS = 180;
export const TURN_GAP_SPEAKER_CHANGE_MS = 320;
/** Card B conversational gap after Qur’an/Hadith Arabic (ms). */
export const TURN_GAP_AFTER_QURAN_MS = 500;
/** quran_tarteel pre-silence before ar-XA (ms). */
export const TURN_GAP_BEFORE_QURAN_MS = 450;
/** quran_tarteel post-silence after ar-XA (ms) — preferred over 500 when set on the clip. */
export const TURN_GAP_QURAN_TARTEEL_POST_MS = 650;

export function resolveTurnGapMs(input: {
  prevKind?: TtsLangKind | null;
  nextKind?: TtsLangKind | null;
  prevSpeaker?: string | null;
  nextSpeaker?: string | null;
}): number {
  if (input.prevKind === 'arabic') return TURN_GAP_AFTER_QURAN_MS;
  if (input.nextKind === 'arabic') return TURN_GAP_BEFORE_QURAN_MS;
  const a = normalizeSpeaker(input.prevSpeaker);
  const b = normalizeSpeaker(input.nextSpeaker);
  if (a && b && a !== b) return TURN_GAP_SPEAKER_CHANGE_MS;
  if (a !== b) return TURN_GAP_SPEAKER_CHANGE_MS;
  return TURN_GAP_SAME_SPEAKER_MS;
}
