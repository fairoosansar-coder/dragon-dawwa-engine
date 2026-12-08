import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { CAST } from './cast.ts';
import { getSummaries } from './composeSummaries.ts';
import { RoundtableOrb } from './RoundtableOrb.tsx';
import { StudioIcon } from './icons.tsx';
import { audioBus, fetchStudioTts } from './audioBus.ts';
import { useAudioBus } from './useAudioBus.ts';
import type { OrbState, ResearchSummary, StudioSections } from './types.ts';

const AUTO_KEY = 'dd.studio.autoNext';

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—:—';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Short stable fingerprint so cache keys change when summary text changes. */
function contentFingerprint(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function summaryKey(sections: StudioSections, row: ResearchSummary | undefined): string {
  const fp = row?.text ? contentFingerprint(row.text) : 'none';
  return `summary:${sections.analysisId || 'local'}:${row?.id || 'none'}:${fp}`;
}

function ttsFor(row: ResearchSummary) {
  const voiceName = CAST[row.speaker].geminiVoice;
  return () => fetchStudioTts(row.text, row.speaker, voiceName);
}

export function ResearchSummaries({ sections }: { sections: StudioSections }) {
  const summaries = useMemo(() => getSummaries(sections), [sections]);
  const availableCount = summaries.filter(s => s.available).length;
  const [index, setIndex] = useState(() => Math.max(0, summaries.findIndex(s => s.available)));
  const [autoNext, setAutoNext] = useState(() => {
    try {
      return localStorage.getItem(AUTO_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const bus = useAudioBus();
  const handledEnded = useRef<string | null>(null);
  const current = summaries[index];
  const onThisChannel = bus.channel === 'summary';
  const playing = onThisChannel && bus.state === 'speaking' && bus.key === summaryKey(sections, current);
  const preparing = onThisChannel && bus.state === 'preparing' && bus.key === summaryKey(sections, current);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_KEY, autoNext ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [autoNext]);

  // Advance from natural completion via bus.lastEnded (survives key/channel clear).
  useEffect(() => {
    const ended = bus.lastEnded;
    if (!ended) {
      // New play clears lastEnded — allow the same clip to complete again later.
      handledEnded.current = null;
      return;
    }
    if (ended.channel !== 'summary') return;
    const token = `${ended.seq}:${ended.key}@${ended.channel}`;
    if (handledEnded.current === token) return;
    handledEnded.current = token;
    if (!autoNext) return;
    const endedIdx = summaries.findIndex(row => summaryKey(sections, row) === ended.key);
    if (endedIdx < 0) return;
    const next = nextAvailable(summaries, endedIdx);
    if (next == null || next === endedIdx) return;
    void playAt(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bus.lastEnded, autoNext, summaries, sections]);

  const orbState: OrbState = preparing
    ? 'preparing'
    : playing
      ? 'speaking'
      : onThisChannel && bus.state === 'paused'
        ? 'paused'
        : 'idle';

  async function playAt(i: number) {
    const row = summaries[i];
    if (!row?.available) return;
    setIndex(i);
    const key = summaryKey(sections, row);
    const next = nextAvailable(summaries, i);
    if (next != null) {
      const n = summaries[next];
      audioBus.preload(summaryKey(sections, n), ttsFor(n));
    }
    await audioBus.play('summary', key, ttsFor(row), {
      speaker: row.speaker,
      speechText: row.text,
    });
  }

  async function toggleRow(i: number) {
    const row = summaries[i];
    if (!row?.available) return;
    if (i === index && playing) {
      audioBus.pause();
      return;
    }
    if (i === index && onThisChannel && bus.state === 'paused') {
      audioBus.resume();
      return;
    }
    await playAt(i);
  }

  const progress =
    onThisChannel && Number.isFinite(bus.duration) && bus.duration > 0
      ? Math.min(1, bus.currentTime / bus.duration)
      : 0;

  return (
    <div
      className="rt-studio space-y-5"
      tabIndex={0}
      onKeyDown={e => {
        const t = e.target;
        if (
          t instanceof HTMLElement &&
          t.closest('button, a, input, select, textarea, [role="button"]')
        ) {
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          void toggleRow(index);
        } else if (e.code === 'ArrowLeft') {
          audioBus.seek(Math.max(0, (bus.currentTime || 0) - 10));
        } else if (e.code === 'ArrowRight') {
          audioBus.seek((bus.currentTime || 0) + 10);
        }
      }}
    >
      <div className="grid gap-8 lg:grid-cols-[minmax(0,676px)_minmax(0,1fr)]">
        <div className="order-2 space-y-3 lg:order-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">
              {availableCount} of {summaries.length} research documents ready · listen to each one
            </p>
            <label className="inline-flex min-h-11 items-center gap-2 text-[13px] text-slate-300">
              <input
                type="checkbox"
                className="accent-amber-500"
                checked={autoNext}
                onChange={e => setAutoNext(e.target.checked)}
              />
              Play the next one automatically
            </label>
          </div>
          <ul className="space-y-2">
            {summaries.map((row, i) => {
              const active = i === index;
              const rowPlaying = active && playing;
              return (
                <li key={row.id}>
                  <div
                    className={`relative flex min-h-16 items-center gap-3 overflow-hidden rounded-2xl border px-4 ${
                      !row.available
                        ? 'opacity-60'
                        : active
                          ? 'border-amber-500/55 bg-[var(--surface-raised)]'
                          : 'border-slate-800 bg-slate-950'
                    }`}
                  >
                    <span className="w-[22px] font-mono text-xs text-slate-500">
                      {String(row.n).padStart(2, '0')}
                    </span>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-slate-950">
                      <StudioIcon name={row.icon} size={20} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-white">
                        {row.title}{' '}
                        <span className="font-islamic font-normal text-slate-400" dir="rtl" lang="ar">
                          {row.ar}
                        </span>
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        Read by {CAST[row.speaker].short} · {CAST[row.speaker].geminiVoice.toUpperCase()}
                      </p>
                    </div>
                    {rowPlaying && (
                      <span className="rt-eq inline-flex items-end gap-0.5" aria-hidden>
                        <i /><i /><i />
                      </span>
                    )}
                    <span className="w-12 text-right font-mono text-xs text-slate-500">
                      {active && onThisChannel ? fmt(bus.duration) : '—:—'}
                    </span>
                    {row.available ? (
                      <button
                        type="button"
                        aria-label={`${rowPlaying ? 'Pause' : 'Play'} ${row.title} summary`}
                        className={`flex h-11 w-11 items-center justify-center rounded-full border ${
                          active
                            ? 'border-amber-500 bg-amber-500 text-[var(--on-gold)]'
                            : 'border-slate-700 bg-[var(--surface-raised)] text-amber-300'
                        }`}
                        onClick={() => void toggleRow(i)}
                      >
                        {rowPlaying ? <Pause size={16} /> : <Play size={16} />}
                      </button>
                    ) : (
                      <span className="max-w-[7.5rem] text-right text-xs text-slate-500">
                        Not found in this analysis
                      </span>
                    )}
                    {active && (
                      <span
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-amber-500"
                        style={{ width: `${progress * 100}%` }}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <NowPlayingCard
          className="order-1 lg:order-2"
          row={current}
          index={index}
          total={summaries.length}
          orbState={orbState}
          liveLevels={playing}
          currentTime={onThisChannel ? bus.currentTime : 0}
          duration={onThisChannel ? bus.duration : NaN}
          playing={Boolean(playing)}
          composedNote={current?.origin === 'composed'}
          onPrev={() => {
            const p = prevAvailable(summaries, index);
            if (p != null) void playAt(p);
          }}
          onNext={() => {
            const n = nextAvailable(summaries, index);
            if (n != null) void playAt(n);
          }}
          onToggle={() => void toggleRow(index)}
        />
      </div>
    </div>
  );
}

function nextAvailable(rows: ResearchSummary[], from: number): number | null {
  for (let i = from + 1; i < rows.length; i++) if (rows[i].available) return i;
  return null;
}

function prevAvailable(rows: ResearchSummary[], from: number): number | null {
  for (let i = from - 1; i >= 0; i--) if (rows[i].available) return i;
  return null;
}

function NowPlayingCard(props: {
  className?: string;
  row?: ResearchSummary;
  index: number;
  total: number;
  orbState: OrbState;
  liveLevels?: boolean;
  currentTime: number;
  duration: number;
  playing: boolean;
  composedNote?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggle: () => void;
}) {
  const row = props.row;
  const progress =
    Number.isFinite(props.duration) && props.duration > 0
      ? Math.min(1, props.currentTime / props.duration)
      : 0;

  return (
    <div
      className={`rounded-3xl border border-[var(--gold-border)] bg-[var(--surface-panel)] p-4 pb-7 sm:p-6 ${props.className ?? ''}`}
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">
        Now playing · {String(props.index + 1).padStart(2, '0')} of {String(props.total).padStart(2, '0')}
      </p>
      <div className="mt-4 flex flex-col items-center gap-3.5 text-center">
        <RoundtableOrb
          size={220}
          state={props.orbState}
          center={row?.icon ?? 'report'}
          label={row ? `${row.title} summary` : 'Research summary'}
          liveLevels={props.liveLevels}
        />
        <div>
          <h3 className="font-display text-[28px] font-semibold leading-8 text-white">{row?.title ?? '—'}</h3>
          <p className="mt-1 text-[13px] text-slate-400">
            Read by {row ? CAST[row.speaker].name : '—'} · voice{' '}
            {row ? CAST[row.speaker].geminiVoice : '—'}
          </p>
          {props.composedNote && (
            <p className="mt-1 text-[11px] text-slate-500">Summary assembled from the dossier</p>
          )}
        </div>
        <p className="max-w-prose font-serif text-[21px] italic leading-[29px] text-slate-100">
          {row?.text || 'No summary available.'}
        </p>
        {row?.sources?.length ? (
          <div className="flex flex-wrap justify-center gap-1.5">
            {row.sources.map(src => (
              <span
                key={src}
                className="rounded-full border border-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-400"
              >
                {src}
              </span>
            ))}
          </div>
        ) : null}
        <div className="w-full space-y-1">
          <div className="h-1 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-amber-300" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="flex justify-between font-mono text-xs text-slate-500">
            <span>{fmt(props.currentTime)}</span>
            <span>{fmt(props.duration)}</span>
          </div>
        </div>
        <div className="flex w-full items-center gap-2">
          <button
            type="button"
            aria-label="Previous summary"
            className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-slate-800 bg-[var(--surface-raised)] text-slate-300"
            onClick={props.onPrev}
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[14px] bg-amber-500 font-bold text-[var(--on-gold)]"
            onClick={props.onToggle}
          >
            {props.playing ? <Pause size={18} /> : <Play size={18} />}
            {props.playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            aria-label="Next summary"
            className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-slate-800 bg-[var(--surface-raised)] text-slate-300"
            onClick={props.onNext}
          >
            <SkipForward size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
