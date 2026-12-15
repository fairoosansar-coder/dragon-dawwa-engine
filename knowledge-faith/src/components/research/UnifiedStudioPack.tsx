/**
 * Studio Pack for Islamic Knowledge Hub — exclusive mode tabs:
 * Bayan | Podcast (7-Agent + Host) | 7 agent individual voice-over.
 * Only the selected mode’s stage/controls render. Bayan uses the shared
 * Astrolabe Resonance Mandala (StudioAcousticVisualizer). Podcast uses
 * RoundtableStage pack embed (precision 8-orb radial + mandala + silk ribbon).
 *
 * Live Play and Download MP3 share the same mastered pipeline
 * (`bayan-mix` / `studio-mix`: Arabic same-narrator EL, masjid aecho, halal beds, −16 LUFS).
 * Warm master is preferred for audible Play; LBL ElevenLabs is the fallback
 * while the mix is building. One audio owner — path buttons play, never
 * toggle-off an already-playing session when intent=play.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Headphones,
  Mic,
  Pause,
  Play,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  studioCardId,
  trackEvent,
} from '../../client/lib/analytics.ts';
import {
  bindExternalStop,
  bindPlaybackOwnershipLost,
  claimPlayback,
  setAudioPlaybackRate,
} from '../../lib/audio.ts';
import {
  resolveSpeechStartChunkIndex,
  sharedLineTts,
  useLineByLineTts,
} from '../../lib/lineByLineTts.ts';
import { profileFontClass } from '../../lib/typography.ts';
import {
  episodeMasterKey,
  episodeMasterScriptDigest,
  loadEpisodeMaster,
  saveEpisodeMaster,
} from '../../engine/utils/episodeAudio.ts';
import type { HadithPlaybackSpeed } from '../../shared/hadithVoices.ts';
import { splitArabicAndVernacular } from '../../shared/research/arabicSpeechKind.ts';
import {
  BAYAN_MASTER_REVISION,
  ROUNDTABLE_MASTER_REVISION,
  bayanAmbientPillLabel,
  bayanMovementHeading,
  bayanSpeakerBadge,
  cleanSpeakableBayanText,
  parseBayanDualVoiceScript,
  prepBayanElevenV3Speech,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import type { StudioCueMarker, StudioCueMarkerKind } from '../../shared/research/comparative.ts';
import { activeHalalCueMarker } from '../../shared/research/halalCueMarkers.ts';
import {
  actIdForRoundtableChapter,
  islamicBayanSectionsComplete,
  scholarlyMatrixReady,
  stage7StudioScriptsSettled,
  stampRoundtableChapters,
  type SevenAgentResearchDossier,
} from '../../shared/sevenAgentTypes.ts';
import { shouldSkipPaidStudioMix } from '../../shared/research/dossierLanguage.ts';
import type { ArchiveStudioPayload } from '../../shared/research/archiveSession.ts';
import type { Lang } from '../../shared/sources.ts';
import { resolveArchiveAudio } from '../../lib/archiveApi.ts';
import { LiveSyncedTeleprompter } from '../roundtable/LiveSyncedTeleprompter.tsx';
import { containsArabicScript } from '../roundtable/scriptDisplay.ts';
import { StudioAcousticVisualizer } from '../roundtable/StudioAcousticVisualizer.tsx';
import { RoundtableStage } from '../roundtable/RoundtableStage.tsx';
import type { CastKey } from '../roundtable/types.ts';
import { AudioLoadingSpinner } from '../AudioLoadingSpinner.tsx';
import {
  roundtableTurnsToScriptLines,
  studioOrbState,
} from './studioStageAdapter.ts';

type PackCard = 'bayan' | 'roundtable';
type StudioMode = 'bayan' | 'podcast' | 'agents';
type BayanSpeed = 0.9 | 1;
type RoundtableSpeed = 1 | 1.15;
type MixIntent = 'toggle' | 'play';

/** Map Card A 0.9× onto Hadith LBL speeds (0.85 | 1 | 1.15). */
function toLblSpeed(speed: number): HadithPlaybackSpeed {
  if (speed < 0.95) return 0.85;
  if (speed > 1.05) return 1.15;
  return 1;
}

/**
 * Card A speakers: chapter headings use cute female Anika (Dr. Layla / Agent 01);
 * Bayan body stays Shaykh Yusuf (Agent 07). Never Host dual-cast.
 */
function bayanNarratorSpeaker(role?: BayanVoiceRole): string {
  if (role === 'presenter') return 'Dr. Layla al-Kasimi';
  return 'Shaykh Yusuf al-Azhari';
}

/**
 * Map a Bayan segment index onto the first expanded LBL *input-line* index.
 * Values in `segStarts` are pre-batch line indexes for `lineTts.start` /
 * `jumpToSource` — never compare them to post-batch `lineTts.lines.length`.
 */
function bayanLblStartForSegment(
  segStarts: readonly number[],
  seekSegIndex: number,
): number {
  return resolveSpeechStartChunkIndex(
    segStarts,
    seekSegIndex,
    Number.MAX_SAFE_INTEGER,
  );
}

const TTS_FIRST_LINE_TIMEOUT_MS = 12_000;

interface MixTiming {
  lineId?: string;
  segmentId?: string;
  offsetSec: number;
  durationSec: number;
  role?: BayanVoiceRole;
  movementId?: string;
}

function chapterPillsForTurns(
  turns: SevenAgentResearchDossier['roundtableTurns'],
  lang: Lang,
): Array<{ id: string; label: string; turnIndex: number }> {
  const stamped = stampRoundtableChapters(turns ?? []);
  const seen = new Set<string>();
  const pills: Array<{ id: string; label: string; turnIndex: number }> = [];
  // Labels track the true 5-act remapping in actIdForRoundtableChapter:
  // opening_scene=Cold Open · tradition_seat=Host Welcome · islamic_seat=Scriptural
  // common_seat=Climax · closing=Takeaway / Du’a
  // Teleprompter chapter pills — திறப்பு / நூல் ஆதாரம் / உச்சம் / முடிவு (+ SI/EN).
  const labels: Record<string, { en: string; ta: string; si: string }> = {
    opening_scene: {
      en: 'Opening',
      ta: 'திறப்பு',
      si: 'විවෘතය',
    },
    tradition_seat: {
      en: 'Welcome',
      ta: 'வரவேற்பு',
      si: 'පිළිගැනීම',
    },
    islamic_seat: {
      en: 'Scriptural',
      ta: 'நூல் ஆதாரம்',
      si: 'ශාස්ත්‍රීය',
    },
    common_seat: {
      en: 'Climax',
      ta: 'உச்சம்',
      si: 'උච්චතමය',
    },
    closing: {
      en: 'Close',
      ta: 'முடிவு',
      si: 'අවසානය',
    },
  };
  stamped.forEach((turn, idx) => {
    const act = turn.actId || actIdForRoundtableChapter(turn.chapter);
    if (!act || seen.has(act)) return;
    seen.add(act);
    const pack = labels[act] || labels.opening_scene;
    pills.push({
      id: act,
      label: lang === 'ta' ? pack.ta : lang === 'si' ? pack.si : pack.en,
      turnIndex: idx,
    });
  });
  return pills;
}

function downloadBase64Audio(
  audioBase64: string,
  mimeType: string,
  filename: string,
): void {
  const bytes = Uint8Array.from(atob(audioBase64), c => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type StudioMasterReadyEvent = {
  card: 'bayan' | 'roundtable';
  payload: ArchiveStudioPayload;
};

/** Card A LBL ids are `…:bayan` or `…:bayan:<digest>` — never Roundtable's `…:roundtable-lbl`. */
export function isBayanLblSessionId(id: string | null | undefined): boolean {
  return Boolean(id && /(?:^|:)bayan(?::[^:]+)?$/.test(id));
}

/** Detached Card A mix <audio> survives React remount unless we keep a module handle. */
let liveBayanMixEl: HTMLAudioElement | null = null;
let liveBayanMixUrl: string | null = null;

/** Stop leftover Bayan mix + Bayan LBL only. Does not touch Roundtable. */
export function stopLeftoverBayanPlayback() {
  if (liveBayanMixEl) {
    try {
      liveBayanMixEl.pause();
      liveBayanMixEl.src = '';
    } catch {
      /* ignore */
    }
    liveBayanMixEl = null;
  }
  if (liveBayanMixUrl) {
    try {
      URL.revokeObjectURL(liveBayanMixUrl);
    } catch {
      /* ignore */
    }
    liveBayanMixUrl = null;
  }
  const liveId = sharedLineTts.getSnapshot().sessionId;
  if (isBayanLblSessionId(liveId)) {
    sharedLineTts.stop();
  }
}

export function UnifiedStudioPack({
  dossier,
  lang,
  disabled = false,
  initialBayanPayload = null,
  initialPodcastPayload = null,
  onMasterReady,
}: {
  dossier: SevenAgentResearchDossier;
  lang: Lang;
  disabled?: boolean;
  /** Hydrated Card A master from Saved Archive / Platform Audit (instant Play + Download). */
  initialBayanPayload?: ArchiveStudioPayload | null;
  /** Hydrated Card B master from Saved Archive / Platform Audit. */
  initialPodcastPayload?: ArchiveStudioPayload | null;
  /** Fires when Stage-2 masters land so Save can auto-update the archive session. */
  onMasterReady?: (event: StudioMasterReadyEvent) => void;
}) {
  const roundtableTurns = useMemo(
    () => stampRoundtableChapters(dossier.roundtableTurns ?? []),
    [dossier.roundtableTurns],
  );
  const bayanSegments = useMemo(
    () =>
      parseBayanDualVoiceScript({
        lang,
        islamicBayan: dossier.islamicBayan,
        verdictHeadline: dossier.verdictHeadline,
        executiveSummary: dossier.executiveSummary,
      }),
    [lang, dossier.islamicBayan, dossier.verdictHeadline, dossier.executiveSummary],
  );
  const chapterPills = useMemo(
    () => chapterPillsForTurns(roundtableTurns, lang),
    [roundtableTurns, lang],
  );
  /** Invalidate IndexedDB masters when Bayan / Roundtable script text changes. */
  const bayanScriptDigest = useMemo(
    () =>
      episodeMasterScriptDigest(
        bayanSegments.map(s => `${s.id}|${s.text || s.displayText || ''}`).join('\n'),
      ),
    [bayanSegments],
  );
  const roundtableScriptDigest = useMemo(
    () =>
      episodeMasterScriptDigest(
        roundtableTurns
          .map((t, i) => `${t.id || `rt:${i}`}|${t.speaker}|${t.text}`)
          .join('\n'),
      ),
    [roundtableTurns],
  );
  /** Live digests for async fetch completion — closed-over memo values stay stale. */
  const bayanScriptDigestRef = useRef(bayanScriptDigest);
  bayanScriptDigestRef.current = bayanScriptDigest;
  const roundtableScriptDigestRef = useRef(roundtableScriptDigest);
  roundtableScriptDigestRef.current = roundtableScriptDigest;

  // Roundtable keeps the stable pack prefix. Card A LBL must include the Bayan
  // digest so a leftover `…:bayan` session cannot match the newly selected script.
  const packSessionPrefix = `studio-pack:${dossier.id || 'episode'}:`;
  const bayanSessionId = `${packSessionPrefix}bayan:${bayanScriptDigest}`;
  const roundtableLblSessionId = `${packSessionPrefix}roundtable-lbl`;
  const lineTts = useLineByLineTts(packSessionPrefix);
  /** Stable prefix for unmount cleanup — avoid stale null sessionId from initial render. */
  const packSessionPrefixRef = useRef(packSessionPrefix);
  packSessionPrefixRef.current = packSessionPrefix;
  /** Set while this pack owns a shared LBL session; unmount reads this, not a stale hook snap. */
  const ownedLblSessionRef = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const requestGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const timingsRef = useRef<MixTiming[]>([]);
  const activeCardRef = useRef<PackCard | null>(null);
  type WarmMasterPayload = {
    audioBase64: string;
    mimeType: string;
    timings: MixTiming[];
    cueMarkers: StudioCueMarker[];
    detail: string | null;
    lang: Lang;
    scriptDigest: string;
  };
  /** Server/client premix payload for Card B — enables zero-delay Play after Stage-2. */
  const roundtablePremixRef = useRef<WarmMasterPayload | null>(null);
  /** Soft-prefetched Card A continuous MP3 — Play prefers this for zero-stall. */
  const bayanMixRef = useRef<WarmMasterPayload | null>(null);
  const prefetchGenRef = useRef(0);
  const bayanPrefetchGenRef = useRef(0);
  const bayanPrefetchAbortRef = useRef<AbortController | null>(null);
  /** Live LBL source index — async master handoff must not close over a stale render snap. */
  const lblSourceIndexRef = useRef(-1);
  /**
   * Card A LBL may expand one Bayan segment into Arabic + vernacular source
   * rows. These maps keep chapter seek / master handoff on segment indices.
   */
  const bayanLblSourceToSegRef = useRef<number[]>([]);
  const bayanLblSegStartRef = useRef<number[]>([]);
  {
    const src = lineTts.currentSourceIndex;
    if (
      lineTts.sessionId === bayanSessionId
      && src >= 0
      && bayanLblSourceToSegRef.current.length > 0
    ) {
      const mapped = bayanLblSourceToSegRef.current[src];
      lblSourceIndexRef.current = typeof mapped === 'number' ? mapped : src;
    } else {
      lblSourceIndexRef.current = src;
    }
  }
  /** Bumps on every master start so deferred metadata/play callbacks ignore superseded elements. */
  const masterPlayGenRef = useRef(0);

  const [activeCard, setActiveCard] = useState<PackCard | null>(null);
  const [busyCard, setBusyCard] = useState<PackCard | null>(null);
  const [playing, setPlaying] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [bayanSpeed, setBayanSpeed] = useState<BayanSpeed>(1);
  const [rtSpeed, setRtSpeed] = useState<RoundtableSpeed>(1);
  /** Exclusive top mode — only one stage/controls surface mounts at a time. */
  const [studioMode, setStudioMode] = useState<StudioMode>('bayan');
  /** Collapse within the active mode card (does not reveal other modes). */
  const [roundtableExpanded, setRoundtableExpanded] = useState(true);
  const [bayanExpanded, setBayanExpanded] = useState(true);
  const [chapterLabel, setChapterLabel] = useState('');
  const [speakerLabel, setSpeakerLabel] = useState('');
  const [activeTurn, setActiveTurn] = useState(-1);
  const [downloadPayload, setDownloadPayload] = useState<{
    card: PackCard;
    audioBase64: string;
    mimeType: string;
  } | null>(null);
  const [podcastFocused, setPodcastFocused] = useState(false);
  /** Premix cue pulse while continuous mix audio is the owner (timeupdate-driven). */
  const [mixCuePulse, setMixCuePulse] = useState<StudioCueMarkerKind | null>(null);
  /** Which transport owns audible output — prevents LBL ↔ premix fights. */
  const audioOwnerRef = useRef<'lbl' | 'mix' | null>(null);
  /** Studio analytics: one completed event per card play session at ≥85% *listened* lines. */
  const cardPlayStartedAtRef = useRef<Partial<Record<PackCard, number>>>({});
  const cardCompletedFiredRef = useRef<Partial<Record<PackCard, boolean>>>({});
  /** Line indices actually heard this session (sequential play). Seeks do not credit skipped lines. */
  const cardHeardLinesRef = useRef<Partial<Record<PackCard, Set<number>>>>({});
  const cardLastHeardIndexRef = useRef<Partial<Record<PackCard, number>>>({});

  const markStudioCardPlayed = (card: PackCard, playbackRate: number) => {
    cardPlayStartedAtRef.current[card] = performance.now();
    cardCompletedFiredRef.current[card] = false;
    cardHeardLinesRef.current[card] = new Set();
    cardLastHeardIndexRef.current[card] = -1;
    trackEvent('studio_card_played', {
      card: studioCardId(card),
      language: lang,
      playback_rate: playbackRate,
    });
  };

  const noteStudioCardLineHeard = (card: PackCard, lineIndex: number, totalLines: number) => {
    if (lineIndex < 0 || totalLines <= 0 || cardCompletedFiredRef.current[card]) return;
    const heard = cardHeardLinesRef.current[card] ?? new Set<number>();
    cardHeardLinesRef.current[card] = heard;
    const last = cardLastHeardIndexRef.current[card] ?? -1;
    // Credit only sequential advance (or first line). Chapter seeks land mid-card without
    // backfilling skipped indices, so jumping to the end cannot fake ≥85%.
    if (last < 0 || lineIndex === last || lineIndex === last + 1) {
      heard.add(lineIndex);
      cardLastHeardIndexRef.current[card] = lineIndex;
    } else {
      // Seek jump (forward or back): credit only this line; never backfill skipped indices.
      heard.add(lineIndex);
      cardLastHeardIndexRef.current[card] = lineIndex;
    }
    const progress = heard.size / totalLines;
    if (progress < 0.85) return;
    cardCompletedFiredRef.current[card] = true;
    const startedAt = cardPlayStartedAtRef.current[card];
    const durationSec =
      startedAt == null ? 0 : Math.max(0, Math.round((performance.now() - startedAt) / 1000));
    trackEvent('studio_card_completed', {
      card: studioCardId(card),
      language: lang,
      duration_sec: durationSec,
    });
  };

  const completeStudioCardFully = (card: PackCard) => {
    if (cardCompletedFiredRef.current[card]) return;
    cardCompletedFiredRef.current[card] = true;
    const startedAt = cardPlayStartedAtRef.current[card];
    const durationSec =
      startedAt == null ? 0 : Math.max(0, Math.round((performance.now() - startedAt) / 1000));
    trackEvent('studio_card_completed', {
      card: studioCardId(card),
      language: lang,
      duration_sec: durationSec,
    });
  };

  const bayanLblActive =
    lineTts.sessionId === bayanSessionId
    && lineTts.status !== 'idle'
    && lineTts.status !== 'failed';
  /** Includes `failed` so a finishing master can still take over after LBL error. */
  const bayanLblOwnsTransport =
    lineTts.sessionId === bayanSessionId
    && (lineTts.status === 'playing'
      || lineTts.status === 'loading'
      || lineTts.status === 'paused'
      || lineTts.status === 'failed');
  const bayanLblPlaying = lineTts.isPlayingSession(bayanSessionId);
  const bayanLblLoading = lineTts.isLoadingSession(bayanSessionId);
  const rtLblActive =
    lineTts.sessionId === roundtableLblSessionId
    && lineTts.status !== 'idle'
    && lineTts.status !== 'failed';
  const rtLblOwnsTransport =
    lineTts.sessionId === roundtableLblSessionId
    && (lineTts.status === 'playing'
      || lineTts.status === 'loading'
      || lineTts.status === 'paused'
      || lineTts.status === 'failed');
  const rtLblPlaying = lineTts.isPlayingSession(roundtableLblSessionId);
  const rtLblLoading = lineTts.isLoadingSession(roundtableLblSessionId);

  const bayanIsPlaying =
    (activeCard === 'bayan' && playing) || bayanLblPlaying;
  const bayanIsLoading = busyCard === 'bayan' || bayanLblLoading;
  const roundtableIsPlaying =
    (activeCard === 'roundtable' && playing) || rtLblPlaying;
  const roundtableIsLoading = busyCard === 'roundtable' || rtLblLoading;
  /** Speaking pulse only while audio is actually playing; castFocused handles idle/listen glow. */
  const stagePlaying = roundtableIsPlaying;

  const roundtableStageLines = useMemo(
    () => roundtableTurnsToScriptLines(roundtableTurns),
    [roundtableTurns],
  );
  const roundtableOrbState = studioOrbState({
    playing: stagePlaying,
    loading: roundtableIsLoading,
    active:
      podcastFocused
      || roundtableIsPlaying
      || rtLblActive
      || activeCard === 'roundtable',
  });
  const bayanOrbState = studioOrbState({
    playing: bayanIsPlaying,
    loading: bayanIsLoading,
    active: bayanIsPlaying || bayanIsLoading || studioMode === 'bayan',
  });
  const roundtableStageIndex =
    activeCard === 'roundtable' || rtLblActive ? activeTurn : -1;
  const activeRoundtableChapterId = useMemo(() => {
    if (roundtableStageIndex < 0) return chapterPills[0]?.id;
    const turn = roundtableTurns[roundtableStageIndex];
    const act = turn?.actId || (turn ? actIdForRoundtableChapter(turn.chapter) : '');
    return act || chapterPills[0]?.id;
  }, [roundtableStageIndex, roundtableTurns, chapterPills]);

  const bayanActiveSeg =
    (activeCard === 'bayan' || bayanLblActive) && activeTurn >= 0
      ? bayanSegments[activeTurn]
      : bayanSegments[0];
  // Teleprompter shows the active member sentence inside the TTS batch (line perception).
  const bayanSpeechLines = bayanLblActive ? lineTts.lines : [];
  const bayanSpeechIndex = bayanLblActive ? lineTts.currentIndex : -1;
  const bayanMemberIndex =
    bayanLblActive && typeof lineTts.globalMemberIndex === 'number'
      ? lineTts.globalMemberIndex
      : bayanSpeechIndex;
  const bayanMemberCount =
    bayanLblActive && (lineTts.totalMemberLines || 0) > 0
      ? lineTts.totalMemberLines
      : bayanSpeechLines.length;
  const bayanChunkText = cleanSpeakableBayanText(
    bayanLblActive && bayanSpeechIndex >= 0
      ? (lineTts.currentLineText || bayanSpeechLines[bayanSpeechIndex] || '')
      : '',
  );
  const bayanLineText =
    bayanChunkText
    || bayanActiveSeg?.displayText
    || '';
  const bayanNextMember =
    bayanLblActive && bayanSpeechIndex >= 0
      ? (lineTts.batchMembers?.[bayanSpeechIndex]?.[(lineTts.currentMemberIndex ?? 0) + 1]
        || lineTts.batchMembers?.[bayanSpeechIndex + 1]?.[0]
        || bayanSpeechLines[bayanSpeechIndex + 1]
        || '')
      : '';
  const bayanNextText = cleanSpeakableBayanText(
    bayanLblActive && bayanSpeechIndex >= 0
      ? bayanNextMember
      : bayanActiveSeg
        ? (bayanSegments[Math.max(0, activeTurn) + 1]?.displayText || '')
        : (bayanSegments[1]?.displayText || ''),
  );
  // Gold resonance only while the current spoken chunk carries Arabic (ar-XA).
  const bayanArabicLive = containsArabicScript(bayanChunkText);

  useEffect(() => {
    const audio = audioRef.current;
    if (!playing || !audio || audioOwnerRef.current !== 'mix') {
      setMixCuePulse(null);
      return;
    }
    const markers =
      activeCard === 'bayan'
        ? bayanMixRef.current?.cueMarkers
        : roundtablePremixRef.current?.cueMarkers;
    if (!markers?.length) {
      setMixCuePulse(null);
      return;
    }
    const onTime = () => {
      setMixCuePulse(activeHalalCueMarker(markers, audio.currentTime || 0));
    };
    onTime();
    audio.addEventListener('timeupdate', onTime);
    return () => audio.removeEventListener('timeupdate', onTime);
  }, [playing, activeCard]);

  /**
   * Goosebump cue pulse for Astrolabe Mandala / Silk Ribbon.
   * Prefer server cueMarkers (mix timeline or LBL mapped via speech timings);
   * fall back to content/act heuristics when markers are not yet available.
   */
  const lblCuePulse: StudioCueMarkerKind | null = (() => {
    if (mixCuePulse && playing && audioOwnerRef.current === 'mix') {
      return mixCuePulse;
    }
    if (bayanLblActive && bayanIsPlaying) {
      const markers = bayanMixRef.current?.cueMarkers;
      const timings = bayanMixRef.current?.timings;
      if (markers?.length && timings?.length) {
        const rawSrc = Math.max(0, lineTts.currentSourceIndex ?? activeTurn);
        const mapped = bayanLblSourceToSegRef.current[rawSrc];
        const srcIdx = typeof mapped === 'number' ? mapped : rawSrc;
        const timing =
          timings.find(t => t.segmentId && bayanSegments[srcIdx]?.id === t.segmentId)
          || timings[Math.min(srcIdx, timings.length - 1)];
        if (timing) {
          const fromMarkers = activeHalalCueMarker(
            markers,
            timing.offsetSec + Math.min(0.35, timing.durationSec * 0.25),
          );
          if (fromMarkers) return fromMarkers;
        }
      }
      if (bayanArabicLive) return 'arabic_recitation';
      if (bayanActiveSeg?.movementId === 'naseehah') return 'dua';
      if (bayanActiveSeg?.movementId === 'hikmah') return 'climax';
      if (bayanActiveSeg?.movementId === 'opening' || bayanSpeechIndex <= 0) return 'hook';
      return null;
    }
    if (rtLblActive && roundtableIsPlaying) {
      const markers = roundtablePremixRef.current?.cueMarkers;
      const timings = roundtablePremixRef.current?.timings;
      const turnIdx = Math.max(0, activeTurn);
      if (markers?.length && timings?.length) {
        const timing = timings[Math.min(turnIdx, timings.length - 1)];
        if (timing) {
          const fromMarkers = activeHalalCueMarker(
            markers,
            timing.offsetSec + Math.min(0.35, timing.durationSec * 0.25),
          );
          if (fromMarkers) return fromMarkers;
        }
      }
      const turn = roundtableTurns[turnIdx] || roundtableTurns[0];
      if (turn && containsArabicScript(turn.text)) return 'arabic_recitation';
      const act = turn?.actId || actIdForRoundtableChapter(turn?.chapter);
      if (act === 'closing') return 'dua';
      if (act === 'common_seat') return 'climax';
      if (act === 'opening_scene' || act === 'tradition_seat') return 'hook';
      return null;
    }
    return null;
  })();
  const bayanChapterPills = useMemo(
    () =>
      (['opening', 'anchor', 'hikmah', 'naseehah'] as const).map(id => ({
        id,
        label: bayanMovementHeading(id, lang),
      })),
    [lang],
  );
  const bayanActiveChapterId = bayanActiveSeg?.movementId || 'opening';

  // Credit listened LBL lines (not seek position) toward ≥85% studio_card_completed.
  useEffect(() => {
    const total = lineTts.lines.length;
    if (total <= 0 || lineTts.currentIndex < 0) return;
    // Only count while audio is actually playing/loading the current line — not idle seeks.
    if (lineTts.status !== 'playing' && lineTts.status !== 'loading') return;
    if (lineTts.sessionId === bayanSessionId) {
      noteStudioCardLineHeard('bayan', lineTts.currentIndex, total);
    } else if (lineTts.sessionId === roundtableLblSessionId) {
      noteStudioCardLineHeard('roundtable', lineTts.currentIndex, total);
    }
  }, [
    lineTts.sessionId,
    lineTts.currentIndex,
    lineTts.lines.length,
    lineTts.status,
    bayanSessionId,
    roundtableLblSessionId,
  ]);

  const stopLocalElement = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlaying(false);
    setActiveTurn(-1);
    activeCardRef.current = null;
    setActiveCard(null);
    if (audioOwnerRef.current === 'mix') audioOwnerRef.current = null;
  };

  const stopPlayback = () => {
    stopLocalElement();
    bindExternalStop(null);
    bindPlaybackOwnershipLost(null);
  };

  /**
   * Register this pack as the sole audible owner for line-by-line sessions.
   * Ownership-lost (not externalStop) so mini-player resumeAudio → start →
   * stopOthers does not touch the LBL controller. External claimPlayback must
   * `stop()` (not `pause`) so pending loading fetches are invalidated.
   * `resume: true` soft-reclaims without wiping the paused session / active orb.
   */
  const claimLblOwnership = (
    sessionId: string,
    opts?: { resume?: boolean },
  ) => {
    const resume = Boolean(opts?.resume);
    let preservedTurn = resume ? Math.max(0, lineTts.currentSourceIndex) : -1;
    if (
      resume
      && sessionId === bayanSessionId
      && preservedTurn >= 0
      && bayanLblSourceToSegRef.current.length > 0
    ) {
      const mapped = bayanLblSourceToSegRef.current[preservedTurn];
      if (typeof mapped === 'number') preservedTurn = mapped;
    }
    const preservedCard: PackCard | null = resume
      ? sessionId === bayanSessionId
        ? 'bayan'
        : 'roundtable'
      : null;

    if (!resume) {
      claimPlayback();
      stopLocalElement();
    } else {
      // Soft reclaim — do not claimPlayback (would fire ownershipLost → stop session).
      bindPlaybackOwnershipLost(null);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (audioOwnerRef.current === 'mix') audioOwnerRef.current = null;
      bindExternalStop(null);
    }

    audioOwnerRef.current = 'lbl';
    ownedLblSessionRef.current = sessionId;

    if (resume && preservedCard && preservedTurn >= 0) {
      setActiveCard(preservedCard);
      activeCardRef.current = preservedCard;
      setActiveTurn(preservedTurn);
      if (preservedCard === 'bayan') {
        const seg = bayanSegments[preservedTurn];
        if (seg) {
          setChapterLabel(bayanMovementHeading(seg.movementId, lang));
          // Keep presenter/narrator role from the active movement segment (never hardcode narrator).
          setSpeakerLabel(bayanSpeakerBadge(seg.role, lang));
        }
      } else {
        const turn = roundtableTurns[preservedTurn];
        setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Opening');
        setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
        setPodcastFocused(true);
      }
    }

    bindExternalStop(null);
    bindPlaybackOwnershipLost(() => {
      // Must stop (not pause) so in-flight line fetches cannot play over new audio.
      sharedLineTts.stop();
      setPlaying(false);
      ownedLblSessionRef.current = null;
      if (audioOwnerRef.current === 'lbl') audioOwnerRef.current = null;
    });
  };

  const revokeUrl = () => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  };

  const resetPackState = () => {
    requestGenRef.current += 1;
    prefetchGenRef.current += 1;
    bayanPrefetchGenRef.current += 1;
    masterPlayGenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    bayanPrefetchAbortRef.current?.abort();
    bayanPrefetchAbortRef.current = null;
    stopPlayback();
    revokeUrl();
    timingsRef.current = [];
    roundtablePremixRef.current = null;
    bayanMixRef.current = null;
    stopLeftoverBayanPlayback();
    const prefix = packSessionPrefixRef.current;
    const owned = ownedLblSessionRef.current;
    const liveSessionId = sharedLineTts.getSnapshot().sessionId;
    if (
      (owned && owned.startsWith(prefix))
      || liveSessionId?.startsWith(prefix)
    ) {
      sharedLineTts.stop();
    }
    ownedLblSessionRef.current = null;
    setBusyCard(null);
    setDetail(null);
    setDownloadPayload(null);
    setChapterLabel('');
    setSpeakerLabel('');
    setPodcastFocused(false);
    setActiveTurn(-1);
    setPlaying(false);
    setActiveCard(null);
    audioOwnerRef.current = null;
  };

  /** Card A only — leftover mix, LBL orbs, and cached MP3. Roundtable stays put. */
  const resetBayanTransport = () => {
    bayanPrefetchGenRef.current += 1;
    bayanPrefetchAbortRef.current?.abort();
    bayanPrefetchAbortRef.current = null;
    stopLeftoverBayanPlayback();
    bayanMixRef.current = null;
    setDownloadPayload(prev => (prev?.card === 'bayan' ? null : prev));
    setBusyCard(prev => (prev === 'bayan' ? null : prev));
    if (ownedLblSessionRef.current && isBayanLblSessionId(ownedLblSessionRef.current)) {
      ownedLblSessionRef.current = null;
      if (audioOwnerRef.current === 'lbl') audioOwnerRef.current = null;
    }
    if (activeCardRef.current === 'bayan') {
      masterPlayGenRef.current += 1;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      revokeUrl();
      if (audioOwnerRef.current === 'mix') audioOwnerRef.current = null;
      setPlaying(false);
      setActiveTurn(-1);
      setChapterLabel('');
      setSpeakerLabel('');
      setActiveCard(null);
      activeCardRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      resetPackState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Same dossier.id across list sessions — reset Card A transport when the Bayan
  // script / question changes. Do not tear down Roundtable LBL or premix.
  useEffect(() => {
    resetBayanTransport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dossier.id, lang, dossier.question, bayanScriptDigest]);

  const notifyMasterReady = (
    card: 'bayan' | 'roundtable',
    warm: WarmMasterPayload,
  ) => {
    if (!onMasterReady) return;
    const script =
      card === 'bayan'
        ? bayanSegments.map(s => s.text || s.displayText || '').join('\n')
        : roundtableTurns.map(t => t.text).join('\n');
    onMasterReady({
      card,
      payload: {
        script,
        scriptDigest: warm.scriptDigest,
        audioBase64: warm.audioBase64,
        mimeType: warm.mimeType,
        timings: warm.timings,
        cueMarkers: warm.cueMarkers,
        ready: true,
        updatedAt: new Date().toISOString(),
        masterRevision:
          card === 'bayan' ? BAYAN_MASTER_REVISION : ROUNDTABLE_MASTER_REVISION,
        trackKind: card === 'bayan' ? 'bayan' : 'roundtable',
      },
    });
  };

  // Hydrate warm masters from Saved Archive / Platform Audit without remastering.
  useEffect(() => {
    let cancelled = false;
    const hydrate = async () => {
      if (initialBayanPayload) {
        const incomingDigest = initialBayanPayload.scriptDigest;
        const liveScript = bayanSegments
          .map(s => s.text || s.displayText || '')
          .join('\n')
          .trim();
        const payloadScript = (initialBayanPayload.script || '').trim();
        const digestMatches =
          Boolean(incomingDigest) && incomingDigest === bayanScriptDigestRef.current;
        const scriptMatches = Boolean(payloadScript) && payloadScript === liveScript;
        const hasPlayableAudio = Boolean(
          initialBayanPayload.audioBase64
          || initialBayanPayload.audioUrl
          || initialBayanPayload.bayanAudioUrl
          || initialBayanPayload.mp3Key,
        );
        // Matching board already gated leftover sessions. Audio-only archive rows
        // (URL/key, no digest/script) are valid Saved Archive / Platform Audit masters
        // only when stamped with the current Bayan master revision — otherwise stale
        // human-mushaf / ar-XA masters would keep playing after the same-narrator flip.
        const audioOnlyLegacy = !incomingDigest && !payloadScript && hasPlayableAudio;
        const incomingRevision = String(initialBayanPayload.masterRevision || '').trim();
        const revisionMatches = incomingRevision === BAYAN_MASTER_REVISION;
        // Legacy archive rows without masterRevision are stale for this route flip.
        const allowBayanHydrate =
          revisionMatches && (digestMatches || scriptMatches || audioOnlyLegacy);
        if (allowBayanHydrate) {
          const resolved = await resolveArchiveAudio(initialBayanPayload);
          if (!cancelled && resolved?.audioBase64) {
            // Board already refused leftover sessions. Stamp the live digest so
            // Play / chapter seek / fetchBayanMix reuse this warm master instead
            // of dropping an empty digest and remastering.
            const digest = bayanScriptDigestRef.current;
            const payload: WarmMasterPayload = {
              audioBase64: resolved.audioBase64,
              mimeType: resolved.mimeType || 'audio/mpeg',
              timings: (Array.isArray(initialBayanPayload.timings)
                ? initialBayanPayload.timings
                : []) as MixTiming[],
              cueMarkers: (Array.isArray(initialBayanPayload.cueMarkers)
                ? initialBayanPayload.cueMarkers
                : []) as StudioCueMarker[],
              detail: null,
              lang,
              scriptDigest: digest,
            };
            bayanMixRef.current = payload;
            setDownloadPayload({
              card: 'bayan',
              audioBase64: payload.audioBase64,
              mimeType: payload.mimeType,
            });
            persistMasterPayload('bayan', payload);
          }
        }
      }
      if (initialPodcastPayload) {
        const resolved = await resolveArchiveAudio(initialPodcastPayload);
        if (!cancelled && resolved?.audioBase64) {
          const digest = resolved.scriptDigest || roundtableScriptDigestRef.current;
          const payload: WarmMasterPayload = {
            audioBase64: resolved.audioBase64,
            mimeType: resolved.mimeType || 'audio/mpeg',
            timings: (Array.isArray(initialPodcastPayload.timings)
              ? initialPodcastPayload.timings
              : []) as MixTiming[],
            cueMarkers: (Array.isArray(initialPodcastPayload.cueMarkers)
              ? initialPodcastPayload.cueMarkers
              : []) as StudioCueMarker[],
            detail: null,
            lang,
            scriptDigest: digest,
          };
          roundtablePremixRef.current = payload;
          setDownloadPayload({
            card: 'roundtable',
            audioBase64: payload.audioBase64,
            mimeType: payload.mimeType,
          });
          persistMasterPayload('roundtable', payload);
        }
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rehydrate when archive payloads / Bayan identity change
  }, [dossier.id, lang, dossier.question, bayanScriptDigest, initialBayanPayload, initialPodcastPayload]);

  // Mirror line-by-line progress into Card A / Card B chapter + speaker badges.
  useEffect(() => {
    if (bayanLblActive && lineTts.currentSourceIndex >= 0) {
      const mapped = bayanLblSourceToSegRef.current[lineTts.currentSourceIndex];
      const segIdx =
        typeof mapped === 'number' ? mapped : lineTts.currentSourceIndex;
      const seg = bayanSegments[segIdx];
      if (seg) {
        setActiveCard('bayan');
        activeCardRef.current = 'bayan';
        setActiveTurn(segIdx);
        setChapterLabel(bayanMovementHeading(seg.movementId, lang));
        setSpeakerLabel(bayanSpeakerBadge(seg.role, lang));
      }
      return;
    }
    if (rtLblActive && lineTts.currentSourceIndex >= 0) {
      const turnIdx = lineTts.currentSourceIndex;
      const turn = roundtableTurns[turnIdx];
      setActiveCard('roundtable');
      activeCardRef.current = 'roundtable';
      setActiveTurn(turnIdx);
      setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Opening');
      setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
      setPodcastFocused(true);
    }
  }, [
    bayanLblActive,
    rtLblActive,
    lineTts.currentSourceIndex,
    bayanSegments,
    roundtableTurns,
    chapterPills,
    lang,
  ]);

  // Honest timeout — never leave இயக்கு spinning forever.
  useEffect(() => {
    if (!bayanLblLoading && !rtLblLoading) return;
    const which: PackCard = bayanLblLoading ? 'bayan' : 'roundtable';
    const timer = window.setTimeout(() => {
      const snap = lineTts;
      const stillLoading =
        which === 'bayan'
          ? snap.isLoadingSession(bayanSessionId)
          : snap.isLoadingSession(roundtableLblSessionId);
      if (!stillLoading) return;
      snap.stop();
      setDetail(
        lang === 'ta'
          ? 'குரல் தோல்வி — இயக்கு மீண்டும் அழுத்தவும்'
          : lang === 'si'
            ? 'හඬ අසාර්ථකයි — නැවත Play ඔබන්න'
            : 'Voice failed — tap Play to retry',
      );
      setBusyCard(null);
    }, TTS_FIRST_LINE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
    // Intentionally omit lineTts identity — only loading flags / session ids matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bayanLblLoading, rtLblLoading, bayanSessionId, roundtableLblSessionId, lang]);

  // After Stage-2 / when turns land: soft-prefetch Card B premix (does not toggle busy UI).
  useEffect(() => {
    if (disabled) return;
    if (!roundtableTurns.some(t => t.text.trim())) return;
    // Saved Archive / Platform Audit already hydrated a podcast master — do not
    // wipe it or POST /studio-mix again.
    const hasArchivedPodcast = Boolean(
      initialPodcastPayload
      && (initialPodcastPayload.audioBase64
        || initialPodcastPayload.audioUrl
        || initialPodcastPayload.podcastAudioUrl
        || initialPodcastPayload.mp3Key
        || initialPodcastPayload.ready),
    );
    if (hasArchivedPodcast) return;
    // Scholarly matrix unlocks early — do not fire paid /studio-mix on provisional
    // fallback turns. Wait until Card A+B settle (LLM, timeout, or dossier fallback).
    if (!stage7StudioScriptsSettled(dossier)) return;
    if (shouldSkipPaidStudioMix(dossier, lang)) return;
    const gen = ++prefetchGenRef.current;
    // Invalidate any previous episode immediately so Play never uses a stale premix.
    roundtablePremixRef.current = null;
    const abort = new AbortController();
    void (async () => {
      try {
        const res = await fetch('/api/research/seven-agents/studio-mix', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: abort.signal,
          body: JSON.stringify({
            lang,
            dossierId: dossier.id,
            turns: roundtableTurns,
          }),
        });
        if (!res.ok || gen !== prefetchGenRef.current) return;
        const json = await res.json();
        const mix = json.mix;
        if (!mix?.ok || !mix.audioBase64) return;
        if (gen !== prefetchGenRef.current) return;
        const digestAtStart = roundtableScriptDigest;
        // Script may have edited while the mix was in flight.
        if (digestAtStart !== roundtableScriptDigestRef.current) return;
        roundtablePremixRef.current = {
          audioBase64: mix.audioBase64,
          mimeType: mix.mimeType || 'audio/mpeg',
          timings: (mix.speechTimings || []).map((t: MixTiming) => ({
            ...t,
            lineId: t.lineId,
          })),
          cueMarkers: Array.isArray(mix.cueMarkers) ? mix.cueMarkers : [],
          detail: mix.detail || null,
          lang,
          scriptDigest: digestAtStart,
        };
      } catch {
        /* soft prefetch — Play path still requests on demand */
        if (gen === prefetchGenRef.current) {
          roundtablePremixRef.current = null;
        }
      }
    })();
    return () => {
      abort.abort();
      // Cleanup for turn/script changes — do not leave the old buffer playable.
      if (prefetchGenRef.current === gen) {
        roundtablePremixRef.current = null;
      }
    };
  }, [
    disabled,
    dossier.id,
    dossier.pipelineTiming?.stage7Complete,
    lang,
    roundtableTurns,
    initialPodcastPayload,
  ]);

  // Visible speed stretches playback only — Card A/B synthesize at 1.0 to avoid compounding.
  useEffect(() => {
    if (audioRef.current && activeCard) {
      try {
        audioRef.current.playbackRate = activeCard === 'bayan' ? bayanSpeed : rtSpeed;
      } catch {
        /* ignore */
      }
    }
    if (bayanLblActive) {
      setAudioPlaybackRate(toLblSpeed(bayanSpeed));
      return;
    }
    if (rtLblActive) {
      setAudioPlaybackRate(toLblSpeed(rtSpeed));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lineTts identity churns each render
  }, [bayanSpeed, rtSpeed, activeCard, bayanLblActive, rtLblActive]);

  const resumeMixExclusive = (audio: HTMLAudioElement) => {
    claimPlayback(audio);
    bindExternalStop(() => {
      audio.pause();
      setPlaying(false);
    });
    void audio.play().then(() => setPlaying(true)).catch(() => undefined);
  };

  /** Fetch continuous Card A MP3 for Download / soft-prefetch (not live Play). */
  const fetchBayanMix = async (signal?: AbortSignal) => {
    if (shouldSkipPaidStudioMix(dossier, lang)) {
      throw new Error('UNTRANSLATED_BOARD');
    }
    const cached = bayanMixRef.current;
    if (cached?.lang === lang && cached.scriptDigest === bayanScriptDigest) {
      setDownloadPayload({
        card: 'bayan',
        audioBase64: cached.audioBase64,
        mimeType: cached.mimeType,
      });
      notifyMasterReady('bayan', cached);
      return cached;
    }
    if (cached) bayanMixRef.current = null;
    const disk = await loadEpisodeMaster(
      episodeMasterKey(
        'bayan',
        lang,
        dossier.id || 'episode',
        BAYAN_MASTER_REVISION,
        bayanScriptDigest,
      ),
      bayanScriptDigest,
    );
    if (disk?.audioBase64 && !signal?.aborted) {
      const payload: WarmMasterPayload = {
        audioBase64: disk.audioBase64,
        mimeType: disk.mimeType || 'audio/mpeg',
        timings: (Array.isArray(disk.timings) ? disk.timings : []) as MixTiming[],
        cueMarkers: (Array.isArray(disk.cueMarkers) ? disk.cueMarkers : []) as unknown as StudioCueMarker[],
        detail: disk.detail || null,
        lang,
        scriptDigest: bayanScriptDigest,
      };
      bayanMixRef.current = payload;
      setDownloadPayload({
        card: 'bayan',
        audioBase64: payload.audioBase64,
        mimeType: payload.mimeType,
      });
      notifyMasterReady('bayan', payload);
      return payload;
    }
    const requestLang = lang;
    const requestDigest = bayanScriptDigest;
    const res = await fetch('/api/research/seven-agents/bayan-mix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal,
      body: JSON.stringify({
        lang: requestLang,
        dossierId: dossier.id,
        islamicBayan: dossier.islamicBayan,
        verdictHeadline: dossier.verdictHeadline,
        executiveSummary: dossier.executiveSummary,
      }),
    });
    if (!res.ok) {
      throw new Error(`Bayan mix HTTP ${res.status}`);
    }
    const json = await res.json();
    const mix = json.mix;
    if (!mix?.ok || !mix.audioBase64) {
      throw new Error(
        [mix?.failCode, mix?.detail].filter(Boolean).join(' · ')
          || 'Bayan mix returned no audio',
      );
    }
    const payload: WarmMasterPayload = {
      audioBase64: mix.audioBase64 as string,
      mimeType: (mix.mimeType || 'audio/mpeg') as string,
      timings: (mix.speechTimings || []).map((t: MixTiming) => t) as MixTiming[],
      cueMarkers: (Array.isArray(mix.cueMarkers) ? mix.cueMarkers : []) as StudioCueMarker[],
      detail: (mix.detail || null) as string | null,
      lang: requestLang,
      scriptDigest: requestDigest,
    };
    // Drop late responses after language / dossier / script reset (live ref, not closed-over).
    if (
      signal?.aborted
      || requestLang !== lang
      || requestDigest !== bayanScriptDigestRef.current
    ) {
      return payload;
    }
    bayanMixRef.current = payload;
    setDownloadPayload({
      card: 'bayan',
      audioBase64: payload.audioBase64,
      mimeType: payload.mimeType,
    });
    persistMasterPayload('bayan', payload);
    notifyMasterReady('bayan', payload);
    return payload;
  };

  const softPrefetchBayanMix = () => {
    if (disabled || !bayanSegments.length) return;
    if (shouldSkipPaidStudioMix(dossier, lang)) return;
    const cached = bayanMixRef.current;
    if (cached?.lang === lang && cached.scriptDigest === bayanScriptDigest) {
      setDownloadPayload({
        card: 'bayan',
        audioBase64: cached.audioBase64,
        mimeType: cached.mimeType,
      });
      return;
    }
    const gen = ++bayanPrefetchGenRef.current;
    bayanPrefetchAbortRef.current?.abort();
    const abort = new AbortController();
    bayanPrefetchAbortRef.current = abort;
    void (async () => {
      try {
        const payload = await fetchBayanMix(abort.signal);
        if (gen !== bayanPrefetchGenRef.current) return;
        void payload;
      } catch {
        /* soft prefetch — Play will await / surface error */
      }
    })();
  };

  /** Fetch continuous Card B MP3 (shared by soft-prefetch + Play await). */
  const fetchRoundtableMix = async (signal?: AbortSignal) => {
    if (shouldSkipPaidStudioMix(dossier, lang)) {
      throw new Error('UNTRANSLATED_BOARD');
    }
    const cached = roundtablePremixRef.current;
    if (cached?.lang === lang && cached.scriptDigest === roundtableScriptDigest) {
      setDownloadPayload({
        card: 'roundtable',
        audioBase64: cached.audioBase64,
        mimeType: cached.mimeType,
      });
      notifyMasterReady('roundtable', cached);
      return cached;
    }
    if (cached) roundtablePremixRef.current = null;
    const disk = await loadEpisodeMaster(
      episodeMasterKey(
        'roundtable',
        lang,
        dossier.id || 'episode',
        ROUNDTABLE_MASTER_REVISION,
        roundtableScriptDigest,
      ),
      roundtableScriptDigest,
    );
    if (disk?.audioBase64 && !signal?.aborted) {
      const payload: WarmMasterPayload = {
        audioBase64: disk.audioBase64,
        mimeType: disk.mimeType || 'audio/mpeg',
        timings: (Array.isArray(disk.timings) ? disk.timings : []) as MixTiming[],
        cueMarkers: (Array.isArray(disk.cueMarkers) ? disk.cueMarkers : []) as unknown as StudioCueMarker[],
        detail: disk.detail || null,
        lang,
        scriptDigest: roundtableScriptDigest,
      };
      roundtablePremixRef.current = payload;
      setDownloadPayload({
        card: 'roundtable',
        audioBase64: payload.audioBase64,
        mimeType: payload.mimeType,
      });
      notifyMasterReady('roundtable', payload);
      return payload;
    }
    const requestLang = lang;
    const requestDigest = roundtableScriptDigest;
    const res = await fetch('/api/research/seven-agents/studio-mix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal,
      body: JSON.stringify({
        lang: requestLang,
        dossierId: dossier.id,
        turns: roundtableTurns,
      }),
    });
    if (!res.ok) {
      throw new Error(`Roundtable mix HTTP ${res.status}`);
    }
    const json = await res.json();
    const mix = json.mix;
    if (!mix?.ok || !mix.audioBase64) {
      throw new Error(
        [mix?.failCode, mix?.detail].filter(Boolean).join(' · ')
          || 'Studio mix returned no audio',
      );
    }
    const timings: MixTiming[] = (mix.speechTimings || []).map((t: MixTiming) => ({
      ...t,
      lineId: t.lineId,
    }));
    const payload: WarmMasterPayload = {
      audioBase64: mix.audioBase64 as string,
      mimeType: (mix.mimeType || 'audio/mpeg') as string,
      timings,
      cueMarkers: (Array.isArray(mix.cueMarkers) ? mix.cueMarkers : []) as StudioCueMarker[],
      detail: (mix.detail || null) as string | null,
      lang: requestLang,
      scriptDigest: requestDigest,
    };
    if (
      signal?.aborted
      || requestLang !== lang
      || requestDigest !== roundtableScriptDigestRef.current
    ) {
      return payload;
    }
    roundtablePremixRef.current = payload;
    setDownloadPayload({
      card: 'roundtable',
      audioBase64: payload.audioBase64,
      mimeType: payload.mimeType,
    });
    persistMasterPayload('roundtable', payload);
    notifyMasterReady('roundtable', payload);
    return payload;
  };

  // Release LBL ownership when transport is truly idle — keep ownership on `failed`
  // so an in-flight master mix can still hand off and play.
  useEffect(() => {
    if (!bayanLblOwnsTransport && !rtLblOwnsTransport && audioOwnerRef.current === 'lbl') {
      audioOwnerRef.current = null;
      ownedLblSessionRef.current = null;
    }
  }, [bayanLblOwnsTransport, rtLblOwnsTransport]);

  // Same-narrator Arabic EL failure — show retry message; never a silent browser voice.
  // Keep audioOwnerRef / ownedLblSessionRef so warm master takeover can still run.
  // No-op if master already owns transport or LBL was stopped for handoff after this
  // failed render committed (stale effect must not clobber playing/detail/ownership).
  useEffect(() => {
    if (lineTts.sessionId !== bayanSessionId || lineTts.status !== 'failed') return;
    if (audioOwnerRef.current === 'mix') return;
    const live = sharedLineTts.getSnapshot();
    if (live.sessionId !== bayanSessionId || live.status !== 'failed') return;
    setBusyCard(null);
    setPlaying(false);
    setDetail(
      lineTts.error
      || (lang === 'ta'
        ? 'அரபி ஒரே குரல் கிடைக்கவில்லை. மீண்டும் Play அழுத்தவும்.'
        : lang === 'si'
          ? 'අරාබි එකම කටහඬ ලබාගත නොහැකි විය. Play නැවත උත්සාහ කරන්න.'
          : 'Arabic same-narrator voice unavailable. Retry Play — browser voice was not used.'),
    );
    // Re-assert LBL ownership for master handoff only while master has not claimed.
    if (audioOwnerRef.current === 'mix') return;
    if (ownedLblSessionRef.current !== bayanSessionId) {
      ownedLblSessionRef.current = bayanSessionId;
    }
    audioOwnerRef.current = 'lbl';
  }, [lineTts.sessionId, lineTts.status, lineTts.error, bayanSessionId, lang]);

  // Drop in-memory masters when the script digest changes (IndexedDB is already keyed).
  useEffect(() => {
    const warm = bayanMixRef.current;
    if (warm && warm.scriptDigest !== bayanScriptDigest) {
      bayanMixRef.current = null;
      setDownloadPayload(prev => (prev?.card === 'bayan' ? null : prev));
    }
  }, [bayanScriptDigest]);

  useEffect(() => {
    const warm = roundtablePremixRef.current;
    if (warm && warm.scriptDigest !== roundtableScriptDigest) {
      roundtablePremixRef.current = null;
      setDownloadPayload(prev => (prev?.card === 'roundtable' ? null : prev));
    }
  }, [roundtableScriptDigest]);

  /** Soft-prefetch Card B premix (warm cache for zero-stall Play). */
  const softRequestRoundtableMix = () => {
    const cached = roundtablePremixRef.current;
    if (cached?.lang === lang && cached.scriptDigest === roundtableScriptDigest) {
      setDownloadPayload({
        card: 'roundtable',
        audioBase64: cached.audioBase64,
        mimeType: cached.mimeType,
      });
      return;
    }
    if (cached) roundtablePremixRef.current = null;
    const gen = ++requestGenRef.current;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    void (async () => {
      try {
        await fetchRoundtableMix(abort.signal);
        if (gen !== requestGenRef.current) return;
      } catch {
        /* soft — Play will await / surface error */
      }
    })();
  };



  /** Map a Bayan segment / Roundtable turn index onto master speechTimings offset. */
  /** Resolve source → master offset; `null` when no timing matches (do not fall back to 0). */
  const masterOffsetForSource = (
    card: PackCard,
    sourceIndex: number,
    timings: MixTiming[],
  ): number | null => {
    if (!timings.length) return null;
    if (card === 'bayan') {
      const seg = bayanSegments[Math.max(0, sourceIndex)];
      if (!seg) return null;
      const hit =
        timings.find(t => t.segmentId === seg.id)
        || timings.find(
          t =>
            Boolean(t.segmentId)
            && (t.segmentId!.startsWith(`${seg.id}:`)
              || t.segmentId!.startsWith(`${seg.id}#`)),
        );
      return hit ? hit.offsetSec : null;
    }
    const turn = roundtableTurns[Math.max(0, sourceIndex)];
    const base = turn?.id || `rt:${Math.max(0, sourceIndex)}`;
    const hit =
      timings.find(t => t.lineId === base)
      || timings.find(t => Boolean(t.lineId) && t.lineId!.startsWith(`${base}#`));
    return hit ? hit.offsetSec : null;
  };

  /** Seek the mastered element to a source turn/segment without dropping beds. */
  const seekMasterToSource = (card: PackCard, sourceIndex: number): boolean => {
    const audio = audioRef.current;
    if (!audio || audioOwnerRef.current !== 'mix') return false;
    // Only seek the mix that belongs to this card (don't reposition Bayan from Roundtable).
    if (activeCardRef.current !== card) return false;
    const timings =
      card === 'bayan'
        ? bayanMixRef.current?.timings
        : roundtablePremixRef.current?.timings;
    if (!timings?.length) return false;
    const offset = masterOffsetForSource(card, sourceIndex, timings);
    if (offset == null) return false;
    try {
      audio.currentTime = Math.max(0, offset);
    } catch {
      return false;
    }
    setActiveTurn(sourceIndex);
    if (card === 'bayan') {
      const seg = bayanSegments[sourceIndex];
      if (seg) {
        setChapterLabel(bayanMovementHeading(seg.movementId, lang));
        setSpeakerLabel(bayanSpeakerBadge(seg.role, lang));
      }
    } else {
      const turn = roundtableTurns[sourceIndex];
      setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Cold Open Hook');
      setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
      setPodcastFocused(true);
    }
    if (audio.paused) resumeMixExclusive(audio);
    return true;
  };

  /** Play the same mastered MP3 that Download serves (beds + Arabic aecho + LUFS). */
  const startMasterFromPayload = (
    card: PackCard,
    payload: {
      audioBase64: string;
      mimeType: string;
      timings: MixTiming[];
      detail?: string | null;
    },
    seekSourceIndex = 0,
  ) => {
    stopLeftoverBayanPlayback();
    sharedLineTts.stop();
    ownedLblSessionRef.current = null;
    if (audioOwnerRef.current === 'lbl') audioOwnerRef.current = null;
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    timingsRef.current = payload.timings || [];
    const bytes = Uint8Array.from(atob(payload.audioBase64), c => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: payload.mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    urlRef.current = url;
    const audio = new Audio(url);
    audio.playbackRate = card === 'bayan' ? bayanSpeed : rtSpeed;
    audioRef.current = audio;
    if (card === 'bayan') {
      liveBayanMixEl = audio;
      liveBayanMixUrl = url;
    } else if (liveBayanMixEl) {
      liveBayanMixEl = null;
      liveBayanMixUrl = null;
    }
    audioOwnerRef.current = 'mix';
    activeCardRef.current = card;
    setActiveCard(card);
    setBusyCard(null);
    setDetail(payload.detail || null);
    setStudioMode(card === 'bayan' ? 'bayan' : 'podcast');
    if (card === 'bayan') {
      setBayanExpanded(true);
      setPodcastFocused(false);
    } else {
      setRoundtableExpanded(true);
      setPodcastFocused(true);
    }
    markStudioCardPlayed(card, audio.playbackRate);

    const turnForTime = (t: number) => {
      const timings = timingsRef.current;
      if (!timings.length) return Math.max(0, seekSourceIndex);
      let active = 0;
      for (let i = 0; i < timings.length; i++) {
        if (t + 0.02 >= timings[i]!.offsetSec) active = i;
      }
      if (card === 'bayan') {
        const segId = timings[active]?.segmentId;
        if (segId) {
          const idx = bayanSegments.findIndex(
            s => segId === s.id || segId.startsWith(`${s.id}:`) || segId.startsWith(`${s.id}#`),
          );
          if (idx >= 0) return idx;
        }
      } else {
        const lineId = timings[active]?.lineId;
        if (lineId) {
          const idx = roundtableTurns.findIndex((turn, i) => {
            const base = turn.id || `rt:${i}`;
            return lineId === base || lineId.startsWith(`${base}#`);
          });
          if (idx >= 0) return idx;
        }
      }
      return Math.min(
        active,
        card === 'bayan'
          ? Math.max(0, bayanSegments.length - 1)
          : Math.max(0, roundtableTurns.length - 1),
      );
    };

    const playGen = ++masterPlayGenRef.current;
    const isCurrentMaster = () =>
      masterPlayGenRef.current === playGen && audioRef.current === audio;

    // Claim others first, then register our stop — never claim inside onplay
    // (that would invoke our own stop and pause the master).
    claimPlayback(audio);
    bindExternalStop(() => {
      if (!isCurrentMaster()) return;
      audio.pause();
      setPlaying(false);
    });
    audio.ontimeupdate = () => {
      if (!isCurrentMaster()) return;
      const idx = turnForTime(audio.currentTime || 0);
      setActiveTurn(idx);
      if (card === 'bayan') {
        const seg = bayanSegments[idx];
        if (seg) {
          setChapterLabel(bayanMovementHeading(seg.movementId, lang));
          setSpeakerLabel(bayanSpeakerBadge(seg.role, lang));
        }
      } else {
        const turn = roundtableTurns[idx];
        setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Cold Open Hook');
        setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
      }
    };
    audio.onended = () => {
      if (!isCurrentMaster()) return;
      setPlaying(false);
      setActiveTurn(-1);
      completeStudioCardFully(card);
      bindExternalStop(null);
    };
    audio.onpause = () => {
      if (isCurrentMaster()) setPlaying(false);
    };
    audio.onplay = () => {
      if (isCurrentMaster()) setPlaying(true);
    };

    const seekSec =
      seekSourceIndex > 0 && timingsRef.current.length
        ? masterOffsetForSource(card, seekSourceIndex, timingsRef.current)
        : null;

    const applySeekIfReady = () => {
      if (!isCurrentMaster() || seekSec == null) return;
      try {
        audio.currentTime = Math.max(0, seekSec);
      } catch {
        /* ignore — may still throw if metadata briefly missing */
      }
    };

    // Start play() in this turn so the user gesture is preserved; seek after metadata.
    void audio.play().then(() => {
      if (isCurrentMaster()) setPlaying(true);
    }).catch(() => {
      if (!isCurrentMaster()) return;
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      audioRef.current = null;
      audioOwnerRef.current = null;
      bindExternalStop(null);
      if (card === 'bayan') startBayanLineByLine(seekSourceIndex);
      else startRoundtableLineByLine(seekSourceIndex);
    });

    if (seekSec != null) {
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        applySeekIfReady();
      } else {
        let settled = false;
        const settleSeek = () => {
          if (settled) return;
          settled = true;
          audio.removeEventListener('loadedmetadata', onMeta);
          window.clearTimeout(fallbackTimer);
          applySeekIfReady();
        };
        const onMeta = () => settleSeek();
        audio.addEventListener('loadedmetadata', onMeta);
        // Metadata stall fallback — keep playing from 0 rather than hanging forever.
        const fallbackTimer = window.setTimeout(settleSeek, 2500);
      }
    }
  };

  /** Persist + hydrate the shared master so Play and Download stay aligned. */
  const persistMasterPayload = (
    card: PackCard,
    payload: {
      audioBase64: string;
      mimeType: string;
      timings: MixTiming[];
      cueMarkers?: StudioCueMarker[] | unknown[];
      detail?: string | null;
    },
  ) => {
    const digest = card === 'bayan' ? bayanScriptDigest : roundtableScriptDigest;
    const revision = card === 'bayan' ? BAYAN_MASTER_REVISION : ROUNDTABLE_MASTER_REVISION;
    void saveEpisodeMaster(
      episodeMasterKey(card, lang, dossier.id || 'episode', revision, digest),
      {
        audioBase64: payload.audioBase64,
        mimeType: payload.mimeType,
        detail: payload.detail,
        scriptDigest: digest,
        timings: payload.timings,
        cueMarkers: payload.cueMarkers,
      },
    );
  };

  /** Card A Play — LBL fallback (keepMixFetch preserves an in-flight master request). */
  const startBayanLineByLine = (
    startSegIndex = 0,
    opts?: { keepMixFetch?: boolean },
  ) => {
    if (!bayanSegments.length) return;
    // Expand each Bayan segment into atomic Arabic then vernacular LBL rows so
    // Qur’anic spans never share a TTS string/batch with narration tags. Map
    // expanded source indices back to bayanSegments for chapter seek / handoff.
    const lblLines: string[] = [];
    const lblSpeakers: Array<string | null> = [];
    const sourceToSeg: number[] = [];
    const segStarts: number[] = bayanSegments.map(() => -1);
    bayanSegments.forEach((seg, segIdx) => {
      const raw = seg.text || seg.displayText || '';
      const parts = splitArabicAndVernacular(raw);
      const expanded = parts.length ? parts : [{ kind: 'vernacular' as const, text: raw }];
      for (const part of expanded) {
        let text = '';
        // Arabic always uses Agent 07 narrator (not presenter Layla) so LBL matches
        // Download `BAYAN_ELEVENLABS_NARRATOR_VOICE_ID` for verse handoff.
        let speaker: string | null = bayanNarratorSpeaker(seg.role);
        if (part.kind === 'arabic') {
          text = part.text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
          speaker = bayanNarratorSpeaker('narrator');
        } else {
          text = prepBayanElevenV3Speech(part.text, seg.role).trim();
        }
        if (!text) continue;
        if (segStarts[segIdx] < 0) segStarts[segIdx] = lblLines.length;
        lblLines.push(text);
        lblSpeakers.push(speaker);
        sourceToSeg.push(segIdx);
      }
    });
    if (!lblLines.some(t => t.trim())) return;
    bayanLblSourceToSegRef.current = sourceToSeg;
    bayanLblSegStartRef.current = segStarts;

    if (!opts?.keepMixFetch) cancelPendingMixPlayback();
    stopLeftoverBayanPlayback();
    sharedLineTts.stop();
    ownedLblSessionRef.current = null;
    // Keep mix audio stopped, but do not clear busy/detail when a master fetch is live.
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioOwnerRef.current === 'mix') audioOwnerRef.current = null;
    if (!opts?.keepMixFetch) {
      setBusyCard(null);
      setDetail(null);
    }
    setStudioMode('bayan');
    setBayanExpanded(true);
    setPodcastFocused(false);
    setActiveCard('bayan');
    activeCardRef.current = 'bayan';
    claimLblOwnership(bayanSessionId);
    setAudioPlaybackRate(toLblSpeed(bayanSpeed));
    markStudioCardPlayed('bayan', bayanSpeed);
    // Empty segments stay −1; walk to the nearest speakable expanded input
    // line. `lineTts.start` then maps that input-line index onto batches.
    const startLbl = bayanLblStartForSegment(segStarts, startSegIndex);
    void lineTts.start({
      sessionId: bayanSessionId,
      lines: lblLines,
      lineSpeakers: lblSpeakers,
      startIndex: startLbl,
      lang,
      voiceProfile: 'tariq',
      speed: 1,
      // Explicit Bayan context — Arabic same-narrator EL (Roundtable must omit).
      sameNarratorArabic: true,
      onComplete: () => completeStudioCardFully('bayan'),
    });
  };

  /** Card B Play — LBL fallback (keepMixFetch preserves an in-flight master request). */
  const startRoundtableLineByLine = (
    startTurnIdx = 0,
    opts?: { keepMixFetch?: boolean },
  ) => {
    // Strip stage-direction / FX cues in place. Keep one slot per turn so
    // startIndex / jumpToSource stay aligned with roundtableTurns (empty slots
    // are skipped by lineByLineTts while preserving indices). Never blank a
    // whole turn just because it *starts* with a cue — dialogue after the cue
    // must still play.
    const lines = roundtableTurns.map(t => {
      const raw = String(t.text || '').trim();
      if (!raw) return '';
      return raw
        .replace(/\[(?:AUDIO\s*CUE|FX|CUE|SFX|MUSIC|BED|CHIME|STAGE|DIRECTION)[^\]]*\]/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    });
    const lineSpeakers = roundtableTurns.map(t => t.speaker);
    if (!lines.some(t => t.trim())) return;

    if (!opts?.keepMixFetch) cancelPendingMixPlayback();
    stopLeftoverBayanPlayback();
    sharedLineTts.stop();
    ownedLblSessionRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioOwnerRef.current === 'mix') audioOwnerRef.current = null;
    if (!opts?.keepMixFetch) {
      setBusyCard(null);
      setDetail(null);
    }
    setStudioMode('podcast');
    setRoundtableExpanded(true);
    setPodcastFocused(true);
    setActiveCard('roundtable');
    activeCardRef.current = 'roundtable';
    claimLblOwnership(roundtableLblSessionId);
    setAudioPlaybackRate(toLblSpeed(rtSpeed));
    markStudioCardPlayed('roundtable', rtSpeed);
    void lineTts.start({
      sessionId: roundtableLblSessionId,
      lines,
      lineSpeakers,
      startIndex: Math.max(0, startTurnIdx),
      lang,
      voiceProfile: 'tariq',
      speed: 1,
      onComplete: () => completeStudioCardFully('roundtable'),
    });
  };

  const requestMix = async (
    card: PackCard,
    seekTurnIndex = 0,
    opts?: { chapterSeek?: boolean; intent?: MixIntent },
  ) => {
    if (disabled) return;
    const intent: MixIntent = opts?.intent ?? 'toggle';

    // Path / CTA callers use intent=play so an already-playing session is never toggled off.
    // Paused sessions resume for either intent (preserve progress — Codex P2).
    if (intent === 'play' && !opts?.chapterSeek) {
      if (card === 'bayan' && (bayanIsPlaying || bayanIsLoading)) return;
      if (card === 'roundtable' && (roundtableIsPlaying || roundtableIsLoading)) return;
    }

    // —— Line-by-line ElevenLabs Play (shared with 7-agent Listen) ——
    if (card === 'bayan') {
      if (
        intent === 'toggle'
        && !opts?.chapterSeek
        && lineTts.sessionId === bayanSessionId
        && lineTts.status === 'playing'
      ) {
        lineTts.pause();
        return;
      }
      if (
        !opts?.chapterSeek
        && lineTts.sessionId === bayanSessionId
        && lineTts.status === 'paused'
      ) {
        claimLblOwnership(bayanSessionId, { resume: true });
        setAudioPlaybackRate(toLblSpeed(bayanSpeed));
        void lineTts.jumpToLine(Math.max(0, lineTts.currentIndex));
        return;
      }
      // Master mix pause / resume (same track as Download MP3).
      if (
        intent === 'toggle'
        && !opts?.chapterSeek
        && playing
        && activeCard === 'bayan'
        && audioRef.current
        && audioOwnerRef.current === 'mix'
      ) {
        audioRef.current.pause();
        setPlaying(false);
        return;
      }
      if (
        !opts?.chapterSeek
        && !playing
        && activeCard === 'bayan'
        && audioRef.current
        && audioOwnerRef.current === 'mix'
      ) {
        resumeMixExclusive(audioRef.current);
        return;
      }

      // Chapter pills: prefer seeking the mastered element when it owns audio.
      if (opts?.chapterSeek) {
        const seekIdx = Math.max(
          0,
          Math.min(seekTurnIndex, Math.max(0, bayanSegments.length - 1)),
        );
        if (seekMasterToSource('bayan', seekIdx)) return;
        if (
          lineTts.sessionId === bayanSessionId
          && lineTts.status !== 'idle'
        ) {
          claimLblOwnership(bayanSessionId, { resume: true });
          // Pass the expanded *input-line* index; jumpToSource maps it to the
          // post-batch line via sourceStartLineIndices (do not clamp against
          // lineTts.lines.length here — that is the batch count).
          const lblStart = bayanLblStartForSegment(
            bayanLblSegStartRef.current,
            seekIdx,
          );
          void lineTts.jumpToSource(lblStart);
          setActiveTurn(seekIdx);
          const seg = bayanSegments[seekIdx];
          if (seg) {
            setChapterLabel(bayanMovementHeading(seg.movementId, lang));
            setSpeakerLabel(bayanSpeakerBadge(seg.role, lang));
          }
          return;
        }
        const warmSeek =
          bayanMixRef.current?.lang === lang
          && bayanMixRef.current.scriptDigest === bayanScriptDigest
            ? bayanMixRef.current
            : null;
        if (warmSeek?.audioBase64) {
          startMasterFromPayload('bayan', warmSeek, seekIdx);
          return;
        }
        startBayanLineByLine(seekIdx);
        softPrefetchBayanMix();
        return;
      }

      // Prefer warm mastered MP3 (same track as Download); LBL while mix builds.
      const warmBayan =
        bayanMixRef.current?.lang === lang
        && bayanMixRef.current.scriptDigest === bayanScriptDigest
          ? bayanMixRef.current
          : null;
      if (warmBayan?.audioBase64) {
        startMasterFromPayload('bayan', warmBayan, Math.max(0, seekTurnIndex));
        return;
      }
      // Start LBL first (must not cancel the master fetch we arm next).
      startBayanLineByLine(Math.max(0, seekTurnIndex), { keepMixFetch: true });
      const gen = ++requestGenRef.current;
      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;
      setBusyCard('bayan');
      setDetail(
        lang === 'ta'
          ? 'முழு கலவை தயாராகிறது…'
          : lang === 'si'
            ? 'ප්‍රධාන මිශ්‍රණය සූදානම් වෙමින්…'
            : 'Preparing master mix…',
      );
      void (async () => {
        try {
          const payload = await fetchBayanMix(abort.signal);
          if (gen !== requestGenRef.current || abort.signal.aborted) return;
          // Stale mix for a superseded script — do not warm-bind or hand off.
          if (payload.scriptDigest !== bayanScriptDigestRef.current) return;
          persistMasterPayload('bayan', payload);
          // Handoff while LBL owns transport — including after same-narrator Arabic
          // `failed` (ownership kept so the listener is not stranded on retry-only).
          const lblOwns =
            ownedLblSessionRef.current === bayanSessionId
            && (audioOwnerRef.current === 'lbl'
              || sharedLineTts.getSnapshot().status === 'failed');
          if (lblOwns) {
            // Read live LBL progress from ref — not the Play-click render snapshot.
            const live = lblSourceIndexRef.current;
            const srcIdx = live >= 0 ? live : Math.max(0, seekTurnIndex);
            startMasterFromPayload('bayan', payload, srcIdx);
          }
        } catch {
          /* LBL already playing — Download can retry later */
        } finally {
          if (gen === requestGenRef.current) setBusyCard(null);
        }
      })();
      return;
    }

    if (card === 'roundtable') {
      if (
        intent === 'toggle'
        && !opts?.chapterSeek
        && lineTts.sessionId === roundtableLblSessionId
        && lineTts.status === 'playing'
      ) {
        lineTts.pause();
        return;
      }
      if (
        !opts?.chapterSeek
        && lineTts.sessionId === roundtableLblSessionId
        && lineTts.status === 'paused'
      ) {
        claimLblOwnership(roundtableLblSessionId, { resume: true });
        setAudioPlaybackRate(toLblSpeed(rtSpeed));
        void lineTts.jumpToLine(Math.max(0, lineTts.currentIndex));
        return;
      }
      if (
        intent === 'toggle'
        && !opts?.chapterSeek
        && playing
        && activeCard === 'roundtable'
        && audioRef.current
        && audioOwnerRef.current === 'mix'
      ) {
        audioRef.current.pause();
        setPlaying(false);
        return;
      }
      if (
        !opts?.chapterSeek
        && !playing
        && activeCard === 'roundtable'
        && audioRef.current
        && audioOwnerRef.current === 'mix'
      ) {
        resumeMixExclusive(audioRef.current);
        return;
      }

      // Chapter pills: prefer seeking the mastered element when it owns audio.
      if (opts?.chapterSeek) {
        if (seekMasterToSource('roundtable', seekTurnIndex)) return;
        if (
          lineTts.sessionId === roundtableLblSessionId
          && lineTts.status !== 'idle'
        ) {
          claimLblOwnership(roundtableLblSessionId, { resume: true });
          void lineTts.jumpToSource(seekTurnIndex);
          setActiveTurn(seekTurnIndex);
          const turn = roundtableTurns[seekTurnIndex];
          setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Cold Open Hook');
          setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
          setPodcastFocused(true);
          return;
        }
        const warmSeek =
          roundtablePremixRef.current?.lang === lang
          && roundtablePremixRef.current.scriptDigest === roundtableScriptDigest
            ? roundtablePremixRef.current
            : null;
        if (warmSeek?.audioBase64) {
          startMasterFromPayload('roundtable', warmSeek, seekTurnIndex);
          return;
        }
        startRoundtableLineByLine(seekTurnIndex);
        return;
      }

      const warmRt =
        roundtablePremixRef.current?.lang === lang
        && roundtablePremixRef.current.scriptDigest === roundtableScriptDigest
          ? roundtablePremixRef.current
          : null;
      if (warmRt?.audioBase64) {
        startMasterFromPayload('roundtable', warmRt, seekTurnIndex);
        return;
      }
      startRoundtableLineByLine(seekTurnIndex, { keepMixFetch: true });
      const gen = ++requestGenRef.current;
      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;
      setBusyCard('roundtable');
      setDetail(
        lang === 'ta'
          ? 'பல குரல்கள் + சூழலை கலக்கிறது…'
          : lang === 'si'
            ? 'බහු හඬ + වාතාවරණය මිශ්‍ර කරමින්…'
            : 'Mixing multi-voice + atmosphere…',
      );
      void (async () => {
        try {
          const payload = await fetchRoundtableMix(abort.signal);
          if (gen !== requestGenRef.current || abort.signal.aborted) return;
          if (payload.scriptDigest !== roundtableScriptDigestRef.current) return;
          persistMasterPayload('roundtable', payload);
          if (
            audioOwnerRef.current === 'lbl'
            && ownedLblSessionRef.current === roundtableLblSessionId
          ) {
            const live = lblSourceIndexRef.current;
            const srcIdx = live >= 0 ? live : seekTurnIndex;
            startMasterFromPayload('roundtable', payload, srcIdx);
          }
        } catch {
          /* LBL already playing */
        } finally {
          if (gen === requestGenRef.current) setBusyCard(null);
        }
      })();
    }
  };

  /** Five independent readiness states (written / Bayan script / Bayan audio / RT script / RT audio). */
  const writtenReady = scholarlyMatrixReady(dossier);
  // Executive summary alone must not unlock Bayan script readiness.
  const bayanReady = islamicBayanSectionsComplete(dossier.islamicBayan);
  const roundtableReady = roundtableTurns.some(t => t.text.trim());
  const bayanMp3Ready =
    Boolean(downloadPayload?.card === 'bayan')
    || Boolean(bayanMixRef.current);
  const roundtableMp3Ready =
    Boolean(downloadPayload?.card === 'roundtable')
    || Boolean(roundtablePremixRef.current);

  /** Warm premix uses a detached Audio element — pause it when leaving Podcast UI. */
  const pauseDetachedMixIfNeeded = () => {
    if (audioOwnerRef.current !== 'mix' || !audioRef.current) return;
    audioRef.current.pause();
    setPlaying(false);
  };

  /** Stop owned Card A/B LBL (incl. pending first-line fetch) when leaving for Agents. */
  const stopOwnedLblIfNeeded = () => {
    const prefix = packSessionPrefixRef.current;
    const owned = ownedLblSessionRef.current;
    const liveId = sharedLineTts.getSnapshot().sessionId;
    const packOwns =
      (owned && owned.startsWith(prefix))
      || (liveId && liveId.startsWith(prefix));
    if (!packOwns && audioOwnerRef.current !== 'lbl') return;
    sharedLineTts.stop();
    ownedLblSessionRef.current = null;
    if (audioOwnerRef.current === 'lbl') audioOwnerRef.current = null;
    setPlaying(false);
  };

  /** Invalidate in-flight Bayan/Roundtable mix so a late response never autoplays. */
  const cancelPendingMixPlayback = () => {
    requestGenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setBusyCard(null);
  };

  const focusAgents = () => {
    cancelPendingMixPlayback();
    pauseDetachedMixIfNeeded();
    stopOwnedLblIfNeeded();
    setStudioMode('agents');
    // Agent cards live under board detailExpanded — expand first if grid is unmounted.
    const grid = document.getElementById('seven-agent-cards-grid');
    if (grid) {
      grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const expandBtn = document.querySelector(
      '[data-testid="board-expand-detail-btn"]',
    ) as HTMLButtonElement | null;
    if (expandBtn && expandBtn.getAttribute('aria-expanded') !== 'true') {
      expandBtn.click();
    }
    window.setTimeout(() => {
      document
        .getElementById('seven-agent-cards-grid')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const focusAndPlayPodcast = () => {
    setStudioMode('podcast');
    setRoundtableExpanded(true);
    setPodcastFocused(true);
    window.setTimeout(() => {
      document
        .getElementById('studio-pack-card-roundtable')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // Never toggle-off an already playing podcast (CTA / path ownership).
      void requestMix('roundtable', 0, { intent: 'play' });
    }, 40);
  };

  const focusAndPlayBayan = () => {
    setStudioMode('bayan');
    setBayanExpanded(true);
    window.setTimeout(() => {
      document
        .getElementById('studio-pack-card-bayan')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      void requestMix('bayan', 0, { intent: 'play' });
    }, 40);
  };

  const selectMode = (mode: StudioMode) => {
    // Leaving the mode that owns a pending mix must abort autoplay.
    if (mode === 'agents') {
      focusAgents();
      return;
    }
    if (mode === 'podcast') {
      // Switching into Podcast cancels a pending Bayan mix / LBL; keep Roundtable warm.
      if (busyCard === 'bayan' || activeCardRef.current === 'bayan' || bayanLblActive) {
        cancelPendingMixPlayback();
        pauseDetachedMixIfNeeded();
        if (bayanLblActive) stopOwnedLblIfNeeded();
      }
      setStudioMode(mode);
      setRoundtableExpanded(true);
      setPodcastFocused(true);
      window.setTimeout(() => {
        document
          .getElementById('studio-pack-card-roundtable')
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
      return;
    }
    // Bayan mode — cancel a pending Roundtable mix / LBL so it cannot steal ownership.
    if (busyCard === 'roundtable' || activeCardRef.current === 'roundtable' || rtLblActive) {
      cancelPendingMixPlayback();
      pauseDetachedMixIfNeeded();
      if (rtLblActive) stopOwnedLblIfNeeded();
    }
    setStudioMode(mode);
    setBayanExpanded(true);
    window.setTimeout(() => {
      document
        .getElementById('studio-pack-card-bayan')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const cardShell =
    'rounded-2xl border px-3.5 py-3 shadow-xs sm:px-4 sm:py-3.5';
  const label =
    lang === 'ta' ? 'ta' : lang === 'si' ? 'si' : 'en';

  return (
    <section
      data-testid="unified-studio-pack"
      id="unified-studio-pack"
      data-bayan-session-id={bayanSessionId}
      data-bayan-script-digest={bayanScriptDigest}
      data-bayan-question={(dossier.question || '').trim()}
      className={`${profileFontClass(lang)} space-y-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          style={{ color: '#B45309' }}
          className="text-[11px] font-extrabold uppercase tracking-widest"
        >
          {label === 'ta'
            ? 'ஆராய்ச்சி ஸ்டுடியோ · பயன்முறை'
            : label === 'si'
              ? 'පර්යේෂණ ස්ටුඩියෝ · ප්‍රකාර'
              : 'Research Studio · Mode'}
        </p>
        {detail && (
          <p className="text-[11px] text-stone-500" data-testid="studio-pack-status">
            {detail}
          </p>
        )}
      </div>

      <div
        data-testid="studio-readiness-flags"
        className="flex flex-wrap gap-1.5 text-[10px] font-bold text-stone-600"
        role="status"
        aria-label={
          label === 'ta'
            ? 'ஸ்டுடியோ தயார்நிலை'
            : label === 'si'
              ? 'ස්ටුඩියෝ සූදානම'
              : 'Studio readiness'
        }
      >
        <span data-testid="studio-ready-written" data-ready={writtenReady ? '1' : '0'}>
          Written {writtenReady ? 'ready' : '—'}
        </span>
        <span data-testid="studio-ready-bayan-script" data-ready={bayanReady ? '1' : '0'}>
          Bayan script {bayanReady ? 'ready' : '—'}
        </span>
        <span data-testid="studio-ready-bayan-audio" data-ready={bayanMp3Ready ? '1' : '0'}>
          Bayan audio {bayanMp3Ready ? 'ready' : '—'}
        </span>
        <span data-testid="studio-ready-rt-script" data-ready={roundtableReady ? '1' : '0'}>
          RT script {roundtableReady ? 'ready' : '—'}
        </span>
        <span data-testid="studio-ready-rt-audio" data-ready={roundtableMp3Ready ? '1' : '0'}>
          RT audio {roundtableMp3Ready ? 'ready' : '—'}
        </span>
      </div>

      {/* Exclusive mode tabs — Bayan | Podcast | 7 agent individual voice-over */}
      <div
        data-testid="studio-play-path-strip"
        data-studio-mode={studioMode}
        role="tablist"
        aria-label={
          label === 'ta'
            ? 'ஸ்டுடியோ பயன்முறை'
            : label === 'si'
              ? 'ස්ටුඩියෝ ප්‍රකාර'
              : 'Studio mode'
        }
        className="grid grid-cols-3 gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={studioMode === 'bayan'}
          data-testid="play-path-bayan-btn"
          data-mode-tab="bayan"
          disabled={disabled || !bayanReady}
          onClick={() => {
            selectMode('bayan');
            focusAndPlayBayan();
          }}
          className={`inline-flex min-h-9 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-center text-[10px] font-extrabold disabled:opacity-50 ${
            studioMode === 'bayan'
              ? 'border-emerald-800 bg-[#073C30] text-[#F9E7B9] shadow-sm'
              : 'border-stone-300 bg-white text-stone-700'
          }`}
        >
          <Sparkles
            className={`h-3.5 w-3.5 ${studioMode === 'bayan' ? 'text-amber-200' : 'text-emerald-800'}`}
            aria-hidden
          />
          {label === 'ta' ? 'பயான்' : label === 'si' ? 'බයාන්' : 'Bayan'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={studioMode === 'podcast'}
          data-testid="play-path-podcast-btn"
          data-mode-tab="podcast"
          disabled={disabled || !roundtableReady}
          onClick={() => {
            selectMode('podcast');
            focusAndPlayPodcast();
          }}
          className={`inline-flex min-h-9 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-center text-[10px] font-extrabold disabled:opacity-50 ${
            studioMode === 'podcast'
              ? 'border-amber-500/60 bg-[#0B3B2E] text-amber-50 shadow-sm'
              : 'border-stone-300 bg-white text-stone-700'
          }`}
        >
          <Headphones
            className={`h-3.5 w-3.5 ${studioMode === 'podcast' ? 'text-amber-200' : 'text-emerald-800'}`}
            aria-hidden
          />
          {label === 'ta'
            ? 'பாட்காஸ்ட்'
            : label === 'si'
              ? 'පොඩ්කාස්ට්'
              : 'Podcast'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={studioMode === 'agents'}
          data-testid="play-path-agents-btn"
          data-mode-tab="agents"
          disabled={disabled}
          onClick={() => selectMode('agents')}
          className={`inline-flex min-h-9 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-center text-[10px] font-extrabold disabled:opacity-50 ${
            studioMode === 'agents'
              ? 'border-emerald-700 bg-emerald-50 text-emerald-950 shadow-sm'
              : 'border-stone-300 bg-white text-stone-700'
          }`}
        >
          <Users className="h-3.5 w-3.5 text-emerald-800" aria-hidden />
          {label === 'ta'
            ? '7 முகவர் குரல்'
            : label === 'si'
              ? 'නියෝජිත 7 හඬ'
              : '7 agent voice-over'}
        </button>
      </div>

      {studioMode === 'podcast' && (
      /* Podcast mode only — Live Acoustic Stage orbs + Roundtable controls */
      <article
        id="studio-pack-card-roundtable"
        data-testid="studio-pack-card-roundtable"
        style={{
          backgroundColor: '#0B3B2E',
          borderColor: '#14532D',
          color: '#F9E7B9',
        }}
        className={`${cardShell} scroll-mt-16`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
              <Radio className="h-3 w-3" aria-hidden />
              {label === 'ta'
                ? 'அட்டை B · நேரடி 7-முகவர் வட்டமேசை'
                : label === 'si'
                  ? 'කාඩ් B · සජීවී නියෝජිත 7 වටමේසය'
                  : 'Card B · Live 7-Agent Roundtable'}
            </p>
            <h4 className="mt-0.5 text-sm font-extrabold text-amber-50">
              {label === 'ta'
                ? 'உயர் ஆற்றல் அறிஞர் வட்டம்'
                : label === 'si'
                  ? 'උසස් ශාස්ත්‍රීය වටමේසය'
                  : 'Classic High-Energy Scholarly Roundtable'}
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-full border border-amber-500/40 bg-emerald-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-100"
              data-testid="roundtable-ambient-pill"
            >
              {bayanAmbientPillLabel(lang)}
            </span>
            <button
              type="button"
              data-testid="roundtable-minimize-btn"
              aria-expanded={roundtableExpanded}
              aria-controls="studio-pack-roundtable-body"
              onClick={() => setRoundtableExpanded(v => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-emerald-950/40 px-2 py-1 text-[10px] font-bold text-amber-100"
            >
              {roundtableExpanded ? (
                <ChevronUp className="h-3 w-3" aria-hidden />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden />
              )}
              {roundtableExpanded
                ? label === 'ta'
                  ? 'சுருக்கு'
                  : label === 'si'
                    ? 'හකුළන්න'
                    : 'Minimize'
                : label === 'ta'
                  ? 'விரி'
                  : label === 'si'
                    ? 'විහිදුවන්න'
                    : 'Expand'}
            </button>
          </div>
        </div>

        {roundtableExpanded && (
          <div id="studio-pack-roundtable-body" data-testid="studio-pack-roundtable-body">
            {roundtableTurns.length > 0 && (
              <div className="mt-2">
                <RoundtableStage
                  variant="pack"
                  hideTransport
                  lang={lang}
                  lines={roundtableStageLines}
                  currentIndex={roundtableStageIndex}
                  orbState={roundtableOrbState}
                  liveLevels={false}
                  isPlaying={stagePlaying}
                  cuePulse={lblCuePulse}
                  chapterPills={chapterPills}
                  activeChapterId={activeRoundtableChapterId}
                  onChapterSeek={turnIndex => {
                    setPodcastFocused(true);
                    void requestMix('roundtable', turnIndex, { chapterSeek: true });
                  }}
                  onSeekIndex={index => {
                    setPodcastFocused(true);
                    void requestMix('roundtable', index, { chapterSeek: true });
                  }}
                  onPlayPause={() => {
                    setPodcastFocused(true);
                    void requestMix('roundtable');
                  }}
                  onPrev={() => {
                    const prev = Math.max(0, roundtableStageIndex - 1);
                    void requestMix('roundtable', prev, { chapterSeek: true });
                  }}
                  onNext={() => {
                    const next = Math.min(
                      Math.max(0, roundtableStageLines.length - 1),
                      Math.max(0, roundtableStageIndex) + 1,
                    );
                    void requestMix('roundtable', next, { chapterSeek: true });
                  }}
                  onRestart={() => {
                    void requestMix('roundtable', 0, { chapterSeek: true });
                  }}
                  onJumpToSpeaker={(speaker: CastKey) => {
                    const idx = roundtableStageLines.findIndex(
                      line => line.type === 'speech' && line.speaker === speaker,
                    );
                    if (idx < 0) return;
                    setPodcastFocused(true);
                    void requestMix('roundtable', idx, { chapterSeek: true });
                  }}
                  onPauseBroadcast={() => {
                    if (rtLblPlaying) lineTts.pause();
                    else if (audioRef.current && audioOwnerRef.current === 'mix') {
                      audioRef.current.pause();
                      setPlaying(false);
                    }
                  }}
                />
              </div>
            )}

            {/* Chapter pills also live inside the teleprompter; keep a compact bar for a11y/tests. */}
            <div className="mt-2 flex flex-wrap gap-1 lg:hidden" data-testid="roundtable-chapter-pills">
              {chapterPills.map(pill => (
                <button
                  key={pill.id}
                  type="button"
                  data-testid={`roundtable-chapter-${pill.id}`}
                  disabled={disabled || !roundtableReady}
                  onClick={() =>
                    void requestMix('roundtable', pill.turnIndex, { chapterSeek: true })
                  }
                  className="rounded-full border border-amber-500/40 bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-amber-100 disabled:opacity-40"
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div
              data-testid="roundtable-studio-bar"
              className="mt-2.5 flex flex-wrap items-center gap-1.5"
            >
              <span
                data-testid="roundtable-speaker-badge"
                className="rounded-md border border-amber-500/30 bg-emerald-950/50 px-2 py-1 text-[10px] font-bold text-amber-50"
              >
                <Headphones className="mr-1 inline h-3 w-3" aria-hidden />
                {activeCard === 'roundtable' || rtLblActive
                  ? speakerLabel || 'Brother Feroz (Host)'
                  : label === 'ta'
                    ? 'பாட்காஸ்ட் · 7-முகவர் + தொகுப்பாளர்'
                    : label === 'si'
                      ? 'පොඩ්කාස්ට් · නියෝජිත 7 + සත්කාරක'
                      : 'Podcast · 7-Agent + Host'}
              </span>
              <button
                type="button"
                data-testid="roundtable-studio-play-btn"
                aria-label={
                  roundtableIsPlaying ? 'Pause podcast' : 'Play podcast'
                }
                disabled={disabled || !roundtableReady}
                onClick={() => {
                  setPodcastFocused(true);
                  void requestMix('roundtable');
                }}
                className="inline-flex min-h-9 min-w-9 items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-100 px-3 py-1.5 text-[11px] font-bold text-emerald-950 disabled:opacity-50"
              >
                {roundtableIsLoading ? (
                  <AudioLoadingSpinner size={14} className="text-emerald-800" />
                ) : roundtableIsPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                )}
                {roundtableIsPlaying
                  ? label === 'ta'
                    ? 'இடைநிறுத்து'
                    : label === 'si'
                      ? 'විරාමය'
                      : 'Pause'
                  : label === 'ta'
                    ? 'இயக்கு'
                    : label === 'si'
                      ? 'වාදනය'
                      : 'Play'}
              </button>
              {([1, 1.15] as const).map(rate => (
                <button
                  key={rate}
                  type="button"
                  data-testid={`roundtable-speed-${rate}`}
                  onClick={() => setRtSpeed(rate)}
                  className={`rounded-md border px-2 py-1 text-[10px] font-bold ${
                    rtSpeed === rate
                      ? 'border-amber-300 bg-amber-200 text-emerald-950'
                      : 'border-amber-500/30 bg-emerald-950/40 text-amber-100'
                  }`}
                >
                  {rate === 1 ? '1.0×' : '1.15×'}
                </button>
              ))}
              <button
                type="button"
                data-testid="roundtable-download-mp3"
                disabled={!roundtableMp3Ready}
                onClick={() => {
                  const payload =
                    downloadPayload?.card === 'roundtable'
                      ? downloadPayload
                      : roundtablePremixRef.current
                        ? {
                            audioBase64: roundtablePremixRef.current.audioBase64,
                            mimeType: roundtablePremixRef.current.mimeType,
                          }
                        : null;
                  if (!payload) return;
                  downloadBase64Audio(
                    payload.audioBase64,
                    payload.mimeType,
                    `classic-roundtable-${dossier.id || 'episode'}.mp3`,
                  );
                  trackEvent('studio_mp3_downloaded', {
                    card: studioCardId('roundtable'),
                    language: lang,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-emerald-950/40 px-2 py-1.5 text-[11px] font-bold text-amber-50 disabled:opacity-40"
              >
                <Download className="h-3 w-3" aria-hidden />
                {label === 'ta'
                  ? 'பாட்காஸ்ட் MP3'
                  : label === 'si'
                    ? 'පොඩ්කාස්ට් MP3'
                    : 'Download Podcast MP3'}
              </button>
            </div>
          </div>
        )}
      </article>
      )}

      {studioMode === 'bayan' && (
      /* Bayan mode only — one main orb + single emotional narrator controls */
      <article
        id="studio-pack-card-bayan"
        data-testid="studio-pack-card-bayan"
        data-bayan-script-digest={bayanScriptDigest}
        data-bayan-question={(dossier.question || '').trim()}
        style={{
          backgroundColor: '#FFFDF8',
          borderColor: '#D6C8A9',
          borderLeftWidth: '4px',
          borderLeftColor: '#073C30',
        }}
        className={`${cardShell} scroll-mt-16`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
              <Sparkles className="h-3 w-3" aria-hidden />
              {label === 'ta'
                ? 'பயான் · ஒரே குரல்'
                : label === 'si'
                  ? 'බයාන් · එකම හඬ'
                  : 'Bayan · Single voice'}
            </p>
            <h4 style={{ color: '#073C30' }} className="mt-0.5 text-sm font-extrabold">
              {label === 'ta'
                ? 'உணர்ச்சிமிக்க பயான் · அரபு வாசிப்புடன்'
                : label === 'si'
                  ? 'චිත්තවේගී බයාන් · අරාබි කියවීම් සමඟ'
                  : 'Expressive Bayan · Arabic reads'}
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800"
              data-testid="bayan-ambient-pill"
            >
              {bayanAmbientPillLabel(lang)}
            </span>
            <button
              type="button"
              data-testid="bayan-minimize-btn"
              aria-expanded={bayanExpanded}
              aria-controls="studio-pack-bayan-body"
              onClick={() => setBayanExpanded(v => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2 py-1 text-[10px] font-bold text-stone-700"
            >
              {bayanExpanded ? (
                <ChevronUp className="h-3 w-3" aria-hidden />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden />
              )}
              {bayanExpanded
                ? label === 'ta'
                  ? 'சுருக்கு'
                  : label === 'si'
                    ? 'හකුළන්න'
                    : 'Minimize'
                : label === 'ta'
                  ? 'விரி'
                  : label === 'si'
                    ? 'විහිදුවන්න'
                    : 'Expand'}
            </button>
          </div>
        </div>

        {bayanExpanded && (
          <div
            id="studio-pack-bayan-body"
            data-testid="studio-pack-bayan-body"
          >
            <div
              className="mt-2"
              data-testid="bayan-solo-orb-stage"
              data-orb-design="roundtable-v2"
              data-solo-orb="true"
              data-pack-split="side-by-side"
              // ResearchDesk themes omit --brand-green; night supplies orb tokens.
              data-theme="night"
            >
              <div
                className="relative overflow-hidden rounded-3xl border border-emerald-900/30 bg-gradient-to-br from-[#0B1C18] via-[#0F2A24] to-[#071411] px-3 py-5 text-[#F7F2E4] shadow-md sm:px-4 sm:py-6"
              >
                <p className="mb-3 font-mono text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300/90">
                  Live Acoustic Studio · Bayan
                </p>
                <div
                  className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch"
                  data-testid="bayan-pack-split"
                >
                  <div
                    className="flex flex-col items-center justify-center lg:col-span-5"
                    data-testid="bayan-reactive-emblem"
                  >
                    <div
                      className="mx-auto aspect-square w-full max-w-[280px]"
                      role="img"
                      aria-label={
                        label === 'ta'
                          ? 'பயான் குரல் ஆர்ப்'
                          : label === 'si'
                            ? 'බයාන් හඬ ඕර්බ්'
                            : 'Bayan voice orb'
                      }
                      data-orb-state={bayanOrbState}
                      data-gold-resonance={
                        bayanArabicLive && bayanIsPlaying ? 'true' : 'false'
                      }
                    >
                      <StudioAcousticVisualizer
                        mode="mandala"
                        active={bayanIsPlaying || bayanOrbState === 'speaking'}
                        gold={bayanArabicLive && bayanIsPlaying}
                        cuePulse={lblCuePulse}
                        testId="bayan-astrolabe-mandala"
                      />
                    </div>
                    <p className="mt-4 text-center text-[11px] font-semibold text-amber-100/90">
                      {label === 'ta'
                        ? 'ஒரே குரல் · உணர்ச்சி · அரபு'
                        : label === 'si'
                          ? 'එකම හඬ · හැඟීම් · අරාබි'
                          : 'Single voice · Emotion · Arabic'}
                    </p>
                  </div>
                  <div className="lg:col-span-7" data-testid="bayan-pack-teleprompter">
                    <LiveSyncedTeleprompter
                      mode="bayan"
                      badgeHeading={
                        bayanIsPlaying
                          ? label === 'ta'
                            ? 'இப்போது பேசுகிறார் · குரல் YUSUF'
                            : label === 'si'
                              ? 'දැන් කතා කරයි · හඬ YUSUF'
                              : 'Now speaking · Voice YUSUF'
                          : bayanLblActive
                            ? label === 'ta'
                              ? 'இடைநிறுத்தம் · குரல் YUSUF'
                              : label === 'si'
                                ? 'විරාමය · හඬ YUSUF'
                                : 'Paused · Voice YUSUF'
                            : label === 'ta'
                              ? 'காத்திருப்பு · பயான் மேடை'
                              : label === 'si'
                                ? 'රැඳී සිටී · බයාන් වේදිකාව'
                                : 'Waiting · Bayan stage'
                      }
                      speakerName={
                        speakerLabel
                        || bayanSpeakerBadge('narrator', lang)
                      }
                      speakerRole={
                        label === 'ta'
                          ? 'ஷெய்க் யூசுப் · பயான்'
                          : label === 'si'
                            ? 'ෂෙයික් යූසුෆ් · බයාන්'
                            : 'Shaykh Yusuf · Bayan'
                      }
                      chapterTitle={
                        chapterLabel
                        || bayanActiveSeg?.chapterLabel
                        || bayanMovementHeading('opening', lang)
                      }
                      lineText={bayanLineText}
                      nextLineText={bayanNextText}
                      speechIndex={
                        bayanLblActive && bayanMemberIndex >= 0
                          ? bayanMemberIndex
                          : activeCard === 'bayan' || bayanLblActive
                            ? Math.max(0, activeTurn)
                            : -1
                      }
                      speechCount={
                        bayanLblActive && bayanMemberCount > 0
                          ? bayanMemberCount
                          : bayanSegments.length
                      }
                      isPlaying={bayanIsPlaying}
                      cuePulse={lblCuePulse}
                      onSeekIndex={index => {
                        // Timeline emits global member-line indices (line perception).
                        // Map member → containing TTS batch before jumpToLine.
                        if (
                          bayanLblActive
                          && lineTts.sessionId === bayanSessionId
                          && bayanSpeechLines.length > 0
                        ) {
                          const memberIdx = Math.max(
                            0,
                            Math.min(
                              index,
                              Math.max(0, (bayanMemberCount || 1) - 1),
                            ),
                          );
                          claimLblOwnership(bayanSessionId, { resume: true });
                          // Resolve batch + member source for chapter/speaker badges.
                          let remaining = memberIdx;
                          let batchIdx = 0;
                          let memberInBatch = 0;
                          const members = lineTts.batchMembers ?? [];
                          for (let i = 0; i < members.length; i++) {
                            const count = members[i]?.length || 0;
                            if (remaining < count) {
                              batchIdx = i;
                              memberInBatch = remaining;
                              break;
                            }
                            remaining -= count;
                            batchIdx = i;
                          }
                          const sourceIdx =
                            lineTts.batchMemberSourceIndices?.[batchIdx]?.[memberInBatch]
                            ?? lineTts.lineSourceIndices?.[batchIdx]
                            ?? lineTts.currentSourceIndex;
                          const seg =
                            sourceIdx >= 0 ? bayanSegments[sourceIdx] : undefined;
                          if (seg) {
                            setActiveTurn(sourceIdx);
                            setChapterLabel(
                              bayanMovementHeading(seg.movementId, lang),
                            );
                            setSpeakerLabel(bayanSpeakerBadge(seg.role, lang));
                          }
                          void lineTts.jumpToMemberLine(memberIdx);
                          return;
                        }
                        void requestMix('bayan', index, { chapterSeek: true });
                      }}
                      chapterPills={bayanChapterPills}
                      activeChapterId={bayanActiveChapterId}
                      onChapterClick={id => {
                        const idx = bayanSegments.findIndex(
                          seg => seg.movementId === id && seg.role === 'presenter',
                        );
                        const fallback = bayanSegments.findIndex(
                          seg => seg.movementId === id,
                        );
                        const target = idx >= 0 ? idx : fallback;
                        if (target < 0) return;
                        void requestMix('bayan', target, { chapterSeek: true });
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div
              data-testid="bayan-studio-bar"
              className="mt-2.5 flex flex-wrap items-center gap-1.5"
            >
              <span
                data-testid="bayan-chapter-indicator"
                className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900"
              >
                {activeCard === 'bayan' || bayanLblActive
                  ? chapterLabel
                    || (bayanSegments[0]?.chapterLabel ?? bayanMovementHeading('opening', lang))
                  : (bayanSegments[0]?.chapterLabel ?? bayanMovementHeading('opening', lang))}
              </span>
              <span
                data-testid="bayan-speaker-badge"
                className="rounded-md border border-stone-200 bg-white px-2 py-1 text-[10px] font-bold text-stone-700"
              >
                <Mic className="mr-1 inline h-3 w-3" aria-hidden />
                {activeCard === 'bayan' || bayanLblActive
                  ? speakerLabel || bayanSpeakerBadge('narrator', lang)
                  : bayanSpeakerBadge('narrator', lang)}
              </span>
              <button
                type="button"
                data-testid="bayan-studio-play-btn"
                aria-label={bayanIsPlaying ? 'Pause bayan' : 'Play bayan'}
                disabled={disabled || !bayanReady}
                onClick={() => void requestMix('bayan')}
                style={{
                  backgroundColor: bayanIsPlaying ? '#FEF3C7' : '#073C30',
                  color: bayanIsPlaying ? '#78350F' : '#F9E7B9',
                }}
                className="inline-flex min-h-9 min-w-9 items-center gap-1.5 rounded-lg border border-[#073C30] px-3 py-1.5 text-[11px] font-bold disabled:opacity-50"
              >
                {bayanIsLoading ? (
                  <AudioLoadingSpinner size={14} className="text-[#B45309]" />
                ) : bayanIsPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                )}
                {bayanIsPlaying
                  ? label === 'ta'
                    ? 'இடைநிறுத்து'
                    : label === 'si'
                      ? 'විරාමය'
                      : 'Pause'
                  : label === 'ta'
                    ? 'இயக்கு'
                    : label === 'si'
                      ? 'වාදනය'
                      : 'Play'}
              </button>
              {([0.9, 1] as const).map(rate => (
                <button
                  key={rate}
                  type="button"
                  data-testid={`bayan-speed-${rate}`}
                  onClick={() => setBayanSpeed(rate)}
                  className={`rounded-md border px-2 py-1 text-[10px] font-bold ${
                    bayanSpeed === rate
                      ? 'border-emerald-700 bg-emerald-700 text-amber-50'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  {rate.toFixed(1)}×
                </button>
              ))}
              <button
                type="button"
                data-testid="bayan-download-mp3"
                disabled={!bayanMp3Ready}
                onClick={() => {
                  const payload =
                    downloadPayload?.card === 'bayan'
                      ? downloadPayload
                      : bayanMixRef.current
                        ? {
                            audioBase64: bayanMixRef.current.audioBase64,
                            mimeType: bayanMixRef.current.mimeType,
                          }
                        : null;
                  if (!payload) {
                    softPrefetchBayanMix();
                    return;
                  }
                  downloadBase64Audio(
                    payload.audioBase64,
                    payload.mimeType,
                    `meditative-bayan-${dossier.id || 'episode'}.mp3`,
                  );
                  trackEvent('studio_mp3_downloaded', {
                    card: studioCardId('bayan'),
                    language: lang,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-bold text-stone-800 disabled:opacity-40"
              >
                <Download className="h-3 w-3" aria-hidden />
                MP3
              </button>
            </div>
          </div>
        )}
      </article>
      )}

      {studioMode === 'agents' && (
        <article
          id="studio-pack-card-agents"
          data-testid="studio-pack-card-agents"
          className={`${cardShell} scroll-mt-16 border-stone-300 bg-white`}
        >
          <p className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
            <Users className="h-3 w-3" aria-hidden />
            {label === 'ta'
              ? '7 முகவர் · தனி குரல்'
              : label === 'si'
                ? 'නියෝජිත 7 · තනි හඬ'
                : '7 agents · Individual voice-over'}
          </p>
          <h4 style={{ color: '#073C30' }} className="mt-0.5 text-sm font-extrabold">
            {label === 'ta'
              ? 'ஒவ்வொரு முகவர் அட்டையிலும் Listen'
              : label === 'si'
                ? 'එක් එක් නියෝජිත කාඩ්පතේ Listen'
                : 'Listen on each specialist agent card'}
          </h4>
          <p className="mt-1.5 text-[12px] leading-snug text-stone-600">
            {label === 'ta'
              ? 'பாட்காஸ்ட்/பயான் மேடை இங்கே மறைக்கப்பட்டுள்ளது — கீழே உள்ள 7 முகவர் அட்டைகளில் தனிப்பட்ட வரிக்கு வரி குரலை இயக்கவும்.'
              : label === 'si'
                ? 'පොඩ්කාස්ට්/බයාන් වේදිකාව මෙහි සඟවා ඇත — පහත නියෝජිත කාඩ් 7හි තනි පේළි-අනුව හඬ වාදනය කරන්න.'
                : 'Podcast and Bayan stages stay hidden here — play line-by-line voice-over on each of the 7 agent cards below.'}
          </p>
          <button
            type="button"
            data-testid="agents-mode-focus-btn"
            onClick={focusAgents}
            className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-800 bg-[#073C30] px-3 py-1.5 text-[11px] font-bold text-[#F9E7B9]"
          >
            <Users className="h-3.5 w-3.5 text-amber-200" aria-hidden />
            {label === 'ta'
              ? 'முகவர் அட்டைகளுக்குச் செல்'
              : label === 'si'
                ? 'නියෝජිත කාඩ් වෙත යන්න'
                : 'Go to agent cards'}
          </button>
        </article>
      )}

    </section>
  );
}
