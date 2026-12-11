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

/** Soft target for one TTS request; keep under API / client caps. */
export const SPEECH_LINE_SOFT_MAX = 220;
/** Hard cap before a line is force-wrapped (must stay ≤ server `/api/tts/hadith` max of 3000). */
export const SPEECH_LINE_HARD_MAX = 240;
/** Client fetch safety ceiling — must match server `text(..., 3000)` on `/api/tts/hadith`. */
export const TTS_FETCH_CHAR_LIMIT = 3000;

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
): ExpandedSpeakerSpeech {
  const lines: string[] = [];
  const lineSpeakers: Array<string | null> = [];
  const lineTurnIndices: number[] = [];
  const turnStartLineIndices: number[] = [];

  for (let turnIdx = 0; turnIdx < turns.length; turnIdx++) {
    const turn = turns[turnIdx];
    const speaker =
      typeof turn.speaker === 'string' && turn.speaker.trim() ? turn.speaker.trim() : null;
    const chunks = splitTextIntoSpeechLines(turn.text ?? '');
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
  /** Speech-chunk index currently loading/playing. */
  currentIndex: number;
  status: 'idle' | 'loading' | 'playing' | 'paused';
  lang: HadithSpeechLang;
  voiceProfile: HadithVoiceProfileId;
  speed: HadithPlaybackSpeed;
  prefetchedIndices: number[];
  requestedIndices: number[];
}

export interface LineByLineDeps {
  fetchLineAudio: (
    lineText: string,
    lang: HadithSpeechLang,
    voiceProfile: HadithVoiceProfileId,
    speed: HadithPlaybackSpeed,
    speaker?: string | null,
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
 * When a speaker is set (roundtable / agent Listen), use Gemini persona TTS via /api/tts
 * so each agent gets a distinct prebuilt voice. Otherwise keep the Hadith voice bar path.
 */
async function defaultFetchLineAudio(
  lineText: string,
  lang: HadithSpeechLang,
  voiceProfile: HadithVoiceProfileId,
  speed: HadithPlaybackSpeed,
  speaker?: string | null,
): Promise<string | null> {
  // Lines should already be ≤ SPEECH_LINE_HARD_MAX via split/expand; never silently
  // truncate below the server limit (was 800 — that cut long Roundtable turns mid-sentence).
  const clean = lineText.trim().slice(0, TTS_FETCH_CHAR_LIMIT);
  if (!clean) return null;
  const speakerKey = speaker?.trim() || '';
  const key = speakerKey
    ? `speaker:${speakerKey}|${lang}|${speed}|${clean}`
    : `${voiceProfile}|${lang}|${speed}|${clean}`;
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
        // Card A/B / 7-agent Listen: registry eleven_v4 (same cast as studio-mix).
        // Comparative desks still resolve via server comparative cast → multilingual_v2 fallback chain.
        modelId: ELEVENLABS_STUDIO_MODEL_ID,
        ...(speakerKey
          ? {
              speaker: speakerKey,
              voiceName: geminiVoiceNameForSpeaker(speakerKey),
              ...(registryVoice && !isComparativeDesk
                ? { voiceId: registryVoice.elevenLabsVoiceId }
                : {}),
            }
          : {}),
      }),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as HadithTtsResponse;
    if (!payload?.audioBase64) return null;
    const url = base64ToObjectUrl(payload.audioBase64, payload.mimeType || 'audio/mpeg');
    audioUrlMemoryCache.set(key, url);
    return url;
  } catch {
    return null;
  }
}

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
 * - When starting at line `i` (default 0):
 *   1. Requests TTS ONLY for line `i`.
 *   2. Starts playing line `i`.
 *   3. As soon as line `i` starts playing (`onStarted`), triggers background prefetch for line `i + 1` ONLY and waits until line `i` completes (`onEnded`).
 *   4. When line `i` completes (`onEnded`), immediately plays the prefetched line `i + 1` (which in turn prefetches `i + 2`), continuing until all lines finish.
 */
export class LineByLineTtsController {
  private state: LineByLineSessionState = {
    sessionId: null,
    lines: [],
    lineSpeakers: [],
    lineSourceIndices: [],
    sourceStartLineIndices: [],
    currentIndex: -1,
    status: 'idle',
    lang: 'en',
    voiceProfile: 'tariq',
    speed: 1,
    prefetchedIndices: [],
    requestedIndices: [],
  };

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
    const speaker = lineSpeakers[index] ?? null;

    if (!this.state.requestedIndices.includes(index)) {
      this.emit({
        requestedIndices: [...this.state.requestedIndices, index],
      });
    }

    const promise = this.deps
      .fetchLineAudio(lineText, lang, voiceProfile, speed, speaker)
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
      });

    this.prefetchPromises.set(index, promise);
    return promise;
  }

  async startSession(input: {
    sessionId: string;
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
    const rawItems = (input.lines ?? splitTextIntoSpeechLines(input.text ?? '')).map(
      (text, i) => ({
        text: text ?? '',
        speaker: input.lineSpeakers?.[i],
      }),
    );
    if (rawItems.length === 0) return;

    const expanded = expandSpeakerTurnsToSpeechLines(rawItems);
    const lines = expanded.lines;
    if (lines.length === 0) return;

    const token = ++this.runToken;
    this.prefetchPromises.clear();
    this.resolvedUrls.clear();

    // Map caller's startIndex (pre-expand turn/line) onto the first speakable chunk.
    // Never fall back to using the source index as a flattened chunk index.
    const startIndex = resolveSpeechStartChunkIndex(
      expanded.turnStartLineIndices,
      input.startIndex ?? 0,
      lines.length,
    );
    const lineSpeakers = expanded.lineSpeakers;
    this.emit({
      sessionId: input.sessionId,
      lines,
      lineSpeakers,
      lineSourceIndices: expanded.lineTurnIndices,
      sourceStartLineIndices: expanded.turnStartLineIndices,
      currentIndex: startIndex,
      status: 'loading',
      lang: input.lang,
      voiceProfile: input.voiceProfile ?? 'tariq',
      speed: input.speed ?? 1,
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

    // Step 1: Load ONLY the current line `index` (if not already prefetched)
    const src = await this.ensureLineFetch(index, token);
    if (token !== this.runToken) return;

    if (!src) {
      // Fallback to browser SpeechSynthesis for this line if audio URL is unavailable.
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
          // Prefetch next line `index + 1` as soon as current line starts reading
          if (index + 1 < this.state.lines.length) {
            void this.ensureLineFetch(index + 1, token);
          }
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
      // No audio for this line — settle shared transport and end the session.
      this.deps.stopCurrent();
      this.emit({
        status: 'idle',
        currentIndex: -1,
        sessionId: null,
        lines: [],
        lineSpeakers: [],
        lineSourceIndices: [],
        sourceStartLineIndices: [],
        prefetchedIndices: [],
        requestedIndices: [],
      });
      return;
    }

    this.speechFallbackActive = false;
    const audioId = `line-tts:${this.state.sessionId}:${index}`;

    // Step 2: Start playing line `index`. Inside `onStarted`, prefetch ONLY line `index + 1` and wait until `onEnded`.
    await this.deps.playAudioLine(
      audioId,
      src,
      () => {
        if (token !== this.runToken) return;
        this.emit({
          currentIndex: index,
          status: 'playing',
        });
        if (index + 1 < this.state.lines.length) {
          void this.ensureLineFetch(index + 1, token);
        }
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
    // Prefetch the immediate next line at the new rate while current finishes.
    if (keep >= 0 && keep + 1 < this.state.lines.length) {
      void this.ensureLineFetch(keep + 1, this.runToken);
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
    await this.playLineAtIndex(index, token);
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
      currentIndex: -1,
      status: 'idle',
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

  return {
    ...snapshot,
    active: isMatchingSession && snapshot.status !== 'idle',
    status: effectiveStatus,
    isLoadingAudio: isMatchingSession && effectiveStatus === 'loading',
    isPlaying: isMatchingSession && effectiveStatus === 'playing',
    isLoadingSession,
    isPlayingSession,
    /** Original caller item (paragraph / lesson / turn) for the active speech chunk. */
    currentSourceIndex,
    currentLineText:
      isMatchingSession && snapshot.currentIndex >= 0
        ? snapshot.lines[snapshot.currentIndex] ?? null
        : null,
    nextLineReady:
      isMatchingSession &&
      snapshot.currentIndex >= 0 &&
      snapshot.prefetchedIndices.includes(snapshot.currentIndex + 1),
    start: (opts: Parameters<LineByLineTtsController['startSession']>[0]) =>
      sharedLineTts.startSession(opts),
    pause: () => sharedLineTts.pause(),
    stop: () => sharedLineTts.stop(),
    setSpeed: (speed: HadithPlaybackSpeed) => sharedLineTts.setSpeed(speed),
    jumpToLine: (idx: number) => sharedLineTts.jumpToLine(idx),
    jumpToSource: (sourceIdx: number) => sharedLineTts.jumpToSource(sourceIdx),
  };
}
