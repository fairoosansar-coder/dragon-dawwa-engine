// Roundtable orb — ported from handoff/reference (Step 1 onboard).
// Motion styles live in knowledge-faith/src/index.css (rt-* rules).
import React, { useMemo, type CSSProperties } from 'react';

export type OrbState = 'idle' | 'preparing' | 'speaking' | 'paused';

interface RoundtableOrbProps {
  /** Diameter of the whole orb box in px. Design uses 320 (desktop stage), 220 (summaries), 180 / 120 (phone). */
  size?: number;
  state: OrbState;
  /** Accessible description, e.g. "Dr. Layla al-Qasimi is speaking" or "Broadcast paused". */
  label: string;
  /** Replaces the Khatam star inside the sphere (the summaries view shows the document's icon). */
  children?: React.ReactNode;
}

const TICK_COUNT = 48;

/** Halo blur radii scale with size (70/40 at 320 → 50/30 at 220 → 40/24 at ~180). */
function haloShadow(size: number): string {
  const out = Math.round((size * 70) / 320);
  const inset = Math.round((size * 40) / 320);
  return `0 0 ${out}px rgba(195,154,52,.32), inset 0 0 ${inset}px rgba(227,198,110,.22)`;
}

export const RoundtableOrb: React.FC<RoundtableOrbProps> = ({ size = 320, state, label, children }) => {
  // 48 ticks, 7.5° apart, standing on a ring just outside the sphere.
  // Heights, durations and delays are deterministic so the ring looks organic but never re-shuffles.
  const ticks = useMemo(() => {
    const ring = size * 0.32; // radius the ticks stand on
    const hMin = size * 0.027; // shortest tick
    const hStep = size * 0.0064; // height increment
    return Array.from({ length: TICK_COUNT }, (_, i) => {
      const h = hMin + ((i * 29) % 7) * hStep;
      return {
        angle: i * 7.5,
        height: h,
        top: size / 2 - ring - h,
        opacity: i % 2 ? 0.55 : 0.9,
        duration: 0.9 + ((i * 37) % 11) / 14, // 0.9–1.6 s
        delay: -((i * 53) % 17) / 10, // staggered
      };
    });
  }, [size]);

  const sweepR = size * 0.364; // preparing arc radius (80 on a 220 box)
  const sweepC = 2 * Math.PI * sweepR;

  const orbStyle = {
    width: size,
    height: size,
    ['--rt-halo' as string]: haloShadow(size),
  } as CSSProperties;

  return (
    <div className={`rt-orb is-${state}`} role="img" aria-label={label} style={orbStyle}>
      <span className="rt-rip" />
      <span className="rt-rip" />
      <span className="rt-rip" />

      <svg className="rt-sweep" viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={sweepR}
          fill="none"
          stroke="#e3c66e"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={`${sweepC * 0.18} ${sweepC * 0.82}`}
        />
      </svg>

      {ticks.map((t, i) => (
        <span key={i} className="rt-tk" style={{ transform: `rotate(${t.angle}deg)` }}>
          <i
            style={{
              left: size / 2 - 1,
              top: t.top,
              height: t.height,
              opacity: t.opacity,
              animationDuration: `${t.duration}s`,
              animationDelay: `${t.delay}s`,
            }}
          />
        </span>
      ))}

      <div className="rt-sph">
        {children ?? (
          <svg className="rt-star" viewBox="0 0 100 100" aria-hidden="true">
            <rect x="20" y="20" width="60" height="60" fill="none" stroke="#e3c66e" strokeWidth="1.2" />
            <rect
              x="20"
              y="20"
              width="60"
              height="60"
              fill="none"
              stroke="#e3c66e"
              strokeWidth="1.2"
              transform="rotate(45 50 50)"
            />
            <circle cx="50" cy="50" r="17" fill="none" stroke="#c39a34" strokeWidth="1" />
            <circle cx="50" cy="50" r="4" fill="#e3c66e" />
          </svg>
        )}
      </div>
    </div>
  );
};

/** Seat positions: 6 seats, 60° apart, host at 12 o'clock, clockwise. */
export function seatPosition(index: number, center: number, radius: number) {
  const a = ((-90 + index * 60) * Math.PI) / 180;
  return { x: center + radius * Math.cos(a), y: center + radius * Math.sin(a), angle: a };
}
