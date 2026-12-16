import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Sparkles } from 'lucide-react';
import { StudioMark } from '../components/shell/studioMarks.tsx';
import type { ViewProps } from '../App.tsx';
import { TOPICS, verseOfTheDay } from '../shared/topics.ts';
import type { SurahInfo, Verse } from '../shared/types.ts';
import { useRemote } from '../lib/api.ts';
import { useShell } from '../lib/shell.tsx';
import { displayAyah, displaySurah, useReadingPlace } from '../lib/readingPlace.ts';
import { useQuranEdition } from '../lib/quranEdition.ts';
import { usePronunciation, withPronunciation } from '../lib/pronunciation.ts';
import { shownVerses, translationRequest } from '../shared/quranenc.ts';
import { useApp, useStored } from '../lib/store.tsx';
import { VerseCard } from '../components/cards.tsx';
import { FaithWallFeed } from '../components/FaithWallFeed.tsx';
import '../components/wall/wall-reading-preview.css';
import { ADMIN_SETTINGS_EVENT, readAdminSettings, submitScholarQuestion } from '../lib/verseShare.ts';
import { KnowledgeShelf } from './KnowledgePaths.tsx';
import { LibraryReader } from './LibraryReader.tsx';
import { SavedLibraryView } from './SavedLibraryView.tsx';
import { LibrarySearchBar } from '../components/hub/LibrarySearchBar.tsx';
import { openUnifiedResearchDeskHref } from '../lib/researchDesk.ts';
import { EmptyState, FeatureCard, PrayerStrip } from '../components/shell/widgets.tsx';
import { Button, Card, ErrorNote, Loading, SectionTitle } from '../components/ui.tsx';

function VerseList({ refs }: { refs: string[] }) {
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

function ScholarDraft({ focus }: { focus: boolean }) {
  const { t, lang } = useApp();
  const [draft, setDraft] = useStored<string>('kf-scholar-draft', '');
  const [copied, setCopied] = useState(false);
  const [flaggedToScholar, setFlaggedToScholar] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }, [focus]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function handleSendToScholarInbox() {
    if (draft.trim().length < 5) return;
    setSending(true);
    setSendError(null);
    try {
      await submitScholarQuestion({ question: draft.trim(), language: lang });
      setFlaggedToScholar(true);
      setTimeout(() => setFlaggedToScholar(false), 3500);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : 'Unable to send the question.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section ref={ref} id="ask-scholar" className="scroll-mt-24 rounded-3xl border border-pine/10 bg-parchment p-5 shadow-sm sm:p-6">
      <SectionTitle sub={t.scholarHint}>{t.scholarTitle}</SectionTitle>
      <label htmlFor="scholar-draft" className="sr-only">
        {t.scholarTitle}
      </label>
      <textarea
        id="scholar-draft"
        value={draft}
        onChange={e => setDraft(e.target.value.slice(0, 2000))}
        rows={5}
        placeholder={t.scholarPlaceholder}
        className="w-full rounded-2xl border border-pine/20 bg-white p-3 text-sm"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="soft" onClick={() => void copy()} disabled={!draft.trim()}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {copied ? t.scholarCopied : t.sidebarQuestion}
        </Button>
        <Button variant="soft" onClick={handleSendToScholarInbox} disabled={sending || draft.trim().length < 5}>
          <Sparkles className="h-4 w-4" aria-hidden />
          {flaggedToScholar ? 'Queued in Scholar Q&A Inbox' : 'Flag for Verified Scholar Q&A'}
        </Button>
        {draft.trim() && <span className="text-xs text-ink/50">{t.scholarSaved}</span>}
        <span className="ml-auto flex gap-3 text-sm">
          <a href="#/quran/study" className="font-medium text-pine hover:underline">
            {t.quranStudy}
          </a>
          <a href="#/hub/research" className="font-medium text-pine hover:underline">
            {t.unifiedResearchDesk}
          </a>
        </span>
      </div>
      {sendError && <p role="alert" className="mt-2 text-sm text-red-800">{sendError}</p>}
    </section>
  );
}

export default function KnowledgeHub({ sub, segments = [] }: ViewProps) {
  const { t, lang } = useApp();
  const { query } = useShell();
  const [place] = useReadingPlace();
  const surah = place.surah;
  const surahs = useRemote<SurahInfo[]>('/api/quran/surahs');
  const [topicId, setTopicId] = useState<string | null>(null);
  const [adminBannerUrl, setAdminBannerUrl] = useState(() => readAdminSettings().heroBannerUrl || '/assets/geometric-emerald.jpg');

  useEffect(() => {
    const syncBanner = () => {
      setAdminBannerUrl(readAdminSettings().heroBannerUrl || '/assets/geometric-emerald.jpg');
    };
    window.addEventListener(ADMIN_SETTINGS_EVENT, syncBanner);
    return () => window.removeEventListener(ADMIN_SETTINGS_EVENT, syncBanner);
  }, []);
  const topic = TOPICS.find(item => item.id === topicId);
  const today = useMemo(() => verseOfTheDay(new Date()), []);
  const savedRef = useRef<HTMLElement>(null);
  const q = query.trim().toLowerCase();
  const topics = TOPICS.filter(item => !q || item.title[lang].toLowerCase().includes(q) || item.refs.some(ref => ref.includes(q)));
  const current = surahs.data?.find(item => item.number === surah);

  useEffect(() => {
    if (sub !== 'saved') return;
    savedRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }, [sub]);

  // Desk entry cards — required on Hub for viewports below `lg`, where the Study & Research
  // Desks sidebar is hidden and the bottom Knowledge dock only opens `#/hub`.
  const cards = [
    {
      href: '#/hub/research',
      title: t.cardResearch,
      body: t.cardResearchBody,
      icon: <StudioMark name="knowledge" className="h-11 w-11 rounded-xl" />,
    },
    { href: '#/quran', title: t.cardQuran, body: t.cardQuranBody, icon: <StudioMark name="quran" className="h-11 w-11 rounded-xl" /> },
    { href: '#/hadith', title: t.cardHadith, body: t.cardHadithBody, icon: <StudioMark name="hadith" className="h-11 w-11 rounded-xl" /> },
    { href: '#/books', title: t.cardBooks, body: t.cardBooksBody, icon: <StudioMark name="books" className="h-11 w-11 rounded-xl" /> },
    { href: '#/spiritual', title: t.cardPillars, body: t.cardPillarsBody, icon: <StudioMark name="worship" className="h-11 w-11 rounded-xl" /> },
    { href: '#/podcast', title: t.cardPodcast, body: t.cardPodcastBody, icon: <StudioMark name="podcast" className="h-11 w-11 rounded-xl" /> },
  ].filter(card => !q || card.title.toLowerCase().includes(q) || card.body.toLowerCase().includes(q));

  if (sub === 'saved') return <SavedLibraryView />;
  if (sub === 'item' && /^\d{1,12}$/.test(segments[1] ?? '')) {
    return <LibraryReader itemId={Number(segments[1])} backHref="#/hub" />;
  }
  if ((sub === 'discover' || sub === 'deepen' || sub === 'prophet') && segments[1] === 'item' && /^\d{1,12}$/.test(segments[2] ?? '')) {
    return <LibraryReader itemId={Number(segments[2])} backHref={`#/hub/${sub}`} />;
  }
  if (sub === 'discover' || sub === 'deepen' || sub === 'prophet') return <KnowledgeShelf pathId={sub} />;
  if (sub === 'wall') return <FaithWallFeed />;

  return (
    <div className="space-y-4">
      <section
        data-knowledge-banner
        style={{ color: '#FFFFFF' }}
        className="relative overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-gradient-to-r from-[#041B14] via-[#0A2E23] to-[#041B14] text-[#FFFFFF] shadow-[0_0_25px_rgba(212,175,55,0.08)]"
      >
        <img
          src={adminBannerUrl}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-15 mix-blend-overlay"
        />
        <div className="relative flex flex-col justify-between gap-5 px-5 py-6 sm:flex-row sm:items-center sm:px-7 sm:py-7">
          <div className="min-w-0 max-w-xl text-left">
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
              {t.navHub}
            </h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-stone-200">
              {t.tagline}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start border-t border-[#E6C665]/35 pt-4 sm:items-end sm:border-s sm:border-t-0 sm:ps-6 sm:pt-0 sm:text-right">
            <p
              dir="rtl"
              lang="ar"
              style={{ color: '#F9E7B9' }}
              className="font-serif text-xl font-medium leading-snug text-[#F9E7B9] drop-shadow-sm sm:text-2xl"
            >
              طَلَبُ الْعِلْمِ فَرِيضَةٌ
            </p>
            <p style={{ color: '#D6D3D1' }} className="mt-0.5 text-[11px] text-stone-300">
              “Seeking knowledge is an obligation”
            </p>
          </div>
        </div>
      </section>

      <a
        href={openUnifiedResearchDeskHref(null, lang)}
        data-testid="hub-open-unified-research-desk"
        className="flex flex-col gap-3 rounded-3xl border border-[#D4AF37]/45 bg-gradient-to-br from-[#041B14] via-[#0A2E23] to-[#073C30] p-5 text-[#F9E7B9] shadow-sm transition hover:border-[#E6C665] sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6C665]">{t.unifiedResearchDesk}</p>
          <p className="mt-1 font-display text-xl font-bold text-[#FFFFFF] sm:text-2xl">{t.openUnifiedResearchDesk}</p>
          <p className="mt-1 text-sm leading-relaxed text-[#C8D6CE]">{t.openUnifiedResearchDeskBody}</p>
        </div>
        <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#D4AF37] px-5 py-2.5 text-sm font-bold text-[#041B14]">
          {t.openUnifiedResearchDeskCta}
        </span>
      </a>

      <PrayerStrip />

      <LibrarySearchBar surahs={surahs.data ?? null} />

      <section className="space-y-2.5" data-testid="hub-desk-cards" aria-label={t.shortcuts}>
        <SectionTitle>{t.shortcuts}</SectionTitle>
        {cards.length === 0 && <EmptyState>{t.noResults}</EmptyState>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map(card => (
            <FeatureCard key={card.href} title={card.title} body={card.body} href={card.href} icon={card.icon} />
          ))}
        </div>
      </section>

      <section className="space-y-2.5">
        <SectionTitle sub={t.pathNote}>{t.pathsTitle}</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-3">
          <FeatureCard href="#/hub/discover" title={t.discoverTitle} body={t.discoverBody} icon={<StudioMark name="discover" className="h-9 w-9 rounded-xl" />} />
          <FeatureCard href="#/hub/deepen" title={t.deepenTitle} body={t.deepenBody} icon={<StudioMark name="deepen" className="h-9 w-9 rounded-xl" />} />
          <FeatureCard href="#/hub/prophet" title={t.prophetTitle} body={t.prophetBody} icon={<StudioMark name="prophet" className="h-9 w-9 rounded-xl" />} />
        </div>
      </section>

      <div className="grid gap-3.5 lg:grid-cols-2">
        <Card>
          <SectionTitle>{t.continueReading}</SectionTitle>
          <p className="font-display text-sm font-bold text-pine sm:text-base">{current ? current.englishName : `${displaySurah(surah)}`}</p>
          {current && (
            <p className="mt-0.5 text-xs text-muted">
              {displaySurah(surah)}:{displayAyah(place.ayah)} · {current.englishNameTranslation} · {current.numberOfAyahs}
            </p>
          )}
          <a href={`#/quran/study/${surah}/${place.ayah}`} className="mt-2.5 inline-flex min-h-10 items-center rounded-full bg-moss px-4 py-2 text-sm font-medium text-white">
            {t.continueReading}
          </a>
        </Card>

        <Card>
          <SectionTitle>{t.verseOfDay}</SectionTitle>
          <VerseList refs={[today]} />
        </Card>
      </div>

      <FaithWallFeed compact readingPreview={sub === 'scholar'} />

      <ScholarDraft focus={sub === 'scholar'} />

      <Card>
        {topic ? (
          <>
            <Button variant="ghost" onClick={() => setTopicId(null)} className="-ml-3 mb-2">
              <ArrowLeft className="h-4 w-4" aria-hidden /> {t.back}
            </Button>
            <SectionTitle>{topic.title[lang]}</SectionTitle>
            <VerseList refs={topic.refs} />
          </>
        ) : (
          <>
            <SectionTitle>{t.themes}</SectionTitle>
            {topics.length === 0 ? (
              <EmptyState>{t.noResults}</EmptyState>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-theme-plates>
                {topics.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTopicId(item.id)}
                    className="theme-plate relative min-h-[6.5rem] overflow-hidden rounded-2xl border border-[#1F6B52]/30 bg-[#F7F1E4] p-3.5 text-left sm:p-4"
                  >
                    <img
                      src="/assets/geometric-cream.jpg"
                      alt=""
                      className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover object-[8%_100%]"
                    />
                    <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(105deg,rgba(247,241,228,0.96)_0%,rgba(247,241,228,0.9)_46%,rgba(247,241,228,0.55)_78%,rgba(247,241,228,0.28)_100%)]" />
                    <span className="theme-plate-sheen" aria-hidden="true" />
                    <span lang={lang} className="relative z-10 block pr-6 font-semibold leading-snug text-pine">
                      {item.title[lang]}
                    </span>
                    <span className="relative z-10 mt-1 block pr-8 text-xs leading-relaxed text-muted">{item.refs.join(' · ')}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      <section ref={savedRef} id="saved" className="scroll-mt-28">
        <SavedLibraryView />
      </section>
    </div>
  );
}
