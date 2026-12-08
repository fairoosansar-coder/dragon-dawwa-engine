import { useEffect, useId, useRef, useState } from 'react';
import { Ellipsis, Volume2 } from 'lucide-react';
import { CAST } from './cast.ts';
import { StudioIcon } from './icons.tsx';
import { audioBus, fetchStudioTts } from './audioBus.ts';
import { useAudioBus } from './useAudioBus.ts';
import type { CastKey } from './types.ts';

const PREVIEW =
  'Peace be upon you. This is a short sample of my studio voice for the Roundtable.';

export function SeatMoreButton({
  speaker,
  imranVoiceLabel,
  onPauseBroadcast,
}: {
  speaker: CastKey;
  /** When Imran's selected Gemini voice changes, show that name in the tag. */
  imranVoiceLabel?: string;
  /** Pause the live broadcast player (owns its own Audio, not AudioBus). */
  onPauseBroadcast?: () => void;
}) {
  const cast = CAST[speaker];
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const hoverTimer = useRef<number | null>(null);
  const bus = useAudioBus();
  const voiceName =
    speaker === 'Shaykh Imran al-Hasani' && imranVoiceLabel ? imranVoiceLabel : cast.geminiVoice;
  const previewKey = `preview:${speaker}:${voiceName}`;
  const playingPreview = bus.channel === 'preview' && bus.state === 'speaking' && bus.key === previewKey;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.parentElement?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDoc);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [open]);

  const voiceTag =
    speaker === 'Shaykh Imran al-Hasani' && imranVoiceLabel
      ? `GEMINI ${imranVoiceLabel.toUpperCase()} · character judge`
      : cast.voiceTag;

  const hearVoice = async () => {
    onPauseBroadcast?.();
    audioBus.pauseAll();
    const text = PREVIEW;
    try {
      await audioBus.play(
        'preview',
        previewKey,
        () => fetchStudioTts(text, speaker, voiceName),
        { speaker, speechText: text },
      );
    } catch {
      await audioBus.speakText('preview', previewKey, text, speaker);
    }
  };

  return (
    <div
      className="relative"
      onMouseEnter={() => {
        if (matchMedia('(hover: hover)').matches) {
          hoverTimer.current = window.setTimeout(() => setOpen(true), 400);
        }
      }}
      onMouseLeave={() => {
        if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className="relative z-10 flex h-7 w-7 items-center justify-center rounded-full border border-slate-700 bg-[var(--surface-raised)] text-slate-400 before:absolute before:-inset-2 hover:text-amber-300"
        aria-label={`About ${cast.name}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={e => {
          e.stopPropagation();
          setOpen(v => !v);
        }}
      >
        <Ellipsis size={14} aria-hidden />
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`${cast.name} details`}
          className="absolute left-1/2 top-full z-30 mt-2 w-64 -translate-x-1/2 rounded-2xl border border-[var(--gold-border)] bg-[var(--surface-modal)] p-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-[var(--gold-border)] bg-[var(--surface-raised)]">
              <StudioIcon name={cast.icon} size={22} />
            </div>
            <div className="min-w-0">
              <p className="font-display text-xl leading-6 text-white">{cast.name}</p>
              <p className="text-[13px] text-slate-400">{cast.role}</p>
              {cast.ar ? (
                <p className="mt-1 font-islamic text-[15px] text-amber-300" dir="rtl" lang="ar">
                  {cast.ar}
                </p>
              ) : null}
            </div>
          </div>
          <p className="mt-3 font-mono text-[11px] uppercase tracking-wide text-slate-500">{voiceTag}</p>
          <button
            type="button"
            className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[var(--surface-raised)] text-[13px] font-semibold text-slate-200"
            onClick={() => void hearVoice()}
          >
            <Volume2 size={16} className="text-amber-300" aria-hidden />
            {playingPreview ? (
              <span className="inline-flex items-center gap-2">
                Playing…
                <span className="rt-eq inline-flex items-end gap-0.5" aria-hidden>
                  <i /><i /><i />
                </span>
              </span>
            ) : (
              'Hear Voice'
            )}
          </button>
        </div>
      )}
    </div>
  );
}
