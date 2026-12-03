import { useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  FlaskConical,
  Layers,
  Scale,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AudioLoadingSpinner } from '../AudioLoadingSpinner.tsx';
import {
  COMPARATIVE_ROLE_STAGES,
  comparativeRoleApplicable,
  type FaithTradition,
  type ResearchMode,
} from '../../shared/research/comparative.ts';
import type { Lang } from '../../shared/sources.ts';

const AGENT_STAGES: ReadonlyArray<{
  number: number;
  icon: typeof BookOpen;
  accentHex: string;
  label: Record<Lang, string>;
  role: Record<Lang, string>;
}> = [
  {
    number: 1,
    icon: BookOpen,
    accentHex: '#B45309',
    label: {
      en: '01 · Qur’an & Tafsir',
      ta: '01 · குர்ஆன் & தஃப்ஸீர்',
      si: '01 · අල්-කුර්ආන් සහ තෆ්සීර්',
    },
    role: {
      en: 'Scanning primary verses & classical commentary',
      ta: 'திருவசனங்கள் & விரிவுரை ஆய்வு',
      si: 'මූලික වැකි සහ විවරණ පරීක්ෂාව',
    },
  },
  {
    number: 2,
    icon: ScrollText,
    accentHex: '#0F5132',
    label: {
      en: '02 · Prophetic Hadith & Sunnah',
      ta: '02 · நபிமொழி & சுன்னா',
      si: '02 · නබිවදන් සහ සුන්නාව',
    },
    role: {
      en: 'Retrieving Kutub al-Sittah & HadeethEnc narrations',
      ta: 'குதுப் அஸ்-ஸித்தா ஹதீஸ் ஆதாரங்கள்',
      si: 'කුතුබ් අස්-සිත්තා හදීස් මූලාශ්‍ර',
    },
  },
  {
    number: 3,
    icon: ShieldCheck,
    accentHex: '#1E3A8A',
    label: {
      en: '03 · Isnad Verification',
      ta: '03 · இஸ்னாத் தர ஆய்வு',
      si: '03 · ඉස්නාද් පූර්වගාමී පරීක්ෂාව',
    },
    role: {
      en: 'Auditing narrator chains & Sahih gradings',
      ta: 'அறிவிப்பாளர் தொடர் & தரம் சரிபார்ப்பு',
      si: 'වාර්තාකරුවන්ගේ දාමය සහ සහීහ් තත්ත්වය',
    },
  },
  {
    number: 4,
    icon: Scale,
    accentHex: '#92400E',
    label: {
      en: '04 · Classical Fiqh Consensus',
      ta: '04 · ஃபிக்ஹ் & இஜ்மா',
      si: '04 · ෆික්හ් සහ විද්වත් එකඟතාව',
    },
    role: {
      en: 'Comparing the 4 Sunni schools & medical exceptions',
      ta: 'நான்கு மத்ஹப்கள் & ஏகோபித்த முடிவு',
      si: 'ගුරුකුල හතර සහ වෛද්‍ය ව්‍යතිරේක',
    },
  },
  {
    number: 5,
    icon: Layers,
    accentHex: '#6B21A8',
    label: {
      en: '05 · Linguistic & Maqasid',
      ta: '05 · மொழியியல் & மகாஸித்',
      si: '05 · භාෂාමය සහ මකාසිද් ප්‍රඥාව',
    },
    role: {
      en: 'Analyzing Arabic roots & higher Shariah wisdom',
      ta: 'அரபு வேர்ச்சொல் & ஷரீஅத் நோக்கங்கள்',
      si: 'අරාබි වචන මූල සහ ෂරීආ අරමුණු',
    },
  },
  {
    number: 6,
    icon: FlaskConical,
    accentHex: '#0F766E',
    label: {
      en: '06 · Modern Science (1 Step Ahead)',
      ta: '06 · நவீன அறிவியல் (1 Step Ahead)',
      si: '06 · නවීන විද්‍යාව (1 Step Ahead)',
    },
    role: {
      en: 'Evaluating biomedical, physiological & empirical foresight',
      ta: 'மருத்துவ & உயிரியல் முன்னோடி ஆய்வு',
      si: 'ජৈව වෛද්‍ය සහ නවීන විද්‍යාත්මක ඉදිරි දැක්ම',
    },
  },
  {
    number: 7,
    icon: Award,
    accentHex: '#073C30',
    label: {
      en: '07 · Executive Verdict & Roundtable',
      ta: '07 · இறுதித் தீர்ப்பு & வட்டமேசை',
      si: '07 · අවසාන නිගමනය සහ වටමේස සංවාදය',
    },
    role: {
      en: 'Synthesizing final ruling & multi-voice roundtable script',
      ta: 'இறுதித் தொகுப்பு & வட்டமேசை உரையாடல்',
      si: 'අවසාන සාරාංශය සහ වටමේස පිටපත',
    },
  },
];

const COMPARATIVE_ICONS = [
  Layers,
  BookOpen,
  ScrollText,
  Scale,
  ShieldCheck,
  FlaskConical,
  Award,
] as const;

const COMPARATIVE_ACCENTS = [
  '#0F5132',
  '#B45309',
  '#1E3A8A',
  '#92400E',
  '#6B21A8',
  '#0F766E',
  '#073C30',
] as const;

export function useResearchCountdown(active: boolean, totalSeconds = 12) {
  const [remainingSeconds, setRemainingSeconds] = useState(totalSeconds);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const wasActiveRef = useRef(false);

  useEffect(() => {
    if (!active) {
      wasActiveRef.current = false;
      setRemainingSeconds(totalSeconds);
      setElapsedSeconds(0);
      return;
    }
    // Only reset the clock when a run starts (idle → active), not on parent re-renders.
    if (!wasActiveRef.current) {
      wasActiveRef.current = true;
      setRemainingSeconds(totalSeconds);
      setElapsedSeconds(0);
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
      setRemainingSeconds(prev => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, totalSeconds]);

  const activeStageIndex = Math.min(
    6,
    Math.floor(((totalSeconds - remainingSeconds) / Math.max(1, totalSeconds)) * 7),
  );
  const percent = Math.min(
    96,
    Math.max(12, Math.round(((totalSeconds - remainingSeconds + 1) / totalSeconds) * 100)),
  );

  return {
    remainingSeconds,
    elapsedSeconds,
    activeStageIndex,
    activeStageNumber: activeStageIndex + 1,
    percent,
  };
}

function notNeededLabel(lang: Lang): string {
  if (lang === 'ta') return 'தேவையில்லை';
  if (lang === 'si') return 'අවශ්‍ය නැත';
  return 'Not needed';
}

export function SevenAgentCountdownCard({
  question,
  lang,
  totalSeconds = 12,
  researchMode = 'islamic',
  traditions = ['islam'],
}: {
  question?: string;
  lang: Lang;
  totalSeconds?: number;
  researchMode?: ResearchMode;
  traditions?: readonly FaithTradition[];
}) {
  const comparative = researchMode === 'comparative';
  const countdown = useResearchCountdown(true, totalSeconds);
  const { remainingSeconds, elapsedSeconds, percent } = countdown;

  // Comparative progress skips Not needed roles but keeps original 01–07 display numbers.
  const applicableIndexes = comparative
    ? COMPARATIVE_ROLE_STAGES.map((stage, idx) =>
        comparativeRoleApplicable(stage.id, traditions) ? idx : -1,
      ).filter(idx => idx >= 0)
    : [];
  const applicableCount = Math.max(1, applicableIndexes.length);
  const comparativeProgressSlot = comparative
    ? Math.min(
        applicableCount - 1,
        Math.floor(
          ((totalSeconds - remainingSeconds) / Math.max(1, totalSeconds)) * applicableCount,
        ),
      )
    : 0;
  const activeStageIndex = comparative
    ? (applicableIndexes[comparativeProgressSlot] ?? applicableIndexes[0] ?? 0)
    : countdown.activeStageIndex;
  const activeStageNumber = comparative
    ? (COMPARATIVE_ROLE_STAGES[activeStageIndex]?.number ?? activeStageIndex + 1)
    : countdown.activeStageNumber;

  const headline = comparative
    ? lang === 'ta'
      ? `7 ஒப்பீட்டுப் பாத்திரங்கள் மூலங்களையும் சரிபார்ப்பையும் இயக்குகின்றன…`
      : lang === 'si'
        ? `සංසන්දනාත්මක භූමිකා 7 මූලාශ්‍ර සහ සත්‍යාපනය ක්‍රියාත්මක කරමින් සිටී…`
        : `7 Comparative roles are opening sources & verifying the script…`
    : lang === 'ta'
      ? `7 சிறப்பு முகவர்கள் ஆதாரங்களையும் நவீன அறிவியலையும் ஆய்வு செய்கின்றனர்…`
      : lang === 'si'
        ? `විශේෂඥ නියෝජිතයින් 7 දෙනා මූලාශ්‍ර සහ නවීන විද්‍යාව විශ්ලේෂණය කරමින් සිටී…`
        : `7 Specialist Agents are analyzing primary sources & modern science…`;

  const subline = comparative
    ? lang === 'ta'
      ? `மதிப்பிடப்பட்ட மீதமுள்ள நேரம்: ${remainingSeconds} விநாடிகள் · பாத்திரம் ${activeStageNumber} / 7`
      : lang === 'si'
        ? `ඇස්තමේන්තුගත ඉතිරි කාලය: තත්පර ${remainingSeconds} · භූමිකාව ${activeStageNumber} / 7`
        : `Estimated time remaining: ${remainingSeconds}s · Role ${activeStageNumber} of 7 active (${elapsedSeconds}s elapsed)`
    : lang === 'ta'
      ? `மதிப்பிடப்பட்ட மீதமுள்ள நேரம்: ${remainingSeconds} விநாடிகள் · முகவர் ${activeStageNumber} / 7 இயங்குகிறது`
      : lang === 'si'
        ? `ඇස්තමේන්තුගත ඉතිරි කාලය: තත්පර ${remainingSeconds} · නියෝජිත ${activeStageNumber} / 7 ක්‍රියාත්මකයි`
        : `Estimated time remaining: ${remainingSeconds}s · Agent ${activeStageNumber} of 7 active (${elapsedSeconds}s elapsed)`;

  const circumference = 2 * Math.PI * 42;
  const strokeDashoffset = circumference - (percent / 100) * circumference;
  const badgeText = comparative
    ? `7-Role Comparative Countdown · Stage ${activeStageNumber} of 7`
    : `7-Agent Live Countdown · Stage ${activeStageNumber} of 7`;
  const activePill = comparative
    ? `Role ${activeStageNumber} / 7 Active`
    : `Agent ${activeStageNumber} / 7 Active`;

  return (
    <section
      data-testid="seven-agent-countdown-card"
      data-research-mode={researchMode}
      aria-live="polite"
      style={{
        background: 'linear-gradient(135deg, #FFFDF9 0%, #FAF6EC 60%, #F3EFE2 100%)',
        color: '#1C1917',
        borderColor: '#E2D5B5',
      }}
      className="rounded-3xl border p-5 shadow-md sm:p-7"
    >
      <div className="flex flex-col items-center justify-between gap-5 sm:flex-row">
        {/* Left: Circular SVG Radial Countdown Timer */}
        <div className="flex items-center gap-4">
          <div
            data-testid="countdown-radial-ring"
            className="relative flex h-24 w-24 shrink-0 items-center justify-center"
          >
            <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100">
              <circle
                cx="50"
                cy="50"
                r="42"
                fill="#FFFFFF"
                stroke="#E7E0D0"
                strokeWidth="7"
              />
              <circle
                cx="50"
                cy="50"
                r="42"
                fill="none"
                stroke="#0F5132"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-all duration-500 ease-out"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span
                data-testid="countdown-seconds-remaining"
                style={{ color: '#073C30' }}
                className="font-mono text-xl font-extrabold leading-none"
              >
                {remainingSeconds}s
              </span>
              <span
                style={{ color: '#78350F' }}
                className="mt-0.5 font-mono text-[10px] font-bold"
              >
                {percent}%
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <span
              style={{
                backgroundColor: '#FEF3C7',
                color: '#78350F',
                borderColor: '#F59E0B',
              }}
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider"
            >
              <Sparkles className="h-3 w-3 text-[#B45309]" aria-hidden />
              <span>{badgeText}</span>
            </span>

            <h3
              lang={lang}
              style={{ color: '#0F2922' }}
              className="font-display text-base font-extrabold sm:text-lg"
            >
              {headline}
            </h3>

            <p
              lang={lang}
              style={{ color: '#57534E' }}
              className="text-xs font-medium sm:text-sm"
            >
              {subline}
            </p>

            {question && (
              <p
                style={{ color: '#78350F' }}
                className="line-clamp-1 text-xs italic"
              >
                “{question}”
              </p>
            )}
          </div>
        </div>

        {/* Right: Active Stage Pill */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderColor: '#D6C8A9',
            color: '#073C30',
          }}
          className="flex shrink-0 items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-extrabold shadow-2xs"
        >
          <AudioLoadingSpinner size={16} className="text-[#0F5132]" />
          <span>{activePill}</span>
        </div>
      </div>

      {/* 7-role / 7-agent Live Stage Grid */}
      <div
        data-testid="countdown-stages-grid"
        className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
      >
        {comparative
          ? COMPARATIVE_ROLE_STAGES.map((stage, idx) => {
              const Icon = COMPARATIVE_ICONS[idx] ?? Layers;
              const accentHex = COMPARATIVE_ACCENTS[idx] ?? '#0F5132';
              const applicable = comparativeRoleApplicable(stage.id, traditions);
              const applicablePos = applicableIndexes.indexOf(idx);
              const isCompleted =
                applicable && applicablePos >= 0 && applicablePos < comparativeProgressSlot;
              const isCurrent = applicable && idx === activeStageIndex;
              const status = !applicable
                ? 'not_needed'
                : isCompleted
                  ? 'completed'
                  : isCurrent
                    ? 'active'
                    : 'pending';

              return (
                <div
                  key={stage.id}
                  data-testid={`countdown-stage-${stage.number}`}
                  data-role={stage.id}
                  data-stage-status={status}
                  style={{
                    backgroundColor: !applicable
                      ? '#F5F5F4'
                      : isCurrent
                        ? '#FFFBEB'
                        : isCompleted
                          ? '#ECFDF5'
                          : '#FFFFFF',
                    borderColor: !applicable
                      ? '#D6D3D1'
                      : isCurrent
                        ? '#F59E0B'
                        : isCompleted
                          ? '#10B981'
                          : '#E7E0D0',
                    borderLeftWidth: '4px',
                    borderLeftColor: !applicable
                      ? '#A8A29E'
                      : isCurrent
                        ? '#D97706'
                        : isCompleted
                          ? '#059669'
                          : accentHex,
                    opacity: applicable ? 1 : 0.72,
                  }}
                  className="flex items-start justify-between gap-2.5 rounded-2xl border p-3 shadow-2xs transition-all"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      style={{
                        backgroundColor: !applicable
                          ? '#E7E5E4'
                          : isCompleted
                            ? '#059669'
                            : isCurrent
                              ? '#D97706'
                              : '#F5EFE2',
                        color: !applicable
                          ? '#57534E'
                          : isCompleted || isCurrent
                            ? '#FFFFFF'
                            : '#44403C',
                      }}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
                    >
                      {!applicable ? (
                        <span className="text-[10px] font-extrabold">—</span>
                      ) : isCompleted ? (
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      ) : isCurrent ? (
                        <AudioLoadingSpinner size={14} />
                      ) : (
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                      )}
                    </span>

                    <div className="min-w-0">
                      <p
                        lang={lang}
                        style={{ color: '#1C1917' }}
                        className="truncate text-xs font-extrabold"
                      >
                        {stage.label[lang] ?? stage.label.en}
                      </p>
                      <p
                        lang={lang}
                        style={{ color: '#57534E' }}
                        className="line-clamp-1 text-[11px]"
                      >
                        {applicable
                          ? (stage.role[lang] ?? stage.role.en)
                          : notNeededLabel(lang)}
                      </p>
                    </div>
                  </div>
                  {!applicable && (
                    <span
                      data-testid={`countdown-not-needed-${stage.id}`}
                      className="shrink-0 rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-stone-600"
                    >
                      {notNeededLabel(lang)}
                    </span>
                  )}
                </div>
              );
            })
          : AGENT_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const isCompleted = idx < activeStageIndex;
              const isCurrent = idx === activeStageIndex;

              return (
                <div
                  key={stage.number}
                  data-testid={`countdown-stage-${stage.number}`}
                  data-stage-status={isCompleted ? 'completed' : isCurrent ? 'active' : 'pending'}
                  style={{
                    backgroundColor: isCurrent
                      ? '#FFFBEB'
                      : isCompleted
                        ? '#ECFDF5'
                        : '#FFFFFF',
                    borderColor: isCurrent
                      ? '#F59E0B'
                      : isCompleted
                        ? '#10B981'
                        : '#E7E0D0',
                    borderLeftWidth: '4px',
                    borderLeftColor: isCurrent
                      ? '#D97706'
                      : isCompleted
                        ? '#059669'
                        : stage.accentHex,
                  }}
                  className="flex items-start justify-between gap-2.5 rounded-2xl border p-3 shadow-2xs transition-all"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      style={{
                        backgroundColor: isCompleted
                          ? '#059669'
                          : isCurrent
                            ? '#D97706'
                            : '#F5EFE2',
                        color: isCompleted || isCurrent ? '#FFFFFF' : '#44403C',
                      }}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
                    >
                      {isCompleted ? (
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      ) : isCurrent ? (
                        <AudioLoadingSpinner size={14} />
                      ) : (
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                      )}
                    </span>

                    <div className="min-w-0">
                      <p
                        lang={lang}
                        style={{ color: '#1C1917' }}
                        className="truncate text-xs font-extrabold"
                      >
                        {stage.label[lang] ?? stage.label.en}
                      </p>
                      <p
                        lang={lang}
                        style={{ color: '#57534E' }}
                        className="line-clamp-1 text-[11px]"
                      >
                        {stage.role[lang] ?? stage.role.en}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
      </div>
    </section>
  );
}
