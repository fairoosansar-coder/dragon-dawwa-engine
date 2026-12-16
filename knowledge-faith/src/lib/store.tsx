import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toLang, type Lang } from '../shared/sources.ts';
import type { HadithRef } from '../shared/refs.ts';
import type { SevenAgentResearchDossier } from '../shared/sevenAgentTypes.ts';
import { STRINGS, type Strings } from './i18n.ts';
import { useRemote } from './api.ts';
import { accountStorageKey, readSeekerSession, SEEKER_AUTH_EVENT } from './seekerAuth.ts';
import { ADMIN_SETTINGS_EVENT, readAdminSettings, refreshPublicAdminSettings } from './verseShare.ts';

const storedListeners = new Map<string, Set<(value: unknown) => void>>();

export function useStored<T>(key: string, initial: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    const listeners = storedListeners.get(key) ?? new Set<(value: unknown) => void>();
    const onStore = (next: unknown) => setValue(next as T);
    listeners.add(onStore);
    storedListeners.set(key, listeners);
    return () => {
      listeners.delete(onStore);
    };
  }, [key]);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or disabled: keep in memory only */
    }
  }, [key, value]);
  const update = useCallback((next: T | ((prev: T) => T)) => {
    setValue(prev => {
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(prev) : next;
      queueMicrotask(() => storedListeners.get(key)?.forEach(listener => listener(resolved)));
      return resolved;
    });
  }, [key]);
  return [value, update];
}

export interface AppConfig {
  ai: boolean;
  reciters: { id: string; name: string }[];
  voices: string[];
  prayerMethods: { id: number; name: string }[];
  hadithCollections: { id: string; name: string; tamil: boolean }[];
}

interface Saved {
  verses: string[];
  hadith: HadithRef[];
  dossiers?: SevenAgentResearchDossier[];
  notes?: Record<string, string>;
}

export type UiThemeId = 'parchment' | 'obsidian' | 'sepia';
export type UiFontScaleId = 'compact' | 'standard' | 'comfortable' | 'large';

export const UI_FONT_SCALES: Record<UiFontScaleId, { label: string; badge: string; htmlPx: string; bodyPx: string }> = {
  compact: { label: 'Compact', badge: '13px', htmlPx: '14.5px', bodyPx: '13px' },
  standard: { label: 'Standard', badge: '14px', htmlPx: '15.25px', bodyPx: '13.75px' },
  comfortable: { label: 'Comfortable', badge: '15.5px', htmlPx: '16.5px', bodyPx: '15.5px' },
  large: { label: 'Large Reading', badge: '17px', htmlPx: '18px', bodyPx: '17px' },
};

export const UI_THEMES: Record<UiThemeId, { label: string; subtitle: string; sand: string; parchment: string; pine: string; ink: string; muted: string; swatch: string }> = {
  parchment: {
    label: 'Parchment (Light)',
    subtitle: 'Warm ivory & classic emerald',
    sand: '#F7F3E8',
    parchment: '#F5EEDC',
    pine: '#073C30',
    ink: '#172720',
    muted: '#3F3A32',
    swatch: 'linear-gradient(135deg, #F7F3E8 0%, #073C30 100%)',
  },
  obsidian: {
    label: 'Obsidian Emerald (Accent)',
    subtitle: 'Luminous sage-ivory canvas & deep emerald cards',
    sand: '#F4F1E6',
    parchment: '#EFEAD8',
    pine: '#073C30',
    ink: '#14221D',
    muted: '#3A4742',
    swatch: 'linear-gradient(135deg, #F4F1E6 0%, #04241C 60%, #C6A15A 100%)',
  },
  sepia: {
    label: 'Warm Sepia (Manuscript)',
    subtitle: 'Mushaf cream & gilded ink',
    sand: '#F2EAD9',
    parchment: '#E8DEC8',
    pine: '#0B3B2D',
    ink: '#1C1610',
    muted: '#4A3B2A',
    swatch: 'linear-gradient(135deg, #F2EAD9 0%, #C6A15A 100%)',
  },
};

interface ResearchHistory {
  items: SevenAgentResearchDossier[];
  saved: SevenAgentResearchDossier[];
}

interface AppState {
  researchHistory: { data: ResearchHistory | null; loading: boolean; error: string | null; reload: () => void };
  showResearchHistory: () => void;
  lang: Lang;
  setLang: (lang: Lang) => void;
  uiTheme: UiThemeId;
  setUiTheme: (theme: UiThemeId) => void;
  fontScale: UiFontScaleId;
  setFontScale: (scale: UiFontScaleId) => void;
  t: Strings;
  config: AppConfig | null;
  saved: Saved;
  toggleVerse: (key: string) => void;
  toggleHadith: (ref: HadithRef) => void;
  toggleDossier: (dossier: SevenAgentResearchDossier) => void;
  isVerseSaved: (key: string) => boolean;
  isHadithSaved: (ref: HadithRef) => boolean;
  isDossierSaved: (idOrQuestion: string, language?: Lang) => boolean;
  notes: Record<string, string>;
  setVerseNote: (key: string, note: string) => void;
}

const AppContext = createContext<AppState | null>(null);

function subscribeAccount(change: () => void) {
  window.addEventListener(SEEKER_AUTH_EVENT, change);
  window.addEventListener('storage', change);
  return () => {
    window.removeEventListener(SEEKER_AUTH_EVENT, change);
    window.removeEventListener('storage', change);
  };
}

function activeOwner(): string {
  return readSeekerSession()?.user.id ?? '';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const ownerId = useSyncExternalStore(subscribeAccount, activeOwner, () => '');
  useEffect(() => {
    const refresh = () => { void refreshPublicAdminSettings().catch(() => {}); };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  return <ScopedAppProvider key={ownerId} ownerId={ownerId}>{children}</ScopedAppProvider>;
}

function ScopedAppProvider({ children, ownerId }: { children: ReactNode; ownerId: string }) {
  const [storedLang, setLang] = useStored<Lang>('kf-lang', 'en');
  const lang = toLang(storedLang);
  const [storedTheme, setUiTheme] = useStored<UiThemeId>('kf-ui-theme-v2', 'parchment');
  const uiTheme: UiThemeId = storedTheme === 'obsidian' || storedTheme === 'sepia' ? storedTheme : 'parchment';
  const [storedScale, setFontScale] = useStored<UiFontScaleId>('kf-font-scale', 'standard');
  const fontScale: UiFontScaleId =
    storedScale === 'compact' || storedScale === 'comfortable' || storedScale === 'large'
      ? storedScale
      : 'standard';
  const [saved, setSaved] = useStored<Saved>(accountStorageKey('kf-saved', ownerId), { verses: [], hadith: [] });
  const { data: config } = useRemote<AppConfig>('/api/config');

  const [historyRequested, requestHistory] = useState(false);
  const showResearchHistory = useCallback(() => requestHistory(true), []);
  const researchHistory = useRemote<ResearchHistory>(ownerId && historyRequested ? '/api/research/seven-agents/history' : null);
  const [saveError, setSaveError] = useState('');
  const savePending = useRef(false);
  const [palette, setPalette] = useState(() => readAdminSettings().deskPalette);
  useEffect(() => {
    const sync = () => setPalette(readAdminSettings().deskPalette);
    window.addEventListener(ADMIN_SETTINGS_EVENT, sync);
    sync();
    return () => window.removeEventListener(ADMIN_SETTINGS_EVENT, sync);
  }, []);

  useEffect(() => {
    document.documentElement.lang = 'en';
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const themeSpec = UI_THEMES[uiTheme] ?? UI_THEMES.parchment;
    const root = document.documentElement;
    root.dataset.uiTheme = uiTheme;
    root.dataset.theme = uiTheme;
    root.style.setProperty('--color-sand', themeSpec.sand);
    root.style.setProperty('--color-parchment', themeSpec.parchment);
    root.dataset.deskPalette = palette;
    root.style.setProperty('--color-pine', palette === 'amethyst-obsidian' ? '#301743' : palette === 'parchment-slate' ? '#16233B' : themeSpec.pine);
    root.style.setProperty('--color-ink', themeSpec.ink);
    root.style.setProperty('--color-muted', themeSpec.muted);
    root.style.backgroundColor = themeSpec.sand;
    if (document.body) {
      document.body.style.backgroundColor = themeSpec.sand;
      document.body.style.color = themeSpec.ink;
    }
  }, [uiTheme, palette]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const scaleSpec = UI_FONT_SCALES[fontScale] ?? UI_FONT_SCALES.standard;
    const root = document.documentElement;
    root.dataset.fontScale = fontScale;
    root.style.fontSize = scaleSpec.htmlPx;
    if (document.body) {
      document.body.style.fontSize = scaleSpec.bodyPx;
    }
  }, [fontScale]);

  const toggleVerse = useCallback(
    (key: string) =>
      setSaved(s => ({
        ...s,
        verses: s.verses.includes(key) ? s.verses.filter(k => k !== key) : [key, ...s.verses],
      })),
    [setSaved],
  );

  const sameHadith = (a: HadithRef, b: HadithRef) => a.collection === b.collection && a.number === b.number;

  const setVerseNote = useCallback((key: string, note: string) => {
    const text = note.trim().slice(0, 2000);
    setSaved(current => {
      const notes = { ...(current.notes ?? {}) };
      if (text) notes[key] = text;
      else delete notes[key];
      return { ...current, notes };
    });
  }, [setSaved]);

  const toggleHadith = useCallback(
    (ref: HadithRef) =>
      setSaved(s => ({
        ...s,
        hadith: s.hadith.some(h => sameHadith(h, ref)) ? s.hadith.filter(h => !sameHadith(h, ref)) : [ref, ...s.hadith],
      })),
    [setSaved],
  );

  // A confirmed server list is authoritative. A device cache remains available offline.
  const confirmedSaves = useRef<SevenAgentResearchDossier[] | null>(null);
  const [lastConfirmation, setLastConfirmation] = useState<SevenAgentResearchDossier[] | null>(null);
  useEffect(() => {
    if (researchHistory.data && !confirmedSaves.current) {
      setSaved(current => ({ ...current, dossiers: researchHistory.data!.saved }));
    }
  }, [researchHistory.data, setSaved]);

  const dossiers = lastConfirmation ?? researchHistory.data?.saved ?? saved.dossiers;
  const visibleSaved = useMemo(() => ({ ...saved, dossiers }), [saved, dossiers]);

  const toggleDossier = useCallback(async (dossier: SevenAgentResearchDossier) => {
    if (savePending.current || activeOwner() !== ownerId) return;
    const matches = (item: SevenAgentResearchDossier) => item.lang === dossier.lang &&
      (item.id === dossier.id || item.question.trim().toLowerCase() === dossier.question.trim().toLowerCase());
    const list = dossiers ?? [];
    const shouldSave = !list.some(matches);
    let next = shouldSave ? [dossier, ...list] : list.filter(item => !matches(item));
    savePending.current = true;
    setSaveError('');
    try {
      if (ownerId) {
        const session = readSeekerSession();
        if (!session || session.user.id !== ownerId) return;
        const res = await fetch('/api/research/seven-agents/save', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ dossier, saved: shouldSave }),
        });
        if (!res.ok) throw new Error(`Could not update this bookmark (${res.status}). Please try again.`);
        const result = await res.json() as { items: SevenAgentResearchDossier[] };
        if (activeOwner() !== ownerId) return;
        next = result.items;
        confirmedSaves.current = next;
        setLastConfirmation(next);
      }
      setSaved(current => ({ ...current, dossiers: next }));
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not update this bookmark. Please try again.');
    } finally {
      savePending.current = false;
    }
  }, [dossiers, ownerId, setSaved]);

  const value = useMemo<AppState>(
    () => ({
      lang,
      setLang,
      uiTheme,
      setUiTheme,
      fontScale,
      setFontScale,
      t: STRINGS.en,
      config,
      saved: visibleSaved,
      researchHistory,
      showResearchHistory,
      toggleVerse,
      toggleHadith,
      toggleDossier,
      isVerseSaved: key => saved.verses.includes(key),
      isHadithSaved: ref => saved.hadith.some(h => sameHadith(h, ref)),
      isDossierSaved: (idOrQuestion, language = lang) =>
        (dossiers ?? []).some(d => d.lang === language && (d.id === idOrQuestion || d.question.trim().toLowerCase() === idOrQuestion.trim().toLowerCase())),
      notes: saved.notes ?? {},
      setVerseNote,
    }),
    [lang, setLang, uiTheme, setUiTheme, fontScale, setFontScale, config, saved, dossiers, visibleSaved, researchHistory, showResearchHistory, toggleVerse, toggleHadith, toggleDossier, setVerseNote],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      {saveError && <div role="alert" className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-amber-300 bg-white p-3 text-sm text-stone-900 shadow-lg">
        {saveError}<button type="button" className="font-semibold underline" onClick={() => setSaveError('')}>Dismiss</button>
      </div>}
    </AppContext.Provider>
  );
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}


/** Load personal history only on a surface that displays saved research. */
export function useSavedResearchHistory() {
  const { researchHistory, showResearchHistory } = useApp();
  useEffect(showResearchHistory, [showResearchHistory]);
  return researchHistory;
}
