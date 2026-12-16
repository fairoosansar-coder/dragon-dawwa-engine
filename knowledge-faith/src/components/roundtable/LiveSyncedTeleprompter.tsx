import type { ReactNode } from 'react';
import type { Lang } from '../../shared/sources.ts';
import './bayan-stage.css';
import type { StudioCueMarkerKind } from '../../shared/research/comparative.ts';
import { BayanBreezeWave } from './BayanBreezeWave.tsx';
import { StudioAcousticVisualizer } from './StudioAcousticVisualizer.tsx';
import {
  containsArabicScript,
  splitArabicSpans,
  vernacularLang,
} from './scriptDisplay.ts';

export {
  containsArabicScript,
  containsSinhalaScript,
  containsTamilScript,
  splitArabicSpans,
  vernacularLang,
} from './scriptDisplay.ts';

export interface TeleprompterChapterPill {
  id: string;
  label: string;
}

export interface LiveSyncedTeleprompterProps {
  mode: 'podcast' | 'bayan';
  badgeHeading: string;
  speakerName: string;
  speakerRole?: string;
  emblem?: ReactNode;
  getAudioSource?: () => HTMLAudioElement | null;
  lang?: Lang;
  chapterTitle?: string;
  lineText: string;
  nextLineText?: string;
  nextSpeakerName?: string;
  speechIndex: number;
  speechCount: number;
  isPlaying: boolean;
  /** 12-segment timeline seek → absolute speech/source index. */
  onSeekIndex?: (index: number) => void;
  chapterPills?: TeleprompterChapterPill[];
  activeChapterId?: string;
  onChapterClick?: (id: string) => void;
  /** Optional icon slot (speaker glyph). */
  icon?: ReactNode;
  /** Goosebump cue pulse for Harmonic Silk Ribbon. */
  cuePulse?: StudioCueMarkerKind | null;
  className?: string;
  testId?: string;
}

/**
 * Live Synced TTS Teleprompter & Equalizer — fills the dark emerald stage right pane
 * for Card B Podcast and Card A Bayan (lg:col-span-7).
 */
export function LiveSyncedTeleprompter(props: LiveSyncedTeleprompterProps) {
  const {
    mode,
    badgeHeading,
    speakerName,
    speakerRole,
    emblem,
    getAudioSource,
    lang = 'en',
    chapterTitle,
    lineText,
    nextLineText,
    nextSpeakerName,
    speechIndex,
    speechCount,
    isPlaying,
    onSeekIndex,
    chapterPills = [],
    activeChapterId,
    onChapterClick,
    icon,
    cuePulse = null,
    className = '',
    testId = mode === 'bayan' ? 'bayan-live-teleprompter' : 'podcast-live-teleprompter',
  } = props;

  const copy = lang === 'si'
    ? { next: 'ඊළඟට', line: 'පේළිය', timeline: 'වාදන කාලරේඛාව', jump: 'කොටසට යන්න', idle: 'ආරම්භ කිරීමට වාදනය ඔබන්න.' }
    : lang === 'ta'
      ? { next: 'அடுத்து', line: 'வரி', timeline: 'ஒலிபரப்பு காலவரிசை', jump: 'பகுதிக்குச் செல்லவும்', idle: 'தொடங்க இயக்கவும்.' }
      : { next: 'Next', line: 'Line', timeline: 'Broadcast timeline', jump: 'Jump to segment', idle: 'Press Play to begin the live stage.' };
  const arabic = containsArabicScript(lineText) || cuePulse === 'arabic_recitation';
  const spans = splitArabicSpans(lineText);
  const mixedScripts = spans.some(s => s.arabic) && spans.some(s => !s.arabic);
  const segments = Math.max(12, 1);
  const safeCount = Math.max(speechCount, 1);
  // Highlight + seek must be inverses: seek(highlight(s)) lands on a line that
  // highlights back to the same segment (ceil left-inverse of floor division).
  const activeSeg =
    speechIndex >= 0
      ? Math.min(segments - 1, Math.floor((speechIndex * segments) / safeCount))
      : -1;

  return (
    <div
      data-testid={testId}
      data-teleprompter-mode={mode}
      className={`${emblem ? 'bayan-reading-panel' : 'flex min-h-0 min-w-0 flex-col gap-3 rounded-[20px] border border-emerald-800/50 bg-[#071411]/90 p-4 shadow-[inset_0_0_40px_rgba(7,60,48,.35)] sm:p-5'} ${className}`}
    >
      {emblem}
      <div
        className="teleprompt-speaker flex items-start gap-3"
        aria-live={mode === 'podcast' ? 'polite' : undefined}
        aria-atomic={mode === 'podcast' ? true : undefined}
      >
        {icon ? (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-amber-500/40 bg-emerald-950/70">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <p
            data-testid={`${testId}-badge`}
            className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300/90 sm:text-[11px]"
          >
            {badgeHeading}
          </p>
          <p data-testid={emblem ? 'bayan-speaker-badge' : undefined} className="teleprompt-speaker-name mt-1 truncate font-display text-[20px] font-semibold leading-tight text-amber-50 sm:text-[22px]">
            {speakerName}
          </p>
          {speakerRole && <p className="truncate text-[11px] text-emerald-100/70 sm:text-xs">{speakerRole}</p>}
          {chapterTitle ? (
            <p
              data-testid={`${testId}-chapter`}
              className="mt-1.5 inline-flex max-w-full truncate rounded-md border border-amber-500/35 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold text-amber-100"
            >
              <span data-testid={emblem ? 'bayan-chapter-indicator' : undefined}>{chapterTitle}</span>
            </p>
          ) : null}
        </div>
      </div>

      {mode === 'bayan' ? (
        <BayanBreezeWave active={isPlaying} gold={arabic && isPlaying} testId={`${testId}-eq`} />
      ) : (
        <StudioAcousticVisualizer
          mode="ribbon"
          getAudioSource={getAudioSource}
          height={25}
          className="teleprompt-ribbon"
          active={isPlaying}
          gold={arabic && isPlaying}
          cuePulse={isPlaying ? cuePulse : null}
          testId={`${testId}-eq`}
        />
      )}

      <div
        data-testid={`${testId}-line`}
        className={`teleprompt-line relative min-h-[96px] rounded-2xl border p-4 sm:min-h-[120px] sm:p-5 ${
          arabic
            ? 'border-amber-400/50 bg-gradient-to-br from-[#1a1408] via-[#0f1c16] to-[#071411] shadow-[0_0_28px_rgba(195,154,52,.14)]'
            : 'border-emerald-700/45 bg-emerald-950/55'
        }`}
      >
        {lineText ? (
          spans.length > 1 || mixedScripts || spans.some(s => s.arabic) ? (
            <div className="space-y-3" data-testid={`${testId}-script-blocks`}>
              {spans.map((span, i) =>
                span.arabic ? (
                  <p
                    key={`ar-${i}`}
                    data-testid={`${testId}-arabic-verse`}
                    lang="ar"
                    dir="rtl"
                    className="font-islamic text-[22px] leading-relaxed text-amber-300 sm:text-[26px]"
                  >
                    {span.text}
                  </p>
                ) : (
                  <p
                    key={`vr-${i}`}
                    data-testid={`${testId}-ltr-block`}
                    lang={vernacularLang(span.text)}
                    dir="ltr"
                    className={`text-[15px] leading-relaxed sm:text-[17px] ${
                      arabic ? 'text-[#F7F2E4]' : 'text-amber-50'
                    }`}
                  >
                    <PhraseEmphasis text={span.text} active={isPlaying && mode === 'bayan'} />
                  </p>
                ),
              )}
            </div>
          ) : arabic ? (
            <p
              data-testid={`${testId}-arabic-verse`}
              lang="ar"
              dir="rtl"
              className="font-islamic text-[22px] leading-relaxed text-amber-300 sm:text-[26px]"
            >
              {lineText}
            </p>
          ) : (
            <p
              data-testid={`${testId}-ltr-block`}
              lang={vernacularLang(lineText)}
              dir="ltr"
              className="font-serif text-[18px] italic leading-snug text-[#F7F2E4] sm:text-[22px] sm:leading-relaxed"
            >
              “{lineText}”
            </p>
          )
        ) : (
          <p dir="ltr" lang={lang} className="font-serif text-[18px] italic leading-snug text-[#F7F2E4] sm:text-[22px]">
            “{copy.idle}”
          </p>
        )}
      </div>

      {nextLineText ? (
        <p
          data-testid={`${testId}-next`}
          className="teleprompt-next line-clamp-2 text-[12px] leading-snug text-emerald-100/45"
          dir="ltr"
        >
          <span className="mr-1 font-mono text-[9px] uppercase tracking-wider text-slate-500">
            {copy.next}{nextSpeakerName ? ` · ${nextSpeakerName}` : ''}
          </span>
          {splitArabicSpans(nextLineText).map((span, index) => (
            <bdi key={index} lang={span.arabic ? 'ar' : vernacularLang(span.text)} dir={span.arabic ? 'rtl' : 'ltr'}>
              {index > 0 ? ' ' : ''}{span.text}
            </bdi>
          ))}
        </p>
      ) : null}

      <div
        data-testid={`${testId}-timeline`}
        className="teleprompt-timeline grid grid-cols-12 gap-1"
        role="group"
        aria-label={copy.timeline}
      >
        {Array.from({ length: segments }).map((_, i) => {
          // Left inverse of floor(s * segments / count): ceil(i * count / segments).
          const targetIndex = Math.min(
            safeCount - 1,
            Math.ceil((i * safeCount) / segments),
          );
          const filled = speechIndex >= 0 && i <= activeSeg;
          const current = i === activeSeg;
          return (
            <button
              key={i}
              type="button"
              data-testid={`${testId}-seg-${i}`}
              aria-label={`${copy.jump} ${i + 1}`}
              aria-current={current ? 'true' : undefined}
              onClick={() => onSeekIndex?.(targetIndex)}
              className={`h-2 rounded-sm transition-colors ${
                current
                  ? 'bg-amber-300'
                  : filled
                    ? 'bg-amber-600/80'
                    : 'bg-emerald-900/80 hover:bg-emerald-700/70'
              }`}
            />
          );
        })}
      </div>
      <p className="teleprompt-counter font-mono text-[10px] text-slate-500">
        {copy.line} {Math.max(speechIndex + 1, 0)} {lang === 'en' ? 'of' : '/'} {speechCount || 0}
      </p>

      {chapterPills.length > 0 ? (
        <div
          data-testid={`${testId}-chapters`}
          className="teleprompt-chapters flex flex-wrap gap-1.5"
        >
          {chapterPills.map(pill => {
            const on = pill.id === activeChapterId;
            return (
              <button
                key={pill.id}
                type="button"
                data-testid={`${testId}-chapter-${pill.id}`}
                aria-current={on ? 'step' : undefined}
                onClick={() => onChapterClick?.(pill.id)}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors ${
                  on
                    ? 'border-amber-300 bg-amber-200 text-emerald-950'
                    : 'border-amber-500/35 bg-emerald-950/50 text-amber-100 hover:border-amber-400/60'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** Soft word/phrase emphasis on the active vernacular paragraph. */
function PhraseEmphasis({ text, active }: { text: string; active: boolean }) {
  const words = text.split(/(\s+)/);
  if (!active || words.length < 3) return <>{text}</>;
  // Emphasize the middle third while speaking — visual phrase focus without word timings.
  const tokens = words.filter(w => w.trim());
  const midStart = Math.floor(tokens.length * 0.28);
  const midEnd = Math.ceil(tokens.length * 0.62);
  let tokenIdx = 0;
  return (
    <>
      {words.map((chunk, i) => {
        if (!chunk.trim()) return <span key={i}>{chunk}</span>;
        const idx = tokenIdx++;
        const hot = idx >= midStart && idx < midEnd;
        return (
          <span
            key={i}
            className={hot ? 'text-amber-100 underline decoration-amber-500/40 decoration-2 underline-offset-4' : 'opacity-85'}
          >
            {chunk}
          </span>
        );
      })}
    </>
  );
}
