import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  FlaskConical,
  Library,
  Radio,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useRemote } from '../../lib/api.ts';
import { useApp } from '../../lib/store.tsx';
import { profileFontClass, wallFontClass } from '../../lib/typography.ts';
import {
  formatConfidencePercent,
  isSourcesOnlyOrUnavailable,
  preferNewerDossier,
  sortDossiersNewestFirst,
  type SevenAgentResearchDossier,
} from '../../shared/sevenAgentTypes.ts';
import { normalizeResearchQuestion } from '../../shared/modernWorldBenchmarks.ts';
import { LANGUAGE_NAMES, type Lang } from '../../shared/sources.ts';
import {
  podcastAvailability,
  readSavedResearch,
  writeSavedResearch,
  type SavedResearchRecord,
} from '../../engine/utils/savedResearch.ts';
import { languageLabel } from '../../engine/utils/contentLanguage.ts';

interface HistoryPayload {
  items: SevenAgentResearchDossier[];
  saved: SevenAgentResearchDossier[];
  savedIds: string[];
}

export type JobHistoryItem = {
  id: string;
  question: string;
  language?: string;
  href: string;
};

/**
 * Single collapsible Saved Research Archive below the workspace.
 * Replaces the duplicate 7-agent history grids + separate saved-research lists.
 * Also surfaces local Hadith workbench SavedResearchRecord entries.
 */
export function RecentSevenAgentDossiers({
  activeQuestion,
  onSelectDossier,
  onOpenRoundtable,
  jobHistory = [],
  onOpenLocalSaved,
  onResearchLocalAgain,
  defaultOpen = false,
}: {
  activeQuestion?: string;
  onSelectDossier: (dossier: SevenAgentResearchDossier) => void;
  onOpenRoundtable?: (dossier: SevenAgentResearchDossier) => void;
  jobHistory?: JobHistoryItem[];
  onOpenLocalSaved?: (record: SavedResearchRecord) => void;
  onResearchLocalAgain?: (record: SavedResearchRecord) => void;
  defaultOpen?: boolean;
}) {
  const { t, lang, uiTheme, saved, isDossierSaved, toggleDossier } = useApp();
  const isObsidian = uiTheme === 'obsidian';
  const remote = useRemote<HistoryPayload>(`/api/research/seven-agents/history?lang=${lang}`);
  const [open, setOpen] = useState(defaultOpen);
  const [localSaved, setLocalSaved] = useState<SavedResearchRecord[]>([]);

  useEffect(() => {
    const load = () => setLocalSaved(readSavedResearch());
    load();
    window.addEventListener('hadith_search_updated', load);
    return () => window.removeEventListener('hadith_search_updated', load);
  }, []);

  const combined = useMemo(() => {
    const map = new Map<string, SevenAgentResearchDossier>();
    const merge = (d: SevenAgentResearchDossier) => {
      const k = d.question.trim().toLowerCase();
      const existing = map.get(k);
      map.set(k, existing ? preferNewerDossier(existing, d) : d);
    };
    for (const d of saved.dossiers ?? []) merge(d);
    for (const d of remote.data?.saved ?? []) merge(d);
    for (const d of remote.data?.items ?? []) merge(d);
    // Show the full merged set in the drawer (desk history keeps up to 20;
    // Saved Library remains available for bookmark management).
    return sortDossiersNewestFirst([...map.values()]);
  }, [saved.dossiers, remote.data]);

  // Hide prior-desk links that already appear as finished 7-agent cards (same question).
  // Keep the job link when the only matching dossier is sources_only / unavailable.
  const uniqueJobHistory = useMemo(() => {
    const finishedQuestions = new Set(
      combined
        .filter(d => !isSourcesOnlyOrUnavailable(d))
        .map(d => normalizeResearchQuestion(d.question))
        .filter(Boolean),
    );
    return jobHistory.filter(item => {
      const key = normalizeResearchQuestion(item.question);
      return !key || !finishedQuestions.has(key);
    });
  }, [combined, jobHistory]);

  // Suppress a device-saved report only when a completed, same-language archive
  // dossier already carries usable analysis text — never hide on question-only match.
  const uniqueLocalSaved = useMemo(() => {
    return localSaved.filter(item => {
      const key = normalizeResearchQuestion(item.question);
      if (!key) return true;
      const match = combined.find(d => {
        if (normalizeResearchQuestion(d.question) !== key) return false;
        if ((d.lang ?? lang) !== item.language) return false;
        if (isSourcesOnlyOrUnavailable(d)) return false;
        return Boolean(
          d.executiveSummary?.trim()
          || d.roundtableScriptText?.trim()
          || (d.agents?.length ?? 0) > 0,
        );
      });
      return !match;
    });
  }, [combined, localSaved, lang]);

  const archiveEmpty =
    combined.length === 0 && uniqueJobHistory.length === 0 && uniqueLocalSaved.length === 0;
  if (archiveEmpty) return null;

  const title =
    lang === 'ta'
      ? 'சேமிக்கப்பட்ட ஆய்வு காப்பகம்'
      : lang === 'si'
        ? 'සුරැකි පර්යේෂණ සංරක්ෂණය'
        : 'Saved Research Archive';
  const subtitle =
    lang === 'ta'
      ? '7-முகவர் அறிக்கைகள் மற்றும் முந்தைய ஆய்வுகள் — ஒரே இடத்தில்'
      : lang === 'si'
        ? 'නියෝජිත 7 වාර්තා සහ පෙර පර්යේෂණ — එකම ලාච්චුවක'
        : '7-agent dossiers and prior research — one drawer below the workspace';

  const totalCount = combined.length + uniqueJobHistory.length + uniqueLocalSaved.length;

  const removeLocal = (id: string) => {
    const next = localSaved.filter(item => item.id !== id);
    setLocalSaved(next);
    writeSavedResearch(next);
  };

  const formatSavedDate = (timestamp: number): string =>
    new Date(timestamp).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  return (
    <section
      data-testid="recent-seven-agent-dossiers"
      data-saved-research-archive="true"
      style={
        isObsidian
          ? { backgroundColor: '#0A2920', color: '#F7F2E4', borderColor: 'rgba(212,175,55,0.35)' }
          : { backgroundColor: '#FFFFFF', color: '#1C1917', borderColor: '#E5DEC9' }
      }
      className={`${profileFontClass(lang)} rounded-3xl border p-4 shadow-xs sm:p-5`}
    >
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          data-testid="saved-research-archive-toggle"
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
        >
          <span
            style={{ backgroundColor: '#073C30', color: '#D4AF37' }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-2xs"
          >
            <Library className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3
              style={{ color: isObsidian ? '#F9E7B9' : '#0F2922' }}
              className="text-xs font-extrabold uppercase tracking-wider sm:text-sm"
            >
              {title}
            </h3>
            <p style={{ color: isObsidian ? '#C8D6CE' : '#57534E' }} className="text-[11px]">
              {subtitle}
              <span className="ml-1 font-semibold">· {totalCount}</span>
            </p>
          </div>
          <span className="ml-auto inline-flex shrink-0 items-center">
            {open ? (
              <ChevronUp className="h-4 w-4 opacity-70" aria-hidden />
            ) : (
              <ChevronDown className="h-4 w-4 opacity-70" aria-hidden />
            )}
          </span>
        </button>
        <a
          href="#/saved"
          style={{ color: isObsidian ? '#E5C158' : '#073C30' }}
          className="shrink-0 text-xs font-extrabold underline"
        >
          {lang === 'ta'
            ? `சேமித்தவை (${(saved.dossiers ?? []).length}) →`
            : lang === 'si'
              ? `සුරැකි ලැයිස්තුව (${(saved.dossiers ?? []).length}) →`
              : `Open Saved Library (${(saved.dossiers ?? []).length}) →`}
        </a>
      </div>

      {open && (
        <div className="mt-3.5 space-y-4 border-t border-stone-200/40 pt-3.5">
          {combined.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {combined.map(item => {
                const isSaved = isDossierSaved(item.id) || isDossierSaved(item.question);
                const isCurrent =
                  activeQuestion?.trim().toLowerCase() === item.question.trim().toLowerCase();
                const itemLang: Lang = item.lang ?? lang;
                // Dossier confidenceScore is already percent-points from
                // normalizeGeneratedDossier — format as-is (never re-scale ≤1 → 100%).
                // sources_only / unavailable keep a null badge.
                const confidenceLabel = isSourcesOnlyOrUnavailable(item)
                  ? null
                  : formatConfidencePercent(item.confidenceScore);

                return (
                  <article
                    key={item.id}
                    data-testid={`recent-dossier-card-${item.id}`}
                    onClick={event => {
                      if ((event.target as HTMLElement).closest('button, a')) return;
                      onSelectDossier(item);
                    }}
                    style={
                      isObsidian
                        ? {
                            backgroundColor: isCurrent ? '#134233' : '#0D3529',
                            color: '#F7F2E4',
                            borderColor: isCurrent ? '#D4AF37' : 'rgba(212,175,55,0.28)',
                          }
                        : {
                            backgroundColor: isCurrent ? '#FFFBEB' : '#FAF8F3',
                            color: '#1C1917',
                            borderColor: isCurrent ? '#F59E0B' : '#E5DEC9',
                          }
                    }
                    className="flex flex-col justify-between rounded-2xl border p-3.5 shadow-2xs transition hover:shadow-xs cursor-pointer"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            style={{
                              backgroundColor: '#FEF3C7',
                              color: '#78350F',
                              borderColor: '#F59E0B',
                            }}
                            className="rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold"
                          >
                            {confidenceLabel == null
                              ? 'Sources only · no verdict %'
                              : `${confidenceLabel} · 7/7 Agents`}
                          </span>
                          <span
                            style={{ backgroundColor: '#CCFBF1', color: '#115E59' }}
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                          >
                            <FlaskConical className="h-2.5 w-2.5" aria-hidden />
                            <span>1 Step Ahead</span>
                          </span>
                          <span className="rounded-full border border-stone-300/60 px-2 py-0.5 text-[10px] font-semibold">
                            {LANGUAGE_NAMES[itemLang]?.native ?? 'EN'}
                          </span>
                        </div>

                        <button
                          type="button"
                          data-testid={`toggle-save-recent-${item.id}`}
                          aria-label={isSaved ? 'Remove from Saved Library' : 'Save to Library'}
                          aria-pressed={isSaved}
                          onClick={() => toggleDossier(item)}
                          style={
                            isSaved
                              ? {
                                  backgroundColor: '#FEF3C7',
                                  color: '#78350F',
                                  borderColor: '#D4AF37',
                                }
                              : {
                                  backgroundColor: '#FFFFFF',
                                  color: '#073C30',
                                  borderColor: '#D6C8A9',
                                }
                          }
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer"
                        >
                          {isSaved ? (
                            <>
                              <BookmarkCheck className="h-3 w-3 text-[#B45309]" aria-hidden />
                              <span>Saved ✓</span>
                            </>
                          ) : (
                            <>
                              <Bookmark className="h-3 w-3" aria-hidden />
                              <span>Save</span>
                            </>
                          )}
                        </button>
                      </div>

                      <h4
                        lang={itemLang}
                        style={{ color: isObsidian ? '#F9E7B9' : '#0F2922' }}
                        className={`${wallFontClass(itemLang, item.question)} mt-2 line-clamp-1 text-sm font-extrabold`}
                      >
                        “{item.question}”
                      </h4>

                      <p
                        lang={itemLang}
                        style={{ color: isObsidian ? '#EAE3D2' : '#3F3A32' }}
                        className="mt-1 line-clamp-2 text-xs leading-relaxed"
                      >
                        {item.verdictHeadline}
                      </p>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200/30 pt-2.5">
                      <button
                        type="button"
                        data-testid={`reopen-recent-dossier-${item.id}`}
                        onClick={() => onSelectDossier(item)}
                        style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold shadow-2xs hover:opacity-95 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3 text-[#D4AF37]" aria-hidden />
                        <span>Reopen 7-Agent Report →</span>
                      </button>

                      {onOpenRoundtable && (
                        <button
                          type="button"
                          onClick={() => onOpenRoundtable(item)}
                          style={{
                            backgroundColor: isObsidian ? '#134233' : '#FFFFFF',
                            color: isObsidian ? '#F9E7B9' : '#073C30',
                            borderColor: '#D4AF37',
                          }}
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                        >
                          <Radio className="h-3 w-3 text-[#D4AF37]" aria-hidden />
                          <span>Roundtable</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {uniqueLocalSaved.length > 0 && (
            <div data-testid="saved-research-library">
              <p
                style={{ color: isObsidian ? '#C8D6CE' : '#78716C' }}
                className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider"
              >
                <Clock className="h-3 w-3" aria-hidden />
                Device-saved workbench reports
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {uniqueLocalSaved.map(item => {
                  const selected =
                    activeQuestion?.trim() === item.question.trim() && item.language === lang;
                  return (
                    <div key={item.id} className="relative">
                      <div
                        data-testid="saved-research-card"
                        onClick={event => {
                          if ((event.target as HTMLElement).closest('button')) return;
                          onOpenLocalSaved?.(item);
                        }}
                        className={`flex h-full w-full flex-col gap-2 rounded-xl border p-3.5 text-left shadow-sm transition ${
                          selected
                            ? 'border-[#0f6b4c] ring-2 ring-[#0f6b4c]'
                            : isObsidian
                              ? 'border-[rgba(212,175,55,0.28)] bg-[#0D3529]'
                              : 'border-[#d4bc86] bg-[#fffaf3]'
                        }`}
                      >
                        <span className="flex items-center gap-1 text-[10px] font-medium opacity-80">
                          <Clock className="h-3 w-3" aria-hidden />
                          {formatSavedDate(item.savedAt || item.timestamp)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenLocalSaved?.(item)}
                          className="line-clamp-3 break-words text-left text-sm font-semibold leading-snug cursor-pointer"
                        >
                          {item.question}
                        </button>
                        <span className="text-[11px] opacity-80">
                          Content language: {languageLabel(item.language)}
                        </span>
                        <span className="text-[11px] font-semibold text-[#0f6b4c]">
                          {podcastAvailability(item)}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-2 border-t border-stone-200/30 pt-2">
                          <button
                            type="button"
                            data-testid="saved-view-report"
                            onClick={() => onOpenLocalSaved?.(item)}
                            style={{ backgroundColor: '#0F6B4C', color: '#FFFFFF' }}
                            className="rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer"
                          >
                            Open report
                          </button>
                          {onResearchLocalAgain && (
                            <button
                              type="button"
                              data-testid="saved-research-again"
                              onClick={() => onResearchLocalAgain(item)}
                              className="rounded-lg px-2 py-1 text-[10px] font-semibold underline cursor-pointer"
                            >
                              Run Research Again
                            </button>
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLocal(item.id)}
                        className="absolute right-2 top-2 rounded p-1 opacity-70 hover:opacity-100 cursor-pointer"
                        title="Remove from history"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {uniqueJobHistory.length > 0 && (
            <div data-testid="saved-research-job-history">
              <p
                style={{ color: isObsidian ? '#C8D6CE' : '#78716C' }}
                className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider"
              >
                <Clock className="h-3 w-3" aria-hidden />
                {t.priorDeskResearch}
              </p>
              <ul className="space-y-2">
                {uniqueJobHistory.map(item => (
                  <li key={item.id}>
                    <a
                      href={item.href}
                      className="text-sm font-medium text-pine hover:underline"
                    >
                      {item.question}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Alias used by Research Desk layout docs / call sites. */
export const SavedResearchArchive = RecentSevenAgentDossiers;
