/**
 * Ground Bayan / Roundtable spoken lines in the same opened evidence as the
 * written dossier. Strips stage directions and invented collection quotes.
 */

import { withoutVanakkam } from '../../engine/utils/tamilGreeting.ts';
import type { RoundtableTurn } from '../sevenAgentTypes.ts';

const STAGE_DIRECTION_RE =
  /^\s*\[(?:AUDIO\s*CUE|FX|CUE|SFX|MUSIC|PAUSE|BED|CHIME|STAGE|DIRECTION)[^\]]*\]\s*$/i;

const INLINE_STAGE_DIRECTION_RE =
  /\[(?:AUDIO\s*CUE|FX|CUE|SFX|MUSIC|BED|CHIME|STAGE|DIRECTION)[^\]]*\]/gi;

/**
 * Collection + number citations only — never bare “Muslim 5” inside ordinary prose.
 * Require Sahih Muslim, or an explicit Hadith/#/No. marker after the collection.
 */
const HADITH_CITATION_RE =
  /\b((?:Sahih\s+)?(?:al[- ]?)?Bukhari|Sahih\s+Muslim|Abu\s+Dawud|Tirmidhi|Nasa'?i|Ibn\s+Majah)\s+(?:#|No\.?\s*|Hadith\s+)?(\d{1,5})\b|\bMuslim\s+(?:#|No\.?\s*|Hadith\s+)(\d{1,5})\b/gi;

/** Explicit Qur’an / Surah N:N only — never bare clock-style N:N. */
const QURAN_CITATION_RE =
  /\b(?:Qur[’']?an|Surah|Sura)\s+(\d{1,3})\s*[:：]\s*(\d{1,3})\b/gi;

export interface SpokenEvidenceIndex {
  /** Lowercased free-text blobs from opened passages + agent quotes. */
  blobs: string[];
  /** "bukhari:1", "muslim:1907", "quran:4:103" */
  citationKeys: Set<string>;
}

function normalizeBlob(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function hadithKey(collection: string, number: string): string {
  const coll = collection.toLowerCase().replace(/[^a-z]/g, '');
  let short = coll;
  if (coll.includes('bukhari') || coll.includes('buhari')) short = 'bukhari';
  else if (coll.includes('muslim')) short = 'muslim';
  else if (coll.includes('dawud')) short = 'abudawud';
  else if (coll.includes('tirmidh')) short = 'tirmidhi';
  else if (coll.includes('nasai') || coll.includes('nasa')) short = 'nasai';
  else if (coll.includes('majah')) short = 'ibnmajah';
  return `${short}:${number}`;
}

export function buildSpokenEvidenceIndex(input: {
  passages?: ReadonlyArray<{
    locator?: string | null;
    text?: string | null;
    arabic?: string | null;
    collection?: string | null;
    number?: string | number | null;
    sunnahCollection?: string | null;
    sunnahHadithNumber?: string | number | null;
  }> | null;
  agents?: ReadonlyArray<{
    arabicQuote?: string | null;
    arabicReference?: string | null;
    summary?: string | null;
    analysis?: string | null;
    citations?: readonly string[] | null;
    keyPoints?: readonly string[] | null;
  }> | null;
}): SpokenEvidenceIndex {
  const blobs: string[] = [];
  const citationKeys = new Set<string>();

  const ingestText = (raw: string | null | undefined) => {
    const text = String(raw || '').trim();
    if (!text) return;
    blobs.push(normalizeBlob(text));
    HADITH_CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = HADITH_CITATION_RE.exec(text)) !== null) {
      const num = m[2] || m[3];
      if (!num) continue;
      citationKeys.add(hadithKey(m[1] || 'Muslim', num));
    }
    QURAN_CITATION_RE.lastIndex = 0;
    while ((m = QURAN_CITATION_RE.exec(text)) !== null) {
      citationKeys.add(`quran:${Number(m[1])}:${Number(m[2])}`);
    }
  };

  for (const passage of input.passages || []) {
    ingestText(passage.locator);
    ingestText(passage.text);
    ingestText(passage.arabic);
    if (passage.collection && passage.number != null) {
      citationKeys.add(hadithKey(String(passage.collection), String(passage.number)));
    }
    if (passage.sunnahCollection && passage.sunnahHadithNumber != null) {
      citationKeys.add(
        hadithKey(String(passage.sunnahCollection), String(passage.sunnahHadithNumber)),
      );
    }
  }
  for (const agent of input.agents || []) {
    ingestText(agent.arabicQuote);
    ingestText(agent.arabicReference);
    ingestText(agent.summary);
    ingestText(agent.analysis);
    for (const point of agent.keyPoints || []) ingestText(point);
    for (const cite of agent.citations || []) ingestText(cite);
  }

  return { blobs, citationKeys };
}

function stripStageDirections(text: string): string {
  return withoutVanakkam(
    String(text || '')
      .replace(INLINE_STAGE_DIRECTION_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

/**
 * Drop whole-line stage directions and strip inline FX/CUE markers from turns.
 * Soft-check hadith/Qur’an citations against opened evidence — unknown collection
 * numbers are rewritten to a non-invented “opened sources” phrasing rather than
 * left as fabricated quotes.
 */
export function groundRoundtableTurns(
  turns: readonly RoundtableTurn[],
  evidence: SpokenEvidenceIndex,
): RoundtableTurn[] {
  const out: RoundtableTurn[] = [];
  for (const turn of turns) {
    const raw = String(turn.text || '').trim();
    if (!raw || STAGE_DIRECTION_RE.test(raw)) continue;
    let text = stripStageDirections(raw);
    if (!text) continue;

    HADITH_CITATION_RE.lastIndex = 0;
    text = text.replace(HADITH_CITATION_RE, (full, coll?: string, numA?: string, numB?: string) => {
      const num = numA || numB;
      if (!num) return full;
      const key = hadithKey(coll || 'Muslim', num);
      if (evidence.citationKeys.has(key) || evidence.citationKeys.size === 0) return full;
      return 'the opened hadith evidence';
    });

    QURAN_CITATION_RE.lastIndex = 0;
    text = text.replace(QURAN_CITATION_RE, (full, surah: string, ayah: string) => {
      const key = `quran:${Number(surah)}:${Number(ayah)}`;
      if (evidence.citationKeys.has(key) || evidence.citationKeys.size === 0) return full;
      return 'the opened Qur’an evidence';
    });

    out.push({
      ...turn,
      text: text.replace(/\s+/g, ' ').trim(),
    });
  }
  return out;
}

/** Persistable identifiers for sunnah.com / Surah:Ayah on spoken turns. */
export function spokenEvidenceIdentifiers(evidence: SpokenEvidenceIndex): string[] {
  return [...evidence.citationKeys].sort();
}
