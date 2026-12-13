/**
 * Traceable per-subquestion conclusions for multi-part seeks.
 * Evidence IDs must resolve against the opened retrieval packet.
 */

import type { Lang } from '../sources.ts';
import { seekerSubQuestionOutline } from './questions.ts';

export type PartConclusionStatus = 'answered' | 'unresolved' | 'partial';

export interface PartConclusion {
  id: string;
  question: string;
  conclusion: string;
  evidenceIds: string[];
  status: PartConclusionStatus;
}

export interface OpenedEvidenceRecord {
  id: string;
  text?: string;
  locator?: string;
  corpus?: string;
}

export function outlineSeekerParts(question: string): string[] {
  return seekerSubQuestionOutline(question);
}

export function emptyPartConclusions(question: string): PartConclusion[] {
  return outlineSeekerParts(question).map((q, i) => ({
    id: `part-${i + 1}`,
    question: q,
    conclusion: '',
    evidenceIds: [],
    status: 'unresolved' as const,
  }));
}

/** Normalize model partAnswers onto the seeker outline (pad / trim). */
export function normalizePartConclusions(
  question: string,
  raw: unknown,
): PartConclusion[] {
  const outline = outlineSeekerParts(question);
  if (!outline.length) return [];
  const rows = Array.isArray(raw) ? raw : [];
  const used = new Set<number>();
  const findRow = (i: number): Record<string, unknown> | undefined => {
    const want = `part-${i + 1}`;
    const byId = rows.findIndex((r: any, idx) => {
      if (used.has(idx)) return false;
      const id = String(r?.id ?? '').trim();
      return id === want || Number(id) === i + 1 || Number(r?.part) === i + 1;
    });
    if (byId >= 0) {
      used.add(byId);
      return rows[byId] as Record<string, unknown>;
    }
    // Index fallback only when no rows carry part ids (ordered complete answers).
    const anyIds = rows.some((r: any) => {
      const id = String(r?.id ?? '').trim();
      if (/^part-\d+$/i.test(id)) return true;
      if (id !== '' && Number.isFinite(Number(id))) return true;
      if (r?.part != null && String(r.part).trim() !== '' && Number.isFinite(Number(r.part))) {
        return true;
      }
      return false;
    });
    if (!anyIds && rows[i] && !used.has(i)) {
      used.add(i);
      return rows[i] as Record<string, unknown>;
    }
    return undefined;
  };
  return outline.map((partQuestion, i) => {
    const row = findRow(i);
    const conclusion = String(row?.conclusion ?? row?.answer ?? '').trim();
    const evidenceIds = Array.isArray(row?.evidenceIds)
      ? row!.evidenceIds.map((id: unknown) => String(id ?? '').trim()).filter(Boolean)
      : [];
    let status = String(row?.status ?? '').trim().toLowerCase() as PartConclusionStatus;
    if (status !== 'answered' && status !== 'unresolved' && status !== 'partial') {
      // Text length alone must NEVER establish "answered".
      status = conclusion ? 'partial' : 'unresolved';
    }
    if (!conclusion) status = 'unresolved';
    // Model "answered" without evidence stays partial until bind/qualify confirms support.
    if (status === 'answered' && evidenceIds.length === 0) status = 'partial';
    return {
      id: `part-${i + 1}`,
      question: partQuestion,
      conclusion,
      evidenceIds,
      status,
    };
  });
}

/**
 * Resolve evidence IDs against the opened packet. Unknown IDs are rejected
 * and the part is downgraded from answered → partial.
 */
export function bindPartEvidenceIds(
  parts: readonly PartConclusion[],
  openedIds: ReadonlySet<string> | readonly string[],
): PartConclusion[] {
  const opened = openedIds instanceof Set ? openedIds : new Set(openedIds);
  return parts.map(part => {
    if (!part.evidenceIds.length) {
      return {
        ...part,
        status:
          part.status === 'answered'
            ? 'partial'
            : part.conclusion
              ? part.status
              : 'unresolved',
      };
    }
    const kept: string[] = [];
    const rejected: string[] = [];
    for (const id of part.evidenceIds) {
      if (opened.has(id)) kept.push(id);
      else rejected.push(`rejected:${id}`);
    }
    const evidenceIds = [...kept, ...rejected];
    let status = part.status;
    if (rejected.length && status === 'answered') status = 'partial';
    if (!kept.length && part.conclusion) status = status === 'unresolved' ? 'unresolved' : 'partial';
    if (!part.conclusion) status = 'unresolved';
    return { ...part, evidenceIds, status };
  });
}

function tokens(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 4);
}

/** True when opened evidence text/locator shares topical tokens with the part. */
function evidenceSupportsClaim(
  part: PartConclusion,
  records: readonly OpenedEvidenceRecord[],
): boolean {
  const claimTokens = new Set([
    ...tokens(part.question),
    ...tokens(part.conclusion),
  ]);
  if (!claimTokens.size) return false;
  const linked = records.filter(r => part.evidenceIds.includes(r.id));
  if (!linked.length) return false;
  return linked.some(rec => {
    const hay = tokens(`${rec.text ?? ''} ${rec.locator ?? ''} ${rec.corpus ?? ''}`);
    if (!hay.length) return false;
    let hits = 0;
    for (const t of hay) {
      if (claimTokens.has(t)) hits += 1;
      if (hits >= 2) return true;
    }
    // Single strong overlap on a distinctive locator token is enough.
    return hits >= 1 && hay.some(t => /adulter|fraud|scam|deepfake|haram|mercy|prayer|dansal/i.test(t));
  });
}

/**
 * Qualify parts against opened records: invent/unrelated IDs → partial;
 * missing support → unresolved; matched support → answered.
 */
export function qualifyPartConclusions(
  parts: readonly PartConclusion[],
  openedRecords: readonly OpenedEvidenceRecord[],
): PartConclusion[] {
  const openedIds = new Set(openedRecords.map(r => r.id).filter(Boolean));
  const bound = bindPartEvidenceIds(parts, openedIds);
  return bound.map(part => {
    if (!part.conclusion) {
      return { ...part, status: 'unresolved' as const };
    }
    const liveIds = part.evidenceIds.filter(id => !id.startsWith('rejected:'));
    if (!liveIds.length) {
      return { ...part, status: 'unresolved' as const };
    }
    const linked = openedRecords.filter(r => liveIds.includes(r.id));
    if (!linked.length) {
      return { ...part, status: 'partial' as const };
    }
    if (!evidenceSupportsClaim({ ...part, evidenceIds: liveIds }, openedRecords)) {
      return { ...part, status: 'partial' as const };
    }
    return { ...part, evidenceIds: liveIds, status: 'answered' as const };
  });
}

/** True when every outlined part has a non-empty conclusion or explicit unresolved note. */
export function partConclusionsComplete(parts: readonly PartConclusion[]): boolean {
  if (!parts.length) return true;
  return parts.every(part => {
    if (part.status === 'unresolved') {
      return part.conclusion.trim().length >= 8;
    }
    return part.conclusion.trim().length >= 12;
  });
}

export function partConclusionsHeading(lang: Lang): string {
  if (lang === 'ta') return 'பகுதி வாரியான முடிவுகள்';
  if (lang === 'si') return 'කොටස් අනුව නිගමන';
  return 'Part-by-part conclusions';
}

export function partConclusionStatusLabel(
  status: PartConclusionStatus,
  lang: Lang = 'en',
): string {
  if (lang === 'ta') {
    return status === 'answered'
      ? 'பதிலளிக்கப்பட்டது'
      : status === 'partial'
        ? 'பகுதி'
        : 'தீர்க்கப்படவில்லை';
  }
  if (lang === 'si') {
    return status === 'answered'
      ? 'පිළිතුරු දී ඇත'
      : status === 'partial'
        ? 'අර්ධ'
        : 'නොවිසඳුණු';
  }
  return status === 'answered' ? 'Answered' : status === 'partial' ? 'Partial' : 'Unresolved';
}
