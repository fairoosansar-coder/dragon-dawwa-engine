/**
 * Classify Arabic script spans so Qur’an, Hadith/du‘ā, and prose never share
 * the same reciter/TTS path.
 */

export type ArabicSpeechKind = 'quran' | 'hadith_or_dua' | 'prose_arabic';

const QURAN_HINT_RE =
  /\b(?:Qur[’']?an|Quran|Surah|Sura|ayah|آية|سورة|القرآن)\b|(?:Qur[’']?an|Surah|Sura)\s+\d{1,3}\s*[:：]\s*\d{1,3}\b/i;

const HADITH_OR_DUA_HINT_RE =
  /\b(?:Hadith|Hadeeth|Hadīth|Bukhari|Tirmidhi|Abu\s+Dawud|Nasa'?i|Ibn\s+Majah|du[’‘']?a|duaa|دعاء|حديث)\b|\bSahih\s+Muslim\b|\bصحيح\b/i;

/** Strip tashkeel + unify letter forms for exact ayah matching. */
export function normalizeArabicForMatch(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FF]/g, '')
    .trim();
}

/**
 * Infer whether an Arabic span is Qur’anic (eligible for human mushaf audio),
 * Hadith/du‘ā (ar-XA only — never mushaf reciter), or generic Arabic prose.
 */
export function classifyArabicSpeechKind(input: {
  arabicText: string;
  surroundingText?: string;
  /** Explicit Surah:Ayah or Qur’an locator nearby. */
  quranLocator?: string | null;
  /** Explicit hadith / du‘ā locator nearby. */
  hadithOrDuaLocator?: string | null;
}): ArabicSpeechKind {
  // Hadith / du‘ā always wins over dossier Qur’an hints — an ayah quote inside
  // a matn or du‘ā (including the basmala) must never take the mushaf path.
  if (input.hadithOrDuaLocator && HADITH_OR_DUA_HINT_RE.test(input.hadithOrDuaLocator)) {
    return 'hadith_or_dua';
  }
  const clipContext = `${input.surroundingText || ''} ${input.arabicText || ''}`;
  if (HADITH_OR_DUA_HINT_RE.test(clipContext)) return 'hadith_or_dua';

  if (input.quranLocator && QURAN_HINT_RE.test(input.quranLocator)) return 'quran';
  if (QURAN_HINT_RE.test(clipContext)) return 'quran';
  // Ambiguous short Arabic without locators stays prose — exact mushaf match
  // may still win upstream; do not force the hadith path.
  return 'prose_arabic';
}

export type SpeechClipKind = 'arabic' | 'vernacular';

export interface SpeechClipPart {
  kind: SpeechClipKind;
  text: string;
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;

/**
 * Split mixed prose so Arabic script blocks become dedicated clips
 * (spoken with human mushaf / ar-XA before the vernacular translation).
 */
export function splitArabicAndVernacular(raw: string): SpeechClipPart[] {
  const text = String(raw || '').trim();
  if (!text) return [];
  if (!ARABIC_SCRIPT_RE.test(text)) {
    return [{ kind: 'vernacular', text }];
  }

  const parts: SpeechClipPart[] = [];
  const re = /[\u0600-\u06FF][\u0600-\u06FF\u064B-\u065F\u0670\u06D6-\u06ED\s،؛؟ـ]*[\u0600-\u06FF]/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    const arabic = match[0].trim();
    if (start > last) {
      const vernacular = text.slice(last, start).trim();
      if (vernacular) parts.push({ kind: 'vernacular', text: vernacular });
    }
    if (arabic && /[\u0600-\u06FF]{2,}/.test(arabic)) {
      parts.push({ kind: 'arabic', text: arabic.replace(/\s+/g, ' ').trim() });
    }
    last = start + match[0].length;
  }
  if (last < text.length) {
    const vernacular = text.slice(last).trim();
    if (vernacular) parts.push({ kind: 'vernacular', text: vernacular });
  }
  return parts.length ? parts : [{ kind: 'vernacular', text }];
}

/** Parse Surah:Ayah pairs that carry an explicit Qur’an / Surah label (never bare clock times). */
export function extractSurahAyahRefs(text: string): Array<{ surah: number; ayah: number }> {
  const out: Array<{ surah: number; ayah: number }> = [];
  const re = /\b(?:Surah|Sura|Qur[’']?an)\s+(\d{1,3})\s*[:：]\s*(\d{1,3})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(String(text || ''))) !== null) {
    const surah = Number(match[1]);
    const ayah = Number(match[2]);
    if (surah >= 1 && surah <= 114 && ayah >= 1 && ayah <= 286) {
      out.push({ surah, ayah });
    }
  }
  return out;
}
