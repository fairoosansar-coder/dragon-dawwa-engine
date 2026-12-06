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
/** Labels that mark citation numbers (Surah 18.) — not ordinary words like “ayah” ending a list item. */
const CITATION_LABEL_BEFORE_NUMBER =
  /(?:surah|sūrah|chapter|hadith|ḥadīth|bukhari|bukhārī|muslim|sunan|tirmidh[iī]|nasai|nasā'?ī|abu\s*dawud|abū\s*dāwūd|ibn\s*maj[ae]h)$/i;

/** True when `N.` is a citation (Surah 18.) rather than a list marker. */
function isCitationNumberAt(text: string, at: number): boolean {
  if (at <= 0) return false;
  if (/[A-Za-z\u0B80-\u0BFF\u0D80-\u0DFF\u0600-\u06FF]/.test(text[at - 1] ?? '')) return true;
  return CITATION_LABEL_BEFORE_NUMBER.test(text.slice(0, at).trimEnd());
}

function isListStartBoundary(text: string, at: number): boolean {
  if (at === 0) return true;
  if (isCitationNumberAt(text, at)) return false;
  const before = text.slice(0, at).trimEnd();
  if (!before) return true;
  // Preamble is fine: "Please answer: 1. …" / "Two asks. 1. …"
  return /[.!?؟۔:;)\]]/.test(before.slice(-1));
}

function isListContinuationBoundary(text: string, at: number): boolean {
  if (at <= 0) return false;
  if (isCitationNumberAt(text, at)) return false;
  // Require whitespace (or quote) immediately before the digit.
  if (!/[\s"'“”]/.test(text[at - 1] ?? '')) return false;
  const before = text.slice(0, at).trimEnd();
  const last = before.slice(-1);
  // Sentence/colon boundary, or space-separated items ("1. Foo 2. Bar").
  return /[.!?؟۔:;)\]]/.test(last) || /[A-Za-z0-9\u0B80-\u0BFF\u0D80-\u0DFF\u0600-\u06FF]/.test(last);
}

/**
 * Flattened "1. … 2. …" lists after whitespace collapse.
 * Allows a short preamble before `1.` and space-separated items; skips citation
 * numbers like "Surah 18." while still finding a later sequential `2.`.
 */
function extractFlattenedSequentialList(text: string): string[] {
  const trimmed = text.trim();
  const markerRe = /(\d{1,2})[.)]\s+/g;
  const candidates: Array<{ n: number; index: number; markerLen: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(trimmed)) !== null) {
    candidates.push({ n: Number(match[1]), index: match.index, markerLen: match[0].length });
  }
  for (let startIdx = 0; startIdx < candidates.length; startIdx++) {
    const first = candidates[startIdx]!;
    if (first.n !== 1 || !isListStartBoundary(trimmed, first.index)) continue;
    const sequential = [first];
    let expected = 2;
    for (let j = startIdx + 1; j < candidates.length; j++) {
      const next = candidates[j]!;
      if (isCitationNumberAt(trimmed, next.index)) continue;
      if (next.n !== expected) {
        // Wrong number at a real list boundary ends the run; otherwise skip noise.
        if (isListContinuationBoundary(trimmed, next.index)) break;
        continue;
      }
      if (!isListContinuationBoundary(trimmed, next.index)) continue;
      sequential.push(next);
      expected += 1;
    }
    if (sequential.length >= 2) {
      return sequential.map((marker, i) => {
        const start = marker.index + marker.markerLen;
        const end = i + 1 < sequential.length ? sequential[i + 1]!.index : trimmed.length;
        return tidy(trimmed.slice(start, end));
      });
    }
  }
  return [];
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
