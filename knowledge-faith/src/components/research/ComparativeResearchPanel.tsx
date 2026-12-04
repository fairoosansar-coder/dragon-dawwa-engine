/**
 * Opt-in Comparative Research controls + pipeline status pills + sources drawer.
 * Mode / traditions / run state are owned by ResearchDesk so the top Run CTA stays unified.
 * Full dossier / studio transcript live on the 7-role board — not duplicated here.
 */

import { useMemo, useState } from 'react';
import { useApp } from '../../lib/store.tsx';
import { profileFontClass } from '../../lib/typography.ts';
import {
  COMPARATIVE_ROLE_STAGES,
  TRADITION_LABELS,
  type FaithTradition,
  type ComparativeAsyncStage,
  type ComparativeRoleStatus,
  type ComparativeEvidenceRecord,
  type ComparativeScholarlyDossier,
  type ComparativeStudioCue,
  type ResearchMode,
} from '../../shared/research/comparative.ts';
import { normalizeComparativeCanonicalUrl } from '../../shared/research/canonicalUrls.ts';

type Pipeline = {
  research: string;
  scriptCheck: string;
  audio: string;
  humanReview: string;
};

export interface ComparativeSpokenLineView {
  id: string;
  speaker: string;
  text: string;
  claimIds: string[];
  evidenceIds?: string[];
  actId?: string;
}

export interface ComparativePanelResult {
  runId: string;
  /** Question that produced this run — keep board heading stable if the input box changes. */
  question: string;
  traditions: FaithTradition[];
  roles: ComparativeRoleStatus[];
  pipelineStatuses: Pipeline;
  asyncStage?: ComparativeAsyncStage;
  personalPlaybackUnlocked: boolean;
  scriptText: string;
  showNotes: string;
  spokenLines?: ComparativeSpokenLineView[];
  studioCues?: ComparativeStudioCue[];
  dossier?: ComparativeScholarlyDossier | null;
  evidence: ComparativeEvidenceRecord[];
  limitations: string[];
  verificationNote: string;
}

const ALL: FaithTradition[] = ['islam', 'christianity', 'hinduism', 'buddhism'];

function pillClass(status: string): string {
  if (status === 'done') return 'border-pine/35 bg-sand text-pine';
  if (status === 'failed') return 'border-rose-400/50 bg-rose-50 text-rose-900';
  if (status === 'running') return 'border-gold/55 bg-[#F9E7B9]/55 text-ink';
  return 'border-gold/30 bg-parchment text-muted';
}

export function ComparativeResearchPanel({
  enabled,
  comparativeAvailable = true,
  question,
  mode,
  traditions,
  result,
  error,
  busy,
  onModeChange,
  onTraditionsChange,
  onQuestionRetain,
  onSuggest,
}: {
  enabled: boolean;
  /** When false, Interfaith Comparative can be selected but runs are unavailable. */
  comparativeAvailable?: boolean;
  question: string;
  mode: ResearchMode;
  traditions: FaithTradition[];
  result: ComparativePanelResult | null;
  error: string | null;
  busy?: boolean;
  onModeChange: (mode: ResearchMode) => void;
  onTraditionsChange: (traditions: FaithTradition[]) => void;
  onQuestionRetain?: (q: string) => void;
  onSuggest?: () => void | Promise<void>;
}) {
  const { t, lang } = useApp();
  const [sourcesOpen, setSourcesOpen] = useState(false);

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

  function toggleTradition(id: FaithTradition) {
    if (id === 'islam') return; // Islam is always included in comparative mode
    const next = traditions.includes(id)
      ? traditions.filter(item => item !== id)
      : [...traditions, id];
    onTraditionsChange(next.includes('islam') ? next : ['islam', ...next]);
  }

  async function suggest() {
    if (onSuggest) {
      await onSuggest();
      return;
    }
    // Fallback: client-side suggestion without retaining server question rewrite.
    const { suggestTraditionsFromQuestion } = await import('../../shared/research/comparative.ts');
    const next = suggestTraditionsFromQuestion(question);
    onTraditionsChange(next.includes('islam') ? next : ['islam', ...next]);
    onQuestionRetain?.(question);
  }

  return (
    <section
      data-testid="comparative-research-panel"
      data-research-mode={mode}
      className={`${profileFontClass(lang)} mt-3 space-y-3 rounded-2xl border border-gold/45 bg-parchment p-3 text-[13px] text-ink`}
    >
      <div className="flex flex-wrap items-center gap-2" data-testid="research-mode-toggle">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-pine/70">{t.researchModeLabel}</span>
        <button
          type="button"
          data-testid="mode-islamic"
          data-mode-chrome={mode === 'islamic' ? 'active' : 'idle'}
          aria-pressed={mode === 'islamic'}
          // Explicit deep-pine + gold-leaf hex (not mint/white) — matches #149 contrast polish.
          style={
            mode === 'islamic'
              ? { backgroundColor: '#073C30', color: '#F9E7B9', borderColor: '#073C30' }
              : undefined
          }
          className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${
            mode === 'islamic'
              ? 'border-[#073C30] bg-[#073C30] text-[#F9E7B9]'
              : 'border-gold/40 bg-sand text-ink hover:border-pine/50'
          }`}
          onClick={() => onModeChange('islamic')}
        >
          {t.islamicResearch}
        </button>
        <button
          type="button"
          data-testid="mode-comparative"
          data-mode-chrome={mode === 'comparative' ? 'active' : 'idle'}
          aria-pressed={mode === 'comparative'}
          disabled={!comparativeAvailable}
          title={
            comparativeAvailable
              ? undefined
              : 'Interfaith Comparative is not enabled on this deployment'
          }
          style={
            mode === 'comparative'
              ? { backgroundColor: '#073C30', color: '#F9E7B9', borderColor: '#073C30' }
              : undefined
          }
          className={`rounded-full border px-3 py-1 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${
            mode === 'comparative'
              ? 'border-[#073C30] bg-[#073C30] text-[#F9E7B9]'
              : 'border-gold/40 bg-sand text-ink hover:border-pine/50'
          }`}
          onClick={() => {
            if (!comparativeAvailable) return;
            onModeChange('comparative');
          }}
        >
          {t.comparativeResearch}
        </button>
      </div>

      {!comparativeAvailable && (
        <p
          data-testid="comparative-unavailable-note"
          className="text-[12px] leading-relaxed text-ink/70"
        >
          Interfaith Comparative desks are not enabled on this deployment yet. Islamic Deep Research stays available with the same primary-text discipline.
        </p>
      )}

      {mode === 'comparative' && comparativeAvailable && (
        <div className="flex flex-wrap gap-2" data-testid="tradition-selector">
          {ALL.map(id => (
            <button
              key={id}
              type="button"
              data-tradition={id}
              disabled={id === 'islam' || busy}
              aria-pressed={traditions.includes(id)}
              className={`rounded-full border px-2.5 py-1 text-[13px] ${traditions.includes(id) ? 'border-pine/50 bg-sand font-semibold text-pine' : 'border-gold/30 bg-parchment text-muted'}`}
              onClick={() => toggleTradition(id)}
            >
              {TRADITION_LABELS[id]}
            </button>
          ))}
          <button
            type="button"
            className="text-[13px] font-semibold text-pine underline disabled:opacity-50"
            disabled={busy}
            onClick={() => void suggest()}
          >
            {t.suggestFromQuestion}
          </button>
        </div>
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
          <p className="text-[11px] text-muted">{result.verificationNote}</p>
          {result.asyncStage && (
            <p className="text-[11px] font-semibold text-pine" data-testid="comparative-async-stage">
              Stage: {result.asyncStage.replace(/_/g, ' ')}
            </p>
          )}
          <p className="text-[13px] text-ink" data-testid="comparative-roles-progress">
            {t.rolesCompletedLabel}{' '}
            {result.roles.filter(r => r.applicable && r.status === 'completed').length}
            {' / '}
            {t.applicableLabel} {result.roles.filter(r => r.applicable).length}
            {' · '}
            {result.personalPlaybackUnlocked ? t.playbackUnlocked : t.playbackLocked}
          </p>
          <ul className="grid gap-1 text-[11px] text-muted sm:grid-cols-2">
            {result.roles.map(role => {
              const stage = COMPARATIVE_ROLE_STAGES.find(item => item.id === role.id);
              const label = stage?.label[lang] ?? stage?.label.en ?? role.label;
              return (
                <li key={role.id} data-role={role.id} data-role-status={role.status}>
                  {label}:{' '}
                  {role.status === 'not_needed'
                    ? t.notNeeded
                    : role.status === 'completed'
                      ? t.statusCompleted
                      : role.status === 'pending'
                        ? t.loading
                        : role.status === 'running'
                          ? t.asking
                          : role.status === 'failed'
                            ? t.retry
                            : role.status}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted">{t.aiPlayerNotice}</span>
            <button
              type="button"
              data-testid="view-sources"
              className="rounded-full border border-gold/45 bg-sand px-2.5 py-0.5 text-[11px] font-semibold text-pine"
              onClick={() => setSourcesOpen(open => !open)}
            >
              {t.viewSources}
            </button>
          </div>
          {sourcesOpen && (
            <aside
              data-testid="sources-drawer"
              className="max-h-56 overflow-auto rounded-xl border border-gold/40 bg-sand p-2 text-[11px] leading-relaxed text-ink"
            >
              {result.evidence.map(item => (
                <div key={item.id} className="border-b border-stone-200/70 py-1.5 last:border-0">
                  <div className="font-semibold">
                    [{item.tradition}] {item.work} · {item.locator}
                  </div>
                  <div className="text-stone-600">{item.edition}</div>
                  <p>{item.permittedExcerpt}</p>
                  {(() => {
                    const href = normalizeComparativeCanonicalUrl(item.canonicalUrl, {
                      work: item.work,
                      locator: item.locator,
                      tradition: item.tradition,
                    });
                    return href ? (
                      <a className="text-emerald-800 underline" href={href} target="_blank" rel="noreferrer">
                        {href}
                      </a>
                    ) : null;
                  })()}
                </div>
              ))}
              {!result.evidence.length && <p>{t.noPrimaryEditions}</p>}
            </aside>
          )}
          {/* Transcript + dossier render once on the 7-role board — not duplicated here. */}
          {result.limitations.length > 0 && (
            <ul className="text-[11px] text-muted" data-testid="comparative-limitations">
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
