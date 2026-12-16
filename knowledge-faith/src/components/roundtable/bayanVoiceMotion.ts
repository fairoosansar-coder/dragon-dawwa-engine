import { createContext, useContext, useEffect, useMemo, type RefObject } from 'react';
import { getStudioLblAnalyser, peekStudioLblAnalyser } from './studioLblAnalyser.ts';

export interface BayanVoiceMotion {
  level: number;
  low: number;
  mid: number;
  high: number;
  attack: number;
}

const silent: BayanVoiceMotion = { level: 0, low: 0, mid: 0, high: 0, attack: 0 };
type Reader = (timeMs: number) => BayanVoiceMotion;
export const BayanVoiceContext = createContext<Reader>(() => silent);
export const useBayanVoiceMotion = () => useContext(BayanVoiceContext);

function band(bins: Uint8Array, hzPerBin: number, startHz: number, endHz: number): number {
  const start = Math.max(1, Math.floor(startHz / hzPerBin));
  const end = Math.min(bins.length, Math.max(start + 1, Math.ceil(endHz / hzPerBin)));
  if (start >= end) return 0;
  let sum = 0;
  let peak = 0;
  for (let i = start; i < end; i++) {
    sum += bins[i];
    peak = Math.max(peak, bins[i]);
  }
  return (0.6 * peak + 0.4 * sum / (end - start)) / 255;
}

/** The time signal supplies loudness; the spectrum describes where the voice resonates. */
export function measureBayanVoice(
  samples: Uint8Array, bins: Uint8Array, hzPerBin: number,
  previous: BayanVoiceMotion, deltaMs: number,
): BayanVoiceMotion {
  let squares = 0;
  for (const sample of samples) {
    const amplitude = (sample - 128) / 128;
    squares += amplitude * amplitude;
  }
  const rms = Math.sqrt(squares / samples.length);
  const target = Math.pow(Math.min(1, Math.max(0, (rms - 0.005) / 0.32)), 0.72);
  const smoothing = 1 - Math.exp(-deltaMs / (target > previous.level ? 30 : 88));
  const level = previous.level + (target - previous.level) * smoothing;
  if (level < 0.003 && !target) return silent;
  return {
    level,
    low: level * band(bins, hzPerBin, 80, 500),
    mid: level * band(bins, hzPerBin, 500, 2300),
    high: level * band(bins, hzPerBin, 2300, 8000),
    attack: Math.max(previous.attack * Math.exp(-deltaMs / 82), Math.min(1, Math.max(0, target - previous.level) * 2.3)),
  };
}

/** Hold and ease down the speech envelope across brief mirror realignment seeks. */
export function decayBayanVoice(previous: BayanVoiceMotion, deltaMs: number): BayanVoiceMotion {
  const decay = Math.exp(-deltaMs / 88);
  const level = previous.level * decay;
  if (level < 0.003) return silent;
  return {
    level,
    low: previous.low * decay,
    mid: previous.mid * decay,
    high: previous.high * decay,
    attack: previous.attack * Math.exp(-deltaMs / 82),
  };
}

/** Both canvases sample the same playback element and envelope once per animation frame. */
export function useBayanPlaybackMotion(
  active: boolean, source: () => HTMLAudioElement | null, stage: RefObject<HTMLDivElement | null>,
): Reader {
  const meter = useMemo(() => {
    let acquired = false;
    let canSample = false;
    let lastTime = -1;
    let lastMedia: HTMLAudioElement | null = null;
    let lastUrl = '';
    let frame = silent;
    let samples = new Uint8Array(0);
    let bins = new Uint8Array(0);
    function stop() {
      if (acquired) getStudioLblAnalyser(false);
      acquired = false;
      frame = silent;
      lastTime = -1;
      lastMedia = null;
      lastUrl = '';
    }
    function read(time: number) {
      if (!active || !canSample || document.hidden) return silent;
      const media = source();
      if (!media || media.paused || media.ended || media.seeking || media.muted || media.volume === 0) {
        stop();
        return silent;
      }
      const url = media.currentSrc || media.src;
      if (lastMedia !== media || lastUrl !== url) {
        frame = silent;
        lastTime = -1;
        lastMedia = media;
        lastUrl = url;
      }
      if (time === lastTime) return frame;
      const delta = lastTime < 0 ? 16 : Math.max(0, Math.min(200, time - lastTime));
      lastTime = time;
      if (!acquired) {
        getStudioLblAnalyser(true, media);
        acquired = true;
      }
      const analyser = peekStudioLblAnalyser(media, true);
      if (!analyser) {
        frame = decayBayanVoice(frame, delta);
        return frame;
      }
      if (samples.length !== analyser.fftSize) {
        samples = new Uint8Array(analyser.fftSize);
        bins = new Uint8Array(analyser.frequencyBinCount);
      }
      analyser.getByteTimeDomainData(samples);
      analyser.getByteFrequencyData(bins);
      frame = measureBayanVoice(samples, bins, analyser.context.sampleRate / analyser.fftSize, frame, delta);
      return frame;
    }
    function setVisible(visible: boolean) {
      canSample = visible;
      if (!visible) stop();
    }
    return { read, setVisible };
  }, [active, source]);

  useEffect(() => {
    if (!active) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const visible = new Set<Element>();
    const sync = () => meter.setVisible(visible.size > 0 && !motion.matches && !document.hidden);
    // The meter serves two independent canvases. Stop its muted decoder only when both leave view.
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      sync();
    });
    stage.current?.querySelectorAll('.bayan-emblem canvas, canvas.bayan-breeze-wave')
      .forEach(canvas => observer.observe(canvas));
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      meter.setVisible(false);
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [active, meter, stage]);
  return meter.read;
}
