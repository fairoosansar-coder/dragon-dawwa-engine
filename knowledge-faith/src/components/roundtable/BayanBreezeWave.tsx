import { useEffect, useRef } from 'react';
import { useBayanVoiceMotion } from './bayanVoiceMotion.ts';

const TRAIL = 10;
const POINTS = 72;
const TAU = Math.PI * 2;

function filamentInk(context: CanvasRenderingContext2D, width: number, colour: string) {
  const ink = context.createLinearGradient(0, 0, width, 0);
  ink.addColorStop(0, `${colour}00`);
  ink.addColorStop(.18, `${colour}aa`);
  ink.addColorStop(.49, colour);
  ink.addColorStop(.82, `${colour}aa`);
  ink.addColorStop(1, `${colour}00`);
  return ink;
}

/** Voiced peaks travel from the middle towards both tapered ends. */
export function BayanBreezeWave({ active, gold, testId }: {
  active: boolean;
  gold: boolean;
  testId: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readVoice = useBayanVoiceMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const history = new Float32Array(TRAIL);
    const contours = Array.from({ length: 4 }, () => new Float32Array(POINTS + 1));
    let width = 0, height = 0;
    let inks: CanvasGradient[] = [];
    let frame = 0, last = 0, phase = 0;
    let visible = true, atRest = false;

    const trace = (points: Float32Array, reverse = false) => {
      for (let i = 0; i <= POINTS; i++) {
        const step = reverse ? POINTS - i : i;
        const x = step * width / POINTS;
        if (i === 0 && !reverse) context.moveTo(x, points[step]);
        else context.lineTo(x, points[step]);
      }
    };

    const paint = (body: number, treble: number) => {
      if (!width || !height) return;
      context.clearRect(0, 0, width, height);
      const peak = Math.max(...history);
      for (let i = 0; i <= POINTS; i++) {
        const x = i / POINTS;
        const taper = Math.sin(Math.PI * x);
        const delay = Math.abs(x * 2 - 1) * (TRAIL - 1);
        const index = Math.floor(delay);
        const energy = history[index] + ((history[index + 1] ?? history[index]) - history[index]) * (delay - index);
        const angle = TAU * x;
        // A still, fine fold remains when there is no speech.
        const rest = height * .054 * Math.sin(angle * 1.6 - .5);
        const amplitude = height * .44 * energy;
        for (let n = 0; n < contours.length; n++) {
          const offset = n * .63;
          const swell = Math.sin(angle * 1.8 - phase + offset);
          const overtone = Math.sin(angle * 3.4 + phase * .75 - offset);
          const flutter = Math.sin(angle * 6.5 - phase * 1.75 + offset);
          const displacement = swell * (.64 + .12 * body) + overtone * .21 + flutter * .14 * treble;
          contours[n][i] = height / 2 + taper * (rest + (n - 1.5) * .48 + amplitude * displacement);
        }
      }

      context.beginPath();
      trace(contours[0]);
      trace(contours[3], true);
      context.closePath();
      context.fillStyle = inks[1];
      context.globalAlpha = .08 + .13 * peak;
      context.fill();
      context.lineJoin = 'round';
      context.lineCap = 'round';
      for (let n = 0; n < contours.length; n++) {
        context.beginPath();
        trace(contours[n]);
        context.strokeStyle = inks[n];
        context.globalAlpha = n === 0 ? .58 + .42 * peak : .24 + .56 * peak;
        context.lineWidth = n === 0 ? 1.3 : .8;
        context.stroke();
      }
      context.globalAlpha = 1;
    };

    const rest = () => {
      history.fill(0);
      atRest = true;
      phase = 0;
      paint(0, 0);
    };
    const animate = (time: number) => {
      if (!last || time - last >= 30) {
        const dt = last ? Math.min((time - last) / 1000, .08) : 0;
        last = time;
        const voice = readVoice(time);
        history.copyWithin(1, 0, TRAIL - 1);
        history[0] = Math.min(1, voice.level + voice.attack * .25);
        if (history.some(value => value > .005)) {
          phase = (phase + dt * (voice.level * 12 + voice.attack * 6)) % (TAU * 4);
          atRest = false;
          paint(voice.low, voice.high);
        } else if (!atRest) {
          rest();
        }
      }
      frame = requestAnimationFrame(animate);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      last = 0;
      rest();
      if (active && visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(animate);
    };
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      inks = (gold ? ['#fff0bb', '#eab164', '#dda075', '#fff2ce'] : ['#bdf7ee', '#49cfb9', '#6fb8ce', '#f1d6a1'])
        .map(colour => filamentInk(context, width, colour));
      paint(0, 0);
    };

    resize();
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(canvas);
    const viewObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    viewObserver.observe(canvas);
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [active, gold, readVoice]);

  return <canvas ref={canvasRef} className="teleprompt-ribbon bayan-breeze-wave" data-testid={testId} aria-hidden="true" />;
}
