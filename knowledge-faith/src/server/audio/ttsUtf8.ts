/**
 * UTF-8 byte budgets for Cloud TTS / Gemini-TTS.
 * Tamil/Sinhala code points are often 3 bytes — char-only slicers overshoot.
 */

/** Classic Google Cloud TTS sync input budget (~5k) with headroom. */
export const GOOGLE_TTS_MAX_INPUT_BYTES = 4500;

/**
 * Gemini-TTS (Cloud) caps each of `input.text` / `input.prompt` at 4,000 bytes.
 * Keep a safety margin under that hard ceiling.
 */
export const GEMINI_CLOUD_TTS_MAX_INPUT_BYTES = 3600;

/** Char-budget soft cap used when providers quote limits in characters. */
export const STUDIO_TTS_MAX_CHARS = 2800;

/** Byte-aware trim — never overshoot Gemini-TTS / Cloud TTS UTF-8 ceilings. */
export function truncateUtf8Bytes(text: string, maxBytes: number): string {
  const cleaned = String(text || '').trim();
  if (!cleaned) return '';
  const enc = new TextEncoder();
  if (enc.encode(cleaned).byteLength <= maxBytes) return cleaned;
  let lo = 1;
  let hi = cleaned.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (enc.encode(cleaned.slice(0, mid)).byteLength <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return cleaned.slice(0, Math.max(1, lo)).trim();
}

/**
 * Byte-aware splitter for Google Cloud / Gemini-TTS sync limits.
 * Optional `serialize` measures the final request payload (e.g. SSML) so expansion
 * from breath marks / XML escapes cannot exceed the provider byte ceiling.
 */
export function chunkSpeechForGoogleTts(
  raw: string,
  maxBytes = GOOGLE_TTS_MAX_INPUT_BYTES,
  serialize?: (plain: string) => string,
): string[] {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const enc = new TextEncoder();
  const measure = (plain: string): number => {
    const payload = serialize ? serialize(plain) : plain;
    return enc.encode(payload || plain).byteLength;
  };
  if (measure(cleaned) <= maxBytes) return [cleaned];

  const chunks: string[] = [];
  let remaining = cleaned;
  while (remaining) {
    if (measure(remaining) <= maxBytes) {
      chunks.push(remaining);
      break;
    }
    let lo = 1;
    let hi = remaining.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (measure(remaining.slice(0, mid)) <= maxBytes) lo = mid;
      else hi = mid - 1;
    }
    let cut = Math.max(1, lo);
    // If even a single grapheme cluster overshoots after serialize, hard-cut by plain bytes.
    if (cut <= 1 && measure(remaining.slice(0, 1)) > maxBytes) {
      cut = Math.max(1, truncateUtf8Bytes(remaining, Math.max(32, Math.floor(maxBytes / 2))).length);
    }
    const window = remaining.slice(0, cut);
    const breakAt = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
      window.lastIndexOf('। '),
      window.lastIndexOf('... '),
      window.lastIndexOf(' '),
    );
    if (breakAt > cut * 0.4) cut = breakAt + 1;
    const piece = remaining.slice(0, cut).trim();
    if (!piece) {
      chunks.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).trim();
      continue;
    }
    chunks.push(piece);
    remaining = remaining.slice(cut).trim();
  }
  return chunks.filter(Boolean);
}

/** Truncate plain speech so serialize(plain) stays under maxBytes. */
export function truncateSpeechForSerializedUtf8(
  raw: string,
  maxBytes: number,
  serialize: (plain: string) => string,
): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const chunks = chunkSpeechForGoogleTts(cleaned, maxBytes, serialize);
  return chunks[0] || '';
}
