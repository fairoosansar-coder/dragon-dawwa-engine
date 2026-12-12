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

  if (!has('opening-chime') && !has('podcast_hook_pulse')) {
    out.unshift(
      makeCue(
        'seven:sfx:podcast_hook_pulse',
        'sfx',
        'eight-second opening podcast hook pulse of soft human vocal hum pulses and single-sided duff frame-drum heartbeats building curiosity, natural room tone, spatial reverb only, no strings, no winds, no electronic instruments',
        8,
        firstId,
        '🎙️ Ambience · Podcast hook pulse',
        'opening_scene',
      ),
    );
  }
  if (!has('opening-hum') && !has('bayan_vocal_pad') && !has('podcast_vocal_pad')) {
    out.push(
      makeCue(
        'seven:music:opening-hum',
        'music',
        // Seed clip (~12–22s) is stream_loop'd across the full episode in mixComparativeEpisode
        // so the a cappella hum stays audible under every act (halal duff + vocal hum only).
        // Prefer cached `bayan_vocal_pad_loop` / procedural goosebump bed when mixer resolves stems.
        'soft clearly present a cappella human vocal humming drone with gentle slow heart-like frame drum duff pulse under scholarly dialogue across all acts, continuous full-episode radio-channel atmosphere under speech at about minus nineteen decibels, strictly no strings no winds no melodic instruments',
        16,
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
  // Classic pack: 1.4s cloth/air whoosh between Opening → Scriptural → Fiqh → Science → Close.
  if (!has('transition-scriptural') && !has('podcast_transition_whoosh:scriptural') && turns[scripturalIdx]) {
    out.push(
      makeCue(
        'seven:sfx:podcast_transition_whoosh:scriptural',
        'sfx',
        'one point four second soft cloth-and-air transition whoosh of natural environmental texture with faint human breath and tiny duff brush, Opening to Scriptural Evidence, no string instruments, no wind instruments, no electronic swoosh synth',
        1.4,
        turnId(turns[scripturalIdx]!, scripturalIdx),
        '🎙️ Ambience · Scriptural Evidence',
        'tradition_seat',
      ),
    );
  }
  if (!has('transition-fiqh') && !has('podcast_transition_whoosh:fiqh') && turns[fiqhIdx] && fiqhIdx !== scripturalIdx) {
    out.push(
      makeCue(
        'seven:sfx:podcast_transition_whoosh:fiqh',
        'sfx',
        'one point four second soft cloth-and-air transition whoosh, Scriptural Evidence to Fiqh Usul and Mantiq, natural environmental texture only, no melodic instruments',
        1.4,
        turnId(turns[fiqhIdx]!, fiqhIdx),
        '🎙️ Ambience · Jurisprudence & Hikmah',
        'islamic_seat',
      ),
    );
  }
  if (!has('transition-modern') && !has('podcast_transition_whoosh:modern') && turns[modernIdx] && modernIdx !== fiqhIdx) {
    out.push(
      makeCue(
        'seven:sfx:podcast_transition_whoosh:modern',
        'sfx',
        'one point four second soft cloth-and-air transition whoosh, Fiqh to 1-Step-Ahead Science, natural environmental texture only, no string or wind instruments',
        1.4,
        turnId(turns[modernIdx]!, modernIdx),
        '🎙️ Ambience · Modern Application',
        'common_seat',
      ),
    );
  }
  // Arabic revelation aura — first scriptural/hadith evidence beat.
  if (!has('arabic_revelation_aura') && turns[scripturalIdx]) {
    out.push(
      makeCue(
        'seven:sfx:arabic_revelation_aura',
        'sfx',
        'two-second sacred Arabic revelation aura of soft a cappella vocal air and distant masjid room resonance, extremely gentle, reverence only, no string or wind or electronic instruments',
        2,
        turnId(turns[scripturalIdx]!, scripturalIdx),
        '🕌 Revelation aura',
        'tradition_seat',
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
