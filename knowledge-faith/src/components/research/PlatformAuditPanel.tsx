import { useEffect, useMemo, useState } from 'react';
import { Radar, Shield, X } from 'lucide-react';
import {
  listPlatformResearches,
  type ArchiveSessionSummary,
} from '../../lib/archiveApi.ts';
import type { SevenAgentPipelineTiming } from '../../shared/sevenAgentTypes.ts';

function langBadge(language: string): string {
  const lang = language.toLowerCase();
  if (lang === 'ta') return 'TA';
  if (lang === 'si') return 'SI';
  return 'EN';
}

function statusLabel(status: string): string {
  if (status === 'complete') return 'Complete';
  if (status === 'error') return 'Error';
  return 'Partial';
}

function formatDurationMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return `${minutes}m ${rest}s`;
}

function pipelineTimingLine(timing: SevenAgentPipelineTiming | null | undefined): string | null {
  if (!timing) return null;
  const parts = [
    `${formatDurationMs(timing.totalMs)} total`,
    `S1 ${formatDurationMs(timing.stage1Ms)}`,
    `S7 ${formatDurationMs(timing.stage7Ms)}`,
  ];
  if (timing.fallbackReason) parts.push(timing.fallbackReason);
  return parts.join(' · ');
}

function formatWhen(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return iso;
  }
}

export function PlatformAuditPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [items, setItems] = useState<ArchiveSessionSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [language, setLanguage] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const pageSize = 50;

  const filters = useMemo(
    () => ({
      language: language || undefined,
      email: email.trim() || undefined,
      status: status || undefined,
      limit: pageSize,
      offset,
    }),
    [language, email, status, offset],
  );

  useEffect(() => {
    setOffset(0);
  }, [language, email, status]);

  useEffect(() => {
    if (!open) {
      // Clear the cross-user feed when the drawer closes (incl. auth switch).
      setItems([]);
      setTotal(0);
      setOffset(0);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void listPlatformResearches(filters)
      .then(page => {
        if (cancelled) return;
        setItems(prev => (filters.offset > 0 ? [...prev, ...page.researches] : page.researches));
        setTotal(page.total);
      })
      .catch((err: Error & { status?: number }) => {
        if (cancelled) return;
        setError(err.message || 'Unable to load platform researches.');
        if (filters.offset === 0) {
          setItems([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, filters]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex justify-end bg-black/35"
      role="dialog"
      aria-modal="true"
      aria-label="Platform Audit"
      data-testid="platform-audit-panel"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-stone-200 bg-[#FBF7EE] shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-emerald-800/30 bg-white text-emerald-900">
              <Shield className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <p className="text-[13px] font-bold text-[#073C30]">Platform Audit</p>
              <p className="text-[11px] text-stone-600">{total} sessions</p>
            </div>
          </div>
          <button
            type="button"
            data-testid="platform-audit-close"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-700"
            aria-label="Close Platform Audit"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>

        <div className="grid grid-cols-3 gap-2 border-b border-stone-200 px-3 py-2">
          <label className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
            Language
            <select
              data-testid="platform-audit-filter-language"
              value={language}
              onChange={e => setLanguage(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[12px] text-stone-800"
            >
              <option value="">All</option>
              <option value="en">EN</option>
              <option value="ta">TA</option>
              <option value="si">SI</option>
            </select>
          </label>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
            Status
            <select
              data-testid="platform-audit-filter-status"
              value={status}
              onChange={e => setStatus(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[12px] text-stone-800"
            >
              <option value="">All</option>
              <option value="complete">Complete</option>
              <option value="partial">Partial</option>
              <option value="error">Error</option>
            </select>
          </label>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
            Email
            <input
              data-testid="platform-audit-filter-email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="filter…"
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[12px] text-stone-800"
            />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3">
          {loading && (
            <p className="px-1 py-6 text-center text-[12px] text-stone-500">Loading sessions…</p>
          )}
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-800">
              {error}
            </p>
          )}
          {!loading && !error && items.length === 0 && (
            <p className="px-1 py-6 text-center text-[12px] text-stone-500">No research sessions yet.</p>
          )}
          <ul className="space-y-2">
            {items.map(item => (
              <li key={item.id}>
                <button
                  type="button"
                  data-testid={`platform-audit-item-${item.id}`}
                  onClick={() => {
                    onClose();
                    window.location.hash = `#/hub/research?archiveId=${encodeURIComponent(item.id)}&audit=1&lang=${encodeURIComponent(item.language)}&q=${encodeURIComponent(item.question)}`;
                  }}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-left shadow-2xs transition hover:border-emerald-800/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-[13px] font-semibold text-stone-900">{item.question}</p>
                    <span className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] font-bold text-stone-700">
                      {langBadge(item.language)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-900">
                      {item.userEmail || item.userId}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        item.status === 'complete'
                          ? 'bg-emerald-100 text-emerald-900'
                          : item.status === 'error'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {statusLabel(item.status)}
                    </span>
                    <span
                      className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700"
                      data-testid={`audit-written-${item.id}`}
                    >
                      Written {(item.writtenReady ?? item.bayanReady) ? 'ready' : '—'}
                    </span>
                    <span
                      className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700"
                      data-testid={`audit-bayan-script-${item.id}`}
                    >
                      Bayan script {(item.bayanScriptReady ?? item.bayanReady) ? 'ready' : '—'}
                    </span>
                    <span
                      className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700"
                      data-testid={`audit-bayan-audio-${item.id}`}
                    >
                      Bayan audio {item.bayanAudioReady ? 'ready' : '—'}
                    </span>
                    <span
                      className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700"
                      data-testid={`audit-rt-script-${item.id}`}
                    >
                      RT script {(item.roundtableScriptReady ?? item.podcastReady) ? 'ready' : '—'}
                    </span>
                    <span
                      className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700"
                      data-testid={`audit-rt-audio-${item.id}`}
                    >
                      RT audio {item.roundtableAudioReady ? 'ready' : '—'}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-stone-500">{formatWhen(item.createdAt)}</p>
                  {(() => {
                    const timing = pipelineTimingLine(item.pipelineTiming);
                    if (!timing) return null;
                    return (
                      <p
                        className="mt-0.5 text-[10px] text-stone-600"
                        data-testid={`platform-audit-timing-${item.id}`}
                      >
                        {timing}
                      </p>
                    );
                  })()}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <footer className="space-y-2 border-t border-stone-200 px-4 py-2 text-[10px] text-stone-500">
          {items.length < total && (
            <button
              type="button"
              data-testid="platform-audit-load-more"
              disabled={loading}
              onClick={() => setOffset(items.length)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[12px] font-semibold text-emerald-950 hover:border-emerald-800/50 disabled:opacity-60"
            >
              {loading ? 'Loading…' : `Load more (${items.length} of ${total})`}
            </button>
          )}
          <span className="inline-flex items-center gap-1">
            <Radar className="h-3 w-3" aria-hidden />
            Auditor-only feed · never shown as Admin Cockpit
          </span>
        </footer>
      </aside>
    </div>
  );
}
