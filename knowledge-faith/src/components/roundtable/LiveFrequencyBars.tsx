import { useEffect, useRef } from 'react';
import { audioBus } from './audioBus.ts';

/**
 * Frequency bars for Live Acoustic Studio teleprompters.
 * Prefers the Roundtable audioBus AnalyserNode when available; otherwise runs a
 * detached Web Audio AnalyserNode + soft oscillator (never attaches to the shared
 * LBL HTMLAudioElement — see lib/audio.ts).
 */
export function LiveFrequencyBars({
  active,
  barCount = 32,
  gold = false,
  className = '',
  testId = 'live-frequency-bars',
}: {
  active: boolean;
  barCount?: number;
  /** Gold resonance for ar-XA / Arabic scripture segments. */
  gold?: boolean;
  className?: string;
  testId?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const localRef = useRef<{
    ctx: AudioContext;
    analyser: AnalyserNode;
    osc: OscillatorNode;
    gain: GainNode;
    lfo: OscillatorNode;
    lfoGain: GainNode;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext('2d');
    if (!g) return;

    let raf = 0;
    let phase = 0;
    const prefersReduce =
      typeof matchMedia === 'function'
      && matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ensureLocal = () => {
      if (localRef.current || typeof window === 'undefined') return localRef.current;
      const Ctx =
        window.AudioContext
        || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 110;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 2.4;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.012;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      osc.connect(gain);
      gain.connect(analyser);
      // Analyser only — never route local oscillator to speakers.
      osc.start();
      lfo.start();
      localRef.current = { ctx, analyser, osc, gain, lfo, lfoGain };
      return localRef.current;
    };

    const bins = new Uint8Array(128);
    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      g.clearRect(0, 0, w, h);
      const busAn = audioBus.analyser;
      let levels: number[] = [];

      if (active && busAn && !prefersReduce) {
        busAn.getByteFrequencyData(bins);
        for (let i = 0; i < barCount; i++) {
          const idx = 2 + Math.floor((i / barCount) * 40);
          levels.push(bins[idx]! / 255);
        }
      } else if (active && !prefersReduce) {
        const local = ensureLocal();
        if (local) {
          void local.ctx.resume();
          local.gain.gain.setTargetAtTime(0.018, local.ctx.currentTime, 0.05);
          local.analyser.getByteFrequencyData(bins);
          for (let i = 0; i < barCount; i++) {
            const idx = 2 + Math.floor((i / barCount) * 40);
            const base = bins[idx]! / 255;
            const wobble = 0.35 + 0.65 * Math.abs(Math.sin(phase + i * 0.37));
            levels.push(Math.min(1, Math.max(base, wobble * 0.55)));
          }
        } else {
          for (let i = 0; i < barCount; i++) {
            levels.push(0.25 + 0.55 * Math.abs(Math.sin(phase + i * 0.4)));
          }
        }
      } else {
        if (localRef.current) {
          localRef.current.gain.gain.setTargetAtTime(
            0.0001,
            localRef.current.ctx.currentTime,
            0.08,
          );
        }
        for (let i = 0; i < barCount; i++) {
          levels.push(0.12 + (i % 3) * 0.03);
        }
      }

      const gap = 2;
      const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);
      for (let i = 0; i < barCount; i++) {
        const amp = levels[i] ?? 0.15;
        const barH = Math.max(3, amp * (h - 4));
        const x = i * (barW + gap);
        const y = h - barH;
        g.fillStyle = gold
          ? `rgba(232, 197, 71, ${0.35 + amp * 0.55})`
          : `rgba(167, 243, 208, ${0.28 + amp * 0.5})`;
        g.fillRect(x, y, barW, barH);
      }

      phase += active ? 0.12 : 0.02;
      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(raf);
      const local = localRef.current;
      if (local) {
        try {
          local.osc.stop();
          local.lfo.stop();
          void local.ctx.close();
        } catch {
          /* ignore teardown races */
        }
        localRef.current = null;
      }
    };
  }, [active, barCount, gold]);

  return (
    <canvas
      ref={canvasRef}
      width={320}
      height={48}
      data-testid={testId}
      data-active={active ? 'true' : 'false'}
      data-gold={gold ? 'true' : 'false'}
      className={`h-12 w-full max-w-full ${className}`}
      aria-hidden
    />
  );
}
