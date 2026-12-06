/**
 * Live studio atmosphere for the Islamic 7-Agent Roundtable:
 * Host + Agents 01–07 named orbs with discipline badges + Ambience / Vocal-Duff telemetry pill.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import { useAudioState } from '../../lib/audio.ts';
import { profileFontClass } from '../../lib/typography.ts';
import {
  AGENT_REGISTRY,
  STUDIO_CAST_ORDER,
  sevenAgentCastPillLabel,
  studioCastIdForSpeaker,
  type StudioCastId,
} from '../../shared/agentRegistry.ts';
import type { ComparativeStudioCue } from '../../shared/research/comparative.ts';
import type { RoundtableTurn } from '../../shared/sevenAgentTypes.ts';
import type { Lang } from '../../shared/sources.ts';

export type HubSeatId = StudioCastId;

function useVocalAmplitude(active: boolean): number {
  const audioState = useAudioState();
  const [level, setLevel] = useState(0.18);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    if (!active) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      setLevel(0.16);
      return;
    }

    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      phaseRef.current += 0.085;
      const p = phaseRef.current;
      const pulse =
        0.28 +
        Math.sin(p) * 0.16 +
        Math.sin(p * 2.15) * 0.08 +
        Math.sin(p * 5.1) * 0.04;
      setLevel(Math.max(0.14, Math.min(0.94, pulse)));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [active, audioState.status, audioState.id]);

  return level;
}

export function SevenAgentLiveStudioStage({
  lang,
  turns,
  studioCues = [],
  activeTurnIndex,
  playing,
  atmosphereDetail,
}: {
  lang: Lang;
  turns: readonly RoundtableTurn[];
  studioCues?: readonly ComparativeStudioCue[];
  activeTurnIndex: number;
  playing: boolean;
  atmosphereDetail?: string | null;
}) {
  const amplitude = useVocalAmplitude(playing);
  const activeTurn = activeTurnIndex >= 0 ? turns[activeTurnIndex] : null;
  const activeSeat = activeTurn ? studioCastIdForSpeaker(activeTurn.speaker) : null;

  const seats = useMemo(
    () => STUDIO_CAST_ORDER.map(id => ({ id, meta: AGENT_REGISTRY[id] })),
    [],
  );

  const actId =
    activeTurn?.actId
    || turns[0]?.actId
    || 'opening_scene';

  const atmosphere = useMemo(() => {
    if (atmosphereDetail?.trim()) return atmosphereDetail.trim();
    const matching = studioCues.filter(c => c.actId === actId && c.type !== 'pause');
    const preferred =
      matching.find(c => c.type === 'music')
      || matching.find(c => c.type === 'sfx')
      || studioCues.find(c => c.type === 'music')
      || studioCues.find(c => c.type === 'sfx')
      || studioCues[0];
    if (!preferred) return '🎙️ Ambience · Live Studio';
    if (preferred.type === 'music') {
      return preferred.label?.includes('🕌')
        ? preferred.label
        : `🕌 Vocal & Duff Bed`;
    }
    return preferred.label?.startsWith('🎙️')
      ? preferred.label
      : `🎙️ Ambience`;
  }, [studioCues, actId, atmosphereDetail]);

  return (
    <div
      data-testid="seven-agent-live-studio-stage"
      className={`${profileFontClass(lang)} mb-4`}
    >
      <div
        data-testid="seven-agent-orb-stage"
        className="relative overflow-hidden rounded-3xl border border-emerald-900/30 bg-gradient-to-br from-[#0B1C18] via-[#0F2A24] to-[#071411] p-4 text-[#F7F2E4] shadow-md sm:p-5"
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
              LIVE ACOUSTIC STUDIO STAGE
            </p>
            <p className="mt-1 text-sm font-bold text-[#F9E7B9]">
              Brother Feroz · Dr. Layla al-Kasimi → Shaykh Yusuf al-Azhari
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              data-testid="seven-agent-cast-pill"
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-950/50 px-3 py-1.5 text-[11px] font-bold text-emerald-100"
              title={seats.map(s => s.meta.name).join(' · ')}
            >
              <span className="truncate">{sevenAgentCastPillLabel(lang)}</span>
            </div>
            <div
              data-testid="seven-agent-atmosphere-pill"
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-amber-400/40 bg-amber-950/40 px-3 py-1.5 text-[11px] font-bold text-amber-100"
            >
              <span className="truncate">{atmosphere}</span>
            </div>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-3 min-[400px]:grid-cols-4 min-[400px]:gap-3 sm:gap-4 lg:grid-cols-8">
          {seats.map(({ id, meta }) => {
            const isActive = playing && activeSeat === id;
            const scale = isActive ? 1 + amplitude * 0.35 : 1;
            const glow = isActive
              ? `0 0 ${18 + amplitude * 28}px ${meta.orb.glow}`
              : '0 0 0 transparent';
            return (
              <div
                key={id}
                data-testid={`seven-agent-orb-${id}`}
                data-orb-name={meta.name}
                data-orb-active={isActive ? 'true' : undefined}
                className="flex min-w-0 flex-col items-center gap-1.5 text-center sm:gap-2"
              >
                <div className="flex w-full max-w-[4.5rem] items-center justify-center aspect-square sm:h-16 sm:w-16 sm:max-w-none">
                  <div
                    className={`h-[72%] w-[72%] max-h-16 max-w-16 rounded-full bg-gradient-to-br ${meta.orb.gradient} shadow-lg transition-transform duration-150 sm:h-16 sm:w-16 sm:max-h-none sm:max-w-none`}
                    style={{
                      transform: `scale(${scale})`,
                      boxShadow: glow,
                    }}
                  />
                </div>
                <span className="max-w-full truncate text-[9px] font-extrabold leading-tight text-emerald-50 min-[400px]:text-[10px]">
                  {meta.name.replace(' (Host)', '')}
                </span>
                <span className="max-w-full truncate text-[9px] font-semibold uppercase tracking-wide text-emerald-200/75">
                  {meta.titles[lang] || meta.titles.en}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
