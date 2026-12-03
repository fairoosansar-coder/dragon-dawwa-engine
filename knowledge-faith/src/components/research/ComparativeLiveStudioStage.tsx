/**
 * Museum-grade Live Acoustic Studio Stage for Comparative Roundtable.
 * 4 reactive voice orbs + Web Audio amplitude + atmosphere telemetry +
 * interactive transcript with source drawer.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Pause, Play, Radio, X } from 'lucide-react';
import { getSharedAudioElement, useAudioState } from '../../lib/audio.ts';
import { profileFontClass, wallFontClass } from '../../lib/typography.ts';
import {
  normalizeComparativeCanonicalUrl,
} from '../../shared/research/canonicalUrls.ts';
import type {
  ComparativeBroadcastActId,
  ComparativeStudioCue,
} from '../../shared/research/comparative.ts';
import type { Lang } from '../../shared/sources.ts';

export type StudioSeatId = 'host' | 'islamic' | 'tradition' | 'comparative';

export interface LiveStudioTurn {
  id: string;
  speaker: string;
  text: string;
  claimIds: string[];
  evidenceIds?: string[];
  actId?: ComparativeBroadcastActId | string;
}

export interface LiveStudioEvidence {
  id: string;
  tradition: string;
  work: string;
  locator: string;
  permittedExcerpt: string;
  originalText?: string | null;
  translationText?: string | null;
  canonicalUrl?: string | null;
}

const SEAT_META: Record<
  StudioSeatId,
  { label: string; short: string; orb: string; glow: string; border: string; ring: string }
> = {
  host: {
    label: 'Brother Feroz (Host)',
    short: 'Host',
    orb: 'from-amber-300 via-amber-500 to-yellow-700',
    glow: 'rgba(245, 158, 11, 0.55)',
    border: 'border-amber-400/70',
    ring: 'ring-amber-400/50',
  },
  islamic: {
    label: 'Islamic Researcher',
    short: 'Islam',
    orb: 'from-emerald-300 via-teal-500 to-emerald-800',
    glow: 'rgba(16, 185, 129, 0.55)',
    border: 'border-emerald-400/70',
    ring: 'ring-emerald-400/50',
  },
  tradition: {
    label: 'Tradition Researcher',
    short: 'Tradition',
    orb: 'from-indigo-300 via-violet-500 to-amber-700',
    glow: 'rgba(99, 102, 241, 0.5)',
    border: 'border-indigo-400/70',
    ring: 'ring-indigo-400/45',
  },
  comparative: {
    label: 'Common / Comparative',
    short: 'Compare',
    orb: 'from-cyan-200 via-sky-400 to-slate-500',
    glow: 'rgba(34, 211, 238, 0.5)',
    border: 'border-cyan-300/70',
    ring: 'ring-cyan-300/45',
  },
};

const ACT_LABELS: Record<ComparativeBroadcastActId, string> = {
  opening_scene: 'ACT I · THE CONCRETE SCENE',
  tradition_seat: 'ACT II · THE OTHER TRADITION',
  islamic_seat: 'ACT III · THE ISLAMIC SEAT',
  common_seat: 'ACT IV · THE COMMON SEAT STRESS-TEST',
  closing: 'ACT V · CLOSING ANCHOR',
};

function seatForSpeaker(speaker: string): StudioSeatId {
  const s = speaker.toLowerCase();
  if (/comparative editor|common.?seat|common \/ comparative|common researcher/i.test(s)) {
    return 'comparative';
  }
  if (/islamic scholar|\bislam\b.*desk|islam desk/i.test(s)) return 'islamic';
  if (/buddh|christian|hindu|tradition desk|tradition researcher/i.test(s)) return 'tradition';
  if (/host|feroz|brother|anchor|moderator/i.test(s)) return 'host';
  return 'host';
}

function useVocalAmplitude(active: boolean): number {
  const audioState = useAudioState();
  const [level, setLevel] = useState(0.18);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const dataRef = useRef<Uint8Array | null>(null);
  const fallbackRef = useRef(0);

  useEffect(() => {
    if (!active || audioState.status !== 'playing') {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      setLevel(0.16);
      return;
    }

    let cancelled = false;
    const tickFallback = () => {
      fallbackRef.current += 0.08;
      const pulse = 0.22 + Math.sin(fallbackRef.current) * 0.12 + Math.sin(fallbackRef.current * 2.3) * 0.06;
      setLevel(Math.max(0.14, Math.min(0.92, pulse)));
      rafRef.current = requestAnimationFrame(tickFallback);
    };

    const connect = async () => {
      const el = getSharedAudioElement();
      if (!el) {
        tickFallback();
        return;
      }
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) {
          tickFallback();
          return;
        }
        if (!ctxRef.current) ctxRef.current = new Ctx();
        const ctx = ctxRef.current;
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            /* Autoplay policies may keep it suspended — CSS fallback below. */
          }
        }
        if (ctx.state !== 'running') {
          tickFallback();
          return;
        }
        if (!analyserRef.current) {
          analyserRef.current = ctx.createAnalyser();
          analyserRef.current.fftSize = 256;
          analyserRef.current.smoothingTimeConstant = 0.82;
        }
        // One MediaElementSource per element — create once.
        if (!sourceRef.current) {
          sourceRef.current = ctx.createMediaElementSource(el);
          sourceRef.current.connect(analyserRef.current);
          analyserRef.current.connect(ctx.destination);
        }
        const analyser = analyserRef.current;
        const buf = new Uint8Array(analyser.frequencyBinCount);
        dataRef.current = buf;

        const read = () => {
          if (cancelled) return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i]! - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          const next = Math.max(0.14, Math.min(0.98, 0.18 + rms * 3.4));
          setLevel(next);
          rafRef.current = requestAnimationFrame(read);
        };
        read();
      } catch {
        tickFallback();
      }
    };

    void connect();
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [active, audioState.status, audioState.id]);

  return level;
}

export function ComparativeLiveStudioStage({
  lang,
  turns,
  evidence,
  studioCues = [],
  activeTurnIndex,
  playing,
  unlocked,
  onPlayToggle,
  onSeekTurn,
}: {
  lang: Lang;
  turns: LiveStudioTurn[];
  evidence: LiveStudioEvidence[];
  studioCues?: ComparativeStudioCue[];
  activeTurnIndex: number;
  playing: boolean;
  unlocked: boolean;
  onPlayToggle: () => void;
  onSeekTurn: (index: number) => void;
}) {
  const amplitude = useVocalAmplitude(playing && unlocked);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const turnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [drawerIds, setDrawerIds] = useState<string[] | null>(null);

  const activeTurn = activeTurnIndex >= 0 ? turns[activeTurnIndex] : null;
  const activeSeat = activeTurn ? seatForSpeaker(activeTurn.speaker) : null;

  const seatsPresent = useMemo(() => {
    const order: StudioSeatId[] = ['host', 'islamic', 'tradition', 'comparative'];
    const seen = new Set(turns.map(t => seatForSpeaker(t.speaker)));
    // Always show the four museum seats; dim unused ones.
    return order.map(id => ({
      id,
      present: seen.has(id) || id === 'host' || id === 'comparative',
      meta: SEAT_META[id],
    }));
  }, [turns]);

  const actId = (activeTurn?.actId as ComparativeBroadcastActId | undefined)
    || (turns[0]?.actId as ComparativeBroadcastActId | undefined)
    || 'opening_scene';
  const actLabel = ACT_LABELS[actId] || 'STUDIO LIVE';

  const atmosphere = useMemo(() => {
    const matching = studioCues.filter(c => c.actId === actId && c.type !== 'pause');
    const preferred =
      matching.find(c => c.type === 'sfx')
      || matching.find(c => c.type === 'music')
      || studioCues.find(c => c.type === 'sfx')
      || studioCues[0];
    if (!preferred) return '🎙️ Live Comparative Studio';
    if (preferred.label) {
      return preferred.type === 'music' ? `🕌 ${preferred.label}` : `🎙️ ${preferred.label}`;
    }
    return preferred.type === 'music'
      ? '🕌 Bed: Subtle vocal hum & duff'
      : '🎙️ Ambience: Scene atmosphere';
  }, [studioCues, actId]);

  useEffect(() => {
    if (activeTurnIndex < 0) return;
    const turn = turns[activeTurnIndex];
    if (!turn) return;
    const node = turnRefs.current[turn.id];
    node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeTurnIndex, turns]);

  const evidenceById = useMemo(() => {
    const map = new Map<string, LiveStudioEvidence>();
    for (const item of evidence) map.set(item.id, item);
    return map;
  }, [evidence]);

  const drawerItems = (drawerIds ?? [])
    .map(id => evidenceById.get(id))
    .filter(Boolean) as LiveStudioEvidence[];

  return (
    <div
      data-testid="comparative-live-studio-stage"
      className={`${profileFontClass(lang)} space-y-4`}
    >
      {/* Dark slate / emerald stage */}
      <div
        data-testid="studio-orb-stage"
        className="relative overflow-hidden rounded-3xl border border-emerald-900/40 bg-gradient-to-br from-[#0B1C18] via-[#0F2A24] to-[#071411] p-4 text-[#F7F2E4] shadow-lg sm:p-6"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(ellipse at 20% 0%, rgba(16,185,129,0.18), transparent 55%), radial-gradient(ellipse at 80% 100%, rgba(245,158,11,0.12), transparent 50%)',
          }}
        />

        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-emerald-200/80">
              <Radio className="h-3.5 w-3.5" aria-hidden />
              Live Acoustic Studio Stage
            </p>
            <h3 className={`${wallFontClass(lang)} mt-1 text-lg font-bold text-[#F9E7B9] sm:text-xl`}>
              Comparative Roundtable
            </h3>
          </div>
          <div
            data-testid="studio-atmosphere-pill"
            className="max-w-full rounded-full border border-emerald-500/35 bg-black/35 px-3 py-1.5 text-[11px] font-semibold leading-snug text-emerald-50 backdrop-blur-sm sm:max-w-[min(100%,28rem)]"
          >
            <span className="text-amber-200">{actLabel}</span>
            <span className="mx-1.5 text-emerald-500/70">·</span>
            <span>{atmosphere}</span>
          </div>
        </div>

        <div
          data-testid="studio-voice-orbs"
          className="relative mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-5"
        >
          {seatsPresent.map(({ id, present, meta }) => {
            const speaking = playing && activeSeat === id;
            const scale = speaking ? 1 + amplitude * 0.55 : present ? 1 : 0.92;
            const opacity = !present ? 0.35 : speaking ? 1 : playing ? 0.55 : 0.85;
            return (
              <div
                key={id}
                data-testid={`studio-orb-${id}`}
                data-speaking={speaking ? 'true' : 'false'}
                className="flex flex-col items-center gap-2 text-center"
                style={{ opacity }}
              >
                <div className="relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
                  {speaking && (
                    <>
                      <span
                        className="absolute inset-0 rounded-full"
                        style={{
                          boxShadow: `0 0 ${18 + amplitude * 36}px ${meta.glow}`,
                          transform: `scale(${1.05 + amplitude * 0.35})`,
                          opacity: 0.55 + amplitude * 0.35,
                          transition: 'transform 60ms linear, opacity 60ms linear',
                        }}
                      />
                      <span
                        className={`absolute inset-[-6px] rounded-full border ${meta.border} opacity-40`}
                        style={{
                          transform: `scale(${1.08 + amplitude * 0.25})`,
                          transition: 'transform 80ms linear',
                        }}
                      />
                    </>
                  )}
                  {!speaking && present && (
                    <span className={`absolute inset-[-4px] rounded-full border ${meta.border} opacity-25`} />
                  )}
                  <div
                    className={`relative h-16 w-16 rounded-full bg-gradient-to-br ${meta.orb} sm:h-[4.5rem] sm:w-[4.5rem]`}
                    style={{
                      transform: `scale(${scale})`,
                      transition: speaking ? 'transform 50ms linear' : 'transform 220ms ease',
                      boxShadow: speaking
                        ? `inset 0 0 18px rgba(255,255,255,0.25), 0 0 ${12 + amplitude * 28}px ${meta.glow}`
                        : 'inset 0 0 14px rgba(0,0,0,0.35)',
                    }}
                  />
                </div>
                <div>
                  <p className="text-[11px] font-extrabold tracking-wide text-[#F9E7B9] sm:text-[12px]">
                    {meta.short}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[10px] text-emerald-100/70 sm:text-[11px]">
                    {meta.label}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="relative mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="play-studio-roundtable"
            disabled={!unlocked || turns.length === 0}
            onClick={onPlayToggle}
            className="inline-flex items-center gap-2 rounded-full bg-[#D4AF37] px-4 py-2 text-[13px] font-extrabold text-[#073C30] disabled:opacity-50"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
            {playing ? 'Pause Studio' : 'Play Studio Roundtable'}
          </button>
          <span className="text-[11px] text-emerald-100/65">
            Multi-voice cast · Web Audio reactive orbs · Foley telemetry
          </span>
        </div>
      </div>

      {/* Interactive transcript */}
      <div
        ref={transcriptRef}
        data-testid="comparative-interactive-transcript"
        className="max-h-[28rem] space-y-2 overflow-y-auto pr-1"
      >
        {turns.map((turn, index) => {
          const seat = seatForSpeaker(turn.speaker);
          const meta = SEAT_META[seat];
          const active = activeTurnIndex === index && (playing || activeTurnIndex >= 0);
          return (
            <button
              key={turn.id}
              ref={el => {
                turnRefs.current[turn.id] = el;
              }}
              type="button"
              data-testid={`comparative-turn-${turn.id}`}
              data-speaker={turn.speaker}
              data-seat={seat}
              data-active={active ? 'true' : 'false'}
              data-tts-line-active={active && playing ? 'true' : undefined}
              disabled={!unlocked}
              onClick={() => onSeekTurn(index)}
              className={`block w-full rounded-2xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? `${meta.border} bg-sand ring-1 ${meta.ring}`
                  : 'border-gold/35 bg-sand/70 hover:border-pine/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-extrabold text-pine">{turn.speaker}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {turn.actId && (
                    <span className="rounded-full border border-gold/30 bg-parchment px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-muted">
                      {String(turn.actId).replace(/_/g, ' ')}
                    </span>
                  )}
                  {turn.evidenceIds && turn.evidenceIds.length > 0 && (
                    <span
                      role="link"
                      tabIndex={0}
                      data-testid={`comparative-source-pill-${turn.id}`}
                      onClick={e => {
                        e.stopPropagation();
                        setDrawerIds(turn.evidenceIds ?? []);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          setDrawerIds(turn.evidenceIds ?? []);
                        }
                      }}
                      className="cursor-pointer rounded-full border border-pine/35 bg-pine/10 px-2 py-0.5 text-[10px] font-semibold text-pine hover:bg-pine/15"
                    >
                      [Source] {turn.evidenceIds.length}
                    </span>
                  )}
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-ink">{turn.text}</p>
            </button>
          );
        })}
        {!turns.length && (
          <p className="text-[13px] text-muted">Roundtable transcript unlocks after Role 7 verification.</p>
        )}
      </div>

      {/* Source citation drawer */}
      {drawerIds && (
        <aside
          data-testid="comparative-source-drawer"
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-gold/40 bg-parchment shadow-2xl sm:max-w-lg"
        >
          <div className="flex items-center justify-between border-b border-gold/30 px-4 py-3">
            <h4 className="flex items-center gap-2 text-[14px] font-extrabold text-pine">
              <BookOpen className="h-4 w-4" aria-hidden />
              Verified primary sources
            </h4>
            <button
              type="button"
              aria-label="Close sources"
              className="rounded-full border border-gold/40 p-1.5 text-pine"
              onClick={() => setDrawerIds(null)}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {drawerItems.map(item => {
              const href = normalizeComparativeCanonicalUrl(item.canonicalUrl, {
                work: item.work,
                locator: item.locator,
                tradition: item.tradition,
              });
              return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-gold/35 bg-sand p-3 text-[13px] text-ink"
                >
                  <p className="font-extrabold text-pine">
                    [{item.tradition}] {item.work} · {item.locator}
                  </p>
                  <p className="mt-2 leading-relaxed">{item.permittedExcerpt}</p>
                  {item.translationText && item.translationText !== item.permittedExcerpt && (
                    <p className="mt-2 text-[12px] text-muted">{item.translationText}</p>
                  )}
                  {href && (
                    <a
                      className="mt-2 inline-block text-[12px] font-semibold text-emerald-800 underline"
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {href}
                    </a>
                  )}
                </article>
              );
            })}
            {!drawerItems.length && (
              <p className="text-[13px] text-muted">No opened primary excerpts bound to this turn.</p>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

export default ComparativeLiveStudioStage;
