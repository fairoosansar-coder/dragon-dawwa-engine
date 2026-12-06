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
 * Outline every distinct seeker sub-question inside one research submission
 * so Stage-1 dossiers must answer each clause (not only the first).
 * Prefer numbered lists; otherwise split on `?` when two+ ask-shaped clauses appear.
 */
export function seekerSubQuestionOutline(raw: string): string[] {
  const normalized = raw.replace(/\r/g, '\n').trim();
  if (!normalized) return [];
  const numbered = [...normalized.matchAll(/(?:^|\n)\s*(?:\d+[.)]|[-•])\s+([^\n]+)/g)]
    .map(match => tidy(match[1] ?? ''))
    .filter(Boolean);
  if (numbered.length >= 2) {
    const unique: string[] = [];
    for (const item of numbered) {
      if (unique.some(existing => canonical(existing) === canonical(item))) continue;
      unique.push(item);
    }
    return unique;
  }
  const askParts = normalized
    .split(/\?\s+/)
    .map(part => tidy(part))
    .filter(part => part.length >= 8);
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
