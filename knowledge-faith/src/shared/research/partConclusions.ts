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

const DISTINCTIVE_TOPIC_RE =
  /adulter|fraud|scam|deepfake|haram|mercy|prayer|dansal|insulin|zakat|nikah/i;

/** Branch keywords that must not cross-match (adultery ≠ fraud, etc.). */
const BRANCH_TOPIC_RE =
  /\b(adulter\w*|fraud\w*|scam\w*|mercy|prayer\w*|dansal|zakat|nikah|insulin)\b/i;

function claimBranchKeys(text: string): string[] {
  const keys: string[] = [];
  const re = new RegExp(BRANCH_TOPIC_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const stem = m[1]!.toLowerCase().replace(/(ing|tion|ions|ed|s)$/i, '');
    if (!keys.includes(stem)) keys.push(stem);
  }
  return keys;
}

function branchesAlign(claimText: string, evidenceText: string): boolean {
  const claimBranches = claimBranchKeys(claimText);
  if (!claimBranches.length) return true;
  const evidenceBranches = claimBranchKeys(evidenceText);
  if (!evidenceBranches.length) return false;
  return claimBranches.some(b => evidenceBranches.some(e => e.startsWith(b) || b.startsWith(e)));
}

/** True when opened evidence text/locator shares topical tokens with the part. */
function evidenceSupportsClaim(
  part: PartConclusion,
  records: readonly OpenedEvidenceRecord[],
): boolean {
  const claimText = `${part.question} ${part.conclusion}`;
  const claimTokens = new Set(tokens(claimText));
  if (!claimTokens.size) return false;
  const linked = records.filter(r => part.evidenceIds.includes(r.id));
  if (!linked.length) return false;
  return linked.some(rec => {
    const evidenceText = `${rec.text ?? ''} ${rec.locator ?? ''} ${rec.corpus ?? ''}`;
    if (!branchesAlign(claimText, evidenceText)) return false;
    const hay = tokens(evidenceText);
    if (!hay.length) return false;
    let hits = 0;
    let distinctiveOverlap = false;
    for (const t of hay) {
      if (!claimTokens.has(t)) continue;
      hits += 1;
      // Distinctive keyword must itself be the overlapping token — not merely present in hay.
      if (DISTINCTIVE_TOPIC_RE.test(t)) distinctiveOverlap = true;
      if (hits >= 2) return true;
    }
    return hits >= 1 && distinctiveOverlap;
  });
}

const MIN_REMATCH_NEEDLE = 6;

function normalizeLocatorKey(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[：.]/g, ':')
    .trim();
}

/** True when a model id is a safe locator rematch for an opened record. */
function locatorRematch(needleRaw: string, locatorRaw: string): boolean {
  const needle = normalizeLocatorKey(needleRaw);
  const loc = normalizeLocatorKey(locatorRaw);
  if (!needle || !loc) return false;
  if (needle === loc) return true;
  // Bare Surah:Ayah tokens (e.g. "2:255", "24:4") are short but precise — allow
  // them before the generic length gate that blocks substring ids like "2".
  const ayahNeedle = /(?:^|[^\d])(\d{1,3}):(\d{1,3})(?:$|[^\d])/.exec(` ${needle} `);
  if (ayahNeedle) {
    return new RegExp(`(?:^|\\D)${ayahNeedle[1]}:${ayahNeedle[2]}(?:\\D|$)`).test(loc);
  }
  const ayahLoc = /(?:^|[^\d])(\d{1,3}):(\d{1,3})(?:$|[^\d])/.exec(` ${loc} `);
  if (ayahLoc && needle.length >= MIN_REMATCH_NEEDLE) {
    // Fuller citation rematching a bare opened locator "2:255".
    return new RegExp(`(?:^|\\D)${ayahLoc[1]}:${ayahLoc[2]}(?:\\D|$)`).test(needle);
  }
  // Reject short needles such as "2" that substring-match unrelated locators.
  if (needle.length < MIN_REMATCH_NEEDLE || loc.length < MIN_REMATCH_NEEDLE) return false;
  return loc.includes(needle) || needle.includes(loc);
}

/** Remap model evidence ids that are actually locators of opened records. */
function rematchEvidenceIds(
  rawIds: readonly string[],
  opened: readonly OpenedEvidenceRecord[],
): string[] {
  const byId = new Map(opened.map(r => [r.id, r]));
  const matched = new Set<string>();
  for (const raw of rawIds) {
    const id = String(raw || '').trim();
    if (!id || id.startsWith('rejected:')) continue;
    if (byId.has(id)) {
      matched.add(id);
      continue;
    }
    for (const rec of opened) {
      if (locatorRematch(id, String(rec.locator ?? ''))) {
        matched.add(rec.id);
      }
    }
  }
  return [...matched];
}

/** Attach opened passages whose distinctive topical tokens support the part claim. */
function inferSupportingEvidenceIds(
  part: PartConclusion,
  opened: readonly OpenedEvidenceRecord[],
): string[] {
  const claim = `${part.question} ${part.conclusion}`;
  const claimTokens = new Set(tokens(claim));
  if (!claimTokens.size) return [];
  const out: string[] = [];
  for (const rec of opened) {
    const evidenceText = `${rec.text ?? ''} ${rec.locator ?? ''}`;
    if (!branchesAlign(claim, evidenceText)) continue;
    const hay = tokens(evidenceText);
    let hits = 0;
    let distinctive = false;
    for (const t of hay) {
      if (!claimTokens.has(t)) continue;
      hits += 1;
      if (DISTINCTIVE_TOPIC_RE.test(t)) distinctive = true;
    }
    if (hits >= 2 || (hits >= 1 && distinctive)) out.push(rec.id);
  }
  return out;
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
    let liveIds = part.evidenceIds.filter(id => !id.startsWith('rejected:'));
    // Model often returns locators / unlabeled refs — rematch before failing open.
    if (!liveIds.length) {
      const raw = part.evidenceIds
        .map(id => id.replace(/^rejected:/, ''))
        .filter(Boolean);
      liveIds = rematchEvidenceIds(raw, openedRecords);
    }
    if (!liveIds.length) {
      liveIds = inferSupportingEvidenceIds(part, openedRecords);
    }
    if (!liveIds.length) {
      return { ...part, status: 'unresolved' as const };
    }
    const linked = openedRecords.filter(r => liveIds.includes(r.id));
    if (!linked.length) {
      return { ...part, evidenceIds: liveIds, status: 'partial' as const };
    }
    if (!evidenceSupportsClaim({ ...part, evidenceIds: liveIds }, openedRecords)) {
      return { ...part, evidenceIds: liveIds, status: 'partial' as const };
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
