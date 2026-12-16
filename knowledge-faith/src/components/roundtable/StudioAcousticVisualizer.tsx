import { useEffect, useRef } from 'react';
import type { StudioCueMarkerKind } from '../../shared/research/comparative.ts';
import { getStudioLblAnalyser, peekStudioLblAnalyser } from './studioLblAnalyser.ts';
import { BayanResonanceOrb } from './BayanResonanceOrb.tsx';

export type StudioAcousticMode = 'mandala' | 'ribbon';

export interface StudioAcousticVisualizerProps {
  mode: StudioAcousticMode;
  variant?: 'bayan';
  /** Optional ink for the ribbon on a light paper surface. */
  ribbonInk?: string;
  /** Return the playing studio master when it owns playback. LBL uses the shared player. */
  getAudioSource?: () => HTMLAudioElement | null;
  active: boolean;
  /** Amber-gold palette + slower halo for ar-XA / Arabic scripture. */
  gold?: boolean;
  /**
   * Active goosebump cue marker — pulses the Astrolabe Mandala / Silk Ribbon.
   * `arabic_recitation` also implies gold resonance.
   */
  cuePulse?: StudioCueMarkerKind | null;
  /**
   * Card B speaker beam target in degrees (CSS math: 0° = east, -90° = 12:00).
   * Omit / null to hide the beam (Card A Bayan).
   */
  beamAngleDeg?: number | null;
  className?: string;
  testId?: string;
  /** Canvas CSS size hints (mandala defaults square). */
  width?: number;
  height?: number;
}

const BANDS = 64;
const BEZIER = 'cubic-bezier(0.22, 0.61, 0.36, 1)';

/** Parse cubic-bezier for smooth beam angle rotation. */
function cubicBezier(t: number, x1: number, y1: number, x2: number, y2: number): number {
  // Approximate cubic-bezier Y for unit time via Newton on X, then evaluate Y.
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  let x = t;
  for (let i = 0; i < 6; i++) {
    const xEst = ((ax * x + bx) * x + cx) * x - t;
    const d = (3 * ax * x + 2 * bx) * x + cx;
    if (Math.abs(d) < 1e-6) break;
    x -= xEst / d;
  }
  return ((ay * x + by) * x + cy) * x;
}

function lerpAngle(from: number, to: number, t: number): number {
  let d = ((to - from + 540) % 360) - 180;
  return from + d * t;
}

function sampleLevels(
  bins: Uint8Array<ArrayBuffer>,
  analyser: AnalyserNode | null,
  playing: boolean,
  phase: number,
): { levels: Float32Array; fromMirror: boolean } {
  const levels = new Float32Array(BANDS);
  let fromMirror = false;
  if (analyser && playing) {
    analyser.getByteFrequencyData(bins);
    let energy = 0;
    for (let i = 0; i < BANDS; i++) {
      const idx = 2 + Math.floor((i / BANDS) * 48);
      const v = (bins[idx] ?? 0) / 255;
      energy += v;
      levels[i] = v;
    }
    fromMirror = energy / BANDS > 0.04;
  }
  if (!fromMirror) {
    for (let i = 0; i < BANDS; i++) {
      const organic = playing
        ? 0.16 + 0.38 * Math.abs(Math.sin(phase * 0.9 + i * 0.41))
          + 0.12 * Math.abs(Math.sin(phase * 1.7 + i * 0.17))
        : 0.08 + 0.04 * Math.sin(phase * 0.35 + i * 0.22);
      levels[i] = Math.max(0.04, organic);
    }
  }
  return { levels, fromMirror };
}

/**
 * Shared Card A Bayan + Card B Podcast acoustic canvas.
 * - mandala: 64-band polar Astrolabe Resonance Mandala around Rub el Hizb star
 * - ribbon: Harmonic Calligraphic Silk Ribbon (replaces blocky EQ bars)
 */
export function StudioAcousticVisualizer(props: StudioAcousticVisualizerProps) {
  if (props.mode === 'mandala' && props.variant === 'bayan') {
    return <BayanResonanceOrb {...props} />;
  }
  return <AcousticCanvas {...props} />;
}

function AcousticCanvas({
  mode,
  active,
  ribbonInk,
  getAudioSource,
  gold = false,
  cuePulse = null,
  beamAngleDeg = null,
  className = '',
  testId = mode === 'mandala' ? 'studio-acoustic-mandala' : 'studio-acoustic-ribbon',
  width,
  height,
}: StudioAcousticVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const repaint = useRef<(() => void) | null>(null);
  const activeRef = useRef(active);
  const goldRef = useRef(gold);
  const cuePulseRef = useRef(cuePulse);
  const beamRef = useRef(beamAngleDeg);
  activeRef.current = active;
  // Arabic recitation cue forces gold resonance even when parent gold flag lags.
  goldRef.current = gold || cuePulse === 'arabic_recitation';
  cuePulseRef.current = cuePulse;
  beamRef.current = beamAngleDeg;

  const cssW = width ?? (mode === 'mandala' ? 280 : 640);
  const cssH = height ?? (mode === 'mandala' ? 280 : 56);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext('2d');
    if (!g) return;

    let raf = 0;
    let phase = 0;
    let acquired = false;
    let beamCurrent =
      typeof beamRef.current === 'number' ? beamRef.current : -90;
    let beamFrom = beamCurrent;
    let beamTo = beamCurrent;
    let beamT = 1;
    const motionPreference = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    let prefersReduce = motionPreference?.matches ?? false;
    const bins = new Uint8Array(new ArrayBuffer(128));
    const dust = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 37) % 100 / 100,
      y: 0.35 + ((i * 13) % 40) / 100,
      s: 0.6 + (i % 5) * 0.15,
      ph: i * 0.7,
    }));

    const drawMandala = (
      w: number,
      h: number,
      levels: Float32Array,
      playing: boolean,
      useGold: boolean,
    ) => {
      const cx = w / 2;
      const cy = h / 2;
      const rInner = Math.min(w, h) * 0.18;
      const rRing = Math.min(w, h) * 0.34;
      const haloSpeed = useGold ? 0.008 : 0.016;

      // Soft stage wash
      const wash = g.createRadialGradient(cx, cy, rInner * 0.2, cx, cy, Math.min(w, h) * 0.48);
      if (useGold) {
        wash.addColorStop(0, 'rgba(232,197,71,0.18)');
        wash.addColorStop(0.55, 'rgba(16,185,129,0.06)');
        wash.addColorStop(1, 'rgba(7,20,17,0)');
      } else {
        wash.addColorStop(0, 'rgba(16,185,129,0.16)');
        wash.addColorStop(0.55, 'rgba(245,158,11,0.05)');
        wash.addColorStop(1, 'rgba(7,20,17,0)');
      }
      g.fillStyle = wash;
      g.fillRect(0, 0, w, h);

      // Slow rotating halo ring
      g.save();
      g.translate(cx, cy);
      g.rotate(phase * haloSpeed);
      g.beginPath();
      g.arc(0, 0, rRing + 10, 0, Math.PI * 2);
      g.strokeStyle = useGold
        ? `rgba(232,197,71,${playing ? 0.28 : 0.12})`
        : `rgba(167,243,208,${playing ? 0.22 : 0.1})`;
      g.lineWidth = 1.25;
      g.setLineDash([3, 7]);
      g.stroke();
      g.setLineDash([]);
      g.restore();

      // 64-band polar ring
      for (let i = 0; i < BANDS; i++) {
        const amp = levels[i] ?? 0.1;
        const a0 = (i / BANDS) * Math.PI * 2 - Math.PI / 2;
        const a1 = ((i + 0.72) / BANDS) * Math.PI * 2 - Math.PI / 2;
        const r0 = rRing;
        const r1 = rRing + amp * Math.min(w, h) * 0.16;
        g.beginPath();
        g.moveTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
        g.lineTo(cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1);
        g.lineTo(cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1);
        g.lineTo(cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0);
        g.closePath();
        g.fillStyle = useGold
          ? `rgba(232,197,71,${0.22 + amp * 0.65})`
          : `rgba(52,211,153,${0.18 + amp * 0.55})`;
        g.fill();
      }

      // Rub el Hizb / astrolabe star (two squares + circle)
      const starR = rInner * 1.05;
      const drawSquare = (rot: number) => {
        g.save();
        g.translate(cx, cy);
        g.rotate(rot);
        g.beginPath();
        g.rect(-starR, -starR, starR * 2, starR * 2);
        g.strokeStyle = useGold ? 'rgba(245,215,110,0.9)' : 'rgba(253,230,138,0.85)';
        g.lineWidth = 1.4;
        g.stroke();
        g.restore();
      };
      // Sphere fill
      const sphere = g.createRadialGradient(
        cx - starR * 0.35,
        cy - starR * 0.4,
        starR * 0.1,
        cx,
        cy,
        starR * 1.35,
      );
      sphere.addColorStop(0, useGold ? '#3d8f6a' : '#2d7a5c');
      sphere.addColorStop(0.45, '#0f3d30');
      sphere.addColorStop(1, '#071411');
      g.beginPath();
      g.arc(cx, cy, starR * 1.25, 0, Math.PI * 2);
      g.fillStyle = sphere;
      g.fill();
      g.strokeStyle = useGold ? 'rgba(232,197,71,0.85)' : 'rgba(245,158,11,0.7)';
      g.lineWidth = 1.5;
      g.stroke();

      drawSquare(0);
      drawSquare(Math.PI / 4);
      g.beginPath();
      g.arc(cx, cy, starR * 0.42, 0, Math.PI * 2);
      g.strokeStyle = useGold ? 'rgba(245,158,11,0.75)' : 'rgba(251,191,36,0.55)';
      g.lineWidth = 1;
      g.stroke();
      g.beginPath();
      g.arc(cx, cy, 3.2, 0, Math.PI * 2);
      g.fillStyle = useGold ? '#f5d76e' : '#fbbf24';
      g.fill();

      // Speaker beam → active orb angle (Card B)
      const target = beamRef.current;
      if (typeof target === 'number') {
        if (Math.abs((((target - beamTo + 540) % 360) - 180)) > 0.5) {
          beamFrom = beamCurrent;
          beamTo = target;
          beamT = 0;
        }
        if (beamT < 1) {
          beamT = Math.min(1, beamT + (prefersReduce ? 1 : 0.045));
          const eased = prefersReduce
            ? beamT
            : cubicBezier(beamT, 0.22, 0.61, 0.36, 1);
          beamCurrent = lerpAngle(beamFrom, beamTo, eased);
        } else {
          beamCurrent = beamTo;
        }
        const rad = (beamCurrent * Math.PI) / 180;
        const x1 = cx + Math.cos(rad) * (starR * 1.35);
        const y1 = cy + Math.sin(rad) * (starR * 1.35);
        const x2 = cx + Math.cos(rad) * (rRing + Math.min(w, h) * 0.12);
        const y2 = cy + Math.sin(rad) * (rRing + Math.min(w, h) * 0.12);
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.strokeStyle = useGold
          ? `rgba(245,215,110,${playing ? 0.85 : 0.35})`
          : `rgba(253,230,138,${playing ? 0.75 : 0.28})`;
        g.lineWidth = 1.6;
        g.setLineDash([3, 8]);
        g.lineDashOffset = -phase * (playing ? 1.2 : 0.2);
        g.lineCap = 'round';
        g.stroke();
        g.setLineDash([]);
      }
    };

    const drawRibbon = (
      w: number,
      h: number,
      levels: Float32Array,
      playing: boolean,
      useGold: boolean,
    ) => {
      const mid = h * 0.52;
      const step = w / (BANDS - 1);

      const buildPath = (ampScale: number, mirror: 1 | -1) => {
        g.beginPath();
        g.moveTo(0, mid);
        for (let i = 0; i < BANDS - 1; i++) {
          const x0 = i * step;
          const x1 = (i + 1) * step;
          const y0 = mid - mirror * (levels[i] ?? 0.1) * h * ampScale;
          const y1 = mid - mirror * (levels[i + 1] ?? 0.1) * h * ampScale;
          const cx0 = x0 + step * 0.4;
          const cx1 = x1 - step * 0.4;
          g.bezierCurveTo(cx0, y0, cx1, y1, x1, y1);
        }
      };

      // Calm breathing horizon when paused
      if (!playing) {
        const breath = 0.5 + 0.5 * Math.sin(phase * 0.04);
        g.beginPath();
        g.moveTo(0, mid);
        for (let i = 0; i < BANDS; i++) {
          const x = i * step;
          const y = mid + Math.sin(i * 0.35 + phase * 0.05) * (1.8 + breath);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.strokeStyle = useGold
          ? `rgba(232,197,71,${0.28 + breath * 0.2})`
          : `rgba(110,231,183,${0.22 + breath * 0.18})`;
        g.lineWidth = 1.5;
        g.stroke();
        return;
      }

      // Emerald under-silk
      buildPath(0.42, 1);
      g.strokeStyle = useGold ? 'rgba(16,185,129,0.35)' : 'rgba(52,211,153,0.45)';
      g.lineWidth = 2.4;
      g.stroke();
      buildPath(0.42, -1);
      g.stroke();

      // Gold over-silk
      buildPath(0.32, 1);
      g.strokeStyle = useGold ? 'rgba(245,215,110,0.85)' : 'rgba(251,191,36,0.7)';
      g.lineWidth = 1.6;
      g.stroke();
      buildPath(0.32, -1);
      g.stroke();

      // Centerline
      buildPath(0.18, 1);
      g.strokeStyle = useGold ? 'rgba(255,248,220,0.55)' : 'rgba(236,253,245,0.4)';
      g.lineWidth = 1;
      g.stroke();

      // Gold dust on peaks
      for (const d of dust) {
        const idx = Math.min(BANDS - 1, Math.floor(d.x * BANDS));
        const amp = levels[idx] ?? 0;
        if (amp < 0.45) continue;
        const x = d.x * w;
        const y = mid - amp * h * 0.38 + Math.sin(phase * 0.1 + d.ph) * 2;
        g.beginPath();
        g.arc(x, y, d.s, 0, Math.PI * 2);
        g.fillStyle = `rgba(245,215,110,${0.35 + amp * 0.45})`;
        g.fill();
      }
    };

    const draw = () => {
      prefersReduce = motionPreference?.matches ?? false;
      const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const displayW = canvas.clientWidth || cssW;
      const displayH = canvas.clientHeight || cssH;
      const bw = Math.max(1, Math.floor(displayW * dpr));
      const bh = Math.max(1, Math.floor(displayH * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, displayW, displayH);

      // Reduced-motion: never drive organic/analyser animation — calm static frame only.
      const motionActive = activeRef.current && !prefersReduce && !document.hidden;
      const source = motionActive ? getAudioSource?.() : null;
      if (motionActive && !acquired) {
        getStudioLblAnalyser(true, source);
        acquired = true;
      } else if (!motionActive && acquired) {
        getStudioLblAnalyser(false);
        acquired = false;
      }

      const analyser = motionActive ? peekStudioLblAnalyser(source) : null;
      const { levels } = sampleLevels(bins, analyser, motionActive, phase);
      const pulse = cuePulseRef.current;
      const useGold = goldRef.current || pulse === 'arabic_recitation';
      // Cue-driven presence: amplify organic/analyser levels for goosebump beats.
      const pulseGain =
        pulse === 'hook' ? 1.18
          : pulse === 'climax' ? 1.35
            : pulse === 'dua' ? 1.12
              : pulse === 'arabic_recitation' ? 1.08
                : 1;
      if (pulseGain !== 1) {
        for (let i = 0; i < levels.length; i++) {
          levels[i] = Math.min(1, (levels[i] ?? 0) * pulseGain);
        }
      }

      if (mode === 'mandala') {
        drawMandala(displayW, displayH, levels, motionActive, useGold);
      } else {
        drawRibbon(displayW, displayH, levels, motionActive, useGold);
        if (ribbonInk) {
          g.save();
          g.globalCompositeOperation = 'source-in';
          g.fillStyle = ribbonInk;
          g.fillRect(0, 0, displayW, displayH);
          g.restore();
        }
      }

      if (!prefersReduce) {
        const cuePhaseBoost = pulse === 'climax' ? 0.04 : pulse === 'hook' ? 0.02 : 0;
        phase += motionActive ? (useGold ? 0.08 : 0.12) + cuePhaseBoost : 0.025;
      }
      if (motionActive) raf = requestAnimationFrame(draw);
    };

    const refresh = () => {
      cancelAnimationFrame(raf);
      draw();
    };
    repaint.current = refresh;
    const sizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(refresh) : null;
    sizeObserver?.observe(canvas);
    motionPreference?.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      cancelAnimationFrame(raf);
      repaint.current = null;
      sizeObserver?.disconnect();
      motionPreference?.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (acquired) getStudioLblAnalyser(false);
    };
  }, [mode, cssW, cssH, getAudioSource, ribbonInk]);
  useEffect(() => { repaint.current?.(); }, [active, gold, cuePulse, beamAngleDeg]);

  return (
    <canvas
      ref={canvasRef}
      data-testid={testId}
      data-mode={mode}
      data-active={active ? 'true' : 'false'}
      data-gold={gold || cuePulse === 'arabic_recitation' ? 'true' : 'false'}
      data-cue-pulse={cuePulse || 'none'}
      data-bezier={BEZIER}
      data-analyser="studio-lbl-mirror"
      data-beam={typeof beamAngleDeg === 'number' ? String(Math.round(beamAngleDeg)) : 'none'}
      className={
        mode === 'mandala'
          ? `aspect-square h-auto w-full max-w-[280px] ${className}`
          : `h-14 w-full max-w-full ${className}`
      }
      style={mode === 'mandala' ? undefined : { width: '100%', height: cssH }}
      aria-hidden
    />
  );
}
