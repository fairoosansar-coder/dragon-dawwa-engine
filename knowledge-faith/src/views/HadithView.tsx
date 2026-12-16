import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Bookmark, ScrollText } from 'lucide-react';
import type { ViewProps } from '../App.tsx';
import { HadithCard } from '../components/cards.tsx';
import { RecentSevenAgentDossiers } from '../components/research/RecentSevenAgentDossiers.tsx';
import { EmptyState } from '../components/shell/widgets.tsx';
import { Button, Card, ErrorNote, Loading, Notice, SectionTitle } from '../components/ui.tsx';
import { useRemote } from '../lib/api.ts';
import { useShell } from '../lib/shell.tsx';
import { useApp, useStored } from '../lib/store.tsx';
import { HADITH_COLLECTIONS } from '../shared/sources.ts';
import type { Hadith, HadithSection } from '../shared/types.ts';
import { HadeethEncyclopedia } from './HadeethEncyclopedia.tsx';
import { HadithEncyclopedia } from './HadithEncyclopedia.tsx';
import { KUTUB_AL_SITTAH } from './hadithEncyclopediaCopy.ts';
import { ResearchDesk } from './ResearchDesk.tsx';

const PAGE = 8;

function SectionReader({ collection, section, onBack }: { collection: string; section: HadithSection; onBack: () => void }) {
  const { t, lang } = useApp();
  const [shown, setShown] = useState(PAGE);
  const { data, error, loading, reload } = useRemote<{ items: Hadith[]; total: number }>(
    `/api/hadith/${collection}/section/${section.id}?lang=${lang}&limit=${shown}`,
  );
  return (
    <>
      <Button variant="ghost" onClick={onBack} className="-ml-3 mb-2">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {t.books}
      </Button>
      <SectionTitle sub={`${section.first}–${section.last}`}>
        {section.id}. {section.title}
      </SectionTitle>
      {loading && <Loading />}
      {error && <ErrorNote message={error} onRetry={reload} />}
      {data?.items.map(h => <HadithCard key={h.number} hadith={h} />)}
      {data && shown < data.total && (
        <div className="mt-4 text-center">
          <Button variant="soft" onClick={() => setShown(s => s + PAGE)}>
            {data.total - shown} more
          </Button>
        </div>
      )}
    </>
  );
}

function Lookup({ collection }: { collection: string }) {
  const { t, lang } = useApp();
  const [input, setInput] = useState('');
  const [number, setNumber] = useState<number | null>(null);
  const { data, error, loading, reload } = useRemote<Hadith>(number ? `/api/hadith/${collection}/${number}?lang=${lang}` : null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(input);
    if (Number.isInteger(n) && n > 0) setNumber(n);
  }

  return (
    <div className="mb-6">
      <form onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor="hadith-number">
          {t.findHadith}
        </label>
        <input
          id="hadith-number"
          inputMode="numeric"
          value={input}
          onChange={e => setInput(e.target.value.replace(/\D/g, ''))}
          placeholder={t.findHadith}
          className="min-w-0 w-48 max-w-full rounded-full border border-[#0E382B]/20 bg-white px-4 py-2 text-sm"
        />
        <Button type="submit" variant="soft" disabled={!Number.isSafeInteger(Number(input)) || Number(input) < 1}>
          {t.go}
        </Button>
      </form>
      {loading && <Loading />}
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} onRetry={reload} />
        </div>
      )}
      {data && <HadithCard hadith={data} />}
    </div>
  );
}

function CollectionBrowser({ book }: { book: string | null }) {
  const { t, lang } = useApp();
  const { query } = useShell();
  const [collection, setCollection] = useStored<string>('kf-collection', 'bukhari');
  const [section, setSection] = useState<HadithSection | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    if (book && HADITH_COLLECTIONS.some(item => item.id === book)) {
      setCollection(book);
      setSection(null);
    }
  }, [book, setCollection]);
  const index = useRemote<{ sections: HadithSection[]; last: number; machineTranslation?: boolean }>(
    `/api/hadith/${collection}/sections?lang=${lang}`,
  );
  const info = HADITH_COLLECTIONS.find(c => c.id === collection) ?? HADITH_COLLECTIONS[0];
  const tamilName = KUTUB_AL_SITTAH.find(item => item.id === info.id)?.tamil;
  const q = query.trim().toLowerCase();
  const collections = HADITH_COLLECTIONS.filter(c => !q || c.name.toLowerCase().includes(q) || c.id.includes(q));
  const collectionMatches = !q || info.name.toLowerCase().includes(q) || info.id.includes(q);
  const sections = (index.data?.sections ?? []).filter(s => {
    const local = s.title.toLowerCase().includes(filter.trim().toLowerCase());
    const byShell = collectionMatches || s.title.toLowerCase().includes(q);
    return local && byShell;
  });
  const open = section ? (index.data?.sections.find(s => s.id === section.id) ?? section) : null;
  const publishedTamil = lang === 'ta' && info.tamil;

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(14rem,17rem)_minmax(0,1fr)]">
      <Card className="self-start bg-[#fffdf8] lg:p-4">
        <h2 className="font-display text-xl font-bold text-[#0E382B]">Canonical Collections</h2>
        {lang === 'ta' && <p lang="ta" className="mt-1 text-sm text-[#3d4f47]">{t.books}</p>}
        {collections.length === 0 && <EmptyState>{t.noResults}</EmptyState>}
        <ul className="mt-3 space-y-1">
          {collections.map(c => {
            const localTamil = KUTUB_AL_SITTAH.find(item => item.id === c.id)?.tamil;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  aria-current={c.id === collection ? 'true' : undefined}
                  onClick={() => {
                    setCollection(c.id);
                    setSection(null);
                    setFilter('');
                    if (typeof window !== 'undefined') {
                      const nextUrl = `#/hadith/collections?book=${encodeURIComponent(c.id)}`;
                      if (window.location.hash !== nextUrl) {
                        window.history.replaceState(null, '', nextUrl);
                      }
                    }
                  }}
                  className={`w-full rounded-xl px-3 py-2 text-left text-sm ${c.id === collection ? 'bg-[#0E382B] text-white' : 'hover:bg-[#E7F2EC]'}`}
                >
                  <span className="block">{c.name}</span>
                  {lang === 'ta' && localTamil && <span lang="ta" className="mt-0.5 block text-xs opacity-80">{localTamil}</span>}
                  {c.tamil && !localTamil && <span className="mt-0.5 block text-xs opacity-70">EN · தமிழ்</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="bg-[#fffdf8]">
        {open ? (
          <SectionReader collection={collection} section={open} onBack={() => setSection(null)} />
        ) : (
          <>
            <SectionTitle sub={index.data ? `1–${index.data.last}` : undefined}>
              {info.name}
              {lang === 'ta' && tamilName && <span lang="ta" className="mt-1 block text-base font-medium text-[#3d4f47]">{tamilName}</span>}
            </SectionTitle>
            <Notice>{t.collectionsNote}</Notice>
            <div className="mt-4">
              <Lookup key={collection} collection={collection} />
            </div>
            <h3 className="mb-2 font-display text-lg font-bold text-[#0E382B]">{t.books}</h3>
            <input
              type="search"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              aria-label={t.books}
              placeholder={t.books}
              className="mb-3 w-full rounded-full border border-[#0E382B]/20 bg-white px-4 py-2 text-sm"
            />
            {index.loading && <Loading />}
            {index.error && <ErrorNote message={index.error} onRetry={index.reload} />}
            {!index.loading && !index.error && sections.length === 0 && <EmptyState>{t.noResults}</EmptyState>}
            <ul className="grid gap-2 sm:grid-cols-2">
              {sections.map(s => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSection(s)}
                    className="flex w-full items-start gap-3 rounded-2xl border border-[#0E382B]/10 bg-[#FBF9F5] p-3 text-left text-sm hover:border-emerald-700"
                  >
                    <span className="w-8 shrink-0 text-xs font-semibold text-[#0E382B]">{s.id}</span>
                    <span className="min-w-0 flex-1 break-words">
                      <span className="block font-medium">{s.title}</span>
                      <span className="text-xs text-ink/50">
                        {s.first}–{s.last}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}

/** Reopen a saved/recent 7-agent dossier on the unified Research Command Center. */
function unifiedDossierResearchHref(
  selected: { id: string; question: string; lang?: string | null },
  openRoundtable = false,
): string {
  const dossierLang = selected.lang === 'ta' || selected.lang === 'si' || selected.lang === 'en' ? selected.lang : 'en';
  const params = new URLSearchParams({
    lang: dossierLang,
    q: selected.question.trim().slice(0, 4000),
    archiveId: selected.id,
    // Same id as report fallback when /api/archive is missing for this user.
    reportId: selected.id,
  });
  if (openRoundtable) params.set('roundtable', '1');
  return `#/hub/research?${params.toString()}`;
}

function HadithDossiersDesk() {
  // Legacy `#/hadith/dossiers` aliases to `#/hub/saved`; keep a redirect-friendly archive if reached.
  return (
    <div className="space-y-4 py-4" data-testid="hadith-dossiers-desk">
      <header className="rounded-3xl border border-[#0E382B]/10 bg-[#fffdf8] px-4 py-4 sm:px-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0E382B]/60">Unified archive</p>
        <h1 className="mt-1 font-display text-2xl font-bold text-[#0E382B]">Saved Research Archive</h1>
        <p className="mt-1 text-sm text-[#0E382B]/70">
          One archive for Hub, Research, and Hadith work — reopen any 7-agent dossier in the Command Center.
        </p>
      </header>
      <RecentSevenAgentDossiers
        onSelectDossier={selected => {
          window.location.hash = unifiedDossierResearchHref(selected);
        }}
        onOpenRoundtable={selected => {
          window.location.hash = unifiedDossierResearchHref(selected, true);
        }}
      />
    </div>
  );
}

function SavedHadithItem({ collection, number }: { collection: string; number: number }) {
  const { lang } = useApp();
  const { data, error, loading, reload } = useRemote<Hadith>(`/api/hadith/${collection}/${number}?lang=${lang}`);
  if (loading) return <Loading />;
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  return data ? <HadithCard hadith={data} /> : null;
}

function HadithSavedDesk() {
  const { t, saved } = useApp();
  return (
    <div className="space-y-4 py-4" data-testid="hadith-saved-desk">
      <header className="rounded-3xl border border-[#0E382B]/10 bg-[#fffdf8] px-4 py-4 sm:px-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0E382B]/60">Hadith desk</p>
        <h1 className="mt-1 inline-flex items-center gap-2 font-display text-2xl font-bold text-[#0E382B]">
          <Bookmark className="h-5 w-5 text-[#C6A15A]" aria-hidden />
          <span>Saved</span>
        </h1>
        <p className="mt-1 text-sm text-[#0E382B]/70">Bookmarked prophetic narrations kept on this device.</p>
      </header>
      {saved.hadith.length === 0 ? (
        <EmptyState>{t.savedEmpty}</EmptyState>
      ) : (
        <section className="space-y-3 rounded-3xl border border-[#0E382B]/10 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-2 text-[#0E382B]">
            <ScrollText className="h-4 w-4 text-[#C6A15A]" aria-hidden />
            <h2 className="font-display text-base font-bold">Saved Prophetic Hadiths ({saved.hadith.length})</h2>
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
    </div>
  );
}

export default function HadithView({ sub, segments, params }: ViewProps) {
  const research = sub === 'research';
  const collections = sub === 'collections';
  const dossiers = sub === 'dossiers';
  const saved = sub === 'saved';
  const detail = Boolean(sub && !research && !collections && !dossiers && !saved);
  return (
    <div className="mx-auto w-full max-w-6xl rounded-3xl bg-[#FBF9F5] px-3 pb-4 sm:px-5 sm:pb-6">
      {research ? (
        <ResearchDesk entry="hadith" desk="hadith" params={params ?? new URLSearchParams()} />
      ) : collections ? (
        <CollectionBrowser book={params?.get('book') ?? null} />
      ) : dossiers ? (
        <HadithDossiersDesk />
      ) : saved ? (
        <HadithSavedDesk />
      ) : detail ? (
        <HadeethEncyclopedia sub={sub} segments={segments} />
      ) : (
        <HadithEncyclopedia />
      )}
    </div>
  );
}
