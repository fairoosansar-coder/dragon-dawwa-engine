import { useEffect, type MutableRefObject } from 'react';
import { audioBus } from './audioBus.ts';

/** Drive tick --lvl from the analyser without React state per frame. */
export function useAudioLevels(tickEls: MutableRefObject<(HTMLElement | null)[]>, active: boolean) {
  useEffect(() => {
    const an = audioBus.analyser;
    if (!active || !an || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const bins = new Uint8Array(an.frequencyBinCount);
    let raf = 0;
    const frame = () => {
      an.getByteFrequencyData(bins);
      for (let i = 0; i < 48; i++) {
        const b = bins[2 + (i < 24 ? i : 47 - i)] / 255;
        tickEls.current[i]?.style.setProperty('--lvl', (0.3 + 0.7 * b).toFixed(3));
      }
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => {
      cancelAnimationFrame(raf);
      tickEls.current.forEach(el => el?.style.setProperty('--lvl', '0.3'));
    };
  }, [active, tickEls]);
}
