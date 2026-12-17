import { useSyncExternalStore } from 'react';
import {
  base64ToObjectUrl,
  pauseAudio,
  playAudio,
  setAudioPlaybackRate,
  stopAudio,
  useAudioState,
} from './audio.ts';
import { agentRegistryEntryForSpeaker } from '../shared/agentRegistry.ts';
import { geminiVoiceNameForSpeaker } from '../shared/geminiVoices.ts';
import {
  ELEVENLABS_STUDIO_MODEL_ID,
  type HadithPlaybackSpeed,
  type HadithSpeechLang,
  type HadithTtsResponse,
  type HadithVoiceProfileId,
} from '../shared/hadithVoices.ts';
import {
  detectTtsLangKind,
  fractionsFromCharacterAlignment,
  groupSegmentsIntoBatches,
  TTS_BATCH_SOFT_MAX_CHARS,
  type SpeechBatch,
} from '../shared/research/ttsBatching.ts';
import { splitArabicAndVernacular } from '../shared/research/arabicSpeechKind.ts';
import { STUDIO_ARABIC_REVISION, type StudioArabicMode } from '../shared/studioArabicNarration.ts';
import { splitWallHadithPassages, WALL_HADITH_ARABIC_MODEL, WALL_HADITH_ARABIC_VOICE, WALL_HADITH_NARRATION_REVISION } from '../shared/wallHadithNarration.ts';

export {
  groupSegmentsIntoBatches,
  detectTtsLangKind,
  TTS_BATCH_MIN_SENTENCES,
  TTS_BATCH_MAX_SENTENCES,
  TTS_BATCH_SOFT_MAX_CHARS,
  TURN_GAP_SAME_SPEAKER_MS,
  TURN_GAP_SPEAKER_CHANGE_MS,
  TURN_GAP_AFTER_QURAN_MS,
  resolveTurnGapMs,
  computeProportionalEndFractions,
  fractionsFromCharacterAlignment,
} from '../shared/research/ttsBatching.ts';
export type {
  BatchableSegment,
  SpeechBatch,
  TtsLangKind,
} from '../shared/research/ttsBatching.ts';

/** Soft target for one TTS request; keep under API / client caps. */
export const SPEECH_LINE_SOFT_MAX = 220;
/** Hard cap before a line is force-wrapped (must stay ≤ server `/api/tts/hadith` max of 3000). */
export const SPEECH_LINE_HARD_MAX = 240;
/** Client fetch safety ceiling — must match server `text(..., 3000)` on `/api/tts/hadith`. */
export const TTS_FETCH_CHAR_LIMIT = 3000;
/** Batched TTS block budget (3–4 sentences) — still under TTS_FETCH_CHAR_LIMIT. */
export const TTS_BATCH_FETCH_SOFT_MAX = TTS_BATCH_SOFT_MAX_CHARS;

/**
 * Force-wrap oversized chunks that lack sentence/clause punctuation (common in long ta/si prose).
 * Prefer whitespace boundaries so we do not cut mid-grapheme / mid-word when possible.
 */
export function hardWrapSpeechChunk(text: string, maxLen = SPEECH_LINE_HARD_MAX): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const out: string[] = [];
  let rest = cleaned;
  while (rest.length > maxLen) {
    const window = rest.slice(0, maxLen + 1);
    const breakAt = Math.max(
      window.lastIndexOf(' '),
      window.lastIndexOf('\u00a0'),
      window.lastIndexOf('\u200c'), // ZWNJ — common in Tamil orthography
    );
    const cut = breakAt >= Math.floor(maxLen * 0.45) ? breakAt : maxLen;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

/**
 * Segment any sacred passage, Tafsir, Hadith matn/explanation/lessons, or Knowledge Hub article
 * into natural, readable lines / sentences / numbered points.
 * Never loads the entire page as one monolithic TTS payload.
 */
export function splitTextIntoSpeechLines(rawText: string): string[] {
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
    // Split on sentence boundaries (., !, ?, ۔, ؟, ।, ;) while keeping punctuation attached
    const parts = para
      .split(/(?<=[.!?۔؟।;])\s+/)
      .map(s => s.trim())
      .filter(Boolean);

    for (const part of parts) {
      if (part.length <= SPEECH_LINE_HARD_MAX) {
        lines.push(part);
      } else {
        // Further split very long sentences by clauses (comma, dash, colon)
        const clauses = part
          .split(/(?<=[،,;:—–])\s+/)
          .map(c => c.trim())
          .filter(Boolean);
        let acc = '';
        for (const clause of clauses) {
          if (!acc) {
            acc = clause;
          } else if (acc.length + 1 + clause.length <= SPEECH_LINE_SOFT_MAX) {
            acc += ` ${clause}`;
          } else {
            lines.push(...hardWrapSpeechChunk(acc));
            acc = clause;
          }
        }
        if (acc) lines.push(...hardWrapSpeechChunk(acc));
      }
    }
  }

  return lines.flatMap(line => hardWrapSpeechChunk(line)).filter(line => line.length > 0);
}

/** Isolate quoted Arabic before batching while retaining the caller's turn index. */
function splitStudioSpeechLines(text: string): string[] {
  return splitArabicAndVernacular(text).flatMap(part => {
    const spoken = part.text.replace(/\[[^\]]*\]/gu, '');
    return /[\p{L}\p{N}]/u.test(spoken) ? splitTextIntoSpeechLines(part.text) : [];
  });
}

export interface SpeakerTurnForSpeech {
  text: string;
  speaker?: string | null;
}

export interface ExpandedSpeakerSpeech {
  /** Flattened speech lines (each ≤ SPEECH_LINE_HARD_MAX after wrap). */
  lines: string[];
  /** Parallel speaker labels — same speaker repeated across that turn's chunks. */
  lineSpeakers: Array<string | null>;
  /** For each flattened line, the original turn index. */
  lineTurnIndices: number[];
  /** First flattened line index for each original turn (−1 if turn had no speakable text). */
  turnStartLineIndices: number[];
}

/**
 * Expand multi-speaker turns into sequential line-by-line TTS chunks.
 * Chunks belonging to the same turn keep the same speaker; the next turn
 * only starts after every chunk of the current turn has finished.
 */
export function expandSpeakerTurnsToSpeechLines(
  turns: readonly SpeakerTurnForSpeech[],
  splitTurn = splitTextIntoSpeechLines,
): ExpandedSpeakerSpeech {
  const lines: string[] = [];
  const lineSpeakers: Array<string | null> = [];
  const lineTurnIndices: number[] = [];
  const turnStartLineIndices: number[] = [];

  for (let turnIdx = 0; turnIdx < turns.length; turnIdx++) {
    const turn = turns[turnIdx];
    const speaker =
      typeof turn.speaker === 'string' && turn.speaker.trim() ? turn.speaker.trim() : null;
    const chunks = splitTurn(turn.text ?? '');
    turnStartLineIndices.push(chunks.length ? lines.length : -1);
    for (const chunk of chunks) {
      lines.push(chunk);
      lineSpeakers.push(speaker);
      lineTurnIndices.push(turnIdx);
    }
  }

  return { lines, lineSpeakers, lineTurnIndices, turnStartLineIndices };
}

/**
 * Map a caller source index (paragraph / lesson / turn) onto a speech-chunk index.
 * Never treats the source index as a flattened chunk index when the entry is −1/missing —
 * walks forward (then backward) to the nearest speakable item.
 */
export function resolveSpeechStartChunkIndex(
  turnStartLineIndices: readonly number[],
  requestedSourceIndex: number,
  chunkCount: number,
): number {
  if (chunkCount <= 0) return 0;

  const findSpeakable = (from: number, direction: 1 | -1): number => {
    for (
      let i = from;
      direction > 0 ? i < turnStartLineIndices.length : i >= 0;
      i += direction
    ) {
      const start = turnStartLineIndices[i];
      if (typeof start === 'number' && start >= 0 && start < chunkCount) {
        return start;
      }
    }
    return -1;
  };

  const clampedSource =
    turnStartLineIndices.length === 0
      ? 0
      : Math.max(0, Math.min(turnStartLineIndices.length - 1, requestedSourceIndex));

  let mapped = findSpeakable(clampedSource, 1);
  if (mapped < 0) mapped = findSpeakable(clampedSource - 1, -1);
  if (mapped < 0) return 0;
  return mapped;
}

export interface LineByLineSessionState {
  sessionId: string | null;
  /**
   * TTS batch texts (3–4 sentences joined). Teleprompter line perception uses
   * `batchMembers` + proportional / timestamp fractions — not one full-page synth.
   */
  lines: string[];
  /** Parallel speaker labels for multi-voice roundtables; null = use session voiceProfile. */
  lineSpeakers: Array<string | null>;
  /**
   * For each speech chunk (`lines[i]`), the original caller item index
   * (paragraph / lesson / Roundtable turn) before expandSpeakerTurnsToSpeechLines.
   */
  lineSourceIndices: number[];
  /** First speech-chunk index for each original caller item (−1 if empty). */
  sourceStartLineIndices: number[];
  /** Member sentences inside each TTS batch (teleprompter highlights). */
  batchMembers: string[][];
  /** Source index per member sentence (parallel to batchMembers). */
  batchMemberSourceIndices: number[][];
  /** End fractions [0..1] per member inside each batch (timestamps or proportional). */
  batchEndFractions: number[][];
  /** Speech-chunk index currently loading/playing. */
  currentIndex: number;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'failed';
  lang: HadithSpeechLang;
  voiceProfile: HadithVoiceProfileId;
  speed: HadithPlaybackSpeed;
  studioArabicMode?: StudioArabicMode;
  error: string | null;
  prefetchedIndices: number[];
  requestedIndices: number[];
}

interface LineFetchOptions {
  requirePodcastSeatVoice?: boolean;
  studioArabicMode?: StudioArabicMode;
  requireNarration?: boolean;
  wallHadithArabic?: boolean;
}

export interface LineByLineDeps {
  fetchLineAudio: (
    lineText: string,
    lang: HadithSpeechLang,
    voiceProfile: HadithVoiceProfileId,
    speed: HadithPlaybackSpeed,
    speaker?: string | null,
    opts?: LineFetchOptions,
  ) => Promise<string | null>;
  playAudioLine: (
    audioId: string,
    src: string,
    onStarted: () => void,
    onEnded: () => void,
  ) => Promise<void>;
  pauseCurrent: () => void;
  stopCurrent: () => void;
}

const audioUrlMemoryCache = new Map<string, string>();

/**
 * Request the voice selected for this passage and cache only a matching response.
 */
async function defaultFetchLineAudio(
  lineText: string,
  lang: HadithSpeechLang,
  voiceProfile: HadithVoiceProfileId,
  speed: HadithPlaybackSpeed,
  speaker?: string | null,
  opts?: LineFetchOptions,
): Promise<string | null> {
  // Batches are ≤ TTS_BATCH_SOFT_MAX_CHARS; never silently truncate under the server 3000 cap.
  const clean = lineText.trim().slice(0, TTS_FETCH_CHAR_LIMIT);
  if (!clean) return null;
  const speakerKey = speaker?.trim() || '';
  const studioArabicMode = opts?.studioArabicMode;
  const requireSeat = opts?.requirePodcastSeatVoice === true;
  const narrationKey = requireSeat ? STUDIO_ARABIC_REVISION + ':podcast-seat'
    : opts?.requireNarration ? 'narration' : 'default';
  const voiceKey = speakerKey ? `speaker:${speakerKey}` : voiceProfile;
  const key = opts?.wallHadithArabic
    ? `${WALL_HADITH_NARRATION_REVISION}|${clean}`
    : studioArabicMode
      ? `${STUDIO_ARABIC_REVISION}|${studioArabicMode}|${voiceKey}|${speed}|${clean}`
      : `${voiceKey}|${lang}|${speed}|ts|${narrationKey}|${clean}`;
  const cached = audioUrlMemoryCache.get(key);
  if (cached) return cached;

  try {
    const registryVoice = speakerKey
      ? agentRegistryEntryForSpeaker(speakerKey)
      : null;
    const isComparativeDesk =
      speakerKey
      && /desk|comparative editor|comparative host|common\s*\/\s*comparative|common researcher|tradition researcher|buddh|christian|hindu/i.test(
        speakerKey,
      );
    const res = await fetch('/api/tts/hadith', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: clean,
        lang,
        voiceProfile,
        speed,
        // Prefer ElevenLabs with-timestamps so teleprompter can highlight member lines.
        withTimestamps: !opts?.wallHadithArabic && !studioArabicMode,
        ...(opts?.requireNarration ? { requireNarration: true } : {}),
        ...(opts?.wallHadithArabic ? { wallHadithArabic: true } : {}),
        // Card A/B / 7-agent Listen: registry eleven_v4 (same cast as studio-mix).
        // Comparative desks still resolve via server comparative cast → multilingual_v2 fallback chain.
        modelId: ELEVENLABS_STUDIO_MODEL_ID,
        ...(studioArabicMode ? { studioArabicMode } : {}),
        ...(requireSeat ? { requirePodcastSeatVoice: true } : {}),
        ...(speakerKey
          ? {
              speaker: speakerKey,
              voiceName: geminiVoiceNameForSpeaker(speakerKey),
              ...(registryVoice && !isComparativeDesk && !studioArabicMode && !requireSeat
                ? { voiceId: registryVoice.elevenLabsVoiceId }
                : {}),
            }
          : {}),
      }),
    });
    if (!res.ok) {
      if (!studioArabicMode && !requireSeat) return null;
      throw new Error('The requested studio voice is unavailable. Press Play to retry.');
    }
    const payload = (await res.json()) as HadithTtsResponse;
    if (studioArabicMode || requireSeat) {
      const seatVoice = studioArabicMode === 'podcast' || requireSeat;
      const expectedVoiceId = seatVoice ? registryVoice?.elevenLabsVoiceId : WALL_HADITH_ARABIC_VOICE;
      const elevenLabs = payload?.engine === 'elevenlabs-v4' || payload?.engine === 'elevenlabs';
      const matchingArabic = !studioArabicMode || (
        payload.studioArabicMode === studioArabicMode && payload.modelUsed === WALL_HADITH_ARABIC_MODEL
      );
      if (!expectedVoiceId || payload?.voiceId !== expectedVoiceId || !elevenLabs || !matchingArabic) {
        throw new Error('The requested studio voice could not be verified. Press Play to retry.');
      }
    }
    if (opts?.wallHadithArabic &&
        (payload?.voiceProfile !== 'wall-hadith-arabic' || payload.modelUsed !== WALL_HADITH_ARABIC_MODEL)) {
      return null;
    }
    if (opts?.requireNarration && payload?.modelUsed === 'eleven_v4-offline-synth') return null;
    if (!payload?.audioBase64) {
      if (studioArabicMode) throw new Error('No audio was returned for the Arabic passage. Press Play to retry.');
      return null;
    }
    const url = base64ToObjectUrl(payload.audioBase64, payload.mimeType || 'audio/mpeg');
    audioUrlMemoryCache.set(key, url);
    // Stash optional alignment fractions keyed by URL for the controller.
    let fractions = Array.isArray(payload.lineEndFractions)
      ? payload.lineEndFractions.filter((n): n is number => typeof n === 'number')
      : null;
    if ((!fractions || !fractions.length) && payload.alignment?.characters?.length) {
      // Deferred: controller maps alignment → member fractions when batch members are known.
      alignmentRawMemoryCache.set(url, {
        characters: payload.alignment.characters,
        characterStartTimesSeconds: payload.alignment.character_start_times_seconds,
        characterEndTimesSeconds: payload.alignment.character_end_times_seconds,
      });
    } else if (fractions && fractions.length) {
      alignmentFractionMemoryCache.set(url, fractions);
    }
    return url;
  } catch (err) {
    // Re-throw only Arabic hard failures (vernacular soft-misses stay null).
    if (studioArabicMode || requireSeat) throw err;
    return null;
  }
}

/** Optional EL with-timestamps → member end fractions, keyed by object URL. */
const alignmentFractionMemoryCache = new Map<string, number[]>();
const alignmentRawMemoryCache = new Map<
  string,
  {
    characters: string[];
    characterStartTimesSeconds: number[];
    characterEndTimesSeconds: number[];
  }
>();

async function defaultPlayAudioLine(
  audioId: string,
  src: string,
  onStarted: () => void,
  onEnded: () => void,
): Promise<void> {
  await playAudio(audioId, src, onEnded);
  onStarted();
}

/**
 * Pure state machine controller for Line-by-Line Sequential Prefetch TTS:
 * - Sentences are grouped into 3–4 sentence batches (same speaker / lang) via
 *   `groupSegmentsIntoBatches`; entering or leaving Arabic forces a batch boundary.
 * - When Batch `N` plays: prefetch synthesize `N+1` and `N+2` (rolling lookahead).
 * - Teleprompter keeps line perception via member timestamps / proportional offsets.
 */
export class LineByLineTtsController {
  private state: LineByLineSessionState = {
    sessionId: null,
    lines: [],
    lineSpeakers: [],
    lineSourceIndices: [],
    sourceStartLineIndices: [],
    batchMembers: [],
    batchMemberSourceIndices: [],
    batchEndFractions: [],
    currentIndex: -1,
    status: 'idle',
    lang: 'en',
    voiceProfile: 'tariq',
    speed: 1,
    studioArabicMode: undefined,
    error: null,
    prefetchedIndices: [],
    requestedIndices: [],
  };

  /** Prefetch the next two batches while `index` is playing (zero dead-air). */
  private prefetchLookahead(index: number, token: number): void {
    if (index + 1 < this.state.lines.length) {
      void this.ensureLineFetch(index + 1, token);
    }
    if (index + 2 < this.state.lines.length) {
      void this.ensureLineFetch(index + 2, token);
    }
  }

  // A mixed Podcast turn keeps one ElevenLabs speaker for its quotation and commentary.
  private podcastSeatBatches = new Set<number>();
  private requireNarration = false;
  private wallHadithArabic = false;
  private onSessionComplete?: () => void;
  private runToken = 0;
  private prefetchPromises = new Map<number, Promise<string | null>>();
  private resolvedUrls = new Map<number, string>();
  private listeners = new Set<() => void>();
  private deps: LineByLineDeps;
  /** True while the browser SpeechSynthesis fallback owns the current line. */
  private speechFallbackActive = false;

  constructor(deps?: Partial<LineByLineDeps>) {
    this.deps = {
      fetchLineAudio: deps?.fetchLineAudio ?? defaultFetchLineAudio,
      playAudioLine: deps?.playAudioLine ?? defaultPlayAudioLine,
      pauseCurrent: deps?.pauseCurrent ?? pauseAudio,
      stopCurrent: deps?.stopCurrent ?? (() => stopAudio()),
    };
  }

  /** Cancel browser speech and optionally bump runToken so utterance onend cannot advance. */
  private clearSpeechFallback(invalidate: boolean): void {
    this.speechFallbackActive = false;
    if (invalidate) this.runToken += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * Stop an unavailable studio Arabic voice: halt the current clip and lookahead,
   * bump runToken so in-flight play cannot continue after the UI shows retry.
   */
  private failStudioVoice(err: unknown, currentIndex?: number): void {
    this.deps.stopCurrent();
    this.clearSpeechFallback(true);
    const message =
      err instanceof Error ? err.message : 'The requested studio voice is unavailable. Press Play to retry.';
    this.emit({
      status: 'failed',
      error: message.slice(0, 280),
      ...(typeof currentIndex === 'number' ? { currentIndex } : {}),
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): LineByLineSessionState => this.state;

  private emit(patch: Partial<LineByLineSessionState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l());
  }

  private ensureLineFetch(index: number, token: number): Promise<string | null> {
    if (index < 0 || index >= this.state.lines.length) {
      return Promise.resolve(null);
    }
    // Prefer already-resolved audio URLs across seeks (token bumps).
    const cachedUrl = this.resolvedUrls.get(index);
    if (cachedUrl) return Promise.resolve(cachedUrl);

    const existing = this.prefetchPromises.get(index);
    if (existing) return existing;

    const lineText = this.state.lines[index];
    const { lang, voiceProfile, speed, lineSpeakers } = this.state;
    const arabicMode = detectTtsLangKind(lineText) === 'arabic' ? this.state.studioArabicMode : undefined;
    const requireSeat = this.podcastSeatBatches.has(index);
    const speaker = lineSpeakers[index] ?? null;

    if (!this.state.requestedIndices.includes(index)) {
      this.emit({
        requestedIndices: [...this.state.requestedIndices, index],
      });
    }

    const promise = this.deps
      .fetchLineAudio(lineText, arabicMode ? 'ar' : lang, voiceProfile, speed, speaker, {
        ...(arabicMode ? { studioArabicMode: arabicMode } : {}),
        ...(requireSeat ? { requirePodcastSeatVoice: true } : {}),
        requireNarration: Boolean(arabicMode) || requireSeat || this.requireNarration,
        ...(this.wallHadithArabic ? { wallHadithArabic: true } : {}),
      })
      .then(url => {
        if (token !== this.runToken) {
          // Stale after seek/stop — drop the poisoned map entry so the next
          // ensureLineFetch for this index can refetch instead of reusing null.
          if (this.prefetchPromises.get(index) === promise) {
            this.prefetchPromises.delete(index);
          }
          return null;
        }
        if (url) {
          this.resolvedUrls.set(index, url);
          if (!this.state.prefetchedIndices.includes(index)) {
            this.emit({
              prefetchedIndices: [...this.state.prefetchedIndices, index],
            });
          }
        }
        return url;
      })
      .catch((err: unknown) => {
        if (token !== this.runToken) return null;
        // Strict studio passages surface errors even when first seen by lookahead.
        // Do not pass lookahead index as currentIndex — keep the playing line highlight.
        if (arabicMode || requireSeat) {
          this.failStudioVoice(err);
        }
        if (this.prefetchPromises.get(index) === promise) {
          this.prefetchPromises.delete(index);
        }
        return null;
      });

    this.prefetchPromises.set(index, promise);
    return promise;
  }

  async startSession(input: {
    sessionId: string;
    /** Voice policy for Arabic quotations in this studio session. */
    studioArabicMode?: StudioArabicMode;
    wallHadithArabic?: boolean;
    requireNarration?: boolean;
    text?: string;
    lines?: string[];
    /** Per-line speaker for distinct Gemini voices (roundtable / agent Listen). */
    lineSpeakers?: Array<string | null | undefined>;
    startIndex?: number;
    lang: HadithSpeechLang;
    voiceProfile?: HadithVoiceProfileId;
    speed?: HadithPlaybackSpeed;
    onComplete?: () => void;
  }): Promise<void> {
    // Defense in depth: if a caller passes whole paragraphs as "lines" (e.g. Roundtable
    // before expandSpeakerTurnsToSpeechLines), re-chunk them and keep speakers aligned.
    // Keep empty/whitespace items so caller startIndex + speakers stay index-aligned;
    // expandSpeakerTurnsToSpeechLines marks those with turnStartLineIndices = -1.
    const wallHadithArabic = input.wallHadithArabic === true && input.lang === 'ar';
    const splitTurn = wallHadithArabic ? splitWallHadithPassages
      : input.studioArabicMode ? splitStudioSpeechLines : splitTextIntoSpeechLines;
    const rawItems = (input.lines ?? splitTurn(input.text ?? '')).map(
      (text, i) => ({
        text: text ?? '',
        speaker: input.lineSpeakers?.[i],
      }),
    );
    if (rawItems.length === 0) return;

    const expanded = expandSpeakerTurnsToSpeechLines(rawItems, splitTurn);
    if (expanded.lines.length === 0) return;

    // Group only adjacent segments with the same speaker and language.
    const batches: SpeechBatch[] = groupSegmentsIntoBatches(
      expanded.lines.map((text, i) => ({
        text,
        speaker: expanded.lineSpeakers[i],
        langKind: detectTtsLangKind(text),
        sourceIndex: expanded.lineTurnIndices[i] ?? i,
      })),
    );
    if (!batches.length) return;
    this.podcastSeatBatches.clear();
    if (input.studioArabicMode === 'podcast') {
      const quotedTurns = new Set(batches.filter(b => b.langKind === 'arabic').flatMap(b => b.memberSourceIndices));
      batches.forEach((batch, index) => {
        if (batch.langKind === 'vernacular' && batch.memberSourceIndices.some(source => quotedTurns.has(source))) {
          this.podcastSeatBatches.add(index);
        }
      });
    }
    this.wallHadithArabic = wallHadithArabic;
    this.requireNarration = wallHadithArabic || input.requireNarration === true;
    this.onSessionComplete = input.onComplete;

    const lines = batches.map(b => b.text);
    const lineSpeakers = batches.map(b => b.speaker);
    const lineSourceIndices = batches.map(b => b.sourceIndex);
    const batchMembers = batches.map(b => b.memberTexts);
    const batchMemberSourceIndices = batches.map(b => b.memberSourceIndices);
    const batchEndFractions = batches.map(b => b.proportionalEndFractions);

    // Map original turn → first batch that *contains* that source (including when
    // a named speaker's later turn was folded into an earlier batch's members).
    const sourceStartLineIndices = expanded.turnStartLineIndices.map(chunkStart => {
      if (chunkStart < 0) return -1;
      const src = expanded.lineTurnIndices[chunkStart];
      if (typeof src !== 'number') return -1;
      const batchIdx = batchMemberSourceIndices.findIndex(members =>
        members.some(m => m === src),
      );
      return batchIdx >= 0 ? batchIdx : -1;
    });

    const token = ++this.runToken;
    this.prefetchPromises.clear();
    this.resolvedUrls.clear();

    // Map caller's startIndex (pre-expand turn/line) onto the first speakable batch.
    const startIndex = resolveSpeechStartChunkIndex(
      sourceStartLineIndices,
      input.startIndex ?? 0,
      lines.length,
    );
    this.emit({
      sessionId: input.sessionId,
      lines,
      lineSpeakers,
      lineSourceIndices,
      sourceStartLineIndices,
      batchMembers,
      batchMemberSourceIndices,
      batchEndFractions,
      currentIndex: startIndex,
      status: 'loading',
      lang: input.lang,
      voiceProfile: input.voiceProfile ?? 'tariq',
      speed: input.speed ?? 1,
      studioArabicMode: input.studioArabicMode,
      error: null,
      prefetchedIndices: [],
      requestedIndices: [],
    });

    await this.playLineAtIndex(startIndex, token, input.onComplete);
  }

  private async playLineAtIndex(
    index: number,
    token: number,
    onComplete?: () => void,
  ): Promise<void> {
    if (token !== this.runToken) return;
    if (index < 0 || index >= this.state.lines.length) {
      // Sequence complete — clear shared audio so MiniPlayer is not left on `loading`.
      this.deps.stopCurrent();
      this.emit({
        status: 'idle',
        currentIndex: -1,
        sessionId: null,
        lines: [],
        lineSpeakers: [],
        lineSourceIndices: [],
        sourceStartLineIndices: [],
        batchMembers: [],
        batchMemberSourceIndices: [],
        batchEndFractions: [],
        studioArabicMode: undefined,
        error: null,
        prefetchedIndices: [],
        requestedIndices: [],
      });
      onComplete?.();
      return;
    }

    this.emit({
      currentIndex: index,
      status: 'loading',
    });

    // Step 1: Load ONLY the current batch `index` (if not already prefetched)
    const src = await this.ensureLineFetch(index, token);
    if (token !== this.runToken) return;

    if (!src) {
      // Already hard-failed (e.g. lookahead Arabic reject bumped runToken / status).
      if (this.state.status === 'failed') return;
      // A missing Arabic clip must never switch to the browser voice.
      if (
        this.podcastSeatBatches.has(index) ||
        (this.state.studioArabicMode && detectTtsLangKind(this.state.lines[index] || '') === 'arabic')
      ) {
        this.failStudioVoice(
          new Error(this.state.error || 'The requested studio voice is unavailable. Press Play to retry.'),
          index,
        );
        return;
      }
      if (this.requireNarration) {
        this.deps.stopCurrent();
        this.clearSpeechFallback(true);
        this.emit({ status: 'failed', error: 'Narration unavailable for this section.', currentIndex: index });
        return;
      }
      // Fallback to browser SpeechSynthesis for this batch if audio URL is unavailable.
      // Settle shared HTMLAudio first — ended-handoff leaves it on `loading`, and
      // useLineByLineTts treats playing+loading as loading (mini-player / 12s watchdog).
      // Track speechFallbackActive so pause()/stop() cancel the utterance and bump
      // runToken — cancel fires onend/onerror which must not advance the playlist.
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          this.deps.stopCurrent();
          this.clearSpeechFallback(false);
          const u = new SpeechSynthesisUtterance(this.state.lines[index]);
          u.lang =
            this.state.lang === 'ar'
              ? 'ar-SA'
              : this.state.lang === 'ta'
                ? 'ta-IN'
                : this.state.lang === 'si'
                  ? 'si-LK'
                  : 'en-US';
          u.rate = this.state.speed;
          this.speechFallbackActive = true;
          this.emit({ currentIndex: index, status: 'playing' });
          // Rolling lookahead: prefetch N+1 and N+2 as soon as batch N starts.
          this.prefetchLookahead(index, token);
          u.onend = () => {
            if (token !== this.runToken) return;
            this.speechFallbackActive = false;
            void this.playLineAtIndex(index + 1, token, onComplete);
          };
          u.onerror = () => {
            if (token !== this.runToken) return;
            this.speechFallbackActive = false;
            void this.playLineAtIndex(index + 1, token, onComplete);
          };
          window.speechSynthesis.speak(u);
          return;
        } catch {
          this.speechFallbackActive = false;
          /* continue */
        }
      }
      // No audio for this batch — settle shared transport and end the session.
      this.deps.stopCurrent();
      this.emit({
        status: 'idle',
        currentIndex: -1,
        sessionId: null,
        lines: [],
        lineSpeakers: [],
        lineSourceIndices: [],
        sourceStartLineIndices: [],
        batchMembers: [],
        batchMemberSourceIndices: [],
        batchEndFractions: [],
        studioArabicMode: undefined,
        error: null,
        prefetchedIndices: [],
        requestedIndices: [],
      });
      return;
    }

    // Prefer EL with-timestamps fractions when the fetch stashed them for this URL.
    const members = this.state.batchMembers[index] ?? [];
    let aligned = alignmentFractionMemoryCache.get(src);
    if ((!aligned || aligned.length !== members.length) && members.length) {
      const raw = alignmentRawMemoryCache.get(src);
      if (raw) {
        const mapped = fractionsFromCharacterAlignment(this.state.lines[index] || '', members, raw);
        if (mapped && mapped.length === members.length) {
          aligned = mapped;
          alignmentFractionMemoryCache.set(src, mapped);
        }
      }
    }
    if (aligned && aligned.length === members.length) {
      const nextFractions = this.state.batchEndFractions.slice();
      nextFractions[index] = aligned;
      this.emit({ batchEndFractions: nextFractions });
    }

    this.speechFallbackActive = false;
    const audioId = `line-tts:${this.state.sessionId}:${index}`;

    // Step 2: Play batch N; onStarted prefetches N+1 and N+2 (zero dead-air).
    await this.deps.playAudioLine(
      audioId,
      src,
      () => {
        if (token !== this.runToken) return;
        this.emit({
          currentIndex: index,
          status: 'playing',
        });
        this.prefetchLookahead(index, token);
      },
      () => {
        if (token !== this.runToken) return;
        void this.playLineAtIndex(index + 1, token, onComplete);
      },
    );
  }

  pause(): void {
    if (this.state.status !== 'playing') return;
    if (this.speechFallbackActive) {
      // Cancel utterance and invalidate so cancel→onend cannot advance lines.
      this.clearSpeechFallback(true);
      this.emit({ status: 'paused' });
      return;
    }
    this.deps.pauseCurrent();
    this.emit({ status: 'paused' });
  }

  /**
   * Update session speed mid-playback. Applies to the shared HTMLAudioElement
   * immediately; drops future prefetched/resolved clips so the next lines
   * re-fetch at the new speed (current line keeps stretching via playbackRate).
   */
  setSpeed(speed: HadithPlaybackSpeed): void {
    setAudioPlaybackRate(speed);
    if (!this.state.sessionId) return;
    if (this.state.speed === speed) return;
    const keep = this.state.currentIndex;
    for (const idx of [...this.resolvedUrls.keys()]) {
      if (idx > keep) this.resolvedUrls.delete(idx);
    }
    for (const idx of [...this.prefetchPromises.keys()]) {
      if (idx > keep) this.prefetchPromises.delete(idx);
    }
    this.emit({
      speed,
      prefetchedIndices: this.state.prefetchedIndices.filter(i => i <= keep),
      requestedIndices: this.state.requestedIndices.filter(i => i <= keep),
    });
    // Prefetch the next two batches at the new rate while current finishes.
    if (keep >= 0) {
      this.prefetchLookahead(keep, this.runToken);
    }
  }

  async jumpToLine(index: number): Promise<void> {
    if (!this.state.sessionId || index < 0 || index >= this.state.lines.length) return;
    // Invalidate the active playback run and drop in-flight prefetch promises so
    // a seek cannot reuse a promise that resolves to null after the token bump.
    // Keep resolvedUrls so already-fetched lines still play from cache.
    this.deps.stopCurrent();
    this.clearSpeechFallback(false);
    const token = ++this.runToken;
    this.prefetchPromises.clear();
    await this.playLineAtIndex(index, token, this.onSessionComplete);
  }

  /**
   * Map a global member-sentence index (teleprompter "Line X of Y") onto its
   * containing TTS batch, then jump. In-batch offsets are honored via playback
   * progress once the batch audio starts (proportional / timestamp fractions).
   */
  async jumpToMemberLine(globalMemberIndex: number): Promise<void> {
    if (!this.state.sessionId || globalMemberIndex < 0) return;
    let remaining = globalMemberIndex;
    for (let batchIdx = 0; batchIdx < this.state.batchMembers.length; batchIdx++) {
      const count = this.state.batchMembers[batchIdx]?.length || 0;
      if (remaining < count) {
        await this.jumpToLine(batchIdx);
        return;
      }
      remaining -= count;
    }
    // Past the end → last batch.
    if (this.state.lines.length > 0) {
      await this.jumpToLine(this.state.lines.length - 1);
    }
  }

  /** Jump to the first speech chunk of an original caller item (paragraph / lesson / turn). */
  async jumpToSource(sourceIndex: number): Promise<void> {
    if (!this.state.sessionId) return;
    const start = resolveSpeechStartChunkIndex(
      this.state.sourceStartLineIndices,
      sourceIndex,
      this.state.lines.length,
    );
    await this.jumpToLine(start);
  }

  stop(): void {
    this.runToken++;
    this.speechFallbackActive = false;
    this.prefetchPromises.clear();
    this.resolvedUrls.clear();
    this.deps.stopCurrent();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    this.emit({
      sessionId: null,
      lines: [],
      lineSpeakers: [],
      lineSourceIndices: [],
      sourceStartLineIndices: [],
      batchMembers: [],
      batchMemberSourceIndices: [],
      batchEndFractions: [],
      currentIndex: -1,
      status: 'idle',
      studioArabicMode: undefined,
      error: null,
      prefetchedIndices: [],
      requestedIndices: [],
    });
  }
}

export const sharedLineTts = new LineByLineTtsController();

export function useLineByLineTts(sessionPrefix?: string) {
  const snapshot = useSyncExternalStore(
    sharedLineTts.subscribe,
    sharedLineTts.getSnapshot,
    sharedLineTts.getSnapshot,
  );
  const audio = useAudioState();
  const isMatchingSession = sessionPrefix
    ? Boolean(snapshot.sessionId && snapshot.sessionId.startsWith(sessionPrefix))
    : Boolean(snapshot.sessionId);

  const effectiveStatus =
    isMatchingSession && snapshot.status === 'playing' && audio.status === 'paused'
      ? 'paused'
      : isMatchingSession && snapshot.status === 'playing' && audio.status === 'loading'
        ? 'loading'
        : isMatchingSession
          ? snapshot.status
          : 'idle';

  const isLoadingSession = (targetSessionId: string): boolean =>
    snapshot.sessionId === targetSessionId && effectiveStatus === 'loading';

  const isPlayingSession = (targetSessionId: string): boolean =>
    snapshot.sessionId === targetSessionId && effectiveStatus === 'playing';

  const currentSourceIndex =
    isMatchingSession && snapshot.currentIndex >= 0
      ? (snapshot.lineSourceIndices[snapshot.currentIndex] ?? -1)
      : -1;

  // Line perception inside the playing batch (timestamps or proportional offsets).
  const members =
    isMatchingSession && snapshot.currentIndex >= 0
      ? snapshot.batchMembers[snapshot.currentIndex] ?? []
      : [];
  const fractions =
    isMatchingSession && snapshot.currentIndex >= 0
      ? snapshot.batchEndFractions[snapshot.currentIndex] ?? []
      : [];
  const memberSources =
    isMatchingSession && snapshot.currentIndex >= 0
      ? snapshot.batchMemberSourceIndices[snapshot.currentIndex] ?? []
      : [];
  let memberIndex = 0;
  if (members.length > 1 && audio.duration > 0 && fractions.length === members.length) {
    const progress = Math.min(1, Math.max(0, audio.currentTime / audio.duration));
    memberIndex = fractions.findIndex(f => progress <= f);
    if (memberIndex < 0) memberIndex = members.length - 1;
  }
  const currentMemberText =
    isMatchingSession && members.length
      ? members[memberIndex] ?? snapshot.lines[snapshot.currentIndex] ?? null
      : isMatchingSession && snapshot.currentIndex >= 0
        ? snapshot.lines[snapshot.currentIndex] ?? null
        : null;
  const memberSourceIndex =
    memberSources[memberIndex] ?? currentSourceIndex;

  // Global member-line count for teleprompter "Line X of Y" perception.
  const totalMemberLines = isMatchingSession
    ? snapshot.batchMembers.reduce((n, m) => n + (m?.length || 0), 0)
    : 0;
  let globalMemberIndex = -1;
  if (isMatchingSession && snapshot.currentIndex >= 0) {
    let acc = 0;
    for (let i = 0; i < snapshot.currentIndex; i++) {
      acc += snapshot.batchMembers[i]?.length || 0;
    }
    globalMemberIndex = acc + memberIndex;
  }

  return {
    ...snapshot,
    active:
      isMatchingSession
      && snapshot.status !== 'idle'
      && snapshot.status !== 'failed',
    status: effectiveStatus,
    isLoadingAudio: isMatchingSession && effectiveStatus === 'loading',
    isPlaying: isMatchingSession && effectiveStatus === 'playing',
    isLoadingSession,
    isPlayingSession,
    /** Original caller item (paragraph / lesson / turn) for the active speech chunk. */
    currentSourceIndex: memberSourceIndex >= 0 ? memberSourceIndex : currentSourceIndex,
    /** Active member sentence inside the current TTS batch (line perception). */
    currentLineText: currentMemberText,
    /** Full batch text currently synthesizing / playing. */
    currentBatchText:
      isMatchingSession && snapshot.currentIndex >= 0
        ? snapshot.lines[snapshot.currentIndex] ?? null
        : null,
    currentMemberIndex: isMatchingSession ? memberIndex : -1,
    globalMemberIndex,
    totalMemberLines,
    nextLineReady:
      isMatchingSession &&
      snapshot.currentIndex >= 0 &&
      snapshot.prefetchedIndices.includes(snapshot.currentIndex + 1),
    nextBatchReady:
      isMatchingSession &&
      snapshot.currentIndex >= 0 &&
      snapshot.prefetchedIndices.includes(snapshot.currentIndex + 1) &&
      (snapshot.currentIndex + 2 >= snapshot.lines.length
        || snapshot.prefetchedIndices.includes(snapshot.currentIndex + 2)),
    start: (opts: Parameters<LineByLineTtsController['startSession']>[0]) =>
      sharedLineTts.startSession(opts),
    pause: () => sharedLineTts.pause(),
    stop: () => sharedLineTts.stop(),
    setSpeed: (speed: HadithPlaybackSpeed) => sharedLineTts.setSpeed(speed),
    jumpToLine: (idx: number) => sharedLineTts.jumpToLine(idx),
    jumpToMemberLine: (memberIdx: number) => sharedLineTts.jumpToMemberLine(memberIdx),
    jumpToSource: (sourceIdx: number) => sharedLineTts.jumpToSource(sourceIdx),
  };
}
