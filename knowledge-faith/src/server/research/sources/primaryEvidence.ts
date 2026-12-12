/**
 * Fetch Dorar + Turath + PubMed primary evidence for the 7-agent Knowledge Hub packet.
 * Never calls usul.ai. Failures degrade to empty lines (synthesis continues).
 */

import {
  fiqhAnchorSearchQueries,
  formatFiqhAnchorEvidenceLines,
  matchFiqhCanonicalAnchors,
} from '../../../shared/research/fiqhCanonicalAnchors.ts';
import { detectFabricatedCitationWarnings, formatDorarEvidenceLines, searchDorarHadith } from './dorarClient.ts';
import { formatTurathEvidenceLines, searchTurath } from './turathClient.ts';
import { formatPubMedEvidenceLines, searchPubMed } from './pubmedClient.ts';

export interface PrimaryEvidencePacket {
  lines: string[];
  dorarOk: boolean;
  turathOk: boolean;
  pubmedOk: boolean;
  fabricatedCitationWarnings: string[];
  fiqhAnchorsInjected?: boolean;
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
  const fiqhMatch = matchFiqhCanonicalAnchors(question);
  const dorarQuery =
    fiqhMatch
      ? fiqhAnchorSearchQueries(fiqhMatch, 4)[0] ?? question
      : question;
  const turathQuery =
    fiqhMatch
      ? (fiqhMatch.arabicRoots[0] ?? fiqhAnchorSearchQueries(fiqhMatch, 3)[0] ?? question)
      : question;
  const lines: string[] = [
    'PRIMARY CONNECTORS (Dorar Hadith · Turath classical Fiqh · PubMed empirical) — cite only what opens below; flag fabricated/weak before answering:',
  ];
  for (const warn of fabricatedCitationWarnings) {
    lines.push(`SEEKER CITATION FLAG (check before answering): ${warn}`);
  }
  if (fiqhMatch) {
    lines.push(...formatFiqhAnchorEvidenceLines(fiqhMatch));
  }

  // Never hard-abort when the raw seeker string yields 0 local keyword hits —
  // run Dorar/Turath (concept-expanded when Fiqh match) + PubMed, then synthesis.
  const [dorar, turath, pubmed] = await Promise.all([
    searchDorarHadith(dorarQuery, signal).catch(err => ({
      ok: false as const,
      query: dorarQuery,
      hits: [],
      detail: err instanceof Error ? err.message : 'Dorar error',
      liveCallMade: false,
      fabricatedCitationWarnings,
    })),
    searchTurath(turathQuery, signal).catch(err => ({
      ok: false as const,
      query: turathQuery,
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

  // Second Dorar pass with alternate Fiqh seeds when first query returned empty.
  let dorarMerged = dorar;
  if (fiqhMatch && !(dorar.ok && dorar.hits.length > 0)) {
    for (const seed of fiqhAnchorSearchQueries(fiqhMatch, 5).slice(1, 3)) {
      if (signal?.aborted) break;
      const alt = await searchDorarHadith(seed, signal).catch(() => null);
      if (alt && alt.ok && alt.hits.length > 0) {
        dorarMerged = alt;
        break;
      }
    }
  }

  const dorarLines = formatDorarEvidenceLines(dorarMerged);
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

  const fiqhAnchorsInjected = Boolean(fiqhMatch);
  // Keep concept-anchor lines even when every connector returned empty so Stage-1 synthesizes.
  const keepLines = lines.length > 1 || fiqhAnchorsInjected;

  return {
    lines: keepLines ? lines : [],
    dorarOk: dorarMerged.ok && dorarMerged.hits.length > 0,
    turathOk: turath.ok && turath.passages.length > 0,
    pubmedOk: pubmed.ok && pubmed.articles.length > 0,
    fiqhAnchorsInjected,
    fabricatedCitationWarnings: [
      ...fabricatedCitationWarnings,
      ...(('fabricatedCitationWarnings' in dorarMerged && Array.isArray(dorarMerged.fabricatedCitationWarnings))
        ? dorarMerged.fabricatedCitationWarnings
        : []),
    ].filter((v, i, a) => a.indexOf(v) === i),
  };
}
