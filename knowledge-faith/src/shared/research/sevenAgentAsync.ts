/**
 * Progressive Islamic Deep Research (7-Agent) job stages for async polling.
 * Kept coarse so Railway HTTP edges never hold a long synthesis request open.
 */

import type { Lang } from '../sources.ts';

export type SevenAgentAsyncStage =
  | 'opening_quran_tafsir'
  | 'verifying_hadith_isnad'
  | 'classical_fiqh_kalam'
  | 'composing_spoken_bayan'
  | 'ready'
  | 'failed';

export const SEVEN_AGENT_ASYNC_STAGES: readonly SevenAgentAsyncStage[] = [
  'opening_quran_tafsir',
  'verifying_hadith_isnad',
  'classical_fiqh_kalam',
  'composing_spoken_bayan',
  'ready',
] as const;

export const SEVEN_AGENT_ASYNC_TERMINAL = new Set<SevenAgentAsyncStage>(['ready', 'failed']);

/** Soft client poll cadence — Comparative uses 1s; Islamic Deep Research uses 2s. */
export const SEVEN_AGENT_ASYNC_POLL_MS = 2_000;

/** Backend synthesis budget for multi-verse ta/si queries (avoids Railway edge cutoffs via async poll). */
export const SEVEN_AGENT_SYNTHESIS_BUDGET_MS = 120_000;

/** Client soft wait: budget + buffer for post-synthesis localize / hydrate. */
export const SEVEN_AGENT_ASYNC_MAX_POLLS = 90; // 90 × 2s ≈ 3 minutes

export type SevenAgentAsyncStageCopy = {
  label: Record<Lang, string>;
  detail: Record<Lang, string>;
};

/** Product-facing stage copy for the live elapsed timer / countdown card. */
export const SEVEN_AGENT_ASYNC_STAGE_COPY: Record<
  Exclude<SevenAgentAsyncStage, 'failed'>,
  SevenAgentAsyncStageCopy
> = {
  opening_quran_tafsir: {
    label: {
      en: 'Opening Qur’an & Tafsir',
      ta: 'குர்ஆன் & தஃப்ஸீர் திறப்பு',
      si: 'අල්-කුර්ආන් සහ තෆ්සීර් විවෘත කිරීම',
    },
    detail: {
      en: 'Reading primary verses and classical commentary',
      ta: 'திருவசனங்கள் & பாரம்பரிய விரிவுரை',
      si: 'මූලික වැකි සහ සම්ප්‍රදායික විවරණ',
    },
  },
  verifying_hadith_isnad: {
    label: {
      en: 'Verifying Hadith & Isnad',
      ta: 'ஹதீஸ் & இஸ்னாத் சரிபார்ப்பு',
      si: 'හදීස් සහ ඉස්නාද් සත්‍යාපනය',
    },
    detail: {
      en: 'Checking narrations, chains, and published grades',
      ta: 'அறிவிப்புகள், தொடர் & தரங்கள்',
      si: 'වාර්තා, දාම සහ ශ්‍රේණි පරීක්ෂාව',
    },
  },
  classical_fiqh_kalam: {
    label: {
      en: 'Classical Fiqh & Kalam',
      ta: 'பாரம்பரிய ஃபிக்ஹ் & கலாம்',
      si: 'සම්ප්‍රදායික ෆික්හ් සහ කලාම්',
    },
    detail: {
      en: 'Weighing school positions and theological bounds',
      ta: 'மத்ஹப்கள் & இறையியல் எல்லைகள்',
      si: 'ගුරුකුල ස්ථාවර සහ දේවධර්ම සීමා',
    },
  },
  composing_spoken_bayan: {
    label: {
      en: 'Agent 07 Composing Spoken Bayan',
      ta: 'முகவர் 07 பேச்சு பயான் இயற்றுகிறது',
      si: 'නියෝජිත 07 කථන බයාන් සම්පාදනය',
    },
    detail: {
      en: 'Synthesizing the executive verdict and roundtable script',
      ta: 'இறுதித் தீர்ப்பு & வட்டமேசை உரை',
      si: 'විධායක තීන්දුව සහ වටමේස පිටපත',
    },
  },
  ready: {
    label: {
      en: 'Ready',
      ta: 'தயார்',
      si: 'සූදානම්',
    },
    detail: {
      en: '7-Agent Bayan & Roundtable Studio are ready',
      ta: '7-முகவர் பயான் & வட்டமேசை தயார்',
      si: 'නියෝජිත 7 බයාන් සහ වටමේස ස්ටූඩියෝ සූදානම්',
    },
  },
};

export function sevenAgentAsyncStageIndex(stage: SevenAgentAsyncStage | null | undefined): number {
  if (!stage || stage === 'failed') return 0;
  const idx = SEVEN_AGENT_ASYNC_STAGES.indexOf(stage);
  return idx >= 0 ? idx : 0;
}
