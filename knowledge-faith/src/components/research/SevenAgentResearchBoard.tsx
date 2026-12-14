import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Headphones,
  Layers,
  Mic,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Scale,
  ScrollText,
  Share2,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
} from 'lucide-react';
import { SharePosterModal, type SharePosterPayload } from '../../client/components/SharePosterModal.tsx';
import { trackEvent } from '../../client/lib/analytics.ts';
import {
  bindExternalStop,
  claimPlayback,
  setAudioPlaybackRate,
} from '../../lib/audio.ts';
import {
  sharedLineTts,
  splitTextIntoSpeechLines,
  useLineByLineTts,
} from '../../lib/lineByLineTts.ts';
import { useApp, useStored } from '../../lib/store.tsx';
import { profileFontClass, wallFontClass } from '../../lib/typography.ts';
import { publishFaithWallPost } from '../../lib/verseShare.ts';
import { AudioLoadingSpinner, loadingAudioLabel } from '../AudioLoadingSpinner.tsx';
import {
  comparativeHadithVoiceProfileForSpeaker,
} from '../../shared/geminiVoices.ts';
import {
  HADITH_PLAYBACK_SPEEDS,
  HADITH_VOICE_PROFILES,
  resolveHadithVoiceProfile,
  type HadithPlaybackSpeed,
  type HadithVoiceProfileId,
} from '../../shared/hadithVoices.ts';
import {
  ComparativeLiveStudioStage,
} from './ComparativeLiveStudioStage.tsx';
import {
  stopLeftoverBayanPlayback,
  UnifiedStudioPack,
} from './UnifiedStudioPack.tsx';
import type { ComparativeStudioCue } from '../../shared/research/comparative.ts';
import {
  actIdForRoundtableChapter,
  agentReportBody,
  bayanNarrationText,
  formatAgentEvidenceLabel,
  formatDossierEvidenceLabel,
  hikmahProofPillars,
  isSourcesOnlyOrUnavailable,
  namedReferenceStatusLabel,
  partConclusionStatusLabel,
  partConclusionsHeading,
  pillarsOfProofHeading,
  reportOriginLabel,
  stampRoundtableChapters,
  visibleSpecialistAgents,
  type SevenAgentBroadcastActId,
  type SevenAgentResearchDossier,
  type SpecialistAgentFinding,
} from '../../shared/sevenAgentTypes.ts';
import { cleanSpeakableBayanText } from '../../shared/research/bayanAudio.ts';
import {
  COMPARATIVE_ROLE_STAGES,
  type ComparativeRoleStatus,
} from '../../shared/research/comparative.ts';
import { LANGUAGE_NAMES, type Lang } from '../../shared/sources.ts';

function agentVisualSpec(agentId: SpecialistAgentFinding['agentId']) {
  switch (agentId) {
    case 'quran_tafsir':
      return {
        Icon: BookOpen,
        accentHex: '#B45309',
        badgeBg: '#FEF3C7',
        badgeText: '#78350F',
        badgeBorder: '#F59E0B',
        iconBg: '#78350F',
        iconText: '#FDE68A',
      };
    case 'hadith_sunnah':
      return {
        Icon: ScrollText,
        accentHex: '#0F5132',
        badgeBg: '#D1FAE5',
        badgeText: '#064E3B',
        badgeBorder: '#10B981',
        iconBg: '#073C30',
        iconText: '#F9E7B9',
      };
    case 'isnad_rijal':
      return {
        Icon: ShieldCheck,
        accentHex: '#1E3A8A',
        badgeBg: '#DBEAFE',
        badgeText: '#1E3A8A',
        badgeBorder: '#60A5FA',
        iconBg: '#1E3A8A',
        iconText: '#EFF6FF',
      };
    case 'fiqh_consensus':
      return {
        Icon: Scale,
        accentHex: '#92400E',
        badgeBg: '#FFEDD5',
        badgeText: '#7C2D12',
        badgeBorder: '#F97316',
        iconBg: '#7C2D12',
        iconText: '#FFEDD5',
      };
    case 'linguistic_maqasid':
      return {
        Icon: Layers,
        accentHex: '#3F6212',
        badgeBg: '#ECFCCB',
        badgeText: '#365314',
        badgeBorder: '#84CC16',
        iconBg: '#365314',
        iconText: '#ECFCCB',
      };
    case 'modern_science':
      return {
        Icon: FlaskConical,
        accentHex: '#0F766E',
        badgeBg: '#CCFBF1',
        badgeText: '#134E4A',
        badgeBorder: '#14B8A6',
        iconBg: '#115E59',
        iconText: '#CCFBF1',
      };
    case 'executive_synthesis':
      return {
        Icon: Award,
        accentHex: '#073C30',
        badgeBg: '#FEF3C7',
        badgeText: '#78350F',
        badgeBorder: '#D4AF37',
        iconBg: '#073C30',
        iconText: '#D4AF37',
      };
  }
}

const PILLAR_ACCENTS = [
  {
    stripeHex: '#C89D54',
    badgeBg: '#78350F',
    badgeText: '#FEF3C7',
    domainColor: '#78350F',
    boxBg: '#FFFBEB',
    boxBorder: '#F59E0B',
    boxTitle: '#92400E',
    boxText: '#451A03',
  },
  {
    stripeHex: '#0F5132',
    badgeBg: '#064E3B',
    badgeText: '#ECFDF5',
    domainColor: '#064E3B',
    boxBg: '#ECFDF5',
    boxBorder: '#10B981',
    boxTitle: '#065F46',
    boxText: '#064E3B',
  },
  {
    stripeHex: '#1E4E5F',
    badgeBg: '#1E3A8A',
    badgeText: '#EFF6FF',
    domainColor: '#1E3A8A',
    boxBg: '#F0F9FF',
    boxBorder: '#38BDF8',
    boxTitle: '#075985',
    boxText: '#0C4A6E',
  },
] as const;

const PROOF_PILLAR_STYLES = [
  { stripe: '#C89D54', badge: '#78350F', text: '#FEF3C7' },
  { stripe: '#0F5132', badge: '#064E3B', text: '#ECFDF5' },
  { stripe: '#1E4E5F', badge: '#1E3A8A', text: '#EFF6FF' },
  { stripe: '#115E59', badge: '#134E4A', text: '#CCFBF1' },
] as const;

function ComparativeSevenRoleBoard({
  lang,
  roles,
  pipelineStatuses,
  scriptText,
  question,
  verificationNote,
  asyncStage,
  dossier,
  spokenLines,
  studioCues = [],
  personalPlaybackUnlocked,
  runId,
  evidence = [],
}: {
  lang: Lang;
  roles: ComparativeRoleStatus[];
  pipelineStatuses?: {
    research: string;
    scriptCheck: string;
    audio: string;
    humanReview: string;
  } | null;
  scriptText?: string | null;
  question?: string;
  verificationNote?: string | null;
  asyncStage?: string | null;
  dossier?: {
    executiveVerdict: string;
    sections: Array<{
      tradition: string;
      title: string;
      fullQuotes: string[];
      linguisticNotes: string;
      theologicalDistinctions: string;
      evidenceIds: string[];
    }>;
    islamicSynthesis: string;
    markdown: string;
  } | null;
  spokenLines?: Array<{
    id: string;
    speaker: string;
    text: string;
    claimIds: string[];
    evidenceIds?: string[];
    actId?: string;
  }> | null;
  studioCues?: ComparativeStudioCue[];
  personalPlaybackUnlocked?: boolean;
  runId?: string | null;
  evidence?: Array<{
    id: string;
    tradition: string;
    work: string;
    locator: string;
    permittedExcerpt: string;
    originalText?: string | null;
    translationText?: string | null;
    canonicalUrl?: string | null;
    fullTextStorageAllowed?: boolean;
    narrationReuseAllowed?: boolean;
  }>;
}) {
  const { t, saved, toggleDossier, isDossierSaved } = useApp();
  const roleById = new Map(roles.map(role => [role.id, role]));
  const [voiceProfile, setVoiceProfile] = useStored<HadithVoiceProfileId>(
    'comparative-studio-voice',
    'tariq',
  );
  const [speed, setSpeed] = useStored<HadithPlaybackSpeed>('comparative-studio-speed', 1);
  const sessionPrefix = `comparative:${runId ?? 'draft'}:`;
  const studioSessionId = `${sessionPrefix}roundtable`;
  const lineTts = useLineByLineTts(sessionPrefix);
  const profile = resolveHadithVoiceProfile(voiceProfile);
  const mixAudioRef = useRef<HTMLAudioElement | null>(null);
  const mixUrlRef = useRef<string | null>(null);
  const [mixPlaying, setMixPlaying] = useState(false);
  const [mixBusy, setMixBusy] = useState(false);
  const [mixActiveTurn, setMixActiveTurn] = useState(-1);
  const [mixDetail, setMixDetail] = useState<string | null>(null);

  const turns = (spokenLines?.length
    ? spokenLines
    : (scriptText ?? '')
        .split('\n')
        .map((row, index) => {
          const m = row.match(/^([^:]+):\s*(.*)$/);
          if (!m) return null;
          return {
            id: `line:parsed:${index}`,
            speaker: m[1]!.trim(),
            text: m[2]!.trim(),
            claimIds: [] as string[],
            evidenceIds: [] as string[],
          };
        })
        .filter(Boolean)) as Array<{
    id: string;
    speaker: string;
    text: string;
    claimIds: string[];
    evidenceIds?: string[];
    actId?: string;
  }>;

  const visibleTurns = turns
    .map((turn, index) => ({ turn, index }))
    .filter(({ turn }) => Boolean(turn.text?.trim()));

  useEffect(() => {
    return () => {
      if (mixAudioRef.current) {
        mixAudioRef.current.pause();
        mixAudioRef.current = null;
      }
      if (mixUrlRef.current) {
        URL.revokeObjectURL(mixUrlRef.current);
        mixUrlRef.current = null;
      }
    };
  }, []);

  const playLineByLineFallback = (startTurnIdx: number) => {
    const lines = visibleTurns.map(({ turn }) => turn.text);
    // Legacy comparative episodes may still say "Brother Feroz (Host)".
    const speakers = visibleTurns.map(({ turn }) =>
      /^brother feroz \(host\)$/i.test(turn.speaker.trim())
        ? 'Brother Feroz (Comparative Host)'
        : turn.speaker,
    );
    if (!lines.length || !lines.some(t => t.trim())) return;
    setAudioPlaybackRate(speed);
    void lineTts.start({
      sessionId: studioSessionId,
      lines,
      lineSpeakers: speakers,
      startIndex: startTurnIdx,
      lang,
      voiceProfile: profile.id,
      speed,
    });
  };

  const stopMixPlayback = () => {
    if (mixAudioRef.current) {
      mixAudioRef.current.pause();
      mixAudioRef.current = null;
    }
    setMixPlaying(false);
    setMixActiveTurn(-1);
  };

  const startMixFromBase64 = (audioBase64: string, mimeType: string) => {
    stopMixPlayback();
    lineTts.stop();
    const bytes = Uint8Array.from(atob(audioBase64), c => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
    if (mixUrlRef.current) URL.revokeObjectURL(mixUrlRef.current);
    const url = URL.createObjectURL(blob);
    mixUrlRef.current = url;
    const audio = new Audio(url);
    audio.playbackRate = speed;
    mixAudioRef.current = audio;
    const n = Math.max(1, visibleTurns.length);
    audio.ontimeupdate = () => {
      if (!audio.duration || !Number.isFinite(audio.duration)) return;
      const idx = Math.min(n - 1, Math.floor((audio.currentTime / audio.duration) * n));
      setMixActiveTurn(idx);
    };
    audio.onended = () => {
      setMixPlaying(false);
      setMixActiveTurn(-1);
    };
    audio.onpause = () => setMixPlaying(false);
    audio.onplay = () => setMixPlaying(true);
    void audio.play().then(() => setMixPlaying(true)).catch(() => {
      setMixPlaying(false);
      playLineByLineFallback(0);
    });
  };

  const handlePlayStudio = (
    startTurnIdx = 0,
    source: 'main' | 'transcript' = 'main',
  ) => {
    // Role 7 gate — never speak until personal playback is unlocked.
    if (!personalPlaybackUnlocked) return;
    const lines = visibleTurns.map(({ turn }) => turn.text);
    if (!lines.length || !lines.some(t => t.trim())) return;

    // Prefer mastered studio-mix (voices + foley + ambient bed) for the main Play control.
    if (source === 'main' && runId) {
      if (mixPlaying && mixAudioRef.current) {
        mixAudioRef.current.pause();
        setMixPlaying(false);
        return;
      }
      if (mixAudioRef.current && !mixPlaying) {
        void mixAudioRef.current.play().then(() => setMixPlaying(true)).catch(() => playLineByLineFallback(0));
        return;
      }
      if (mixBusy) return;
      setMixBusy(true);
      setMixDetail('Mixing multi-voice + atmosphere…');
      void (async () => {
        try {
          const res = await fetch(
            `/api/research/comparative/jobs/${encodeURIComponent(runId)}/studio-mix`,
            {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
            },
          );
          const body = await res.json().catch(() => ({}));
          if (!res.ok || !body?.mix?.audioBase64) {
            const reason = [
              body?.error,
              body?.mix?.failCode,
              body?.mix?.detail,
              !res.ok ? `HTTP ${res.status}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            const detail =
              reason
              || 'Studio mix failed — no failCode/detail returned from /studio-mix';
            console.error('[comparative-studio-mix] fallback to voice-only:', detail);
            setMixDetail(`${detail} — falling back to voice-only playback`);
            playLineByLineFallback(0);
            return;
          }
          setMixDetail(
            typeof body.mix.detail === 'string'
              ? body.mix.detail
              : `Mixed with ${Array.isArray(body.mix.cuesUsed) ? body.mix.cuesUsed.length : 0} atmosphere cue(s)`,
          );
          startMixFromBase64(String(body.mix.audioBase64), String(body.mix.mimeType || 'audio/mpeg'));
        } catch (err) {
          setMixDetail(err instanceof Error ? err.message : 'Studio mix failed');
          playLineByLineFallback(0);
        } finally {
          setMixBusy(false);
        }
      })();
      return;
    }

    // Transcript seek / no runId: line-by-line TTS (keeps turn highlighting).
    stopMixPlayback();
    if (source === 'main' && lineTts.sessionId === studioSessionId && lineTts.status === 'playing') {
      lineTts.pause();
      return;
    }
    if (source === 'main' && lineTts.sessionId === studioSessionId && lineTts.status === 'paused') {
      void lineTts.jumpToSource(Math.max(0, lineTts.currentSourceIndex));
      return;
    }
    if (
      source === 'transcript'
      && lineTts.sessionId === studioSessionId
      && lineTts.status !== 'idle'
    ) {
      void lineTts.jumpToSource(startTurnIdx);
      return;
    }
    playLineByLineFallback(startTurnIdx);
  };

  const archivePayload: SevenAgentResearchDossier = {
    id: runId || `comparative-${Date.now()}`,
    question: question || 'Comparative research',
    lang,
    verdictHeadline: dossier?.executiveVerdict?.slice(0, 180) || 'Comparative scholarly dossier',
    verdictClassification: personalPlaybackUnlocked
      ? 'Comparative scholarly dossier · Role 7 verified · verify before use'
      : 'Comparative scholarly dossier · Role 7 locked · verify before use',
    // Persist the full dossier markdown so archive reopen still has quotes/distinctions.
    executiveSummary:
      dossier?.markdown?.trim()
      || [dossier?.executiveVerdict, dossier?.islamicSynthesis, scriptText].filter(Boolean).join('\n\n'),
    confidenceScore: null,
    status: 'live_synthesis',
    reportOrigin: 'live_synthesis',
    createdAt: new Date().toISOString(),
    // Only Islam sections map onto Islamic specialist agentIds. Other traditions
    // stay in scienceForesight.empiricalPillars + executiveSummary so reopen does
    // not mislabel Christianity as quran_tafsir in hikmahProofPillars.
    agents: (dossier?.sections ?? [])
      .filter(section => section.tradition === 'islam')
      .map((section, index) => ({
        agentId: (index === 0 ? 'quran_tafsir' : 'hadith_sunnah') as
          | 'quran_tafsir'
          | 'hadith_sunnah',
        agentNumber: index + 1,
        personaName: section.title,
        title: section.title,
        roleBadge: 'Comparative desk',
        summary: [
          ...section.fullQuotes,
          section.linguisticNotes,
          section.theologicalDistinctions,
        ].filter(Boolean).join('\n\n'),
        keyPoints: section.fullQuotes.slice(0, 4),
        arabicQuote: undefined,
        citations: section.evidenceIds,
        verdictBadge: section.tradition,
        confidenceScore: '—',
      })),
    retrievedPassages: evidence.map(item => ({
      id: item.id,
      locator: `${item.work} ${item.locator}`.trim(),
      text: item.permittedExcerpt,
      // Never persist original/full text when the source forbids full-text storage.
      arabic: item.fullTextStorageAllowed === false ? null : (item.originalText ?? null),
      provider: item.tradition,
      collection: item.work,
      canonicalUrl: item.canonicalUrl ?? null,
    })),
    // Stamp chapters/actIds from dialogue order — never force tradition_seat when actId is missing.
    roundtableTurns: stampRoundtableChapters(
      visibleTurns.map(({ turn }) => {
        const rawAct = turn.actId;
        const actId: SevenAgentBroadcastActId | undefined =
          rawAct === 'opening_scene'
          || rawAct === 'tradition_seat'
          || rawAct === 'islamic_seat'
          || rawAct === 'common_seat'
          || rawAct === 'closing'
            ? rawAct
            : undefined;
        return {
          speaker: turn.speaker,
          // Avoid duplicate "Islamic Scholar Desk / Islamic Scholar Desk" headers on reopen.
          role: actId
            ? String(actId).replace(/_/g, ' ')
            : comparativeHadithVoiceProfileForSpeaker(turn.speaker),
          voiceProfile: comparativeHadithVoiceProfileForSpeaker(turn.speaker),
          text: turn.text,
          ...(actId ? { actId } : {}),
        };
      }),
    ),
    // Keep archive script for reopen/TTS — not rendered as a second visible transcript block.
    roundtableScriptText: scriptText || visibleTurns.map(({ turn }) => `${turn.speaker}: ${turn.text}`).join('\n'),
    scienceForesight: {
      badge: 'Comparative',
      headline: 'Comparative studio',
      summary: [
        dossier?.executiveVerdict || '',
        verificationNote ? `Role 7: ${verificationNote}` : null,
        asyncStage ? `Stage: ${asyncStage}` : null,
        runId ? `runId: ${runId}` : null,
      ].filter(Boolean).join(' · '),
      empiricalPillars: (dossier?.sections ?? []).map(section => ({
        domain: section.title,
        finding: section.theologicalDistinctions,
        oneStepAheadNote: section.linguisticNotes,
      })),
      methodologicalNote:
        'Grounded in opened primary sources only. Comparative board reopen uses archived dossier + passages + Role 7 note.',
    },
  };

  const savedAlready = isDossierSaved(archivePayload.id) || isDossierSaved(archivePayload.question);

  return (
    <div
      data-testid="seven-agent-research-board"
      data-research-mode="comparative"
      data-async-stage={asyncStage ?? undefined}
      className={`${profileFontClass(lang)} space-y-6`}
    >
      {/* (1) Live 7-Role Status & Verification Bar */}
      <section
        data-testid="comparative-live-status-bar"
        className="space-y-3 rounded-3xl border border-gold/55 bg-parchment p-5 text-ink shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className={`${wallFontClass(lang)} text-xl font-bold text-pine`}>
              Live 7-Role Status & Verification
            </h2>
            {question && (
              <p className="mt-1 text-[13px] italic text-muted sm:text-[14px]">“{question}”</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {asyncStage && (
              <span
                data-testid="board-async-stage"
                className="rounded-full border border-pine/40 bg-sand px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-pine"
              >
                {asyncStage === 'planning' || asyncStage === 'retrieving_sources'
                  ? 'Retrieving Primary Texts'
                  : asyncStage === 'synthesizing_dossier'
                    ? 'Composing Spoken Bayan & Roundtable'
                    : asyncStage === 'verifying_script'
                      ? 'Finalizing Verification'
                      : asyncStage.replace(/_/g, ' ')}
              </span>
            )}
            <span className="rounded-full border border-pine/40 bg-pine px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#F9E7B9]">
              {t.sevenRolesBadge}
            </span>
          </div>
        </div>
        {pipelineStatuses && (
          <div className="flex flex-wrap gap-1.5" data-testid="board-pipeline-status-pills">
            {(
              [
                { id: 'research', label: t.statusResearch, status: pipelineStatuses.research },
                { id: 'script', label: t.statusScriptCheck, status: pipelineStatuses.scriptCheck },
                { id: 'audio', label: t.statusAudio, status: pipelineStatuses.audio },
                {
                  id: 'human',
                  label:
                    pipelineStatuses.humanReview === 'not_recorded'
                      ? t.humanReviewNotRecorded
                      : t.statusHumanReview,
                  status: pipelineStatuses.humanReview,
                },
              ] as const
            ).map(pill => (
              <span
                key={pill.id}
                data-status-pill={pill.id}
                data-status={pill.status}
                className="rounded-full border border-stone-300 bg-stone-50 px-2.5 py-0.5 text-[11px] font-medium text-stone-700"
              >
                {pill.label}
              </span>
            ))}
          </div>
        )}
        {verificationNote && (
          <p className="text-[13px] text-muted" data-testid="comparative-board-verification-note">
            {verificationNote}
          </p>
        )}
        <p className="text-[11px] text-muted" data-testid="comparative-ai-notice">
          {t.aiPlayerNotice}
        </p>
        <div
          data-testid="comparative-role-matrix"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {COMPARATIVE_ROLE_STAGES.map(stage => {
            const live = roleById.get(stage.id);
            const status = live?.status ?? (live?.applicable === false ? 'not_needed' : 'pending');
            const notNeeded = status === 'not_needed' || live?.applicable === false;
            return (
              <article
                key={stage.id}
                data-role={stage.id}
                data-role-status={status}
                data-testid={`comparative-role-card-${stage.number}`}
                className={`rounded-2xl border p-3 ${
                  notNeeded
                    ? 'border-gold/25 bg-sand/70 opacity-80'
                    : status === 'completed'
                      ? 'border-pine/35 bg-sand'
                      : status === 'failed'
                        ? 'border-rose-200 bg-rose-50/50'
                        : status === 'running'
                          ? 'border-gold/55 bg-[#F9E7B9]/40'
                          : 'border-gold/40 bg-sand'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 lang={lang} className="truncate text-[13px] font-extrabold text-pine sm:text-[14px]">
                      {stage.label[lang] ?? stage.label.en}
                    </h3>
                    <p lang={lang} className="mt-0.5 line-clamp-2 text-[11px] text-muted">
                      {stage.role[lang] ?? stage.role.en}
                    </p>
                  </div>
                  {notNeeded ? (
                    <span
                      data-testid={`board-not-needed-${stage.id}`}
                      className="shrink-0 rounded-full border border-gold/35 bg-parchment px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted"
                    >
                      {t.notNeeded}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full border border-gold/35 bg-parchment px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-pine">
                      {status}
                    </span>
                  )}
                </div>
                {live?.detail && !notNeeded && (
                  <p className="mt-2 text-[11px] leading-relaxed text-muted">{live.detail}</p>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* (2) Executive Comparative Dossier */}
      {dossier && (dossier.executiveVerdict || dossier.sections?.length) && (
        <section
          data-testid="comparative-executive-dossier"
          className="space-y-4 rounded-3xl border border-gold/55 bg-parchment p-5 text-ink shadow-sm sm:p-7"
        >
          <h2 className={`${wallFontClass(lang)} text-xl font-bold text-pine`}>
            Executive Comparative Dossier
          </h2>
          <p className="text-[14px] leading-relaxed" data-testid="comparative-executive-verdict">
            {dossier.executiveVerdict}
          </p>
          <div className="space-y-4">
            {dossier.sections.map(section => (
              <article
                key={`${section.tradition}-${section.title}`}
                data-testid={`dossier-section-${section.tradition}`}
                className="rounded-2xl border border-gold/35 bg-sand p-4"
              >
                <h3 className="text-[14px] font-extrabold text-pine">{section.title}</h3>
                {section.fullQuotes.map(quote => (
                  <blockquote
                    key={quote.slice(0, 48)}
                    className="mt-2 border-l-2 border-pine/40 pl-3 text-[13px] leading-relaxed text-ink"
                  >
                    {quote}
                  </blockquote>
                ))}
                <p className="mt-2 text-[12px] text-muted">
                  <span className="font-semibold text-pine">Linguistic notes:</span> {section.linguisticNotes}
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  <span className="font-semibold text-pine">Theological distinctions:</span>{' '}
                  {section.theologicalDistinctions}
                </p>
              </article>
            ))}
          </div>
          {dossier.islamicSynthesis && (
            <div className="rounded-2xl border border-pine/30 bg-sand p-4" data-testid="comparative-islamic-synthesis">
              <h3 className="text-[14px] font-extrabold text-pine">Principled Islamic synthesis</h3>
              <p className="mt-2 text-[13px] leading-relaxed">{dossier.islamicSynthesis}</p>
            </div>
          )}
        </section>
      )}

      {/* (3) Studio Roundtable Player & Interactive Transcript */}
      <section
        id="comparative-studio-roundtable"
        data-testid="comparative-studio-roundtable"
        className="space-y-4 rounded-3xl border border-gold/55 bg-parchment p-5 text-ink shadow-sm sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`${wallFontClass(lang)} text-xl font-bold text-pine`}>
            Studio Roundtable Player & Interactive Transcript
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Voice profile"
              className="rounded-full border border-gold/40 bg-sand px-2 py-1 text-[11px]"
              value={profile.id}
              onChange={e => setVoiceProfile(e.target.value as HadithVoiceProfileId)}
            >
              {HADITH_VOICE_PROFILES.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Playback speed"
              className="rounded-full border border-gold/40 bg-sand px-2 py-1 text-[11px]"
              value={speed}
              onChange={e => setSpeed(Number(e.target.value) as HadithPlaybackSpeed)}
            >
              {HADITH_PLAYBACK_SPEEDS.map(item => (
                <option key={item} value={item}>
                  {item}×
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="save-comparative-archive"
            onClick={() => toggleDossier(archivePayload)}
            className="inline-flex items-center gap-1.5 rounded-full border border-gold/50 bg-sand px-3 py-1.5 text-[12px] font-bold text-pine"
          >
            {savedAlready ? (
              <BookmarkCheck className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <Bookmark className="h-3.5 w-3.5" aria-hidden />
            )}
            {savedAlready ? 'Saved to Archive' : 'Save to Archive'}
          </button>
          <span className="text-[11px] text-muted">{t.aiPlayerNotice}</span>
        </div>

        <ComparativeLiveStudioStage
          lang={lang}
          turns={visibleTurns.map(({ turn }) => turn)}
          evidence={evidence}
          studioCues={studioCues}
          activeTurnIndex={
            mixPlaying || mixActiveTurn >= 0
              ? Math.max(0, mixActiveTurn)
              : lineTts.sessionId === studioSessionId && lineTts.status !== 'idle'
                ? Math.max(0, lineTts.currentSourceIndex)
                : -1
          }
          playing={
            mixPlaying
            || (lineTts.sessionId === studioSessionId && lineTts.status === 'playing')
          }
          unlocked={Boolean(personalPlaybackUnlocked) && !mixBusy}
          onPlayToggle={() => handlePlayStudio(0, 'main')}
          onSeekTurn={index => handlePlayStudio(index, 'transcript')}
        />
        {(mixBusy || mixDetail) && (
          <p className="text-[11px] text-muted" data-testid="studio-mix-status">
            {mixBusy ? 'Mixing multi-voice + atmosphere…' : mixDetail}
          </p>
        )}

        {/* Script retained only as a non-visible test hook — never re-render the raw concat under the cards. */}
        {scriptText && personalPlaybackUnlocked && (
          <div
            data-testid="comparative-board-script"
            data-script-chars={String(scriptText.length)}
            className="hidden"
            aria-hidden="true"
          />
        )}
        <p className="text-[11px] text-muted">
          Archive entries: {(saved.dossiers ?? []).length} · museum live stage · multi-voice cast · language chip sets en/ta/si.
        </p>
      </section>
    </div>
  );
}

export function SevenAgentResearchBoard({
  dossier,
  lang,
  roundtableOpen = false,
  onToggleRoundtable,
  /** When true (e.g. Saved Library already expanded), show full 7-agent detail without a second Expand gate. */
  initialDetailExpanded = false,
  /** Reload live 7-agent synthesis when the board is sources_only / unavailable. */
  onRetrySynthesis,
  /** Optional Multi-Faith pipeline pills (research / script check / audio / human review). */
  pipelineStatuses,
  researchScope = 'islamic',
  archiveSessionId = null,
  initialBayanPayload = null,
  initialPodcastPayload = null,
  onArchiveSessionSaved,
  comparativeRoles,
  comparativeScript,
  comparativeQuestion,
  comparativeVerificationNote,
  comparativeAsyncStage,
  comparativeDossier,
  comparativeSpokenLines,
  comparativeStudioCues,
  comparativePlaybackUnlocked,
  comparativeRunId,
  comparativeEvidence,
}: {
  dossier: SevenAgentResearchDossier | null;
  lang: Lang;
  roundtableOpen?: boolean;
  onToggleRoundtable?: (open: boolean) => void;
  initialDetailExpanded?: boolean;
  onRetrySynthesis?: () => void;
  researchScope?: string;
  archiveSessionId?: string | null;
  initialBayanPayload?: import('../../shared/research/archiveSession.ts').ArchiveStudioPayload | null;
  initialPodcastPayload?: import('../../shared/research/archiveSession.ts').ArchiveStudioPayload | null;
  onArchiveSessionSaved?: (sessionId: string) => void;
  pipelineStatuses?: {
    research: string;
    scriptCheck: string;
    audio: string;
    humanReview: string;
  } | null;
  comparativeRoles?: ComparativeRoleStatus[] | null;
  comparativeScript?: string | null;
  comparativeQuestion?: string;
  comparativeVerificationNote?: string | null;
  comparativeAsyncStage?: string | null;
  comparativeDossier?: {
    executiveVerdict: string;
    sections: Array<{
      tradition: string;
      title: string;
      fullQuotes: string[];
      linguisticNotes: string;
      theologicalDistinctions: string;
      evidenceIds: string[];
    }>;
    islamicSynthesis: string;
    markdown: string;
  } | null;
  comparativeSpokenLines?: Array<{
    id: string;
    speaker: string;
    text: string;
    claimIds: string[];
    evidenceIds?: string[];
    actId?: string;
  }> | null;
  comparativeStudioCues?: ComparativeStudioCue[] | null;
  comparativePlaybackUnlocked?: boolean;
  comparativeRunId?: string | null;
  comparativeEvidence?: Array<{
    id: string;
    tradition: string;
    work: string;
    locator: string;
    permittedExcerpt: string;
    originalText?: string | null;
    translationText?: string | null;
    canonicalUrl?: string | null;
    fullTextStorageAllowed?: boolean;
    narrationReuseAllowed?: boolean;
  }> | null;
}) {
  if (!dossier && comparativeRoles?.length) {
    return (
      <ComparativeSevenRoleBoard
        lang={lang}
        roles={comparativeRoles}
        pipelineStatuses={pipelineStatuses}
        scriptText={comparativeScript}
        question={comparativeQuestion}
        verificationNote={comparativeVerificationNote}
        asyncStage={comparativeAsyncStage}
        dossier={comparativeDossier}
        spokenLines={comparativeSpokenLines}
        studioCues={comparativeStudioCues ?? []}
        personalPlaybackUnlocked={comparativePlaybackUnlocked}
        runId={comparativeRunId}
        evidence={comparativeEvidence ?? []}
      />
    );
  }
  if (!dossier) return null;

  return (
    <IslamicSevenAgentResearchBoard
      dossier={dossier}
      lang={lang}
      roundtableOpen={roundtableOpen}
      onToggleRoundtable={onToggleRoundtable}
      initialDetailExpanded={initialDetailExpanded}
      onRetrySynthesis={onRetrySynthesis}
      pipelineStatuses={pipelineStatuses}
      researchScope={researchScope}
      archiveSessionId={archiveSessionId}
      initialBayanPayload={initialBayanPayload}
      initialPodcastPayload={initialPodcastPayload}
      onArchiveSessionSaved={onArchiveSessionSaved}
    />
  );
}

function IslamicSevenAgentResearchBoard({
  dossier,
  lang,
  roundtableOpen = false,
  onToggleRoundtable,
  initialDetailExpanded = false,
  onRetrySynthesis,
  pipelineStatuses,
  researchScope = 'islamic',
  archiveSessionId = null,
  initialBayanPayload = null,
  initialPodcastPayload = null,
  onArchiveSessionSaved,
}: {
  dossier: SevenAgentResearchDossier;
  lang: Lang;
  roundtableOpen?: boolean;
  onToggleRoundtable?: (open: boolean) => void;
  initialDetailExpanded?: boolean;
  onRetrySynthesis?: () => void;
  researchScope?: string;
  archiveSessionId?: string | null;
  initialBayanPayload?: import('../../shared/research/archiveSession.ts').ArchiveStudioPayload | null;
  initialPodcastPayload?: import('../../shared/research/archiveSession.ts').ArchiveStudioPayload | null;
  onArchiveSessionSaved?: (sessionId: string) => void;
  pipelineStatuses?: {
    research: string;
    scriptCheck: string;
    audio: string;
    humanReview: string;
  } | null;
}) {
  const { isDossierSaved, toggleDossier, lang: uiLang, t } = useApp();
  const [linkedArchiveId, setLinkedArchiveId] = useState<string | null>(archiveSessionId);
  const bayanPayloadRef = useRef(initialBayanPayload);
  const podcastPayloadRef = useRef(initialPodcastPayload);
  useEffect(() => {
    setLinkedArchiveId(archiveSessionId);
  }, [archiveSessionId]);
  useEffect(() => {
    bayanPayloadRef.current = initialBayanPayload;
  }, [initialBayanPayload, dossier.id, archiveSessionId]);
  useEffect(() => {
    podcastPayloadRef.current = initialPodcastPayload;
  }, [initialPodcastPayload, dossier.id, archiveSessionId]);

  const persistHydratedArchive = async (opts?: {
    bayanPayload?: import('../../shared/research/archiveSession.ts').ArchiveStudioPayload | null;
    podcastPayload?: import('../../shared/research/archiveSession.ts').ArchiveStudioPayload | null;
    force?: boolean;
  }) => {
    const { saveArchiveSession } = await import('../../lib/archiveApi.ts');
    if (opts?.bayanPayload) bayanPayloadRef.current = opts.bayanPayload;
    if (opts?.podcastPayload) podcastPayloadRef.current = opts.podcastPayload;
    const shouldSave = opts?.force || Boolean(linkedArchiveId) || isDossierSaved(dossier.id);
    if (!shouldSave && !opts?.force) return;
    const saved = await saveArchiveSession({
      // Owner-scoped id is chosen server-side from userId + dossier.id when id omitted.
      id: linkedArchiveId || undefined,
      question: dossier.question,
      language: lang,
      researchScope,
      dossier,
      bayanPayload: bayanPayloadRef.current,
      podcastPayload: podcastPayloadRef.current,
      createdAt: dossier.createdAt,
    });
    if (saved?.id) {
      setLinkedArchiveId(saved.id);
      onArchiveSessionSaved?.(saved.id);
    }
  };
  const [internalRoundtableOpen, setInternalRoundtableOpen] = useState(roundtableOpen);
  // Progressive disclosure: Studio defaults to verdict; Saved Library can open detail immediately.
  const [detailExpanded, setDetailExpanded] = useState(
    Boolean(initialDetailExpanded || roundtableOpen),
  );
  /** Agents 01–07 accordion: open by default so 01–05 match Agent 06 dossier depth. */
  const [openSpecialistAgents, setOpenSpecialistAgents] = useState<Set<number>>(
    () => new Set([1, 2, 3, 4, 5, 6, 7]),
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [voiceProfile, setVoiceProfile] = useStored<HadithVoiceProfileId>(
    'kf-hadith-voice-profile',
    'tariq',
  );
  const [speed, setSpeed] = useStored<HadithPlaybackSpeed>('kf-hadith-voice-speed', 1);
  const [wallToast, setWallToast] = useState<string | null>(null);
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterOverride, setPosterOverride] = useState<SharePosterPayload | null>(null);
  const mixAudioRef = useRef<HTMLAudioElement | null>(null);
  const mixUrlRef = useRef<string | null>(null);
  const mixRequestGenRef = useRef(0);
  const mixAbortRef = useRef<AbortController | null>(null);
  /** True until the in-flight mix fetch settles (including after abort). */
  const mixInFlightRef = useRef(false);
  const mixTimingsRef = useRef<Array<{ lineId: string; offsetSec: number; durationSec: number }>>([]);
  /** Cancel in-flight stinger fetch / Audio when the user switches agents or sessions. */
  const agentStingerAbortRef = useRef<AbortController | null>(null);
  const agentStingerGenRef = useRef(0);
  const agentStingerAudioRef = useRef<HTMLAudioElement | null>(null);
  const [mixPlaying, setMixPlaying] = useState(false);
  const [mixBusy, setMixBusy] = useState(false);
  const [mixActiveTurn, setMixActiveTurn] = useState(-1);
  const [mixDetail, setMixDetail] = useState<string | null>(null);

  // Stage-7 can replace fallback turns on the same dossier id — drop stale mix audio.
  useEffect(() => {
    mixRequestGenRef.current += 1;
    mixAbortRef.current?.abort();
    mixAbortRef.current = null;
    if (mixAudioRef.current) {
      mixAudioRef.current.pause();
      mixAudioRef.current = null;
    }
    setMixPlaying(false);
    setMixActiveTurn(-1);
  }, [dossier.roundtableScriptText]);

  const closeMorePanel = (restoreFocus = false) => {
    setMoreOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => moreTriggerRef.current?.focus(), 0);
    }
  };

  useEffect(() => {
    setInternalRoundtableOpen(roundtableOpen);
    if (roundtableOpen) setDetailExpanded(true);
  }, [roundtableOpen]);

  useEffect(() => {
    return () => {
      mixRequestGenRef.current += 1;
      mixAbortRef.current?.abort();
      mixAbortRef.current = null;
      agentStingerGenRef.current += 1;
      agentStingerAbortRef.current?.abort();
      agentStingerAbortRef.current = null;
      if (agentStingerAudioRef.current) {
        try {
          agentStingerAudioRef.current.pause();
          agentStingerAudioRef.current.src = '';
        } catch {
          /* ignore */
        }
        agentStingerAudioRef.current = null;
      }
      bindExternalStop(null);
      if (mixAudioRef.current) {
        mixAudioRef.current.pause();
        mixAudioRef.current = null;
      }
      if (mixUrlRef.current) {
        URL.revokeObjectURL(mixUrlRef.current);
        mixUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (mixAudioRef.current) {
      try {
        mixAudioRef.current.playbackRate = speed;
      } catch {
        /* ignore */
      }
    }
  }, [speed]);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!moreMenuRef.current?.contains(event.target as Node)) closeMorePanel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMorePanel(true);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const isRoundtableVisible = onToggleRoundtable ? roundtableOpen : internalRoundtableOpen;
  const setRoundtableVisible = (next: boolean) => {
    const wasVisible = isRoundtableVisible;
    setInternalRoundtableOpen(next);
    onToggleRoundtable?.(next);
    if (next !== wasVisible) {
      trackEvent('transcript_toggled', {
        card: 'card_b_podcast',
        language: uiLang || lang,
        action: next ? 'show' : 'hide',
      });
    }
    if (next) {
      setDetailExpanded(true);
      window.setTimeout(() => {
        // Expand Card B (if minimized) then play — play-path expands before requestMix.
        const pathBtn = document.querySelector(
          '[data-testid="play-path-podcast-btn"]',
        ) as HTMLButtonElement | null;
        if (pathBtn) {
          pathBtn.click();
          return;
        }
        document
          .getElementById('studio-pack-card-roundtable')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const sessionPrefix = `7agent:${dossier.id}:`;
  const roundtableSessionId = `${sessionPrefix}roundtable`;
  const scienceSessionId = `${sessionPrefix}science`;
  const lineTts = useLineByLineTts(sessionPrefix);
  const profile = resolveHadithVoiceProfile(voiceProfile);
  // Chrome labels always follow the active UI language — never hardcode (English).
  const labelLang: Lang = uiLang || lang;
  const langLabel = LANGUAGE_NAMES[labelLang]?.native ?? 'English';
  const listenLabel = t.listen;
  const sourcesOnly = isSourcesOnlyOrUnavailable(dossier);
  const proofPillars = sourcesOnly ? [] : hikmahProofPillars(dossier.agents, lang);
  // Evidence-status labels replace unsupported confidence %. Never map legacy % → verified.
  const evidenceLabel = formatDossierEvidenceLabel(dossier, labelLang);
  const showEvidenceBadge = !sourcesOnly && evidenceLabel != null;
  const visibleAgents = visibleSpecialistAgents(
    dossier.agents,
    dossier.retrievedPassages,
  );
  const specialistAgents = visibleAgents.filter(agent => agent.agentId !== 'executive_synthesis');
  // Only show Bayan when the executive agent survives the findings filter (no sources_only placeholders).
  const bayanAgent =
    visibleAgents.find(agent => agent.agentId === 'executive_synthesis') ?? null;
  const roundtableTurns = stampRoundtableChapters(dossier.roundtableTurns);
  // Keep original TTS indices, but never render blank duplicate speaker headers
  // for empty text chunks (seen above populated Tamil Zainab turns).
  const visibleRoundtableTurns = roundtableTurns
    .map((turn, index) => ({ turn, index }))
    .filter(({ turn }) => Boolean(turn.text?.trim()));
  const roundtableChapters = (() => {
    const seen = new Set<string>();
    const chips: { title: string; index: number }[] = [];
    visibleRoundtableTurns.forEach(({ turn, index }) => {
      const title = turn.chapter || 'Episode';
      if (seen.has(title)) return;
      seen.add(title);
      chips.push({ title, index });
    });
    return chips;
  })();

  const playLines = (
    sessionId: string,
    lines: string[],
    lineSpeakers?: Array<string | null | undefined>,
  ) => {
    if (!lines.length) return;
    // lineTts uses stopAudio (not claimPlayback) — explicitly stop the mastered mix.
    invalidatePendingMix();
    stopMixPlayback();
    if (lineTts.sessionId === sessionId && lineTts.status === 'playing') {
      lineTts.pause();
      return;
    }
    if (lineTts.sessionId === sessionId && lineTts.status === 'paused') {
      void lineTts.jumpToLine(Math.max(0, lineTts.currentIndex));
      return;
    }
    setAudioPlaybackRate(speed);
    void lineTts.start({
      sessionId,
      lines,
      lineSpeakers,
      lang,
      voiceProfile: profile.id,
      speed,
    });
  };

  const handlePlayAgent = (agent: SpecialistAgentFinding) => {
    if (sourcesOnly) return;
    const sid = `${sessionPrefix}agent-${agent.agentNumber}`;
    const body = agentReportBody(agent);
    const lines = splitTextIntoSpeechLines(
      [
        agent.executiveHeadline || agent.verdictBadge || agent.title,
        body,
        ...agent.keyPoints,
      ]
        .filter(Boolean)
        .join('\n\n'),
    );
    // Track fresh starts only — pause / resume of the same agent session is silent.
    const resumingOrPausing =
      lineTts.sessionId === sid
      && (lineTts.status === 'playing' || lineTts.status === 'paused');
    if (!resumingOrPausing) {
      trackEvent('agent_voice_played', {
        agent_id: agent.agentId,
        language: labelLang,
      });
      // Switching agents must stop obsolete playback (prior agent LBL + stinger).
      agentStingerAbortRef.current?.abort();
      agentStingerGenRef.current += 1;
      if (agentStingerAudioRef.current) {
        try {
          agentStingerAudioRef.current.pause();
          agentStingerAudioRef.current.src = '';
        } catch {
          /* ignore */
        }
        agentStingerAudioRef.current = null;
      }
      stopLeftoverBayanPlayback();
      sharedLineTts.stop();
    }
    const startVoice = () => {
      // One speaker for every line of this agent card → distinct Gemini voice.
      playLines(
        sid,
        lines,
        lines.map(() => agent.personaName),
      );
    };
    // Fresh solo-card starts prepend the 1.2s halal signature stinger (Agents 01–07).
    if (resumingOrPausing || !agent.agentNumber) {
      startVoice();
      return;
    }
    const seat = String(agent.agentNumber).padStart(2, '0');
    const stingerGen = ++agentStingerGenRef.current;
    agentStingerAbortRef.current?.abort();
    if (agentStingerAudioRef.current) {
      try {
        agentStingerAudioRef.current.pause();
        agentStingerAudioRef.current.src = '';
      } catch {
        /* ignore */
      }
      agentStingerAudioRef.current = null;
    }
    const abort = new AbortController();
    agentStingerAbortRef.current = abort;
    void (async () => {
      const stillCurrent = () =>
        stingerGen === agentStingerGenRef.current && !abort.signal.aborted;
      try {
        const res = await fetch(
          `/api/research/seven-agents/halal-stem/agent_${seat}_stinger`,
          { credentials: 'include', signal: abort.signal },
        );
        if (!stillCurrent()) return;
        if (!res.ok) {
          startVoice();
          return;
        }
        const json = (await res.json()) as {
          audioBase64?: string;
          mimeType?: string;
        };
        if (!stillCurrent()) return;
        if (!json.audioBase64) {
          startVoice();
          return;
        }
        await new Promise<void>(resolve => {
          if (!stillCurrent()) {
            resolve();
            return;
          }
          const audio = new Audio(
            `data:${json.mimeType || 'audio/mpeg'};base64,${json.audioBase64}`,
          );
          agentStingerAudioRef.current = audio;
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            if (agentStingerAudioRef.current === audio) {
              agentStingerAudioRef.current = null;
            }
            resolve();
          };
          const onAbort = () => {
            try {
              audio.pause();
              audio.src = '';
            } catch {
              /* ignore */
            }
            done();
          };
          abort.signal.addEventListener('abort', onAbort, { once: true });
          audio.addEventListener('ended', done);
          audio.addEventListener('error', done);
          void audio.play().catch(done);
          window.setTimeout(done, 1600);
        });
      } catch {
        /* stinger is best-effort — never block agent voice */
      }
      if (stillCurrent()) startVoice();
    })();
  };

  const verdictSessionId = `${sessionPrefix}verdict`;
  const bayanSessionId = `${sessionPrefix}islamic-bayan`;

  const handlePlayVerdict = () => {
    if (sourcesOnly) return;
    const lines = splitTextIntoSpeechLines(bayanNarrationText(dossier));
    playLines(
      verdictSessionId,
      lines,
      lines.map(() => 'Shaykh Yusuf al-Azhari'),
    );
  };

  const handlePlayBayan = () => {
    if (sourcesOnly) return;
    const lines = splitTextIntoSpeechLines(bayanNarrationText(dossier));
    playLines(
      bayanSessionId,
      lines,
      lines.map(() => 'Shaykh Yusuf al-Azhari'),
    );
  };

  const handlePlayScienceSpotlight = () => {
    if (sourcesOnly) return;
    const sci = dossier.scienceForesight;
    // Line-by-line: split long summary / pillars so TTS never truncates a paragraph.
    const lines = splitTextIntoSpeechLines(
      [
        sci.headline,
        sci.summary,
        ...sci.empiricalPillars.map(
          p => `${p.domain}: ${p.finding} ${p.oneStepAheadNote}`,
        ),
      ].join('\n\n'),
    );
    // Science spotlight is Zainab's foresight lane.
    playLines(
      scienceSessionId,
      lines,
      lines.map(() => 'Dr. Zainab al-Mubarak'),
    );
  };

  const stopMixPlayback = () => {
    if (mixAudioRef.current) {
      mixAudioRef.current.pause();
      mixAudioRef.current = null;
    }
    bindExternalStop(null);
    setMixPlaying(false);
    setMixActiveTurn(-1);
  };

  const invalidatePendingMix = () => {
    mixRequestGenRef.current += 1;
    mixAbortRef.current?.abort();
    mixAbortRef.current = null;
    // Keep mixInFlightRef until the aborted fetch's finally — blocks a second
    // paid mix from starting while the first server job is still winding down.
    if (!mixInFlightRef.current) setMixBusy(false);
  };

  const playRoundtableLineByLine = (startTurnIdx = 0) => {
    // Speak turn text only (no "Speaker:" prefix); voice comes from lineSpeakers.
    const lines = roundtableTurns.map(t => t.text);
    const lineSpeakers = roundtableTurns.map(t => t.speaker);
    if (!lines.some(t => t.trim())) return;
    setAudioPlaybackRate(speed);
    void lineTts.start({
      sessionId: roundtableSessionId,
      lines,
      lineSpeakers,
      startIndex: startTurnIdx,
      lang,
      voiceProfile: profile.id,
      speed,
    });
  };

  const turnIndexForMixTime = (currentTime: number): number => {
    const timings = mixTimingsRef.current;
    if (!timings.length) {
      const n = Math.max(1, roundtableTurns.length);
      if (!Number.isFinite(currentTime)) return 0;
      // Fallback only when timings unavailable.
      const audio = mixAudioRef.current;
      const dur = audio?.duration;
      if (!dur || !Number.isFinite(dur) || dur <= 0) return 0;
      return Math.min(n - 1, Math.floor((currentTime / dur) * n));
    }
    // Map clip timings (incl. #n chunks) onto original turn order by base line id.
    const turnOffsets = roundtableTurns.map((turn, index) => {
      const baseId = turn.id || `rt:${index}`;
      const matching = timings.filter(
        t => t.lineId === baseId || t.lineId.startsWith(`${baseId}#`),
      );
      if (!matching.length) return { index, offsetSec: Number.POSITIVE_INFINITY };
      return {
        index,
        offsetSec: Math.min(...matching.map(t => t.offsetSec)),
      };
    });
    let active = 0;
    for (const row of turnOffsets) {
      if (currentTime + 0.02 >= row.offsetSec) active = row.index;
    }
    return active;
  };

  const startMixFromBase64 = (
    audioBase64: string,
    mimeType: string,
    speechTimings?: Array<{ lineId: string; offsetSec: number; durationSec: number }>,
  ) => {
    stopMixPlayback();
    lineTts.stop();
    mixTimingsRef.current = Array.isArray(speechTimings) ? speechTimings : [];
    const bytes = Uint8Array.from(atob(audioBase64), c => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
    if (mixUrlRef.current) URL.revokeObjectURL(mixUrlRef.current);
    const url = URL.createObjectURL(blob);
    mixUrlRef.current = url;
    const audio = new Audio(url);
    audio.playbackRate = speed;
    mixAudioRef.current = audio;
    bindExternalStop(() => {
      invalidatePendingMix();
      stopMixPlayback();
    });
    audio.ontimeupdate = () => {
      setMixActiveTurn(turnIndexForMixTime(audio.currentTime));
    };
    audio.onended = () => {
      setMixPlaying(false);
      setMixActiveTurn(-1);
      bindExternalStop(null);
    };
    audio.onpause = () => setMixPlaying(false);
    audio.onplay = () => {
      claimPlayback(audio);
      setMixPlaying(true);
    };
    claimPlayback(audio);
    void audio.play().then(() => setMixPlaying(true)).catch(() => {
      // Drop the failed element so the next Play cannot resume a broken mix
      // over the line-by-line fallback.
      stopMixPlayback();
      if (mixUrlRef.current) {
        URL.revokeObjectURL(mixUrlRef.current);
        mixUrlRef.current = null;
      }
      playRoundtableLineByLine(0);
    });
  };

  const handlePlayRoundtable = (
    startTurnIdx = 0,
    source: 'main' | 'transcript' = 'main',
  ) => {
    if (sourcesOnly) return;
    const lines = roundtableTurns.map(t => t.text);
    if (!lines.some(t => t.trim())) return;

    // Prefer mastered studio-mix (voices + foley + vocal/duff bed) for main Play.
    if (source === 'main' && startTurnIdx === 0) {
      if (mixPlaying && mixAudioRef.current) {
        mixAudioRef.current.pause();
        setMixPlaying(false);
        return;
      }
      if (mixAudioRef.current && !mixPlaying) {
        claimPlayback(mixAudioRef.current);
        try {
          mixAudioRef.current.playbackRate = speed;
        } catch {
          /* ignore */
        }
        void mixAudioRef.current.play().then(() => setMixPlaying(true)).catch(() => {
          playRoundtableLineByLine(0);
        });
        return;
      }
      if (
        lineTts.sessionId === roundtableSessionId &&
        lineTts.status === 'playing'
      ) {
        lineTts.pause();
        return;
      }
      if (mixBusy || mixInFlightRef.current) return;
      const requestGen = ++mixRequestGenRef.current;
      mixAbortRef.current?.abort();
      const abort = new AbortController();
      mixAbortRef.current = abort;
      mixInFlightRef.current = true;
      setMixBusy(true);
      setMixDetail(
        labelLang === 'ta'
          ? 'பல குரல்கள் + சூழலை கலக்கிறது…'
          : labelLang === 'si'
            ? 'බහු හඬ + වාතාවරණය මිශ්‍ර කරමින්…'
            : 'Mixing multi-voice + atmosphere…',
      );
      void (async () => {
        try {
          const res = await fetch('/api/research/seven-agents/studio-mix', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            signal: abort.signal,
            body: JSON.stringify({
              dossierId: dossier.id,
              lang,
              // dossierId is authoritative server-side; turns kept as cache-miss fallback.
              turns: roundtableTurns.map(t => ({
                id: t.id,
                speaker: t.speaker,
                role: t.role,
                voiceProfile: t.voiceProfile,
                text: t.text,
                chapter: t.chapter,
                actId: t.actId,
              })),
            }),
          });
          const body = await res.json().catch(() => ({}));
          if (requestGen !== mixRequestGenRef.current || abort.signal.aborted) return;
          if (!res.ok || !body?.mix?.audioBase64) {
            const reason = [
              body?.error,
              body?.mix?.failCode,
              body?.mix?.detail,
              !res.ok ? `HTTP ${res.status}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            const detail =
              reason
              || 'Studio mix failed — no failCode/detail returned from /seven-agents/studio-mix';
            console.error('[seven-agent-studio-mix] fallback to voice-only:', detail);
            setMixDetail(`${detail} — falling back to voice-only playback`);
            playRoundtableLineByLine(0);
            return;
          }
          setMixDetail(
            typeof body.mix.detail === 'string'
              ? body.mix.detail
              : `Mixed with ${Array.isArray(body.mix.cuesUsed) ? body.mix.cuesUsed.length : 0} atmosphere cue(s)`,
          );
          startMixFromBase64(
            String(body.mix.audioBase64),
            String(body.mix.mimeType || 'audio/mpeg'),
            Array.isArray(body.mix.speechTimings) ? body.mix.speechTimings : undefined,
          );
        } catch (err) {
          if (requestGen !== mixRequestGenRef.current || abort.signal.aborted) return;
          setMixDetail(err instanceof Error ? err.message : 'Studio mix failed');
          playRoundtableLineByLine(0);
        } finally {
          // Always release after this fetch settles (success, error, or abort)
          // so a second paid mix cannot overlap the first server job.
          mixInFlightRef.current = false;
          setMixBusy(false);
        }
      })();
      return;
    }

    // Chapter / turn seek: invalidate pending mix + keep line-by-line highlight accuracy.
    invalidatePendingMix();
    stopMixPlayback();
    if (
      source === 'main' &&
      lineTts.sessionId === roundtableSessionId &&
      lineTts.status === 'playing'
    ) {
      lineTts.pause();
      return;
    }
    playRoundtableLineByLine(startTurnIdx);
  };

  const handleShareToFaithWall = async () => {
    const hadithAgent = dossier.agents.find(a => a.agentId === 'hadith_sunnah');
    await publishFaithWallPost({
      type: 'podcast',
      podcastId: dossier.id,
      podcastTitle: dossier.verdictHeadline.slice(0, 140),
      podcastDuration: '06:15',
      podcastCitations: [
        ...(hadithAgent?.citations ?? []),
        '🔬 1 Step Ahead of Modern Science',
      ].slice(0, 4),
      verse: {
        surah: 59,
        ayah: 7,
        surahName: '7-Agent Research & Science Studio',
        arabic:
          hadithAgent?.arabicQuote ||
          'وَمَآ ءَاتَىٰكُمُ ٱلرَّسُولُ فَخُذُوهُ وَمَا نَهَىٰكُمْ عَنْهُ فَٱنتَهُوا۟',
        translation: dossier.executiveSummary,
      },
      lang,
      url: `#/hub`,
      reflection: `${dossier.verdictHeadline} — ${dossier.scienceForesight.headline}`,
      theme: 'emerald',
    });
    setWallToast('Published 7-Agent Research & Roundtable to the Community Faith Wall!');
    window.setTimeout(() => setWallToast(null), 4000);
  };

  const researchPosterPayload: SharePosterPayload = (() => {
    const hadithAgent = dossier.agents.find(a => a.agentId === 'hadith_sunnah');
    const quranAgent = dossier.agents.find(a => a.agentId === 'quran_tafsir');
    const quoteAgent = hadithAgent?.arabicQuote?.trim()
      ? hadithAgent
      : quranAgent?.arabicQuote?.trim()
        ? quranAgent
        : null;
    // Only dossier-owned Arabic; never invent a verse. Do not treat agent findings as a literal translation.
    const arabic = (quoteAgent?.arabicQuote || '').trim();
    // Keep crest short — long arabicReference goes in subtitle so paintCitationCrest does not overflow.
    const citation = '7-Agent Research Desk';
    const ref = quoteAgent?.arabicReference?.trim() || '';
    const subtitle = (ref || dossier.question).slice(0, 72);
    const translation = (dossier.executiveSummary || dossier.question || dossier.verdictHeadline || '').slice(0, 420);
    return {
      citation,
      subtitle,
      arabic,
      translation,
      lang,
      shareTitle: dossier.verdictHeadline.slice(0, 120) || 'Open Passage Research',
      filename: `open-passage-research-${dossier.id.slice(0, 12)}.png`,
    };
  })();

  const activeRoundtableIndex = mixPlaying
    ? mixActiveTurn
    : lineTts.sessionId === roundtableSessionId && lineTts.status !== 'idle'
      ? lineTts.currentSourceIndex
      : -1;
  const isSciencePlaying = lineTts.isPlayingSession(scienceSessionId);
  const isScienceLoading = lineTts.isLoadingSession(scienceSessionId);
  const isVerdictPlaying = lineTts.isPlayingSession(verdictSessionId);
  const isVerdictLoading = lineTts.isLoadingSession(verdictSessionId);
  const isBayanPlaying = lineTts.isPlayingSession(bayanSessionId);
  const isBayanLoading = lineTts.isLoadingSession(bayanSessionId);
  const loadingText = loadingAudioLabel(labelLang);
  const savedInLibrary = isDossierSaved(dossier.id) || isDossierSaved(dossier.question);
  // Chrome copy follows active UI language (labelLang), never dossier content lang.
  const saveButtonLabel = savedInLibrary
    ? labelLang === 'ta'
      ? 'நூலகத்தில் சேமிக்கப்பட்டது ✓'
      : labelLang === 'si'
        ? 'පුස්තකාලයේ සුරකින ලදී ✓'
        : 'Saved in Library ✓'
    : labelLang === 'ta'
      ? 'ஆய்வை சேமி'
      : labelLang === 'si'
        ? 'පර්යේෂණය සුරකින්න'
        : 'Save Research to Library';
  const expandDetailLabel = detailExpanded
    ? labelLang === 'ta'
      ? 'விவரத்தை மறை'
      : labelLang === 'si'
        ? 'විස්තර සඟවන්න'
        : 'Hide full detail'
    : labelLang === 'ta'
      ? 'முழு 7-முகவர் விவரத்தை விரிவாக்கு →'
      : labelLang === 'si'
        ? 'සම්පූර්ණ නියෝජිත 7 විස්තරය විහිදුවන්න →'
        : 'Expand for full 7-agent detail →';
  const roundtableLabel = isRoundtableVisible
    ? labelLang === 'ta'
      ? 'வட்டமேசை உரையை மறை'
      : labelLang === 'si'
        ? 'වටමේස පෙළ සඟවන්න'
        : 'Hide Roundtable Transcript'
    : labelLang === 'ta'
      ? 'வட்டமேசை உரை'
      : labelLang === 'si'
        ? 'වටමේස පෙළ'
        : 'Show Roundtable Transcript';
  const moreLabel = labelLang === 'ta' ? 'மேலும்' : labelLang === 'si' ? 'තවත්' : 'More';
  const shareLabel =
    labelLang === 'ta'
      ? 'ஈமான் சுவரில் பகிர்'
      : labelLang === 'si'
        ? 'ඊමාන් බිත්තියට බෙදාගන්න'
        : 'Share to Faith Wall';
  const viewSavedLabel =
    labelLang === 'ta'
      ? 'சேமித்தவற்றில் காண்க →'
      : labelLang === 'si'
        ? 'සුරැකි ලැයිස්තුව බලන්න →'
        : 'View in Saved →';
  const listenThisAgentLabel =
    labelLang === 'ta'
      ? 'இந்த முகவரைக் கேளுங்கள்'
      : labelLang === 'si'
        ? 'මෙම නියෝජිතයාට සවන් දෙන්න'
        : 'Listen to This Agent';
  const listenFullBayanLabel =
    labelLang === 'ta'
      ? 'முழு பயான் (கார்டு A)'
      : labelLang === 'si'
        ? 'සම්පූර්ණ බයාන් (කාඩ් A)'
        : 'Full Bayan (Card A)';
  const listenVerdictLabel = isVerdictLoading
    ? loadingText
    : isVerdictPlaying
      ? t.pause
      : listenFullBayanLabel;

  return (
    <div data-testid="seven-agent-research-board" className={`${profileFontClass(lang)} space-y-6`}>
      {pipelineStatuses && (
        <div className="flex flex-wrap gap-1.5" data-testid="board-pipeline-status-pills">
          {(
            [
              { id: 'research', label: t.statusResearch, status: pipelineStatuses.research },
              { id: 'script', label: t.statusScriptCheck, status: pipelineStatuses.scriptCheck },
              { id: 'audio', label: t.statusAudio, status: pipelineStatuses.audio },
              {
                id: 'human',
                label:
                  pipelineStatuses.humanReview === 'not_recorded'
                    ? t.humanReviewNotRecorded
                    : t.statusHumanReview,
                status: pipelineStatuses.humanReview,
              },
            ] as const
          ).map(pill => (
            <span
              key={pill.id}
              data-status-pill={pill.id}
              data-status={pill.status}
              className="rounded-full border border-stone-300 bg-stone-50 px-2.5 py-0.5 text-[11px] font-medium text-stone-700"
            >
              {pill.label}
            </span>
          ))}
        </div>
      )}
      {/* 1. The Hikmah Synthesis — Core Verdict Banner (sources_only stays honest) */}
      <section
        data-testid="seven-agent-executive-banner"
        style={{ backgroundColor: 'var(--color-parchment)', color: 'var(--color-ink)', borderColor: 'var(--color-gold)' }}
        className="relative overflow-visible rounded-3xl border border-gold bg-parchment p-5 text-ink shadow-sm sm:p-7"
      >
        {/* Top Gilded Accent Bar — clip here so the More menu is not trapped by section overflow */}
        <div
          aria-hidden
          style={{
            background: 'linear-gradient(90deg, #073C30 0%, #C89D54 50%, #073C30 100%)',
          }}
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5 overflow-hidden rounded-t-[1.4rem]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="hikmah-synthesis-badge"
              style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tracking-wider"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
              <span>
                {sourcesOnly
                  ? (dossier.retrievedPassages?.length ?? 0) > 0
                    ? labelLang === 'ta'
                      ? 'மூலங்கள் கிடைத்தன · நிர்வாகத் தீர்ப்பு கிடைக்கவில்லை'
                      : labelLang === 'si'
                        ? 'මූලාශ්‍ර හමුවිය · විධායක තීන්දුව නොමැත'
                        : 'Sources Found · Executive Verdict Unavailable'
                    : labelLang === 'ta'
                      ? 'நிர்வாகத் தீர்ப்பு கிடைக்கவில்லை'
                      : labelLang === 'si'
                        ? 'විධායක තීන්දුව නොමැත'
                        : 'Executive Verdict Unavailable'
                  : labelLang === 'ta'
                    ? 'ஹிக்மா தொகுப்பு'
                    : labelLang === 'si'
                      ? 'හික්මා සංශ්ලේෂණය'
                      : 'The Hikmah Synthesis'}
              </span>
            </span>
            {!showEvidenceBadge ? (
              <span
                data-testid="seven-agent-sources-only-banner"
                style={{ backgroundColor: '#FEF3C7', color: '#78350F', borderColor: '#F59E0B' }}
                className="rounded-full border px-3 py-1 text-xs font-extrabold"
              >
                {sourcesOnly
                  ? labelLang === 'ta'
                    ? 'மூலங்கள் மட்டும்'
                    : labelLang === 'si'
                      ? 'මූලාශ්‍ර පමණි'
                      : 'SOURCES ONLY'
                  : dossier.verdictClassification}
              </span>
            ) : (
              <span
                data-testid="seven-agent-evidence-status-badge"
                style={{ backgroundColor: '#FEF3C7', color: '#78350F', borderColor: '#F59E0B' }}
                className="rounded-full border px-3 py-1 text-xs font-extrabold"
              >
                {evidenceLabel} · {dossier.verdictClassification}
              </span>
            )}
            <span
              data-testid="seven-agent-report-origin-badge"
              style={{ backgroundColor: '#F8F5EE', color: '#57534E', borderColor: '#E7E0D2' }}
              className="rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]"
              title="Report origin"
            >
              {reportOriginLabel(dossier.reportOrigin, labelLang)}
            </span>
            {sourcesOnly && dossier.synthesisFailCode && (
              <span
                data-testid="seven-agent-synthesis-fail-code"
                style={{ backgroundColor: '#FEF2F2', color: '#991B1B', borderColor: '#FECACA' }}
                className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide"
                title={dossier.synthesisFailDetail || dossier.synthesisFailCode}
              >
                {dossier.synthesisFailCode}
              </span>
            )}
          </div>

          <span
            style={{ backgroundColor: '#F5EFE2', color: '#073C30' }}
            className="rounded-full border border-[#D4AF37]/40 px-3 py-0.5 text-xs font-bold"
          >
            {langLabel}
          </span>
        </div>

        <p
          style={{ color: '#B45309' }}
          className="mt-3 text-[11px] font-extrabold uppercase tracking-[0.18em]"
        >
          {sourcesOnly
            ? labelLang === 'ta'
              ? 'திறந்த மூலங்கள்'
              : labelLang === 'si'
                ? 'විවෘත මූලාශ්‍ර'
                : 'Opened Sources'
            : labelLang === 'ta'
              ? 'முதன்மைத் தீர்ப்பு'
              : labelLang === 'si'
                ? 'ප්‍රධාන තීන්දුව'
                : 'Core Verdict'}
        </p>

        <h2
          lang={lang}
          style={{ color: 'var(--color-pine)' }}
          className={`${wallFontClass(lang, dossier.verdictHeadline)} mt-1.5 text-xl font-extrabold leading-snug sm:text-2xl`}
        >
          {cleanSpeakableBayanText(dossier.verdictHeadline)}
        </h2>

        <p
          lang={lang}
          style={{ color: 'var(--color-muted)' }}
          className={`${profileFontClass(lang, dossier.executiveSummary)} mt-2.5 max-w-4xl text-[13px] leading-relaxed sm:text-[14px]`}
        >
          {cleanSpeakableBayanText(dossier.executiveSummary)}
        </p>

        {dossier.highStakes && (
          <div
            data-testid="seven-agent-high-stakes-banner"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-900"
          >
            {labelLang === 'ta'
              ? 'அவசர / உயர்-பங்கு வழிகாட்டல் மேலே உள்ளது — மருத்துவ அல்லது நெருக்கடி பராமரிப்பை மாற்றாது.'
              : labelLang === 'si'
                ? 'හදිසි / ඉහළ අවදානම් මඟපෙන්වීම ඉහත ඇත — වෛද්‍ය හෝ අර්බුද සත්කාරය වෙනුවට නොයයි.'
                : 'Urgent / high-stakes guidance leads above — it does not replace clinical or crisis care.'}
          </div>
        )}

        {(dossier.namedReferenceStatuses?.length ?? 0) > 0 && (
          <div
            data-testid="seven-agent-named-ref-statuses"
            className="mt-3 flex flex-wrap gap-1.5"
          >
            {dossier.namedReferenceStatuses!.map(ref => (
              <span
                key={`${ref.corpus}-${ref.cited}-${ref.status}`}
                data-testid={`named-ref-${ref.status}`}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  ref.status === 'invalid'
                    ? 'border-red-300 bg-red-50 text-red-900'
                    : ref.status === 'verified'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
                title={ref.notice[labelLang] || ref.notice.en}
              >
                {namedReferenceStatusLabel(ref.status, labelLang)} · {ref.cited}
              </span>
            ))}
          </div>
        )}

        {(dossier.partConclusions?.length ?? 0) > 1 && (
          <div
            data-testid="seven-agent-part-conclusions"
            className="mt-4 space-y-2 rounded-xl border border-[#E7E0D2] bg-[#FFFDF8] p-3"
          >
            <p
              style={{ color: '#B45309' }}
              className="text-[11px] font-extrabold uppercase tracking-widest"
            >
              {partConclusionsHeading(labelLang)}
            </p>
            {dossier.partConclusions!.map(part => (
              <div
                key={part.id}
                data-testid={`part-conclusion-${part.id}`}
                className="rounded-lg border border-[#E7E0D2] bg-white px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-stone-700">{part.id}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      part.status === 'answered'
                        ? 'bg-emerald-100 text-emerald-900'
                        : part.status === 'partial'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {partConclusionStatusLabel(part.status, labelLang)}
                  </span>
                </div>
                <p className={`${profileFontClass(lang, part.question)} mt-1 text-[12px] font-semibold text-stone-800`}>
                  {part.question}
                </p>
                <p className={`${profileFontClass(lang, part.conclusion)} mt-1 text-[13px] text-stone-700`}>
                  {cleanSpeakableBayanText(part.conclusion) || '—'}
                </p>
              </div>
            ))}
          </div>
        )}

        {!sourcesOnly && proofPillars.length > 0 && (
          <div
            data-testid="hikmah-pillars-of-proof"
            className="mt-5 grid gap-3 sm:grid-cols-2"
          >
            <p
              style={{ color: '#B45309' }}
              className="sm:col-span-2 text-[11px] font-extrabold uppercase tracking-widest"
            >
              {pillarsOfProofHeading(lang)}
            </p>
            {proofPillars.map((pillar, idx) => {
              const style = PROOF_PILLAR_STYLES[idx % PROOF_PILLAR_STYLES.length];
              return (
                <div
                  key={pillar.id}
                  data-testid={`hikmah-pillar-${pillar.id}`}
                  style={{
                    borderTopColor: style.stripe,
                    backgroundColor: 'var(--color-sand)',
                    borderColor: 'var(--color-gold)',
                  }}
                  className="rounded-2xl border border-t-4 border-gold/40 bg-sand p-3.5 shadow-2xs"
                >
                  <span
                    style={{ backgroundColor: style.badge, color: style.text }}
                    className="inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                  >
                    {pillar.title}
                  </span>
                  <p
                    lang={lang}
                    style={{ color: 'var(--color-ink)' }}
                    className={`${profileFontClass(lang, pillar.body)} mt-2 text-[13px] leading-relaxed`}
                  >
                    {pillar.body}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* Compact secondary actions — hide Listen/Roundtable when synthesis unavailable (no TTS on stubs). */}
        <div
          data-testid="board-secondary-actions"
          style={{ borderColor: '#EDE6D6' }}
          className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4"
        >
          {sourcesOnly ? (
            <div className="flex w-full flex-wrap items-center gap-2">
              <p
                data-testid="synthesis-unavailable-audio-locked"
                className="text-[12px] font-medium text-[#78716C]"
              >
                {labelLang === 'ta'
                  ? 'நேரலைத் தொகுப்பு முடியும் வரை ஒலி முடக்கப்பட்டுள்ளது — பிழைச் சரங்களுக்கு TTS இல்லை.'
                  : labelLang === 'si'
                    ? 'සජීවී සංශ්ලේෂණය අවසන් වන තුරු ශබ්දය අබල කර ඇත — දෝෂ පෙළට TTS නැත.'
                    : 'Audio locked until live synthesis completes — no TTS on placeholder text.'}
                {dossier.synthesisFailCode ? ` (${dossier.synthesisFailCode})` : ''}
              </p>
              {onRetrySynthesis && (
                <button
                  type="button"
                  data-testid="retry-seven-agent-synthesis-btn"
                  onClick={onRetrySynthesis}
                  style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold shadow-sm transition hover:opacity-95 cursor-pointer"
                >
                  {labelLang === 'ta'
                    ? 'தொகுப்பை மீண்டும் முயலுங்கள்'
                    : labelLang === 'si'
                      ? 'සංශ්ලේෂණය නැවත උත්සාහ කරන්න'
                      : 'Retry Synthesis'}
                </button>
              )}
            </div>
          ) : (
            <>
          <div className="w-full" data-testid="board-studio-pack-slot">
            <UnifiedStudioPack
              // Key on episode identity (id + question + lang). Never remount on archive
              // save id (would wipe warm masters), but DO remount when list selection
              // loads a different Bayan that reused a job/dossier id.
              key={`${dossier.id || 'dossier'}:${lang}:${(dossier.question || '').trim()}`}
              dossier={dossier}
              lang={lang}
              disabled={sourcesOnly}
              initialBayanPayload={initialBayanPayload}
              initialPodcastPayload={initialPodcastPayload}
              onMasterReady={event => {
                const next =
                  event.card === 'bayan'
                    ? { bayanPayload: event.payload }
                    : { podcastPayload: event.payload };
                void persistHydratedArchive(next);
              }}
            />
          </div>

          <button
            type="button"
            data-testid="board-open-roundtable-btn"
            onClick={() => setRoundtableVisible(!isRoundtableVisible)}
            style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold shadow-sm transition hover:opacity-95 cursor-pointer"
          >
            <Radio className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
            <span>{roundtableLabel}</span>
          </button>
            </>
          )}

          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              ref={moreTriggerRef}
              data-testid="board-more-actions-btn"
              id="board-more-actions-btn"
              aria-expanded={moreOpen}
              aria-controls="board-more-panel"
              onClick={() => setMoreOpen(open => !open)}
              style={{
                backgroundColor: '#FFFFFF',
                color: '#073C30',
                borderColor: '#D6C8A9',
              }}
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition hover:bg-stone-50 cursor-pointer"
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
              <span>{moreLabel}</span>
            </button>
            {moreOpen && (
              <div
                id="board-more-panel"
                data-testid="board-more-menu"
                aria-labelledby="board-more-actions-btn"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2D5B5',
                  color: '#1C1917',
                }}
                className="absolute right-0 z-30 mt-1.5 w-56 rounded-xl border p-2 shadow-md"
              >
                <button
                  type="button"
                  data-testid="save-seven-agent-report-btn"
                  aria-pressed={savedInLibrary}
                  onClick={() => {
                    const wasSaved = savedInLibrary;
                    toggleDossier(dossier);
                    if (!wasSaved) {
                      void persistHydratedArchive({ force: true });
                    }
                    closeMorePanel(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[#073C30] hover:bg-stone-50 cursor-pointer"
                >
                  {savedInLibrary ? (
                    <BookmarkCheck className="h-3.5 w-3.5 text-[#B45309]" aria-hidden />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5" aria-hidden />
                  )}
                  <span>{saveButtonLabel}</span>
                </button>
                {savedInLibrary && (
                  <a
                    href="#/saved"
                    data-testid="view-in-saved-link"
                    onClick={() => closeMorePanel()}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[#073C30] underline hover:bg-stone-50"
                  >
                    {viewSavedLabel}
                  </a>
                )}
                <button
                  type="button"
                  data-testid="board-share-poster-btn"
                  onClick={() => {
                    setPosterOverride(null);
                    setPosterOpen(true);
                    closeMorePanel(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[#073C30] hover:bg-stone-50 cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#B45309]" aria-hidden />
                  <span>
                    {labelLang === 'ta'
                      ? 'கலை போஸ்டர் பகிர்'
                      : labelLang === 'si'
                        ? 'කලා පෝස්ටරය බෙදාගන්න'
                        : 'Share Art Poster'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="board-share-wall-btn"
                  onClick={() => {
                    void handleShareToFaithWall();
                    closeMorePanel(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[#073C30] hover:bg-stone-50 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#B45309]" aria-hidden />
                  <span>{shareLabel}</span>
                </button>
                {!sourcesOnly && (
                  <button
                    type="button"
                    data-testid="board-listen-science-btn"
                    onClick={() => {
                      setDetailExpanded(true);
                      handlePlayScienceSpotlight();
                      closeMorePanel(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[#073C30] hover:bg-stone-50 cursor-pointer"
                  >
                    <FlaskConical className="h-3.5 w-3.5 text-[#B45309]" aria-hidden />
                    <span>
                      {isSciencePlaying
                        ? `${t.pause} · Science`
                        : `${listenLabel} · Science`}
                    </span>
                  </button>
                )}
                <div
                  style={{ borderColor: '#EDE6D6' }}
                  className="mt-1 border-t pt-2"
                >
                  <label className="block px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wide text-stone-500">
                    Voice · Speed
                  </label>
                  <select
                    aria-label="Select voice profile"
                    value={profile.id}
                    onChange={e => setVoiceProfile(e.target.value as HadithVoiceProfileId)}
                    style={{
                      backgroundColor: '#FAF7F0',
                      color: '#1C1917',
                      borderColor: '#D6C8A9',
                    }}
                    className="mx-2 mb-2 w-[calc(100%-1rem)] rounded-lg border px-2 py-1 text-xs font-semibold outline-none"
                  >
                    {HADITH_VOICE_PROFILES.map(v => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <div className="mx-2 flex flex-wrap gap-1 pb-1">
                    {HADITH_PLAYBACK_SPEEDS.map(rate => {
                      const active = speed === rate;
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => {
                            setSpeed(rate);
                            setAudioPlaybackRate(rate);
                          }}
                          style={{
                            backgroundColor: active ? '#073C30' : '#FAF7F0',
                            color: active ? '#F9E7B9' : '#3F3A32',
                            borderColor: '#D6C8A9',
                          }}
                          className="rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold cursor-pointer"
                        >
                          {rate}x
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="board-expand-detail-btn"
            aria-expanded={detailExpanded}
            onClick={() => setDetailExpanded(open => !open)}
            style={{
              backgroundColor: detailExpanded ? '#F5EFE2' : '#073C30',
              color: detailExpanded ? '#073C30' : '#F9E7B9',
              borderColor: detailExpanded ? '#D6C8A9' : '#073C30',
            }}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-extrabold transition hover:opacity-95 cursor-pointer"
          >
            <span>{expandDetailLabel}</span>
            {detailExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            )}
          </button>
        </div>

        {wallToast && (
          <div
            role="status"
            style={{ backgroundColor: '#ECFDF5', color: '#064E3B', borderColor: '#10B981' }}
            className="mt-3 flex items-center justify-between rounded-xl border px-4 py-2 text-xs font-bold"
          >
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4 text-emerald-700" aria-hidden />
              <span>{wallToast}</span>
            </span>
            <a href="#/quran/wall" className="underline">
              Open Faith Wall →
            </a>
          </div>
        )}

        {/* Active Line-by-Line TTS Progress Strip */}
        {lineTts.active && (
          <div
            data-testid="seven-agent-tts-progress"
            style={{
              backgroundColor: '#FFFBEB',
              color: '#78350F',
              borderColor: '#F59E0B',
            }}
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2 text-xs"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="inline-flex h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-600" />
              <span className="font-mono text-[11px] font-bold">
                Reading line {lineTts.currentIndex + 1} of {lineTts.lines.length}
              </span>
              {lineTts.nextLineReady && (
                <span
                  style={{ backgroundColor: '#D1FAE5', color: '#065F46' }}
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                >
                  Next line ready
                </span>
              )}
              {lineTts.currentLineText && (
                <span className="hidden truncate text-[11px] text-amber-900 sm:inline">
                  — “{lineTts.currentLineText}”
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous line"
                disabled={lineTts.currentIndex <= 0}
                onClick={() => void lineTts.jumpToLine(lineTts.currentIndex - 1)}
                className="kf-touch-target inline-flex h-11 w-11 items-center justify-center rounded-lg border border-amber-400 bg-white text-amber-900 disabled:opacity-40 cursor-pointer sm:h-8 sm:w-8"
              >
                <SkipBack className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Next line"
                disabled={lineTts.currentIndex + 1 >= lineTts.lines.length}
                onClick={() => void lineTts.jumpToLine(lineTts.currentIndex + 1)}
                className="kf-touch-target inline-flex h-11 w-11 items-center justify-center rounded-lg border border-amber-400 bg-white text-amber-900 disabled:opacity-40 cursor-pointer sm:h-8 sm:w-8"
              >
                <SkipForward className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Stop"
                onClick={() => lineTts.stop()}
                className="kf-touch-target inline-flex h-11 w-11 items-center justify-center rounded-lg border border-red-300 bg-white text-red-700 cursor-pointer sm:h-8 sm:w-8"
              >
                <Square className="h-3.5 w-3.5 fill-current sm:h-3 sm:w-3" aria-hidden />
              </button>
            </div>
          </div>
        )}
      </section>

      {detailExpanded && (
      <div data-testid="seven-agent-expanded-detail" className="space-y-6">

      {/* 2. Roundtable transcript only — Live Stage + mastered Play live on Card B (UnifiedStudioPack). */}
      <section
        id="seven-agent-roundtable-studio"
        data-testid="seven-agent-roundtable-studio"
        style={{
          backgroundColor: '#FCF9F2',
          color: '#1C1917',
          borderColor: '#E2D5B5',
        }}
        className="relative z-10 scroll-mt-20 rounded-3xl border p-5 shadow-sm sm:scroll-mt-24 sm:p-7"
      >
        <div
          style={{ borderColor: '#E5DEC9' }}
          className="flex flex-wrap items-center justify-between gap-3 border-b pb-4"
        >
          <div className="flex items-center gap-3">
            <span
              style={{ backgroundColor: '#073C30', color: '#D4AF37' }}
              className="inline-flex h-10 w-10 items-center justify-center rounded-2xl shadow-xs"
            >
              <Radio className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p
                style={{ color: '#B45309' }}
                className="text-[11px] font-extrabold uppercase tracking-widest"
              >
                ✦ {t.roundtableStudioLabel}
              </p>
              <h3
                style={{ color: '#0F2922' }}
                className="font-display text-lg font-extrabold sm:text-xl"
              >
                {t.roundtableTitleLabel} ({langLabel})
              </h3>
              <p className="mt-1 text-[11px] font-medium text-stone-600">
                {labelLang === 'ta'
                  ? 'நேரடி ஸ்டுடியோ இயக்கம் அட்டை B இல் உள்ளது — இங்கே உரைநகல் மட்டும்.'
                  : labelLang === 'si'
                    ? 'සජීවී ස්ටූඩියෝ වාදනය කාඩ් B හි ඇත — මෙහි පිටපත පමණි.'
                    : 'Live studio playback is on Card B above — transcript only here.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sourcesOnly && (
              <p
                data-testid="roundtable-audio-locked"
                className="text-[11px] font-semibold text-[#78716C]"
              >
                {labelLang === 'ta'
                  ? 'தொகுப்பு கிடைக்கும் வரை ஒலி முடக்கம்'
                  : labelLang === 'si'
                    ? 'සංශ්ලේෂණය ලැබෙන තුරු ශබ්දය අබලයි'
                    : 'Audio locked until synthesis completes'}
                {dossier.synthesisFailCode ? ` · ${dossier.synthesisFailCode}` : ''}
              </p>
            )}

            <button
              type="button"
              data-testid="roundtable-toggle-transcript-btn"
              onClick={() => setRoundtableVisible(!isRoundtableVisible)}
              style={{
                backgroundColor: '#FFFFFF',
                color: '#073C30',
                borderColor: '#D6C8A9',
              }}
              className="rounded-lg border px-3 py-1.5 text-xs font-bold hover:bg-stone-50 cursor-pointer"
            >
              {isRoundtableVisible ? t.hideSpeakers : t.showSpeakers}
            </button>
          </div>
        </div>

        {isRoundtableVisible && mixDetail && (
          <p
            data-testid="seven-agent-mix-status"
            className="mt-3 text-[11px] font-semibold text-stone-600"
          >
            {mixDetail}
          </p>
        )}

        {isRoundtableVisible && roundtableChapters.length > 0 && (
          <div
            data-testid="roundtable-chapter-pills"
            className="mt-4 flex flex-wrap gap-2"
            role="group"
            aria-label="Roundtable chapters"
          >
            {roundtableChapters.map(chip => (
              <button
                key={`${chip.title}-${chip.index}`}
                type="button"
                data-testid={`roundtable-chapter-${chip.index}`}
                onClick={() => {
                  // Transcript-only: scroll to the chapter turn — mastered Play lives on Card B.
                  document
                    .getElementById(`roundtable-turn-anchor-${chip.index}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
                style={{
                  backgroundColor: '#F4ECD8',
                  color: '#064936',
                  borderColor: '#C9A14E',
                }}
                className="max-w-full break-words rounded-full border px-3 py-1 text-left text-xs font-bold leading-snug cursor-pointer"
              >
                {chip.title}
                {roundtableTurns[chip.index]?.at
                  ? ` · ${roundtableTurns[chip.index].at}`
                  : ''}
              </button>
            ))}
          </div>
        )}

        {isRoundtableVisible && (
        <div className="mt-4 space-y-3" data-testid="roundtable-speaker-list">
          {visibleRoundtableTurns.map(({ turn, index: idx }) => {
            const isTurnActive = activeRoundtableIndex === idx;
            const isTurnLoading =
              isTurnActive && (mixBusy || lineTts.status === 'loading');
            const isHostTurn = /feroz|\bhost\b/i.test(turn.speaker);
            const turnAccent =
              turn.voiceProfile === 'noor'
                ? { badgeBg: '#CCFBF1', badgeText: '#115E59', borderHex: '#14B8A6' }
                : turn.voiceProfile === 'yusuf'
                  ? { badgeBg: '#FEF3C7', badgeText: '#78350F', borderHex: '#F59E0B' }
                  : isHostTurn
                    ? { badgeBg: '#FEF9C3', badgeText: '#713F12', borderHex: '#CA8A04' }
                    : { badgeBg: '#D1FAE5', badgeText: '#064E3B', borderHex: '#10B981' };
            const orbGlow = isTurnActive
              ? turn.voiceProfile === 'noor'
                ? '0 0 18px rgba(20, 184, 166, 0.45)'
                : turn.voiceProfile === 'yusuf'
                  ? '0 0 18px rgba(245, 158, 11, 0.4)'
                  : isHostTurn
                    ? '0 0 18px rgba(202, 138, 4, 0.45)'
                    : '0 0 18px rgba(16, 185, 129, 0.45)'
              : undefined;

            return (
              <div
                key={idx}
                id={`roundtable-turn-anchor-${idx}`}
                data-testid={`roundtable-turn-${idx + 1}`}
                data-tts-line-active={isTurnActive ? 'true' : undefined}
                data-chapter={turn.chapter || undefined}
                style={{
                  backgroundColor: isTurnActive ? '#FFFBEB' : '#FFFFFF',
                  color: '#1C1917',
                  borderColor: isTurnActive ? '#F59E0B' : '#E7E0D0',
                  borderLeftWidth: '4px',
                  borderLeftColor: isTurnActive ? '#D97706' : turnAccent.borderHex,
                  boxShadow: orbGlow,
                }}
                className="scroll-mt-24 rounded-2xl border p-4 shadow-2xs transition"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      style={{
                        backgroundColor: turnAccent.badgeBg,
                        color: turnAccent.badgeText,
                      }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-extrabold"
                    >
                      <Mic className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <span style={{ color: '#1C1917' }} className="text-xs font-extrabold">
                      {turn.speaker}
                    </span>
                    {turn.role
                      && turn.role.trim().toLowerCase() !== turn.speaker.trim().toLowerCase() && (
                      <span
                        style={{
                          backgroundColor: turnAccent.badgeBg,
                          color: turnAccent.badgeText,
                        }}
                        className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                      >
                        {turn.role}
                      </span>
                    )}
                    {turn.chapter && (
                      <span
                        style={{
                          backgroundColor: '#F4ECD8',
                          color: '#064936',
                          borderColor: '#C9A14E',
                        }}
                        className="rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                      >
                        {turn.chapter}
                      </span>
                    )}
                  </div>

                  <span
                    style={{ color: isTurnActive ? '#B45309' : '#073C30' }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold"
                    aria-hidden={!isTurnActive}
                  >
                    {isTurnLoading ? (
                      <>
                        <AudioLoadingSpinner size={13} className="text-[#B45309]" />
                        <span>{loadingText}</span>
                      </>
                    ) : isTurnActive ? (
                      <>
                        <Headphones className="h-3 w-3" aria-hidden />
                        <span>Speaking…</span>
                      </>
                    ) : (
                      <Headphones className="h-3.5 w-3.5 opacity-60" aria-hidden />
                    )}
                  </span>
                </div>

                <p
                  lang={lang}
                  style={{ color: '#292524', lineHeight: 1.8 }}
                  className="mt-2 text-sm sm:text-[15px]"
                >
                  “{cleanSpeakableBayanText(turn.text)}”
                </p>
              </div>
            );
          })}
        </div>
        )}
      </section>
      {/* Agent 07 Islamic Bayan — after Roundtable (Studio Pack Card A companion) */}
        {bayanAgent && (
          <article
            data-testid="specialist-agent-card-7"
            data-islamic-bayan="true"
            style={{
              backgroundColor: '#FFFDF8',
              color: '#1C1917',
              borderColor: '#D6C8A9',
              borderLeftWidth: '5px',
              borderLeftColor: '#073C30',
            }}
            className="rounded-2xl border p-4 shadow-xs sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p
                  style={{ color: '#B45309' }}
                  className="text-[11px] font-extrabold uppercase tracking-widest"
                >
                  ✦ {t.islamicBayanMasterLabel}
                </p>
                <h4
                  lang={lang}
                  style={{ color: '#073C30' }}
                  className="mt-1 font-display text-lg font-extrabold sm:text-xl"
                >
                  {bayanAgent.title}
                </h4>
                <p style={{ color: '#57534E' }} className="text-xs font-medium">
                  {bayanAgent.personaName} · {bayanAgent.roleBadge}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  style={{
                    backgroundColor: '#ECFDF5',
                    color: '#065F46',
                    borderColor: '#A7F3D0',
                  }}
                  className="rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold"
                >
                  {formatAgentEvidenceLabel(bayanAgent, labelLang)}
                </span>
                <button
                  type="button"
                  data-testid="share-agent-7-art-poster-btn"
                  aria-label={`${t.menuShareArtPoster} · ${bayanAgent.personaName}`}
                  title={t.menuShareArtPoster}
                  onClick={() => {
                    const arabic = (bayanAgent.arabicQuote || '').trim();
                    const translation = (
                      bayanAgent.executiveHeadline?.trim() ||
                      agentReportBody(bayanAgent).slice(0, 420) ||
                      dossier.executiveSummary ||
                      dossier.question
                    ).slice(0, 420);
                    setPosterOverride({
                      citation: `Agent 07 · ${bayanAgent.personaName}`,
                      subtitle: (bayanAgent.arabicReference || bayanAgent.roleBadge || dossier.question).slice(0, 72),
                      arabic,
                      translation,
                      lang,
                      shareTitle: `${bayanAgent.title} · Dragon Dawwa`,
                      filename: `open-passage-agent-7-${dossier.id.slice(0, 10)}.png`,
                    });
                    setPosterOpen(true);
                  }}
                  style={{
                    backgroundColor: '#073C30',
                    color: '#F9E7B9',
                    borderColor: 'rgba(212,175,55,0.45)',
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                  <span>{t.menuShareArtPoster}</span>
                </button>
                {!sourcesOnly && (
                  <button
                    type="button"
                    data-testid="listen-full-bayan-btn"
                    title={
                      labelLang === 'ta'
                        ? 'முழு பயான் (கார்டு A) — ஏஜென்ட் 07 தொகுப்பு அல்ல'
                        : labelLang === 'si'
                          ? 'සම්පූර්ණ බයාන් (කාඩ් A) — නියෝජිත 07 සංශ්ලේෂණය නොවේ'
                          : 'Full Bayan (Card A master) — not Agent 07 card synthesis'
                    }
                    onClick={() => {
                      // Expand Card A if minimized, then start Bayan (play-path owns expand).
                      // Distinct from Agent 07 card Listen (own synthesis VO).
                      const pathBtn = document.querySelector(
                        '[data-testid="play-path-bayan-btn"]',
                      ) as HTMLButtonElement | null;
                      if (pathBtn) {
                        pathBtn.click();
                        return;
                      }
                      document
                        .getElementById('studio-pack-card-bayan')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    style={{
                      backgroundColor: '#ECFDF5',
                      color: '#065F46',
                      borderColor: '#A7F3D0',
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer"
                  >
                    <Headphones className="h-3.5 w-3.5" aria-hidden />
                    <span>
                      {labelLang === 'ta'
                        ? 'முழு பயானை இயக்கு'
                        : labelLang === 'si'
                          ? 'සම්පූර්ණ බයාන් වාදනය'
                          : 'Play full Bayan'}
                    </span>
                  </button>
                )}
                {sourcesOnly && onRetrySynthesis && (
                  <button
                    type="button"
                    data-testid="retry-seven-agent-synthesis-bayan-btn"
                    onClick={onRetrySynthesis}
                    style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#073C30] px-3 py-1.5 text-[12px] font-bold cursor-pointer"
                    title={dossier.synthesisFailDetail || dossier.synthesisFailCode || undefined}
                  >
                    {labelLang === 'ta'
                      ? 'தொகுப்பை மீண்டும் முயலுங்கள்'
                      : labelLang === 'si'
                        ? 'සංශ්ලේෂණය නැවත උත්සාහ කරන්න'
                        : 'Retry Synthesis'}
                    {dossier.synthesisFailCode ? ` · ${dossier.synthesisFailCode}` : ''}
                  </button>
                )}
              </div>
            </div>

            <p
              lang={lang}
              data-testid="bayan-executive-headline"
              style={{ color: '#073C30' }}
              className="mt-4 text-base font-extrabold leading-snug sm:text-lg"
            >
              {bayanAgent.executiveHeadline || dossier.verdictHeadline}
            </p>

            <div className="mt-4 space-y-3" data-testid="islamic-bayan-sections">
              {(
                [
                  {
                    id: 'opening',
                    title:
                      labelLang === 'ta'
                        ? 'திறப்பு அழைப்பும் ஆன்மீகத் தொடக்கமும்'
                        : labelLang === 'si'
                          ? 'ආරම්භක ආයාචනය සහ ආධ්‍යාත්මික ඇමතුම'
                          : 'Opening Invocation & Spiritual Hook',
                    body:
                      dossier.islamicBayan?.openingInvocation ||
                      bayanAgent.detailedAnalysis?.split(/\n\n+/)[0] ||
                      bayanAgent.summary,
                  },
                  {
                    id: 'anchor',
                    title:
                      labelLang === 'ta'
                        ? 'குர்ஆன் & நபிமொழி நங்கூரம்'
                        : labelLang === 'si'
                          ? 'කුර්ආන් සහ නබිවදන් නංගුරම'
                          : 'Qur’anic & Prophetic Anchor',
                    body: dossier.islamicBayan?.quranicPropheticAnchor || '',
                  },
                  {
                    id: 'hikmah',
                    title:
                      labelLang === 'ta'
                        ? 'நடைமுறை ஃபிக்ஹ் & ஹிக்மா'
                        : labelLang === 'si'
                          ? 'ප්‍රායෝගික ෆික්හ් සහ හික්මා'
                          : 'Practical Fiqh & Higher Wisdom (Hikmah & Maqasid)',
                    body: dossier.islamicBayan?.fiqhHikmah || '',
                  },
                  {
                    id: 'naseehah',
                    title:
                      labelLang === 'ta'
                        ? 'நவீன முன்னோடியும் நஸீஹாவும்'
                        : labelLang === 'si'
                          ? 'නවීන දැක්ම සහ නසීහා'
                          : 'Modern Foresight & Call to Action (Naseehah)',
                    body:
                      dossier.islamicBayan?.modernForesightNaseehah ||
                      bayanAgent.keyPoints.slice(0, 2).join(' '),
                  },
                ] as const
              )
                .map(section => ({
                  ...section,
                  // Strip EL delivery tags for reading view; dossier originals stay tagged for TTS.
                  body: cleanSpeakableBayanText(section.body),
                }))
                .filter(section => section.body.trim().length > 0)
                .map(section => (
                  <section
                    key={section.id}
                    data-testid={`bayan-section-${section.id}`}
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E5DEC9',
                    }}
                    className="rounded-xl border px-3.5 py-3"
                  >
                    <h5
                      style={{ color: '#B45309' }}
                      className="text-[10px] font-extrabold uppercase tracking-wider"
                    >
                      {section.title}
                    </h5>
                    <p lang={lang} style={{ color: '#1C1917' }} className="mt-1.5 text-sm leading-relaxed">
                      {section.body}
                    </p>
                  </section>
                ))}
            </div>

            {bayanAgent.keyPoints.length > 0 && (
              <ul
                lang={lang}
                className="mt-3 space-y-1.5 text-xs leading-relaxed sm:text-[13px]"
              >
                {bayanAgent.keyPoints.map((pt, idx) => (
                  <li
                    key={idx}
                    style={{
                      backgroundColor: '#FAF8F3',
                      color: '#292524',
                      borderColor: '#EFECE4',
                    }}
                    className="flex items-start gap-2.5 rounded-xl border px-3 py-2"
                  >
                    <span className="mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-mono text-[10px] font-extrabold text-emerald-900">
                      {idx + 1}
                    </span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        )}
      {/* 3. Modern Science foresight + 7-Specialist matrix (tier 4) */}
      <section
        data-testid="modern-science-foresight-card"
        style={{
          background: 'linear-gradient(135deg, #FFFDF9 0%, #FAF6EC 55%, #F3EFE2 100%)',
          color: '#1C1917',
          borderColor: '#E2D5B5',
        }}
        className="rounded-3xl border p-5 shadow-sm sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            style={{
              backgroundColor: '#FFFBEB',
              color: '#78350F',
              borderColor: '#F59E0B',
            }}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-extrabold tracking-wide shadow-2xs"
          >
            <FlaskConical className="h-3.5 w-3.5 text-[#B45309]" aria-hidden />
            <span>{dossier.scienceForesight.badge}</span>
          </span>

          {!sourcesOnly && (
          <button
            type="button"
            data-testid="science-card-listen-btn"
            onClick={handlePlayScienceSpotlight}
            style={{
              backgroundColor: isSciencePlaying || isScienceLoading ? '#D4AF37' : '#073C30',
              color: isSciencePlaying || isScienceLoading ? '#031812' : '#FFFFFF',
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-2xs cursor-pointer"
          >
            {isScienceLoading ? (
              <AudioLoadingSpinner size={14} />
            ) : isSciencePlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current text-[#D4AF37]" aria-hidden />
            )}
            <span>
              {isScienceLoading
                ? loadingText
                : isSciencePlaying
                  ? t.pause
                  : `${listenLabel} (${langLabel})`}
            </span>
          </button>
          )}
        </div>

        <h3
          lang={lang}
          style={{ color: '#0F2922' }}
          className="mt-3 font-display text-lg font-extrabold sm:text-xl"
        >
          {dossier.scienceForesight.headline}
        </h3>
        <p
          lang={lang}
          style={{ color: '#44403C' }}
          className="mt-1.5 text-sm leading-relaxed"
        >
          {dossier.scienceForesight.summary}
        </p>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {dossier.scienceForesight.empiricalPillars.map((pillar, idx) => {
            const accent = PILLAR_ACCENTS[idx % PILLAR_ACCENTS.length];
            return (
              <div
                key={idx}
                data-testid={`science-pillar-${idx + 1}`}
                style={{
                  backgroundColor: '#FFFFFF',
                  color: '#1C1917',
                  borderColor: '#E7E0D0',
                  borderTopWidth: '4px',
                  borderTopColor: accent.stripeHex,
                }}
                className="flex flex-col justify-between rounded-2xl border p-4 shadow-xs"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span
                      style={{
                        backgroundColor: accent.badgeBg,
                        color: accent.badgeText,
                      }}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold"
                    >
                      0{idx + 1}
                    </span>
                    <h4
                      lang={lang}
                      style={{ color: accent.domainColor }}
                      className="text-xs font-extrabold uppercase tracking-wide"
                    >
                      {pillar.domain}
                    </h4>
                  </div>
                  <p
                    lang={lang}
                    style={{ color: '#292524' }}
                    className="mt-2.5 text-xs leading-relaxed sm:text-[13px]"
                  >
                    {pillar.finding}
                  </p>
                </div>

                <div
                  style={{
                    backgroundColor: accent.boxBg,
                    borderColor: accent.boxBorder,
                  }}
                  className="mt-3.5 rounded-xl border p-3"
                >
                  <p
                    style={{ color: accent.boxTitle }}
                    className="text-[10px] font-extrabold uppercase tracking-wider"
                  >
                    ✦ {t.oneStepAheadLabel}
                  </p>
                  <p
                    lang={lang}
                    style={{ color: accent.boxText }}
                    className="mt-1 text-xs font-medium leading-snug"
                  >
                    {pillar.oneStepAheadNote}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <p
          lang={lang}
          style={{
            backgroundColor: '#FFFFFF',
            color: '#44403C',
            borderColor: '#E5DEC9',
          }}
          className="mt-4 rounded-xl border px-4 py-2.5 text-xs italic"
        >
          {dossier.scienceForesight.methodologicalNote}
        </p>
      </section>

      {/* 3. Specialist Agent Result Cards — distinct lenses; collapse empty specialists */}
      <section className="space-y-4">
        <div
          style={{
            backgroundColor: '#FFFFFF',
            color: '#1C1917',
            borderColor: '#E5DEC9',
          }}
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-5 py-3.5 shadow-2xs"
        >
          <div>
            <p
              style={{ color: '#B45309' }}
              className="text-[11px] font-extrabold uppercase tracking-widest"
            >
              ✦ {t.specialistMatrixLabel}
            </p>
            <h3
              style={{ color: '#1C1917' }}
              className="font-display text-lg font-bold sm:text-xl"
            >
              {t.individualFindingsLabel} ({langLabel})
            </h3>
          </div>
          <span
            data-testid="seven-agent-visible-count"
            style={{
              backgroundColor: '#ECFDF5',
              color: '#065F46',
              borderColor: '#A7F3D0',
            }}
            className="rounded-full border px-3.5 py-1 text-xs font-extrabold"
          >
            {visibleAgents.length} / {dossier.agents.length} {t.agentsWithFindingsLabel}
          </span>
        </div>

        <div
          id="seven-agent-cards-grid"
          data-testid="seven-agent-cards-grid"
          className="grid scroll-mt-16 grid-cols-1 gap-4 lg:grid-cols-2"
        >
          {specialistAgents.map(agent => {
            const spec = agentVisualSpec(agent.agentId);
            const Icon = spec.Icon;
            const agentSid = `${sessionPrefix}agent-${agent.agentNumber}`;
            const isAgentPlaying = lineTts.isPlayingSession(agentSid);
            const isAgentLoading = lineTts.isLoadingSession(agentSid);
            const isSpotlight = Boolean(agent.isScienceSpotlight);
            const reportBody = agentReportBody(agent);
            const headline = agent.executiveHeadline?.trim() || agent.verdictBadge;
            const isAgentOpen = openSpecialistAgents.has(agent.agentNumber);
            const toggleAgentOpen = () => {
              setOpenSpecialistAgents(prev => {
                const next = new Set(prev);
                if (next.has(agent.agentNumber)) next.delete(agent.agentNumber);
                else next.add(agent.agentNumber);
                return next;
              });
            };

            return (
              <article
                key={`${agent.agentId}-${agent.agentNumber}`}
                data-testid={`specialist-agent-card-${agent.agentNumber}`}
                data-agent-report="full-dossier"
                data-agent-expanded={isAgentOpen ? 'true' : 'false'}
                style={{
                  backgroundColor: isSpotlight ? '#FFFDF9' : '#FFFFFF',
                  color: '#1C1917',
                  borderColor: '#E5DEC9',
                  borderLeftWidth: '4px',
                  borderLeftColor: spec.accentHex,
                }}
                className={`flex flex-col justify-between rounded-2xl border p-4 shadow-xs transition sm:p-5 ${
                  isSpotlight ? 'lg:col-span-2' : ''
                }`}
              >
                <div>
                  {/* Agent Card Top Header */}
                  <div
                    style={{ borderColor: '#F3EFE6' }}
                    className="flex flex-wrap items-start justify-between gap-2 border-b pb-3"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        style={{
                          backgroundColor: spec.iconBg,
                          color: spec.iconText,
                        }}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-2xs"
                      >
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      <div>
                        <h4
                          lang={lang}
                          style={{ color: '#1C1917' }}
                          className="font-display text-sm font-extrabold sm:text-base"
                        >
                          {agent.title}
                        </h4>
                        <p style={{ color: '#57534E' }} className="text-xs font-medium">
                          {agent.personaName} ·{' '}
                          <span style={{ color: spec.accentHex }} className="font-semibold">
                            {agent.roleBadge}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <span
                        style={{
                          backgroundColor: spec.badgeBg,
                          color: spec.badgeText,
                          borderColor: spec.badgeBorder,
                        }}
                        className="rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold"
                        data-testid={`agent-${agent.agentNumber}-evidence-status`}
                      >
                        {formatAgentEvidenceLabel(agent, labelLang)}
                      </span>
                      <button
                        type="button"
                        data-testid={`share-agent-${agent.agentNumber}-art-poster-btn`}
                        aria-label={`${t.menuShareArtPoster} · ${agent.personaName}`}
                        title={t.menuShareArtPoster}
                        onClick={event => {
                          event.stopPropagation();
                          const arabic = (agent.arabicQuote || '').trim();
                          const translation = (
                            agent.executiveHeadline?.trim() ||
                            reportBody.slice(0, 420) ||
                            dossier.executiveSummary ||
                            dossier.question
                          ).slice(0, 420);
                          setPosterOverride({
                            citation: `Agent ${String(agent.agentNumber).padStart(2, '0')} · ${agent.personaName}`,
                            subtitle: (agent.arabicReference || agent.roleBadge || dossier.question).slice(0, 72),
                            arabic,
                            translation,
                            lang,
                            shareTitle: `${agent.title} · Dragon Dawwa`,
                            filename: `open-passage-agent-${agent.agentNumber}-${dossier.id.slice(0, 10)}.png`,
                          });
                          setPosterOpen(true);
                        }}
                        style={{
                          backgroundColor: '#073C30',
                          color: '#F9E7B9',
                          borderColor: 'rgba(212,175,55,0.45)',
                        }}
                        className="inline-flex min-h-8 min-w-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                        <span>{t.menuShareArtPoster}</span>
                      </button>
                      {!sourcesOnly && (
                        <button
                          type="button"
                          data-testid={`listen-agent-${agent.agentNumber}-btn`}
                          aria-label={
                            isAgentLoading
                              ? loadingText
                              : isAgentPlaying
                                ? t.pause
                                : `${listenThisAgentLabel} · ${agent.personaName}`
                          }
                          title={
                            isAgentLoading
                              ? loadingText
                              : isAgentPlaying
                                ? t.pause
                                : `${listenThisAgentLabel} (${langLabel})`
                          }
                          onClick={event => {
                            event.stopPropagation();
                            handlePlayAgent(agent);
                          }}
                          style={{
                            backgroundColor: isAgentPlaying || isAgentLoading ? '#FEF3C7' : '#FAF7F0',
                            color: isAgentPlaying || isAgentLoading ? '#78350F' : '#073C30',
                            borderColor: isAgentPlaying || isAgentLoading ? '#F59E0B' : '#D6C8A9',
                          }}
                          className="inline-flex min-h-8 min-w-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                        >
                          {isAgentLoading ? (
                            <AudioLoadingSpinner size={12} className="text-[#B45309]" />
                          ) : isAgentPlaying ? (
                            <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                          ) : (
                            <Play className="h-3.5 w-3.5 fill-current text-[#B45309]" aria-hidden />
                          )}
                          <span>{isAgentPlaying ? t.pause : listenThisAgentLabel}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Executive Headline + Verdict (always visible); body expands on click */}
                  <button
                    type="button"
                    data-testid={`toggle-agent-${agent.agentNumber}-btn`}
                    aria-expanded={isAgentOpen}
                    onClick={toggleAgentOpen}
                    className="mt-2.5 flex w-full items-start justify-between gap-2 rounded-xl text-left transition hover:bg-[#FAF7F0]/80"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <span
                        style={{
                          backgroundColor: spec.badgeBg,
                          color: spec.badgeText,
                          borderColor: spec.badgeBorder,
                        }}
                        className="inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider"
                      >
                        {agent.verdictBadge}
                      </span>
                      {headline && (
                        <p
                          lang={lang}
                          data-testid={`agent-${agent.agentNumber}-executive-headline`}
                          style={{ color: '#073C30' }}
                          className="text-sm font-extrabold leading-snug sm:text-[15px]"
                        >
                          {headline}
                        </p>
                      )}
                    </div>
                    {isAgentOpen ? (
                      <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-[#78716C]" aria-hidden />
                    ) : (
                      <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-[#78716C]" aria-hidden />
                    )}
                  </button>

                  {isAgentOpen && (
                  <>
                  {/* Arabic / Original Scripture Blockquote + locator badge */}
                  {agent.arabicQuote && (
                    <blockquote
                      lang="ar"
                      dir="rtl"
                      data-testid={`agent-${agent.agentNumber}-primary-quote`}
                      style={{
                        backgroundColor: '#FAF6EC',
                        color: '#1C1917',
                        borderColor: '#E5DEC9',
                      }}
                      className="mt-3 rounded-xl border p-3.5"
                    >
                      <p
                        style={{ color: '#1C1917' }}
                        className="arabic text-lg font-bold leading-loose sm:text-xl"
                      >
                        « {agent.arabicQuote} »
                      </p>
                      {agent.arabicReference && (
                        <p
                          dir="ltr"
                          data-testid={`agent-${agent.agentNumber}-locator`}
                          style={{ color: '#78350F' }}
                          className="mt-1 text-left font-mono text-[11px] font-semibold"
                        >
                          ✦ {agent.arabicReference}
                        </p>
                      )}
                    </blockquote>
                  )}

                  {/* Detailed multi-paragraph scholarly analysis */}
                  <div
                    lang={lang}
                    data-testid={`agent-${agent.agentNumber}-detailed-analysis`}
                    style={{ color: '#1C1917' }}
                    className="mt-3 space-y-2 text-sm leading-relaxed"
                  >
                    {reportBody.split(/\n\n+/).map((para, idx) => (
                      <p key={idx} className={idx === 0 ? 'font-semibold' : 'font-medium text-[#292524]'}>
                        {para}
                      </p>
                    ))}
                  </div>

                  {/* Structured Key Evidence Points */}
                  <ul
                    lang={lang}
                    data-testid={`agent-${agent.agentNumber}-key-evidence`}
                    className="mt-2.5 space-y-1.5 text-xs leading-relaxed sm:text-[13px]"
                  >
                    {agent.keyPoints.map((pt, idx) => (
                      <li
                        key={idx}
                        style={{
                          backgroundColor: '#FAF8F3',
                          color: '#292524',
                          borderColor: '#EFECE4',
                        }}
                        className="flex items-start gap-2.5 rounded-xl border px-3 py-2"
                      >
                        <span
                          style={{
                            backgroundColor: spec.badgeBg,
                            color: spec.badgeText,
                          }}
                          className="mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-extrabold"
                        >
                          {idx + 1}
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>

                {/* Citations Footer */}
                <div
                  style={{ borderColor: '#F3EFE6' }}
                  className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t pt-2.5"
                >
                  {agent.citations.map(cite => (
                    <span
                      key={cite}
                      style={{
                        backgroundColor: '#FAF7F0',
                        color: '#57534E',
                        borderColor: '#E5DEC9',
                      }}
                      className="rounded-full border px-2.5 py-0.5 text-[10px] font-semibold"
                    >
                      ✦ {cite}
                    </span>
                  ))}
                </div>
                  </>
                  )}
                </div>
              </article>
            );
          })}
        </div>


      </section>

      </div>
      )}

      <SharePosterModal
        open={posterOpen}
        onClose={() => {
          setPosterOpen(false);
          setPosterOverride(null);
        }}
        payload={posterOverride ?? researchPosterPayload}
      />
    </div>
  );
}
