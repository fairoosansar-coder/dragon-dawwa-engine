import { useEffect } from 'react';
import {
  BookOpen,
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { setAudioPlaybackRate } from '../lib/audio.ts';
import { splitTextIntoSpeechLines, useLineByLineTts } from '../lib/lineByLineTts.ts';
import { useStored } from '../lib/store.tsx';
import { AudioLoadingSpinner, loadingAudioLabel } from './AudioLoadingSpinner.tsx';
import {
  HADITH_PLAYBACK_SPEEDS,
  HADITH_VOICE_PROFILES,
  resolveHadithVoiceProfile,
  type HadithPlaybackSpeed,
  type HadithSpeechLang,
  type HadithVoiceProfileId,
} from '../shared/hadithVoices.ts';
import { wallEncyclopediaMatn } from '../shared/wallHadithNarration.ts';
import { segmentHadithRecord } from '../shared/hadithSegmentation.ts';
import { LANGUAGE_NAMES, type Lang } from '../shared/sources.ts';

export type ActiveHadithSpeechPart = 'arabic' | 'translation' | 'explanation' | 'lessons' | null;
export type HadithTtsScopeMode = 'matn' | 'full';

export function HadithVoiceBar({
  hadithKey,
  arabicText,
  translationText,
  explanationText,
  lessonsList,
  lang,
  variant = 'light',
  wallArabicNarration = false,
  encyclopediaWallShare = false,
  compact = false,
  onActivePartChange,
  onActiveLineChange,
}: {
  hadithKey: string;
  arabicText?: string | null;
  translationText?: string | null;
  explanationText?: string | null;
  lessonsList?: string[] | null;
  lang: Lang;
  variant?: 'light' | 'dark' | 'wall';
  wallArabicNarration?: boolean;
  encyclopediaWallShare?: boolean;
  compact?: boolean;
  onActivePartChange?: (part: ActiveHadithSpeechPart) => void;
  onActiveLineChange?: (info: {
    part: ActiveHadithSpeechPart;
    lineIndex: number;
    lineText: string | null;
  }) => void;
}) {
  const [voiceProfile, setVoiceProfile] = useStored<HadithVoiceProfileId>(
    'kf-hadith-voice-profile',
    'tariq',
  );
  const [speed, setSpeed] = useStored<HadithPlaybackSpeed>('kf-hadith-voice-speed', 1);
  const [ttsMode, setTtsMode] = useStored<HadithTtsScopeMode>(
    wallArabicNarration ? 'kf-wall-hadith-tts-mode' : 'kf-hadith-tts-mode',
    wallArabicNarration ? 'full' : 'matn',
  );

  const segmented = segmentHadithRecord({
    arabic: arabicText,
    text: translationText,
    lang,
  });
  const fullArabic = (arabicText ?? '').trim();
  const fullTranslation = (translationText ?? '').trim();
  const core = wallArabicNarration && encyclopediaWallShare
    ? wallEncyclopediaMatn(fullArabic, fullTranslation, lang)
    : { arabic: segmented.audio_targets.elevenlabs_short, translation: segmented.audio_targets.translation_short };
  const hasSeparatedChain = Boolean(
    segmented.arabic.isnad || segmented.translation.companion_attribution ||
    (encyclopediaWallShare && (core.arabic !== fullArabic || core.translation !== fullTranslation)),
  );

  const sessionPrefix = `hadith-v4:${wallArabicNarration ? 'faith-wall:' : ''}${hadithKey}:`;
  const arSessionId = `${sessionPrefix}arabic`;
  const trSessionId = `${sessionPrefix}translation`;
  const exSessionId = `${sessionPrefix}explanation`;
  const lsSessionId = `${sessionPrefix}lessons`;
  const bothSessionId = `${sessionPrefix}both`;

  const lineTts = useLineByLineTts(sessionPrefix);

  const parts = ['arabic', 'translation', 'explanation', 'lessons'] as const;
  const selectedPart = parts.find(part =>
    lineTts.sessionId === `${sessionPrefix}${part}` || lineTts.sessionId === `${bothSessionId}-${part}`,
  ) ?? null;
  const activePart = lineTts.active ? selectedPart : null;
  const inFullReading = Boolean(lineTts.sessionId?.startsWith(`${bothSessionId}-`));
  useEffect(() => {
    onActivePartChange?.(activePart);
    onActiveLineChange?.({
      part: activePart,
      lineIndex: lineTts.currentIndex,
      lineText: lineTts.currentLineText,
    });
  }, [activePart, lineTts.currentIndex, lineTts.currentLineText, onActivePartChange, onActiveLineChange]);

  const arabicClean = ttsMode === 'matn' && core.arabic ? core.arabic.trim() : fullArabic;
  const translationClean = ttsMode === 'matn' && core.translation ? core.translation.trim() : fullTranslation;
  const explanationClean = (explanationText ?? '').trim();
  const lessonsClean = (lessonsList ?? []).map(s => s.trim()).filter(Boolean).join('\n');

  const profile = resolveHadithVoiceProfile(voiceProfile);
  const langName = LANGUAGE_NAMES[lang]?.native ?? 'English';

  const changeScope = (nextMode: HadithTtsScopeMode) => {
    if (nextMode === ttsMode) return;
    if (wallArabicNarration && lineTts.active && !inFullReading) lineTts.stop();
    setTtsMode(nextMode);
  };

  const handleSpeedChange = (nextSpeed: HadithPlaybackSpeed) => {
    setSpeed(nextSpeed);
    setAudioPlaybackRate(nextSpeed);
  };

  function readingInput(text: string, speechLang: HadithSpeechLang) {
    return wallArabicNarration && speechLang === 'ar'
      ? { text, wallHadithArabic: true }
      : { lines: splitTextIntoSpeechLines(text) };
  }

  const togglePart = async (
    targetSessionId: string,
    textToRead: string,
    speechLang: HadithSpeechLang,
    onComplete?: () => void,
  ) => {
    if (!textToRead.trim()) return;
    if (lineTts.sessionId === targetSessionId && lineTts.status === 'playing') {
      lineTts.pause();
      return;
    }
    if (lineTts.sessionId === targetSessionId && lineTts.status === 'paused') {
      await lineTts.jumpToLine(Math.max(0, lineTts.currentIndex));
      return;
    }
    setAudioPlaybackRate(speed);
    await lineTts.start({
      sessionId: targetSessionId,
      requireNarration: true,
      ...readingInput(textToRead, speechLang),
      lang: speechLang,
      voiceProfile: profile.id,
      speed,
      onComplete,
    });
  };

  const handlePlayArabic = () => void togglePart(arSessionId, arabicClean, 'ar');

  const handlePlayTranslation = () => void togglePart(trSessionId, translationClean, lang);

  const handlePlayExplanation = () => void togglePart(exSessionId, explanationClean, lang);

  const handlePlayLessons = () => void togglePart(lsSessionId, lessonsClean, lang);

  const handlePlayBoth = async () => {
    if (inFullReading && lineTts.status === 'playing') {
      lineTts.pause();
      return;
    }
    const sections = [
      { part: 'arabic', text: wallArabicNarration ? fullArabic : arabicClean, lang: 'ar' as const },
      { part: 'translation', text: wallArabicNarration ? fullTranslation : translationClean, lang },
      { part: 'explanation', text: explanationClean, lang },
      { part: 'lessons', text: lessonsClean, lang },
    ].filter(section => section.text);
    const readSection = async (index: number, startIndex = 0) => {
      const section = sections[index];
      if (!section) return;
      await lineTts.start({
        sessionId: `${bothSessionId}-${section.part}`,
        requireNarration: true,
        ...readingInput(section.text, section.lang),
        lang: section.lang,
        voiceProfile: profile.id,
        speed,
        startIndex,
        onComplete: () => void readSection(index + 1),
      });
    };
    setAudioPlaybackRate(speed);
    if (inFullReading && lineTts.status === 'paused') {
      const sectionIndex = sections.findIndex(section => section.part === selectedPart);
      await readSection(Math.max(0, sectionIndex), Math.max(0, lineTts.currentSourceIndex));
    } else {
      await readSection(0);
    }
  };

  const isDark = variant === 'dark';
  const isArPlaying = lineTts.isPlayingSession(arSessionId);
  const isArLoading = lineTts.isLoadingSession(arSessionId);
  const isTrPlaying = lineTts.isPlayingSession(trSessionId);
  const isTrLoading = lineTts.isLoadingSession(trSessionId);
  const isExPlaying = lineTts.isPlayingSession(exSessionId);
  const isExLoading = lineTts.isLoadingSession(exSessionId);
  const isLsPlaying = lineTts.isPlayingSession(lsSessionId);
  const isLsLoading = lineTts.isLoadingSession(lsSessionId);
  const isBothPlaying = inFullReading && lineTts.isPlaying;
  const isBothLoading = inFullReading && lineTts.isLoadingAudio;
  const sectionLabel = { arabic: 'Arabic', translation: 'Translation', explanation: 'Explanation', lessons: 'Lesson' };
  const loadingText = loadingAudioLabel(lang);

  return (
    <div
      data-testid="hadith-voice-selector"
      data-hadith-voice-bar={hadithKey}
      data-voice-surface={variant}
      style={variant === 'wall' ? undefined : {
        backgroundColor: isDark ? 'rgba(4, 27, 20, 0.88)' : '#F8F5EC',
        color: isDark ? '#FBF9F5' : '#1C1917',
      }}
      className={`rounded-2xl border p-3 transition ${
        isDark
          ? 'border-[#E7C98A]/35 bg-[#041B14]/85 text-[#FBF9F5]'
          : 'border-[#0E382B]/15 bg-[#F8F5EC] text-stone-900'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            style={variant === 'wall' ? undefined : {
              backgroundColor: isDark ? 'rgba(231, 201, 138, 0.18)' : '#073C30',
              color: '#F9E7B9',
            }}
            className="voice-label inline-flex items-center gap-1 rounded-full border border-[#D4AF37]/45 px-2.5 py-0.5 text-[11px] font-bold tracking-wide"
          >
            <Sparkles className="h-3 w-3 text-[#D4AF37]" aria-hidden />
            <span>Hadith narration</span>
          </span>

          {!compact && (translationClean || explanationClean || lessonsClean) && (
            <label className="inline-flex items-center gap-1.5 text-xs font-medium">
              <span>Translation voice</span>
              <select
                data-testid="hadith-voice-profile-select"
                aria-label="Preferred translation voice"
                value={profile.id}
                onChange={e => setVoiceProfile(e.target.value as HadithVoiceProfileId)}
                style={variant === 'wall' ? undefined : {
                  backgroundColor: isDark ? '#0A3528' : '#FFFFFF',
                  color: isDark ? '#FBF9F5' : '#1C1917',
                }}
                className={`rounded-xl border px-2.5 py-1 text-xs font-semibold outline-none ${
                  isDark
                    ? 'border-[#E7C98A]/40 bg-[#0A3528] text-[#FBF9F5]'
                    : 'border-stone-300 bg-white text-stone-900'
                }`}
              >
                {HADITH_VOICE_PROFILES.map(v => (
                  <option
                    key={v.id}
                    value={v.id}
                    style={{ backgroundColor: '#FFFFFF', color: '#1C1917' }}
                  >
                    {v.shortLabel}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Mode B (Matn Only) vs Mode A (Full Chain) + Speed Selector Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {hasSeparatedChain && (
            <div
              role="group"
              aria-label="Hadith recitation scope"
              data-testid="hadith-tts-mode-toggle"
              className="inline-flex items-center gap-0.5 rounded-xl border border-[#D4AF37]/35 bg-black/10 p-0.5"
            >
              <button
                type="button"
                data-testid="hadith-tts-mode-matn"
                aria-pressed={ttsMode === 'matn'}
                onClick={() => changeScope('matn')}
                style={variant === 'wall' ? undefined : {
                  backgroundColor: ttsMode === 'matn' ? '#073C30' : 'transparent',
                  color: ttsMode === 'matn' ? '#F9E7B9' : isDark ? '#FBF9F5' : '#1C1917',
                }}
                className="rounded-lg px-2 py-0.5 text-[11px] font-bold transition cursor-pointer"
                title="Mode B: Recite only the core Prophetic Matn (saves 40–60% voice quota)"
              >
                {lang === 'ta'
                  ? 'சுருக்கமான மத்ன் (Matn Only)'
                  : lang === 'si'
                    ? 'මූලික හදීස් පාඨය (Matn Only)'
                    : 'Matn Only'}
              </button>
              <button
                type="button"
                data-testid="hadith-tts-mode-full"
                aria-pressed={ttsMode === 'full'}
                onClick={() => changeScope('full')}
                style={variant === 'wall' ? undefined : {
                  backgroundColor: ttsMode === 'full' ? '#073C30' : 'transparent',
                  color: ttsMode === 'full' ? '#F9E7B9' : isDark ? '#FBF9F5' : '#1C1917',
                }}
                className="rounded-lg px-2 py-0.5 text-[11px] font-bold transition cursor-pointer"
                title="Mode A: Recite Full Narrator Chain (Isnad) + Prophetic Matn"
              >
                {lang === 'ta'
                  ? 'இஸ்னாத் + மத்ன் (Full Chain)'
                  : lang === 'si'
                    ? 'සම්පූර්ණ දාමය (Full Chain)'
                    : 'Full Chain (Isnad + Matn)'}
              </button>
            </div>
          )}

          <div
            role="group"
            aria-label="Playback speed"
            className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/30 bg-black/10 p-0.5"
          >
            {HADITH_PLAYBACK_SPEEDS.map(rate => {
              const active = speed === rate;
              return (
                <button
                  key={rate}
                  type="button"
                  data-testid={`hadith-voice-speed-${rate}`}
                  aria-pressed={active}
                  onClick={() => handleSpeedChange(rate)}
                  style={variant === 'wall' ? undefined : {
                    backgroundColor: active ? '#D4AF37' : 'transparent',
                    color: active ? '#041B14' : isDark ? '#FBF9F5' : '#1C1917',
                  }}
                  className="rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold transition cursor-pointer"
                >
                  {rate}x
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {arabicClean && !compact && (
        <p className="mt-2 text-xs leading-relaxed">Arabic uses a dedicated voice. Matching Qur’an verses may use a reciter’s recording.</p>
      )}
      <div className="voice-actions mt-2.5 flex flex-wrap items-center gap-2">
        {arabicClean && (
          <button
            type="button"
            data-testid="hadith-play-arabic-btn"
            aria-pressed={isArPlaying}
            aria-busy={isArLoading}
            onClick={handlePlayArabic}
            style={variant === 'wall' ? undefined : {
              backgroundColor:
                isArPlaying || isArLoading ? '#D4AF37' : isDark ? '#FBF9F5' : '#073C30',
              color:
                isArPlaying || isArLoading ? '#041B14' : isDark ? '#073C30' : '#FFFFFF',
            }}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-2xs transition cursor-pointer hover:opacity-95"
          >
            {isArLoading ? (
              <AudioLoadingSpinner size={14} />
            ) : isArPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
            )}
            <span>
              {isArLoading
                ? loadingText
                : isArPlaying
                  ? 'Pause Arabic (عربي)'
                  : 'Read Arabic (عربي)'}
            </span>
          </button>
        )}

        {translationClean && (
          <button
            type="button"
            data-testid="hadith-play-translation-btn"
            aria-pressed={isTrPlaying}
            aria-busy={isTrLoading}
            onClick={handlePlayTranslation}
            style={variant === 'wall' ? undefined : {
              backgroundColor:
                isTrPlaying || isTrLoading ? '#D4AF37' : isDark ? '#0E4D3B' : '#FFFFFF',
              color:
                isTrPlaying || isTrLoading ? '#041B14' : isDark ? '#FFFFFF' : '#073C30',
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold shadow-2xs transition cursor-pointer ${
              isDark ? 'border-[#E7C98A]/50' : 'border-[#073C30]/35'
            }`}
          >
            {isTrLoading ? (
              <AudioLoadingSpinner size={14} />
            ) : isTrPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
            ) : (
              <Volume2 className="h-3.5 w-3.5" aria-hidden />
            )}
            <span>
              {isTrLoading
                ? loadingText
                : isTrPlaying
                  ? `Pause ${langName}`
                  : `Read Translation (${langName})`}
            </span>
          </button>
        )}

        {explanationClean && (
          <button
            type="button"
            data-testid="hadith-play-explanation-btn"
            aria-pressed={isExPlaying}
            aria-busy={isExLoading}
            onClick={handlePlayExplanation}
            style={variant === 'wall' ? undefined : {
              backgroundColor:
                isExPlaying || isExLoading ? '#D4AF37' : isDark ? '#0E4D3B' : '#FFFFFF',
              color:
                isExPlaying || isExLoading ? '#041B14' : isDark ? '#FFFFFF' : '#073C30',
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold shadow-2xs transition cursor-pointer ${
              isDark ? 'border-[#E7C98A]/50' : 'border-[#073C30]/35'
            }`}
          >
            {isExLoading ? (
              <AudioLoadingSpinner size={14} />
            ) : isExPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
            ) : (
              <BookOpen className="h-3.5 w-3.5" aria-hidden />
            )}
            <span>
              {isExLoading
                ? loadingText
                : isExPlaying
                  ? `Pause Explanation`
                  : `Read Explanation (${langName})`}
            </span>
          </button>
        )}

        {lessonsClean && (
          <button
            type="button"
            data-testid="hadith-play-lessons-btn"
            aria-pressed={isLsPlaying}
            aria-busy={isLsLoading}
            onClick={handlePlayLessons}
            style={variant === 'wall' ? undefined : {
              backgroundColor:
                isLsPlaying || isLsLoading ? '#D4AF37' : isDark ? '#0E4D3B' : '#FFFFFF',
              color:
                isLsPlaying || isLsLoading ? '#041B14' : isDark ? '#FFFFFF' : '#073C30',
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold shadow-2xs transition cursor-pointer ${
              isDark ? 'border-[#E7C98A]/50' : 'border-[#073C30]/35'
            }`}
          >
            {isLsLoading ? (
              <AudioLoadingSpinner size={14} />
            ) : isLsPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
            )}
            <span>
              {isLsLoading
                ? loadingText
                : isLsPlaying
                  ? `Pause Lessons`
                  : `Read Lessons (${langName})`}
            </span>
          </button>
        )}

        {arabicClean && (translationClean || explanationClean || lessonsClean) && (
          <button
            type="button"
            data-testid="hadith-play-both-btn"
            aria-pressed={isBothPlaying}
            aria-busy={isBothLoading}
            onClick={() => void handlePlayBoth()}
            style={variant === 'wall' ? undefined : {
              backgroundColor:
                isBothPlaying || isBothLoading
                  ? '#D4AF37'
                  : isDark
                    ? 'rgba(231, 201, 138, 0.16)'
                    : '#EFE9DA',
              color:
                isBothPlaying || isBothLoading
                  ? '#041B14'
                  : isDark
                    ? '#F9E7B9'
                    : '#073C30',
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/50 px-3.5 py-1.5 text-xs font-bold transition cursor-pointer hover:border-[#D4AF37]"
          >
            {isBothLoading ? (
              <AudioLoadingSpinner size={14} />
            ) : isBothPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
            ) : (
              <Headphones className="h-3.5 w-3.5" aria-hidden />
            )}
            <span>
              {isBothLoading
                ? loadingText
                : isBothPlaying
                  ? 'Pause reading'
                  : 'Read all sections'}
            </span>
          </button>
        )}
      </div>

      {lineTts.status === 'failed' && (
        <p role="status" className="mt-2 text-sm">
          {selectedPart ? sectionLabel[selectedPart] : 'Hadith'} narration is unavailable. Select a reading button to retry.
        </p>
      )}
      {lineTts.active && (
        <div
          data-testid="line-tts-progress-strip"
          style={variant === 'wall' ? undefined : {
            backgroundColor: isDark ? 'rgba(3, 24, 18, 0.85)' : '#FFFFFF',
            color: isDark ? '#F9E7B9' : '#073C30',
          }}
          className="voice-progress mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/40 px-3 py-1.5 text-xs"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="voice-progress-dot inline-flex h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500" />
            <span className="font-mono text-[11px] font-bold">
              Reading Line {lineTts.currentIndex + 1} of {lineTts.lines.length}
            </span>
            {lineTts.nextLineReady && (
              <span className="voice-next-ready rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Next line ready
              </span>
            )}
            {lineTts.currentLineText && (
              <span className="hidden truncate text-[11px] opacity-80 sm:inline">
                — “{lineTts.currentLineText}”
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Previous line"
              disabled={lineTts.currentIndex <= 0}
              onClick={() => void lineTts.jumpToLine(lineTts.currentIndex - 1)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-stone-300/60 disabled:opacity-40 cursor-pointer"
            >
              <SkipBack className="h-3 w-3" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Next line"
              disabled={lineTts.currentIndex + 1 >= lineTts.lines.length}
              onClick={() => void lineTts.jumpToLine(lineTts.currentIndex + 1)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-stone-300/60 disabled:opacity-40 cursor-pointer"
            >
              <SkipForward className="h-3 w-3" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Stop reading"
              onClick={() => lineTts.stop()}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-red-300/60 text-red-600 cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
