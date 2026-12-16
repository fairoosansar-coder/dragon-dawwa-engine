import { useEffect, useRef } from 'react';
import type { StudioAcousticVisualizerProps } from './StudioAcousticVisualizer.tsx';
import { BAYAN_ORB_SIZE, paintBayanGlass, paintBayanResonance } from './bayanOrbArtwork.ts';
import { peekStudioLblAnalyser } from './studioLblAnalyser.ts';

export function BayanResonanceOrb({
  active, gold = false, cuePulse, getAudioSource, className = '', testId = 'studio-acoustic-mandala',
}: StudioAcousticVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(0);
  const golden = gold || cuePulse === 'arabic_recitation';
  const emphasis = cuePulse === 'climax' ? 1.25 : cuePulse === 'hook' ? 1.12 : 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const glass = document.createElement('canvas');
    const glassContext = glass.getContext('2d');
    if (!glassContext) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const levels = new Uint8Array(128);
    let frame = 0;
    let previousTime = 0;
    let inView = true;

    const paint = () => {
      const size = canvas.width;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, size, size);
      context.drawImage(glass, 0, 0);
      const scale = size / BAYAN_ORB_SIZE;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      paintBayanResonance(context, golden, elapsed.current, levels, emphasis);
    };

    const animate = (time: number) => {
      // The sphere's fine detail is cached. Its few live highlights update at 24 fps.
      if (!previousTime || time - previousTime >= 1000 / 24) {
        if (previousTime) elapsed.current += Math.min(0.1, (time - previousTime) / 1000);
        previousTime = time;
        // The Bayan teleprompter already owns the playback analyser. This reader
        // neither requests a new audio graph nor generates a substitute signal.
        const analyser = peekStudioLblAnalyser(getAudioSource?.());
        if (analyser) analyser.getByteFrequencyData(levels);
        else levels.fill(0);
        paint();
      }
      frame = window.requestAnimationFrame(animate);
    };

    const syncPlayback = () => {
      window.cancelAnimationFrame(frame);
      previousTime = 0;
      if (active && !motion.matches && inView && !document.hidden) {
        frame = window.requestAnimationFrame(animate);
      } else {
        levels.fill(0);
        paint();
      }
    };

    const resize = () => {
      const size = Math.max(1, Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1)));
      if (glass.width === size && glass.height === size) return;
      glass.width = glass.height = canvas.width = canvas.height = size;
      const scale = size / BAYAN_ORB_SIZE;
      glassContext.setTransform(scale, 0, 0, scale, 0, 0);
      paintBayanGlass(glassContext, golden);
      paint();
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
  }, [active, golden, emphasis, getAudioSource]);

  return (
    <canvas
      ref={canvasRef}
      className={`block aspect-square h-auto w-full ${className}`}
      width={BAYAN_ORB_SIZE}
      height={BAYAN_ORB_SIZE}
      data-testid={testId}
      data-mode="mandala"
      data-orb-art="bayan-glass"
      data-active={active}
      data-gold={golden}
      data-cue-pulse={cuePulse || 'none'}
      data-analyser="studio-lbl-mirror"
      aria-hidden
    />
  );
}
