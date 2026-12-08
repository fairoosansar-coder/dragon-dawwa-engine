/**
 * Singleton studio AudioBus — one <audio> element, one sound at a time.
 * Does not change the /api/tts request/response contract; callers pass fetchAudio.
 */
import type { CastKey } from './types.ts';
import { CAST } from './cast.ts';

export type AudioChannel = 'broadcast' | 'summary' | 'preview';
export type BusPlaybackState = 'idle' | 'preparing' | 'speaking' | 'paused';

export interface BusSnapshot {
  state: BusPlaybackState;
  channel: AudioChannel | null;
  key: string | null;
  currentTime: number;
  duration: number;
  analysing: boolean;
}

type Listener = (s: BusSnapshot) => void;

const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

function emptySnapshot(): BusSnapshot {
  return {
    state: 'idle',
    channel: null,
    key: null,
    currentTime: 0,
    duration: NaN,
    analysing: false,
  };
}

class AudioBusImpl {
  private audio: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private listeners = new Set<Listener>();
  private snap: BusSnapshot = emptySnapshot();
  private timeTimer: number | null = null;
  private speechWatch: number | null = null;
  private generation = 0;
  private usingSpeech = false;

  get analyser(): AnalyserNode | null {
    return this.usingSpeech ? null : this.analyserNode;
  }

  get state(): BusPlaybackState {
    return this.snap.state;
  }

  get channel(): AudioChannel | null {
    return this.snap.channel;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.snap);
    return () => this.listeners.delete(fn);
  }

  private emit(partial: Partial<BusSnapshot>) {
    this.snap = { ...this.snap, ...partial };
    for (const fn of this.listeners) fn(this.snap);
  }

  private ensureAudio(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const el = new Audio();
    el.preload = 'auto';
    el.addEventListener('ended', () => {
      this.stopTimeTick();
      this.emit({ state: 'idle', currentTime: 0, key: null, channel: null, analysing: false });
    });
    this.audio = el;
    return el;
  }

  private ensureGraph(el: HTMLAudioElement) {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
    }
    void this.ctx.resume();
    if (!this.source) {
      this.source = this.ctx.createMediaElementSource(el);
      this.analyserNode = this.ctx.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.75;
      this.source.connect(this.analyserNode);
      this.analyserNode.connect(this.ctx.destination);
    }
  }

  private startTimeTick(el: HTMLAudioElement) {
    this.stopTimeTick();
    this.timeTimer = window.setInterval(() => {
      this.emit({
        currentTime: el.currentTime || 0,
        duration: Number.isFinite(el.duration) ? el.duration : NaN,
      });
    }, 250);
  }

  private stopTimeTick() {
    if (this.timeTimer != null) {
      window.clearInterval(this.timeTimer);
      this.timeTimer = null;
    }
    if (this.speechWatch != null) {
      window.clearInterval(this.speechWatch);
      this.speechWatch = null;
    }
  }

  private stopSpeech() {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    this.usingSpeech = false;
  }

  pause(): void {
    const el = this.audio;
    if (el && !el.paused) el.pause();
    if (this.usingSpeech && typeof window !== 'undefined') window.speechSynthesis.pause();
    this.stopTimeTick();
    if (this.snap.state === 'speaking' || this.snap.state === 'preparing') {
      this.emit({ state: 'paused' });
    }
  }

  resume(): void {
    const el = this.audio;
    if (this.usingSpeech && typeof window !== 'undefined') {
      window.speechSynthesis.resume();
      this.emit({ state: 'speaking', analysing: false });
      return;
    }
    if (el && el.paused && el.src) {
      void el.play().then(() => {
        this.emit({ state: 'speaking', analysing: Boolean(this.analyserNode) });
        this.startTimeTick(el);
      });
    }
  }

  pauseAll(): void {
    this.pause();
    this.stopSpeech();
  }

  seek(sec: number): void {
    const el = this.audio;
    if (!el || this.usingSpeech) return;
    el.currentTime = Math.max(0, sec);
    this.emit({ currentTime: el.currentTime });
  }

  preload(key: string, fetchAudio: () => Promise<string>): void {
    if (cache.has(key) || pending.has(key)) return;
    const p = fetchAudio()
      .then(b64 => {
        cache.set(key, b64);
        pending.delete(key);
        return b64;
      })
      .catch(err => {
        pending.delete(key);
        throw err;
      });
    pending.set(key, p);
  }

  async play(
    channel: AudioChannel,
    key: string,
    fetchAudio: () => Promise<string>,
    opts?: { speaker?: CastKey; speechText?: string },
  ): Promise<void> {
    const gen = ++this.generation;
    this.stopSpeech();
    const el = this.ensureAudio();
    el.pause();

    this.emit({
      state: 'preparing',
      channel,
      key,
      currentTime: 0,
      duration: NaN,
      analysing: false,
    });

    let b64 = cache.get(key);
    if (!b64) {
      const inflight = pending.get(key);
      try {
        b64 = inflight ? await inflight : await fetchAudio();
        cache.set(key, b64);
      } catch {
        if (gen !== this.generation) return;
        await this.speakText(channel, key, opts?.speechText || 'Voice unavailable.', opts?.speaker);
        return;
      }
    }
    if (gen !== this.generation) return;

    try {
      this.ensureGraph(el);
      el.src = `data:audio/wav;base64,${b64}`;
      await el.play();
      if (gen !== this.generation) return;
      this.usingSpeech = false;
      this.emit({
        state: 'speaking',
        channel,
        key,
        analysing: Boolean(this.analyserNode),
        duration: Number.isFinite(el.duration) ? el.duration : NaN,
      });
      this.startTimeTick(el);
    } catch {
      if (gen !== this.generation) return;
      await this.speakText(channel, key, opts?.speechText || 'Voice unavailable.', opts?.speaker);
    }
  }

  /** Speak via speechSynthesis (preview / TTS failure). Keeps speechSynthesis fallback behaviour. */
  async speakText(channel: AudioChannel, key: string, text: string, speaker?: CastKey): Promise<void> {
    const gen = ++this.generation;
    this.stopSpeech();
    this.ensureAudio().pause();
    if (gen !== this.generation) return;
    const cast = CAST[speaker ?? 'Narrator'];
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      this.emit({ state: 'idle', channel: null, key: null });
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.pitch = cast.pitch;
    utter.rate = cast.rate;
    this.usingSpeech = true;
    this.emit({ state: 'speaking', channel, key, analysing: false, duration: NaN });
    await new Promise<void>(resolve => {
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
    if (gen !== this.generation) return;
    this.usingSpeech = false;
    this.emit({ state: 'idle', channel: null, key: null, analysing: false });
  }
}

export const audioBus = new AudioBusImpl();

/** Fetch helper matching existing POST /api/tts contract — do not change body shape. */
export async function fetchStudioTts(text: string, speaker: string): Promise<string> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, speaker }),
  });
  if (!res.ok) throw new Error(`tts ${res.status}`);
  const data = (await res.json()) as { audioBase64?: string };
  if (!data.audioBase64) throw new Error('tts missing audioBase64');
  return data.audioBase64;
}
