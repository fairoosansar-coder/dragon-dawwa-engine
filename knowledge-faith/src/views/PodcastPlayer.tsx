import { useEffect, useMemo, useRef, useState } from 'react';
import { ContentText } from '../components/ContentText.tsx';
import { LivingWavePlayer } from '../components/audio/LivingWavePlayer.tsx';
import type { RoundtableLine } from '../shared/research/roundtable.ts';
import { useApp } from '../lib/store.tsx';

function stampSeconds(at?: string): number {
  if (!at) return 0;
  const [minutes, seconds] = at.split(':');
  const value = Number(minutes) * 60 + Number(seconds);
  return Number.isFinite(value) ? value : 0;
}

function clock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const whole = Math.floor(safe);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** One player for the episode: play, scrub, speed, and the continuous transcript. */
export function PodcastPlayer({
  episodeId,
  lines,
  audioBase64,
  mimeType,
  sources,
}: {
  episodeId: string;
  lines: RoundtableLine[];
  audioBase64?: string;
  mimeType?: string;
  /** Optional linked sources shown in the View sources drawer. */
  sources?: { id: string; title: string; locator?: string; url?: string | null; excerpt?: string }[];
}) {
  const { t } = useApp();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [active, setActive] = useState(0);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const src = audioBase64 ? `data:${mimeType || 'audio/wav'};base64,${audioBase64}` : undefined;
  const planned = Math.max(1, ...lines.map(line => stampSeconds(line.at)));
  const scale = duration > 0 ? duration / planned : 1;
  const chapters = useMemo(() => {
    const seen = new Set<string>();
    const chips: { title: string; index: number }[] = [];
    lines.forEach((line, index) => {
      const title = line.chapter || 'Episode';
      if (seen.has(title)) return;
      seen.add(title);
      chips.push({ title, index });
    });
    return chips;
  }, [lines]);

  useEffect(() => {
    const node = audioRef.current;
    if (node) node.playbackRate = rate;
  }, [rate, src]);

  useEffect(() => {
    setCurrent(0);
    setDuration(0);
    setPlaying(false);
    setActive(0);
  }, [episodeId, src]);

  function seekToLine(index: number) {
    setActive(index);
    const at = stampSeconds(lines[index]?.at) * scale;
    const node = audioRef.current;
    if (node && src) {
      node.currentTime = at;
      setCurrent(at);
    }
    document.getElementById(`pod-line-${episodeId}-${index}`)?.scrollIntoView({ block: 'nearest' });
  }

  function onTime() {
    const node = audioRef.current;
    if (!node) return;
    const time = node.currentTime;
    setCurrent(time);
    let index = 0;
    lines.forEach((line, item) => {
      if (stampSeconds(line.at) * scale <= time + 0.15) index = item;
    });
    setActive(index);
  }

  return (
    <div data-testid="podcast-master-player" className="min-w-0">
      <div
        data-playing={playing ? 'true' : 'false'}
        className="min-w-0 rounded-2xl border border-[#C9A14E]/55 bg-[#FAF6EC] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] sm:p-4"
      >
        <LivingWavePlayer
          audioId={`podcast-ep-${episodeId}`}
          durationLabel={clock(duration || planned)}
          speakerLabel={lines[active]?.speaker ? `● ${lines[active].speaker}` : undefined}
          externalControl={{
            isPlaying: playing,
            currentTime: current,
            duration: duration || planned,
            rate,
            onRateChange: nextRate => setRate(nextRate),
            onToggle: () => {
              const node = audioRef.current;
              if (!node || !src) return;
              if (node.paused) void node.play();
              else node.pause();
            },
            onSeek: targetSec => {
              if (audioRef.current && src) {
                audioRef.current.currentTime = targetSec;
              }
              setCurrent(targetSec);
            },
          }}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            data-playing={playing ? 'true' : 'false'}
            className="podcast-play rounded-full border border-[#E6C665] bg-[#064936] px-4 py-2 text-sm font-semibold text-[#F9E7B9] disabled:opacity-50"
            disabled={!src}
            onClick={() => {
              const node = audioRef.current;
              if (!node) return;
              if (node.paused) void node.play();
              else node.pause();
            }}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <span className="text-xs tabular-nums text-[#064936]">
            {clock(current)} / {clock(duration || planned)}
          </span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Playback speed">
            {[1, 1.25, 1.5].map(speed => (
              <button
                key={speed}
                type="button"
                className={`rounded-full border px-2.5 py-1 text-xs tabular-nums ${rate === speed ? 'border-[#C9A14E] bg-[#064936] text-[#F9E7B9]' : 'border-[#C9A14E]/45 bg-transparent text-[#064936]'}`}
                onClick={() => setRate(speed)}
              >
                {speed}x
              </button>
            ))}
          </div>
        </div>
        <input
          className="mt-3 w-full max-w-full accent-[#064936]"
          type="range"
          min={0}
          max={duration || planned}
          step={0.1}
          value={Math.min(current, duration || planned)}
          aria-label="Episode position"
          disabled={!src}
          onChange={event => {
            const next = Number(event.target.value);
            if (audioRef.current && src) audioRef.current.currentTime = next;
            setCurrent(next);
          }}
        />
        {!src && <p className="mt-2 text-xs text-ink/60">Generate audio to play this episode. The transcript is ready.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[#064936]" data-testid="ai-player-notice">
          <span>{t.aiPlayerNotice}</span>
          <button
            type="button"
            data-testid="podcast-view-sources"
            className="rounded-full border border-[#C9A14E]/55 bg-[#F4ECD8] px-2.5 py-0.5 font-semibold"
            onClick={() => setSourcesOpen(open => !open)}
          >
            {t.viewSources}
          </button>
        </div>
        {sourcesOpen && (
          <aside data-testid="podcast-sources-drawer" className="mt-2 max-h-40 overflow-auto rounded-xl border border-[#C9A14E]/40 bg-white/70 p-2 text-[11px] text-[#064936]">
            {(sources ?? []).length === 0 && <p>Linked sources appear here when the episode carries citations.</p>}
            {(sources ?? []).map(source => (
              <div key={source.id} className="border-b border-[#C9A14E]/25 py-1 last:border-0">
                <div className="font-semibold">{source.title}{source.locator ? ` · ${source.locator}` : ''}</div>
                {source.excerpt && <p>{source.excerpt}</p>}
                {source.url && (
                  <a className="underline" href={source.url} target="_blank" rel="noreferrer">
                    {source.url}
                  </a>
                )}
              </div>
            ))}
          </aside>
        )}
        <audio
          ref={audioRef}
          data-episode={episodeId}
          src={src}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={onTime}
          onLoadedMetadata={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
          onEnded={() => setPlaying(false)}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {chapters.map(chip => (
          <button
            key={`${chip.title}-${chip.index}`}
            type="button"
            className="max-w-full break-words rounded-full border border-[#C9A14E]/55 bg-[#F4ECD8] px-3 py-1 text-left text-xs leading-snug text-[#064936]"
            onClick={() => seekToLine(chip.index)}
          >
            {chip.title}
            {lines[chip.index]?.at ? ` · ${lines[chip.index].at}` : ''}
          </button>
        ))}
      </div>
      <div className="mt-4 space-y-2 text-sm leading-relaxed">
        {lines.map((line, index) => (
          <p
            id={`pod-line-${episodeId}-${index}`}
            key={`${line.speaker}-${index}`}
            className={src && index === active ? `break-words rounded-xl bg-[#E7F2EC] px-3 py-1.5 ${playing ? 'podcast-line-live' : ''}` : 'break-words rounded-xl px-3 py-1.5'}
          >
            <span className="font-semibold text-pine">{line.speaker}. </span>
            <ContentText text={line.text} />
          </p>
        ))}
      </div>
    </div>
  );
}
