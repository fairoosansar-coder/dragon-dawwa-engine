/**
 * Dedicated Live Acoustic Studio analyser for Card A/B LBL playback.
 *
 * Never attaches MediaElementSource / AnalyserNode to the shared recitation
 * HTMLAudioElement (see lib/audio.ts). Instead mirrors the shared element's
 * currentSrc onto a private muted <audio> that owns the Web Audio graph.
 *
 * One AudioContext for the whole studio — Card A/B may mount multiple
 * LiveFrequencyBars (desktop + phone), so consumers are ref-counted.
 */

import { getSharedAudioElement } from '../../lib/audio.ts';

type Graph = {
  ctx: AudioContext;
  analyser: AnalyserNode;
  source: MediaElementAudioSourceNode;
  mute: GainNode;
  el: HTMLAudioElement;
};

let graph: Graph | null = null;
let lastSrc = '';
let consumers = 0;

function ensureGraph(): Graph | null {
  if (typeof window === 'undefined') return null;
  if (graph) return graph;
  const Ctx =
    window.AudioContext
    || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  const el = new Audio();
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.muted = true;
  el.volume = 0;
  const ctx = new Ctx();
  const source = ctx.createMediaElementSource(el);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.72;
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(analyser);
  analyser.connect(mute);
  mute.connect(ctx.destination);
  graph = { ctx, analyser, source, mute, el };
  return graph;
}

function pauseMirror(): void {
  if (graph && !graph.el.paused) graph.el.pause();
}

/**
 * Acquire / release a consumer of the dedicated studio LBL mirror analyser.
 * Pass `active=true` while bars should read spectrum; `false` to release.
 * Returns the shared AnalyserNode while any consumer is active.
 */
export function getStudioLblAnalyser(active: boolean): AnalyserNode | null {
  if (typeof window === 'undefined') return null;

  if (!active) {
    if (consumers > 0) consumers -= 1;
    if (consumers <= 0) {
      consumers = 0;
      pauseMirror();
    }
    return consumers > 0 && graph ? graph.analyser : null;
  }

  consumers += 1;
  const shared = getSharedAudioElement();
  const g = ensureGraph();
  if (!g || !shared) return null;

  void g.ctx.resume();
  const src = shared.currentSrc || shared.src || '';
  if (!src) {
    pauseMirror();
    return g.analyser;
  }

  if (src !== lastSrc) {
    lastSrc = src;
    try {
      g.el.src = src;
    } catch {
      return g.analyser;
    }
  }

  // Keep the muted mirror roughly in sync with audible LBL playback.
  try {
    const drift = Math.abs((g.el.currentTime || 0) - (shared.currentTime || 0));
    if (drift > 0.35 && Number.isFinite(shared.currentTime)) {
      g.el.currentTime = Math.max(0, shared.currentTime);
    }
  } catch {
    /* seek races while loading */
  }

  if (!shared.paused && g.el.paused) {
    void g.el.play().catch(() => {
      /* autoplay / decode races — analyser falls back to idle bars */
    });
  } else if (shared.paused && !g.el.paused) {
    g.el.pause();
  }

  return g.analyser;
}

/** Sync mirror while at least one consumer is active (no acquire/release). */
export function peekStudioLblAnalyser(): AnalyserNode | null {
  if (!graph || consumers <= 0 || typeof window === 'undefined') return null;
  const shared = getSharedAudioElement();
  if (!shared) return graph.analyser;
  void graph.ctx.resume();
  const src = shared.currentSrc || shared.src || '';
  if (src && src !== lastSrc) {
    lastSrc = src;
    try {
      graph.el.src = src;
    } catch {
      return graph.analyser;
    }
  }
  try {
    const drift = Math.abs((graph.el.currentTime || 0) - (shared.currentTime || 0));
    if (drift > 0.35 && Number.isFinite(shared.currentTime)) {
      graph.el.currentTime = Math.max(0, shared.currentTime);
    }
  } catch {
    /* ignore */
  }
  if (!shared.paused && graph.el.paused) {
    void graph.el.play().catch(() => {});
  } else if (shared.paused && !graph.el.paused) {
    graph.el.pause();
  }
  return graph.analyser;
}

/** Test helper — whether the dedicated mirror graph has been created. */
export function studioLblAnalyserReadyForTests(): boolean {
  return Boolean(graph?.analyser);
}
