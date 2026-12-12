import { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  SEVEN_AGENT_ASYNC_STAGE_COPY,
  type SevenAgentAsyncStage,
} from '../../shared/research/sevenAgentAsync.ts';
import type { Lang } from '../../shared/sources.ts';

/** Soft phase windows (seconds) — Agents 01–06 pace across a realistic scholarly run. */
const AGENT_PHASES = [
  { start: 0, duration: 14 },
  { start: 8, duration: 16 },
  { start: 18, duration: 18 },
  { start: 30, duration: 18 },
  { start: 42, duration: 16 },
  { start: 52, duration: 16 },
  /** Agent 07 opens mid-run and holds through long Bayan / roundtable synthesis. */
  { start: 48, duration: 90 },
] as const;

const BANNER_STAGES: ReadonlyArray<{
  id: string;
  minElapsed: number;
  backendSteps?: readonly string[];
  label: Record<Lang, string>;
}> = [
  {
    id: 'retrieving',
    minElapsed: 0,
    backendSteps: ['understand', 'search'],
    label: {
      en: 'Retrieving Primary Texts',
      ta: 'முதன்மை நூல்களைப் பெறுகிறது',
      si: 'මූලික පාඨ ලබා ගනිමින්',
    },
  },
  {
    id: 'auditing',
    minElapsed: 22,
    backendSteps: ['read'],
    label: {
      en: 'Auditing Isnad & Classical Fiqh',
      ta: 'இஸ்னாத் & பாரம்பரிய ஃபிக்ஹ் சரிபார்ப்பு',
      si: 'ඉස්නාද් සහ ෆික්හ් පරීක්ෂාව',
    },
  },
  {
    id: 'composing',
    minElapsed: 48,
    backendSteps: [],
    label: {
      en: 'Agent 07 Composing Spoken Bayan & 7-Agent Roundtable',
      ta: 'முகவர் 07 பேசும் பயான் & 7-முகவர் வட்டமேசை எழுதுகிறது',
      si: 'නියෝජිත 07 කථන බයාන් සහ නියෝජිත 7 වටමේසය සකසයි',
    },
  },
  {
    id: 'finalizing',
    minElapsed: 95,
    backendSteps: ['verify'],
    label: {
      en: 'Finalizing Verification',
      ta: 'இறுதிச் சரிபார்ப்பு',
      si: 'අවසන් සත්‍යාපනය',
    },
  },
];

const AGENT_STAGES: ReadonlyArray<{
  number: number;
  icon: typeof BookOpen;
  accentHex: string;
  label: Record<Lang, string>;
  role: Record<Lang, string>;
  microStatuses: ReadonlyArray<Record<Lang, string>>;
}> = [
  {
    number: 1,
    icon: BookOpen,
    accentHex: '#B45309',
    label: {
      en: '01 · Dr. Layla al-Kasimi · Qur’an & Tafsir',
      ta: '01 · டாக்டர் லய்லா · குர்ஆன் & தஃப்ஸீர்',
      si: '01 · ආචාර්ය ලයිලා · අල්-කුර්ආන් සහ තෆ්සීර්',
    },
    role: {
      en: 'Scanning primary verses & classical commentary',
      ta: 'திருவசனங்கள் & விரிவுரை ஆய்வு',
      si: 'මූලික වැකි සහ විවරණ පරීක්ෂාව',
    },
    microStatuses: [
      {
        en: 'Checking Al-Mukhtasar & Ibn Kathir…',
        ta: 'அல்-முக்தஸர் & இப்னு கஸீர் சரிபார்ப்பு…',
        si: 'අල්-මුඛ්තසර් සහ ඉබ්න් කතීර් පරීක්ෂාව…',
      },
      {
        en: 'Aligning ayah context & tafsir notes…',
        ta: 'வசனச் சூழல் & தஃப்ஸீர் குறிப்புகள்…',
        si: 'ආයා සන්දර්භය සහ තෆ්සීර් සටහන්…',
      },
      {
        en: 'Holding Qur’an findings for synthesis…',
        ta: 'தொகுப்புக்காக குர்ஆன் கண்டுபிடிப்புகள்…',
        si: 'සංශ්ලේෂණය සඳහා කුර්ආන් සොයාගැනීම්…',
      },
    ],
  },
  {
    number: 2,
    icon: ScrollText,
    accentHex: '#0F5132',
    label: {
      en: '02 · Dr. Tariq al-Mansoor · Hadith & Sunnah',
      ta: '02 · டாக்டர் தாரிக் · நபிமொழி & சுன்னா',
      si: '02 · ආචාර්ය තාරික් · නබිවදන් සහ සුන්නාව',
    },
    role: {
      en: 'Retrieving Kutub al-Sittah & HadeethEnc narrations',
      ta: 'குதுப் அஸ்-ஸித்தா ஹதீஸ் ஆதாரங்கள்',
      si: 'කුතුබ් අස්-සිත්තා හදීස් මූලාශ්‍ර',
    },
    microStatuses: [
      {
        en: 'Verifying Kutub al-Sittah chains…',
        ta: 'குதுப் அஸ்-ஸித்தா தொடர் சரிபார்ப்பு…',
        si: 'කුතුබ් අස්-සිත්තා දාම පරීක්ෂාව…',
      },
      {
        en: 'Cross-reading HadeethEnc grades…',
        ta: 'HadeethEnc தரங்கள் ஒப்பீடு…',
        si: 'HadeethEnc ශ්‍රේණි හරස් කියවීම…',
      },
      {
        en: 'Holding Sunnah packet for Agent 07…',
        ta: 'முகவர் 07க்காக சுன்னா தொகுப்பு…',
        si: 'නියෝජිත 07 සඳහා සුන්නා පැකට්…',
      },
    ],
  },
  {
    number: 3,
    icon: ShieldCheck,
    accentHex: '#1E3A8A',
    label: {
      en: '03 · Shaykh Imran al-Hasani · Isnad & Rijal',
      ta: '03 · ஷெய்க் இம்ரான் · இஸ்னாத் & ரிஜால்',
      si: '03 · ෂෙයික් ඉම්රාන් · ඉස්නාද් සහ රිජාල්',
    },
    role: {
      en: 'Auditing narrator chains & Sahih gradings',
      ta: 'அறிவிப்பாளர் தொடர் & தரம் சரிபார்ப்பு',
      si: 'වාර්තාකරුවන්ගේ දාමය සහ සහීහ් තත්ත්වය',
    },
    microStatuses: [
      {
        en: 'Auditing narrator reliability…',
        ta: 'அறிவிப்பாளர் நம்பகத்தன்மை ஆய்வு…',
        si: 'වාර්තාකරු විශ්වසනීයත්වය පරීක්ෂාව…',
      },
      {
        en: 'Matching Sahih / Hasan grades…',
        ta: 'ஸஹீஹ் / ஹஸன் தரங்கள் பொருத்துதல்…',
        si: 'සහීහ් / හසන් ශ්‍රේණි ගැලපීම…',
      },
      {
        en: 'Standing by for synthesis audit…',
        ta: 'தொகுப்பு தணிக்கைக்காக காத்திருப்பு…',
        si: 'සංශ්ලේෂණ විගණනය සඳහා රැඳී සිටී…',
      },
    ],
  },
  {
    number: 4,
    icon: Scale,
    accentHex: '#92400E',
    label: {
      en: '04 · Shaykh Farhan al-Rashed · Fiqh & Usul',
      ta: '04 · ஷெய்க் ஃபர்ஹான் · ஃபிக்ஹ் & உஸூல்',
      si: '04 · ෂෙයික් ෆර්හාන් · ෆික්හ් සහ උසූල්',
    },
    role: {
      en: 'Comparing the 4 Sunni schools & medical exceptions',
      ta: 'நான்கு மத்ஹப்கள் & ஏகோபித்த முடிவு',
      si: 'ගුරුකුල හතර සහ වෛද්‍ය ව්‍යතිරේක',
    },
    microStatuses: [
      {
        en: 'Mapping 4-Madhhab consensus…',
        ta: '4-மத்ஹப் ஏகோபாடு வரைபடம்…',
        si: 'මද්හබ් 4 එකඟතාව සිතියම්ගත කරමින්…',
      },
      {
        en: 'Weighing classical fatwa nuance…',
        ta: 'பாரம்பரிய ஃபத்வா நுணுக்கம்…',
        si: 'සම්ප්‍රදායික ෆත්වා සූක්ෂ්මතාව…',
      },
      {
        en: 'Holding madhhab notes for Bayan…',
        ta: 'பயானுக்காக மத்ஹப் குறிப்புகள்…',
        si: 'බයාන් සඳහා මද්හබ් සටහන්…',
      },
    ],
  },
  {
    number: 5,
    icon: Layers,
    accentHex: '#6B21A8',
    label: {
      en: '05 · Dr. Amina al-Kindi · Maqasid & Arabic',
      ta: '05 · டாக்டர் ஆமினா · மகாஸித் & அரபு',
      si: '05 · ආචාර්ය ආමිනා · මකාසිද් සහ අරාබි',
    },
    role: {
      en: 'Analyzing Arabic roots & higher Shariah wisdom',
      ta: 'அரபு வேர்ச்சொல் & ஷரீஅத் நோக்கங்கள்',
      si: 'අරාබි වචන මූල සහ ෂරීආ අරමුණු',
    },
    microStatuses: [
      {
        en: 'Tracing Arabic roots & morphology…',
        ta: 'அரபு வேர்ச்சொல் & உருபனியல்…',
        si: 'අරාබි මූල සහ රූපවිද්‍යාව…',
      },
      {
        en: 'Reading maqasid wisdom layers…',
        ta: 'மகாஸித் நோக்க அடுக்குகள்…',
        si: 'මකාසිද් ප්‍රඥා ස්ථර…',
      },
      {
        en: 'Holding linguistic brief for Agent 07…',
        ta: 'முகவர் 07க்காக மொழிச் சுருக்கம்…',
        si: 'නියෝජිත 07 සඳහා භාෂා සාරාංශය…',
      },
    ],
  },
  {
    number: 6,
    icon: FlaskConical,
    accentHex: '#0F766E',
    label: {
      en: '06 · Dr. Zainab al-Mubarak · Modern Science',
      ta: '06 · டாக்டர் ஜைனப் · நவீன அறிவியல்',
      si: '06 · ආචාර්ය සයිනබ් · නවීන විද්‍යාව',
    },
    role: {
      en: 'Evaluating biomedical, physiological & empirical foresight',
      ta: 'மருத்துவ & உயிரியல் முன்னோடி ஆய்வு',
      si: 'ජෛව වෛද්‍ය සහ නවීන විද්‍යාත්මක ඉදිරි දැක්ම',
    },
    microStatuses: [
      {
        en: 'Scanning biomedical foresight links…',
        ta: 'மருத்துவ முன்னோடி இணைப்புகள்…',
        si: 'ජෛව වෛද්‍ය ඉදිරිදැක්ම සබැඳි…',
      },
      {
        en: 'Aligning empirical notes with wahy…',
        ta: 'அனுபவக் குறிப்புகள் & வஹ்யி…',
        si: 'අනුභවික සටහන් වහ්යි සමඟ…',
      },
      {
        en: 'Holding science brief for synthesis…',
        ta: 'தொகுப்புக்காக அறிவியல் சுருக்கம்…',
        si: 'සංශ්ලේෂණය සඳහා විද්‍යා සාරාංශය…',
      },
    ],
  },
  {
    number: 7,
    icon: Award,
    accentHex: '#073C30',
    label: {
      en: '07 · Shaykh Yusuf al-Azhari · Master Bayan',
      ta: '07 · ஷெய்க் யூசுப் · முழு பயான்',
      si: '07 · ෂෙයික් යූසුෆ් · ප්‍රධාන බයාන්',
    },
    role: {
      en: 'Synthesizing final ruling & multi-voice roundtable script',
      ta: 'இறுதித் தொகுப்பு & வட்டமேசை உரையாடல்',
      si: 'අවසාන සාරාංශය සහ වටමේස පිටපත',
    },
    microStatuses: [
      {
        en: 'Composing spoken Bayan narrative…',
        ta: 'பேசும் பயான் கதைப்பு எழுதுதல்…',
        si: 'කථන බයාන් කථාව සකසමින්…',
      },
      {
        en: 'Drafting 7-Agent roundtable turns…',
        ta: '7-முகவர் வட்டமேசை உரையாடல்கள்…',
        si: 'නියෝජිත 7 වටමේස හැරීම් කෙටුම්පත්…',
      },
      {
        en: 'Weaving Agents 01–06 into verdict…',
        ta: 'முகவர்கள் 01–06 தீர்ப்பில் இணைப்பு…',
        si: 'නියෝජිතයින් 01–06 නිගමනයට…',
      },
    ],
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

const COMPARATIVE_MICRO: ReadonlyArray<ReadonlyArray<Record<Lang, string>>> = [
  [
    { en: 'Planning comparative retrieval…', ta: 'ஒப்பீட்டு மூலத் தேடல் திட்டம்…', si: 'සංසන්දනාත්මක ලබාගැනීම සැලසුම්…' },
    { en: 'Scoping faith traditions…', ta: 'மரபுகளின் எல்லை நிர்ணயம்…', si: 'ඇදහිලි සම්ප්‍රදාය විෂය පථය…' },
  ],
  [
    { en: 'Opening Islamic primary texts…', ta: 'இஸ்லாமிய முதன்மை நூல்கள்…', si: 'ඉස්ලාමීය මූලික පාඨ…' },
    { en: 'Aligning Qur’an & Sunnah notes…', ta: 'குர்ஆன் & சுன்னா குறிப்புகள்…', si: 'කුර්ආන් සහ සුන්නා සටහන්…' },
  ],
  [
    { en: 'Opening parallel scripture…', ta: 'இணை வேத மூலங்கள்…', si: 'සමාන්තර ශාස්ත්‍ර පාඨ…' },
    { en: 'Cross-checking shared motifs…', ta: 'பொதுவான கருப்பொருள் சரிபார்ப்பு…', si: 'හවුල් තේමා හරස් පරීක්ෂාව…' },
  ],
  [
    { en: 'Comparing legal / ethical frames…', ta: 'சட்ட / நெறிச்சட்ட ஒப்பீடு…', si: 'නීති / ආචාර රාමු සංසන්දනය…' },
    { en: 'Mapping consensus & difference…', ta: 'ஏகோபாடு & வேறுபாடு வரைபடம்…', si: 'එකඟතාව සහ වෙනස සිතියම…' },
  ],
  [
    { en: 'Auditing citation integrity…', ta: 'மேற்கோள் நம்பகத்தன்மை…', si: 'උපුටා දැක්වීම් අඛණ්ඩතාව…' },
    { en: 'Flagging weak or contested claims…', ta: 'பலவீன / சர்ச்சைக் கோரிக்கைகள்…', si: 'දුර්වල හෝ විවාදාත්මක ප්‍රකාශ…' },
  ],
  [
    { en: 'Reading modern context notes…', ta: 'நவீன சூழல் குறிப்புகள்…', si: 'නවීන සන්දර්භ සටහන්…' },
    { en: 'Aligning empirical parallels…', ta: 'அனுபவ இணைகள் பொருத்துதல்…', si: 'අනුභවික සමාන්තර ගැලපීම…' },
  ],
  [
    { en: 'Composing comparative dossier…', ta: 'ஒப்பீட்டு அறிக்கை எழுதுதல்…', si: 'සංසන්දනාත්මක ඩොසියර්…' },
    { en: 'Drafting multi-voice roundtable…', ta: 'பல குரல் வட்டமேசை வரைவு…', si: 'බහු-හඬ වටමේස කෙටුම්පත…' },
  ],
];

export function formatElapsedClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Asymptotic curve: climbs smoothly toward 98% without a fake "1s remaining" freeze. */
export function asymptoticProgressPercent(elapsedSeconds: number, tauSeconds = 52): number {
  const elapsed = Math.max(0, elapsedSeconds);
  const curve = 1 - Math.exp(-elapsed / Math.max(1, tauSeconds));
  return Math.min(98, Math.max(4, Math.round(4 + 94 * curve)));
}

function phaseProgress(elapsedSeconds: number, start: number, duration: number, complete: boolean): number {
  if (complete) return 100;
  if (elapsedSeconds <= start) return 0;
  const raw = ((elapsedSeconds - start) / Math.max(1, duration)) * 100;
  // Phase window finished → mark this agent card complete (checkmark), even if the job is still running.
  if (raw >= 100) return 100;
  // Soft cap under 100 while the phase is still climbing so mid-run cards don't look frozen-done.
  return Math.min(97, Math.max(0, Math.round(raw)));
}

function pickMicroStatus(
  statuses: ReadonlyArray<Record<Lang, string>>,
  elapsedSeconds: number,
  progress: number,
  lang: Lang,
): string {
  if (!statuses.length) return '';
  if (progress >= 97) {
    return statuses[statuses.length - 1]?.[lang] ?? statuses[statuses.length - 1]?.en ?? '';
  }
  const idx = Math.min(statuses.length - 1, Math.floor(elapsedSeconds / 7) % statuses.length);
  return statuses[idx]?.[lang] ?? statuses[idx]?.en ?? '';
}

export type AgentTimelineStatus = 'pending' | 'active' | 'holding' | 'completed';

export type AgentTimelineState = {
  index: number;
  progress: number;
  status: AgentTimelineStatus;
  microStatus: string;
};

/** Card chrome icon: checkmark once green-complete; spinner only while actively searching. */
export function agentTimelineCardIconKind(
  status: AgentTimelineStatus,
): 'check' | 'spinner' | 'role' {
  if (status === 'completed' || status === 'holding') return 'check';
  if (status === 'active') return 'spinner';
  return 'role';
}

/** Prefer the latest live card; if every phase is done but the job is not, keep the latest completed stage. */
export function resolveActiveStageIndex(
  timeline: ReadonlyArray<Pick<AgentTimelineState, 'status'>>,
  complete: boolean,
): number {
  if (complete) return Math.max(0, timeline.length - 1);
  let latestLive = -1;
  let latestCompleted = -1;
  for (let i = 0; i < timeline.length; i += 1) {
    const status = timeline[i]?.status;
    if (status === 'active' || status === 'holding') latestLive = i;
    else if (status === 'completed') latestCompleted = i;
  }
  if (latestLive >= 0) return latestLive;
  if (latestCompleted >= 0) return latestCompleted;
  return 0;
}

function resolveBannerStage(
  elapsedSeconds: number,
  backendStep: string | null | undefined,
  complete: boolean,
  lang: Lang,
): string {
  if (complete) {
    return lang === 'ta'
      ? 'இறுதிச் சரிபார்ப்பு முடிந்தது'
      : lang === 'si'
        ? 'අවසන් සත්‍යාපනය සම්පූර්ණයි'
        : 'Finalizing Verification · complete';
  }
  const step = (backendStep ?? '').trim().toLowerCase();
  // Prefer live backend / comparative / Islamic async telemetry when present; else elapsed-derived labels.
  if (
    step === 'verify' ||
    step === 'verifying_script' ||
    step === 'ready' ||
    step === 'finalizing'
  ) {
    return BANNER_STAGES[3].label[lang] ?? BANNER_STAGES[3].label.en;
  }
  if (
    step === 'composing' ||
    step === 'composing_spoken_bayan' ||
    step === 'synthesizing_dossier' ||
    (step === 'read' && elapsedSeconds >= 48)
  ) {
    return (
      SEVEN_AGENT_ASYNC_STAGE_COPY.composing_spoken_bayan.label[lang] ??
      BANNER_STAGES[2].label[lang] ??
      BANNER_STAGES[2].label.en
    );
  }
  if (
    step === 'read' ||
    step === 'retrieving_sources' ||
    step === 'verifying_hadith_isnad' ||
    step === 'classical_fiqh_kalam'
  ) {
    if (step === 'classical_fiqh_kalam') {
      return (
        SEVEN_AGENT_ASYNC_STAGE_COPY.classical_fiqh_kalam.label[lang] ??
        BANNER_STAGES[1].label[lang] ??
        BANNER_STAGES[1].label.en
      );
    }
    if (step === 'verifying_hadith_isnad') {
      return (
        SEVEN_AGENT_ASYNC_STAGE_COPY.verifying_hadith_isnad.label[lang] ??
        BANNER_STAGES[1].label[lang] ??
        BANNER_STAGES[1].label.en
      );
    }
    return BANNER_STAGES[1].label[lang] ?? BANNER_STAGES[1].label.en;
  }
  if (
    step === 'understand' ||
    step === 'search' ||
    step === 'planning' ||
    step === 'opening_quran_tafsir'
  ) {
    if (step === 'opening_quran_tafsir') {
      return (
        SEVEN_AGENT_ASYNC_STAGE_COPY.opening_quran_tafsir.label[lang] ??
        BANNER_STAGES[0].label[lang] ??
        BANNER_STAGES[0].label.en
      );
    }
    return BANNER_STAGES[0].label[lang] ?? BANNER_STAGES[0].label.en;
  }
  let chosen = BANNER_STAGES[0];
  for (const stage of BANNER_STAGES) {
    if (elapsedSeconds >= stage.minElapsed) chosen = stage;
  }
  return chosen.label[lang] ?? chosen.label.en;
}

function buildAgentTimeline(
  elapsedSeconds: number,
  complete: boolean,
  lang: Lang,
): AgentTimelineState[] {
  return AGENT_PHASES.map((phase, index) => {
    const progress = phaseProgress(elapsedSeconds, phase.start, phase.duration, complete);
    const stage = AGENT_STAGES[index];
    let status: AgentTimelineStatus = 'pending';
    if (complete || progress >= 100) status = 'completed';
    else if (progress >= 97) status = 'holding';
    else if (progress > 0) status = 'active';
    return {
      index,
      progress: complete ? 100 : progress,
      status,
      microStatus: pickMicroStatus(stage?.microStatuses ?? [], elapsedSeconds, progress, lang),
    };
  });
}

export function useResearchCountdown(
  active: boolean,
  _totalSeconds = 12,
  options?: { complete?: boolean; backendStep?: string | null },
) {
  const complete = options?.complete === true;
  const backendStep = options?.backendStep ?? null;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const wasActiveRef = useRef(false);

  useEffect(() => {
    if (!active) {
      wasActiveRef.current = false;
      setElapsedSeconds(0);
      return;
    }
    // Only reset the clock when a run starts (idle → active), not on parent re-renders.
    if (!wasActiveRef.current) {
      wasActiveRef.current = true;
      setElapsedSeconds(0);
    }
    if (complete) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, complete]);

  const percent = complete ? 100 : asymptoticProgressPercent(elapsedSeconds);
  const elapsedLabel = formatElapsedClock(elapsedSeconds);

  // Proportional stage index from the staggered timeline (prefer the latest active/holding card).
  const timeline = buildAgentTimeline(elapsedSeconds, complete, 'en');
  const activeStageIndex = resolveActiveStageIndex(timeline, complete);

  return {
    /** @deprecated Prefer elapsedSeconds / elapsedLabel — remaining countdown was the freeze bug. */
    remainingSeconds: elapsedSeconds,
    elapsedSeconds,
    elapsedLabel,
    activeStageIndex,
    activeStageNumber: activeStageIndex + 1,
    percent,
    complete,
    backendStep,
    bannerStage: resolveBannerStage(elapsedSeconds, backendStep, complete, 'en'),
  };
}

function notNeededLabel(lang: Lang): string {
  if (lang === 'ta') return 'தேவையில்லை';
  if (lang === 'si') return 'අවශ්‍ය නැත';
  return 'Not needed';
}

function AgentProgressBar({
  progress,
  accentHex,
  active,
}: {
  progress: number;
  accentHex: string;
  active: boolean;
}) {
  return (
    <div
      data-testid="agent-progress-bar"
      className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
      style={{ backgroundColor: '#E7E0D0' }}
    >
      <div
        className={`h-full rounded-full transition-all duration-700 ease-out ${active ? 'animate-pulse' : ''}`}
        style={{
          width: `${Math.max(0, Math.min(100, progress))}%`,
          backgroundColor: accentHex,
        }}
      />
    </div>
  );
}

const CANCEL_LABEL: Record<Lang, string> = {
  en: 'Cancel',
  ta: 'ரத்து செய்',
  si: 'අවලංගු කරන්න',
};

export function SevenAgentCountdownCard({
  question,
  lang,
  totalSeconds = 12,
  researchMode = 'islamic',
  traditions = ['islam'],
  backendStep = null,
  complete = false,
  asyncStage = null,
  onCancel,
  cancelDisabled = false,
}: {
  question?: string;
  lang: Lang;
  totalSeconds?: number;
  researchMode?: ResearchMode;
  traditions?: readonly FaithTradition[];
  /** Optional job.progress.step from the research engine (understand/search/read/verify). */
  backendStep?: string | null;
  /** When backend resolves, snap all agents to 100% with zero artificial delay. */
  complete?: boolean;
  /** Islamic Deep Research async poll stage — composed with timeline elapsed clock. */
  asyncStage?: SevenAgentAsyncStage | null;
  /** Mid-search cancel — stops polling / asks the desk to abort the job. */
  onCancel?: () => void;
  cancelDisabled?: boolean;
}) {
  const comparative = researchMode === 'comparative';
  // Prefer async synthesis stage over coarse job.progress.step when both are present.
  const effectiveBackendStep =
    !comparative && asyncStage && asyncStage !== 'failed' && asyncStage !== 'cancelled'
      ? asyncStage
      : backendStep;
  const countdown = useResearchCountdown(true, totalSeconds, {
    complete,
    backendStep: effectiveBackendStep,
  });
  const { elapsedSeconds, elapsedLabel, percent } = countdown;
  const timeline = useMemo(
    () => buildAgentTimeline(elapsedSeconds, complete, lang),
    [elapsedSeconds, complete, lang],
  );

  // Comparative progress skips Not needed roles but keeps original 01–07 display numbers.
  const applicableIndexes = comparative
    ? COMPARATIVE_ROLE_STAGES.map((stage, idx) =>
        comparativeRoleApplicable(stage.id, traditions) ? idx : -1,
      ).filter(idx => idx >= 0)
    : [];
  const applicableCount = Math.max(1, applicableIndexes.length);
  const comparativeProgressSlot = comparative
    ? complete
      ? applicableCount - 1
      : Math.min(
          applicableCount - 1,
          Math.floor((Math.min(percent, 97) / 100) * applicableCount),
        )
    : 0;
  const activeStageIndex = comparative
    ? (applicableIndexes[comparativeProgressSlot] ?? applicableIndexes[0] ?? 0)
    : countdown.activeStageIndex;
  const activeStageNumber = comparative
    ? (COMPARATIVE_ROLE_STAGES[activeStageIndex]?.number ?? activeStageIndex + 1)
    : countdown.activeStageNumber;

  const asyncCopy =
    !comparative && asyncStage && asyncStage !== 'failed' && asyncStage !== 'cancelled'
      ? SEVEN_AGENT_ASYNC_STAGE_COPY[asyncStage]
      : null;
  const cancelLabel = CANCEL_LABEL[lang] ?? CANCEL_LABEL.en;
  const showCancel = Boolean(onCancel) && !complete;
  const bannerStage = asyncCopy
    ? asyncCopy.label[lang]
    : resolveBannerStage(elapsedSeconds, effectiveBackendStep, complete, lang);

  const headline = comparative
    ? lang === 'ta'
      ? `7 ஒப்பீட்டுப் பாத்திரங்கள் மூலங்களையும் சரிபார்ப்பையும் இயக்குகின்றன…`
      : lang === 'si'
        ? `සංසන්දනාත්මක භූමිකා 7 මූලාශ්‍ර සහ සත්‍යාපනය ක්‍රියාත්මක කරමින් සිටී…`
        : `7 Comparative roles are opening sources & verifying the script…`
    : asyncCopy
      ? asyncCopy.label[lang]
      : lang === 'ta'
        ? `7 சிறப்பு முகவர்கள் ஆதாரங்களையும் நவீன அறிவியலையும் ஆய்வு செய்கின்றனர்…`
        : lang === 'si'
          ? `විශේෂඥ නියෝජිතයින් 7 දෙනා මූලාශ්‍ර සහ නවීන විද්‍යාව විශ්ලේෂණය කරමින් සිටී…`
          : `7 Specialist Agents are analyzing primary sources & modern science…`;

  const subline = comparative
    ? lang === 'ta'
      ? `கழிந்த நேரம்: ${elapsedLabel} · ${bannerStage}`
      : lang === 'si'
        ? `ගතවූ කාලය: ${elapsedLabel} · ${bannerStage}`
        : `Elapsed ${elapsedLabel} · ${bannerStage}`
    : asyncCopy
      ? lang === 'ta'
        ? `கழிந்த நேரம்: ${elapsedLabel} · ${asyncCopy.detail.ta}`
        : lang === 'si'
          ? `ගතවූ කාලය: ${elapsedLabel} · ${asyncCopy.detail.si}`
          : `Elapsed ${elapsedLabel} · ${asyncCopy.detail.en}`
      : lang === 'ta'
        ? `கழிந்த நேரம்: ${elapsedLabel} · ${bannerStage}`
        : lang === 'si'
          ? `ගතවූ කාලය: ${elapsedLabel} · ${bannerStage}`
          : `Elapsed ${elapsedLabel} · ${bannerStage}`;

  const circumference = 2 * Math.PI * 42;
  const strokeDashoffset = circumference - (percent / 100) * circumference;
  const badgeText = comparative
    ? `7-Role Live Timeline · Stage ${activeStageNumber} of 7`
    : `7-Agent Live Timeline · Stage ${activeStageNumber} of 7`;
  const activePill = comparative
    ? `Role ${activeStageNumber} / 7 Active`
    : `Agent ${activeStageNumber} / 7 Active`;

  return (
    <section
      data-testid="seven-agent-countdown-card"
      data-research-mode={researchMode}
      data-progress-mode="elapsed-asymptotic"
      data-backend-step={effectiveBackendStep ?? undefined}
      data-async-stage={asyncStage ?? undefined}
      data-complete={complete ? 'true' : 'false'}
      aria-live="polite"
      style={{
        background: 'linear-gradient(135deg, #FFFDF9 0%, #FAF6EC 60%, #F3EFE2 100%)',
        color: '#1C1917',
        borderColor: '#E2D5B5',
      }}
      className="rounded-3xl border p-5 shadow-md sm:p-7"
    >
      <div className="flex flex-col items-center justify-between gap-5 sm:flex-row">
        {/* Left: Circular SVG Radial Elapsed Timer */}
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
                data-testid="countdown-elapsed-clock"
                style={{ color: '#073C30' }}
                className="font-mono text-lg font-extrabold leading-none tracking-tight"
              >
                {elapsedLabel}
              </span>
              <span
                data-testid="countdown-progress-percent"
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
              data-testid="countdown-banner-stage"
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

        {/* Right: Active Stage Pill + Cancel (near green timer chrome) */}
        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#D6C8A9',
              color: '#073C30',
            }}
            className="flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-extrabold shadow-2xs"
          >
            {!complete && <AudioLoadingSpinner size={16} className="text-[#0F5132]" />}
            {complete && <Check className="h-4 w-4 text-[#059669]" aria-hidden />}
            <span>{complete ? (comparative ? 'Roles complete' : 'Agents complete') : activePill}</span>
          </div>
          {showCancel && (
            <button
              type="button"
              data-testid="research-countdown-cancel"
              aria-label={cancelLabel}
              disabled={cancelDisabled}
              onClick={() => onCancel?.()}
              style={{
                backgroundColor: '#FFFFFF',
                borderColor: '#0F5132',
                color: '#073C30',
              }}
              className="inline-flex items-center justify-center rounded-2xl border px-4 py-2 text-xs font-extrabold shadow-2xs transition-colors hover:bg-[#ECFDF5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cancelLabel}
            </button>
          )}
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
              const slotProgress = !applicable
                ? 0
                : complete
                  ? 100
                  : applicablePos < comparativeProgressSlot
                    ? 100
                    : applicablePos === comparativeProgressSlot
                      ? Math.min(97, Math.max(12, percent))
                      : 0;
              const isCompleted = applicable && (complete || slotProgress >= 100);
              const isCurrent =
                applicable && !isCompleted && applicablePos === comparativeProgressSlot;
              const isHolding = applicable && !complete && slotProgress >= 97 && !isCurrent;
              const status = !applicable
                ? 'not_needed'
                : isCompleted
                  ? 'completed'
                  : isHolding
                    ? 'holding'
                    : isCurrent
                      ? 'active'
                      : 'pending';
              const micros = COMPARATIVE_MICRO[idx] ?? [];
              const microLine = applicable
                ? pickMicroStatus(micros, elapsedSeconds, slotProgress, lang)
                : notNeededLabel(lang);

              return (
                <div
                  key={stage.id}
                  data-testid={`countdown-stage-${stage.number}`}
                  data-role={stage.id}
                  data-stage-status={status}
                  data-stage-progress={slotProgress}
                  style={{
                    backgroundColor: !applicable
                      ? '#F5F5F4'
                      : isCurrent
                        ? '#FFFBEB'
                        : isCompleted || isHolding
                          ? '#ECFDF5'
                          : '#FFFFFF',
                    borderColor: !applicable
                      ? '#D6D3D1'
                      : isCurrent
                        ? '#F59E0B'
                        : isCompleted || isHolding
                          ? '#10B981'
                          : '#E7E0D0',
                    borderLeftWidth: '4px',
                    borderLeftColor: !applicable
                      ? '#A8A29E'
                      : isCurrent
                        ? '#D97706'
                        : isCompleted || isHolding
                          ? '#059669'
                          : accentHex,
                    opacity: applicable ? 1 : 0.72,
                  }}
                  className="flex flex-col gap-1 rounded-2xl border p-3 shadow-2xs transition-all"
                >
                  <div className="flex items-start justify-between gap-2.5">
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
                        ) : isCompleted || isHolding ? (
                          <Check
                            data-testid="agent-timeline-complete-check"
                            className="h-3.5 w-3.5"
                            aria-hidden
                          />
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
                          data-testid={`countdown-micro-${stage.number}`}
                          style={{ color: '#57534E' }}
                          className="line-clamp-1 text-[11px]"
                        >
                          {microLine || (stage.role[lang] ?? stage.role.en)}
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
                  {applicable && (
                    <AgentProgressBar
                      progress={slotProgress}
                      accentHex={isCompleted ? '#059669' : isCurrent ? '#D97706' : accentHex}
                      active={isCurrent}
                    />
                  )}
                </div>
              );
            })
          : AGENT_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const state = timeline[idx];
              const progress = state?.progress ?? 0;
              const status = state?.status ?? 'pending';
              const isCompleted = status === 'completed';
              const isCurrent = status === 'active';
              const isHolding = status === 'holding';
              const iconKind = agentTimelineCardIconKind(status);

              return (
                <div
                  key={stage.number}
                  data-testid={`countdown-stage-${stage.number}`}
                  data-stage-status={status}
                  data-stage-progress={progress}
                  style={{
                    backgroundColor: isCurrent
                      ? '#FFFBEB'
                      : isCompleted || isHolding
                        ? '#ECFDF5'
                        : '#FFFFFF',
                    borderColor: isCurrent
                      ? '#F59E0B'
                      : isCompleted || isHolding
                        ? '#10B981'
                        : '#E7E0D0',
                    borderLeftWidth: '4px',
                    borderLeftColor: isCurrent
                      ? '#D97706'
                      : isCompleted || isHolding
                        ? '#059669'
                        : stage.accentHex,
                  }}
                  className="flex flex-col gap-1 rounded-2xl border p-3 shadow-2xs transition-all"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      style={{
                        backgroundColor: isCompleted
                          ? '#059669'
                          : isCurrent
                            ? '#D97706'
                            : isHolding
                              ? '#047857'
                              : '#F5EFE2',
                        color:
                          isCompleted || isCurrent || isHolding ? '#FFFFFF' : '#44403C',
                      }}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
                    >
                      {iconKind === 'check' ? (
                        <Check
                          data-testid="agent-timeline-complete-check"
                          className="h-3.5 w-3.5"
                          aria-hidden
                        />
                      ) : iconKind === 'spinner' ? (
                        <AudioLoadingSpinner size={14} />
                      ) : (
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p
                        lang={lang}
                        style={{ color: '#1C1917' }}
                        className="truncate text-xs font-extrabold"
                      >
                        {stage.label[lang] ?? stage.label.en}
                      </p>
                      <p
                        lang={lang}
                        data-testid={`countdown-micro-${stage.number}`}
                        style={{ color: '#57534E' }}
                        className="line-clamp-1 text-[11px]"
                      >
                        {state?.microStatus || (stage.role[lang] ?? stage.role.en)}
                      </p>
                    </div>
                  </div>
                  <AgentProgressBar
                    progress={progress}
                    accentHex={
                      isCompleted ? '#059669' : isCurrent ? '#D97706' : stage.accentHex
                    }
                    active={isCurrent || isHolding}
                  />
                </div>
              );
            })}
      </div>
    </section>
  );
}
