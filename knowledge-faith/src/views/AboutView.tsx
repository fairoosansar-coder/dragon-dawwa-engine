import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { buildStamp } from '../buildStamp.ts';
import { useApp } from '../lib/store.tsx';

export function AboutView() {
  const { t, lang } = useApp();

  return (
    <section data-about-view className="library-about mx-auto w-full max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <a
          href="#/hub"
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
          <span>Back to Knowledge Hub</span>
        </a>
      </div>

      <article className="library-notes">
        <header className="library-notes-heading">
          <p>DRAGON DAWWA · {t.brandSub}</p>
          <h1>{t.navAbout}</h1>
        </header>
        <div className="library-notes-body">
          <p className="mt-2 text-xs leading-relaxed text-stone-700">
            {t.sourcesNote}
          </p>

          <p
            data-testid="ai-research-disclosure"
            className="mt-2 rounded-xl border border-emerald-700/20 bg-emerald-50/60 px-3 py-2 text-xs leading-relaxed text-stone-800"
          >
            {t.aiResearchDisclosure}
          </p>

          <p
            data-testid="acju-endorsement-guard"
            className="mt-2 rounded-xl border border-stone-300/70 bg-stone-50 px-3 py-2 text-xs leading-relaxed text-stone-700"
          >
            {t.acjuEndorsementGuard}
          </p>

          <p className="mt-2 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3 py-2 text-xs leading-relaxed text-amber-950">
            {t.uiNote}
          </p>

          {lang !== 'en' && (
            <p className="mt-1.5 text-[11px] text-stone-500">
              Content language: {lang.toUpperCase()}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200/70 pt-3 text-[11px] text-stone-500">
            <span className="inline-flex items-center gap-1 font-medium text-stone-700">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
              <span>Institutional Research & Verification Engine</span>
            </span>
            <span
              data-release={buildStamp.sha}
              data-built-at={buildStamp.builtAt}
              className="font-mono text-[11px] text-stone-500"
            >
              {buildStamp.sha.slice(0, 7)} · {buildStamp.builtAt}
            </span>
          </div>
        </div>
      </article>
    </section>
  );
}

export default AboutView;
