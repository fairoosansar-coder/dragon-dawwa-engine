import { useId, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { WALL_THEME_LIST, wallThemeStyle, type WallPostTheme } from '../../lib/verseShare.ts';

export function ThemeSwatches({ selected, onSelect }: {
  selected: WallPostTheme;
  onSelect: (theme: WallPostTheme) => void;
}) {
  const name = useId();
  return (
    <fieldset data-wall-theme-picker className="min-w-0">
      <legend className="sr-only">Post theme</legend>
      <div className="flex flex-wrap gap-2">
        {WALL_THEME_LIST.map(item => (
          <label key={item.id} className="relative cursor-pointer">
            <input
              className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0" name={name} type="radio" value={item.id}
              checked={selected === item.id} onChange={() => onSelect(item.id)}
              data-wall-theme-option={item.id}
            />
            <span className="flex min-h-10 items-center gap-1.5 rounded-full border border-stone-300 bg-white py-1 pl-2 pr-3 text-xs font-semibold text-stone-700 peer-checked:border-stone-700 peer-checked:ring-1 peer-checked:ring-stone-700 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky-600">
              <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full border border-black/15"
                style={{ background: item.cssGradient, color: item.inkHex }}>
                {selected === item.id && <Check size={13} strokeWidth={3} />}
              </span>
              {item.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function WallThemePreview({ theme, title, lang, children }: {
  theme: WallPostTheme;
  title: string;
  lang?: string;
  children?: ReactNode;
}) {
  return (
    <div data-composer-theme-preview={theme} style={wallThemeStyle(theme)} lang={lang}
      className="wall-art rounded-xl border p-4 text-left sm:p-5">
      <p className="wall-art-ink break-words font-display text-base font-semibold leading-relaxed">{title}</p>
      {children}
    </div>
  );
}
