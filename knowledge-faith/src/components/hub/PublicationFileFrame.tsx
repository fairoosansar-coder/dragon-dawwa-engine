import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { MEDIA_TOO_LARGE } from '../../shared/libraryMedia.ts';
import { ErrorNote, Loading } from '../ui.tsx';

type FrameState =
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'rejected'; message: string; oversized: boolean };

function mediaErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === 'string' && error.trim()) return error;
  }
  return fallback;
}

/**
 * Knowledge Hub "Publication file" surface.
 * Probes `/api/library/media?check=1` first so oversized IslamHouse PDFs show an
 * in-app message + external link instead of embedding a Cloudflare/HTML error page.
 */
export function PublicationFileFrame({
  title,
  viewUrl,
  sourceUrl,
}: {
  title: string;
  viewUrl: string;
  sourceUrl: string;
}) {
  const [state, setState] = useState<FrameState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    const probeUrl = `${viewUrl}${viewUrl.includes('?') ? '&' : '?'}check=1`;

    void (async () => {
      try {
        const response = await fetch(probeUrl);
        if (cancelled) return;
        if (response.ok) {
          setState({ status: 'ready' });
          return;
        }
        const payload = await response.json().catch(() => null);
        // Non-JSON upstream/HTML failures must not fall back to the size message.
        const message = mediaErrorMessage(payload, 'The file could not be read.');
        const oversized =
          response.status === 413 || response.status === 422 || message === MEDIA_TOO_LARGE;
        setState({
          status: 'rejected',
          message,
          oversized,
        });
      } catch {
        if (!cancelled) {
          setState({
            status: 'rejected',
            message: 'The file could not be read.',
            oversized: false,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [viewUrl]);

  if (state.status === 'loading') {
    return <Loading label="Checking publication file…" />;
  }

  if (state.status === 'rejected') {
    return (
      <div className="space-y-3 rounded-2xl border border-pine/10 bg-white p-4" data-testid="publication-file-rejected">
        <ErrorNote message={state.oversized ? MEDIA_TOO_LARGE : state.message} />
        <a
          href={sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-pine underline"
          data-testid="publication-file-external-link"
        >
          Open PDF externally
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </div>
    );
  }

  return (
    <iframe
      title={title || 'Publication file'}
      src={viewUrl}
      className="h-[70vh] w-full rounded-2xl border border-pine/10 bg-white"
      data-testid="publication-file-frame"
    />
  );
}
