/**
 * Guaranteed documentary studio cues for the Islamic 7-Agent Roundtable.
 * Shared so server mix + client atmosphere pill stay aligned.
 */

import type { ComparativeStudioCue } from './comparative.ts';
import type { RoundtableTurn } from '../sevenAgentTypes.ts';

function makeCue(
  id: string,
  type: ComparativeStudioCue['type'],
  prompt: string,
  durationSeconds: number,
  beforeLineId: string | null,
  label: string,
  actId?: ComparativeStudioCue['actId'],
): ComparativeStudioCue {
  return {
    id,
    type,
    prompt,
    durationSeconds,
    beforeLineId,
    label,
    actId,
  };
}

function turnId(turn: RoundtableTurn, index: number): string {
  return turn.id || `rt:${index}`;
}

function firstIndexMatching(
  turns: readonly RoundtableTurn[],
  test: (t: RoundtableTurn) => boolean,
): number {
  const idx = turns.findIndex(test);
  return idx >= 0 ? idx : 0;
}

/** Stamp stable line ids so studio cues can anchor beforeLineId. */
export function withRoundtableLineIds(turns: readonly RoundtableTurn[]): RoundtableTurn[] {
  return turns.map((turn, index) => ({
    ...turn,
    id: turn.id || `rt:${index}`,
  }));
}

/**
 * Always emit intro chime + vocal/duff bed, chapter transition chimes, scene foley,
 * and outro swell — never leave a 7-agent episode without atmosphere metadata.
 */
export function buildGuaranteedSevenAgentStudioCues(
  turns: readonly RoundtableTurn[],
  existing?: readonly ComparativeStudioCue[] | null,
): ComparativeStudioCue[] {
  const out = [...(existing ?? [])];
  const has = (needle: string) => out.some(c => c.id.includes(needle));
  if (!turns.length) return out;

  const firstId = turnId(turns[0]!, 0);
  const lastId = turnId(turns[turns.length - 1]!, turns.length - 1);
  const scripturalIdx = firstIndexMatching(
    turns,
    t =>
      /scriptural|hadith|evidence|cross-exam/i.test(t.chapter ?? '')
      || /tariq|layla|imran/i.test(t.speaker),
  );
  // Prefer speaker identity over shared "Climax · Fiqh & Science" labels so
  // Farhan and Zainab still get distinct chapter chimes on the 5-act arc.
  const fiqhIdx = firstIndexMatching(
    turns,
    t =>
      /farhan/i.test(t.speaker)
      || (
        /jurisprudence|hikmah|fiqh/i.test(t.chapter ?? '')
        && !/science|modern/i.test(t.chapter ?? '')
      ),
  );
  const modernIdx = firstIndexMatching(
    turns,
    t =>
      /zainab/i.test(t.speaker)
      || (
        /modern|application|science/i.test(t.chapter ?? '')
        && !/fiqh/i.test(t.chapter ?? '')
      ),
  );

  if (!has('opening-chime')) {
    out.unshift(
      makeCue(
        'seven:sfx:opening-chime',
        'sfx',
        'soft reverent acoustic studio intro chime, warm wooden room tone, subtle natural resonance, no string instruments, no wind instruments, no melodic instruments',
        2.2,
        firstId,
        '🎙️ Ambience · Studio intro chime',
        'opening_scene',
      ),
    );
  }
  if (!has('opening-hum')) {
    out.push(
      makeCue(
        'seven:music:opening-hum',
        'music',
        // Seed clip (~12–22s) is stream_loop'd across the full episode in mixComparativeEpisode
        // so the a cappella hum stays audible under every act (halal duff + vocal hum only).
        'soft clearly present a cappella human vocal humming drone with gentle slow heart-like frame drum duff pulse under scholarly dialogue across all acts, continuous full-episode radio-channel atmosphere under speech at about minus nineteen decibels, strictly no strings no winds no melodic instruments',
        12,
        firstId,
        '🕌 Vocal & Duff Bed',
        'opening_scene',
      ),
    );
  }
  if (!has('scene-foley')) {
    out.push(
      makeCue(
        'seven:sfx:scene-foley',
        'sfx',
        'quiet human moment foley — soft footsteps on sand or gentle cloth rustle, calm acoustic room tone for opening parable, no instruments',
        4,
        firstId,
        '🎙️ Ambience · Scene foley',
        'opening_scene',
      ),
    );
  }
  // Classic pack: 1.0s chimes between Opening → Scriptural → Fiqh → Science → Close.
  if (!has('transition-scriptural') && turns[scripturalIdx]) {
    out.push(
      makeCue(
        'seven:sfx:transition-scriptural',
        'sfx',
        'one-second warm acoustic chapter chime Opening to Scriptural Evidence, gentle studio transition breath, soft room tone, no string or wind instruments',
        1.0,
        turnId(turns[scripturalIdx]!, scripturalIdx),
        '🎙️ Ambience · Scriptural Evidence',
        'tradition_seat',
      ),
    );
  }
  if (!has('transition-fiqh') && turns[fiqhIdx] && fiqhIdx !== scripturalIdx) {
    out.push(
      makeCue(
        'seven:sfx:transition-fiqh',
        'sfx',
        'one-second warm acoustic chapter chime Scriptural Evidence to Fiqh Usul and Mantiq, gentle studio transition breath, no melodic instruments',
        1.0,
        turnId(turns[fiqhIdx]!, fiqhIdx),
        '🎙️ Ambience · Jurisprudence & Hikmah',
        'islamic_seat',
      ),
    );
  }
  if (!has('transition-modern') && turns[modernIdx] && modernIdx !== fiqhIdx) {
    out.push(
      makeCue(
        'seven:sfx:transition-modern',
        'sfx',
        'one-second warm acoustic chapter chime Fiqh to 1-Step-Ahead Science, soft breath pause, no string or wind instruments',
        1.0,
        turnId(turns[modernIdx]!, modernIdx),
        '🎙️ Ambience · Modern Application',
        'common_seat',
      ),
    );
  }
  if (!has('closing-hum')) {
    out.push(
      makeCue(
        'seven:music:closing-hum',
        'music',
        // Short outro swell; mixer ducks the full-episode opening-hum bed into this cue.
        'warm human vocal hum and gentle duff cadence swell after closing synthesis as the episode bed hands off, fade out, a cappella only no melodic instruments',
        4,
        lastId,
        '🕌 Vocal & Duff Bed · Outro',
        'closing',
      ),
    );
  }
  if (!has('closing-chime')) {
    out.push(
      makeCue(
        'seven:sfx:closing-chime',
        'sfx',
        'soft acoustic studio outro chime with quiet room tone fade, no string or wind instruments',
        2,
        lastId,
        '🎙️ Ambience · Closing',
        'closing',
      ),
    );
  }
  return out;
}
