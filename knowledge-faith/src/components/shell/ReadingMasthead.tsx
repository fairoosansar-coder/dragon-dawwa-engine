import { useApp } from '../../lib/store.tsx';
import { requestAuthenticatedNavigation } from '../../lib/seekerAuth.ts';

const desks = [
  { href: '#/hub', en: 'Home', ta: 'முகப்பு', si: 'මුල් පිටුව' },
  { href: '#/quran', en: 'Qur’an', ta: 'குர்ஆன்', si: 'කුර්ආනය' },
  { href: '#/books', en: 'Books', ta: 'நூல்கள்', si: 'පොත්' },
  { href: '#/hub/saved', en: 'Saved', ta: 'சேமித்தவை', si: 'සුරැකි' },
] as const;

export function ReadingNav({ path, sub, signed }: { path: string; sub?: string; signed: boolean }) {
  const { lang } = useApp();
  const current = sub ? `#/${path}/${sub}` : `#/${path}`;
  return (
    <nav className="ms-nav" aria-label="Reading library">
      {desks.map(desk => (
        <a
          key={desk.href}
          href={desk.href}
          aria-current={desk.href === current ? 'page' : undefined}
          onClick={event => {
            // The entrance has an inline access form. Other pages follow the
            // destination normally so the router can present that form.
            if (!signed && !sub && desk.href !== '#/hub' && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              event.preventDefault();
              requestAuthenticatedNavigation(desk.href, desk[lang]);
            }
          }}
        >
          {desk[lang]}
        </a>
      ))}
    </nav>
  );
}

export function ReadingBrand() {
  return (
    <a className="ms-brand" href="#/hub">
      <span aria-hidden="true">DD</span>
      <b>DRAGON DAWWA<small>BY AEGIS INTELLIGENCE</small></b>
    </a>
  );
}
