import {
  ArrowLeft,
  HelpCircle,
  Megaphone,
  Palette,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { ViewProps } from '../App.tsx';
import { AdminBroadcast } from '../components/admin/AdminBroadcast.tsx';
import { AdminModeration } from '../components/admin/AdminModeration.tsx';
import { AdminQAInbox } from '../components/admin/AdminQAInbox.tsx';
import { AdminThemeStudio } from '../components/admin/AdminThemeStudio.tsx';

type AdminTabId = 'moderation' | 'qa' | 'broadcast' | 'theme';

export function AdminDashboard({ sub }: ViewProps) {
  const tab: AdminTabId = sub === 'qa' || sub === 'broadcast' || sub === 'theme' ? sub : 'moderation';

  return (
    <section data-admin-cockpit className="mx-auto w-full max-w-5xl space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a
          href="#/quran/wall"
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
          <span>Back to Faith Wall</span>
        </a>

        <a
          href="#/profile"
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
        >
          <User className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
          <span>My profile</span>
        </a>
      </div>

      {/* Cockpit Header Card */}
      <header className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-2 font-display text-2xl text-stone-900 sm:text-3xl">
              <ShieldCheck className="h-5 w-5 text-pine" aria-hidden />
              Site administration
            </h1>
            <p className="mt-0.5 text-xs text-stone-600 sm:text-[13px]">
              Review Faith Wall posts, answer readers’ questions and manage the library’s appearance.
            </p>
          </div>
        </div>

        {/* 4 Navigation Sub-Tabs */}
        <nav
          aria-label="Admin Cockpit Sections"
          data-admin-tabs
          className="mt-4 grid grid-cols-2 gap-2 border-t border-stone-100 pt-4 sm:grid-cols-4"
        >
          <a
            href="#/admin/moderation"
            data-admin-tab="moderation"
            aria-current={tab === 'moderation' ? 'page' : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'moderation'
                ? 'border-[#073C30] bg-[#073C30] text-white shadow-xs'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-white'
            }`}
          >
            <Shield className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
            <span>Moderation Queue</span>
          </a>

          <a
            href="#/admin/qa"
            data-admin-tab="qa"
            aria-current={tab === 'qa' ? 'page' : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'qa'
                ? 'border-[#073C30] bg-[#073C30] text-white shadow-xs'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-white'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
            <span>Scholar Q&A Inbox</span>
          </a>

          <a
            href="#/admin/broadcast"
            data-admin-tab="broadcast"
            aria-current={tab === 'broadcast' ? 'page' : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'broadcast'
                ? 'border-[#073C30] bg-[#073C30] text-white shadow-xs'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-white'
            }`}
          >
            <Megaphone className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
            <span>Post to Wall (Official)</span>
          </a>

          <a
            href="#/admin/theme"
            data-admin-tab="theme"
            aria-current={tab === 'theme' ? 'page' : undefined}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'theme'
                ? 'border-[#073C30] bg-[#073C30] text-white shadow-xs'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-white'
            }`}
          >
            <Palette className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
            <span>Banner & Theme Studio</span>
          </a>
        </nav>
      </header>

      {/* Active Sub-Tab Body */}
      {tab === 'moderation' && <AdminModeration />}
      {tab === 'qa' && <AdminQAInbox />}
      {tab === 'broadcast' && <AdminBroadcast />}
      {tab === 'theme' && <AdminThemeStudio />}
    </section>
  );
}

export default AdminDashboard;
