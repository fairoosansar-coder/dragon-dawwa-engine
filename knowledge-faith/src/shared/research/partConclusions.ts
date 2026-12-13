/**
 * Traceable per-subquestion conclusions for multi-part seeks.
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
      status = conclusion.length >= 12 ? 'answered' : 'unresolved';
    }
    if (!conclusion) status = 'unresolved';
    return {
      id: `part-${i + 1}`,
      question: partQuestion,
      conclusion,
      evidenceIds,
      status,
    };
  });
}

/** True when every outlined part has a non-empty conclusion or explicit unresolved note. */
export function partConclusionsComplete(parts: readonly PartConclusion[]): boolean {
  if (!parts.length) return true;
  return parts.every(part => {
    if (part.status === 'unresolved') {
      // Explicit unresolved still needs a short note explaining what is missing.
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
