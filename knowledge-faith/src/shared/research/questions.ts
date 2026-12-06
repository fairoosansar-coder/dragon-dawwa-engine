/** One research job, one question. A glued second question is not part of the title. */

const QUESTION_WORD = /^(?:how|what|why|when|where|who|which|can|could|do|does|did|is|are|should)\b/i;

function tidy(text: string): string {
  const body = text.replace(/^[“”"'‘’\s]+|[“”"'‘’\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (body.length < 3) return '';
  return /[?؟.]$/.test(body) ? body : `${body}?`;
}

function canonical(text: string): string {
  return text
    .toLocaleLowerCase('en')
    .replace(/[?؟.!“”"'‘’]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Split only accidental concatenations (newlines or a curly quote glued onto a
 * second question word). Do NOT split a single submission at `?` — multi-sentence
 * or two related questions (e.g. 23-year + Adam universality) stay one unified
 * research question.
 */
export function separateQuestions(raw: string): string[] {
  const normalized = raw.replace(/\r/g, '\n').trim();
  if (!normalized) return [];
  const chunks = normalized
    .split(/\n+/)
    .flatMap(chunk => chunk.split(/(?<=\S)[“”"«»„]\s*(?=(?:how|what|why|when|where|who|which)\b)/i));
  const questions: string[] = [];
  for (const chunk of chunks) {
    const text = tidy(chunk);
    if (!text) continue;
    if (questions.some(item => canonical(item) === canonical(text))) continue;
    questions.push(text);
  }
  return questions;
}

/**
 * The question to research now.
 * A field that still begins with the loaded question does not submit both as one string.
 * Clarifying replaces the question; it does not glue the previous wording on.
 */
/**
 * Flattened "1. … 2. …" lists after whitespace collapse.
 * Only accepts a sequential prefix starting at 1, and only at string-start or
 * after a sentence terminator — never citation forms like "Surah 18. … Surah 2.".
 */
function extractFlattenedSequentialList(text: string): string[] {
  const trimmed = text.trim();
  if (!/^1[.)]\s+/.test(trimmed)) return [];
  const markerRe = /(\d+)[.)]\s+/g;
  const markers: Array<{ n: number; index: number; markerLen: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(trimmed)) !== null) {
    const n = Number(match[1]);
    const at = match.index;
    if (at > 0) {
      const before = trimmed.slice(0, at).trimEnd();
      const boundary = before.slice(-1);
      // List items resume after sentence end — not after a word like "Surah".
      if (!/[.!?؟।]/.test(boundary)) continue;
    }
    markers.push({ n, index: at, markerLen: match[0].length });
  }
  const sequential: Array<{ n: number; index: number; markerLen: number }> = [];
  for (let i = 0; i < markers.length; i++) {
    if (markers[i]!.n !== i + 1) break;
    sequential.push(markers[i]!);
  }
  if (sequential.length < 2) return [];
  return sequential.map((marker, i) => {
    const start = marker.index + marker.markerLen;
    const end = i + 1 < sequential.length ? sequential[i + 1]!.index : trimmed.length;
    return tidy(trimmed.slice(start, end));
  });
}

/**
 * Outline every distinct seeker sub-question inside one research submission
 * so Stage-1 dossiers must answer each clause (not only the first).
 * Prefer numbered lists (newline OR flattened after whitespace collapse);
 * otherwise split on `?` when two+ ask-shaped clauses appear.
 * Call this on the raw seeker string when possible — `userFacingResearchQuestion`
 * collapses newlines, so flattened `1. … 2. …` matching is required on that path.
 */
export function seekerSubQuestionOutline(raw: string): string[] {
  const normalized = raw.replace(/\r/g, '\n').trim();
  if (!normalized) return [];
  const uniquePush = (items: string[]): string[] => {
    const unique: string[] = [];
    for (const item of items) {
      if (!item) continue;
      if (unique.some(existing => canonical(existing) === canonical(item))) continue;
      unique.push(item);
    }
    return unique;
  };
  // Newline-bounded lists first (raw submissions).
  const lineNumbered = uniquePush(
    [...normalized.matchAll(/(?:^|\n)\s*(?:\d+[.)]|[-•])\s+([^\n]+)/g)].map(m =>
      tidy(m[1] ?? ''),
    ),
  );
  if (lineNumbered.length >= 2) return lineNumbered;
  // Flattened lists after whitespace collapse: "1. Explain the ayah. 2. Compare the madhhabs."
  // Require a sequential 1./2./… prefix at sentence boundaries — never split "Surah 18. … Surah 2.".
  const flatNumbered = uniquePush(extractFlattenedSequentialList(normalized));
  if (flatNumbered.length >= 2) return flatNumbered;
  // Multi-? asks — keep every nonempty tidy result (including short "Why?").
  const askParts = uniquePush(normalized.split(/\?\s+/).map(part => tidy(part)));
  if (askParts.length >= 2) return askParts;
  const single = tidy(normalized);
  return single ? [single] : [];
}

export function questionsToResearch(field: string, loadedQuestion: string | null, clarifying: boolean): string[] {
  if (clarifying) {
    const text = field.replace(/\s+/g, ' ').trim();
    return text.length >= 3 ? [text] : [];
  }
  let pieces = separateQuestions(field);
  const loaded = loadedQuestion?.trim() ?? '';
  if (loaded && pieces.length === 1 && canonical(pieces[0]) !== canonical(loaded) && canonical(pieces[0]).startsWith(canonical(loaded))) {
    const original = pieces[0].replace(/[?؟.]$/, '');
    const loadedRaw = loaded.replace(/[?؟.]$/, '').trim();
    if (original.toLocaleLowerCase('en').startsWith(loadedRaw.toLocaleLowerCase('en'))) {
      const rest = tidy(original.slice(loadedRaw.length));
      if (rest && QUESTION_WORD.test(rest.replace(/[?؟.]$/, ''))) pieces = separateQuestions(rest);
    }
  }
  if (!loaded) return pieces;
  const fresh = pieces.filter(piece => canonical(piece) !== canonical(loaded));
  return fresh.length ? fresh : pieces;
}
