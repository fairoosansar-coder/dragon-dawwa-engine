import { useEffect, useRef } from 'react';
import type { StudioAcousticVisualizerProps } from './StudioAcousticVisualizer.tsx';
import { BAYAN_ORB_SIZE, createBayanOrbInks, paintBayanOrb } from './bayanOrbArtwork.ts';
import { useBayanVoiceMotion, type BayanVoiceMotion } from './bayanVoiceMotion.ts';

const STILL: BayanVoiceMotion = { level: 0, low: 0, mid: 0, high: 0, attack: 0 };
const FRAME_INTERVAL = 1000 / 30;

export function BayanResonanceOrb({
  active, gold = false, cuePulse, className = '', testId = 'studio-acoustic-mandala',
}: StudioAcousticVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0);
  const readVoice = useBayanVoiceMotion();
  const golden = gold || cuePulse === 'arabic_recitation';

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let previousTime = 0;
    let inView = true;
    let wasSilent = false;
    let inks: ReturnType<typeof createBayanOrbInks>;

    const paint = (voice: BayanVoiceMotion) => {
      context.clearRect(-150, -150, BAYAN_ORB_SIZE, BAYAN_ORB_SIZE);
      paintBayanOrb(context, inks, voice, phase.current);
    };

    const animate = (time: number) => {
      const delta = time - previousTime;
      if (!previousTime || delta >= FRAME_INTERVAL - 1) {
        const voice = readVoice(time);
        const silent = voice.level === 0 && voice.low === 0 && voice.mid === 0
          && voice.high === 0 && voice.attack === 0;
        if (!silent || !wasSilent) {
          // Phase only advances when the narrator supplies energy.
          if (previousTime) phase.current += Math.min(.08, delta / 1000) * (voice.level * 2.9 + voice.mid * .8);
          paint(voice);
        }
        previousTime = time;
        wasSilent = silent;
      }
      frame = window.requestAnimationFrame(animate);
    };

    const syncPlayback = () => {
      window.cancelAnimationFrame(frame);
      previousTime = 0;
      wasSilent = false;
      if (active && !motion.matches && inView && !document.hidden) {
        frame = window.requestAnimationFrame(animate);
      } else {
        paint(STILL);
      }
    };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = Math.max(1, Math.round(canvas.clientWidth * dpr));
      if (inks && canvas.width === size && canvas.height === size) return;
      canvas.width = canvas.height = size;
      const scale = size / BAYAN_ORB_SIZE;
      context.setTransform(scale, 0, 0, scale, size / 2, size / 2);
      inks = createBayanOrbInks(context, golden);
      wasSilent = false;
      paint(STILL);
    };

    resize();
    syncPlayback();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      syncPlayback();
    });
    visibility.observe(canvas);
    motion.addEventListener('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibility.disconnect();
      motion.removeEventListener('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, [active, golden, readVoice]);

  return (
    <canvas
      ref={canvasRef}
      className={`block aspect-square h-auto w-full ${className}`}
      width={BAYAN_ORB_SIZE}
      height={BAYAN_ORB_SIZE}
      data-testid={testId}
      data-mode="mandala"
      data-orb-art="bayan-liquid"
      data-active={active}
      data-gold={golden}
      data-cue-pulse={cuePulse || 'none'}
      data-analyser="studio-lbl-mirror"
      aria-hidden
    />
  );
}
