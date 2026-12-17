import type { Lang } from './sources.ts';
import type { EvidenceStatus } from './research/evidenceStatus.ts';
import type { NamedReferenceStatus } from './research/namedReferenceStatus.ts';
import type { PartConclusion } from './research/partConclusions.ts';
import type { HighStakesKind, HighStakesUrgency } from './research/highStakes.ts';

export type { EvidenceStatus } from './research/evidenceStatus.ts';
export {
  deriveEvidenceStatus,
  evidenceStatusLabel,
  formatAgentEvidenceLabel,
  formatDossierEvidenceLabel,
} from './research/evidenceStatus.ts';
export type {
  NamedReferenceStatus,
  NamedReferenceStatusKind,
  OpenedSourceRecord,
} from './research/namedReferenceStatus.ts';
export { namedReferenceStatusLabel, validateNamedReferences } from './research/namedReferenceStatus.ts';
export type {
  OpenedEvidenceRecord,
  PartConclusion,
  PartConclusionStatus,
} from './research/partConclusions.ts';
export {
  bindPartEvidenceIds,
  emptyPartConclusions,
  normalizePartConclusions,
  outlineSeekerParts,
  partConclusionStatusLabel,
  partConclusionsComplete,
  partConclusionsHeading,
  qualifyPartConclusions,
} from './research/partConclusions.ts';
export type {
  HighStakesAssessment,
  HighStakesKind,
  HighStakesUrgency,
} from './research/highStakes.ts';
export { assessHighStakes, prependHighStakesGuidance } from './research/highStakes.ts';

/** Synthesis completion state — never invent a confidence % for incomplete work. */
export type SevenAgentSynthesisStatus =
  | 'sources_only'
  | 'live_synthesis'
  | 'authored'
  | 'unavailable';

/** Subtle dossier-header provenance badge labels (Report Origin). */
export type SevenAgentReportOrigin =
  | 'live_synthesis'
  | 'curated_benchmark'
  | 'cached_dossier'
  | 'sources_only'
  | 'unavailable';

export const SEVEN_AGENT_REPORT_ORIGIN_LABEL: Record<SevenAgentReportOrigin, string> = {
  live_synthesis: 'Live Synthesis',
  curated_benchmark: 'Curated Benchmark',
  cached_dossier: 'Cached Dossier',
  sources_only: 'Sources Only',
  unavailable: 'Unavailable',
};

/** Localized report-origin badges — never leave English when UI lang is ta/si. */
export function sevenAgentReportOriginLabel(
  origin: SevenAgentReportOrigin,
  lang: Lang = 'en',
): string {
  if (lang === 'ta') {
    const ta: Record<SevenAgentReportOrigin, string> = {
      live_synthesis: 'நேரலைத் தொகுப்பு',
      curated_benchmark: 'தேர்ந்தெடுக்கப்பட்ட அளவுகோல்',
      cached_dossier: 'சேமித்த கோப்பு',
      sources_only: 'மூலங்கள் மட்டும்',
      unavailable: 'கிடைக்கவில்லை',
    };
    return ta[origin];
  }
  if (lang === 'si') {
    const si: Record<SevenAgentReportOrigin, string> = {
      live_synthesis: 'සජීවී සංශ්ලේෂණය',
      curated_benchmark: 'තෝරාගත් මිණුම් දණ්ඩ',
      cached_dossier: 'හැඹිලි ලේඛනය',
      sources_only: 'මූලාශ්‍ර පමණි',
      unavailable: 'නොමැත',
    };
    return si[origin];
  }
  return SEVEN_AGENT_REPORT_ORIGIN_LABEL[origin];
}

/** Shared evidence row hydrated from `/api/research/jobs` so both endpoints cite the same set. */
export interface SevenAgentRetrievedPassage {
  id: string;
  locator: string;
  text: string;
  arabic?: string | null;
  provider?: string;
  publishedGrade?: string | null;
  readerRoute?: string | null;
  canonicalUrl?: string | null;
  /** Optional Sunnah.com dual-ref fields when linked_reader matched (additive). */
  sunnahCollection?: string | null;
  sunnahNumber?: string | null;
  arabicURN?: string | null;
  /** Collection / number / isnad when the opened record prints them. */
  collection?: string | null;
  number?: string | null;
  isnad?: string | null;
}

export interface SpecialistAgentFinding {
  agentNumber: number;
  agentId:
    | 'quran_tafsir'
    | 'hadith_sunnah'
    | 'isnad_rijal'
    | 'fiqh_consensus'
    | 'linguistic_maqasid'
    | 'modern_science'
    | 'executive_synthesis';
  title: string;
  personaName: string;
  roleBadge: string;
  verdictBadge: string;
  /**
   * Legacy percent string from older caches. Prefer `evidenceStatus`.
   * Never convert a legacy % into "verified".
   */
  confidenceScore: string;
  /** Evidence-status label (EN/TA/SI via evidenceStatusLabel). */
  evidenceStatus?: EvidenceStatus | null;
  /** Short executive headline shown above the detailed analysis. */
  executiveHeadline?: string;
  arabicQuote?: string;
  arabicReference?: string;
  summary: string;
  /**
   * Multi-paragraph scholarly analysis (context, classical commentary, rijal,
   * madhhab consensus, or scientific alignment). Preferred for card body + Listen.
   */
  detailedAnalysis?: string;
  keyPoints: string[];
  citations: string[];
  isScienceSpotlight?: boolean;
}

/** Agent 07 Islamic Bayan master discourse sections (woven from Agents 01–06). */
export interface IslamicBayanDiscourse {
  openingInvocation: string;
  quranicPropheticAnchor: string;
  fiqhHikmah: string;
  modernForesightNaseehah: string;
}

export interface ModernScienceForesight {
  headline: string;
  badge: string;
  summary: string;
  empiricalPillars: Array<{
    domain: string;
    finding: string;
    oneStepAheadNote: string;
  }>;
  methodologicalNote: string;
}

/** Documentary beat ids for 7-Agent studio mix (maps onto ComparativeStudioCue actId). */
export type SevenAgentBroadcastActId =
  | 'opening_scene'
  | 'tradition_seat'
  | 'islamic_seat'
  | 'common_seat'
  | 'closing';

export interface RoundtableTurn {
  /** Stable line id for studio-cue anchoring (`rt:0`, `rt:1`, …). Not spoken. */
  id?: string;
  speaker: string;
  role: string;
  voiceProfile: 'tariq' | 'yusuf' | 'noor';
  text: string;
  /** Thematic chapter for jump pills. Not spoken. */
  chapter?: string;
  /** Approximate start stamp (m:ss). Not spoken. */
  at?: string;
  /** Documentary act for atmosphere pill / cue placement. Not spoken. */
  actId?: SevenAgentBroadcastActId;
}

/** True when the agent is a sources_only / unavailable synthesis stub (not a real finding). */
export function isSynthesisUnavailablePlaceholder(
  agent: Pick<SpecialistAgentFinding, 'verdictBadge' | 'confidenceScore'>,
): boolean {
  const badge = (agent.verdictBadge ?? '').trim().toUpperCase();
  if (
    badge.includes('VERDICT UNAVAILABLE') ||
    badge.includes('LIVE SYNTHESIS UNAVAILABLE') ||
    // Localized stub badges (ta / si)
    /தீர்ப்பு\s*கிடைக்கவில்லை|நேரலை\s*தொகுப்பு\s*கிடைக்கவில்லை/u.test(agent.verdictBadge ?? '') ||
    /තීන්දුව\s*නොමැත|සජීවී\s*සංශ්ලේෂණය\s*නොමැත/u.test(agent.verdictBadge ?? '')
  ) {
    return true;
  }
  // Fallback stubs use an em-dash confidence; authored/live boards use numeric scores.
  if (
    (agent.confidenceScore ?? '').trim() === '—' &&
    (/SOURCES\s+FOUND/i.test(badge) ||
      /மூலங்கள்\s*கிடைத்தன/u.test(agent.verdictBadge ?? '') ||
      /මූලාශ්‍ර\s*හමුවිය/u.test(agent.verdictBadge ?? ''))
  ) {
    return true;
  }
  return false;
}

/** True when a specialist card has real findings (not an empty shell). */
export function specialistHasFindings(
  agent: Pick<
    SpecialistAgentFinding,
    | 'summary'
    | 'detailedAnalysis'
    | 'keyPoints'
    | 'arabicQuote'
    | 'citations'
    | 'verdictBadge'
    | 'confidenceScore'
  >,
): boolean {
  if (isSynthesisUnavailablePlaceholder(agent)) return false;
  const summary = agent.summary?.trim() ?? '';
  if (summary && !/^(?:—+|n\/?a|not applicable|no finding|none|unavailable)\.?$/i.test(summary)) {
    return true;
  }
  if (agent.detailedAnalysis?.trim()) return true;
  if ((agent.keyPoints ?? []).some(point => point.trim().length > 0)) return true;
  if (agent.arabicQuote?.trim()) return true;
  if ((agent.citations ?? []).some(cite => cite.trim().length > 0)) return true;
  return false;
}

/**
 * Collapse/omit empty specialists. Pure Qur'an dossiers omit empty Isnad/Rijal
 * when no Hadith specialist findings or hadith-shaped passages are present.
 */
export function visibleSpecialistAgents(
  agents: readonly SpecialistAgentFinding[],
  passages?: readonly SevenAgentRetrievedPassage[] | null,
): SpecialistAgentFinding[] {
  const withContent = agents.filter(specialistHasFindings);
  const hasHadithFinding = withContent.some(agent => agent.agentId === 'hadith_sunnah');
  const hasHadithPassage = (passages ?? []).some(passage =>
    /hadith|hadeeth|bukhari|muslim|tirmidh|abu\s*dawud|nasa.?i|ibn\s*majah|sunan|musnad|hadeethenc/i.test(
      `${passage.locator} ${passage.provider ?? ''} ${passage.collection ?? ''} ${passage.sunnahCollection ?? ''}`,
    ),
  );
  return withContent.filter(agent => {
    if (agent.agentId !== 'isnad_rijal') return true;
    return hasHadithFinding || hasHadithPassage;
  });
}

export interface HikmahProofPillar {
  id: 'scriptural' | 'historical' | 'rational' | 'modern';
  title: string;
  body: string;
}

/**
 * Convert raw model confidence once at the synthesis boundary.
 * Fractions ≤1 become percent points (0.98 → 98). Do not call again on the result —
 * a second pass would turn a legitimate 1.0% into 100%.
 */
export function normalizeConfidencePercent(
  score: number | null | undefined,
): number | null {
  if (score == null || !Number.isFinite(score)) return null;
  const value = score <= 1 ? score * 100 : score;
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 10) / 10;
}

/**
 * Format already-normalized percent points as `98.0%`.
 * Does not re-interpret values ≤1 as fractions.
 */
export function formatConfidencePercent(
  score: number | null | undefined,
): string | null {
  if (score == null || !Number.isFinite(score) || score < 0) return null;
  return `${(Math.round(score * 10) / 10).toFixed(1)}%`;
}

/** Format agent confidence strings that may arrive as fractions or bare numbers. */
export function formatAgentConfidenceLabel(raw: string | number | null | undefined): string {
  if (raw == null) return '—';
  const text = String(raw).trim();
  if (!text || text === '—') return '—';
  const hadPercentSign = /%/.test(text);
  const numeric = Number(text.replace(/%/g, '').trim());
  if (!Number.isFinite(numeric)) return text;
  // Bare fraction without % → normalize once; percent-point values (with % or >1) format as-is.
  const points =
    !hadPercentSign && numeric <= 1 ? normalizeConfidencePercent(numeric) : numeric;
  return formatConfidencePercent(points) ?? '—';
}

const PILLAR_TITLES: Record<
  Lang,
  Record<HikmahProofPillar['id'], string>
> = {
  en: {
    scriptural: 'Scriptural Anchor',
    historical: 'Asbab al-Nuzul / Historical Context',
    rational: 'Rational Coherence',
    modern: 'Modern-World Application',
  },
  ta: {
    scriptural: 'வேத ஆதார நங்கூரம்',
    historical: 'அஸ்பாப் அல்-நுஸூல் / வரலாற்றுப் பின்னணி',
    rational: 'பகுத்தறிவு ஒத்திசைவு',
    modern: 'நவீன உலகப் பயன்பாடு',
  },
  si: {
    scriptural: 'ශාස්ත්‍රීය ආධාරකය',
    historical: 'අස්බාබ් අල්-නුසූල් / ඓතිහාසික සන්දර්භය',
    rational: 'තාර්කික අනුකූලතාව',
    modern: 'නවීන ලෝක යෙදුම',
  },
};

export function pillarsOfProofHeading(lang: Lang = 'en'): string {
  if (lang === 'ta') return '✦ ஆதாரத் தூண்கள்';
  if (lang === 'si') return '✦ සාක්ෂි කුළුණු';
  return '✦ Pillars of Proof';
}

/** Derive Pillars of Proof from specialist findings — never invent when empty. */
export function hikmahProofPillars(
  agents: readonly SpecialistAgentFinding[],
  lang: Lang = 'en',
): HikmahProofPillar[] {
  const byId = (id: SpecialistAgentFinding['agentId']) =>
    agents.find(agent => agent.agentId === id && specialistHasFindings(agent));
  const titles = PILLAR_TITLES[lang] ?? PILLAR_TITLES.en;

  const scriptural =
    byId('quran_tafsir')?.summary ||
    byId('hadith_sunnah')?.summary ||
    byId('quran_tafsir')?.keyPoints?.[0] ||
    byId('hadith_sunnah')?.keyPoints?.[0];
  const historical =
    byId('isnad_rijal')?.summary ||
    byId('fiqh_consensus')?.summary ||
    byId('isnad_rijal')?.keyPoints?.[0] ||
    byId('fiqh_consensus')?.keyPoints?.[0];
  const rational =
    byId('linguistic_maqasid')?.summary || byId('linguistic_maqasid')?.keyPoints?.[0];
  const modern =
    byId('modern_science')?.summary || byId('modern_science')?.keyPoints?.[0];

  const pillars: HikmahProofPillar[] = [];
  if (scriptural) {
    pillars.push({ id: 'scriptural', title: titles.scriptural, body: scriptural });
  }
  if (historical) {
    pillars.push({
      id: 'historical',
      title: titles.historical,
      body: historical,
    });
  }
  if (rational) {
    pillars.push({ id: 'rational', title: titles.rational, body: rational });
  }
  if (modern) {
    pillars.push({ id: 'modern', title: titles.modern, body: modern });
  }
  return pillars;
}

/**
 * True 5-act documentary chapters:
 * 1 Cold Open Hook · 2 Host Welcome & Panel · 3 Scriptural Evidence & Cross-Examination
 * 4 Climax (Fiqh + 1 Step Ahead) · 5 Closing Takeaway / Du’a
 */
function guestChapterAnchors(
  turns: readonly RoundtableTurn[],
): Array<{ index: number; chapter: string }> {
  const anchors: Array<{ index: number; chapter: string }> = [];
  for (let index = 1; index < turns.length - 1; index++) {
    const speaker = turns[index].speaker ?? '';
    const role = turns[index].role ?? '';
    const blob = `${speaker} ${role}`;
    const scienceLane = /science|foresight|modern(?:[-\s]?world|[-\s]?science)?/i.test(blob);
    // Host welcome only — do not stamp guest lines that merely say "introduces".
    const welcomeLane =
      isRoundtableHostSpeaker(speaker)
      && /welcome|panel|introduction/i.test(
        `${turns[index].chapter ?? ''} ${turns[index].text ?? ''}`,
      );
    if (welcomeLane && index <= 2) {
      anchors.push({ index, chapter: 'Host Welcome & Panel' });
    } else if (/zainab/i.test(speaker) || /zainab/i.test(role)) {
      anchors.push({
        index,
        chapter: scienceLane ? 'Climax · Fiqh & Science' : 'Scriptural Evidence & Cross-Exam',
      });
    } else if (/tariq|layla|imran|hadith|seerah|qur|passage|takhrij|shawahid|matn|isnad/i.test(blob)) {
      anchors.push({ index, chapter: 'Scriptural Evidence & Cross-Exam' });
    } else if (/farhan|fiqh|consensus|jurisprud|yusuf|amina|kindi/i.test(blob) || scienceLane) {
      anchors.push({ index, chapter: 'Climax · Fiqh & Science' });
    }
  }
  return anchors;
}

/** True when the speaker is the studio host (Brother Feroz / Host / custom podcast host). */
export function isRoundtableHostSpeaker(speaker: string | undefined): boolean {
  const s = speaker ?? '';
  if (/feroz|\bhost\b|seeker|anchor/i.test(s)) return true;
  // Named specialists are never hosts — everything else (incl. custom podcast hosts) is.
  return !/tariq|layla|imran|zainab|yusuf|farhan|amina|kindi|qasimi|mansoor|rashed|azhari|hasani|mubarak|passage|distinction/i.test(
    s,
  );
}

/**
 * Resolve a thematic chapter for one turn.
 * Host probes (including custom podcast hosts) inherit the previous guest
 * section so jump pills land on the challenged beat, not the next specialist.
 */
export function chapterForRoundtableTurn(
  speaker: string | undefined,
  index: number,
  total: number,
  guestAnchors: ReadonlyArray<{ index: number; chapter: string }>,
): string {
  // Act 1 — Cold Open Hook
  if (index === 0) return 'Cold Open Hook';
  // Act 5 — Memorable Closing Takeaway / Du’a
  if (index === total - 1) return 'Closing Takeaway · Du’a';
  // Act 2 — Host Welcome & Panel Introduction (early host beat after cold open)
  if (index === 1 && isRoundtableHostSpeaker(speaker)) {
    return 'Host Welcome & Panel';
  }
  const before = [...guestAnchors].reverse().find(anchor => anchor.index < index);
  const atOrAfter = guestAnchors.find(anchor => anchor.index >= index);
  const isGuestAnchor = guestAnchors.some(anchor => anchor.index === index);
  // Non-guest beats (Feroz, Seeker, Brother Ahmed, …) inherit the prior section.
  if (!isGuestAnchor || isRoundtableHostSpeaker(speaker)) {
    return before?.chapter || atOrAfter?.chapter || 'Scriptural Evidence & Cross-Exam';
  }
  return atOrAfter?.chapter || before?.chapter || 'Scriptural Evidence & Cross-Exam';
}

/** Map thematic chapter → documentary act for cue / atmosphere placement. */
export function actIdForRoundtableChapter(
  chapter: string | undefined,
): SevenAgentBroadcastActId {
  const c = (chapter ?? '').toLowerCase();
  // Act 1
  if (/cold\s*open|hook/.test(c) && !/cross/.test(c)) return 'opening_scene';
  if (/^open/.test(c) && !/cross/.test(c)) return 'opening_scene';
  // Act 5
  if (/close|takeaway|du.?a|duaa/.test(c)) return 'closing';
  // Act 4 — Climax (Fiqh + 1 Step Ahead of Modern Science)
  if (/climax|modern|application|science|fiqh\s*&\s*science/.test(c)) return 'common_seat';
  // Act 2 — Host Welcome & Panel
  if (/welcome|panel|introduction/.test(c)) return 'tradition_seat';
  // Act 3 — Scriptural Evidence & Cross-Examination (default mid-episode)
  if (/scriptural|evidence|cross|jurisprud|hikmah|fiqh/.test(c)) return 'islamic_seat';
  return 'islamic_seat';
}

/** Stamp thematic chapters, line ids, and act ids. Not spoken. */
export function stampRoundtableChapters(
  turns: readonly RoundtableTurn[],
): RoundtableTurn[] {
  const anchors = guestChapterAnchors(turns);
  let cursor = 0;
  return turns.map((turn, index) => {
    const at = `${Math.floor(cursor / 60)}:${String(Math.floor(cursor % 60)).padStart(2, '0')}`;
    cursor += Math.max(12, turn.text.split(/\s+/).length * 0.45);
    let chapter = turn.chapter;
    if (!chapter) {
      chapter = chapterForRoundtableTurn(turn.speaker, index, turns.length, anchors);
    }
    return {
      ...turn,
      id: turn.id || `rt:${index}`,
      chapter,
      at: turn.at || at,
      actId: turn.actId || actIdForRoundtableChapter(chapter),
    };
  });
}

export interface SevenAgentResearchDossier {
  id: string;
  question: string;
  lang: Lang;
  verdictHeadline: string;
  verdictClassification: string;
  /**
   * Legacy percent points from older caches. Prefer `evidenceStatus`.
   * Null when live synthesis has not completed (sources_only / unavailable).
   * Never convert a legacy % into "verified".
   */
  confidenceScore: number | null;
  /** Evidence-status label replacing unsupported confidence %. */
  evidenceStatus?: EvidenceStatus | null;
  /** Named Qur’an/Hadith reference validation (invalid / ambiguous / unavailable / verified). */
  namedReferenceStatuses?: NamedReferenceStatus[];
  /** Traceable conclusions for every seeker sub-question. */
  partConclusions?: PartConclusion[];
  /** High-stakes first-response metadata when crisis / medication-fasting detected. */
  highStakes?: {
    kind: HighStakesKind;
    urgency: HighStakesUrgency;
  } | null;
  executiveSummary: string;
  /** Agent 07 Islamic Bayan master discourse (when synthesized). */
  islamicBayan?: IslamicBayanDiscourse;
  agents: SpecialistAgentFinding[];
  scienceForesight: ModernScienceForesight;
  roundtableTurns: RoundtableTurn[];
  roundtableScriptText: string;
  /**
   * Documentary studio cues (opening vocal/duff bed, chapter chimes, scene foley, outro).
   * Never concatenated into TTS script text — consumed by the studio-mix engine.
   */
  studioCues?: Array<{
    id: string;
    type: 'sfx' | 'music' | 'pause';
    prompt: string;
    durationSeconds: number;
    beforeLineId?: string | null;
    label?: string;
    actId?: string;
  }>;
  createdAt: string;
  /** Honest synthesis state for UI precedence and banners. */
  status: SevenAgentSynthesisStatus;
  /** Report Origin Badge in the dossier header. */
  reportOrigin: SevenAgentReportOrigin;
  /** Passages shared with a matching research job (when hydrated). */
  retrievedPassages?: SevenAgentRetrievedPassage[];
  /**
   * Short machine code when live synthesis failed / fell through to sources_only or unavailable.
   * Surfaced in the UI badge so operators see LLM_TIMEOUT / QUOTA_EXCEEDED / etc.
   */
  synthesisFailCode?: SynthesisFailCode | null;
  /** Optional one-line detail for Retry Synthesis UI (never spoken in TTS). */
  synthesisFailDetail?: string | null;
  /** Stage-1 vs Stage-7 wall-clock + fallback/timeout reason (Platform Audit). */
  pipelineTiming?: SevenAgentPipelineTiming | null;
}

/** Wall-clock of Islamic Deep Research: scholarly matrix (01–06) vs Stage-7 studio scripts. */
export interface SevenAgentPipelineTiming {
  totalMs: number;
  stage1Ms: number;
  stage7Ms: number;
  /** Human-readable timeout / JSON / fallback reason, or null when both cards were LLM-ok. */
  fallbackReason?: string | null;
  bayanSource?: 'llm' | 'fallback';
  roundtableSource?: 'llm' | 'fallback';
  /**
   * True only after Card A + Card B have settled (LLM, timeout, or dossier-text fallback).
   * Absent on legacy caches written only after full synthesis — treat those as settled.
   */
  stage7Complete?: boolean;
}

/** True when Agents 01–06 have scholarly findings — unlock the dossier before Stage-7 audio. */
export function scholarlyMatrixReady(
  dossier: Pick<SevenAgentResearchDossier, 'agents' | 'status'> | null | undefined,
): boolean {
  if (!dossier?.agents?.length) return false;
  if (dossier.status === 'sources_only' || dossier.status === 'unavailable') return false;
  const scholarly = dossier.agents.filter(agent => agent.agentNumber >= 1 && agent.agentNumber <= 6);
  return scholarly.filter(specialistHasFindings).length >= 6;
}

/**
 * Disk-cache / history / paid studio-mix may run only after Stage-7 scripts settle.
 * Missing pipelineTiming = pre-split-stage cache written at the end of synthesis.
 */
export function stage7StudioScriptsSettled(
  dossier: Pick<SevenAgentResearchDossier, 'pipelineTiming'> | null | undefined,
): boolean {
  const timing = dossier?.pipelineTiming;
  if (!timing) return true;
  return timing.stage7Complete === true;
}

/** Classified live-synthesis failure codes for desk UI badges. */
export type SynthesisFailCode =
  | 'LIVE_OFF'
  | 'MISSING_KEY'
  | 'LLM_TIMEOUT'
  | 'MODEL_NOT_FOUND'
  | 'JSON_PARSE_ERROR'
  | 'INCOMPLETE_PAYLOAD'
  | 'QUOTA_EXCEEDED'
  | 'PROVIDER_ERROR'
  | 'UNKNOWN';

/** True when all four Bayan sections meet the synthesis completeness threshold. */
export function islamicBayanSectionsComplete(
  bayan: IslamicBayanDiscourse | null | undefined,
): boolean {
  if (!bayan) return false;
  const parts = [
    bayan.openingInvocation,
    bayan.quranicPropheticAnchor,
    bayan.fiqhHikmah,
    bayan.modernForesightNaseehah,
  ];
  return parts.every(text => text.trim().length >= 24);
}

/** Flatten Bayan sections (or executive summary fallback) for Listen / TTS. */
export function bayanNarrationText(
  dossier: Pick<SevenAgentResearchDossier, 'verdictHeadline' | 'executiveSummary' | 'islamicBayan'>,
): string {
  const bayan = dossier.islamicBayan;
  // Only narrate structured Bayan when every section is complete — a single
  // nonempty opener must not suppress the executive-summary discourse.
  if (islamicBayanSectionsComplete(bayan)) {
    return [
      dossier.verdictHeadline,
      bayan!.openingInvocation,
      bayan!.quranicPropheticAnchor,
      bayan!.fiqhHikmah,
      bayan!.modernForesightNaseehah,
    ]
      .map(part => part.trim())
      .filter(Boolean)
      .join('\n\n');
  }
  return [dossier.verdictHeadline, dossier.executiveSummary].filter(Boolean).join('. ');
}

/** Preferred spoken/report body for a specialist card. */
export function agentReportBody(
  agent: Pick<SpecialistAgentFinding, 'summary' | 'detailedAnalysis' | 'keyPoints' | 'executiveHeadline'>,
): string {
  const analysis = agent.detailedAnalysis?.trim();
  if (analysis) return analysis;
  return agent.summary?.trim() ?? '';
}

/** The same report and quoted passage that appear in the selected agent card. */
export function agentSpokenReport(agent: SpecialistAgentFinding): string {
  const heading = agent.executiveHeadline || agent.verdictBadge || agent.title;
  const body = agentReportBody(agent);
  const quote = agent.arabicQuote?.trim();
  const hasQuote = quote && [heading, body, ...agent.keyPoints].some(text => text?.includes(quote));
  return [heading, body, hasQuote ? '' : quote, ...agent.keyPoints].filter(Boolean).join('\n\n');
}

/** True when the board must not replace completed research-job passages. */
export function isSourcesOnlyOrUnavailable(
  dossier: Pick<SevenAgentResearchDossier, 'status'> | null | undefined,
): boolean {
  return dossier?.status === 'sources_only' || dossier?.status === 'unavailable';
}

export function reportOriginLabel(
  origin: SevenAgentReportOrigin | null | undefined,
  lang: Lang = 'en',
): string {
  if (!origin) return sevenAgentReportOriginLabel('sources_only', lang);
  return sevenAgentReportOriginLabel(origin, lang);
}

/** Parse dossier generation time; invalid/missing timestamps sort as oldest. */
export function dossierCreatedAtMs(
  dossier: Pick<SevenAgentResearchDossier, 'createdAt'>,
): number {
  const raw = dossier?.createdAt;
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/** Newest generated dossiers first (`createdAt` descending). */
export function sortDossiersNewestFirst<T extends Pick<SevenAgentResearchDossier, 'createdAt'>>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => dossierCreatedAtMs(b) - dossierCreatedAtMs(a));
}

/**
 * Cap by save/insert (MRU) order. Do not sort by createdAt before capping —
 * sorted storage would put an older just-saved item last so the next save drops it.
 * Newest-generated ordering belongs on read/display only.
 */
export function capByInsertOrder<T>(items: readonly T[], limit: number): T[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return items.slice(0, safeLimit);
}

/** When merging duplicates by question, keep the more recently generated copy. */
export function preferNewerDossier(
  a: SevenAgentResearchDossier,
  b: SevenAgentResearchDossier,
): SevenAgentResearchDossier {
  return dossierCreatedAtMs(a) >= dossierCreatedAtMs(b) ? a : b;
}
