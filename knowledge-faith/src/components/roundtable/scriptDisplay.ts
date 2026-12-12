const ARABIC_RE = /[\u0600-\u06FF]/;
const TAMIL_RE = /[\u0B80-\u0BFF]/;
const SINHALA_RE = /[\u0D80-\u0DFF]/;

export function containsArabicScript(text: string): boolean {
  return ARABIC_RE.test(text || '');
}

export function containsTamilScript(text: string): boolean {
  return TAMIL_RE.test(text || '');
}

export function containsSinhalaScript(text: string): boolean {
  return SINHALA_RE.test(text || '');
}

/** Vernacular lang for LTR teleprompter blocks — never Arabic. */
export function vernacularLang(text: string): 'ta' | 'si' | 'en' {
  if (containsTamilScript(text)) return 'ta';
  if (containsSinhalaScript(text)) return 'si';
  return 'en';
}

/**
 * Split Arabic vs vernacular spans for teleprompter verse cards.
 * Arabic → dedicated dir=rtl lang=ar gold blocks; Tamil/Sinhala/English → dir=ltr.
 * Never mixes scripts on the same line/block.
 */
export function splitArabicSpans(text: string): Array<{ arabic: boolean; text: string }> {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const parts: Array<{ arabic: boolean; text: string }> = [];
  let buf = '';
  let arabic = ARABIC_RE.test(raw[0] || '');
  for (const ch of raw) {
    // Keep Arabic punctuation/spaces attached to Arabic runs; vernacular scripts stay LTR.
    const isAr = ARABIC_RE.test(ch) || (arabic && /\s|[،؛؟.!…«»]/.test(ch));
    if (isAr === arabic) {
      buf += ch;
    } else {
      if (buf.trim()) parts.push({ arabic, text: buf.trim() });
      buf = ch;
      arabic = ARABIC_RE.test(ch);
    }
  }
  if (buf.trim()) parts.push({ arabic, text: buf.trim() });
  return parts.length ? parts : [{ arabic: false, text: raw }];
}
