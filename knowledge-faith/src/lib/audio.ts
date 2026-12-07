import { useSyncExternalStore } from 'react';

/** One shared recitation element. Episode and generated narration register separately and must not overlap it. */
export type AudioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error' | 'unavailable';

interface Playable {
  src: string;
  paused: boolean;
  preload: string;
  playbackRate?: number;
  play: () => Promise<void>;
  pause: () => void;
  addEventListener: (type: string, listener: () => void) => void;
}

let media: Playable | null = null;
let bound = false;
let currentId: string | null = null;
let status: AudioStatus = typeof Audio === 'undefined' ? 'unavailable' : 'idle';
let currentTime = 0;
let duration = 0;
let desiredPlaybackRate = 1;
let continuation: (() => void) | null = null;
let externalStop: (() => void) | null = null;
/** Fired only from claimPlayback — not from shared-element resume via start()/stopOthers(). */
let ownershipLost: (() => void) | null = null;
/** Bumped on every start() so ended-handoff settle can detect a real next clip. */
let startGeneration = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(l => l());
}

function setStatus(next: AudioStatus) {
  status = next;
  emit();
}

function setClock(time: number, length: number) {
  const nextTime = Number.isFinite(time) && time > 0 ? time : 0;
  const nextLength = Number.isFinite(length) && length > 0 ? length : 0;
  if (nextTime === currentTime && nextLength === duration) return;
  currentTime = nextTime;
  duration = nextLength;
  emit();
}

function bind(audio: Playable) {
  if (bound) return;
  bound = true;
  audio.preload = 'none';
  audio.addEventListener('waiting', () => {
    if (currentId && status !== 'error') setStatus('loading');
  });
  audio.addEventListener('playing', () => {
    if (currentId) setStatus('playing');
  });
  audio.addEventListener('pause', () => {
    if (!currentId || status === 'error' || status === 'unavailable') return;
    // Natural end fires `pause` before `ended`. Let the ended handler own
    // line-advance so Play/Pause UI does not flicker mid-playlist.
    const ended = Boolean((audio as Playable & { ended?: boolean }).ended);
    if (ended) return;
    setStatus('paused');
  });
  audio.addEventListener('ended', () => {
    const next = continuation;
    continuation = null;
    if (next) {
      // Keep ownership through the handoff so controllers do not treat the gap as a user pause.
      const handoffGen = startGeneration;
      setStatus('loading');
      next();
      // Last-clip continuations (LBL idle, QuranReader final verse) often do not call
      // playAudio/start. Restore a terminal status once it is clear no next clip began.
      setTimeout(() => {
        if (startGeneration !== handoffGen) return;
        if (status !== 'loading') return;
        setStatus(currentId ? 'paused' : 'idle');
      }, 0);
      return;
    }
    setStatus('paused');
  });
  audio.addEventListener('error', () => {
    if (currentId) setStatus('error');
  });
  const timed = audio as Playable & { currentTime?: number; duration?: number };
  const readClock = () => setClock(Number(timed.currentTime) || 0, Number(timed.duration) || 0);
  audio.addEventListener('timeupdate', readClock);
  audio.addEventListener('durationchange', readClock);
  audio.addEventListener('loadedmetadata', readClock);
}

function element(): Playable | null {
  if (media) return media;
  if (typeof Audio === 'undefined') return null;
  media = new Audio();
  bind(media);
  return media;
}

function pauseDocumentMedia(except?: EventTarget) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('audio, video').forEach(node => {
    if (node !== except) (node as HTMLMediaElement).pause();
  });
}

function stopOthers() {
  externalStop?.();
  // The shared recitation element is not in the document. Episode audio is stopped through externalStop.
  pauseDocumentMedia();
}

function start(then?: () => void): Promise<void> {
  const audio = element();
  if (!audio) {
    setStatus('unavailable');
    return Promise.resolve();
  }
  startGeneration += 1;
  if (then) continuation = then;
  stopOthers();
  try {
    audio.playbackRate = desiredPlaybackRate;
  } catch {
    /* ignore */
  }
  setStatus('loading');
  return audio.play().then(
    () => undefined,
    () => {
      if (currentId) setStatus('error');
    },
  );
}

export function setAudioPlaybackRate(rate: number) {
  const clean = Number.isFinite(rate) && rate >= 0.5 && rate <= 2 ? rate : 1;
  desiredPlaybackRate = clean;
  if (media) {
    try {
      media.playbackRate = clean;
    } catch {
      /* ignore */
    }
  }
  emit();
}

export function getAudioPlaybackRate(): number {
  return desiredPlaybackRate;
}

export function seekAudio(id: string, targetSeconds: number) {
  if (!media || currentId !== id) return;
  const timed = media as Playable & { currentTime?: number; duration?: number };
  const dur = Number(timed.duration) || duration;
  const safeTarget = Math.max(0, Number.isFinite(targetSeconds) ? targetSeconds : 0);
  const clamped = dur > 0 ? Math.min(dur, safeTarget) : safeTarget;
  try {
    timed.currentTime = clamped;
    setClock(clamped, dur);
  } catch {
    /* ignore */
  }
}

export function playAudio(id: string, src: string, then?: () => void): Promise<void> {
  const audio = element();
  if (!audio) {
    setStatus('unavailable');
    return Promise.resolve();
  }
  if (currentId === id && audio.paused && audio.src && status !== 'error') return start(then);
  continuation = null;
  currentId = id;
  audio.pause();
  setClock(0, 0);
  audio.src = src;
  return start(then);
}

/** Pause the current recitation and keep a queued sequential continuation. */
export function pauseAudio() {
  element()?.pause();
}

/** Stop recitation and drop any queued continuation. Used when playback is replaced. */
export function stopAudio(except?: EventTarget) {
  continuation = null;
  currentId = null;
  if (media) {
    media.pause();
    media.src = '';
  }
  setClock(0, 0);
  pauseDocumentMedia(except);
  setStatus(media || typeof Audio !== 'undefined' ? 'idle' : 'unavailable');
}

/** Stop recitation, generated narration, and every other visible player except `except`. */
export function claimPlayback(except?: EventTarget) {
  const stopEpisode = externalStop;
  const lost = ownershipLost;
  ownershipLost = null;
  stopAudio(except);
  stopEpisode?.();
  // Shared-element owners (line-by-line) register here — not on externalStop —
  // so resumeAudio → start → stopOthers does not pause them mid-resume.
  lost?.();
}

/** Continue the current recitation after a pause or a failed play. Keeps the queued continuation. */
export function resumeAudio() {
  const audio = element();
  if (!audio || !currentId || !audio.src) {
    setStatus(audio ? status : 'unavailable');
    return;
  }
  void start();
}

/** Episode / separate-element mix registers this so shared recitation can stop it, and the reverse. */
export function bindExternalStop(stop: (() => void) | null) {
  externalStop = stop;
}

/**
 * Shared-element owners (Studio LBL) register here. Invoked only from claimPlayback
 * when another player takes ownership — never from start()/resumeAudio stopOthers.
 */
export function bindPlaybackOwnershipLost(handler: (() => void) | null) {
  ownershipLost = handler;
}

export function installMediaForTests(audio: Playable | null) {
  media = audio;
  bound = false;
  if (audio) bind(audio);
  currentId = null;
  continuation = null;
  externalStop = null;
  ownershipLost = null;
  startGeneration = 0;
  setStatus(audio ? 'idle' : 'unavailable');
}

export function resetAudioForTests() {
  continuation = null;
  externalStop = null;
  ownershipLost = null;
  startGeneration = 0;
  currentId = null;
  if (media) {
    media.pause();
    media.src = '';
  }
  setStatus(media ? 'idle' : 'unavailable');
}

/** Test helper — current shared-audio status after play/pause/ended handoffs. */
export function peekAudioStatusForTests(): AudioStatus {
  return status;
}

/**
 * Shared HTMLAudioElement used by line-by-line TTS / recitation.
 * Do NOT attach MediaElementSource / AnalyserNode here — that permanently
 * reroutes the element and silences cross-origin Quran/Hadith CDN playback.
 * Live Studio Stage orbs use a CSS/JS cadence pulse instead.
 */
export function getSharedAudioElement(): HTMLAudioElement | null {
  const audio = element();
  if (!audio || typeof HTMLAudioElement === 'undefined') return null;
  return audio instanceof HTMLAudioElement ? audio : null;
}

export function useAudioState(): { id: string | null; playing: boolean; status: AudioStatus; currentTime: number; duration: number } {
  const snapshot = useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => `${currentId ?? ''}|${status}|${currentTime}|${duration}`,
  );
  const parts = snapshot.split('|');
  const length = Number(parts.pop());
  const time = Number(parts.pop());
  const current = parts.pop() as AudioStatus;
  const id = parts.join('|');
  return {
    id: id || null,
    playing: current === 'playing',
    status: current,
    currentTime: Number.isFinite(time) ? time : 0,
    duration: Number.isFinite(length) ? length : 0,
  };
}

export function base64ToObjectUrl(base64: string, mimeType: string): string {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}
