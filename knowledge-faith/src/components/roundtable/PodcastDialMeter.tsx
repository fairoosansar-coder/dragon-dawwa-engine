import { useEffect, useRef } from 'react';
import { Mic } from 'lucide-react';
import { peekStudioLblAnalyser } from './studioLblAnalyser.ts';

/** A moving-coil indicator fed by the same signal as the podcast transcript. */
export function PodcastDialMeter({ active, getAudioSource, testId }: {
  testId: string;
  active: boolean;
  getAudioSource?: () => HTMLAudioElement | null;
}) {
  const meterRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const meter = meterRef.current;
    if (!meter) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const spectrum = new Uint8Array(128);
    let frame = 0;
    let previous = 0;
    let visible = true;
    const render = (time: number) => {
      if (time - previous >= 50) {
        previous = time;
        const analyser = peekStudioLblAnalyser(getAudioSource?.());
        let energy = 0;
        if (analyser) {
          analyser.getByteFrequencyData(spectrum);
          for (let i = 2; i < 34; i++) energy += spectrum[i];
        }
        meter.style.setProperty('--meter-angle', (-53 + 105 * energy / (32 * 255)).toFixed(1) + 'deg');
      }
      frame = requestAnimationFrame(render);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (active && visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(render);
      else meter.style.removeProperty('--meter-angle');
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(meter);
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      meter.style.removeProperty('--meter-angle');
    };
  }, [active, getAudioSource]);
  return (
    <div ref={meterRef} className="podcast-meter" data-testid={testId} data-active={active} aria-hidden>
      <div className="podcast-meter-glass">
        <div className="podcast-meter-scale" />
        <div className="podcast-meter-needle" />
        <span className="podcast-meter-pivot" />
      </div>
      <div className="podcast-meter-grille"><Mic size={13} strokeWidth={1.7} /></div>
    </div>
  );
}
