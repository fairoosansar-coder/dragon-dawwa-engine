/**
 * Opt-in Comparative Research controls + pipeline status pills + sources drawer.
 * Preserves Islamic-only default; scope is retained across follow-ups unless changed.
 */

import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../lib/store.tsx';
import {
  TRADITION_LABELS,
  type FaithTradition,
  type ComparativeRoleStatus,
  type ComparativeEvidenceRecord,
} from '../../shared/research/comparative.ts';

type Pipeline = {
  research: string;
  scriptCheck: string;
  audio: string;
  humanReview: string;
};

export interface ComparativePanelResult {
  runId: string;
  traditions: FaithTradition[];
  roles: ComparativeRoleStatus[];
  pipelineStatuses: Pipeline;
  personalPlaybackUnlocked: boolean;
  scriptText: string;
  showNotes: string;
  evidence: ComparativeEvidenceRecord[];
  limitations: string[];
  verificationNote: string;
}

const ALL: FaithTradition[] = ['islam', 'christianity', 'hinduism', 'buddhism'];

function pillClass(status: string): string {
  if (status === 'done') return 'border-emerald-600/40 bg-emerald-50 text-emerald-900';
  if (status === 'failed') return 'border-rose-400/50 bg-rose-50 text-rose-900';
  if (status === 'running') return 'border-amber-400/50 bg-amber-50 text-amber-950';
  return 'border-stone-300 bg-stone-50 text-stone-600';
}

export function ComparativeResearchPanel({
  enabled,
  question,
  onQuestionRetain,
}: {
  enabled: boolean;
  question: string;
  onQuestionRetain?: (q: string) => void;
}) {
  const { t, lang } = useApp();
  const [mode, setMode] = useState<'islamic' | 'comparative'>('islamic');
  const [traditions, setTraditions] = useState<FaithTradition[]>(['islam']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ComparativePanelResult | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  useEffect(() => {
    // Preserve selected scope on follow-ups unless the user changes it.
  }, [traditions]);

  const statusPills = useMemo(() => {
    if (!result) return null;
    const p = result.pipelineStatuses;
    return [
      { id: 'research', label: t.statusResearch, status: p.research },
      { id: 'script', label: t.statusScriptCheck, status: p.scriptCheck },
      { id: 'audio', label: t.statusAudio, status: p.audio },
      {
        id: 'human',
        label: p.humanReview === 'not_recorded' ? t.humanReviewNotRecorded : t.statusHumanReview,
        status: p.humanReview === 'not_recorded' ? 'idle' : p.humanReview,
      },
    ];
  }, [result, t]);

  if (!enabled) return null;

  async function suggest() {
    setError(null);
    try {
      const res = await fetch('/api/research/comparative/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ question }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Suggest failed');
      const next = (body.suggestions as FaithTradition[]) ?? ['islam'];
      setTraditions(next.includes('islam') ? next : ['islam', ...next]);
      if (typeof body.retainedQuestion === 'string') onQuestionRetain?.(body.retainedQuestion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suggest failed');
    }
  }

  async function runComparative() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/research/comparative/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          question,
          lang,
          traditions,
          // Live adapters by default. Fixture mode is server/test-only — never force it from production UI.
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Comparative research failed');
      setResult({
        runId: body.runId,
        traditions: body.traditions,
        roles: body.roles,
        pipelineStatuses: body.pipelineStatuses,
        personalPlaybackUnlocked: body.personalPlaybackUnlocked,
        scriptText: body.episode?.scriptText ?? '',
        showNotes: body.episode?.showNotes ?? '',
        evidence: body.evidence ?? [],
        limitations: body.limitations ?? [],
        verificationNote: body.verificationNote ?? '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparative research failed');
    } finally {
      setBusy(false);
    }
  }

  function toggleTradition(id: FaithTradition) {
    if (id === 'islam') return; // Islam is always included in comparative mode
    setTraditions(prev => (prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]));
  }

  return (
    <section
      data-testid="comparative-research-panel"
      data-research-mode={mode}
      className="mt-3 space-y-3 rounded-2xl border border-stone-200/80 bg-white/70 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">{t.researchModeLabel}</span>
        <button
          type="button"
          data-testid="mode-islamic"
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${mode === 'islamic' ? 'border-emerald-700 bg-emerald-800 text-[#F9E7B9]' : 'border-stone-300 text-stone-700'}`}
          onClick={() => setMode('islamic')}
        >
          {t.islamicResearch}
        </button>
        <button
          type="button"
          data-testid="mode-comparative"
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${mode === 'comparative' ? 'border-emerald-700 bg-emerald-800 text-[#F9E7B9]' : 'border-stone-300 text-stone-700'}`}
          onClick={() => setMode('comparative')}
        >
          {t.comparativeResearch}
        </button>
      </div>

      {mode === 'comparative' && (
        <>
          <div className="flex flex-wrap gap-2" data-testid="tradition-selector">
            {ALL.map(id => (
              <button
                key={id}
                type="button"
                data-tradition={id}
                disabled={id === 'islam'}
                aria-pressed={traditions.includes(id)}
                className={`rounded-full border px-2.5 py-1 text-xs ${traditions.includes(id) ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-stone-300 text-stone-600'}`}
                onClick={() => toggleTradition(id)}
              >
                {TRADITION_LABELS[id]}
              </button>
            ))}
            <button type="button" className="text-xs font-semibold text-emerald-800 underline" onClick={() => void suggest()}>
              Suggest from question
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="run-comparative"
              disabled={busy || !question.trim()}
              className="rounded-full border border-[#E6C665] bg-[#064936] px-4 py-1.5 text-xs font-semibold text-[#F9E7B9] disabled:opacity-50"
              onClick={() => void runComparative()}
            >
              {busy ? 'Running…' : 'Run comparative research'}
            </button>
          </div>
        </>
      )}

      {error && (
        <p className="text-xs text-rose-700" data-testid="comparative-error">
          {error}
        </p>
      )}

      {statusPills && (
        <div className="flex flex-wrap gap-1.5" data-testid="comparative-status-pills">
          {statusPills.map(pill => (
            <span
              key={pill.id}
              data-status-pill={pill.id}
              data-status={pill.status}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${pillClass(pill.status)}`}
            >
              {pill.label}
            </span>
          ))}
        </div>
      )}

      {result && (
        <div className="space-y-2" data-testid="comparative-result">
          <p className="text-[11px] text-stone-600">{result.verificationNote}</p>
          <p className="text-xs text-stone-700">
            Roles completed {result.roles.filter(r => r.applicable && (r.status === 'completed' || r.status === 'failed' || r.status === 'not_needed')).length}
            {' / '}
            applicable {result.roles.filter(r => r.applicable).length}
            {' · '}
            Playback {result.personalPlaybackUnlocked ? 'unlocked' : 'locked'}
          </p>
          <ul className="grid gap-1 text-[11px] text-stone-600 sm:grid-cols-2">
            {result.roles.map(role => (
              <li key={role.id} data-role={role.id} data-role-status={role.status}>
                {role.label}: {role.status === 'not_needed' ? 'Not needed' : role.status}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-amber-900">{t.aiPlayerNotice}</span>
            <button
              type="button"
              data-testid="view-sources"
              className="rounded-full border border-stone-300 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900"
              onClick={() => setSourcesOpen(open => !open)}
            >
              {t.viewSources}
            </button>
          </div>
          {sourcesOpen && (
            <aside
              data-testid="sources-drawer"
              className="max-h-56 overflow-auto rounded-xl border border-stone-200 bg-[#FAF6EC] p-2 text-[11px] leading-relaxed text-stone-800"
            >
              {result.evidence.map(item => (
                <div key={item.id} className="border-b border-stone-200/70 py-1.5 last:border-0">
                  <div className="font-semibold">
                    [{item.tradition}] {item.work} · {item.locator}
                  </div>
                  <div className="text-stone-600">{item.edition}</div>
                  <p>{item.permittedExcerpt}</p>
                  {item.canonicalUrl && (
                    <a className="text-emerald-800 underline" href={item.canonicalUrl} target="_blank" rel="noreferrer">
                      {item.canonicalUrl}
                    </a>
                  )}
                </div>
              ))}
              {!result.evidence.length && <p>No primary editions opened.</p>}
            </aside>
          )}
          {result.personalPlaybackUnlocked && (
            <pre
              data-testid="comparative-script"
              className="max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-emerald-200/60 bg-emerald-50/40 p-2 text-[11px] text-stone-800"
            >
              {result.scriptText}
            </pre>
          )}
          {result.limitations.length > 0 && (
            <ul className="text-[11px] text-amber-900" data-testid="comparative-limitations">
              {result.limitations.map(item => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default ComparativeResearchPanel;
