const ARABIC_RE = /[\u0600-\u06FF]/;

export function containsArabicScript(text: string): boolean {
  return ARABIC_RE.test(text || '');
}

/** Split Arabic vs vernacular spans for Bayan verse cards / gold resonance. */
export function splitArabicSpans(text: string): Array<{ arabic: boolean; text: string }> {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const parts: Array<{ arabic: boolean; text: string }> = [];
  let buf = '';
  let arabic = ARABIC_RE.test(raw[0] || '');
  for (const ch of raw) {
    const isAr = ARABIC_RE.test(ch) || (arabic && /\s|[،؛؟.!…]/.test(ch));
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
