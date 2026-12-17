import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Archive,
  Bell,
  Bookmark,
  BookOpen,
  Check,
  ChevronUp,
  Compass,
  Globe,
  HelpCircle,
  Info,
  Library,
  LogIn,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { LANGUAGE_NAMES } from '../../shared/sources.ts';
import { STRINGS } from '../../lib/i18n.ts';
import { openedResearchDesk, type RouteRoot } from '../../lib/route.ts';
import { useShell } from '../../lib/shell.tsx';
import { ReadingBrand, ReadingNav } from './ReadingMasthead.tsx';
import { UI_THEMES, useApp } from '../../lib/store.tsx';
import { profileFontClass } from '../../lib/typography.ts';
import { useAudioState } from '../../lib/audio.ts';
import { NavGlyph, type NavIconName } from './navIcons.tsx';
import { AudioMiniPlayer, DeskHeaderTabs, isKnowledgeDomainPath } from './widgets.tsx';
import { ProfileSettingsPanel } from '../ProfileSettingsPanel.tsx';
import { SeekerAccountPill, SeekerAuthModal, SeekerAvatar } from '../SeekerAuthModal.tsx';
import {
  isPublicHomeHash,
  requestAuthenticatedNavigation,
  SEEKER_AUTH_EVENT,
  useSeekerAuth,
} from '../../lib/seekerAuth.ts';
import { Loading, ErrorNote } from '../ui.tsx';
import { fetchAuthMe, type AuthMe } from '../../lib/archiveApi.ts';
import { PlatformAuditPanel } from '../research/PlatformAuditPanel.tsx';
import {
  ADMIN_SETTINGS_EVENT,
  FAITH_WALL_EVENT,
  listFaithWallPosts,
  listWallNotifications,
  markAllWallNotificationsRead,
  resolveUserProfilePortfolio,
} from '../../lib/verseShare.ts';

const researchHeaderAction =
  'h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border text-xs font-semibold leading-tight shadow-2xs transition min-[56rem]:w-auto min-[56rem]:px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700';
const neutralResearchAction = 'border-stone-300 bg-white text-stone-800 hover:border-pine/50';

interface NavItem {
  id: 'knowledge' | 'wall' | 'podcast' | 'saved' | 'profile';
  href: string;
  label: string;
  mark: NavIconName;
  isActive: (path: RouteRoot, segments: string[]) => boolean;
}

function buildNav(t: { navKnowledge: string; quranFaithWall: string; navPodcast: string; saved: string; navProfileShort: string }): NavItem[] {
  return [
    {
      id: 'knowledge',
      href: '#/hub',
      label: t.navKnowledge,
      mark: 'knowledge',
      isActive: (path, segments) => isKnowledgeDomainPath(path, segments),
    },
    {
      id: 'wall',
      href: '#/quran/wall',
      label: t.quranFaithWall,
      mark: 'wall',
      isActive: (path, segments) =>
        (path === 'quran' && segments[0] === 'wall') || (path === 'hub' && segments[0] === 'wall'),
    },
    {
      id: 'podcast',
      href: '#/podcast',
      label: t.navPodcast,
      mark: 'podcast',
      isActive: path => path === 'podcast' || path === 'studio',
    },
    {
      id: 'saved',
      href: '#/hub/saved',
      label: t.saved,
      mark: 'saved',
      isActive: (path, segments) => path === 'hub' && segments[0] === 'saved',
    },
    {
      id: 'profile',
      href: '#/profile',
      label: t.navProfileShort,
      mark: 'profile',
      isActive: path => path === 'profile',
    },
  ];
}

function navLinkClass(place: 'side' | 'dock') {
  return place === 'side'
    ? 'kf-nav-side flex min-h-9 items-center gap-2.5 rounded-xl border-l-2 px-2.5 py-1.5 text-xs font-medium'
    : 'kf-nav-dock flex min-h-12 h-12 w-full flex-col items-center justify-center gap-0.5 border-t-2 px-0.5 py-1 text-center text-[10px] font-medium leading-none tracking-tight sm:h-12.5 sm:px-1 sm:flex-row sm:gap-2 sm:text-xs';
}

function SkipToContent() {
  return (
    <a
      href="#main"
      className="library-skip"
      onClick={event => {
        event.preventDefault();
        document.getElementById('main')?.focus();
      }}
    >
      Skip to content
    </a>
  );
}

export function AppFrame({
  path,
  section,
  segments = [],
  children,
}: {
  path: RouteRoot;
  section: string;
  segments?: string[];
  children: ReactNode;
}) {
  const { t, lang, uiTheme, saved } = useApp();
  const nav = useMemo(() => buildNav(t), [t]);
  const onResearchDesk = Boolean(openedResearchDesk(path, segments));
  const { focus, setFocus } = useShell();
  const { user, token, isAuthenticated, openModal } = useSeekerAuth();
  const audio = useAudioState();
  const player = Boolean(audio.id) && audio.status !== 'idle';
  const quranSettings = path === 'quran' && segments[0] !== 'wall';
  const quranBook = path === 'quran' && segments[0] === 'book';

  const [wallTick, setWallTick] = useState(0);
  const [hashStr, setHashStr] = useState(() =>
    typeof window === 'undefined' ? '#/quran/wall' : window.location.hash || '#/quran/wall',
  );
  const [footerSettingsOpen, setFooterSettingsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountCheck, setAccountCheck] = useState<{ session: string; result: AuthMe | null } | null>(null);
  const [attempt, retryAccountCheck] = useState(0);
  const session = token && user ? `${user.id}:${token}` : '';
  const account = accountCheck?.session === session ? accountCheck : null;
  const isSiteOwner = account?.result?.isSiteOwner === true;
  const isPlatformAuditor = account?.result?.isPlatformAuditor === true;
  const [platformAuditOpen, setPlatformAuditOpen] = useState(false);
  const footerRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setPlatformAuditOpen(false);
    if (!session) {
      setAccountCheck(null);
      return;
    }
    setAccountCheck(null);
    void fetchAuthMe().then(result => {
      if (!cancelled) setAccountCheck({ session, result: result.authenticated && result.user?.id === user?.id ? result : null });
    }).catch(() => {
      if (!cancelled) setAccountCheck({ session, result: null });
    });
    return () => { cancelled = true; };
  }, [session, user?.id, attempt]);

  useEffect(() => {
    const sync = () => {
      setWallTick(n => n + 1);
      setHashStr(window.location.hash || '#/quran/wall');
    };
    window.addEventListener(FAITH_WALL_EVENT, sync);
    window.addEventListener(SEEKER_AUTH_EVENT, sync);
    window.addEventListener(ADMIN_SETTINGS_EVENT, sync);
    window.addEventListener('hashchange', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FAITH_WALL_EVENT, sync);
      window.removeEventListener(SEEKER_AUTH_EVENT, sync);
      window.removeEventListener(ADMIN_SETTINGS_EVENT, sync);
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!footerSettingsOpen && !notifOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFooterSettingsOpen(false);
        setNotifOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (notifOpen && !notifRef.current?.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [footerSettingsOpen, notifOpen]);

  const notifications = useMemo(() => listWallNotifications(), [wallTick]);
  const unreadNotifCount = useMemo(
    () => notifications.filter(item => item.unread).length,
    [notifications],
  );

  const posts = useMemo(() => listFaithWallPosts(), [wallTick, user]);
  const portfolio = useMemo(() => resolveUserProfilePortfolio('me'), [wallTick, user]);
  const myPostsCount = useMemo(
    () => (user ? posts.filter(p => p.userId && p.userId === user.id).length : 0),
    [posts, user],
  );
  const savedPostsCount = useMemo(
    () =>
      posts.filter(p => p.saved).length +
      saved.verses.length +
      saved.hadith.length +
      (saved.dossiers?.length ?? 0),
    [posts, saved],
  );

  const onFaithWall =
    (path === 'quran' && segments[0] === 'wall') || (path === 'hub' && segments[0] === 'wall');
  const activeWallTab = onFaithWall
    ? hashStr.includes('view=mine') || hashStr.includes('tab=mine')
      ? 'mine'
      : hashStr.includes('view=saved') || hashStr.includes('tab=saved')
        ? 'saved'
        : 'community'
    : null;

  const handleNavClick = (event: React.MouseEvent<HTMLAnchorElement>, href: string, label: string) => {
    if (!isAuthenticated && !isPublicHomeHash(href)) {
      event.preventDefault();
      requestAuthenticatedNavigation(href, label);
    }
  };

  const adminLink = isSiteOwner && (
    <a href="#/admin" onClick={() => setFooterSettingsOpen(false)} className="mt-2 inline-flex min-h-11 items-center gap-2 font-semibold text-pine underline">
      <ShieldCheck size={16} aria-hidden /> Site administration
    </a>
  );

  // When unauthenticated on the login screen, render a clean minimal warm ivory layout without sidebar or bottom dock clutter
  if (!isAuthenticated) {
    return (
      <div
        style={{ backgroundColor: '#FAF7F0', color: '#18221D' }}
        className="flex min-h-dvh w-full flex-col bg-[#FAF7F0] text-[#18221D]"
      >
        <SkipToContent />
        <header className="ms-public-header">
          <ReadingBrand />
          <ReadingNav path="hub" signed={false} sub={path === 'about' ? 'about' : undefined} />
          <a href="#/about" className="ms-about" aria-current={path === 'about' ? 'page' : undefined}>
            About the library
          </a>
        </header>
        <main id="main" tabIndex={-1} className="ms-public-main">
          {children}
        </main>
      </div>
    );
  }

  return (
    <div
      data-ms-desk={path}
      data-ms-section={segments[0] ?? 'home'}
      style={{ backgroundColor: UI_THEMES[uiTheme]?.sand || '#F7F3E8' }}
      className={`${profileFontClass(lang)} flex w-full flex-col bg-sand text-ink ${
        quranBook ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      }`}
    >
      <SkipToContent />

      {focus && (
        <div className="shrink-0 border-b border-pine/10 bg-sand px-4 py-3">
          <button
            type="button"
            onClick={() => setFocus(false)}
            className="rounded-full bg-pine px-4 py-2 text-sm font-medium text-sand"
          >
            {t.exitFocus}
          </button>
        </div>
      )}

      {/* Full-Width Top Header Bar (edge-to-edge across the entire viewport, 3-zone layout like Facebook) */}
      {!focus && (
        <header
          data-top-header-bar
          className="sticky top-0 z-40 w-full shrink-0 border-b border-stone-200/80 bg-sand/95 backdrop-blur-xs"
        >
          <div className={`flex min-h-14 w-full min-w-0 items-center justify-between gap-1.5 sm:gap-2 ${
            onResearchDesk ? '' : 'h-14 md:grid md:grid-cols-[minmax(200px,1fr)_auto_minmax(200px,1fr)]'
          }`}>
            {/* Far-Left Zone: Brand Emblem + DRAGON DAWWA + Current Section Label */}
            <div
              data-header-left-zone
              className="flex min-w-0 items-center gap-2 justify-self-start sm:gap-2.5"
            >
              <a
                href="#/quran/wall"
                data-header-brand
                aria-label="Dragon Dawwa"
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl"
              >
                <span
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#073C30] shadow-2xs"
                  aria-hidden
                >
                  <svg viewBox="0 0 48 48" className="absolute inset-0 h-full w-full">
                    <circle cx="24" cy="24" r="21.4" fill="none" stroke="#C6A15A" strokeWidth="1.5" />
                    <circle cx="24" cy="24" r="18.15" fill="none" stroke="#E6D3A1" strokeWidth="0.6" />
                  </svg>
                  <span className="relative font-['Cormorant_Garamond',Georgia,serif] text-xs font-semibold tracking-[0.08em] text-[#F6E7C1]">
                    DD
                  </span>
                </span>
                <span className={`hidden font-['Cormorant_Garamond',Georgia,serif] text-[13px] font-bold tracking-[0.08em] text-pine ${onResearchDesk ? 'lg:inline' : 'sm:inline'}`}>
                  DRAGON DAWWA
                </span>
              </a>
              <span className="hidden h-4 w-px shrink-0 bg-stone-300/80 sm:block" aria-hidden />
              <p
                data-header-section-title
                className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-pine sm:text-sm"
              >
                {onResearchDesk
                  ? t.unifiedResearchDesk
                  : onFaithWall
                    ? t.quranFaithWall
                    : section}
              </p>
            </div>

            {/* Center Zone: context-only tabs for the active study desk (no Hub/Qur’an/Hadith/Books/Worship switcher) */}
            {!onResearchDesk && (
              <div
                data-header-center-zone
                className="hidden min-w-0 items-center justify-center gap-2 justify-self-center md:flex"
              >
                <DeskHeaderTabs path={path} segments={segments} hash={hashStr} />
              </div>
            )}

            {/* Far-Right Zone: Library Settings + Mobile Customize + Notification Bell + Seeker Account Pill */}
            <div
              data-header-right-zone
              className="flex shrink-0 items-center justify-end gap-1.5 justify-self-end sm:gap-2"
            >
              {quranSettings && <div id="kf-library-settings" className="hidden lg:block" />}
              {quranSettings && <div id="kf-library-settings-mobile" className="lg:hidden" />}
              {/* Header chips from sm+ only — narrow phones use the research-desk dock
                  (Saved Archive + Platform Audit) so the account pill stays reachable. */}
              {onResearchDesk && (
                <a
                  href="#/hub/saved"
                  data-testid="research-desk-saved-archive"
                  lang="en"
                  title={STRINGS.en.savedArchive}
                  aria-label={STRINGS.en.savedArchive}
                  className={`hidden sm:inline-flex ${researchHeaderAction} ${neutralResearchAction}`}
                >
                  <Archive className="size-4 shrink-0" aria-hidden />
                  <span className="hidden min-[56rem]:inline">{STRINGS.en.savedArchive}</span>
                </a>
              )}
              {onResearchDesk && isPlatformAuditor && (
                <button
                  type="button"
                  data-testid="platform-audit-btn"
                  lang="en"
                  title="Platform Audit"
                  aria-label="Platform Audit"
                  onClick={() => setPlatformAuditOpen(true)}
                  className={`hidden border-emerald-800/50 bg-emerald-50 text-emerald-950 hover:border-emerald-800 sm:inline-flex ${researchHeaderAction}`}
                >
                  <Shield className="size-4 shrink-0" aria-hidden />
                  <span className="hidden min-[56rem]:inline">Platform Audit</span>
                </button>
              )}
              <button
                type="button"
                data-mobile-customize-btn
                data-testid="display-settings-btn"
                onClick={() => setFooterSettingsOpen(open => !open)}
                lang={onResearchDesk ? 'en' : undefined}
                title={onResearchDesk ? STRINGS.en.displaySettings : t.displaySettings}
                aria-label={onResearchDesk ? STRINGS.en.displaySettings : t.displaySettings}
                aria-expanded={footerSettingsOpen}
                className={onResearchDesk
                  ? `kf-touch-target inline-flex ${researchHeaderAction} ${neutralResearchAction}`
                  : 'kf-touch-target inline-flex min-h-11 items-center gap-1 rounded-full border border-stone-300 bg-white px-2.5 text-[11px] font-semibold text-stone-800 shadow-2xs transition hover:border-[#073C30]/40 lg:hidden'}
              >
                <Settings className={onResearchDesk ? 'size-4 shrink-0' : 'h-3.5 w-3.5 text-[#073C30]'} aria-hidden />
                <span className={onResearchDesk ? 'hidden min-[56rem]:inline' : 'max-w-[4.5rem] truncate sm:max-w-none'}>
                  {onResearchDesk ? STRINGS.en.displaySettings : LANGUAGE_NAMES[lang].native}
                </span>
                {!onResearchDesk && (
                  <span
                    aria-hidden
                    style={{ background: UI_THEMES[uiTheme].swatch }}
                    className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                  />
                )}
              </button>

              {/* Simple Header Notification Bell */}
              <div ref={notifRef} className="relative shrink-0">
                <button
                  type="button"
                  data-testid="header-notification-bell"
                  aria-label="Community notifications"
                  aria-expanded={notifOpen}
                  onClick={() => setNotifOpen(open => !open)}
                  className="kf-touch-target relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-stone-300/90 bg-white text-[#073C30] shadow-2xs transition hover:border-[#073C30]/50 hover:bg-emerald-50/40"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden />
                  {unreadNotifCount > 0 && (
                    <span
                      data-testid="header-notification-badge"
                      style={{ backgroundColor: '#B91C1C', color: '#FFFFFF' }}
                      className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-700 px-1 font-mono text-[9px] font-bold text-[#FFFFFF] shadow-2xs"
                    >
                      {unreadNotifCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div
                    role="dialog"
                    aria-label="Community Notifications"
                    data-testid="header-notifications-popover"
                    className="absolute right-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] rounded-2xl border border-stone-200 bg-white p-3 text-stone-900 shadow-2xl ring-1 ring-black/5"
                  >
                    <div className="mb-2 flex items-center justify-between border-b border-stone-100 pb-2">
                      <span className="text-xs font-bold text-stone-900">
                        Community Updates
                      </span>
                      <button
                        type="button"
                        data-testid="mark-notifications-read-btn"
                        onClick={() => {
                          markAllWallNotificationsRead();
                          setWallTick(n => n + 1);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline"
                      >
                        <Check className="h-3 w-3" aria-hidden />
                        <span>Mark all read</span>
                      </button>
                    </div>

                    <ul className="space-y-1.5">
                      {notifications.map(item => (
                        <li key={item.id}>
                          <a
                            href={item.href}
                            onClick={() => {
                              markAllWallNotificationsRead();
                              setWallTick(n => n + 1);
                              setNotifOpen(false);
                            }}
                            className={`block rounded-xl border px-3 py-2 text-xs transition ${
                              item.unread
                                ? 'border-emerald-700/25 bg-emerald-50/60 text-stone-900'
                                : 'border-stone-100 bg-stone-50/60 text-stone-700 hover:bg-stone-100/70'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#073C30]">{item.actor}</span>
                              <span className="shrink-0 text-[10px] text-stone-500">{item.timeAgo}</span>
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-stone-700">
                              {item.action} <strong className="text-stone-900">“{item.target}”</strong>
                            </p>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <SeekerAccountPill variant="header" />
            </div>
          </div>

          {/* Row 2 on Mobile/Small screens: context-only desk tabs (desk switcher stays in left rail + bottom dock) */}
          {isKnowledgeDomainPath(path, segments) && (
            <DeskHeaderTabs
              path={path}
              segments={segments}
              hash={hashStr}
              className={`border-t border-stone-200/60 py-1.5 ${onResearchDesk ? '' : 'md:hidden'}`}
            />
          )}
        </header>
      )}

      {/* Cohesive Centered 3-Column Workspace Container (Left Sidebar + Main Content grouped in max-w-[1440px] mx-auto) */}
      <div
        data-workspace-container
        className={`mx-auto flex w-full max-w-[1440px] flex-1 justify-center gap-5 xl:gap-6 ${
          quranBook ? 'min-h-0 items-stretch overflow-hidden' : 'items-start'
        }`}
      >
        {/* TABLE 1 (Left Column on Desktop LG+): User Profile Summary Card (1, 2) + Faith Wall & Shortcuts Navigation (3) */}
        {!focus && !onResearchDesk && (
          <aside
            data-left-social-rail
            className="sticky top-14 z-30 hidden h-[calc(100vh-3.5rem-3.5rem)] w-[300px] shrink-0 flex-col overflow-y-auto no-scrollbar pt-4 text-stone-900 lg:flex xl:w-[310px]"
          >
            {/* Scrollable Top & Middle Area (starts directly with User Profile Summary Card to align top-edge with Center Feed & Right Rail) */}
            <div className="flex-1 overflow-y-auto no-scrollbar pr-1 pb-6">
              {/* 1 & 2: User Profile Summary Card */}
            <div
              data-sidebar-profile-card
              className={`${profileFontClass(lang)} overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-2xs`}
            >
              <div className="relative h-16 w-full bg-[#073C30]">
                <img
                  src={portfolio.bannerUrl || '/assets/banner-art.jpg'}
                  alt=""
                  className="h-full w-full object-cover opacity-85"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
              </div>

              <div className="px-4 pb-3.5">
                {/* Avatar row with relative z-10 so the circular avatar sits cleanly above the banner */}
                <div className="relative z-10 -mt-7 flex items-end justify-between">
                  <a
                    href="#/profile"
                    onClick={event => handleNavClick(event, '#/profile', 'Seeker Profile')}
                    className="relative z-10 inline-flex h-13 w-13 items-center justify-center overflow-hidden rounded-full bg-stone-900 text-[#F5EEDC] shadow-md ring-3 ring-white"
                  >
                    <SeekerAvatar
                      avatarUrl={portfolio.avatarUrl}
                      name={portfolio.name}
                      emblem={portfolio.emblem}
                      size={24}
                    />
                  </a>
                  {isAuthenticated ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-800/15 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                      <ShieldCheck className="h-3 w-3 text-emerald-600" aria-hidden />
                      <span>Verified</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openModal({ targetRoute: '#/quran/wall', deskLabel: 'Community Faith Wall' })}
                      className="inline-flex items-center gap-1 rounded-full bg-[#073C30] px-2.5 py-1 text-[10px] font-semibold text-[#F5EEDC] shadow-2xs hover:bg-[#0A2E23]"
                    >
                      <LogIn className="h-2.5 w-2.5 text-[#D4AF37]" aria-hidden />
                      <span>Sign In</span>
                    </button>
                  )}
                </div>

                <div className="mt-2">
                  <a
                    href="#/profile"
                    onClick={event => handleNavClick(event, '#/profile', 'Seeker Profile')}
                    className="block truncate text-sm font-semibold text-stone-900 hover:text-[#073C30] hover:underline"
                  >
                    {portfolio.name}
                  </a>
                  <p className="truncate font-mono text-[11px] text-stone-500">
                    {portfolio.handle}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-xs text-stone-600">
                    {portfolio.roleBadge}
                  </p>
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-stone-100 pt-2.5 text-center">
                  <a
                    href="#/profile"
                    onClick={event => handleNavClick(event, '#/profile', 'Seeker Profile')}
                    className="rounded-xl border border-stone-200/80 bg-stone-50/80 px-2 py-1.5 transition hover:border-stone-300"
                  >
                    <p className="text-xs font-bold text-stone-900">{portfolio.reflectionsCount}</p>
                    <p className="text-[10px] text-stone-500">Reflections</p>
                  </a>
                  <a
                    href="#/profile"
                    onClick={event => handleNavClick(event, '#/profile', 'Seeker Profile')}
                    className="rounded-xl border border-stone-200/80 bg-stone-50/80 px-2 py-1.5 transition hover:border-stone-300"
                  >
                    <p className="text-xs font-bold text-stone-900">{portfolio.podcastsCount}</p>
                    <p className="text-[10px] text-stone-500">Podcasts</p>
                  </a>
                </div>
              </div>
            </div>

            {/* 3: Faith Wall & Personal Navigation Card */}
            <nav
              aria-label="Faith Wall navigation"
              data-sidebar-wall-nav
              className="mt-3 rounded-2xl border border-stone-200/80 bg-white p-2 shadow-2xs"
            >
              <a
                href="#/quran/wall"
                data-sidebar-wall-tab="community"
                onClick={event => handleNavClick(event, '#/quran/wall', 'Community Faith Wall')}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                  activeWallTab === 'community'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Globe className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                  <span>Community Feed</span>
                </span>
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                  {posts.length}
                </span>
              </a>

              <a
                href="#/quran/wall?view=mine"
                data-sidebar-wall-tab="mine"
                onClick={event => handleNavClick(event, '#/quran/wall?view=mine', 'My Personal Wall')}
                className={`mt-0.5 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                  activeWallTab === 'mine'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <User className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                  <span>My Personal Wall</span>
                </span>
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                  {myPostsCount}
                </span>
              </a>

              <a
                href="#/saved"
                data-sidebar-wall-tab="saved"
                onClick={event => handleNavClick(event, '#/saved', 'Saved Bookmarks')}
                className={`mt-0.5 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                  activeWallTab === 'saved' || (path === 'hub' && segments[0] === 'saved')
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Bookmark className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                  <span>Saved Bookmarks</span>
                </span>
                <span
                  data-testid="sidebar-saved-bookmarks-count"
                  className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600"
                >
                  {savedPostsCount}
                </span>
              </a>

              <div className="my-1.5 border-t border-stone-100" />

              <a
                href="#/profile"
                data-wall-open-profile
                onClick={event => handleNavClick(event, '#/profile', 'My Profile & Settings')}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition ${
                  path === 'profile'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50 hover:text-stone-900'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <User className="h-3.5 w-3.5 text-[#073C30]" aria-hidden />
                  <span>My Profile & Settings</span>
                </span>
                <span className="text-[11px] text-stone-400">→</span>
              </a>
            </nav>

            {/* Study & Research Shortcuts Card */}
            <nav
              aria-label="Study shortcuts"
              className="mt-3 rounded-2xl border border-stone-200/80 bg-white p-2 shadow-2xs"
            >
              <p className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Study & Research Desks
              </p>
              <a
                href="#/hub"
                onClick={event => handleNavClick(event, '#/hub', 'Knowledge Hub')}
                className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  path === 'hub' && segments.length === 0
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <Compass className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                <span>Knowledge Hub</span>
              </a>
              <a
                href="#/hub/research"
                data-testid="sidebar-research-command-center"
                onClick={event => handleNavClick(event, '#/hub/research', t.unifiedResearchDesk)}
                className={`mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  Boolean(onResearchDesk)
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <Search className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                <span>{t.unifiedResearchDesk}</span>
              </a>
              <a
                href="#/quran"
                onClick={event => handleNavClick(event, '#/quran', 'The Holy Qur’an')}
                className={`mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  path === 'quran' && segments[0] !== 'wall'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                <span>The Holy Qur’an</span>
              </a>
              <a
                href="#/hadith"
                onClick={event => handleNavClick(event, '#/hadith', 'Hadith Library')}
                className={`mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  path === 'hadith'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <ScrollText className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                <span>Hadith Library</span>
              </a>
              <a
                href="#/books"
                onClick={event => handleNavClick(event, '#/books', 'Islamic Books')}
                className={`mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  path === 'books'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <Library className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                <span>Islamic Books</span>
              </a>
              <a
                href="#/spiritual"
                onClick={event => handleNavClick(event, '#/spiritual', 'Worship & Five Pillars')}
                className={`mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  path === 'spiritual'
                    ? 'bg-emerald-50/90 font-semibold text-emerald-950'
                    : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C6A15A]" aria-hidden />
                <span>Worship & Prayer</span>
              </a>
              <a
                href="#/hub/scholar"
                onClick={event => handleNavClick(event, '#/hub/scholar', t.sidebarQuestion)}
                className="mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50"
              >
                <HelpCircle className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                <span>{t.sidebarQuestion}</span>
              </a>
              <a
                href="#/about"
                data-sidebar-about-link
                className="mt-0.5 flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-medium text-stone-500 transition hover:bg-stone-50 hover:text-stone-800"
              >
                <Info className="h-3.5 w-3.5 text-stone-400" aria-hidden />
                <span>About & Reference Notes</span>
              </a>
            </nav>
          </div>
        </aside>
        )}

        {/* Center + Right Columns (<main className="flex-1 min-w-0 pb-28">) */}
        <main
          id="main"
          tabIndex={-1}
          className={
            quranBook
              ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pt-3 pb-16'
              : 'min-w-0 flex-1 overflow-x-clip pt-4 pb-28'
          }
        >
          <div
            className={
              quranBook
                ? 'flex min-h-0 w-full flex-1 flex-col'
                : onFaithWall
                  ? 'w-full pb-12'
                  : 'w-full pb-12'
            }
          >
            {path !== 'admin' || isSiteOwner ? children : !account ? (
              <Loading label="Checking owner access" />
            ) : !account.result ? (
              <ErrorNote message="Unable to verify this account." onRetry={() => retryAccountCheck(n => n + 1)} />
            ) : (
              <section className="library-notes mx-auto max-w-xl">
                <header className="library-notes-heading"><h1>Administration</h1></header>
                <div className="library-notes-body">
                  <p>Site settings and moderation are available to the verified site owner.</p>
                  <a href="#/hub" className="mt-4 inline-flex min-h-11 items-center font-semibold text-pine underline">Return to Knowledge Hub</a>
                </div>
              </section>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Customization Bottom Sheet when opened on <768px viewports */}
      {footerSettingsOpen && (
        <div
          role="dialog"
          aria-label="Mobile Platform Customization"
          data-mobile-footer-settings-sheet
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-xs md:hidden"
          onClick={() => setFooterSettingsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl rounded-b-2xl border border-stone-200 bg-white p-4 text-stone-900 shadow-2xl sm:rounded-2xl"
            onClick={event => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-stone-100 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#073C30] text-[#D4AF37]">
                  <Settings className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-bold text-stone-900">Platform Customization</p>
                  <p className="text-[10px] text-stone-500">
                    {LANGUAGE_NAMES[lang].english} · {UI_THEMES[uiTheme].label}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFooterSettingsOpen(false)}
                aria-label="Close settings"
                className="kf-touch-target inline-flex h-11 w-11 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <ProfileSettingsPanel compact />
            {adminLink}
          </div>
        </div>
      )}

      {player && !(path === 'quran' && (segments[0] === 'book' || segments[0] === 'study')) && (
        <AudioMiniPlayer safe={focus} />
      )}

      {/* Fixed Bottom Footer Bar: Left Zone (Settings & Customize) + Center Zone (5 Primary Navigation Links) + Right Zone */}
      {!focus && (
        <nav
          aria-label="Sections"
          data-bottom-primary-nav
          className="fixed bottom-0 left-0 right-0 z-40 shrink-0 border-t border-gold/40 bg-[#073C30] text-[#F5EEDC] shadow-[0_-4px_20px_rgba(3,24,18,0.18)]"
        >
          <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-1 px-1.5 sm:gap-2 sm:px-5 lg:px-6 md:grid md:grid-cols-[minmax(230px,1fr)_minmax(0,680px)_minmax(230px,1fr)]">
            {/* Left Zone (Desktop/Tablet md+): Dedicated Settings & Customize Button + Upward Popover Drawer */}
            <div
              ref={footerRef}
              data-left-rail-footer
              className="relative hidden items-center justify-self-start md:flex"
            >
              {footerSettingsOpen && (
                <div
                  role="dialog"
                  aria-label="Platform Customization Settings"
                  data-left-footer-settings-drawer
                  data-testid="footer-settings-popover"
                  className="absolute bottom-full left-0 z-50 mb-2.5 w-80 rounded-2xl border border-stone-200 bg-white p-3.5 text-stone-900 shadow-2xl ring-1 ring-black/15"
                >
                  <div className="mb-2.5 flex items-center justify-between border-b border-stone-100 pb-2">
                    <div className="flex items-center gap-1.5">
                      <Settings className="h-3.5 w-3.5 text-[#073C30]" aria-hidden />
                      <span className="text-xs font-bold text-stone-900">
                        Platform Customization
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFooterSettingsOpen(false)}
                      aria-label="Close customization settings"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>

                  <ProfileSettingsPanel compact />
            {adminLink}

                  <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5 text-[11px]">
                    <a
                      href="#/profile"
                      onClick={() => setFooterSettingsOpen(false)}
                      className="font-semibold text-emerald-800 hover:underline"
                    >
                      My Profile & Account →
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setFooterSettingsOpen(false);
                        openModal();
                      }}
                      className="font-medium text-stone-600 hover:text-stone-900"
                    >
                      {isAuthenticated ? 'Edit Identity' : 'Sign In'}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                data-testid="left-footer-settings-btn"
                aria-expanded={footerSettingsOpen}
                onClick={() => setFooterSettingsOpen(open => !open)}
                className="flex items-center justify-between gap-2.5 rounded-xl border border-[#D4AF37]/45 bg-[#04241C] px-2.5 py-1.5 text-left text-[#F5EEDC] shadow-2xs transition hover:border-[#D4AF37] hover:bg-[#0A2E23] cursor-pointer"
              >
                <span
                  data-testid="footer-settings-customize-btn"
                  className="flex items-center justify-between gap-2.5"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#D4AF37]/15 text-[#D4AF37]">
                      <Settings className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-bold leading-tight text-[#F9E7B9]">
                        {onResearchDesk ? t.displaySettings : t.settingsCustomize}
                      </span>
                      <span className="hidden truncate text-[9.5px] leading-tight text-[#C8D6CE] lg:block">
                        {t.languageColourFont}
                      </span>
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-md border border-[#D4AF37]/35 bg-[#073C30] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#F9E7B9]">
                      {LANGUAGE_NAMES[lang].native}
                    </span>
                    <span
                      aria-hidden
                      title={UI_THEMES[uiTheme].label}
                      style={{ background: UI_THEMES[uiTheme].swatch }}
                      className="inline-block h-3 w-3 rounded-full border border-white/30"
                    />
                    <ChevronUp
                      className={`h-3.5 w-3.5 text-[#D4AF37] transition-transform ${
                        footerSettingsOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden
                    />
                  </span>
                </span>
              </button>
            </div>

            {/* Center Zone: primary nav — hidden on Research Desk (chrome lives in compact top bar) */}
            {!onResearchDesk ? (
            <ul className="mx-auto grid min-w-0 flex-1 max-w-[680px] grid-cols-5 md:w-full md:justify-self-center">
              {nav.map(item => {
                const active = item.isActive(path, segments);
                return (
                  <li key={item.id} className="min-w-0">
                    <a
                      href={item.href}
                      data-primary-nav={item.id}
                      data-dock-nav={item.id}
                      aria-current={active ? 'page' : undefined}
                      onClick={event => handleNavClick(event, item.href, item.label)}
                      className={navLinkClass('dock')}
                    >
                      <NavGlyph name={item.mark} />
                      <span className="max-w-full truncate">{item.label}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
            ) : (
              <div className="mx-auto flex min-w-0 flex-1 max-w-[680px] items-center justify-start gap-1.5 overflow-x-auto overscroll-x-contain py-2 no-scrollbar touch-pan-x md:w-full md:justify-self-center sm:justify-center sm:gap-2">
                <a
                  href="#/hub/research"
                  className="shrink-0 rounded-full bg-[#D4AF37]/15 px-2.5 py-1 text-[10px] font-bold text-[#F9E7B9] sm:px-3 sm:text-[11px]"
                >
                  {t.unifiedResearchDesk}
                </a>
                <a
                  href="#/hub/saved"
                  data-testid="research-desk-dock-saved-archive"
                  className="shrink-0 rounded-full border border-[#D4AF37]/35 px-2.5 py-1 text-[10px] font-semibold text-[#C8D6CE] hover:text-[#F9E7B9] sm:px-3 sm:text-[11px]"
                >
                  {t.savedArchive}
                </a>
                {isPlatformAuditor && (
                  <button
                    type="button"
                    data-testid="platform-audit-dock-btn"
                    title="Platform Audit"
                    aria-label="Platform Audit"
                    onClick={() => setPlatformAuditOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border-2 border-[#D4AF37]/70 bg-[#D4AF37]/20 px-2.5 py-1 text-[10px] font-bold text-[#F9E7B9] sm:px-3 sm:text-[11px]"
                  >
                    <Shield className="h-3 w-3 shrink-0" aria-hidden />
                    <span>Platform Audit</span>
                  </button>
                )}
              </div>
            )}

            {/* Right Zone: desktop spacer so the 5-link dock stays centered under the center column.
                Phone settings open from the header customize control / account pill (full-width 5-link dock). */}
            <div className="hidden shrink-0 md:block md:justify-self-end" aria-hidden />
          </div>
        </nav>
      )}
      <SeekerAuthModal />
      <PlatformAuditPanel open={isPlatformAuditor && platformAuditOpen} onClose={() => setPlatformAuditOpen(false)} />
    </div>
  );
}
