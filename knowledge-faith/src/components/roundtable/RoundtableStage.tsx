import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { packSpeakerMeta, studioIdForCastKey } from '../research/studioStageAdapter.ts';
import type { Lang } from '../../shared/sources.ts';
import {
  CAST,
  PACK_ORB_DISC_ACTIVE,
  PACK_ORB_DISC_DEFAULT,
  PACK_ORBIT_RADIUS_PCT,
  PACK_ORBIT_START_DEG,
  PACK_SEATED_CAST,
  SEATED_CAST,
  packOrbitAngleDeg,
  seatPosition,
} from './cast.ts';
import { LiveSyncedTeleprompter } from './LiveSyncedTeleprompter.tsx';
import { RoundtableOrb } from './RoundtableOrb.tsx';
import { SeatMoreButton } from './SeatPopover.tsx';
import { containsArabicScript } from './scriptDisplay.ts';
import type { StudioCueMarkerKind } from '../../shared/research/comparative.ts';
import { PodcastDialMeter } from './PodcastDialMeter.tsx';
import './podcast-table.css';
import { StudioIcon } from './icons.tsx';
import type { CastKey, IconKey, OrbState, ScriptLine } from './types.ts';

function containsArabicInLine(text: string): boolean {
  return containsArabicScript(text);
}

export interface RoundtableChapterPill {
  id: string;
  label: string;
  turnIndex: number;
}

export interface RoundtableStageProps {
  lines: ScriptLine[];
  currentIndex: number;
  orbState: OrbState;
  liveLevels?: boolean;
  getAudioSource?: () => HTMLAudioElement | null;
  isPlaying: boolean;
  imranVoiceLabel?: string;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onRestart: () => void;
  onJumpToSpeaker: (speaker: CastKey) => void;
  /** Pause live broadcast before Hear Voice preview (player owns its own Audio). */
  onPauseBroadcast?: () => void;
  /** Optional secondary controls (rate, FX, etc.) rendered under the main row. */
  secondaryControls?: React.ReactNode;
  /**
   * `pack` = Card B Live Acoustic Studio embed: compact chrome, no duplicate
   * transport (parent owns play/pause/speed/MP3). Default `full` = dossier player.
   */
  variant?: 'full' | 'pack';
  /** Hide prev/play/next/restart when the parent already renders those controls. */
  hideTransport?: boolean;
  /** UI language for pack AGENT_REGISTRY discipline titles (Card B). */
  lang?: Lang;
  /** Card B chapter pills (திறப்பு / நூல் ஆதாரம் / உச்சம் / முடிவு …). */
  chapterPills?: RoundtableChapterPill[];
  activeChapterId?: string;
  onChapterSeek?: (turnIndex: number) => void;
  /** Seek by absolute speech/source index (12-segment timeline). */
  onSeekIndex?: (index: number) => void;
  /** Goosebump cue pulse for Astrolabe Mandala / Silk Ribbon. */
  cuePulse?: StudioCueMarkerKind | null;
}

function stripCues(text: string): string {
  return text.replace(/\[[^\]]*]/g, '').replace(/\s+/g, ' ').trim();
}

export function RoundtableStage(props: RoundtableStageProps) {
  const {
    lines,
    currentIndex,
    orbState,
    liveLevels,
    getAudioSource,
    isPlaying,
    imranVoiceLabel,
    onPlayPause,
    onPrev,
    onNext,
    onRestart,
    onJumpToSpeaker,
    onPauseBroadcast,
    secondaryControls,
    variant = 'full',
    hideTransport = false,
    lang = 'en',
    chapterPills = [],
    activeChapterId,
    onChapterSeek,
    onSeekIndex,
    cuePulse = null,
  } = props;

  const pack = variant === 'pack';
  const seatedKeys = pack ? PACK_SEATED_CAST : SEATED_CAST;
  const current = currentIndex >= 0 ? lines[currentIndex] : undefined;
  const speechLines = useMemo(() => lines.filter(l => l.type === 'speech' && l.text.trim()), [lines]);
  const speechIndex = current && current.type === 'speech' ? speechLines.findIndex(l => l.id === current.id) : -1;
  const activeSpeaker: CastKey | null =
    current && current.type === 'speech' && current.speaker !== 'Narrator' ? current.speaker : null;
  const activeSeat = activeSpeaker ? seatedKeys.indexOf(activeSpeaker) : -1;
  const cast = activeSpeaker ? CAST[activeSpeaker] : null;
  const packMeta = pack ? packSpeakerMeta(activeSpeaker, lang) : null;
  const speakerDisplayName = activeSpeaker
    ? (packMeta?.name ?? cast?.name ?? null)
    : null;

  const upNext = useMemo(() => {
    if (pack) return [];
    if (currentIndex < 0) return speechLines.slice(0, 2);
    const from = speechLines.findIndex(l => l.id === current?.id);
    return speechLines.slice(Math.max(0, from + 1), Math.max(0, from + 1) + 2);
  }, [current, currentIndex, pack, speechLines]);

  const nextLineText = useMemo(() => {
    if (speechIndex < 0) return speechLines[0] ? stripCues(speechLines[0].text) : '';
    const next = speechLines[speechIndex + 1];
    return next ? stripCues(next.text) : '';
  }, [speechIndex, speechLines]);

  const phoneBox = useRef<HTMLDivElement>(null);
  const [phoneK, setPhoneK] = useState(1);
  useLayoutEffect(() => {
    const el = phoneBox.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setPhoneK(Math.min(1, entry.contentRect.width / 358));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Distinguish preparing from idle so loading audio is not announced as idle.
  const speakerLabel =
    orbState === 'speaking' && speakerDisplayName
      ? `${speakerDisplayName} is speaking`
      : orbState === 'preparing'
        ? speakerDisplayName
          ? `Preparing ${speakerDisplayName}`
          : 'Preparing broadcast'
      : orbState === 'paused'
        ? 'Broadcast paused'
        : 'Roundtable idle';

  const lineText = current?.type === 'speech' ? stripCues(current.text) : '';
  const transportHidden = hideTransport || pack;
  const copy = lang === 'ta'
    ? { live: 'ஒலிபரப்பில்', paused: 'இடைநிறுத்தம்', ready: 'தயார்', loading: 'தயாராகிறது', table: 'கலந்துரையாடல்', absent: 'இந்த அத்தியாயத்தில் பேசவில்லை' }
    : lang === 'si'
      ? { live: 'විකාශය වෙමින්', paused: 'විරාමය', ready: 'සූදානම්', loading: 'සූදානම් වෙමින්', table: 'වටමේසය', absent: 'මෙම කථාංගයේ කතා නොකරයි' }
      : { live: 'On air', paused: 'Paused', ready: 'Ready to play', loading: 'Preparing audio', table: 'Roundtable', absent: 'No speaking turn in this episode' };
  const speakingNow = isPlaying || orbState === 'speaking';
  const teleprompterBadge = speakingNow ? copy.live
    : orbState === 'preparing' ? copy.loading
    : activeSpeaker && orbState === 'paused' ? copy.paused : copy.ready;
  const heardSeats = useMemo(() => new Set(speechLines.map(line => line.speaker)), [speechLines]);
  const nextSpeech = speechLines[speechIndex + 1];
  const nextSpeakerName = nextSpeech && nextSpeech.speaker !== 'Narrator' ? packSpeakerMeta(nextSpeech.speaker, lang).short : undefined;

  const packTeleprompter = (
    <LiveSyncedTeleprompter
      mode="podcast"
      lang={lang}
      className="podcast-transcript"
      getAudioSource={getAudioSource}
      nextSpeakerName={nextSpeakerName}
      badgeHeading={teleprompterBadge}
      speakerName={activeSpeaker ? packMeta?.name ?? copy.table : copy.table}
      speakerRole={activeSpeaker ? packMeta?.role : undefined}
      chapterTitle={
        chapterPills.find(p => p.id === activeChapterId)?.label
        || chapterPills[0]?.label
      }
      lineText={lineText}
      nextLineText={nextLineText}
      speechIndex={speechIndex}
      speechCount={speechLines.length}
      isPlaying={isPlaying || orbState === 'speaking'}
      onSeekIndex={index => {
        const turn = speechLines[index];
        if (turn) onSeekIndex?.(lines.indexOf(turn));
      }}
      chapterPills={chapterPills.map(({ id, label }) => ({ id, label }))}
      activeChapterId={activeChapterId}
      onChapterClick={id => {
        const pill = chapterPills.find(p => p.id === id);
        if (pill) onChapterSeek?.(pill.turnIndex);
      }}
      icon={<StudioIcon name={packMeta?.icon ?? 'mic'} size={20} />}
      cuePulse={isPlaying || orbState === 'speaking' ? cuePulse : null}
    />
  );

  const desktop = !pack ? (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="relative mx-auto h-[640px] w-[600px] max-w-full shrink-0">
        <StageCanvas
          size={600}
          center={300}
          ringOuter={230}
          ringOuterSoft={236}
          ringDashed={190}
          orbSize={320}
          orbOffset={140}
          seatRadius={230}
          disc={72}
          icon={30}
          showArabic
          beamR1={132}
          beamR2={188}
          seats={seatedKeys}
          activeSeat={activeSeat}
          orbState={orbState}
          liveLevels={liveLevels}
          imranVoiceLabel={imranVoiceLabel}
          onJumpToSpeaker={onJumpToSpeaker}
          onPauseBroadcast={onPauseBroadcast}
          speakerLabel={speakerLabel}
          seatMetaMode="dossier"
          lang={lang}
        />
      </div>
      <NowSpeakingPanel
        castKey={activeSpeaker}
        lineText={lineText}
        speechIndex={speechIndex}
        speechCount={speechLines.length}
        upNext={upNext}
        isPlaying={isPlaying}
        imranVoiceLabel={imranVoiceLabel}
        onPlayPause={onPlayPause}
        onPrev={onPrev}
        onNext={onNext}
        onRestart={onRestart}
        secondaryControls={secondaryControls}
        dense={false}
        hideTransport={transportHidden}
        hideUpNext={false}
        speakerMeta={null}
      />
    </div>
  ) : null;

  const packBeamAngle =
    activeSeat >= 0 ? packOrbitAngleDeg(activeSeat) : null;
  const packGold =
    (containsArabicInLine(lineText) || cuePulse === 'arabic_recitation')
    && (isPlaying || orbState === 'speaking');

  /** Card B desktop: 5/7 split — orbs left, live TTS teleprompter right. */
  const packLayout = pack ? (
    <div
      className="podcast-table-layout grid grid-cols-1 lg:grid-cols-12"
      data-testid="roundtable-pack-split"
    >
      <div className="podcast-table-bay lg:col-span-5" data-testid="roundtable-pack-orbs">
        <PackPrecisionOrbStage
          seats={seatedKeys}
          activeSeat={activeSeat}
          orbState={orbState}
          isPlaying={isPlaying || orbState === 'speaking'}
          gold={packGold}
          beamAngleDeg={packBeamAngle}
          getAudioSource={getAudioSource}
          heardSeats={heardSeats}
          absentLabel={copy.absent}
          onJumpToSpeaker={onJumpToSpeaker}
          lang={lang}
          speakerLabel={[copy.table, activeSpeaker ? packMeta?.short : null, teleprompterBadge].filter(Boolean).join(' · ')}
        />
      </div>
      <div className="podcast-reading-bay lg:col-span-7" data-testid="roundtable-pack-teleprompter">
        {packTeleprompter}
      </div>
    </div>
  ) : null;

  const phone = !pack ? (
    <div className="space-y-3.5 md:hidden">
      <div ref={phoneBox} className="w-full" style={{ height: 372 * phoneK }}>
        <div
          style={{
            width: 358,
            height: 372,
            transform: `scale(${phoneK})`,
            transformOrigin: 'top left',
          }}
        >
          <StageCanvas
            size={358}
            center={179}
            ringOuter={138}
            ringOuterSoft={143}
            ringDashed={110}
            orbSize={180}
            orbOffset={89}
            seatRadius={138}
            disc={48}
            icon={22}
            showArabic={false}
            beamR1={82}
            beamR2={108}
            seats={seatedKeys}
            activeSeat={activeSeat}
            orbState={orbState}
            liveLevels={liveLevels}
            imranVoiceLabel={imranVoiceLabel}
            onJumpToSpeaker={onJumpToSpeaker}
            onPauseBroadcast={onPauseBroadcast}
            speakerLabel={speakerLabel}
            compact
            showHearVoice
            seatMetaMode="dossier"
            lang={lang}
          />
        </div>
      </div>
      <NowSpeakingPanel
        castKey={activeSpeaker}
        lineText={lineText}
        speechIndex={speechIndex}
        speechCount={speechLines.length}
        upNext={upNext}
        isPlaying={isPlaying}
        imranVoiceLabel={imranVoiceLabel}
        onPlayPause={onPlayPause}
        onPrev={onPrev}
        onNext={onNext}
        onRestart={onRestart}
        secondaryControls={secondaryControls}
        dense
        hideTransport={transportHidden}
        hideUpNext={false}
        speakerMeta={null}
      />
    </div>
  ) : null;

  return (
    <div
      className={pack ? 'rt-studio podcast-broadcast' : 'rt-studio space-y-4'}
      // ResearchDesk themes (parchment/obsidian/sepia) omit --brand-green;
      // night tokens keep RoundtableOrb gradients + surface vars opaque.
      data-theme="night"
      data-testid={pack ? 'roundtable-orb-stage' : undefined}
      data-orb-design="roundtable-v2"
      data-pack-split={pack ? 'side-by-side' : undefined}
    >
      {!pack && <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-amber-400 md:text-[11px]">
            Live Studio · Roundtable
          </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <h2 className="font-display text-[26px] font-semibold leading-[30px] text-white md:text-[34px] md:leading-10">
                <span className="md:hidden">The Roundtable</span>
                <span className="hidden md:inline">The Roundtable of Scholars</span>
              </h2>
              <span className="font-kufi text-xl text-amber-300 md:text-2xl" dir="rtl" lang="ar">
                مجلس العلم
              </span>
            </div>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--gold-border)] bg-[var(--surface-raised)] px-3 py-1.5">
          <span
            className={`h-2 w-2 rounded-full bg-amber-300 ${orbState === 'speaking' ? 'rt-dot' : 'opacity-40'}`}
            aria-hidden
          />
          <span className="font-mono text-[11px] uppercase tracking-wide text-amber-300">
            {orbState === 'speaking' ? 'On Air' : 'Paused'}
          </span>
        </div>
      </header>}
      {pack ? (
        packLayout
      ) : (
        <>
          <div className="hidden md:block">{desktop}</div>
          {phone}
        </>
      )}
    </div>
  );
}

/**
 * Card B precision 8-orb radial stage:
 * startAngle −90° (Host at 12:00), exact 45° steps, orbit ≈39% of square container.
 * A damped broadcast meter and the movable arm identify the live seat.
 */
function PackPrecisionOrbStage({
  seats, activeSeat, orbState, isPlaying, gold, beamAngleDeg, getAudioSource,
  heardSeats, absentLabel, onJumpToSpeaker, lang, speakerLabel,
}: {
  seats: readonly CastKey[];
  activeSeat: number;
  orbState: OrbState;
  isPlaying: boolean;
  gold: boolean;
  beamAngleDeg: number | null;
  getAudioSource?: () => HTMLAudioElement | null;
  heardSeats: Set<CastKey>;
  absentLabel: string;
  onJumpToSpeaker: (speaker: CastKey) => void;
  lang: Lang;
  speakerLabel: string;
}) {
  const arm = useRef<HTMLDivElement>(null);
  const bearing = useRef(-90);
  useLayoutEffect(() => {
    if (beamAngleDeg === null || !arm.current) return;
    bearing.current += ((beamAngleDeg - bearing.current) % 360 + 540) % 360 - 180;
    arm.current.style.transform = `rotate(${bearing.current}deg)`;
  }, [beamAngleDeg]);

  return (
    <div
      className="podcast-table relative mx-auto aspect-square w-full max-w-[400px]"
      data-testid="pack-precision-orb-stage"
      data-orbit-radius-pct={PACK_ORBIT_RADIUS_PCT}
      data-orbit-start={PACK_ORBIT_START_DEG}
      data-seat-count={seats.length}
      data-orb-state={orbState}
      data-on-air={isPlaying}
      data-gold={gold}
      role="group"
      aria-label={speakerLabel}
    >
      <div className="podcast-turntable" aria-hidden>
        <span className="podcast-dial-ring podcast-dial-ring--outer" />
        <span className="podcast-dial-ring podcast-dial-ring--middle" />
        <div className="podcast-table-arm" ref={arm} hidden={activeSeat < 0} />
      </div>
      <PodcastDialMeter testId="pack-astrolabe-mandala" active={isPlaying} getAudioSource={getAudioSource} />
      {seats.map((key, i) => {
        const angleDeg = packOrbitAngleDeg(i);
        const rad = angleDeg * Math.PI / 180;
        const on = i === activeSeat;
        const disc = on ? PACK_ORB_DISC_ACTIVE : PACK_ORB_DISC_DEFAULT;
        const registry = packSpeakerMeta(key, lang);
        const castId = studioIdForCastKey(key);
        const available = heardSeats.has(key);
        const identity = castId && castId !== 'host' ? registry.name + ' · ' + castId : registry.name;
        const seatLabel = `${identity}, ${registry.role}${available ? '' : ' · ' + absentLabel}`;
        return (
          <div
            key={key}
            className="podcast-seat"
            data-seat-key={key}
            data-orbit-angle={angleDeg}
            data-current={on}
            data-available={available}
            style={{
              left: `${50 + PACK_ORBIT_RADIUS_PCT * Math.cos(rad)}%`,
              top: `${50 + PACK_ORBIT_RADIUS_PCT * Math.sin(rad)}%`,
              transform: `translate(-50%, -${disc / 2}px)`,
              '--seat-size': `${disc}px`,
            } as CSSProperties}
          >
            <button
              type="button"
              aria-label={seatLabel}
              aria-current={on ? 'true' : undefined}
              title={seatLabel}
              disabled={!available}
              onClick={() => onJumpToSpeaker(key)}
            >
              <span className="podcast-seat-disc">
                <StudioIcon name={registry.icon} size={19} />
                {castId && castId !== 'host' && <small className="podcast-seat-id">{castId}</small>}
              </span>
              <span className="podcast-seat-caption max-w-[92px] text-[11px] leading-tight break-words">
                {registry.short}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function StageCanvas(props: {
  size: number;
  center: number;
  ringOuter: number;
  ringOuterSoft: number;
  ringDashed: number;
  orbSize: 320 | 220 | 180 | 120;
  orbOffset: number;
  seatRadius: number;
  disc: number;
  icon: number;
  showArabic: boolean;
  beamR1: number;
  beamR2: number;
  seats: readonly CastKey[];
  activeSeat: number;
  orbState: OrbState;
  liveLevels?: boolean;
  imranVoiceLabel?: string;
  onJumpToSpeaker: (speaker: CastKey) => void;
  onPauseBroadcast?: () => void;
  speakerLabel: string;
  compact?: boolean;
  /** When false, Hear Voice popover is omitted (pack keeps chrome compact). */
  showHearVoice?: boolean;
  /** Pack uses AGENT_REGISTRY disciplines; dossier keeps CAST roles. */
  seatMetaMode?: 'dossier' | 'registry';
  lang?: Lang;
}) {
  const {
    size,
    center,
    ringOuter,
    ringOuterSoft,
    ringDashed,
    orbSize,
    orbOffset,
    seatRadius,
    disc,
    icon,
    showArabic,
    beamR1,
    beamR2,
    seats,
    activeSeat,
    orbState,
    liveLevels,
    imranVoiceLabel,
    onJumpToSpeaker,
    onPauseBroadcast,
    speakerLabel,
    compact,
    showHearVoice = true,
    seatMetaMode = 'dossier',
    lang = 'en',
  } = props;

  const seatCount = seats.length;
  const seatStep = 360 / Math.max(1, seatCount);

  const beam =
    activeSeat >= 0
      ? (() => {
          const a = ((PACK_ORBIT_START_DEG + activeSeat * seatStep) * Math.PI) / 180;
          return {
            x1: center + beamR1 * Math.cos(a),
            y1: center + beamR1 * Math.sin(a),
            x2: center + beamR2 * Math.cos(a),
            y2: center + beamR2 * Math.sin(a),
          };
        })()
      : null;

  return (
    <div
      className="relative"
      style={{ width: size, height: compact ? size + 14 : size + 40 }}
      data-seat-count={seatCount}
    >
      <svg className="absolute inset-0" width={size} height={size} aria-hidden>
        <circle
          cx={center}
          cy={center}
          r={ringOuter}
          fill="none"
          stroke="currentColor"
          className="text-amber-500/30"
          strokeWidth={1}
        />
        <circle
          cx={center}
          cy={center}
          r={ringOuterSoft}
          fill="none"
          stroke="currentColor"
          className="text-amber-500/15"
          strokeWidth={1}
        />
        <circle
          cx={center}
          cy={center}
          r={ringDashed}
          fill="none"
          stroke="currentColor"
          className="text-amber-500/10"
          strokeWidth={1}
          strokeDasharray="2 6"
        />
        {beam && (
          <line
            x1={beam.x1}
            y1={beam.y1}
            x2={beam.x2}
            y2={beam.y2}
            stroke="currentColor"
            className={`rt-beam text-amber-300 ${orbState === 'speaking' ? 'opacity-90' : 'opacity-30'}`}
            strokeWidth={1.5}
            strokeDasharray="3 9"
            strokeLinecap="round"
          />
        )}
      </svg>

      <div className="absolute" style={{ left: orbOffset, top: orbOffset }}>
        <RoundtableOrb size={orbSize} state={orbState} label={speakerLabel} liveLevels={liveLevels} />
      </div>

      {seats.map((key, i) => {
        const pos = seatPosition(i, center, seatRadius, seatCount);
        const on = i === activeSeat;
        const persona = CAST[key];
        const registry = seatMetaMode === 'registry' ? packSpeakerMeta(key, lang) : null;
        const seatName = registry?.short ?? persona.short;
        const seatRole = registry?.role ?? persona.role;
        const seatIcon = registry?.icon ?? persona.icon;
        const btnW = compact ? (seatCount > 6 ? 64 : 88) : 160;
        return (
          <div
            key={key}
            className={`rt-seat absolute flex flex-col items-center overflow-visible ${on ? 'is-on' : ''}`}
            data-seat-key={key}
            style={{
              width: btnW,
              left: pos.x - btnW / 2,
              top: pos.y - disc / 2,
            }}
          >
            <button
              type="button"
              aria-label={`${registry?.name ?? persona.name}, ${seatRole}`}
              onClick={() => onJumpToSpeaker(key)}
              // Keep overflow visible so .rt-disc active ring/glow/scale is not clipped.
              className="group flex w-full max-w-full flex-col items-center overflow-visible"
            >
              <span
                className={`rt-disc flex items-center justify-center rounded-full border-[1.5px] border-slate-700 bg-[var(--surface-panel)] ${
                  on ? 'border-amber-300' : ''
                }`}
                style={{ width: disc, height: disc }}
              >
                <StudioIcon name={seatIcon} size={icon} />
              </span>
              <span className="mt-1 w-full min-w-0 overflow-hidden px-0.5">
                <span
                  className={`rt-name block max-w-full truncate text-center font-semibold text-slate-300 ${compact ? 'text-[9px] leading-none' : 'text-[13px]'}`}
                  title={registry?.name ?? persona.name}
                >
                  {seatName}
                </span>
                {registry ? (
                  <span
                    className={`mt-0.5 block max-w-full truncate text-center text-slate-400 ${compact ? 'text-[7px] leading-none' : 'text-[11px]'}`}
                    title={seatRole}
                  >
                    {seatRole}
                  </span>
                ) : null}
                {showArabic && persona.ar ? (
                  <span className="font-islamic block text-[14px] text-slate-400" dir="rtl" lang="ar">
                    {persona.ar}
                  </span>
                ) : null}
              </span>
            </button>
            {showHearVoice ? (
              <div className="-mt-1">
                <SeatMoreButton
                  speaker={key}
                  imranVoiceLabel={imranVoiceLabel}
                  onPauseBroadcast={onPauseBroadcast}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function NowSpeakingPanel(props: {
  castKey: CastKey | null;
  lineText: string;
  speechIndex: number;
  speechCount: number;
  upNext: ScriptLine[];
  isPlaying: boolean;
  imranVoiceLabel?: string;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onRestart: () => void;
  secondaryControls?: React.ReactNode;
  dense: boolean;
  hideTransport?: boolean;
  hideUpNext?: boolean;
  /** When set (Card B pack), use AGENT_REGISTRY name/role/ElevenLabs voice — not dossier CAST. */
  speakerMeta?: {
    name: string;
    role: string;
    voiceLabel: string;
    icon: IconKey;
  } | null;
}) {
  const cast = props.castKey ? CAST[props.castKey] : null;
  const meta = props.speakerMeta;
  const displayName = meta?.name ?? cast?.name ?? 'Studio';
  const displayRole = meta?.role ?? cast?.role ?? 'Waiting';
  const displayIcon = meta?.icon ?? cast?.icon ?? 'mic';
  const voice = meta
    ? (meta.voiceLabel.trim() ? meta.voiceLabel.toUpperCase() : '')
    : props.castKey === 'Shaykh Imran al-Hasani' && props.imranVoiceLabel
      ? props.imranVoiceLabel.toUpperCase()
      : cast?.geminiVoice.toUpperCase() ?? '—';
  const denseHeading = props.isPlaying
    ? (voice ? `Now speaking · Voice ${voice}` : props.castKey ? 'Now speaking' : 'Waiting')
    : props.castKey
      ? (voice ? `Paused · Voice ${voice}` : 'Paused')
      : 'Waiting';

  return (
    <div className={`flex min-w-0 flex-1 flex-col gap-4 ${props.dense ? 'rounded-[20px] border border-slate-800 bg-[var(--surface-panel)] p-[18px]' : ''}`}>
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-500">
          {props.dense ? denseHeading : (props.isPlaying ? 'Now speaking' : props.castKey ? 'Paused' : 'Waiting')}
        </p>
        <div className="mt-2 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-[14px] border border-[var(--gold-border)] bg-[var(--surface-raised)]">
            <StudioIcon name={displayIcon} size={props.dense ? 20 : 22} />
          </div>
          <div className="min-w-0">
            <p className={`font-display font-semibold text-white ${props.dense ? 'text-[22px] leading-[26px]' : 'text-[32px] leading-[38px]'}`}>
              {displayName}
            </p>
            {!props.dense && (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-slate-400">{displayRole}</span>
                {voice ? (
                  <span className="rounded-full border border-[var(--gold-border)] px-2 py-0.5 font-mono text-[10px] text-amber-300">
                    Voice · {voice}
                  </span>
                ) : null}
              </div>
            )}
            {props.dense && <p className="text-xs text-slate-400">{displayRole}</p>}
          </div>
        </div>
      </div>

      <div className="relative rounded-3xl border border-[var(--gold-border)] bg-[var(--surface-panel)] p-5 shadow-[0_0_40px_rgba(195,154,52,.08)] md:p-7">
        <span className="absolute right-4 top-3 font-islamic text-xl text-amber-500/60" aria-hidden>
          ۞
        </span>
        <p
          className={`font-serif italic text-slate-100 ${props.dense ? 'min-h-[78px] text-[19px] leading-[26px]' : 'min-h-[108px] text-[26px] leading-9'}`}
        >
          {props.lineText ? `“${props.lineText}”` : '“Press Play Broadcast to begin.”'}
        </p>
        <div className="mt-4 flex flex-wrap gap-1">
          {Array.from({ length: Math.max(props.speechCount, 1) }).map((_, i) => (
            <span
              key={i}
              className={`h-[3px] flex-1 rounded-sm ${
                i < props.speechIndex ? 'bg-amber-600' : i === props.speechIndex ? 'bg-amber-300' : 'bg-slate-800'
              }`}
            />
          ))}
        </div>
        <p className="mt-2 font-mono text-[11px] text-slate-500">
          Line {Math.max(props.speechIndex + 1, 0)} of {props.speechCount || 0}
        </p>
      </div>

      {!props.hideTransport && (
        <div className={`flex items-center gap-2 ${props.dense ? '' : ''}`}>
          <button
            type="button"
            aria-label="Previous line"
            className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-slate-800 bg-[var(--surface-raised)] text-slate-300"
            onClick={props.onPrev}
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            className={`inline-flex h-12 items-center justify-center gap-2 rounded-[14px] bg-amber-500 px-[22px] font-bold text-[var(--on-gold)] ${props.dense ? 'flex-1' : ''}`}
            onClick={props.onPlayPause}
          >
            {props.isPlaying ? <Pause size={18} /> : <Play size={18} />}
            {props.isPlaying ? 'Pause' : 'Play Broadcast'}
          </button>
          <button
            type="button"
            aria-label="Next line"
            className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-slate-800 bg-[var(--surface-raised)] text-slate-300"
            onClick={props.onNext}
          >
            <SkipForward size={18} />
          </button>
          <button
            type="button"
            aria-label="Restart"
            className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-slate-800 bg-[var(--surface-raised)] text-slate-300"
            onClick={props.onRestart}
          >
            <RotateCcw size={18} />
          </button>
        </div>
      )}

      {props.secondaryControls}

      {!props.hideUpNext && (
        <div>
          <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">Up next</p>
          <div className="space-y-2">
            {props.upNext.length === 0 && (
              <p className="rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3 text-[13px] text-slate-500">
                No further lines.
              </p>
            )}
            {props.upNext.map(line => (
              <div key={line.id} className="flex gap-3 rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3">
                <span className="w-[120px] shrink-0 text-[13px] font-semibold text-slate-300">
                  {CAST[line.speaker]?.short ?? line.speaker}
                </span>
                <span className="text-[13px] leading-5 text-slate-400">{stripCues(line.text)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
