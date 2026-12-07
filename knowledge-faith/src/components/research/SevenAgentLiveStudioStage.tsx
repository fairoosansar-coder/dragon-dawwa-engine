/**
 * Live studio atmosphere for the Islamic 7-Agent Roundtable:
 * Host + Agents 01–07 named orbs with discipline badges + Ambience / Vocal-Duff telemetry pill.
 * Always shows all 8 cast seats (4×2 on phones) with Siri/Perplexity-class glassy motion.
 */

import { useMemo } from 'react';
import { Radio } from 'lucide-react';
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
import {
  LiveOrbSparkleField,
  useAggressiveVocalAmplitude,
} from './LiveOrbSparkleField.tsx';

export type HubSeatId = StudioCastId;

export function SevenAgentLiveStudioStage({
  lang,
  turns,
  studioCues = [],
  activeTurnIndex,
  playing,
  atmosphereDetail,
  castFocused = false,
}: {
  lang: Lang;
  turns: readonly RoundtableTurn[];
  studioCues?: readonly ComparativeStudioCue[];
  activeTurnIndex: number;
  playing: boolean;
  atmosphereDetail?: string | null;
  /** Podcast / Roundtable focus — keep all 8 orbs lively even before audio starts. */
  castFocused?: boolean;
}) {
  const live = playing || castFocused;
  const amplitude = useAggressiveVocalAmplitude(live);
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
      data-cast-count={seats.length}
      data-cast-focused={castFocused ? 'true' : undefined}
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
        <LiveOrbSparkleField active={live} amplitude={amplitude} />

        <div className="relative z-[2] flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-emerald-200/80">
              <Radio className="h-3.5 w-3.5" aria-hidden />
              LIVE ACOUSTIC STUDIO STAGE
            </p>
            <p className="mt-1 text-sm font-bold text-[#F9E7B9]">
              Brother Feroz · Dr. Layla al-Kasimi → Shaykh Yusuf al-Azhari
            </p>
            <p
              data-testid="seven-agent-orb-count-label"
              className="mt-0.5 text-[10px] font-semibold text-emerald-200/70"
            >
              {lang === 'ta'
                ? '8 உயிருள்ள குரல்கள் · 7 முகவர் + தொகுப்பாளர்'
                : lang === 'si'
                  ? 'ජීවමාන හඬ 8 · නියෝජිතයන් 7 + සත්කාරක'
                  : '8 living voices · 7 agents + host'}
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

        {/* Always 4×2 on phones so all 8 orbs stay in-viewport (no 2-col scroll crop). */}
        <div
          data-testid="seven-agent-orb-grid"
          className="relative z-[2] mt-4 grid grid-cols-4 gap-2 sm:gap-3 lg:grid-cols-8"
        >
          {seats.map(({ id, meta }) => {
            const isActive = playing && activeSeat === id;
            const idlePulse = live && !isActive ? 1 + amplitude * 0.08 : 1;
            const scale = isActive ? 1 + amplitude * 0.72 : idlePulse;
            const glow = isActive
              ? `0 0 ${26 + amplitude * 56}px ${meta.orb.glow}, 0 0 ${10 + amplitude * 22}px rgba(255,255,255,0.35), inset 0 0 ${12 + amplitude * 18}px rgba(255,255,255,0.28)`
              : live
                ? `0 0 ${10 + amplitude * 14}px ${meta.orb.glow}, inset 0 0 10px rgba(255,255,255,0.12)`
                : 'inset 0 0 8px rgba(255,255,255,0.08)';
            return (
              <div
                key={id}
                data-testid={`seven-agent-orb-${id}`}
                data-orb-name={meta.name}
                data-orb-active={isActive ? 'true' : undefined}
                data-orb-state={isActive ? 'speaking' : live ? 'listening' : 'idle'}
                className="flex min-w-0 flex-col items-center gap-1 text-center sm:gap-1.5"
              >
                <div className="relative flex w-full max-w-[3.75rem] items-center justify-center aspect-square sm:max-w-[4.25rem] sm:h-16 sm:w-16 sm:max-w-none">
                  <div
                    aria-hidden
                    className="absolute inset-[6%] rounded-full border border-white/25 bg-white/5 backdrop-blur-[2px]"
                    style={{
                      boxShadow: isActive
                        ? `0 0 ${18 + amplitude * 28}px ${meta.orb.glow}`
                        : '0 0 8px rgba(0,0,0,0.25)',
                      transform: `scale(${isActive ? 1 + amplitude * 0.12 : 1})`,
                      transition: 'transform 60ms linear, box-shadow 60ms linear',
                    }}
                  />
                  <div
                    className={`relative h-[68%] w-[68%] max-h-14 max-w-14 rounded-full bg-gradient-to-br ${meta.orb.gradient} sm:h-14 sm:w-14 sm:max-h-none sm:max-w-none`}
                    style={{
                      transform: `scale(${scale})`,
                      boxShadow: glow,
                      transition: isActive
                        ? 'transform 40ms linear, box-shadow 40ms linear'
                        : 'transform 180ms ease, box-shadow 180ms ease',
                    }}
                  >
                    <span
                      aria-hidden
                      className="pointer-events-none absolute left-[18%] top-[14%] h-[28%] w-[38%] rounded-full bg-white/55 blur-[1px]"
                    />
                  </div>
                </div>
                <span className="max-w-full truncate text-[8px] font-extrabold leading-tight text-emerald-50 min-[380px]:text-[9px] sm:text-[10px]">
                  {meta.name.replace(' (Host)', '')}
                </span>
                <span className="max-w-full truncate text-[8px] font-semibold uppercase tracking-wide text-emerald-200/75 sm:text-[9px]">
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
