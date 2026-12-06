/**
 * Dense glassy particle / sparkle layer for LIVE studio orbs.
 * Synced to vocal amplitude; particle count is capped for phones.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  hue: number;
  sparkle: number;
};

function preferReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function particleBudget(): number {
  if (typeof window === 'undefined') return 900;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const narrow = window.innerWidth < 640;
  if (coarse || narrow) return 420;
  return 1400;
}

export function LiveOrbSparkleField({
  active,
  amplitude,
}: {
  active: boolean;
  amplitude: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number | null>(null);
  const ampRef = useRef(amplitude);
  const activeRef = useRef(active);
  const budget = useMemo(() => particleBudget(), []);

  ampRef.current = amplitude;
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let disposed = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (canvas.parentElement && ro) ro.observe(canvas.parentElement);

    const spawn = (energy: number, count: number) => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      for (let i = 0; i < count; i++) {
        if (particlesRef.current.length >= budget) break;
        const cx = w * (0.15 + Math.random() * 0.7);
        const cy = h * (0.25 + Math.random() * 0.55);
        const speed = 0.15 + energy * 1.8 + Math.random() * 0.6;
        const angle = Math.random() * Math.PI * 2;
        particlesRef.current.push({
          x: cx + (Math.random() - 0.5) * 24,
          y: cy + (Math.random() - 0.5) * 18,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - energy * 0.35,
          r: 0.35 + Math.random() * (0.9 + energy * 1.1),
          life: 0,
          maxLife: 28 + Math.random() * (40 + energy * 50),
          hue: 140 + Math.random() * 50 + energy * 20,
          sparkle: Math.random(),
        });
      }
    };

    const tick = () => {
      if (disposed) return;
      const parent = canvas.parentElement;
      if (!parent) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      ctx.clearRect(0, 0, w, h);

      const energy = activeRef.current
        ? Math.max(0.08, Math.min(1, ampRef.current))
        : 0.04;
      const reduced = preferReducedMotion();

      if (activeRef.current && !reduced) {
        const burst = Math.floor(
          6 + energy * 48 + (Math.random() < energy * 0.85 ? 30 : 0),
        );
        spawn(energy, burst);
      } else if (!reduced && Math.random() < 0.08) {
        spawn(0.12, 2);
      }

      const next: Particle[] = [];
      for (const p of particlesRef.current) {
        p.life += 1;
        if (p.life > p.maxLife) continue;
        p.x += p.vx * (0.7 + energy * 1.4);
        p.y += p.vy * (0.7 + energy * 1.2);
        p.vy += 0.01 + energy * 0.02;
        p.vx *= 0.992;
        const t = p.life / p.maxLife;
        const alpha =
          (1 - t) * (0.25 + energy * 0.75) * (0.55 + p.sparkle * 0.45);
        const radius = p.r * (0.7 + energy * 0.9);
        const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius * 2.2);
        grd.addColorStop(0, `hsla(${p.hue}, 85%, 88%, ${alpha})`);
        grd.addColorStop(0.45, `hsla(${p.hue}, 70%, 72%, ${alpha * 0.55})`);
        grd.addColorStop(1, `hsla(${p.hue}, 60%, 50%, 0)`);
        ctx.beginPath();
        ctx.fillStyle = grd;
        ctx.arc(p.x, p.y, radius * 2.2, 0, Math.PI * 2);
        ctx.fill();
        if (p.sparkle > 0.72 && energy > 0.35) {
          ctx.fillStyle = `rgba(255,255,255,${alpha * 0.9})`;
          ctx.fillRect(p.x - 0.4, p.y - radius * 1.6, 0.8, radius * 3.2);
          ctx.fillRect(p.x - radius * 1.6, p.y - 0.4, radius * 3.2, 0.8);
        }
        next.push(p);
      }
      particlesRef.current = next;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      ro?.disconnect();
      particlesRef.current = [];
    };
  }, [budget]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="live-orb-sparkle-field"
      aria-hidden
      className="pointer-events-none absolute inset-0 z-[1]"
    />
  );
}

/** Aggressive speech-like amplitude envelope for LIVE orbs (no MediaElementSource). */
export function useAggressiveVocalAmplitude(active: boolean): number {
  const [level, setLevel] = useState(0.16);
  const phaseRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      setLevel(0.14);
      return;
    }
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      phaseRef.current += 0.14 + Math.random() * 0.04;
      const p = phaseRef.current;
      const pulse =
        0.42
        + Math.sin(p) * 0.28
        + Math.sin(p * 2.4) * 0.16
        + Math.sin(p * 5.7) * 0.1
        + Math.sin(p * 11.3) * 0.05;
      setLevel(Math.max(0.18, Math.min(0.98, pulse)));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [active]);

  return active ? level : 0.14;
}
