import { accountStorageKey } from '../lib/seekerAuth.ts';
import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ScrollText,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { SharePosterModal, type SharePosterPayload } from '../client/components/SharePosterModal.tsx';
import { useRemote } from '../lib/api.ts';
import {
  BOOK_PAGE_BOOKMARKS_KEY,
  bookmarkLabel,
  buildBookReaderHash,
  readBookPageBookmarks,
  removeBookPageBookmark,
  type BookPageLocator,
} from '../lib/bookPageBookmark.ts';
import { usePronunciation, withPronunciation } from '../lib/pronunciation.ts';
import { useQuranEdition } from '../lib/quranEdition.ts';
import { useApp, useSavedResearchHistory } from '../lib/store.tsx';
import { profileFontClass, wallFontClass } from '../lib/typography.ts';
import { shownVerses, translationRequest } from '../shared/quranenc.ts';
import {
  formatDossierEvidenceLabel,
  preferNewerDossier,
  sortDossiersNewestFirst,
  type SevenAgentResearchDossier,
} from '../shared/sevenAgentTypes.ts';
import { LANGUAGE_NAMES, type Lang } from '../shared/sources.ts';
import type { Hadith, Verse } from '../shared/types.ts';
import { HadithCard, VerseCard } from '../components/cards.tsx';
import { SevenAgentResearchBoard } from '../components/research/SevenAgentResearchBoard.tsx';
import { EmptyState } from '../components/shell/widgets.tsx';
import { ErrorNote, Loading } from '../components/ui.tsx';

function savedDossierPosterPayload(dossier: SevenAgentResearchDossier, lang: Lang): SharePosterPayload {
  const hadithAgent = dossier.agents.find(a => a.agentId === 'hadith_sunnah');
  const quranAgent = dossier.agents.find(a => a.agentId === 'quran_tafsir');
  const quoteAgent = hadithAgent?.arabicQuote?.trim()
    ? hadithAgent
    : quranAgent?.arabicQuote?.trim()
      ? quranAgent
      : null;
  const arabic = (quoteAgent?.arabicQuote || '').trim();
  const ref = quoteAgent?.arabicReference?.trim() || '';
  return {
    citation: '7-Agent Research Desk',
    subtitle: (ref || dossier.question).slice(0, 72),
    arabic,
    translation: (dossier.executiveSummary || dossier.question || dossier.verdictHeadline || '').slice(0, 420),
    lang: dossier.lang ?? lang,
    shareTitle: dossier.verdictHeadline.slice(0, 120) || 'Open Passage Research',
    filename: `open-passage-research-${dossier.id.slice(0, 12)}.png`,
  };
}

function SavedVerseList({ refs }: { refs: string[] }) {
  const { lang, t } = useApp();
  const [pronunciation] = usePronunciation();
  const quranEdition = useQuranEdition();
  const request = translationRequest(
    refs.length ? `/api/quran/verses?refs=${encodeURIComponent(refs.join(','))}&lang=${lang}` : null,
    lang,
    lang,
    quranEdition.edition,
    quranEdition.loading,
  );
  const url = request ? withPronunciation(request.url, pronunciation) : null;
  const { data, error, loading, reload } = useRemote<Verse[]>(url);
  const verses = loading || quranEdition.loading ? null : shownVerses(data, lang, request?.editionKey ?? null);
  if (loading || quranEdition.loading) return <Loading />;
  if (quranEdition.error) return <ErrorNote message={quranEdition.error} onRetry={quranEdition.reload} />;
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (request && data && !verses) return <p className="text-sm text-muted">{t.quranEncUnread}</p>;
  return <div>{verses?.map(v => <VerseCard key={v.key} verse={v} compact />)}</div>;
}

function SavedHadithItem({ collection, number }: { collection: string; number: number }) {
  const { lang } = useApp();
  const { data, error, loading, reload } = useRemote<Hadith>(`/api/hadith/${collection}/${number}?lang=${lang}`);
  if (loading) return <Loading />;
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  return data ? <HadithCard hadith={data} /> : null;
}



export function SavedLibraryView() {
  const { t, lang, uiTheme, saved, toggleDossier } = useApp();
  const isObsidian = uiTheme === 'obsidian';
  const [filter, setFilter] = useState<'all' | 'research' | 'quran' | 'hadith'>('all');
  const [expandedDossierId, setExpandedDossierId] = useState<string | null>(null);
  const [openRoundtableForId, setOpenRoundtableForId] = useState<string | null>(null);
  const [pageBookmarks, setPageBookmarks] = useState<BookPageLocator[]>(() => readBookPageBookmarks());
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterPayload, setPosterPayload] = useState<SharePosterPayload | null>(null);
  const [showAllBookmarks, setShowAllBookmarks] = useState(false);
  const [versePage, setVersePage] = useState(0);
  const versePages = Math.ceil(saved.verses.length / 60);
  const page = Math.min(versePage, Math.max(0, versePages - 1));

  useEffect(() => {
    function refresh() {
      setPageBookmarks(readBookPageBookmarks());
    }
    refresh();
    function onStorage(event: StorageEvent) {
      if (event.key === accountStorageKey(BOOK_PAGE_BOOKMARKS_KEY)) refresh();
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const serverHistory = useSavedResearchHistory();

  const savedDossiers = useMemo(() => {
    const map = new Map<string, SevenAgentResearchDossier>();
    const merge = (d: SevenAgentResearchDossier) => {
      const k = `${d.lang ?? lang}:${d.question.trim().toLowerCase()}`;
      const existing = map.get(k);
      map.set(k, existing ? preferNewerDossier(existing, d) : d);
    };
    for (const d of saved.dossiers ?? []) merge(d);
    // Newest generated first across Saved Library / Hub research dossiers.
    return sortDossiersNewestFirst([...map.values()]);
  }, [saved.dossiers, lang]);

  // Do not auto-expand: collapsed card is Question + 2-line verdict + Expand Full Dossier.
  useEffect(() => {
    setExpandedDossierId(null);
    setOpenRoundtableForId(null);
  }, [filter]);

  const counts = {
    research: savedDossiers.length,
    quran: saved.verses.length,
    hadith: saved.hadith.length,
  };
  const totalCount = counts.research + counts.quran + counts.hadith + pageBookmarks.length;
  const visibleCount = filter === 'all' ? totalCount : counts[filter];
  const researchVisible = filter === 'all' || filter === 'research';

  return (
    <div
      data-testid="saved-library-view"
      className={`${profileFontClass(lang)} mx-auto min-w-0 max-w-5xl space-y-6`}
    >
      {/* Header Banner */}
      <header
        style={
          isObsidian
            ? { backgroundColor: '#0A2920', color: '#F7F2E4', borderColor: 'rgba(212,175,55,0.4)' }
            : { backgroundColor: '#FFFFFF', color: '#1C1917', borderColor: '#E2D5B5' }
        }
        className="relative overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-7"
      >
        <div
          aria-hidden
          style={{
            background: 'linear-gradient(90deg, #073C30 0%, #C89D54 50%, #073C30 100%)',
          }}
          className="absolute inset-x-0 top-0 h-1.5"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div>
            <span
              style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tracking-wider"
            >
              <Bookmark className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
              <span>PERSONAL SAVED LIBRARY & DOSSIERS</span>
            </span>

            <h1
              style={{ color: isObsidian ? '#F9E7B9' : '#0F2922' }}
              className={`${wallFontClass(lang)} mt-2.5 text-xl font-extrabold sm:text-2xl`}
            >
              {lang === 'ta'
                ? 'சேமிக்கப்பட்ட 7-முகவர் ஆய்வுகள், குர்ஆன் & ஹதீஸ்கள்'
                : lang === 'si'
                  ? 'සුරැකි නියෝජිත 7 පර්යේෂණ වාර්තා, අල්-කුර්ආන් සහ හදීස්'
                  : 'Saved 7-Agent Research Dossiers, Qur’an Verses & Hadiths'}
            </h1>
            <a className="ms-saved-books" href="#/books?shelf=saved">
              {lang === 'ta' ? 'சேமித்த நூல்கள்' : lang === 'si' ? 'සුරැකි පොත්' : 'Open saved books'}{' '}
              <span aria-hidden="true">↗</span>
            </a>
            {filter === 'all' && pageBookmarks.length > 0 && (
              <div className="mt-3 space-y-2" data-testid="saved-library-page-bookmarks">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Bookmarked pages</p>
                <ul className="min-w-0 flex-1 basis-80 space-y-1.5 [overflow-wrap:anywhere]">
                  {(showAllBookmarks ? pageBookmarks : pageBookmarks.slice(0, 6)).map(locator => (
                    <li key={`${locator.itemId}-${locator.representation}-${locator.page}-${locator.lang}-${locator.attachmentId ?? ''}`}>
                      <a
                        href={buildBookReaderHash({
                          itemId: locator.itemId,
                          representation: locator.representation,
                          readerPage: locator.page,
                          lang: locator.lang,
                          attachmentId: locator.attachmentId,
                        })}
                        className="text-sm font-medium text-pine underline decoration-gold underline-offset-2"
                      >
                        {bookmarkLabel(locator)}
                      </a>
                      <button
                        type="button"
                        className="ml-2 text-xs text-muted underline"
                        onClick={() => {
                          removeBookPageBookmark(locator);
                          setPageBookmarks(readBookPageBookmarks());
                        }}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                {pageBookmarks.length > 6 && (
                  <button type="button" aria-expanded={showAllBookmarks} onClick={() => setShowAllBookmarks(open => !open)} className="min-h-10 rounded-full border border-current/25 px-4 text-xs font-semibold">
                    {showAllBookmarks ? (lang === 'ta' ? 'சுருக்குக' : lang === 'si' ? 'අඩුවෙන් පෙන්වන්න' : 'Show fewer pages') : (lang === 'ta' ? 'அனைத்துப் பக்கங்களும்' : lang === 'si' ? 'සියලු පිටු' : 'Show all pages') + ' (' + pageBookmarks.length + ')'}
                  </button>
                )}
              </div>
            )}
          </div>

          <a
            href="#/hub/research"
            style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold shadow-xs hover:opacity-95"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
            <span>+ Run New 7-Agent Research →</span>
          </a>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="group"
          aria-label="Filter saved items"
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-200/30 pt-3.5"
        >
          {(
            [
              { id: 'all', label: `All Saved (${totalCount})` },
              {
                id: 'research',
                label: `7-Agent Research (${savedDossiers.length})`,
              },
              { id: 'quran', label: `Qur’an Verses (${saved.verses.length})` },
              { id: 'hadith', label: `Hadiths (${saved.hadith.length})` },
            ] as const
          ).map(tab => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`saved-filter-${tab.id}`}
                aria-pressed={active}
                onClick={() => setFilter(tab.id)}
                style={
                  active
                    ? { backgroundColor: '#D4AF37', color: '#031812', borderColor: '#D4AF37' }
                    : isObsidian
                      ? { backgroundColor: '#0D3529', color: '#F5EEDC', borderColor: 'rgba(212,175,55,0.3)' }
                      : { backgroundColor: '#FAF7F0', color: '#292524', borderColor: '#D6C8A9' }
                }
                className="min-h-10 rounded-full border px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer"
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {researchVisible && serverHistory.error && <ErrorNote message={serverHistory.error} onRetry={serverHistory.reload} />}
      {researchVisible && serverHistory.loading && !savedDossiers.length && <Loading />}
      {visibleCount === 0 && !(researchVisible && (serverHistory.loading || serverHistory.error)) && (
        <EmptyState>{filter === 'all' ? t.savedEmpty : t.noResults}</EmptyState>
      )}

      {/* 1. Saved 7-Agent Research Dossiers & Roundtables */}
      {(filter === 'all' || filter === 'research') && savedDossiers.length > 0 && (
        <section className="space-y-4" data-testid="saved-dossiers-section">
          {savedDossiers.map(dossier => {
            const isExpanded = expandedDossierId === dossier.id;
            const contentLang: Lang = dossier.lang ?? lang;

            return (
              <div
                key={dossier.id}
                data-testid="saved-seven-agent-card"
                style={
                  isObsidian
                    ? { backgroundColor: '#0A2920', color: '#F7F2E4', borderColor: 'rgba(212,175,55,0.4)' }
                    : { backgroundColor: '#FFFFFF', color: '#1C1917', borderColor: '#E2D5B5' }
                }
                className="rounded-3xl border p-5 shadow-sm sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-80 space-y-1.5 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        style={{ backgroundColor: '#FEF3C7', color: '#78350F', borderColor: '#F59E0B' }}
                        className="rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold"
                      >
                        {formatDossierEvidenceLabel(dossier, contentLang) ?? 'Sources only'}
                      </span>
                      <span
                        style={
                          isObsidian
                            ? { backgroundColor: '#0D3529', color: '#E5C158' }
                            : { backgroundColor: '#F5EFE2', color: '#073C30' }
                        }
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                      >
                        {LANGUAGE_NAMES[contentLang].native}
                      </span>
                    </div>

                    <h2
                      lang={contentLang}
                      style={{ color: isObsidian ? '#F9E7B9' : '#0F2922' }}
                      className={`${wallFontClass(contentLang, dossier.question)} text-lg font-extrabold sm:text-xl`}
                    >
                      “{dossier.question}”
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="saved-share-art-poster-btn"
                      title={t.menuShareArtPoster}
                      onClick={() => {
                        setPosterPayload(savedDossierPosterPayload(dossier, lang));
                        setPosterOpen(true);
                      }}
                      style={{ backgroundColor: '#073C30', color: '#F9E7B9', borderColor: 'rgba(212,175,55,0.45)' }}
                      className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                      <span>{t.menuShareArtPoster}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="remove-saved-dossier-btn"
                      title="Remove from Saved Library"
                      onClick={() => toggleDossier(dossier)}
                      style={
                        isObsidian
                          ? { backgroundColor: '#0D3529', color: '#FCA5A5', borderColor: 'rgba(248,113,113,0.35)' }
                          : { backgroundColor: '#FEF2F2', color: '#991B1B', borderColor: '#FECACA' }
                      }
                      className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                {/* Collapsed: Question + 2-line verdict only (no Listen / Roundtable chrome). */}
                {!isExpanded && (
                  <>
                    <p
                      lang={contentLang}
                      style={{ color: isObsidian ? '#F7F2E4' : '#1C1917' }}
                      className="mt-2.5 text-sm font-bold leading-snug sm:text-base"
                    >
                      {dossier.verdictHeadline}
                    </p>
                    <p
                      lang={contentLang}
                      style={{ color: isObsidian ? '#EAE3D2' : '#44403C' }}
                      className="mt-1.5 line-clamp-2 text-xs leading-relaxed sm:text-sm"
                    >
                      {dossier.executiveSummary}
                    </p>
                  </>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-200/30 pt-3.5">
                  <button
                    type="button"
                    data-testid="reopen-saved-dossier-btn"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      setExpandedDossierId(curr => (curr === dossier.id ? null : dossier.id));
                      if (isExpanded) setOpenRoundtableForId(null);
                    }}
                    style={{ backgroundColor: '#073C30', color: '#F9E7B9' }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-extrabold shadow-xs hover:opacity-95 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                    <span>
                      {isExpanded
                        ? lang === 'ta'
                          ? 'முழு அறிக்கையை மறை'
                          : lang === 'si'
                            ? 'සම්පූර්ණ වාර්තාව සඟවන්න'
                            : 'Hide Full Dossier'
                        : lang === 'ta'
                          ? 'முழு 7-முகவர் அறிக்கையை விரிவாக்கு →'
                          : lang === 'si'
                            ? 'සම්පූර්ණ නියෝජිත 7 වාර්තාව විහිදුවන්න →'
                            : 'Expand Full Dossier →'}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                    )}
                  </button>

                  {/* Studio deep-link only after expand — keeps collapsed card to one CTA */}
                  {isExpanded && (
                    <a
                      href={`#/hub/research?lang=${contentLang}&q=${encodeURIComponent(dossier.question)}`}
                      data-testid="saved-open-studio-link"
                      style={{ color: isObsidian ? '#E5C158' : '#57534E' }}
                      className="text-xs font-medium underline"
                    >
                      {lang === 'ta'
                        ? 'ஸ்டூடியோவில் மீண்டும் கேள் →'
                        : lang === 'si'
                          ? 'ස්ටුඩියෝවේ නැවත අසන්න →'
                          : 'Ask again in Studio →'}
                    </a>
                  )}
                </div>

                {/* Expanded once: full 7-Agent + Modern Science (board owns Listen / Roundtable).
                    Pass contentLang for TTS/playback of saved prose; board chrome still follows uiLang. */}
                {isExpanded && (
                  <div className="mt-5 border-t border-stone-200/40 pt-5" data-testid="saved-dossier-expanded-once">
                    <SevenAgentResearchBoard
                      dossier={dossier}
                      lang={contentLang}
                      initialDetailExpanded
                      roundtableOpen={openRoundtableForId === dossier.id}
                      onToggleRoundtable={open =>
                        setOpenRoundtableForId(open ? dossier.id : null)
                      }
                    />
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* 2. Saved Qur'an Verses */}
      {(filter === 'all' || filter === 'quran') && saved.verses.length > 0 && (
        <section
          style={
            isObsidian
              ? { backgroundColor: '#0A2920', color: '#F7F2E4', borderColor: 'rgba(212,175,55,0.35)' }
              : { backgroundColor: '#FFFFFF', color: '#1C1917', borderColor: '#E5DEC9' }
          }
          className="rounded-3xl border p-5 shadow-xs sm:p-6"
        >
          <div className="mb-3 flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#D4AF37]" aria-hidden />
            <h2 className="font-display text-base font-extrabold sm:text-lg">
              Saved Qur’an Verses ({saved.verses.length})
            </h2>
          </div>
          <SavedVerseList refs={saved.verses.slice(page * 60, (page + 1) * 60)} />
          {versePages > 1 && (
            <nav aria-label={t.cardQuran} className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-current/15 pt-3">
              <button type="button" disabled={page === 0} onClick={() => setVersePage(page - 1)} className="min-h-10 rounded-full border border-current/25 px-4 text-sm disabled:opacity-40">{t.previous}</button>
              <span aria-live="polite" className="text-sm tabular-nums">{page + 1} / {versePages}</span>
              <button type="button" disabled={page + 1 === versePages} onClick={() => setVersePage(page + 1)} className="min-h-10 rounded-full border border-current/25 px-4 text-sm disabled:opacity-40">{t.next}</button>
            </nav>
          )}
        </section>
      )}

      {/* 3. Saved Hadiths */}
      {(filter === 'all' || filter === 'hadith') && saved.hadith.length > 0 && (
        <section
          style={
            isObsidian
              ? { backgroundColor: '#0A2920', color: '#F7F2E4', borderColor: 'rgba(212,175,55,0.35)' }
              : { backgroundColor: '#FFFFFF', color: '#1C1917', borderColor: '#E5DEC9' }
          }
          className="rounded-3xl border p-5 shadow-xs sm:p-6"
        >
          <div className="mb-3 flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-[#D4AF37]" aria-hidden />
            <h2 className="font-display text-base font-extrabold sm:text-lg">
              Saved Prophetic Hadiths ({saved.hadith.length})
            </h2>
          </div>
          {saved.hadith.map(item => (
            <SavedHadithItem
              key={`${item.collection}-${item.number}`}
              collection={item.collection}
              number={item.number}
            />
          ))}
        </section>
      )}

      <SharePosterModal
        open={posterOpen}
        onClose={() => {
          setPosterOpen(false);
          setPosterPayload(null);
        }}
        payload={posterPayload}
      />
    </div>
  );
}
