/**
 * TTS pre-processor — normalize numbers and Islamic names for spoken audio.
 * Display / on-screen text stays unchanged; only the string sent to TTS is rewritten.
 */

import type { Lang } from '../../shared/sources.ts';

export type TtsNormalizeLang = 'ta' | 'si' | 'en';

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;

/** Classical terms + speaker names → native phonetic script for ta/si TTS. */
const NAME_MAP: Record<'ta' | 'si', Array<[RegExp, string]>> = {
  ta: [
    [/\bBrother\s+Feroz(?:\s*\(Host\))?/gi, 'சகோதரர் ஃபெரோஸ்'],
    [/\bFeroz\b/gi, 'ஃபெரோஸ்'],
    [/\bDragon\s+Dawwa\s+Live\b/gi, 'டிராகன் தாவா லைவ்'],
    [/\bDragon\s+Dawwa\b/gi, 'டிராகன் தாவா'],
    [/\bDr\.?\s*Layla\s+al[- ]?Kasimi\b/gi, 'டாக்டர் லைலா அல்-காசிமி'],
    [/\bLayla\s+al[- ]?Kasimi\b/gi, 'லைலா அல்-காசிமி'],
    [/\bDr\.?\s*Tariq\s+al[- ]?Mansoor\b/gi, 'டாக்டர் தாரிக் அல்-மன்சூர்'],
    [/\bTariq\s+al[- ]?Mansoor\b/gi, 'தாரிக் அல்-மன்சூர்'],
    [/\bShaykh\s+Imran\s+al[- ]?Hasani\b/gi, 'ஷேக் இம்ரான் அல்-ஹஸனி'],
    [/\bImran\s+al[- ]?Hasani\b/gi, 'இம்ரான் அல்-ஹஸனி'],
    [/\bShaykh\s+Farhan\s+al[- ]?Rashed\b/gi, 'ஷேக் ஃபர்ஹான் அல்-ராஷித்'],
    [/\bFarhan\s+al[- ]?Rashed\b/gi, 'ஃபர்ஹான் அல்-ராஷித்'],
    [/\bDr\.?\s*Amina\s+al[- ]?Kindi\b/gi, 'டாக்டர் ஆமினா அல்-கிந்தி'],
    [/\bAmina\s+al[- ]?Kindi\b/gi, 'ஆமினா அல்-கிந்தி'],
    [/\bDr\.?\s*Zainab\s+al[- ]?Mubarak\b/gi, 'டாக்டர் ஜைனப் அல்-முபாரக்'],
    [/\bZainab\s+al[- ]?Mubarak\b/gi, 'ஜைனப் அல்-முபாரக்'],
    [/\bShaykh\s+Yusuf\s+al[- ]?Azhari\b/gi, 'ஷேக் யூசுப் அல்-அஸ்ஹரி'],
    [/\bYusuf\s+al[- ]?Azhari\b/gi, 'யூசுப் அல்-அஸ்ஹரி'],
    [/\bSahih\s+al[- ]?Bukhari\b/gi, 'ஸஹீஹ் அல்-புகாரி'],
    [/\bSahih\s+Muslim\b/gi, 'ஸஹீஹ் முஸ்லிம்'],
    [/\bSunan\s+Abu\s+Dawud\b/gi, 'சுனன் அபூ தாவூத்'],
    [/\bSunan\s+an[- ]?Nasa'?i\b/gi, 'சுனன் அன்-நஸாஈ'],
    [/\bJami'?\s+at[- ]?Tirmidhi\b/gi, 'ஜாமிஉத் திர்மிதி'],
    [/\bSunan\s+Ibn\s+Majah\b/gi, 'சுனன் இப்னு மாஜா'],
    [/\bKutub\s+al[- ]?Sittah\b/gi, 'குதுபுஸ் சித்தா'],
    [/\bQur'?an\b/gi, 'குர்ஆன்'],
    [/\bHadith\b/gi, 'ஹதீஸ்'],
    [/\bSunnah\b/gi, 'சுன்னா'],
    [/\bIsnad\b/gi, 'இஸ்னாத்'],
    [/\bRijal\b/gi, 'ரிஜால்'],
    [/\bFiqh\b/gi, 'ஃபிக்ஹ்'],
    [/\bMaqasid\b/gi, 'மகாசித்'],
    [/\bTafsir\b/gi, 'தஃப்சீர்'],
    [/\bBayan\b/gi, 'பயான்'],
    [/\bShaykh\b/gi, 'ஷேக்'],
    [/\bImam\b/gi, 'இமாம்'],
  ],
  si: [
    [/\bBrother\s+Feroz(?:\s*\(Host\))?/gi, 'ෆෙරෝස් සහෝදරයා'],
    [/\bFeroz\b/gi, 'ෆෙරෝස්'],
    [/\bDragon\s+Dawwa\s+Live\b/gi, 'ඩ්‍රැගන් දඃවා සජීවී'],
    [/\bDragon\s+Dawwa\b/gi, 'ඩ්‍රැගන් දඃවා'],
    [/\bDr\.?\s*Layla\s+al[- ]?Kasimi\b/gi, 'ආචාර්ය ලයිලා අල්-කාසිමි'],
    [/\bLayla\s+al[- ]?Kasimi\b/gi, 'ලයිලා අල්-කාසිමි'],
    [/\bDr\.?\s*Tariq\s+al[- ]?Mansoor\b/gi, 'ආචාර්ය තාරික් අල්-මන්සූර්'],
    [/\bTariq\s+al[- ]?Mansoor\b/gi, 'තාරික් අල්-මන්සූර්'],
    [/\bShaykh\s+Imran\s+al[- ]?Hasani\b/gi, 'ෂෙයික් ඉම්රාන් අල්-හසනි'],
    [/\bImran\s+al[- ]?Hasani\b/gi, 'ඉම්රාන් අල්-හසනි'],
    [/\bShaykh\s+Farhan\s+al[- ]?Rashed\b/gi, 'ෂෙයික් ෆර්හාන් අල්-රාෂිඩ්'],
    [/\bFarhan\s+al[- ]?Rashed\b/gi, 'ෆර්හාන් අල්-රාෂිඩ්'],
    [/\bDr\.?\s*Amina\s+al[- ]?Kindi\b/gi, 'ආචාර්ය ආමිනා අල්-කින්දි'],
    [/\bAmina\s+al[- ]?Kindi\b/gi, 'ආමිනා අල්-කින්දි'],
    [/\bDr\.?\s*Zainab\s+al[- ]?Mubarak\b/gi, 'ආචාර්ය සයිනබ් අල්-මුබාරක්'],
    [/\bZainab\s+al[- ]?Mubarak\b/gi, 'සයිනබ් අල්-මුබාරක්'],
    [/\bShaykh\s+Yusuf\s+al[- ]?Azhari\b/gi, 'ෂෙයික් යූසුෆ් අල්-අස්හරි'],
    [/\bYusuf\s+al[- ]?Azhari\b/gi, 'යූසුෆ් අල්-අස්හරි'],
    [/\bSahih\s+al[- ]?Bukhari\b/gi, 'සහීහ් අල්-බුහාරි'],
    [/\bSahih\s+Muslim\b/gi, 'සහීහ් මුස්ලිම්'],
    [/\bSunan\s+Abu\s+Dawud\b/gi, 'සුනන් අබූ දාවූද්'],
    [/\bSunan\s+an[- ]?Nasa'?i\b/gi, 'සුනන් අන්-නසාඊ'],
    [/\bJami'?\s+at[- ]?Tirmidhi\b/gi, 'ජාමිඋත් තිර්මිදි'],
    [/\bSunan\s+Ibn\s+Majah\b/gi, 'සුනන් ඉබ්නු මාජා'],
    [/\bKutub\s+al[- ]?Sittah\b/gi, 'කුතුබ් අල්-සිත්තා'],
    [/\bQur'?an\b/gi, 'කුර්ආන්'],
    [/\bHadith\b/gi, 'හදීස්'],
    [/\bSunnah\b/gi, 'සුන්නා'],
    [/\bIsnad\b/gi, 'ඉස්නාද්'],
    [/\bRijal\b/gi, 'රිජාල්'],
    [/\bFiqh\b/gi, 'ෆික්හ්'],
    [/\bMaqasid\b/gi, 'මකාසිද්'],
    [/\bTafsir\b/gi, 'තෆ්සීර්'],
    [/\bBayan\b/gi, 'බයාන්'],
    [/\bShaykh\b/gi, 'ෂෙයික්'],
    [/\bImam\b/gi, 'ඉමාම්'],
  ],
};

function toTtsLang(lang: Lang | string | undefined): TtsNormalizeLang {
  const code = String(lang || 'en').toLowerCase();
  if (code.startsWith('ta')) return 'ta';
  if (code.startsWith('si')) return 'si';
  return 'en';
}

/** Percentages → spoken form (never "percent" English leak in ta/si). */
export function normalizePercentageForSpeech(text: string, lang: TtsNormalizeLang): string {
  return text.replace(
    /(\d{1,3}(?:[.,]\d+)?)\s*%/g,
    (_m, num: string) => {
      if (lang === 'ta') return `${num} சதவீதம்`;
      if (lang === 'si') return `${num} ප්‍රතිශතය`;
      return `${num} percent`;
    },
  );
}

/** Surah:Ayah locator → spoken form (never clock-time reading). */
export function normalizeSurahAyahForSpeech(text: string, lang: TtsNormalizeLang): string {
  return text.replace(
    /\b(?:Surah\s+)?(\d{1,3})\s*[:：]\s*(\d{1,3})\b/gi,
    (_m, surah: string, ayah: string) => {
      if (lang === 'ta') return `சூரா ${surah}, வசனம் ${ayah}`;
      if (lang === 'si') return `සූරා ${surah}, වාක්‍ය ${ayah}`;
      return `Surah ${surah}, verse ${ayah}`;
    },
  );
}

/** Collection + Hadith number → spoken (Bukhari 7563, Muslim 1907, …). */
export function normalizeHadithNumberForSpeech(text: string, lang: TtsNormalizeLang): string {
  const collectionSpoken = (raw: string): string => {
    const key = raw.toLowerCase().replace(/[^a-z]/g, '');
    if (lang === 'ta') {
      if (key.includes('bukhari') || key.includes('buhari')) return 'புகாரி';
      if (key.includes('muslim') || key.includes('muslim')) return 'முஸ்லிம்';
      if (key.includes('abudawud') || key.includes('dawud')) return 'அபூ தாவூத்';
      if (key.includes('tirmidh') || key.includes('tirmizi')) return 'திர்மிதி';
      if (key.includes('nasai') || key.includes('nasa')) return 'நஸாஈ';
      if (key.includes('majah') || key.includes('maaja')) return 'இப்னு மாஜா';
      return raw;
    }
    if (lang === 'si') {
      if (key.includes('bukhari') || key.includes('buhari')) return 'බුහාරි';
      if (key.includes('muslim')) return 'මුස්ලිම්';
      if (key.includes('abudawud') || key.includes('dawud')) return 'අබූ දාවූද්';
      if (key.includes('tirmidh') || key.includes('tirmizi')) return 'තිර්මිදි';
      if (key.includes('nasai') || key.includes('nasa')) return 'නසාඊ';
      if (key.includes('majah') || key.includes('maaja')) return 'ඉබ්නු මාජා';
      return raw;
    }
    return raw;
  };

  return text
    .replace(
      /\b(Sahih\s+al[- ]?Bukhari|Sahih\s+Muslim|Bukhari|Muslim|Abu\s+Dawud|Tirmidhi|Nasa'?i|Ibn\s+Majah)\s+(?:#|No\.?\s*|Hadith\s+)?(\d{1,5})\b/gi,
      (_m, coll: string, num: string) => {
        const name = collectionSpoken(coll);
        if (lang === 'ta') return `${name} ஹதீஸ் ${num}`;
        if (lang === 'si') return `${name} හදීස් ${num}`;
        return `${coll} Hadith ${num}`;
      },
    )
    // Already-localized collection titles from the name map.
    .replace(
      /(ஸஹீஹ்\s+அல்-புகாரி|ஸஹீஹ்\s+முஸ்லிம்|புகாரி|முஸ்லிம்)\s+(?:#|எண்\s*)?(\d{1,5})\b/g,
      (_m, coll: string, num: string) => `${coll} ஹதீஸ் ${num}`,
    )
    .replace(
      /(සහීහ්\s+අල්-බුහාරි|සහීහ්\s+මුස්ලිම්|බුහාරි|මුස්ලිම්)\s+(?:#|අංක\s*)?(\d{1,5})\b/g,
      (_m, coll: string, num: string) => `${coll} හදීස් ${num}`,
    )
    .replace(
      /\b(ஹதீஸ்|හදීස්|Hadith)\s+(?:#|No\.?\s*)?(\d{1,5})\b/gi,
      (_m, label: string, num: string) => {
        if (lang === 'ta') return `ஹதீஸ் ${num}`;
        if (lang === 'si') return `හදීස් ${num}`;
        return `${label} ${num}`;
      },
    );
}

/** Transliterate Latin Islamic names/terms into ta/si phonetic script for TTS. */
export function normalizeIslamicNamesForSpeech(text: string, lang: TtsNormalizeLang): string {
  if (lang === 'en') return text;
  let out = text;
  for (const [re, spoken] of NAME_MAP[lang]) {
    out = out.replace(re, spoken);
  }
  return out;
}

/**
 * Full TTS normalize for vernacular speech.
 * Leaves Arabic script spans intact (handled as dedicated ar-XA clips upstream).
 */
export function normalizeTextForTts(raw: string, lang: Lang | string | undefined): string {
  const target = toTtsLang(lang);
  let text = String(raw || '');
  if (!text.trim()) return '';

  // Protect Arabic spans so number rewrites do not touch them.
  const arabicHold: string[] = [];
  text = text.replace(/[\u0600-\u06FF][\u0600-\u06FF\s\u064B-\u065F\u0670]*[\u0600-\u06FF]?/g, match => {
    if (!ARABIC_SCRIPT_RE.test(match)) return match;
    const token = `\u0000ARAB${arabicHold.length}\u0000`;
    arabicHold.push(match);
    return token;
  });

  // Names first so "Sahih al-Bukhari 7563" keeps the full collection title,
  // then Surah:Ayah / Hadith / percentage speech (never clock-time).
  text = normalizeIslamicNamesForSpeech(text, target);
  text = normalizeSurahAyahForSpeech(text, target);
  text = normalizeHadithNumberForSpeech(text, target);
  text = normalizePercentageForSpeech(text, target);

  text = text.replace(/\u0000ARAB(\d+)\u0000/g, (_m, idx: string) => arabicHold[Number(idx)] ?? '');
  return text.replace(/\s+/g, ' ').trim();
}

export type SpeechClipKind = 'arabic' | 'vernacular';

export interface SpeechClipPart {
  kind: SpeechClipKind;
  text: string;
}

/**
 * Split mixed prose so Arabic script blocks become dedicated clips
 * (spoken with ar-XA before the vernacular translation that follows).
 */
export function splitArabicAndVernacular(raw: string): SpeechClipPart[] {
  const text = String(raw || '').trim();
  if (!text) return [];
  if (!ARABIC_SCRIPT_RE.test(text)) {
    return [{ kind: 'vernacular', text }];
  }

  const parts: SpeechClipPart[] = [];
  // Match contiguous Arabic (letters + tashkeel + Arabic punctuation) runs.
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

/** Count authentic Arabic verse/hadith blocks in a script body. */
export function countArabicScriptBlocks(texts: readonly string[]): number {
  let n = 0;
  for (const text of texts) {
    for (const part of splitArabicAndVernacular(text)) {
      if (part.kind === 'arabic' && part.text.length >= 8) n += 1;
    }
  }
  return n;
}
