/**
 * Confirmed DragonDawwaAnalysis field map (knowledge-faith/src/engine/types/hadith.ts):
 *
 * - agent_1_takhrij.sources, .variants_summary
 * - agent_2_isnad.chain_links, .overall_chain_status, .narrator_sequence
 * - agent_3_rijal.narrators[] (.narrator_name, .critic_verdicts, .status, …)
 * - agent_4_shawahid_matn.supporting_reports, .hidden_defects_ilal, .contradictions
 * - agent_5_scholars_verdict.gradings[]  ← NOT critic_verdicts (handoff typo)
 * - agent_6_synthesis.final_status, .purity_confidence_score, .consensus_and_disagreements,
 *   .executive_report_markdown, .podcast_script
 *   (+ optional research_summaries when §8.1 lands)
 * - historical_variations_trend  ← root of DragonDawwaAnalysis, not under agent_4
 *
 * UI must only read agent_* fields through toStudioSections().
 */
import type { DragonDawwaAnalysis } from '../../engine/types/hadith.ts';
import { parsePodcastScript } from './parsePodcastScript.ts';
import type {
  CastKey,
  ResearchSummaryDTO,
  ScriptLine,
  StudioSections,
  SummaryId,
} from './types.ts';

const SUMMARY_IDS: SummaryId[] = [
  'takhrij',
  'isnad',
  'rijal',
  'shawahid',
  'ilal',
  'variations',
  'verdicts',
  'executive',
];

const SPEAKER_BY_SUMMARY: Record<SummaryId, CastKey> = {
  takhrij: 'Dr. Tariq al-Mansoor',
  isnad: 'Dr. Layla al-Kasimi',
  rijal: 'Shaykh Imran al-Hasani',
  shawahid: 'Dr. Zainab al-Mubarak',
  ilal: 'Dr. Zainab al-Mubarak',
  variations: 'Dr. Tariq al-Mansoor',
  verdicts: 'Shaykh Yusuf al-Azhari',
  executive: 'Host',
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function normalizeSpeaker(raw: unknown): CastKey | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const n = s
    .replace(/\bSheikh\b/gi, 'Shaykh')
    .replace(/\bal-Qasimi\b/gi, 'al-Kasimi');
  const allowed: CastKey[] = [
    'Host',
    'Dr. Tariq al-Mansoor',
    'Dr. Layla al-Kasimi',
    'Shaykh Imran al-Hasani',
    'Dr. Zainab al-Mubarak',
    'Shaykh Yusuf al-Azhari',
    'Dr. Amina al-Kindi',
    'Shaykh Farhan al-Rashed',
    'Narrator',
  ];
  return (allowed.find(k => k.toLowerCase() === n.toLowerCase()) ?? null) as CastKey | null;
}

function normalizeResearchSummaries(raw: unknown): ResearchSummaryDTO[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const byId = new Map<SummaryId, ResearchSummaryDTO>();
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = String(entry.id ?? '') as SummaryId;
    if (!SUMMARY_IDS.includes(id)) continue;
    const speaker = normalizeSpeaker(entry.speaker) ?? SPEAKER_BY_SUMMARY[id];
    const spoken = String(entry.spoken_text ?? '')
      .replace(/\[.*?\]/g, ' ')
      .replace(/[#*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    byId.set(id, {
      id,
      title: String(entry.title ?? id),
      title_ar: String(entry.title_ar ?? ''),
      speaker,
      spoken_text: spoken,
      sources_cited: Array.isArray(entry.sources_cited)
        ? entry.sources_cited.map(String).filter(Boolean)
        : [],
      available: entry.available !== false && spoken.length > 0,
    });
  }
  if (byId.size === 0) return undefined;
  return SUMMARY_IDS.map(id => {
    const existing = byId.get(id);
    if (existing) return existing;
    return {
      id,
      title: id,
      title_ar: '',
      speaker: SPEAKER_BY_SUMMARY[id],
      spoken_text: 'This section was not found in the analysis.',
      sources_cited: [],
      available: false,
    };
  });
}

/** Map a DragonDawwa analysis into studio sections. Never throws on missing fields. */
export function toStudioSections(
  a: Partial<DragonDawwaAnalysis> | null | undefined,
): StudioSections {
  const analysis = a && typeof a === 'object' ? a : {};
  const synth = isRecord(analysis.agent_6_synthesis) ? analysis.agent_6_synthesis : undefined;
  const agent4 = isRecord(analysis.agent_4_shawahid_matn) ? analysis.agent_4_shawahid_matn : undefined;

  const podcastRaw =
    (synth && typeof synth.podcast_script === 'string' && synth.podcast_script) ||
    (typeof (analysis as { podcast_script?: string }).podcast_script === 'string'
      ? (analysis as { podcast_script?: string }).podcast_script
      : '') ||
    '';

  const executiveReport =
    (synth && typeof synth.executive_report_markdown === 'string' && synth.executive_report_markdown) ||
    '';

  const podcastScript: ScriptLine[] = parsePodcastScript(podcastRaw);

  return {
    takhrij: analysis.agent_1_takhrij,
    isnad: analysis.agent_2_isnad,
    rijal: analysis.agent_3_rijal,
    shawahid: agent4,
    ilal: agent4
      ? {
          hidden_defects_ilal: (agent4 as { hidden_defects_ilal?: unknown }).hidden_defects_ilal,
          contradictions: (agent4 as { contradictions?: unknown }).contradictions,
        }
      : undefined,
    variations: analysis.historical_variations_trend,
    verdicts: analysis.agent_5_scholars_verdict,
    synthesis: synth,
    podcastScript,
    executiveReport,
    researchSummaries: normalizeResearchSummaries(synth?.research_summaries),
    analysisId: typeof analysis.research_job_id === 'string' ? analysis.research_job_id : undefined,
  };
}

export { SUMMARY_IDS, SPEAKER_BY_SUMMARY };
