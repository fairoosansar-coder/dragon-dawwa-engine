import { ArrowUpRight, BookOpen, Bookmark, Library, ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SeekerAuthCard } from '../components/SeekerAuthModal.tsx';
import { requestAuthenticatedNavigation, SEEKER_MODAL_EVENT, useSeekerAuth } from '../lib/seekerAuth.ts';
import { useApp } from '../lib/store.tsx';
import { LANGUAGE_NAMES } from '../shared/sources.ts';

const collections = [
  {
    name: 'The Holy Qur’an',
    body: 'Move between continuous reading and individual ayahs.',
    href: '#/quran',
    icon: BookOpen,
  },
  {
    name: 'Hadith Library',
    body: 'Browse collections and read narrations with their references.',
    href: '#/hadith',
    icon: ScrollText,
  },
  {
    name: 'Islamic Books',
    body: 'Find books in English, Tamil and Sinhala.',
    href: '#/books',
    icon: Library,
  },
  {
    name: 'Your Saved Library',
    body: 'Revisit the verses, hadith and research you have kept.',
    href: '#/hub/saved',
    icon: Bookmark,
  },
];

export function PublicHomeOverview() {
  const staging = import.meta.env?.VITE_STAGING_READER === '1';
  const { lang, setLang } = useApp();
  const { loginOrRegister } = useSeekerAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function tryStaging() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const uid = crypto.randomUUID();
      const email = `reader-${uid}@staging.invalid`;
      await loginOrRegister({
        mode: 'register',
        provider: 'email',
        identifier: email,
        email,
        username: 'reader_' + uid.slice(0, 8),
        name: 'Staging reader',
        password: crypto.randomUUID() + crypto.randomUUID(),
      });
      window.location.hash = '#/hub';
    } catch {
      setError('The staging session could not start. Retry or use a staging test account.');
      setBusy(false);
    }
  }

  useEffect(() => {
    const show = () => {
      const form = document.querySelector<HTMLElement>('.ms-access');
      form?.scrollIntoView({ block: 'start', behavior: 'instant' });
      form
        ?.querySelector<HTMLInputElement>('input[autocomplete="username"]')
        ?.focus({ preventScroll: true });
    };
    window.addEventListener(SEEKER_MODAL_EVENT, show);
    return () => window.removeEventListener(SEEKER_MODAL_EVENT, show);
  }, []);

  return (
    <div className="ms-entrance" data-public-home data-simple-login-screen>
      <section className="ms-cover" aria-labelledby="ms-cover-title">
        <div>
          <div className="ms-languages" role="group" aria-label="Reading language">
            {(['en', 'ta', 'si'] as const).map(code => (
              <button key={code} type="button" lang={code} aria-pressed={lang === code}
                onClick={() => setLang(code)}>
                {LANGUAGE_NAMES[code].native}
              </button>
            ))}
          </div>
          <h1 id="ms-cover-title">The Reading Library</h1>
          <p>
            A place to read the Qur’an, study its meanings
            <br className="ms-break" /> and return to what matters.
          </p>
          <button onClick={() => requestAuthenticatedNavigation('#/quran', 'the Qur’an reader')}>
            Open the Qur’an <ArrowUpRight size={16} />
          </button>
        </div>
      </section>
      {staging && (
        <aside className="ms-stage-note">
          <div>
            <strong>Staging edition</strong>
            <p>Explore with a new test reader. No email or production data required.</p>
          </div>
          <button onClick={tryStaging} disabled={busy}>
            {busy ? 'Opening…' : 'Create a test reader'} <ArrowUpRight size={14} />
          </button>
          {error && <p role="alert">{error}</p>}
        </aside>
      )}
      <section className="ms-collections">
        <div className="ms-section-head">
          <h2>Explore the library</h2>
        </div>
        <div className="ms-cards">
          {collections.map(({ name, body, href, icon: Icon }) => (
            <a
              key={href}
              href={href}
              onClick={e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                requestAuthenticatedNavigation(href, name);
              }}
            >
              <div>
                <Icon size={21} />
                <ArrowUpRight size={16} aria-hidden="true" />
              </div>
              <h3>{name}</h3>
              <p>{body}</p>
            </a>
          ))}
        </div>
      </section>
      <section className="ms-access">
        <div>
          <p className="ms-label">{staging ? 'READER ACCESS · STAGING' : 'READER ACCESS'}</p>
          <h2>Enter the library</h2>
          <p>
            {staging
              ? 'Use a separate test account here. Your production account and saved items are not copied into staging.'
              : 'Sign in with your Dragon Dawwa account to continue reading, save passages, and resume where you left off.'}
          </p>
        </div>
        <SeekerAuthCard inline />
      </section>
    </div>
  );
}
