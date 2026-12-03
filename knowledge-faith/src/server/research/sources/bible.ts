/**
 * Christianity — permitted Bible adapter.
 * Prefers API.Bible when API_BIBLE_KEY is set; otherwise uses bible-api.com for a
 * documented public World English Bible edition, or fixtures in test mode.
 * Records book, chapter, verse range, translation, and canon. Doctrine notes stay
 * denominationally attributed and are never invented as consensus.
 */

import { createHash } from 'node:crypto';
import type { ComparativeEvidenceRecord } from '../../../shared/research/comparative.ts';
import type { AdapterFetchResult, PrimaryTextQuery, TraditionSourceAdapter } from './types.ts';
import { missingEditionResult, unavailableResult } from './types.ts';

const CHECKED_ON = '2026-12-02';

export const BIBLE_SOURCE_RIGHTS = {
  source: 'API.Bible (preferred) / bible-api.com World English Bible',
  conditions:
    'Use only permitted editions. Record book, chapter, verse range, translation, and canon. Denominational doctrine documents require official attribution. Full-text storage and narration follow edition licences; when restricted, store excerpt + canonical link only.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: false,
  narrationReuseAllowed: false,
  canonicalUrl: 'https://scripture.api.bible/',
} as const;

/** Public-domain WEB edition id on API.Bible. */
export const WEB_BIBLE_ID = '9879dbb7cfe39e4d-01';

/** Public-domain English editions: narration + paraphrase permitted with attribution. */
export function isPublicDomainBibleEdition(editionOrId: string | null | undefined): boolean {
  const s = String(editionOrId ?? '').toLowerCase();
  if (!s) return false;
  if (s.includes(WEB_BIBLE_ID.toLowerCase())) return true;
  if (/\bweb\b|world english bible/.test(s)) return true;
  if (/\bkjv\b|king james/.test(s)) return true;
  if (/\basv\b|american standard/.test(s)) return true;
  return false;
}

export function rightsForBibleEdition(
  editionOrId: string | null | undefined,
  canonicalUrl?: string | null,
): {
  source: string;
  conditions: string;
  generatedWork: boolean;
  checkedOn: string;
  attributionRequired: boolean;
  fullTextStorageAllowed: boolean;
  narrationReuseAllowed: boolean;
  canonicalUrl: string | null;
  license: string | null;
} {
  const pd = isPublicDomainBibleEdition(editionOrId);
  return {
    source: BIBLE_SOURCE_RIGHTS.source,
    generatedWork: BIBLE_SOURCE_RIGHTS.generatedWork,
    checkedOn: BIBLE_SOURCE_RIGHTS.checkedOn,
    attributionRequired: BIBLE_SOURCE_RIGHTS.attributionRequired,
    fullTextStorageAllowed: pd,
    narrationReuseAllowed: pd,
    // paraphrasePermitted for PD editions is expressed via narrationReuseAllowed + conditions.
    license: pd ? 'PublicDomain' : null,
    canonicalUrl: canonicalUrl ?? BIBLE_SOURCE_RIGHTS.canonicalUrl,
    conditions: pd
      ? 'Public-domain English Bible edition (WEB / KJV / ASV). Full-text storage, narration, and localized summary/explanation permitted with attribution. Denominational doctrine is not inferred from the verse alone.'
      : BIBLE_SOURCE_RIGHTS.conditions,
  };
}

const BOOK_ALIASES: Record<string, string> = {
  genesis: 'GEN', exodus: 'EXO', leviticus: 'LEV', numbers: 'NUM', deuteronomy: 'DEU',
  matthew: 'MAT', mark: 'MRK', luke: 'LUK', john: 'JHN', acts: 'ACT',
  romans: 'ROM', '1corinthians': '1CO', '2corinthians': '2CO', galatians: 'GAL',
  ephesians: 'EPH', philippians: 'PHP', colossians: 'COL', hebrews: 'HEB',
  james: 'JAS', '1peter': '1PE', '2peter': '2PE', '1john': '1JN', revelation: 'REV',
  psalms: 'PSA', psalm: 'PSA', isaiah: 'ISA', micah: 'MIC',
};

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

export function parseBibleLocator(text: string): { book: string; chapter: number; verseStart: number; verseEnd: number; raw: string } | null {
  // Scan every word+chapter:verse candidate and keep the first recognized Bible book.
  // Otherwise “Gita 2:47 … Micah 6:8” would wrongly bind to “Gita”.
  const re = /\b((?:1|2|3)?\s?[A-Za-z]+)\s+(\d{1,3})\s*:\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const bookKey = m[1]!.replace(/\s+/g, '').toLowerCase();
    const book = BOOK_ALIASES[bookKey];
    if (!book) continue;
    const chapter = Number(m[2]);
    const verseStart = Number(m[3]);
    const verseEnd = m[4] ? Number(m[4]) : verseStart;
    if (![chapter, verseStart, verseEnd].every(n => Number.isInteger(n) && n > 0)) continue;
    return {
      book,
      chapter,
      verseStart,
      verseEnd,
      raw: `${m[1]} ${chapter}:${verseStart}${verseEnd !== verseStart ? `-${verseEnd}` : ''}`,
    };
  }
  return null;
}

/** Only Micah 6:8 has fixture text — never relabel that text under a different locator. */
const FIXTURE_MICAH = { book: 'MIC', chapter: 6, verseStart: 8, verseEnd: 8, raw: 'Micah 6:8' } as const;

export function bibleFixtureRecords(query: PrimaryTextQuery): ComparativeEvidenceRecord[] {
  const now = new Date().toISOString();
  const loc = parseBibleLocator(query.locatorHint ?? query.question);
  if (loc && !(loc.book === 'MIC' && loc.chapter === 6 && loc.verseStart === 8)) {
    // Honest missing fixture — do not paste Micah wording under John 3:16 etc.
    return [];
  }
  const resolved = loc ?? FIXTURE_MICAH;
  const translation =
    query.language === 'ta'
      ? 'மனுஷனே, நன்மை இன்னதென்று அவர் உனக்கு அறிவித்திருக்கிறார்; நியாயம்செய்து, கிருபையில் பிரியமாயிருந்து, உன் தேவனுக்கு முன்பாக மனத்தாழ்மையாய் நடப்பதை அல்லாமல் வேறே எதைக் கர்த்தர் உன்னிடத்தில் கேட்கிறார்?'
      : query.language === 'si'
        ? 'මනුෂ්‍යය, යහපත් දේ කුමක්දැයි ඔහු ඔබට පෙන්වා ඇත. යුක්තිය කිරීමත්, කරුණාවට ප්‍රිය වීමත්, ඔබේ දෙවියන් වහන්සේ ඉදිරියේ යටහත්කමින් යාමත් මිස යෙහෝවා ඔබෙන් ඉල්ලන්නේ වෙන කුමක්ද?'
        : 'He has told you, O man, what is good; and what does the LORD require of you but to do justice, and to love kindness, and to walk humbly with your God?';
  return [
    {
      id: `christianity:bible:${resolved.book}.${resolved.chapter}.${resolved.verseStart}:web-fixture`,
      tradition: 'christianity',
      school: 'Protestant canon (fixture)',
      work: 'Bible',
      locator: resolved.raw,
      edition: 'World English Bible (fixture)',
      translatorOrAuthor: 'World English Bible',
      language: query.language,
      sourceClass: 'translation',
      canonicalUrl: `https://bible-api.com/${encodeURIComponent(resolved.raw)}`,
      retrievedAt: now,
      revisionOrDigest: digest(translation),
      permittedExcerpt: translation,
      context: 'Fixture Bible passage for Micah 6:8 only. Canon noted as Protestant for the WEB edition.',
      rights: rightsForBibleEdition(
        'World English Bible (fixture)',
        `https://bible-api.com/${encodeURIComponent(resolved.raw)}`,
      ),
      originalText: null,
      translationText: translation,
    },
  ];
}

async function fetchBibleApiCom(locator: string, signal?: AbortSignal): Promise<{ text: string; translation: string; url: string } | null> {
  const url = `https://bible-api.com/${encodeURIComponent(locator)}?translation=web`;
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const body = (await res.json()) as { text?: string; translation_name?: string; reference?: string };
  const text = String(body.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return { text, translation: body.translation_name ?? 'World English Bible', url };
}

async function fetchApiBible(
  loc: { book: string; chapter: number; verseStart: number; verseEnd: number },
  apiKey: string,
  bibleId: string,
  signal?: AbortSignal,
): Promise<{ text: string; translation: string; url: string } | null> {
  const headers = { 'api-key': apiKey, Accept: 'application/json' };
  // Multi-verse ranges: passages endpoint returns the full span (avoids mid-verse truncation).
  if (loc.verseStart !== loc.verseEnd) {
    const passageId = `${loc.book}.${loc.chapter}.${loc.verseStart}-${loc.book}.${loc.chapter}.${loc.verseEnd}`;
    const passageUrl =
      `https://api.scripture.api.bible/v1/bibles/${encodeURIComponent(bibleId)}/passages/${encodeURIComponent(passageId)}`
      + `?content-type=text&include-notes=false&include-titles=false`;
    const passageRes = await fetch(passageUrl, { signal, headers });
    if (passageRes.ok) {
      const body = (await passageRes.json()) as { data?: { content?: string } };
      const text = String(body.data?.content ?? '').replace(/\s+/g, ' ').trim();
      if (text) {
        return { text, translation: bibleId, url: 'https://scripture.api.bible/' };
      }
    }
  }
  const verseId =
    loc.verseStart === loc.verseEnd
      ? `${loc.book}.${loc.chapter}.${loc.verseStart}`
      : `${loc.book}.${loc.chapter}.${loc.verseStart}-${loc.book}.${loc.chapter}.${loc.verseEnd}`;
  const url = `https://api.scripture.api.bible/v1/bibles/${encodeURIComponent(bibleId)}/verses/${encodeURIComponent(verseId)}?content-type=text&include-notes=false&include-titles=false`;
  const res = await fetch(url, { signal, headers });
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: { content?: string; reference?: string; bibleId?: string } };
  const text = String(body.data?.content ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    text,
    translation: bibleId,
    url: `https://scripture.api.bible/`,
  };
}

/** When API_BIBLE_ID is unset, discover a usable English bibleId from API.Bible. */
async function discoverApiBibleId(apiKey: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch('https://api.scripture.api.bible/v1/bibles', {
      signal,
      headers: { 'api-key': apiKey, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      data?: Array<{ id?: string; abbr?: string; name?: string; language?: { id?: string; name?: string } }>;
    };
    const list = body.data ?? [];
    if (!list.length) return null;
    // Only English editions — otherwise return null so bible-api.com WEB fallback runs.
    // Never pick a Spanish/etc. edition and later label the record language as "en".
    const english = list.filter(b => {
      const lang = String(b.language?.id ?? b.language?.name ?? '').toLowerCase();
      return lang === 'eng' || lang.startsWith('en');
    });
    if (!english.length) return null;
    const preferred = english.find(b => String(b.id ?? '') === WEB_BIBLE_ID)
      ?? english.find(b => /web|world english/i.test(`${b.abbr ?? ''} ${b.name ?? ''}`))
      ?? english.find(b => /kjv|asv/i.test(`${b.abbr ?? ''} ${b.name ?? ''}`))
      ?? english.find(b => /bsb|nasb|csb|niv/i.test(`${b.abbr ?? ''} ${b.name ?? ''}`))
      ?? english[0];
    return preferred?.id ?? null;
  } catch {
    // Network/JSON failures must not skip the bible-api.com WEB fallback.
    return null;
  }
}

export function createBibleAdapter(opts?: {
  apiKey?: string | null;
  bibleId?: string | null;
  fetchImpl?: typeof fetch;
}): TraditionSourceAdapter {
  const apiKey = opts?.apiKey ?? process.env.API_BIBLE_KEY ?? null;
  // null/undefined means "discover dynamically"; empty string is treated as unset too.
  const configuredBibleId = opts?.bibleId ?? process.env.API_BIBLE_ID ?? null;
  let cachedBibleId: string | null = configuredBibleId && String(configuredBibleId).trim()
    ? String(configuredBibleId).trim()
    : null;
  return {
    tradition: 'christianity',
    providerId: 'bible',
    displayName: 'Permitted Bible editions',
    rights: { ...BIBLE_SOURCE_RIGHTS },
    async fetchPrimary(query) {
      if (query.fixtureMode) {
        const records = bibleFixtureRecords(query);
        if (!records.length) {
          return missingEditionResult(
            'bible',
            parseBibleLocator(query.locatorHint ?? query.question)?.raw ?? 'requested passage',
            'No fixture text exists for this Bible locator. Micah 6:8 wording was not relabelled under another reference.',
          );
        }
        return {
          availability: 'simulated',
          records,
          detail: 'Simulated Bible primary text (fixture). Not a live API.Bible / bible-api.com call.',
          provider: 'bible',
          liveCallMade: false,
        };
      }
      const loc = parseBibleLocator(query.locatorHint ?? query.question);
      if (!loc) {
        return missingEditionResult(
          'bible',
          'unspecified',
          'No book/chapter/verse locator could be resolved. Provide an explicit Bible reference; thematic discovery alone does not open an edition.',
        );
      }
      const signal = query.signal ?? AbortSignal.timeout(15_000);
      const now = new Date().toISOString();
      try {
        let opened: { text: string; translation: string; url: string } | null = null;
        if (apiKey) {
          try {
            if (!cachedBibleId) {
              // Prefer the known public-domain WEB id before discovery.
              cachedBibleId = WEB_BIBLE_ID;
              const webTry = await fetchApiBible(loc, apiKey, cachedBibleId, signal);
              if (webTry) {
                opened = webTry;
              } else {
                cachedBibleId = await discoverApiBibleId(apiKey, signal);
                if (cachedBibleId) {
                  opened = await fetchApiBible(loc, apiKey, cachedBibleId, signal);
                }
              }
            } else {
              opened = await fetchApiBible(loc, apiKey, cachedBibleId, signal);
            }
          } catch {
            // Discovery or API.Bible verse fetch threw — fall through to WEB.
            opened = null;
          }
        }
        if (!opened) {
          opened = await fetchBibleApiCom(loc.raw, signal);
        }
        if (!opened) {
          return {
            ...missingEditionResult('bible', loc.raw),
            liveCallMade: true,
          };
        }
        const rights = rightsForBibleEdition(opened.translation, opened.url);
        // Never mid-truncate PD passages (e.g. Luke 10:25-37). Restricted editions stay excerpted.
        const permittedExcerpt = rights.narrationReuseAllowed
          ? opened.text.trim()
          : opened.text.slice(0, 1200);
        const editionLabel =
          opened.translation === WEB_BIBLE_ID || /web|world english/i.test(opened.translation)
            ? `World English Bible (${WEB_BIBLE_ID})`
            : opened.translation;
        const record: ComparativeEvidenceRecord = {
          id: `christianity:bible:${loc.book}.${loc.chapter}.${loc.verseStart}:${digest(opened.translation)}`,
          tradition: 'christianity',
          school: 'Canon as published by the selected edition',
          work: 'Bible',
          locator: loc.raw,
          edition: editionLabel,
          translatorOrAuthor: editionLabel,
          language: 'en',
          sourceClass: 'translation',
          canonicalUrl: opened.url,
          retrievedAt: now,
          revisionOrDigest: digest(opened.text),
          permittedExcerpt,
          context: rights.narrationReuseAllowed
            ? 'Opened from a public-domain Bible edition (WEB/KJV/ASV). Narration and localized summary permitted with attribution. Denominational doctrine is not inferred from this verse alone.'
            : 'Opened from a permitted Bible edition. Narration reuse not permitted for this source — cite + localized summary only. Denominational doctrine is not inferred from this verse alone.',
          rights,
          originalText: null,
          translationText: opened.text,
        };
        return {
          availability: 'live',
          records: [record],
          detail: `Opened Bible ${loc.raw} (${opened.translation}).`,
          provider: 'bible',
          liveCallMade: true,
        };
      } catch (err) {
        return unavailableResult('bible', err instanceof Error ? err.message : 'Bible adapter failed.');
      }
    },
  };
}
