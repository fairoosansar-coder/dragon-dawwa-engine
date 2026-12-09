import { useMemo, useRef, type CSSProperties } from 'react';
import { useAudioLevels } from './useAudioLevels.ts';
import { StudioIcon } from './icons.tsx';
import type { IconKey, OrbState } from './types.ts';

export interface RoundtableOrbProps {
  state: OrbState;
  size: 320 | 220 | 180 | 120;
  /** Star on broadcast; document icon in summaries. */
  center?: 'star' | IconKey;
  label: string;
  /** When true and speaking, ticks follow analyser via --lvl. */
  liveLevels?: boolean;
  /** Gold scripture resonance (ar-XA / Arabic Bayan segments). */
  goldResonance?: boolean;
}

const GEOM: Record<
  320 | 220 | 180 | 120,
  { r: number; hMin: number; hStep: number; haloOut: number; haloIn: number }
> = {
  320: { r: 100, hMin: 8, hStep: 2, haloOut: 70, haloIn: 40 },
  220: { r: 72, hMin: 6, hStep: 1.4, haloOut: 50, haloIn: 30 },
  180: { r: 60, hMin: 5, hStep: 1.2, haloOut: 40, haloIn: 24 },
  120: { r: 40, hMin: 4, hStep: 0.8, haloOut: 26, haloIn: 16 },
};

export function RoundtableOrb({
  state,
  size,
  center = 'star',
  label,
  liveLevels = false,
  goldResonance = false,
}: RoundtableOrbProps) {
  const geom = GEOM[size];
  const tickRefs = useRef<(HTMLElement | null)[]>([]);
  const live = liveLevels && state === 'speaking';
  useAudioLevels(tickRefs, live);

  const ticks = useMemo(() => {
    return Array.from({ length: 48 }, (_, i) => {
      const h = geom.hMin + ((i * 29) % 7) * geom.hStep;
      return {
        angle: i * 7.5,
        height: h,
        top: size / 2 - geom.r - h,
        opacity: i % 2 ? 0.55 : 0.9,
        duration: 0.9 + ((i * 37) % 11) / 14,
        delay: -((i * 53) % 17) / 10,
      };
    });
  }, [geom.hMin, geom.hStep, geom.r, size]);

  const sweepR = size * 0.364;
  const sweepC = 2 * Math.PI * sweepR;
  const iconPx = size >= 220 ? 46 : 26;

  const style = {
    width: size,
    height: size,
    ['--orb-halo-out' as string]: `${geom.haloOut}px`,
    ['--orb-halo-in' as string]: `${geom.haloIn}px`,
  } as CSSProperties;

  return (
    <div
      role="img"
      aria-label={label}
      className={`orb orb--${state}${live ? ' orb--live' : ''}${
        goldResonance ? ' orb--gold-resonance' : ''
      } relative`}
      data-gold-resonance={goldResonance ? 'true' : 'false'}
      style={style}
    >
      <span className="orb-rip" />
      <span className="orb-rip" />
      <span className="orb-rip" />

      <svg className="orb-sweep" viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={sweepR}
          fill="none"
          className="stroke-amber-300"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={`${sweepC * 0.18} ${sweepC * 0.82}`}
        />
      </svg>

      {ticks.map((t, i) => (
        <span key={i} className="orb-spoke" style={{ transform: `rotate(${t.angle}deg)` }}>
          <i
            ref={el => {
              tickRefs.current[i] = el;
            }}
            className="orb-tick"
            style={{
              left: size / 2 - 1,
              top: t.top,
              height: t.height,
              opacity: t.opacity,
              ['--d' as string]: `${t.duration}s`,
              ['--dl' as string]: `${t.delay}s`,
              animationDuration: `${t.duration}s`,
              animationDelay: `${t.delay}s`,
            }}
          />
        </span>
      ))}

      <div className="orb-sph">
        {center === 'star' ? (
          <svg className="orb-star" viewBox="0 0 100 100" aria-hidden="true">
            <rect
              x="20"
              y="20"
              width="60"
              height="60"
              fill="none"
              stroke="currentColor"
              className="text-amber-300"
              strokeWidth="1.2"
            />
            <rect
              x="20"
              y="20"
              width="60"
              height="60"
              fill="none"
              stroke="currentColor"
              className="text-amber-300"
              strokeWidth="1.2"
              transform="rotate(45 50 50)"
            />
            <circle
              cx="50"
              cy="50"
              r="17"
              fill="none"
              stroke="currentColor"
              className="text-amber-500"
              strokeWidth="1"
            />
            <circle cx="50" cy="50" r="4" fill="currentColor" className="text-amber-300" />
          </svg>
        ) : (
          <span className="orb-center-icon">
            <StudioIcon name={center} size={iconPx} strokeWidth={1.35} />
          </span>
        )}
      </div>
    </div>
  );
}
