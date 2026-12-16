/**
 * Dedicated Live Acoustic Studio analyser for Card A/B LBL playback.
 *
 * Never attaches MediaElementSource / AnalyserNode to the shared recitation
 * HTMLAudioElement (see lib/audio.ts). Instead mirrors the shared element's
 * currentSrc onto a private <audio> that owns the Web Audio graph. Stored
 * Bayan masters supply their playing element as the source for that same mirror.
 *
 * The mirror element stays unmuted so MediaElementSource feeds real samples
 * into the AnalyserNode; speaker silence comes from a GainNode at 0.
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
  let ctx: AudioContext | undefined;
  try {
    const el = new Audio();
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    // Unmuted + full volume so createMediaElementSource receives real samples.
    // Audible output is silenced only via the GainNode below (never el.muted /
    // el.volume — those scale the analyser input to zero in Chromium).
    el.muted = false;
    el.volume = 1;
    ctx = new Ctx();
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
  } catch {
    // A browser may deny audio analysis or exhaust its context limit. Playback owns a separate element.
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    return null;
  }
}

function pauseMirror(): void {
  if (graph && !graph.el.paused) graph.el.pause();
}

/** Keep mirror src / rate / time / play state aligned with shared LBL audio. */
function syncMirrorFromShared(shared: HTMLAudioElement, g: Graph, tolerance = 0.35, snap = false): void {
  const src = shared.currentSrc || shared.src || '';
  if (!src) {
    pauseMirror();
    return;
  }

  if (src !== lastSrc) {
    lastSrc = src;
    try {
      g.el.src = src;
    } catch {
      return;
    }
  }

  // Match studio speed — otherwise the mirror drifts past the 0.35s seek window.
  try {
    const rate = Number.isFinite(shared.playbackRate) && shared.playbackRate > 0
      ? shared.playbackRate
      : 1;
    if (g.el.playbackRate !== rate) g.el.playbackRate = rate;
  } catch {
    /* ignore */
  }

  try {
    const drift = Math.abs((g.el.currentTime || 0) - (shared.currentTime || 0));
    if ((snap || (!g.el.seeking && drift > tolerance)) && Number.isFinite(shared.currentTime)) {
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
}

/** Unlock Web Audio in the Play gesture, before the asynchronous studio audio arrives. */
export function prepareStudioVoiceAnalyser(): void {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = ensureGraph();
  if (g?.ctx.state === 'suspended') void g.ctx.resume().catch(() => {});
}

/**
 * Acquire / release a consumer of the dedicated studio LBL mirror analyser.
 * Pass `active=true` while bars should read spectrum; `false` to release.
 * Returns the shared AnalyserNode while any consumer is active.
 */
export function getStudioLblAnalyser(active: boolean, master?: HTMLAudioElement | null): AnalyserNode | null {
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
  const shared = master ?? getSharedAudioElement();
  const g = ensureGraph();
  if (!g || !shared) return null;

  if (g.ctx.state === 'suspended') void g.ctx.resume().catch(() => {});
  syncMirrorFromShared(shared, g);
  return g.analyser;
}

/** Sync mirror while at least one consumer is active (no acquire/release). */
export function peekStudioLblAnalyser(master?: HTMLAudioElement | null): AnalyserNode | null;
export function peekStudioLblAnalyser(master: HTMLAudioElement, aligned: true, snap?: boolean): AnalyserNode | 'realigning' | null;
export function peekStudioLblAnalyser(
  master?: HTMLAudioElement | null, aligned = false, snap = false,
): AnalyserNode | 'realigning' | null {
  if (!graph || consumers <= 0 || typeof window === 'undefined') return null;
  const shared = master ?? getSharedAudioElement();
  if (!shared) {
    pauseMirror();
    return null;
  }
  if (graph.ctx.state === 'suspended') void graph.ctx.resume().catch(() => {});
  syncMirrorFromShared(shared, graph, aligned ? 0.085 : 0.35, snap);
  if (aligned) {
    const mirror = graph.el;
    if (graph.ctx.state !== 'running' || mirror.error || mirror.paused
        || !mirror.currentSrc || mirror.currentSrc !== (shared.currentSrc || shared.src)) return null;
    // Only a clock correction on the same, running stream can bridge the last measured voice sample.
    if (mirror.seeking || Math.abs(mirror.currentTime - shared.currentTime) > 0.12) return 'realigning';
    if (mirror.readyState < 2) return null;
  }
  return graph.analyser;
}

/** Test helper — whether the dedicated mirror graph has been created. */
export function studioLblAnalyserReadyForTests(): boolean {
  return Boolean(graph?.analyser);
}
