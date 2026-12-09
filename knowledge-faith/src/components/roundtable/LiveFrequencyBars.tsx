import { useEffect, useRef } from 'react';
import { getStudioLblAnalyser, peekStudioLblAnalyser } from './studioLblAnalyser.ts';

/**
 * Frequency bars for Live Acoustic Studio teleprompters.
 * Analyses the dedicated studio LBL mirror AnalyserNode (never the shared
 * recitation HTMLAudioElement — see lib/audio.ts + studioLblAnalyser).
 * One persistent AudioContext is shared across Card A/B mounts; gold/active
 * flips only retint the canvas — they do not recreate the Web Audio graph.
 * When no mirror spectrum is available yet, draws a soft CSS-cadence idle pulse.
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
  const goldRef = useRef(gold);
  const activeRef = useRef(active);
  goldRef.current = gold;
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext('2d');
    if (!g) return;

    let raf = 0;
    let phase = 0;
    let acquired = false;
    const prefersReduce =
      typeof matchMedia === 'function'
      && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bins = new Uint8Array(128);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      g.clearRect(0, 0, w, h);
      const playing = activeRef.current && !prefersReduce;
      if (playing && !acquired) {
        getStudioLblAnalyser(true);
        acquired = true;
      } else if (!playing && acquired) {
        getStudioLblAnalyser(false);
        acquired = false;
      }

      const analyser = peekStudioLblAnalyser();
      let levels: number[] = [];
      let fromMirror = false;

      if (analyser && playing) {
        analyser.getByteFrequencyData(bins);
        let energy = 0;
        for (let i = 0; i < barCount; i++) {
          const idx = 2 + Math.floor((i / barCount) * 40);
          const v = bins[idx]! / 255;
          energy += v;
          levels.push(v);
        }
        fromMirror = energy / Math.max(1, barCount) > 0.04;
      }

      if (!fromMirror) {
        // Cadence pulse while preparing / before mirror sync — not an unrelated oscillator graph.
        for (let i = 0; i < barCount; i++) {
          const pulse = playing
            ? 0.18 + 0.35 * Math.abs(Math.sin(phase + i * 0.33))
            : 0.1 + (i % 3) * 0.025;
          levels[i] = pulse;
        }
      }

      const gap = 2;
      const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);
      const useGold = goldRef.current;
      for (let i = 0; i < barCount; i++) {
        const amp = levels[i] ?? 0.15;
        const barH = Math.max(3, amp * (h - 4));
        const x = i * (barW + gap);
        const y = h - barH;
        g.fillStyle = useGold
          ? `rgba(232, 197, 71, ${0.35 + amp * 0.55})`
          : `rgba(167, 243, 208, ${0.28 + amp * 0.5})`;
        g.fillRect(x, y, barW, barH);
      }

      phase += playing ? 0.12 : 0.02;
      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(raf);
      if (acquired) getStudioLblAnalyser(false);
    };
    // gold/active read via refs — remounting would churn consumers on Arabic flips.
  }, [barCount]);

  return (
    <canvas
      ref={canvasRef}
      width={320}
      height={48}
      data-testid={testId}
      data-active={active ? 'true' : 'false'}
      data-gold={gold ? 'true' : 'false'}
      data-analyser="studio-lbl-mirror"
      className={`h-12 w-full max-w-full ${className}`}
      aria-hidden
    />
  );
}
