/**
 * Two-card Studio Pack for Islamic Knowledge Hub:
 * Card B first — Live Acoustic Stage orbs + Classic High-Energy 7-Agent Roundtable
 * Card A after — Meditative Bayan (dual-voice / Agent 07)
 * Both cards independently minimize without affecting the other.
 * Removes loose/duplicate Listen controls by owning play/pause/speed/download here.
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
} from 'lucide-react';
import {
  bindExternalStop,
  claimPlayback,
} from '../../lib/audio.ts';
import { profileFontClass } from '../../lib/typography.ts';
import {
  bayanAmbientPillLabel,
  bayanMovementHeading,
  bayanSpeakerBadge,
  parseBayanDualVoiceScript,
  type BayanMovementId,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import { buildGuaranteedSevenAgentStudioCues } from '../../shared/research/sevenAgentStudioCues.ts';
import {
  actIdForRoundtableChapter,
  islamicBayanSectionsComplete,
  stampRoundtableChapters,
  type SevenAgentResearchDossier,
} from '../../shared/sevenAgentTypes.ts';
import type { Lang } from '../../shared/sources.ts';
import { SevenAgentLiveStudioStage } from './SevenAgentLiveStudioStage.tsx';
import { AudioLoadingSpinner } from '../AudioLoadingSpinner.tsx';

type PackCard = 'bayan' | 'roundtable';
type BayanSpeed = 0.9 | 1;
type RoundtableSpeed = 1 | 1.15;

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
  const labels: Record<string, { en: string; ta: string; si: string }> = {
    opening_scene: {
      en: 'Opening',
      ta: 'திறப்பு',
      si: 'ආරම්භය',
    },
    tradition_seat: {
      en: 'Scriptural',
      ta: 'நூல் ஆதாரம்',
      si: 'ශාස්ත්‍රීය',
    },
    islamic_seat: {
      en: 'Fiqh',
      ta: 'ஃபிக்ஹ்',
      si: 'ෆික්හ්',
    },
    common_seat: {
      en: 'Science',
      ta: 'அறிவியல்',
      si: 'විද්‍යාව',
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

/** Map chunked mix lineIds (`rt:2`, `rt:2#2`) back to the source turn index. */
function turnIndexForLineId(
  lineId: string | undefined,
  turns: SevenAgentResearchDossier['roundtableTurns'],
): number {
  if (!lineId || !turns?.length) return 0;
  const base = lineId.replace(/#\d+$/, '');
  const idx = turns.findIndex(t => t.id === base || t.id === lineId);
  return idx >= 0 ? idx : 0;
}

function offsetForTurn(
  timings: MixTiming[],
  turns: SevenAgentResearchDossier['roundtableTurns'],
  turnIndex: number,
): number {
  const turnId = turns?.[turnIndex]?.id;
  if (!turnId) return 0;
  const hit = timings.find(t => {
    const base = (t.lineId || '').replace(/#\d+$/, '');
    return t.lineId === turnId || base === turnId;
  });
  return hit?.offsetSec ?? 0;
}

export function UnifiedStudioPack({
  dossier,
  lang,
  disabled = false,
}: {
  dossier: SevenAgentResearchDossier;
  lang: Lang;
  disabled?: boolean;
}) {
  const roundtableTurns = useMemo(
    () => stampRoundtableChapters(dossier.roundtableTurns ?? []),
    [dossier.roundtableTurns],
  );
  const studioCues = useMemo(
    () => buildGuaranteedSevenAgentStudioCues(roundtableTurns),
    [roundtableTurns],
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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const requestGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const timingsRef = useRef<MixTiming[]>([]);
  const activeCardRef = useRef<PackCard | null>(null);
  /** Server/client premix payload for Card B — enables zero-delay Play after Stage-2. */
  const roundtablePremixRef = useRef<{
    audioBase64: string;
    mimeType: string;
    timings: MixTiming[];
    detail: string | null;
  } | null>(null);
  const prefetchGenRef = useRef(0);

  const [activeCard, setActiveCard] = useState<PackCard | null>(null);
  const [busyCard, setBusyCard] = useState<PackCard | null>(null);
  const [playing, setPlaying] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [bayanSpeed, setBayanSpeed] = useState<BayanSpeed>(1);
  const [rtSpeed, setRtSpeed] = useState<RoundtableSpeed>(1);
  /** Independent collapse — minimizing one card never hides the other. */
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

  const stopLocalElement = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlaying(false);
    setActiveTurn(-1);
    activeCardRef.current = null;
    setActiveCard(null);
  };

  const stopPlayback = () => {
    stopLocalElement();
    bindExternalStop(null);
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
    abortRef.current?.abort();
    abortRef.current = null;
    stopPlayback();
    revokeUrl();
    timingsRef.current = [];
    roundtablePremixRef.current = null;
    setBusyCard(null);
    setDetail(null);
    setDownloadPayload(null);
    setChapterLabel('');
    setSpeakerLabel('');
  };

  useEffect(() => {
    return () => {
      resetPackState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Archive/dossier swaps keep the board mounted — reset audio/download/in-flight mix.
  useEffect(() => {
    resetPackState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dossier.id, lang]);

  // After Stage-2 / when turns land: soft-prefetch Card B premix (does not toggle busy UI).
  useEffect(() => {
    if (disabled) return;
    if (!roundtableTurns.some(t => t.text.trim())) return;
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
        roundtablePremixRef.current = {
          audioBase64: mix.audioBase64,
          mimeType: mix.mimeType || 'audio/mpeg',
          timings: (mix.speechTimings || []).map((t: MixTiming) => ({
            ...t,
            lineId: t.lineId,
          })),
          detail: mix.detail || null,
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
  }, [disabled, dossier.id, lang, roundtableTurns]);

  useEffect(() => {
    if (!audioRef.current || !activeCard) return;
    try {
      audioRef.current.playbackRate = activeCard === 'bayan' ? bayanSpeed : rtSpeed;
    } catch {
      /* ignore */
    }
  }, [bayanSpeed, rtSpeed, activeCard]);

  const playMixBuffer = (
    card: PackCard,
    audioBase64: string,
    mimeType: string,
    timings: MixTiming[],
    seekSec = 0,
  ) => {
    // Claim ownership while the previous externalStop is still registered, then
    // tear down our local element (do not clear the callback before claim).
    claimPlayback();
    stopLocalElement();
    revokeUrl();
    timingsRef.current = timings;
    const bytes = Uint8Array.from(atob(audioBase64), c => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    urlRef.current = url;
    const audio = new Audio(url);
    audio.playbackRate = card === 'bayan' ? bayanSpeed : rtSpeed;
    audioRef.current = audio;
    activeCardRef.current = card;
    setActiveCard(card);
    setDownloadPayload({ card, audioBase64, mimeType: mimeType || 'audio/mpeg' });

    const onTime = () => {
      const t = audio.currentTime;
      const hits = timingsRef.current;
      let clipIdx = 0;
      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i]!;
        if (t >= hit.offsetSec) clipIdx = i;
      }
      const hit = hits[clipIdx];
      if (!hit) return;
      if (card === 'bayan') {
        setActiveTurn(clipIdx);
        const role = (hit.role || 'narrator') as BayanVoiceRole;
        const movement = (hit.movementId || 'opening') as BayanMovementId;
        setChapterLabel(bayanMovementHeading(movement, lang));
        setSpeakerLabel(bayanSpeakerBadge(role, lang));
      } else {
        const turnIdx = turnIndexForLineId(hit.lineId, roundtableTurns);
        setActiveTurn(turnIdx);
        const turn = roundtableTurns[turnIdx];
        setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Opening');
        setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
      }
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', () => {
      setPlaying(false);
      setActiveTurn(-1);
    });
    const bindMixExclusive = () => {
      claimPlayback(audio);
      bindExternalStop(() => {
        audio.pause();
        setPlaying(false);
      });
    };
    bindMixExclusive();
    const start = () => {
      if (seekSec > 0) {
        try {
          audio.currentTime = seekSec;
        } catch {
          /* ignore */
        }
      }
      void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    };
    if (audio.readyState >= 2) start();
    else audio.addEventListener('canplay', start, { once: true });
  };

  const resumeMixExclusive = (audio: HTMLAudioElement) => {
    claimPlayback(audio);
    bindExternalStop(() => {
      audio.pause();
      setPlaying(false);
    });
    void audio.play().then(() => setPlaying(true)).catch(() => undefined);
  };

  const requestMix = async (
    card: PackCard,
    seekTurnIndex = 0,
    opts?: { chapterSeek?: boolean },
  ) => {
    if (disabled) return;

    // Chapter pills must seek even when the mix is already loaded / playing.
    if (
      opts?.chapterSeek
      && card === 'roundtable'
      && activeCard === 'roundtable'
      && audioRef.current
      && timingsRef.current.length
    ) {
      const seekSec = offsetForTurn(timingsRef.current, roundtableTurns, seekTurnIndex);
      try {
        audioRef.current.currentTime = seekSec;
      } catch {
        /* ignore */
      }
      resumeMixExclusive(audioRef.current);
      setActiveTurn(seekTurnIndex);
      const turn = roundtableTurns[seekTurnIndex];
      setChapterLabel(turn?.chapter || chapterPills[0]?.label || 'Opening');
      setSpeakerLabel(turn?.speaker || 'Brother Feroz (Host)');
      return;
    }

    // Allow pause/resume of the loaded card while the other card is still mixing.
    if (!opts?.chapterSeek && playing && activeCard === card && audioRef.current) {
      audioRef.current.pause();
      setPlaying(false);
      return;
    }
    if (!opts?.chapterSeek && !playing && activeCard === card && audioRef.current) {
      resumeMixExclusive(audioRef.current);
      return;
    }

    // Block starting a new mix while any mix request is in flight.
    if (busyCard) return;

    // Card B: play continuous premix immediately when Stage-2 prefetch already landed.
    if (card === 'roundtable' && roundtablePremixRef.current) {
      const cached = roundtablePremixRef.current;
      setDetail(cached.detail);
      const seekSec =
        opts?.chapterSeek || seekTurnIndex > 0
          ? offsetForTurn(cached.timings, roundtableTurns, seekTurnIndex)
          : 0;
      playMixBuffer(
        'roundtable',
        cached.audioBase64,
        cached.mimeType,
        cached.timings,
        seekSec,
      );
      return;
    }

    const gen = ++requestGenRef.current;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setBusyCard(card);
    setDetail(
      card === 'bayan'
        ? lang === 'ta'
          ? 'தியான பயான் கலக்கப்படுகிறது…'
          : lang === 'si'
            ? 'භාවනා බයාන් මිශ්‍ර වෙමින්…'
            : 'Mixing meditative Bayan…'
        : lang === 'ta'
          ? '7-முகவர் வட்டமேசை கலக்கப்படுகிறது…'
          : lang === 'si'
            ? 'නියෝජිත 7 වටමේසය මිශ්‍ර වෙමින්…'
            : 'Mixing live 7-Agent roundtable…',
    );

    try {
      const endpoint =
        card === 'bayan'
          ? '/api/research/seven-agents/bayan-mix'
          : '/api/research/seven-agents/studio-mix';
      const body =
        card === 'bayan'
          ? {
              lang,
              dossierId: dossier.id,
              islamicBayan: dossier.islamicBayan,
              verdictHeadline: dossier.verdictHeadline,
              executiveSummary: dossier.executiveSummary,
            }
          : {
              lang,
              dossierId: dossier.id,
              turns: roundtableTurns,
            };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: abort.signal,
        body: JSON.stringify(body),
      });
      if (gen !== requestGenRef.current) return;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let reason = errText.slice(0, 220) || `HTTP ${res.status}`;
        try {
          const errJson = JSON.parse(errText) as {
            error?: string;
            mix?: { failCode?: string; detail?: string };
          };
          reason =
            [errJson.error, errJson.mix?.failCode, errJson.mix?.detail, `HTTP ${res.status}`]
              .filter(Boolean)
              .join(' · ') || reason;
        } catch {
          /* plain-text error body */
        }
        console.error(`[studio-pack] ${card} mix HTTP ${res.status}:`, reason);
        throw new Error(reason);
      }
      const json = await res.json();
      const mix = json.mix;
      if (!mix?.ok || !mix.audioBase64) {
        const reason =
          [mix?.failCode, mix?.detail].filter(Boolean).join(' · ')
          || 'Studio mix returned no audio (missing failCode/detail)';
        console.error(`[studio-pack] ${card} mix empty:`, reason);
        throw new Error(reason);
      }
      const timings: MixTiming[] =
        card === 'bayan'
          ? (mix.speechTimings || []).map((t: MixTiming) => t)
          : (mix.speechTimings || []).map((t: MixTiming) => ({
              ...t,
              lineId: t.lineId,
            }));
      if (card === 'roundtable') {
        roundtablePremixRef.current = {
          audioBase64: mix.audioBase64,
          mimeType: mix.mimeType || 'audio/mpeg',
          timings,
          detail: mix.detail || null,
        };
      }
      setDetail(mix.detail || null);
      const seekSec =
        card === 'roundtable' && (opts?.chapterSeek || seekTurnIndex > 0)
          ? offsetForTurn(timings, roundtableTurns, seekTurnIndex)
          : 0;
      playMixBuffer(card, mix.audioBase64, mix.mimeType || 'audio/mpeg', timings, seekSec);
    } catch (err) {
      if (abort.signal.aborted || gen !== requestGenRef.current) return;
      setDetail(err instanceof Error ? err.message.slice(0, 160) : 'Studio mix failed');
      stopPlayback();
    } finally {
      if (gen === requestGenRef.current) setBusyCard(null);
    }
  };

  const bayanReady =
    islamicBayanSectionsComplete(dossier.islamicBayan)
    || Boolean(dossier.executiveSummary?.trim());
  const roundtableReady = roundtableTurns.some(t => t.text.trim());

  const cardShell =
    'rounded-2xl border px-3.5 py-3 shadow-xs sm:px-4 sm:py-3.5';
  const label =
    lang === 'ta' ? 'ta' : lang === 'si' ? 'si' : 'en';

  return (
    <section
      data-testid="unified-studio-pack"
      className={`${profileFontClass(lang)} space-y-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          style={{ color: '#B45309' }}
          className="text-[11px] font-extrabold uppercase tracking-widest"
        >
          {label === 'ta'
            ? 'ஸ்டுடியோ பேக் · இரண்டு அட்டைகள்'
            : label === 'si'
              ? 'ස්ටුඩියෝ පැකේජය · කාඩ් දෙක'
              : 'Studio Pack · Two Cards'}
        </p>
        {detail && (
          <p className="text-[11px] text-stone-500" data-testid="studio-pack-status">
            {busyCard ? detail : detail}
          </p>
        )}
      </div>

      {/* Card B first — Live Acoustic Stage orbs, then Roundtable controls under them */}
      <article
        data-testid="studio-pack-card-roundtable"
        style={{
          backgroundColor: '#0B3B2E',
          borderColor: '#14532D',
          color: '#F9E7B9',
        }}
        className={cardShell}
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
                <SevenAgentLiveStudioStage
                  lang={lang}
                  turns={roundtableTurns}
                  studioCues={studioCues}
                  activeTurnIndex={activeCard === 'roundtable' ? activeTurn : -1}
                  playing={activeCard === 'roundtable' && playing}
                />
              </div>
            )}

            <div className="mt-2 flex flex-wrap gap-1" data-testid="roundtable-chapter-pills">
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
                {activeCard === 'roundtable'
                  ? speakerLabel || 'Brother Feroz (Host)'
                  : '7-Agent + Host'}
              </span>
              <button
                type="button"
                data-testid="roundtable-studio-play-btn"
                aria-label={
                  activeCard === 'roundtable' && playing ? 'Pause roundtable' : 'Play roundtable'
                }
                disabled={disabled || !roundtableReady || busyCard === 'roundtable'}
                onClick={() => void requestMix('roundtable')}
                className="inline-flex min-h-9 min-w-9 items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-100 px-3 py-1.5 text-[11px] font-bold text-emerald-950 disabled:opacity-50"
              >
                {busyCard === 'roundtable' ? (
                  <AudioLoadingSpinner size={14} className="text-emerald-800" />
                ) : activeCard === 'roundtable' && playing ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                )}
                {activeCard === 'roundtable' && playing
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
                disabled={!downloadPayload || downloadPayload.card !== 'roundtable'}
                onClick={() => {
                  if (!downloadPayload || downloadPayload.card !== 'roundtable') return;
                  downloadBase64Audio(
                    downloadPayload.audioBase64,
                    downloadPayload.mimeType,
                    `classic-roundtable-${dossier.id || 'episode'}.mp3`,
                  );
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

      {/* Card A after Roundtable — Meditative Bayan (Agent 07) */}
      <article
        data-testid="studio-pack-card-bayan"
        style={{
          backgroundColor: '#FFFDF8',
          borderColor: '#D6C8A9',
          borderLeftWidth: '4px',
          borderLeftColor: '#073C30',
        }}
        className={cardShell}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
              <Sparkles className="h-3 w-3" aria-hidden />
              {label === 'ta'
                ? 'அட்டை A · தியான பயான்'
                : label === 'si'
                  ? 'කාඩ් A · භාවනා බයාන්'
                  : 'Card A · Meditative Bayan'}
            </p>
            <h4 style={{ color: '#073C30' }} className="mt-0.5 text-sm font-extrabold">
              {label === 'ta'
                ? 'இரட்டை குரல் பயான்'
                : label === 'si'
                  ? 'ද්විත්ව හඬ බයාන්'
                  : 'Dual-voice Bayan'}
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
              data-testid="bayan-studio-bar"
              className="mt-2.5 flex flex-wrap items-center gap-1.5"
            >
              <span
                data-testid="bayan-chapter-indicator"
                className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900"
              >
                {activeCard === 'bayan'
                  ? chapterLabel
                    || (bayanSegments[0]?.chapterLabel ?? bayanMovementHeading('opening', lang))
                  : (bayanSegments[0]?.chapterLabel ?? bayanMovementHeading('opening', lang))}
              </span>
              <span
                data-testid="bayan-speaker-badge"
                className="rounded-md border border-stone-200 bg-white px-2 py-1 text-[10px] font-bold text-stone-700"
              >
                <Mic className="mr-1 inline h-3 w-3" aria-hidden />
                {activeCard === 'bayan'
                  ? speakerLabel || bayanSpeakerBadge('narrator', lang)
                  : bayanSpeakerBadge('narrator', lang)}
              </span>
              <button
                type="button"
                data-testid="bayan-studio-play-btn"
                aria-label={
                  activeCard === 'bayan' && playing ? 'Pause bayan' : 'Play bayan'
                }
                disabled={disabled || !bayanReady || busyCard === 'bayan'}
                onClick={() => void requestMix('bayan')}
                style={{
                  backgroundColor:
                    activeCard === 'bayan' && playing ? '#FEF3C7' : '#073C30',
                  color: activeCard === 'bayan' && playing ? '#78350F' : '#F9E7B9',
                }}
                className="inline-flex min-h-9 min-w-9 items-center gap-1.5 rounded-lg border border-[#073C30] px-3 py-1.5 text-[11px] font-bold disabled:opacity-50"
              >
                {busyCard === 'bayan' ? (
                  <AudioLoadingSpinner size={14} className="text-[#B45309]" />
                ) : activeCard === 'bayan' && playing ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                )}
                {activeCard === 'bayan' && playing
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
                disabled={!downloadPayload || downloadPayload.card !== 'bayan'}
                onClick={() => {
                  if (!downloadPayload || downloadPayload.card !== 'bayan') return;
                  downloadBase64Audio(
                    downloadPayload.audioBase64,
                    downloadPayload.mimeType,
                    `meditative-bayan-${dossier.id || 'episode'}.mp3`,
                  );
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

    </section>
  );
}
