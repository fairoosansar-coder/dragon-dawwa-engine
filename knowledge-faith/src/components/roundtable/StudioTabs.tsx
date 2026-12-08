import { FileText, Headphones, Radio } from 'lucide-react';

export type StudioTab = 'podcast' | 'report' | 'summaries';

const TABS: Array<{ id: StudioTab; label: string; short: string; Icon: typeof Radio }> = [
  { id: 'podcast', label: 'Roundtable Broadcast', short: 'Broadcast', Icon: Radio },
  { id: 'report', label: 'Technical Dossier', short: 'Dossier', Icon: FileText },
  { id: 'summaries', label: 'Research Summaries', short: 'Summaries', Icon: Headphones },
];

export function StudioTabs({
  active,
  onChange,
}: {
  active: StudioTab;
  onChange: (tab: StudioTab) => void;
}) {
  return (
    <nav aria-label="Studio views" className="w-full">
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-800 bg-slate-950 p-[5px] md:flex md:gap-1.5">
        {TABS.map(({ id, label, short, Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onChange(id)}
              className={`flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-[12px] font-semibold transition-colors md:px-4 md:text-[13px] ${
                isActive
                  ? 'border border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon size={id === 'podcast' ? 16 : 14} className="md:h-4 md:w-4" aria-hidden />
              <span className="md:hidden">{short}</span>
              <span className="hidden md:inline">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
