import type { Agent1Takhrij, Agent2Isnad, Agent3Rijal, Agent4ShawahidMatn, Agent5ScholarsVerdict, Agent6Synthesis, HistoricalVariationPoint } from '../../engine/types/hadith.ts';
import type { IconKey, ResearchSummary, StudioSections, SummaryId } from './types.ts';
import { SPEAKER_BY_SUMMARY } from './analysisAdapter.ts';

const META: Array<{ id: SummaryId; title: string; ar: string; icon: IconKey }> = [
  { id: 'takhrij', title: 'Takhrij', ar: 'التخريج', icon: 'book' },
  { id: 'isnad', title: 'Isnad', ar: 'الإسناد', icon: 'chain' },
  { id: 'rijal', title: 'Rijal', ar: 'الرجال', icon: 'scroll' },
  { id: 'shawahid', title: 'Shawahid', ar: 'الشواهد', icon: 'search' },
  { id: 'ilal', title: '‘Ilal', ar: 'العلل', icon: 'scan' },
  { id: 'variations', title: 'Matn variations', ar: 'اختلاف المتن', icon: 'compare' },
  { id: 'verdicts', title: 'Aqwal al-‘Ulama', ar: 'أقوال العلماء', icon: 'scale' },
  { id: 'executive', title: 'Executive report', ar: 'الحُكم', icon: 'report' },
];

function clampSpoken(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 1200);
}

function composeOne(id: SummaryId, sections: StudioSections): { text: string; sources: string[]; available: boolean } {
  switch (id) {
    case 'takhrij': {
      const t = sections.takhrij as Agent1Takhrij | undefined;
      const sources = (t?.sources ?? []).map(s => `${s.collection}${s.hadith_number ? ` ${s.hadith_number}` : ''}`);
      if (!t || sources.length === 0) {
        return { text: 'I found no usable takhrij routes in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Dr. Tariq. In this takhrij I traced the report across ${sources.length} collection route${sources.length === 1 ? '' : 's'}: ${sources.slice(0, 5).join('; ')}. ${t.variants_summary || 'The wording differences between these routes deserve careful comparison.'}`,
      );
      return { text, sources: sources.slice(0, 6), available: true };
    }
    case 'isnad': {
      const i = sections.isnad as Agent2Isnad | undefined;
      if (!i?.chain_links?.length) {
        return { text: 'I found no usable isnad chain in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Dr. Layla. The overall chain status is ${i.overall_chain_status || 'unspecified'}. There are ${i.chain_links.length} transmission links in the sequence. ${i.chain_links
          .slice(0, 3)
          .map(l => `${l.teacher} to ${l.student} is marked ${l.connection_status}`)
          .join('. ')}.`,
      );
      return { text, sources: i.narrator_sequence?.slice(0, 6) ?? [], available: true };
    }
    case 'rijal': {
      const r = sections.rijal as Agent3Rijal | undefined;
      if (!r?.narrators?.length) {
        return { text: 'I found no usable narrator biographies in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Shaykh Imran. I examined ${r.narrators.length} narrators. ${r.narrators
          .slice(0, 4)
          .map(n => `${n.narrator_name} is graded ${n.status}`)
          .join('; ')}.`,
      );
      return {
        text,
        sources: r.narrators.flatMap(n => n.citations ?? []).slice(0, 6),
        available: true,
      };
    }
    case 'shawahid': {
      const s = sections.shawahid as Agent4ShawahidMatn | undefined;
      const reports = s?.supporting_reports ?? [];
      if (!reports.length) {
        return { text: 'I found no usable shawahid reports in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Dr. Zainab. Supporting reports, that is shawahid, include: ${reports.slice(0, 4).join('; ')}.`,
      );
      return { text, sources: reports.slice(0, 6), available: true };
    }
    case 'ilal': {
      const s = (sections.ilal || sections.shawahid) as Agent4ShawahidMatn | undefined;
      const defects = [...(s?.hidden_defects_ilal ?? []), ...(s?.contradictions ?? [])];
      if (!defects.length) {
        return { text: 'I found no recorded hidden defects or contradictions in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Dr. Zainab on ‘ilal, that is hidden defects. ${defects.slice(0, 4).join(' ')}`,
      );
      return { text, sources: defects.slice(0, 4), available: true };
    }
    case 'variations': {
      const v = sections.variations as HistoricalVariationPoint[] | undefined;
      if (!v?.length) {
        return { text: 'I found no historical matn variation points in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Dr. Tariq on matn variations. ${v
          .slice(0, 4)
          .map(p => `${p.collection}${p.hadith_number ? ` ${p.hadith_number}` : ''} is marked ${p.status}`)
          .join('; ')}.`,
      );
      return { text, sources: v.map(p => p.collection).slice(0, 6), available: true };
    }
    case 'verdicts': {
      const v = sections.verdicts as Agent5ScholarsVerdict | undefined;
      if (!v?.gradings?.length) {
        return { text: 'I found no critic verdicts in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Shaykh Yusuf. The critics' verdicts include: ${v.gradings
          .slice(0, 5)
          .map(g => `${g.scholar} grades it ${g.grading}`)
          .join('; ')}.`,
      );
      return { text, sources: v.gradings.map(g => g.reference).filter(Boolean).slice(0, 6), available: true };
    }
    case 'executive': {
      const syn = sections.synthesis as Agent6Synthesis | undefined;
      const body =
        syn?.consensus_and_disagreements?.trim() ||
        sections.executiveReport.replace(/[#*_`]/g, ' ').split('\n').map(l => l.trim()).filter(Boolean)[0] ||
        '';
      if (!body && !syn?.final_status) {
        return { text: 'I found no executive synthesis in this analysis.', sources: [], available: false };
      }
      const text = clampSpoken(
        `I am Brother Feroz. The final status is ${syn?.final_status || 'unspecified'}. ${body}`,
      );
      return { text, sources: syn?.final_status ? [syn.final_status] : [], available: true };
    }
  }
}

/** Browser-composed fallback when server research_summaries is absent (§8.2). */
export function composeSummaries(sections: StudioSections): ResearchSummary[] {
  return META.map((m, idx) => {
    const built = composeOne(m.id, sections);
    return {
      id: m.id,
      n: idx + 1,
      title: m.title,
      ar: m.ar,
      icon: m.icon,
      speaker: SPEAKER_BY_SUMMARY[m.id],
      text: built.text,
      sources: built.sources,
      available: built.available,
      origin: 'composed' as const,
    };
  });
}

export function getSummaries(sections: StudioSections): ResearchSummary[] {
  if (sections.researchSummaries?.length) {
    return sections.researchSummaries.map((dto, idx) => {
      const meta = META.find(m => m.id === dto.id) ?? META[idx];
      return {
        id: dto.id,
        n: idx + 1,
        title: dto.title || meta.title,
        ar: dto.title_ar || meta.ar,
        icon: meta.icon,
        speaker: dto.speaker,
        text: dto.spoken_text,
        sources: dto.sources_cited,
        available: dto.available,
        origin: 'server' as const,
      };
    });
  }
  return composeSummaries(sections);
}
