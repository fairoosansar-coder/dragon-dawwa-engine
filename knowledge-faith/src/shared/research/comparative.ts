/**
 * Opt-in Multi-Faith Comparative Research types.
 * Additive to the Islamic-only research contract — legacy jobs omit these fields.
 */

import { sha256Hex } from './revision.ts';

export type ResearchMode = 'islamic' | 'comparative';

export type FaithTradition = 'islam' | 'christianity' | 'hinduism' | 'buddhism';

export type IslamicDomainId = 'hadith' | 'quran' | 'fiqh' | 'seerah' | 'knowledge';

export type ComparativeRoleId =
  | 'planner'
  | 'islamic_researcher'
  | 'christian_researcher'
  | 'hindu_researcher'
  | 'buddhist_researcher'
  | 'comparative_editor'
  | 'independent_verifier';

export type ComparativeRoleRunStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'not_needed'
  | 'skipped';

export type ScriptCheckOutcome = 'pass' | 'fail' | 'abstain' | 'timeout' | 'stale' | 'not_run';

export type PipelineStageStatus = 'idle' | 'running' | 'done' | 'failed' | 'not_recorded';

/** Progressive comparative job stages persisted for UI polling. */
export type ComparativeAsyncStage =
  | 'planning'
  | 'retrieving_sources'
  | 'synthesizing_dossier'
  | 'verifying_script'
  | 'ready'
  | 'failed';

export const COMPARATIVE_ASYNC_STAGES: readonly ComparativeAsyncStage[] = [
  'planning',
  'retrieving_sources',
  'synthesizing_dossier',
  'verifying_script',
  'ready',
] as const;

export interface ComparativeRoleStatus {
  id: ComparativeRoleId;
  label: string;
  status: ComparativeRoleRunStatus;
  applicable: boolean;
  detail: string;
  completedAt: string | null;
}

/** Tradition-by-tradition scholarly dossier block (Role 6). */
export interface ComparativeDossierSection {
  tradition: FaithTradition | 'comparative';
  title: string;
  fullQuotes: string[];
  linguisticNotes: string;
  theologicalDistinctions: string;
  evidenceIds: string[];
}

/** Executive Comparative Verdict & Structured Dossier. */
export interface ComparativeScholarlyDossier {
  executiveVerdict: string;
  sections: ComparativeDossierSection[];
  islamicSynthesis: string;
  markdown: string;
}

/** Spoken roundtable turn with grounding ids for Role 7 + studio TTS. */
export interface ComparativeSpokenLine {
  id: string;
  speaker: string;
  text: string;
  claimIds: string[];
  /** Opened primary-record ids for every material claim/quote turn. */
  evidenceIds: string[];
  /** Optional 5-act documentary beat for studio mix / UI. */
  actId?: ComparativeBroadcastActId;
}

/** Studio cues travel beside spoken lines — never concatenated into TTS script text. */
export interface ComparativeStudioBundle {
  spokenLines: ComparativeSpokenLine[];
  studioCues: ComparativeStudioCue[];
}

/** Second Descent 5-act documentary architecture for Comparative Studio. */
export type ComparativeBroadcastActId =
  | 'opening_scene'
  | 'tradition_seat'
  | 'islamic_seat'
  | 'common_seat'
  | 'closing';

/** UI / mixer cue marker kinds for Astrolabe Mandala + Silk Ribbon pulses. */
export type StudioCueMarkerKind = 'hook' | 'arabic_recitation' | 'climax' | 'dua';

export interface StudioCueMarker {
  id: StudioCueMarkerKind;
  offsetSec: number;
  durationSec: number;
  label: string;
}

/** Non-speech studio cue — never fed to TTS as spoken text. */
export interface ComparativeStudioCue {
  id: string;
  type: 'sfx' | 'music' | 'pause';
  prompt: string;
  durationSeconds: number;
  /** Short human label for the Live Studio atmosphere banner. */
  label?: string;
  /** Act this cue belongs to (opening/closing ambient, scene foley, etc.). */
  actId?: ComparativeBroadcastActId;
  /** Insert before this spoken line id when mixing (optional). */
  beforeLineId?: string | null;
  /** Optional goosebump marker this cue represents (hook / climax / …). */
  markerKind?: StudioCueMarkerKind;
}

export interface SourceRightsMeta {
  source: string;
  conditions: string;
  generatedWork: boolean;
  checkedOn: string;
  attributionRequired: boolean;
  fullTextStorageAllowed: boolean;
  /** True when spoken/TTS reuse of the opened excerpt is allowed (with attribution). */
  narrationReuseAllowed: boolean;
  canonicalUrl: string | null;
  /** SPDX-style license id when known (e.g. CC0-1.0 for Bilara ms/sujato). */
  license?: string | null;
}

export type SourceClass =
  | 'scripture'
  | 'translation'
  | 'commentary'
  | 'doctrine'
  | 'scholarship'
  | 'transliteration';

export interface ComparativeEvidenceRecord {
  id: string;
  tradition: FaithTradition;
  school: string | null;
  work: string;
  locator: string;
  edition: string | null;
  translatorOrAuthor: string | null;
  language: string;
  sourceClass: SourceClass;
  canonicalUrl: string | null;
  retrievedAt: string;
  revisionOrDigest: string | null;
  permittedExcerpt: string;
  context: string | null;
  rights: SourceRightsMeta;
  /** Original-language text when the adapter opened it (e.g. Arabic, Pāli). */
  originalText: string | null;
  /** Published translation — never model memory. */
  translationText: string | null;
}

export interface MaterialClaimLink {
  claimId: string;
  claimText: string;
  tradition: FaithTradition | 'comparative';
  evidenceIds: string[];
  spokenLineIds: string[];
  support: 'supported' | 'unsupported' | 'insufficient' | 'abstain';
  note: string;
}

export interface ScriptCheckBinding {
  runId: string;
  reportRevision: string;
  language: string;
  scriptDigest: string;
  evidenceRevision: string;
  checkedAt: string;
  outcome: ScriptCheckOutcome;
  repairedOnce: boolean;
  detail: string;
  failedClaims: string[];
}

export interface ComparativeJobMeta {
  researchMode: ResearchMode;
  traditions: FaithTradition[];
  islamicDomain: IslamicDomainId | null;
  roles: ComparativeRoleStatus[];
  completedRoleCount: number;
  applicableRoleCount: number;
  /** Live progressive stage for board polling (planning → … → ready). */
  asyncStage: ComparativeAsyncStage;
  researchStatus: PipelineStageStatus;
  scriptCheckStatus: PipelineStageStatus;
  scriptCheck: ScriptCheckBinding | null;
  audioStatus: PipelineStageStatus;
  humanReviewStatus: PipelineStageStatus | 'not_recorded';
  personalPlaybackUnlocked: boolean;
  publicShareBlocked: boolean;
  ownerScope: string | null;
}

export const COMPARATIVE_ROLE_LABELS: Record<ComparativeRoleId, string> = {
  planner: 'Planner & Scope Auditor',
  islamic_researcher: 'Islamic Researcher (Qur\'an, Hadith, Tafsir & Usul)',
  christian_researcher: 'Christian Researcher (Bible & Denominational Doctrine)',
  hindu_researcher: 'Hindu Researcher (Primary Texts & Commentaries)',
  buddhist_researcher: 'Buddhist Researcher (Pāli Canon & Theravāda Scholarship)',
  comparative_editor: 'Comparative Editor & Podcast Writer',
  independent_verifier: 'Independent Automated Verifier',
};

export const COMPARATIVE_ROLE_ORDER: readonly ComparativeRoleId[] = [
  'planner',
  'islamic_researcher',
  'christian_researcher',
  'hindu_researcher',
  'buddhist_researcher',
  'comparative_editor',
  'independent_verifier',
] as const;

/** Trilingual countdown / matrix chrome for comparative roles 01–07. */
export const COMPARATIVE_ROLE_STAGES: ReadonlyArray<{
  id: ComparativeRoleId;
  number: number;
  label: Record<'en' | 'ta' | 'si', string>;
  role: Record<'en' | 'ta' | 'si', string>;
  tradition: FaithTradition | null;
}> = [
  {
    id: 'planner',
    number: 1,
    tradition: null,
    label: {
      en: '01 · Planner & Scope Auditor',
      ta: '01 · திட்டமிடுபவர் & நோக்கத் தணிக்கையாளர்',
      si: '01 · සැලසුම්කරු සහ විෂයපථ පරීක්ෂක',
    },
    role: {
      en: 'Scopes the question, premises & evidence needed',
      ta: 'கேள்வி, முன்வைப்புகள் & தேவையான ஆதாரங்கள்',
      si: 'ප්‍රශ්නය, පදනම් සහ අවශ්‍ය සාක්ෂි නිර්ණය',
    },
  },
  {
    id: 'islamic_researcher',
    number: 2,
    tradition: 'islam',
    label: {
      en: '02 · Islamic Researcher (Qur’an, Hadith, Tafsir & Usul)',
      ta: '02 · இஸ்லாமிய ஆய்வாளர் (குர்ஆன், ஹதீஸ், தஃப்ஸீர் & உசூல்)',
      si: '02 · ඉස්ලාමීය පර්යේෂක (කුර්ආන්, හදීස්, තෆ්සීර් සහ උසූල්)',
    },
    role: {
      en: 'Qur’an, Hadith, tafsir & usul retrieval',
      ta: 'குர்ஆன், ஹதீஸ், தஃப்ஸீர் & உசூல்',
      si: 'කුර්ආන්, හදීස්, තෆ්සීර් සහ උසූල්',
    },
  },
  {
    id: 'christian_researcher',
    number: 3,
    tradition: 'christianity',
    label: {
      en: '03 · Christian Researcher (Bible & Denominational Doctrine)',
      ta: '03 · கிறிஸ்தவ ஆய்வாளர் (வேதாகமம் & மரபுக் கோட்பாடு)',
      si: '03 · ක්‍රිස්තියානි පර්යේෂක (බයිබලය සහ නිකාය මතවාදය)',
    },
    role: {
      en: 'Bible passages & denominational doctrine',
      ta: 'வேதாகம வசனங்கள் & மரபுக் கோட்பாடு',
      si: 'බයිබල් පාඨ සහ නිකාය මතවාදය',
    },
  },
  {
    id: 'hindu_researcher',
    number: 4,
    tradition: 'hinduism',
    label: {
      en: '04 · Hindu Researcher (Primary Texts & Commentaries)',
      ta: '04 · இந்து ஆய்வாளர் (மூல நூல்கள் & உரைகள்)',
      si: '04 · හින්දු පර්යේෂක (මූලික පාඨ සහ විවරණ)',
    },
    role: {
      en: 'Primary texts & commentaries',
      ta: 'மூல நூல்கள் & உரைகள்',
      si: 'මූලික පාඨ සහ විවරණ',
    },
  },
  {
    id: 'buddhist_researcher',
    number: 5,
    tradition: 'buddhism',
    label: {
      en: '05 · Buddhist Researcher (Pāli Canon & Theravāda Scholarship)',
      ta: '05 · பௌத்த ஆய்வாளர் (பாளி நியமம் & தேரவாத ஆய்வு)',
      si: '05 · බෞද්ධ පර්යේෂක (පාලි නියමය සහ ථේරවාද ශාස්ත්‍රය)',
    },
    role: {
      en: 'Pāli Canon & Theravāda scholarship',
      ta: 'பாளி நியமம் & தேரவாத ஆய்வு',
      si: 'පාලි නියමය සහ ථේරවාද ශාස්ත්‍රය',
    },
  },
  {
    id: 'comparative_editor',
    number: 6,
    tradition: null,
    label: {
      en: '06 · Comparative Editor & Podcast Writer',
      ta: '06 · ஒப்பீட்டு தொகுப்பாளர் & பாட்காஸ்ட் எழுத்தாளர்',
      si: '06 · සංසන්දනාත්මක සංස්කාරක සහ පොඩ්කාස්ට් ලේඛක',
    },
    role: {
      en: 'Sourced answer, spoken dialogue & show notes',
      ta: 'ஆதாரப் பதில், உரையாடல் & நிகழ்ச்சி குறிப்புகள்',
      si: 'මූලාශ්‍රගත පිළිතුර, සංවාදය සහ සටහන්',
    },
  },
  {
    id: 'independent_verifier',
    number: 7,
    tradition: null,
    label: {
      en: '07 · Independent Automated Verifier',
      ta: '07 · சுயாதீன தானியங்கி சரிபார்ப்பாளர்',
      si: '07 · ස්වාධීන ස්වයංක්‍රීය සත්‍යාපකය',
    },
    role: {
      en: 'Script-bound check against opened source records',
      ta: 'திறந்த மூலப் பதிவுகளுடன் எழுத்துரு சரிபார்ப்பு',
      si: 'විවෘත මූලාශ්‍ර වාර්තා සමඟ අත්පිටපත් පරීක්ෂාව',
    },
  },
];

/** Tradition-linked researcher roles are not needed when that tradition is deselected. */
export function comparativeRoleApplicable(
  roleId: ComparativeRoleId,
  traditions: readonly FaithTradition[],
): boolean {
  const stage = COMPARATIVE_ROLE_STAGES.find(item => item.id === roleId);
  if (!stage?.tradition) return true;
  return traditions.includes(stage.tradition);
}

export const TRADITION_LABELS: Record<FaithTradition, string> = {
  islam: 'Islam',
  christianity: 'Christianity',
  hinduism: 'Hinduism',
  buddhism: 'Buddhism',
};

/** Per-tradition excerpt length used when grounding the central comparative claim. */
export const CENTRAL_CLAIM_FRAGMENT_CHARS = 72;
/** Max central claimText length — must fit CENTRAL_CLAIM_FRAGMENT_CHARS × up to 4 traditions. */
export const CENTRAL_CLAIM_MAX_CHARS = 400;

/**
 * Exact raw chunk written into central claimText for one opened passage.
 * Slice the raw excerpt first; callers that normalize must normalize this same chunk
 * (never normalize-then-slice the full excerpt — prefixes diverge on punctuation/diacritics).
 * Locator is shortened (drop “· segment …” tails) so four traditions fit in CENTRAL_CLAIM_MAX_CHARS.
 */
export function centralClaimPassageChunk(locator: string, permittedExcerpt: string): string {
  const shortLocator = locator.split(/\s*·\s*/)[0]!.trim().slice(0, 48);
  const excerptChunk = permittedExcerpt.slice(0, CENTRAL_CLAIM_FRAGMENT_CHARS);
  return `${shortLocator} ${excerptChunk}`.trim();
}

/** Join passage chunks without cutting mid-chunk; returns only the chunks that fit. */
export function fitCentralClaimChunks(chunks: readonly string[], maxChars = CENTRAL_CLAIM_MAX_CHARS): string[] {
  const fitted: string[] = [];
  for (const chunk of chunks) {
    if (!chunk) continue;
    const next = fitted.length ? `${fitted.join(' · ')} · ${chunk}` : chunk;
    if (next.length > maxChars) break;
    fitted.push(chunk);
  }
  return fitted;
}

/** Feature flag — off by default; reversible without schema loss. */
export function comparativeResearchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.DD_COMPARATIVE_RESEARCH ?? env.COMPARATIVE_RESEARCH_ENABLED ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export function suggestTraditionsFromQuestion(question: string): FaithTradition[] {
  const text = question.replace(/\s+/g, ' ').trim();
  const selected: FaithTradition[] = ['islam'];
  if (/\b(?:bible|biblical|christian|christianity|gospel|jesus|christ|church|trinity|new testament|old testament|paul|micah|matthew|mark|luke|john|romans|psalm|isaiah|genesis|exodus)\b|வேதாகம|கிறிஸ்து|බයිබල්|ක්‍රිස්තු/i.test(text)) {
    selected.push('christianity');
  }
  if (/\b(?:hindu|hinduism|veda|vedanta|gita|bhagavad|upanishad|brahman|krishna|shiva|vishnu)\b|இந்து|கிதா|வேத|හින්දු|ගීතා/i.test(text)) {
    selected.push('hinduism');
  }
  if (
    /\b(?:buddhism|buddhist|buddhists|buddha|theravada|theravāda|theravadin|mahayana|sutta|sutra|dhammapada|dhamma|dharma|pali|pāli|nirvana|nirvāṇa|compassion|karuna|mett[aā])\b|பௌத்த|தர்ம|தம்மபத|ධම්මපද|බුද්ධ|ධර්ම|මෙත්තා/i.test(
      text,
    )
  ) {
    selected.push('buddhism');
  }
  return [...new Set(selected)];
}

export function scriptDigest(scriptText: string): string {
  return sha256Hex(scriptText.replace(/\s+/g, ' ').trim());
}

export function evidenceRevisionDigest(records: readonly ComparativeEvidenceRecord[]): string {
  const payload = records
    .map(r => `${r.id}|${r.revisionOrDigest ?? ''}|${r.permittedExcerpt.slice(0, 120)}`)
    .sort()
    .join('\n');
  return sha256Hex(payload);
}

export function emptyComparativeMeta(input: {
  researchMode?: ResearchMode;
  traditions?: FaithTradition[];
  islamicDomain?: IslamicDomainId | null;
  ownerScope?: string | null;
}): ComparativeJobMeta {
  const mode = input.researchMode ?? 'islamic';
  const traditions: FaithTradition[] =
    mode === 'comparative' ? (input.traditions?.length ? [...input.traditions] : ['islam']) : ['islam'];
  return {
    researchMode: mode,
    traditions,
    islamicDomain: input.islamicDomain ?? null,
    roles: [],
    completedRoleCount: 0,
    applicableRoleCount: 0,
    asyncStage: 'planning',
    researchStatus: 'idle',
    scriptCheckStatus: 'idle',
    scriptCheck: null,
    audioStatus: 'idle',
    humanReviewStatus: 'not_recorded',
    personalPlaybackUnlocked: false,
    publicShareBlocked: true,
    ownerScope: input.ownerScope ?? null,
  };
}

/**
 * Never cut a primary-source quote mid-word or mid-sentence for dossiers / roundtable speech.
 * Prefer the full excerpt; if a soft cap is required, end on sentence or whitespace boundaries only.
 */
export function quoteWithoutMidSentenceTruncate(text: string, softMax = 0): string {
  const cleaned = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (!softMax || cleaned.length <= softMax) return cleaned;
  const window = cleaned.slice(0, softMax + 1);
  const sentenceEnd = Math.max(
    window.lastIndexOf('. '),
    window.lastIndexOf('! '),
    window.lastIndexOf('? '),
    window.lastIndexOf('۔'),
    window.lastIndexOf('؟'),
  );
  if (sentenceEnd >= Math.floor(softMax * 0.4)) {
    return cleaned.slice(0, sentenceEnd + 1).trim();
  }
  const breakAt = Math.max(window.lastIndexOf(' '), window.lastIndexOf('\u00a0'));
  if (breakAt >= Math.floor(softMax * 0.5)) {
    return cleaned.slice(0, breakAt).trim();
  }
  // Soft max would cut mid-word — keep the full quote instead of corrupting scripture.
  return cleaned;
}
