import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Dices, Share2, X } from 'lucide-react';
import {
  canSharePosterFiles,
  formatPosterCitationText,
  formatPosterShareTitle,
  generateIslamicPosterFile,
  generateIslamicPosterPng,
  loadStoredPosterThemeChoice,
  POSTER_HEIGHT,
  POSTER_THEMES,
  POSTER_WIDTH,
  posterFilename,
  resolvePosterTheme,
  storePosterThemeChoice,
  type IslamicPosterInput,
  type PosterThemeChoice,
  type PosterThemeId,
} from '../lib/posterGenerator.ts';

export type SharePosterPayload = IslamicPosterInput & {
  shareTitle?: string;
  filename?: string;
};

async function writeClipboard(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function blobToObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}

/**
 * Preview + native image share for Open Passage calligraphic posters.
 * Theme picker: 7 named palettes + Random (persisted in localStorage).
 * Primary actions: Share Image (navigator.share files) and Download PNG.
 * Secondary: copy clean citation text (no query-param URLs).
 */
export function SharePosterModal({
  open,
  onClose,
  payload,
}: {
  open: boolean;
  onClose: () => void;
  payload: SharePosterPayload | null;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [fileShareOk, setFileShareOk] = useState(false);
  const [themeChoice, setThemeChoice] = useState<PosterThemeChoice>('random');
  const [resolvedThemeId, setResolvedThemeId] = useState<PosterThemeId | null>(null);
  /** Bumps when Random is re-rolled so a new palette is resolved. */
  const [randomRoll, setRandomRoll] = useState(0);

  const renderKey = useMemo(() => {
    if (!payload) return '';
    return [
      payload.citation,
      payload.subtitle ?? '',
      payload.arabic,
      payload.translation,
      payload.lang,
      payload.shareTitle ?? '',
      payload.filename ?? '',
      payload.themeId ?? '',
      themeChoice,
      String(randomRoll),
    ].join('\u0001');
  }, [payload, themeChoice, randomRoll]);

  const citationText = useMemo(
    () => (payload ? formatPosterCitationText(payload) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- renderKey fingerprints payload content
    [renderKey],
  );
  // PNG file shares must use citation · Dragon Dawwa — never Arabic/translation as the title.
  const title = payload ? formatPosterShareTitle(payload.citation) : 'Open Passage · Dragon Dawwa';
  const downloadName =
    payload?.filename ||
    (payload
      ? posterFilename(payload.citation, resolvedThemeId ?? payload.themeId)
      : 'open-passage-poster.png');

  // Restore last theme choice when the modal opens (default: random).
  useEffect(() => {
    if (!open) return;
    const stored = loadStoredPosterThemeChoice();
    setThemeChoice(stored);
    if (stored === 'random') {
      setRandomRoll(n => n + 1);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !payload || !renderKey) return;

    let cancelled = false;
    let objectUrl: string | null = null;
    const snapshot = payload;
    const choice = themeChoice;

    const run = async () => {
      setDrawing(true);
      setError(null);
      setToast(null);
      setCopied(false);
      setPreviewUrl(null);
      setFile(null);
      setFileShareOk(false);
      try {
        const palette =
          snapshot.themeId != null
            ? resolvePosterTheme(snapshot.themeId)
            : resolvePosterTheme(choice);
        const result = await generateIslamicPosterPng({ ...snapshot, themeId: palette.id });
        if (cancelled) return;
        objectUrl = blobToObjectUrl(result.blob);
        setPreviewUrl(objectUrl);
        setResolvedThemeId(result.themeId);
        const name = snapshot.filename || posterFilename(snapshot.citation, result.themeId);
        const pngFile = new File([result.blob], name, { type: 'image/png' });
        setFile(pngFile);
        setFileShareOk(canSharePosterFiles(pngFile));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not render the poster.');
      } finally {
        if (!cancelled) setDrawing(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // Depend on content fingerprint so parent re-renders with a fresh object do not redraw.
  }, [open, renderKey, themeChoice]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open || !payload) return null;

  const flash = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };

  const selectTheme = (choice: PosterThemeChoice) => {
    setThemeChoice(choice);
    storePosterThemeChoice(choice);
    if (choice === 'random') {
      setRandomRoll(n => n + 1);
    }
  };

  const shareImage = async () => {
    if (!file) return;
    if (canSharePosterFiles(file)) {
      try {
        await navigator.share({
          files: [file],
          title,
          text: citationText,
        });
        flash('Shared poster image.');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    // Fallback: download when file share is unavailable
    downloadPng();
    flash('Saved PNG — native image share is unavailable here.');
  };

  const downloadPng = () => {
    if (!previewUrl) return;
    const anchor = document.createElement('a');
    anchor.href = previewUrl;
    anchor.download = downloadName;
    anchor.click();
    flash('Poster PNG saved.');
  };

  const copyCitation = async () => {
    const ok = await writeClipboard(citationText);
    setCopied(ok);
    flash(ok ? 'Citation copied (no query links).' : 'Could not copy citation.');
    window.setTimeout(() => setCopied(false), 2000);
  };

  const activeThemeLabel =
    themeChoice === 'random'
      ? resolvedThemeId
        ? `Random · ${POSTER_THEMES.find(t => t.id === resolvedThemeId)?.name ?? resolvedThemeId}`
        : 'Random'
      : POSTER_THEMES.find(t => t.id === themeChoice)?.name ?? themeChoice;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share calligraphic poster"
      data-testid="share-poster-modal"
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-0 backdrop-blur-md sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#D4AF37]/40 bg-[#051C15] text-[#F3E8C8] shadow-2xl sm:rounded-3xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#D4AF37]/25 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <p className="font-['Plus_Jakarta_Sans',sans-serif] text-[10px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
              Open Passage · {POSTER_WIDTH}×{POSTER_HEIGHT}
            </p>
            <h3 className="mt-0.5 truncate font-['Plus_Jakarta_Sans',sans-serif] text-base font-bold text-white sm:text-lg">
              Calligraphic Share Poster
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close"
            data-testid="share-poster-close"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D4AF37]/30 bg-white/5 text-[#F3E8C8] transition hover:border-[#D4AF37] hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {toast && (
            <div
              role="status"
              className="rounded-xl border border-emerald-500/40 bg-emerald-950/80 px-3 py-2 font-['Plus_Jakarta_Sans',sans-serif] text-xs font-semibold text-emerald-200"
            >
              {toast}
            </div>
          )}

          <div
            data-testid="share-poster-theme-picker"
            className="rounded-2xl border border-[#D4AF37]/25 bg-[#031812]/80 px-3 py-3"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <p className="font-['Plus_Jakarta_Sans',sans-serif] text-[10px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]/90">
                Poster theme
              </p>
              <p
                data-testid="share-poster-theme-label"
                className="truncate font-['Plus_Jakarta_Sans',sans-serif] text-[11px] font-medium text-[#F3E8C8]/70"
              >
                {activeThemeLabel}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="share-poster-theme-random"
                aria-label="Random poster theme"
                aria-pressed={themeChoice === 'random'}
                onClick={() => selectTheme('random')}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 font-['Plus_Jakarta_Sans',sans-serif] text-[11px] font-semibold transition ${
                  themeChoice === 'random'
                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F6E7C1]'
                    : 'border-[#D4AF37]/30 bg-white/5 text-[#F3E8C8]/85 hover:border-[#D4AF37]/60'
                }`}
              >
                <Dices className="h-3.5 w-3.5" aria-hidden />
                Random
              </button>
              {POSTER_THEMES.map(theme => {
                const selected = themeChoice === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    data-testid={`share-poster-theme-${theme.id}`}
                    aria-label={`${theme.name} theme`}
                    aria-pressed={selected}
                    title={theme.name}
                    onClick={() => selectTheme(theme.id)}
                    className={`group relative inline-flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                      selected
                        ? 'border-[#F6E7C1] ring-2 ring-[#D4AF37]/50'
                        : 'border-white/15 hover:border-[#D4AF37]/55'
                    }`}
                    style={{ background: `linear-gradient(145deg, ${theme.swatch} 55%, ${theme.swatchAccent} 100%)` }}
                  >
                    <span className="sr-only">{theme.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-[#03130e]">
            {drawing && (
              <div className="flex aspect-[1080/1350] items-center justify-center font-['Plus_Jakarta_Sans',sans-serif] text-xs text-[#D4AF37]/80">
                Illuminating poster…
              </div>
            )}
            {!drawing && previewUrl && (
              <img
                src={previewUrl}
                alt={`${payload.citation} calligraphic poster`}
                data-testid="share-poster-preview"
                data-poster-theme={resolvedThemeId ?? undefined}
                className="block h-auto w-full"
              />
            )}
            {!drawing && error && (
              <div className="flex aspect-[1080/1350] items-center justify-center px-6 text-center font-['Plus_Jakarta_Sans',sans-serif] text-sm text-rose-200">
                {error}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              data-testid="share-poster-native"
              disabled={!file || drawing}
              onClick={() => void shareImage()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4AF37] bg-[#D4AF37] px-4 py-3 font-['Plus_Jakarta_Sans',sans-serif] text-sm font-bold text-[#031812] shadow-sm transition hover:bg-[#e3c14d] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" aria-hidden />
              <span>{fileShareOk ? 'Share Image' : 'Share / Save Image'}</span>
            </button>

            <button
              type="button"
              data-testid="share-poster-download"
              disabled={!previewUrl || drawing}
              onClick={downloadPng}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/45 bg-[#0A2E23] px-4 py-3 font-['Plus_Jakarta_Sans',sans-serif] text-sm font-semibold text-[#F3E8C8] transition hover:border-[#D4AF37] hover:bg-[#0f3d2f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-[#D4AF37]" aria-hidden />
              <span>Download PNG</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="share-poster-copy-citation"
            onClick={() => void copyCitation()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/25 bg-transparent px-4 py-2.5 font-['Plus_Jakarta_Sans',sans-serif] text-xs font-semibold text-[#F3E8C8]/90 transition hover:border-[#D4AF37]/55 hover:bg-white/5"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden /> : <Copy className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />}
            <span>Copy citation text</span>
          </button>

          <p className="pb-1 text-center font-['Plus_Jakarta_Sans',sans-serif] text-[11px] text-[#F3E8C8]/55">
            Shares a PNG file — not a raw reader URL.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Hook-friendly helper to open a poster from ayah / hadith / research payloads. */
export async function preparePosterFile(payload: SharePosterPayload): Promise<File> {
  const palette = payload.themeId
    ? resolvePosterTheme(payload.themeId)
    : resolvePosterTheme(loadStoredPosterThemeChoice());
  return generateIslamicPosterFile({ ...payload, themeId: palette.id }, payload.filename);
}
