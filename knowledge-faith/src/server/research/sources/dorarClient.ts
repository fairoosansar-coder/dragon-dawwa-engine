/**
 * Dorar.net Hadith API client for Agents 02 (Hadith) & 03 (Isnad/Rijal).
 * Primary endpoint: https://dorar.net/dorar_api.json?skey=... (override via DORAR_API_URL).
 * Parses Arabic matn, Rawi, book/number, and حكم المحدث; flags fabricated/weak citations.
 */

import { UpstreamError } from '../../http.ts';

export const DORAR_DEFAULT_API_URL = 'https://dorar.net/dorar_api.json';

export type DorarGradeFlag = 'authentic' | 'hasan' | 'weak' | 'fabricated' | 'unknown';

export interface DorarHadithHit {
  arabic: string;
  rawi: string | null;
  muhaddith: string | null;
  book: string | null;
  number: string | null;
  grade: string | null;
  gradeFlag: DorarGradeFlag;
  citationFlags: string[];
  sourceUrl: string;
  provider: 'dorar';
}

export interface DorarSearchResult {
  ok: boolean;
  query: string;
  hits: DorarHadithHit[];
  detail: string;
  liveCallMade: boolean;
  fabricatedCitationWarnings: string[];
}

export interface DorarClientPorts {
  fetchImpl?: typeof fetch;
  apiUrl?: string;
  /** Injected results for NODE_TEST_CONTEXT unit tests. */
  fixtureHits?: DorarHadithHit[];
}

/** Well-known fabricated / misattributed reports seekers often cite. */
const FABRICATED_MATN_PATTERNS: Array<{ re: RegExp; label: string }> = [
  {
    re: /seek\s+knowledge\s+(?:even\s+)?(?:unto|to)\s+china|اطلبوا\s*العلم\s*ولو\s*بالصين/iu,
    label: 'Fabricated: “Seek knowledge even unto China” is not an authentic Prophetic report',
  },
  {
    re: /حب\s*الوطن\s*من\s*الإيمان|love\s+of\s+(?:one'?s\s+)?country\s+is\s+(?:part\s+of\s+)?faith/iu,
    label: 'Fabricated: “Love of one’s country is part of faith” is not authentic',
  },
  {
    re: /الدين\s*المعاملة|religion\s+is\s+(?:all\s+)?(?:about\s+)?(?:good\s+)?treatment/iu,
    label: 'Unverified / often misattributed: “Religion is good treatment” — do not cite as Sahih without Dorar grade',
  },
];

/** Impossible or famously fake Bukhari-style locators. */
const FAKE_LOCATOR_PATTERNS: Array<{ re: RegExp; label: string }> = [
  {
    re: /\b(?:sahih\s+)?(?:al[- ]?)?bukhari\s*(?:#|no\.?|number)?\s*7999\b/iu,
    label: 'Fabricated locator: Bukhari 7999 does not exist (Sahih al-Bukhari ends ~7563)',
  },
  {
    re: /\b(?:sahih\s+)?(?:al[- ]?)?bukhari\s*(?:#|no\.?|number)?\s*(?:[89]\d{3}|7[6-9]\d{2})\b/iu,
    label: 'Suspect Bukhari number outside the known Sahih al-Bukhari range',
  },
];

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

export function classifyDorarGrade(grade: string | null | undefined): DorarGradeFlag {
  const g = String(grade || '').trim();
  if (!g) return 'unknown';
  // Negated authenticity first — "ليس بصحيح" / "غير صحيح" / "غير ثابت" must never match as authentic.
  if (
    /ليس\s*ب?صحيح|غير\s*صحيح|لا\s*يصح|ليس\s*ب?ثابت|غير\s*ثابت|لا\s*يثبت|not\s+authentic|not\s+sahih|unauthentic/i.test(g)
  ) {
    return 'weak';
  }
  if (/موضوع|مكذوب|fabricat|forged|false/i.test(g)) return 'fabricated';
  const hasWeak = /ضعيف|واهي|منكر|مطروح|weak|da['’]?if/i.test(g);
  const hasAuthentic = /صحيح|sahih|authentic|ثابت/i.test(g);
  // Compound / conflicting judgments (e.g. ضعيف with صحيح in the explanation) → unknown.
  if (hasWeak && hasAuthentic) return 'unknown';
  if (/ضعيف\s*جدا|واهي|منكر|مطروح|weak|da['’]?if/i.test(g)) return 'weak';
  if (hasWeak) return 'weak';
  if (/حسن|hasan/i.test(g) && !hasAuthentic) return 'hasan';
  if (hasAuthentic) return 'authentic';
  return 'unknown';
}

export function detectFabricatedCitationWarnings(text: string): string[] {
  const hay = String(text || '');
  const out: string[] = [];
  for (const row of FABRICATED_MATN_PATTERNS) {
    if (row.re.test(hay)) out.push(row.label);
  }
  for (const row of FAKE_LOCATOR_PATTERNS) {
    if (row.re.test(hay)) out.push(row.label);
  }
  return [...new Set(out)];
}

function fieldFromBlock(block: string, labels: string[]): string | null {
  for (const label of labels) {
    const re = new RegExp(
      `${label}\\s*[:：]\\s*([^|\\n<]+)`,
      'iu',
    );
    const m = block.match(re);
    if (m?.[1]?.trim()) return decodeBasicEntities(m[1].trim());
  }
  return null;
}

/** Parse Dorar HTML-in-JSON `ahadith.result` into structured hits. */
export function parseDorarHtmlResult(html: string, sourceUrl: string): DorarHadithHit[] {
  const raw = String(html || '');
  if (!raw.trim()) return [];
  // Split on hadith containers; filtering already drops the empty prefix before the first
  // adjacent <div class="hadith"> — do not also slice(1) or the first report is lost.
  const chunks = raw
    .split(/<(?:div|li)[^>]*(?:class|id)=["'][^"']*(?:hadith|hadeeth|result)[^"']*["'][^>]*>/i)
    .map(part => part.trim())
    .filter(part => part.length > 40);
  const blocks = chunks.length > 0 ? chunks : [raw];
  const hits: DorarHadithHit[] = [];
  for (const block of blocks) {
    const plain = stripTags(block);
    if (plain.length < 24) continue;
    const arabicMatch = plain.match(/[\u0600-\u06FF][^]*?(?=\s*(?:الراوي|المحدث|المصدر|الصفحة|خلاصة)|$)/u);
    const arabic = (arabicMatch?.[0] || plain).trim().slice(0, 1200);
    if (!/[\u0600-\u06FF]/.test(arabic)) continue;
    const rawi = fieldFromBlock(plain, ['الراوي', 'Rawi', 'Narrator']);
    const muhaddith = fieldFromBlock(plain, ['المحدث', 'Muhaddith']);
    const book = fieldFromBlock(plain, ['المصدر', 'Source', 'Book']);
    const number = fieldFromBlock(plain, ['الصفحة أو الرقم', 'الصفحة او الرقم', 'الرقم', 'Number', 'Page']);
    const grade = fieldFromBlock(plain, ['خلاصة حكم المحدث', 'حكم المحدث', 'Grade']);
    const gradeFlag = classifyDorarGrade(grade);
    const citationFlags = detectFabricatedCitationWarnings(
      [arabic, rawi, book, number, grade].filter(Boolean).join(' | '),
    );
    if (gradeFlag === 'fabricated' || gradeFlag === 'weak') {
      citationFlags.push(
        gradeFlag === 'fabricated'
          ? `Dorar grade marks this report fabricated/موضوع: ${grade}`
          : `Dorar grade marks this report weak/ضعيف: ${grade}`,
      );
    }
    hits.push({
      arabic,
      rawi,
      muhaddith,
      book,
      number,
      grade,
      gradeFlag,
      citationFlags: [...new Set(citationFlags)],
      sourceUrl,
      provider: 'dorar',
    });
    if (hits.length >= 6) break;
  }
  return hits;
}

function resolveApiUrl(ports?: DorarClientPorts): string {
  const fromPorts = ports?.apiUrl?.trim();
  const fromEnv = (process.env.DORAR_API_URL || '').trim();
  return fromPorts || fromEnv || DORAR_DEFAULT_API_URL;
}

function underTest(): boolean {
  return process.env.NODE_TEST_CONTEXT != null || process.env.NODE_ENV === 'test';
}

export async function searchDorarHadith(
  query: string,
  signal?: AbortSignal,
  ports: DorarClientPorts = {},
): Promise<DorarSearchResult> {
  const phrase = String(query || '').trim().slice(0, 240);
  const fabricatedCitationWarnings = detectFabricatedCitationWarnings(phrase);
  if (!phrase) {
    return {
      ok: false,
      query: '',
      hits: [],
      detail: 'Empty Dorar query.',
      liveCallMade: false,
      fabricatedCitationWarnings,
    };
  }

  if (ports.fixtureHits) {
    return {
      ok: true,
      query: phrase,
      hits: ports.fixtureHits,
      detail: `Fixture Dorar hits=${ports.fixtureHits.length}`,
      liveCallMade: false,
      fabricatedCitationWarnings,
    };
  }

  if (underTest() && !ports.fetchImpl) {
    return {
      ok: true,
      query: phrase,
      hits: [],
      detail: 'Dorar live HTTP skipped under NODE_TEST_CONTEXT (inject fixtureHits / fetchImpl).',
      liveCallMade: false,
      fabricatedCitationWarnings,
    };
  }

  const apiUrl = resolveApiUrl(ports);
  let url: URL;
  try {
    url = new URL(apiUrl);
  } catch {
    return {
      ok: false,
      query: phrase,
      hits: [],
      detail: `Invalid DORAR_API_URL: ${apiUrl}`,
      liveCallMade: false,
      fabricatedCitationWarnings,
    };
  }
  if (!url.searchParams.has('skey')) url.searchParams.set('skey', phrase);
  const fetchImpl = ports.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      signal: signal
        ? (typeof AbortSignal.any === 'function'
          ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
          : signal)
        : AbortSignal.timeout(12_000),
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'DragonDawwa/1.0 (+research; dorar primary hadith)',
      },
    });
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    return {
      ok: false,
      query: phrase,
      hits: [],
      detail: `Dorar request failed: ${err instanceof Error ? err.message : 'network error'}`,
      liveCallMade: true,
      fabricatedCitationWarnings,
    };
  }

  const contentType = response.headers.get('content-type') || '';
  const bodyText = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      query: phrase,
      hits: [],
      detail: `Dorar returned HTTP ${response.status}.`,
      liveCallMade: true,
      fabricatedCitationWarnings,
    };
  }
  if (/text\/html/i.test(contentType) && /cloudflare|attention required|captcha/i.test(bodyText)) {
    return {
      ok: false,
      query: phrase,
      hits: [],
      detail: 'Dorar blocked by upstream Cloudflare challenge; no HTML was treated as Hadith evidence.',
      liveCallMade: true,
      fabricatedCitationWarnings,
    };
  }

  let html = '';
  try {
    const json = JSON.parse(bodyText) as {
      ahadith?: { result?: unknown };
      result?: unknown;
      data?: unknown;
    };
    if (typeof json?.ahadith?.result === 'string') html = json.ahadith.result;
    else if (typeof json?.result === 'string') html = json.result;
    else if (typeof json?.data === 'string') html = json.data;
    else html = bodyText;
  } catch {
    html = bodyText;
  }

  const hits = parseDorarHtmlResult(html, url.toString());
  for (const hit of hits) {
    hit.citationFlags = [...new Set([...fabricatedCitationWarnings, ...hit.citationFlags])];
  }
  return {
    ok: true,
    query: phrase,
    hits,
    detail: hits.length
      ? `Dorar opened ${hits.length} Hadith hit(s).`
      : 'Dorar returned no parseable Hadith hits.',
    liveCallMade: true,
    fabricatedCitationWarnings,
  };
}

export function formatDorarEvidenceLines(result: DorarSearchResult): string[] {
  const lines: string[] = [];
  for (const warn of result.fabricatedCitationWarnings) {
    lines.push(`CITATION FLAG (Dorar / seeker ask): ${warn}`);
  }
  for (const hit of result.hits.slice(0, 5)) {
    const locator = [hit.book, hit.number].filter(Boolean).join(' #');
    lines.push(
      `Dorar Hadith: Arabic=${hit.arabic.slice(0, 280)} | Rawi=${hit.rawi || '—'} | Muhaddith=${hit.muhaddith || '—'} | ${locator || 'book/number —'} | حكم المحدث=${hit.grade || '—'} (${hit.gradeFlag})`,
    );
    for (const flag of hit.citationFlags) {
      lines.push(`  · FLAG: ${flag}`);
    }
  }
  if (!result.ok && result.detail) {
    lines.push(`Dorar status: ${result.detail}`);
  }
  return lines;
}

/** Convenience throw helper when callers want hard failures. */
export function assertDorarOk(result: DorarSearchResult): void {
  if (!result.ok && result.liveCallMade) {
    throw new UpstreamError(result.detail || 'Dorar unavailable.', 502);
  }
}
