/**
 * Fetch Dorar + Turath + PubMed primary evidence for the 7-agent Knowledge Hub packet.
 * Never calls usul.ai. Failures degrade to empty lines (synthesis continues).
 */

import { detectFabricatedCitationWarnings, formatDorarEvidenceLines, searchDorarHadith } from './dorarClient.ts';
import { formatTurathEvidenceLines, searchTurath } from './turathClient.ts';
import { formatPubMedEvidenceLines, searchPubMed } from './pubmedClient.ts';

export interface PrimaryEvidencePacket {
  lines: string[];
  dorarOk: boolean;
  turathOk: boolean;
  pubmedOk: boolean;
  fabricatedCitationWarnings: string[];
}

/** Build English-biased science query from seeker ask (keeps Arabic/TA/SI terms). */
export function pubmedQueryFromQuestion(question: string): string {
  const q = question.replace(/\s+/g, ' ').trim();
  const biomed = '(physiology OR metabolism OR neuroscience OR psychology)';
  // Strip Arabic / Tamil / Sinhala runs so PubMed is not ANDing non-indexed scripts.
  const latin = q
    .replace(/[\u0600-\u06FF]+/g, ' ')
    .replace(/[\u0B80-\u0BFF]+/g, ' ')
    .replace(/[\u0D80-\u0DFF]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s\-']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const topic = (latin || 'health').slice(0, 120);
  // Phrase-quote multi-word topics so words are not each required as AND terms.
  const phrase = /\s/.test(topic) ? `"${topic}"` : topic;
  return `${phrase} AND ${biomed}`.slice(0, 300);
}

export async function collectPrimarySourceEvidence(
  question: string,
  signal?: AbortSignal,
): Promise<PrimaryEvidencePacket> {
  const fabricatedCitationWarnings = detectFabricatedCitationWarnings(question);
  const lines: string[] = [
    'PRIMARY CONNECTORS (Dorar Hadith · Turath classical Fiqh · PubMed empirical) — cite only what opens below; flag fabricated/weak before answering:',
  ];
  for (const warn of fabricatedCitationWarnings) {
    lines.push(`SEEKER CITATION FLAG (check before answering): ${warn}`);
  }

  const [dorar, turath, pubmed] = await Promise.all([
    searchDorarHadith(question, signal).catch(err => ({
      ok: false as const,
      query: question,
      hits: [],
      detail: err instanceof Error ? err.message : 'Dorar error',
      liveCallMade: false,
      fabricatedCitationWarnings,
    })),
    searchTurath(question, signal).catch(err => ({
      ok: false as const,
      query: question,
      passages: [],
      detail: err instanceof Error ? err.message : 'Turath error',
      liveCallMade: false,
      cache: 'miss' as const,
    })),
    searchPubMed(pubmedQueryFromQuestion(question), signal).catch(err => ({
      ok: false as const,
      query: question,
      articles: [],
      detail: err instanceof Error ? err.message : 'PubMed error',
      liveCallMade: false,
    })),
  ]);

  const dorarLines = formatDorarEvidenceLines(dorar);
  const turathLines = formatTurathEvidenceLines(turath);
  const pubmedLines = formatPubMedEvidenceLines(pubmed);

  if (dorarLines.length) {
    lines.push('— Agent 02/03 Dorar.net —');
    lines.push(...dorarLines);
  }
  if (turathLines.length) {
    lines.push('— Agent 04 Turath.io (classical 4-madhhab Arabic) —');
    lines.push(...turathLines);
  }
  if (pubmedLines.length) {
    lines.push('— Agent 06 PubMed (PMID / journal / year / mechanism) —');
    lines.push(...pubmedLines);
  }

  return {
    lines: lines.length > 1 ? lines : [],
    dorarOk: dorar.ok && dorar.hits.length > 0,
    turathOk: turath.ok && turath.passages.length > 0,
    pubmedOk: pubmed.ok && pubmed.articles.length > 0,
    fabricatedCitationWarnings: [
      ...fabricatedCitationWarnings,
      ...(('fabricatedCitationWarnings' in dorar && Array.isArray(dorar.fabricatedCitationWarnings))
        ? dorar.fabricatedCitationWarnings
        : []),
    ].filter((v, i, a) => a.indexOf(v) === i),
  };
}
