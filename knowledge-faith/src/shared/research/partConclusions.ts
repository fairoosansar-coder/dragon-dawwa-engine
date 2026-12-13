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
  return outline.map((partQuestion, i) => {
    const row = (rows[i] ?? rows.find((r: any) => Number(r?.id) === i + 1 || r?.id === `part-${i + 1}`)) as
      | Record<string, unknown>
      | undefined;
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
