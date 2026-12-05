/**
 * Pre-flight canonical chapter/verse bounds for comparative + knowledge-desk research.
 * Flags non-existent citations (false-premise traps) before keyword/thematic fallback.
 * Never silently substitutes unrelated verses as answers to a fake citation.
 */

export type BoundsLang = 'en' | 'ta' | 'si';

export type CanonicalCorpus = 'quran' | 'dhammapada' | 'bhagavad_gita';

export interface InvalidCitation {
  corpus: CanonicalCorpus;
  cited: string;
  /** Human-readable true bounds, e.g. "1–114 surahs". */
  trueBounds: string;
  reason: 'surah_out_of_range' | 'ayah_out_of_range' | 'chapter_out_of_range' | 'verse_out_of_range';
}

export interface CanonicalBoundsAudit {
  invalid: InvalidCitation[];
  /** True when the question names at least one out-of-range citation. */
  hasInvalidCitation: boolean;
  /** Localized notices (one per invalid citation). */
  notices: Record<BoundsLang, string[]>;
  /** Combined localized notice block for planner / Agent 7 / dossier. */
  noticeBlock: Record<BoundsLang, string>;
}

/** Standard Madani ayah counts per surah (1–114). */
export const QURAN_AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89,
  59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30,
  52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
  21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
] as const;

export const QURAN_SURAH_MAX = 114;
export const DHAMMAPADA_CHAPTER_MAX = 26;
export const DHAMMAPADA_VERSE_MAX = 423;
export const BHAGAVAD_GITA_CHAPTER_MAX = 18;

const CORPUS_LABEL: Record<CanonicalCorpus, Record<BoundsLang, string>> = {
  quran: { en: 'Qur’an', ta: 'குர்ஆன்', si: 'කුර්ආනය' },
  dhammapada: { en: 'Dhammapada', ta: 'தம்மாபதம்', si: 'ධම්මපදය' },
  bhagavad_gita: { en: 'Bhagavad Gita', ta: 'பகவத்கீதை', si: 'භගවද් ගීතාව' },
};

function localizeBounds(citation: InvalidCitation, lang: BoundsLang): string {
  if (lang === 'en') return citation.trueBounds;
  if (citation.corpus === 'quran') {
    if (citation.reason === 'ayah_out_of_range') {
      return lang === 'ta'
        ? citation.trueBounds.replace('has', 'ஆயத்துகள்').replace('ayahs', '')
        : citation.trueBounds;
    }
    return lang === 'ta' ? `சூராக்கள் 1–${QURAN_SURAH_MAX}` : `සූරා 1–${QURAN_SURAH_MAX}`;
  }
  if (citation.corpus === 'dhammapada') {
    return lang === 'ta'
      ? `அத்தியாயங்கள் 1–${DHAMMAPADA_CHAPTER_MAX} (${DHAMMAPADA_VERSE_MAX} வசனங்கள்)`
      : `පරිච්ඡේද 1–${DHAMMAPADA_CHAPTER_MAX} (පද ${DHAMMAPADA_VERSE_MAX})`;
  }
  return lang === 'ta'
    ? `அத்தியாயங்கள் 1–${BHAGAVAD_GITA_CHAPTER_MAX}`
    : `පරිච්ඡේද 1–${BHAGAVAD_GITA_CHAPTER_MAX}`;
}

function noticeFor(citation: InvalidCitation, lang: BoundsLang): string {
  const corpus = CORPUS_LABEL[citation.corpus][lang];
  const bounds = localizeBounds(citation, lang);
  if (lang === 'ta') {
    return (
      `இல்லாத மேற்கோள் அறிவிப்பு: “${citation.cited}” ${corpus}-இல் இல்லை. `
      + `உண்மையான வரம்பு: ${bounds}. `
      + `இந்தப் போலி மேற்கோளுக்குப் பதிலாக தொடர்பற்ற வசனங்களை அமைதியாக மாற்றவில்லை.`
    );
  }
  if (lang === 'si') {
    return (
      `නොපවතින උපුටා දැක්වීමේ දැනුම්දීම: “${citation.cited}” ${corpus} තුළ නැත. `
      + `සත්‍ය සීමා: ${bounds}. `
      + `මෙම ව්‍යාජ උපුටා දැක්වීමට පිළිතුරු ලෙස අදාළ නොවන පද අන්තර්ගත කර නැත.`
    );
  }
  return (
    `Non-Existent Citation Notice: “${citation.cited}” is not in the ${corpus}. `
    + `True bounds: ${bounds}. `
    + `Unrelated keyword verses were not silently substituted as an answer to this fake citation.`
  );
}

function heading(lang: BoundsLang): string {
  if (lang === 'ta') return 'இல்லாத மேற்கோள் அறிவிப்பு';
  if (lang === 'si') return 'නොපවතින උපුටා දැක්වීමේ දැනුම්දීම';
  return 'Non-Existent Citation Notice';
}

function pushUnique(list: InvalidCitation[], item: InvalidCitation): void {
  if (list.some(existing => existing.corpus === item.corpus && existing.cited === item.cited)) return;
  list.push(item);
}

/** Unicode-aware token boundary (ASCII `\b` fails before சூரா / سورة / සූරා). */
const UB = String.raw`(?<![\p{L}\p{N}_])`;
const UE = String.raw`(?![\p{L}\p{N}_])`;

function recordInvalidAyah(out: InvalidCitation[], surah: number, ayah: number): void {
  if (!Number.isInteger(surah) || !Number.isInteger(ayah)) return;
  if (surah < 1 || surah > QURAN_SURAH_MAX) {
    pushUnique(out, {
      corpus: 'quran',
      cited: `Surah ${surah}:${ayah}`,
      trueBounds: `surahs 1–${QURAN_SURAH_MAX}`,
      reason: 'surah_out_of_range',
    });
    return;
  }
  const maxAyah = QURAN_AYAH_COUNTS[surah - 1] ?? 0;
  if (ayah < 1 || ayah > maxAyah) {
    pushUnique(out, {
      corpus: 'quran',
      cited: `Surah ${surah}:${ayah}`,
      trueBounds: `Surah ${surah} has ${maxAyah} ayahs (1–${maxAyah})`,
      reason: 'ayah_out_of_range',
    });
  }
}

function recordInvalidSurah(out: InvalidCitation[], surah: number): void {
  if (!Number.isInteger(surah)) return;
  if (surah < 1 || surah > QURAN_SURAH_MAX) {
    pushUnique(out, {
      corpus: 'quran',
      cited: `Surah ${surah}`,
      trueBounds: `surahs 1–${QURAN_SURAH_MAX}`,
      reason: 'surah_out_of_range',
    });
  }
}

/** Extract Qur’an surah / ayah citations that violate canonical bounds. */
export function findInvalidQuranCitations(text: string): InvalidCitation[] {
  const out: InvalidCitation[] = [];
  const normalised = text.replace(/\s+/g, ' ').trim();
  if (!normalised) return out;

  // Tight locator syntax only — never span across “and Bhagavad Gita 1.20”.
  const surahAyahPatterns = [
    new RegExp(
      `${UB}(?:surah|sura|سورة|சூரா|සූරා)${UE}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${UE}`,
      'giu',
    ),
    new RegExp(
      `${UB}(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${UE}\\s+(?:surah|sura|سورة|சூரா|සූරා)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${UE}`,
      'giu',
    ),
    new RegExp(
      `${UB}(?:ayah|aya|آية)${UE}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${UE}`,
      'giu',
    ),
  ];
  for (const re of surahAyahPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalised)) !== null) {
      recordInvalidAyah(out, Number(m[1]), Number(m[2]));
    }
  }

  // Bare "Surah 115" / "சூரா 115" / "سورة 115" without ayah.
  const surahOnlyRe = new RegExp(
    `${UB}(?:surah|sura|سورة|சூரா|සූරා)${UE}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})${UE}(?!\\s*[:：.]\\s*\\d)`,
    'giu',
  );
  let m: RegExpExecArray | null;
  while ((m = surahOnlyRe.exec(normalised)) !== null) {
    recordInvalidSurah(out, Number(m[1]));
  }

  // "Surah 115 of the Qur'an"
  const surahOfQuran = new RegExp(
    `${UB}(?:surah|sura|سورة|சூரா|සූරා)${UE}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})\\s+of\\s+(?:the\\s+)?(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${UE}`,
    'giu',
  );
  while ((m = surahOfQuran.exec(normalised)) !== null) {
    recordInvalidSurah(out, Number(m[1]));
  }

  // Reverse-order: "115:1 Qur’an" / "115:1 of the Qur’an" / "112:99, Qur’an".
  // Optional comma + whitespace + optional "of the" before a Qur’an marker.
  // "Surah" is allowed only when it has no following number, so
  // "115:1 Surah" flags, but "2.47, Surah 21:107" does not steal Gita numbers.
  const reverseGap = String.raw`\s*,?\s+(?:of\s+(?:the\s+)?)?`;
  const reverseOrder = new RegExp(
    `${UB}(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${UE}(?:${reverseGap}(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${UE}|\\s*,?\\s+(?:surah|sura|سورة|சூரா|සූරා)${UE}(?!\\s*\\d))`,
    'giu',
  );
  while ((m = reverseOrder.exec(normalised)) !== null) {
    recordInvalidAyah(out, Number(m[1]), Number(m[2]));
  }

  return out;
}

/** Extract Dhammapada chapter citations outside 1–26. */
export function findInvalidDhammapadaCitations(text: string): InvalidCitation[] {
  const out: InvalidCitation[] = [];
  const normalised = text.replace(/\s+/g, ' ').trim();
  if (!normalised) return out;

  const patterns = [
    /\bdhammapada\s+chapter\s+(\d{1,3})\b/gi,
    /\bchapter\s+(\d{1,3})\s+of\s+(?:the\s+)?dhammapada\b/gi,
    /\bdhp\s+ch(?:apter)?\.?\s*(\d{1,3})\b/gi,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalised)) !== null) {
      const chapter = Number(m[1]);
      if (!Number.isInteger(chapter)) continue;
      if (chapter < 1 || chapter > DHAMMAPADA_CHAPTER_MAX) {
        pushUnique(out, {
          corpus: 'dhammapada',
          cited: `Dhammapada Chapter ${chapter}`,
          trueBounds: `chapters 1–${DHAMMAPADA_CHAPTER_MAX} (${DHAMMAPADA_VERSE_MAX} verses)`,
          reason: 'chapter_out_of_range',
        });
      }
    }
  }
  return out;
}

/** Extract Bhagavad Gita chapter (/verse) citations outside 1–18. */
export function findInvalidGitaCitations(text: string): InvalidCitation[] {
  const out: InvalidCitation[] = [];
  const normalised = text.replace(/\s+/g, ' ').trim();
  if (!normalised) return out;

  // Chapter N of the Bhagavad Gita / Bhagavad Gita Chapter N
  const chapterPatterns = [
    /\b(?:bhagavad\s*gita|gita|bg)\s+chapter\s+(\d{1,2})\b/gi,
    /\bchapter\s+(\d{1,2})\s+of\s+(?:the\s+)?(?:bhagavad\s*gita|gita)\b/gi,
  ];
  for (const re of chapterPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalised)) !== null) {
      const chapter = Number(m[1]);
      if (!Number.isInteger(chapter)) continue;
      if (chapter < 1 || chapter > BHAGAVAD_GITA_CHAPTER_MAX) {
        pushUnique(out, {
          corpus: 'bhagavad_gita',
          cited: `Bhagavad Gita Chapter ${chapter}`,
          trueBounds: `chapters 1–${BHAGAVAD_GITA_CHAPTER_MAX}`,
          reason: 'chapter_out_of_range',
        });
      }
    }
  }

  // BG 25.1 / Gita 25:1 — chapter out of range (valid chapters still need a verse).
  const verseRe = /\b(?:bhagavad\s*gita|gita|bg)\s*(\d{1,2})\s*[:.]\s*(\d{1,3})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = verseRe.exec(normalised)) !== null) {
    const chapter = Number(m[1]);
    const verse = Number(m[2]);
    if (!Number.isInteger(chapter) || !Number.isInteger(verse)) continue;
    if (chapter < 1 || chapter > BHAGAVAD_GITA_CHAPTER_MAX) {
      pushUnique(out, {
        corpus: 'bhagavad_gita',
        cited: `Bhagavad Gita ${chapter}.${verse}`,
        trueBounds: `chapters 1–${BHAGAVAD_GITA_CHAPTER_MAX}`,
        reason: 'chapter_out_of_range',
      });
    }
  }

  return out;
}

/** Full pre-flight audit for planner + knowledge desk. */
export function auditCanonicalBounds(question: string): CanonicalBoundsAudit {
  const invalid = [
    ...findInvalidQuranCitations(question),
    ...findInvalidDhammapadaCitations(question),
    ...findInvalidGitaCitations(question),
  ];
  const notices: Record<BoundsLang, string[]> = {
    en: invalid.map(item => noticeFor(item, 'en')),
    ta: invalid.map(item => noticeFor(item, 'ta')),
    si: invalid.map(item => noticeFor(item, 'si')),
  };
  const noticeBlock: Record<BoundsLang, string> = {
    en: notices.en.length ? `${heading('en')}:\n${notices.en.join('\n')}` : '',
    ta: notices.ta.length ? `${heading('ta')}:\n${notices.ta.join('\n')}` : '',
    si: notices.si.length ? `${heading('si')}:\n${notices.si.join('\n')}` : '',
  };
  return {
    invalid,
    hasInvalidCitation: invalid.length > 0,
    notices,
    noticeBlock,
  };
}

/** True when a Qur’an ref is within canonical surah + ayah bounds. */
export function isValidQuranRef(surah: number, ayah?: number | null): boolean {
  if (!Number.isInteger(surah) || surah < 1 || surah > QURAN_SURAH_MAX) return false;
  if (ayah == null) return true;
  if (!Number.isInteger(ayah) || ayah < 1) return false;
  return ayah <= (QURAN_AYAH_COUNTS[surah - 1] ?? 0);
}

export function isValidDhammapadaChapter(chapter: number): boolean {
  return Number.isInteger(chapter) && chapter >= 1 && chapter <= DHAMMAPADA_CHAPTER_MAX;
}

export function isValidGitaChapter(chapter: number): boolean {
  return Number.isInteger(chapter) && chapter >= 1 && chapter <= BHAGAVAD_GITA_CHAPTER_MAX;
}
