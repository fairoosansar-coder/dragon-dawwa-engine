/**
 * Hinduism — IIT Kanpur Heritage Scripture Server / permitted primary text adapter.
 * Records work, section, verse, translator, commentator, and school.
 * Transliteration is never presented as translation.
 */

import { createHash } from 'node:crypto';
import type { ComparativeEvidenceRecord } from '../../../shared/research/comparative.ts';
import type { AdapterFetchResult, PrimaryTextQuery, TraditionSourceAdapter } from './types.ts';
import { missingEditionResult, unavailableResult } from './types.ts';

const CHECKED_ON = '2026-12-03';

export const HINDU_SOURCE_RIGHTS = {
  source: 'IIT Kanpur Heritage / Gita Supersite (where covered) + permitted editions',
  conditions:
    'Check actual API delivery and rights for every edition. Record work, section, verse, translator, commentator, and school. Distinguish transliteration from translation and published scholarship from AI drafts. When full-text storage is restricted, keep excerpt + canonical link.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: false,
  narrationReuseAllowed: false,
  canonicalUrl: 'https://heritage.iitk.ac.in/',
} as const;

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

export interface GitaLocator {
  chapter: number;
  verse: number | null;
  raw: string;
  /** When true, the chapter/verse is outside Bhagavad Gita bounds (1–18). */
  knownMissing?: boolean;
}

/**
 * Parse Bhagavad Gita style locators: "BG 2.47", "Gita 2:47", "Bhagavad Gita 2.47",
 * "Chapter 25 of the Bhagavad Gita", "Bhagavad Gita Chapter 18".
 * Out-of-range chapters are returned with knownMissing — never silently dropped for keyword fallback.
 */
export function parseGitaLocator(text: string): GitaLocator | null {
  const normalised = text.replace(/\s+/g, ' ').trim();
  // Explicit chapter+verse first (incl. “Chapter 2, verse 47” / “Gita 2.47”).
  // Reverse-order: optional comma + whitespace + optional "of the" before Gita
  // ("25.1, Gita" / "Chapter 25, verse 1, of the Gita"). Never greedy `.*gita`.
  // Reject pairs preceded by Bible/Qur’an/sutta names (aligned with parseBibleLocator).
  const foreignBooks =
    String.raw`genesis|exodus|leviticus|numbers|deuteronomy|matthew|mark|luke|john|acts|romans|(?:1|2)\s*corinthians|galatians|ephesians|philippians|colossians|hebrews|james|(?:1|2)\s*peter|(?:1|2|3)\s*john|revelation|psalms?|isaiah|micah`;
  const foreignBefore =
    String.raw`(?<!\b(?:${foreignBooks}|surah|sura|qur['’ʼ]?an|quran|dhp|dhammapada|mn|dn|sn|an|snp)\s)`;
  const reverseGap = String.raw`\s*,?\s+(?:of\s+(?:the\s+)?)?`;
  const explicitVerse =
    normalised.match(/\b(?:bhagavad\s*gita|gita|bg)\s*(\d{1,2})\s*[:.]\s*(\d{1,3})\b/i)
    ?? normalised.match(
      new RegExp(`${foreignBefore}\\b(\\d{1,2})\\s*[:.]\\s*(\\d{1,3})${reverseGap}(?:bhagavad\\s*gita|gita)\\b`, 'i'),
    )
    ?? normalised.match(
      /\b(?:bhagavad\s*gita|gita|bg)\s+chapter\s+(\d{1,2})\s*[,:]?\s*(?:verse|śloka|sloka|v\.?)\s*(\d{1,3})\b/i,
    )
    ?? normalised.match(
      new RegExp(
        `${foreignBefore}\\bchapter\\s+(\\d{1,2})\\s*[,:]?\\s*(?:verse|śloka|sloka|v\\.?)\\s*(\\d{1,3})${reverseGap}(?:bhagavad\\s*gita|gita)\\b`,
        'i',
      ),
    );
  if (explicitVerse) {
    const chapter = Number(explicitVerse[1]);
    const verse = Number(explicitVerse[2]);
    if (!Number.isInteger(chapter) || !Number.isInteger(verse) || verse < 1) return null;
    if (chapter < 1 || chapter > 18) {
      return {
        chapter,
        verse,
        raw: `Bhagavad Gita ${chapter}.${verse}`,
        knownMissing: true,
      };
    }
    return { chapter, verse, raw: `Bhagavad Gita ${chapter}.${verse}` };
  }
  // Chapter-only only when no more specific verse locator exists.
  // Never invent verse 1 — require an explicit verse for retrieval.
  const chapterOnly =
    normalised.match(/\b(?:bhagavad\s*gita|gita|bg)\s+chapter\s+(\d{1,2})\b/i)
    ?? normalised.match(/\bchapter\s+(\d{1,2})\s+of\s+(?:the\s+)?(?:bhagavad\s*gita|gita)\b/i);
  if (chapterOnly) {
    const chapter = Number(chapterOnly[1]);
    if (!Number.isInteger(chapter)) return null;
    const knownMissing = chapter < 1 || chapter > 18;
    return {
      chapter,
      verse: null,
      raw: `Bhagavad Gita Chapter ${chapter}`,
      knownMissing,
    };
  }
  return null;
}

export function hinduFixtureRecords(query: PrimaryTextQuery): ComparativeEvidenceRecord[] {
  const now = new Date().toISOString();
  const loc = parseGitaLocator(query.locatorHint ?? query.question);
  // Fixture text is only for 2.47 — never relabel it under another verse.
  if (loc && !(loc.chapter === 2 && loc.verse === 47)) return [];
  const resolved = loc ?? { chapter: 2, verse: 47, raw: 'Bhagavad Gita 2.47' };
  const transliteration = 'karmany evadhikaras te ma phalesu kadacana';
  const translation =
    query.language === 'ta'
      ? 'செயலில் உனக்கு உரிமை உண்டு; பலன்களில் ஒருபோதும் இல்லை.'
      : query.language === 'si'
        ? 'කර්මය පිළිබඳ ඔබට අයිතිය ඇත; ඵල පිළිබඳ කිසි විටෙකත් නැත.'
        : 'You have a right to perform your prescribed duty, but you are not entitled to the fruits of action.';
  const commentator = 'Swami Sivananda (fixture commentary attribution)';
  return [
    {
      id: `hinduism:gita:${resolved.chapter}.${resolved.verse}:fixture`,
      tradition: 'hinduism',
      school: 'Vedānta (fixture school tag — not generalised to all Hindus)',
      work: 'Bhagavad Gītā',
      locator: resolved.raw,
      edition: 'IITK Heritage-style fixture',
      translatorOrAuthor: 'Fixture translator',
      language: query.language,
      sourceClass: 'translation',
      canonicalUrl: `https://heritage.iitk.ac.in/SBG/${resolved.chapter}.${resolved.verse}`,
      retrievedAt: now,
      revisionOrDigest: digest(translation),
      permittedExcerpt: translation,
      context: `Transliteration (separate field): ${transliteration}. Commentator: ${commentator}.`,
      rights: { ...HINDU_SOURCE_RIGHTS },
      originalText: transliteration,
      translationText: translation,
    },
  ];
}

interface HeritageAuthor {
  id?: number;
  slug?: string;
  name?: string;
  display_name?: string;
  tradition?: string;
}

interface HeritageTextRow {
  text?: string;
  language_code?: string;
  language?: string | { code?: string; name?: string };
  slug?: string;
  label?: string;
  script?: string;
  source_type?: string;
  scheme?: string;
  target_script_code?: string;
  author?: HeritageAuthor | string | null;
  is_primary?: boolean;
}

function langCode(row: HeritageTextRow): string {
  if (typeof row.language === 'string') return row.language.toLowerCase();
  if (row.language && typeof row.language === 'object') {
    return String(row.language.code ?? row.language.name ?? '').toLowerCase();
  }
  return String(row.language_code ?? '').toLowerCase();
}

function authorName(row: HeritageTextRow): string {
  if (!row.author) return row.label || row.slug || 'Heritage published translation';
  if (typeof row.author === 'string') return row.author;
  return row.author.display_name || row.author.name || row.slug || 'Heritage published translation';
}

/**
 * Live Heritage Scripture Server JSON (successor of Gita Supersite HTML).
 * Public `/api/SBG/{chapter}/{verse}/` returns moolam + attributed translations.
 * Prefer a published English translation; keep Sanskrit / IAST separate from translation.
 */
async function fetchGitaHeritage(
  chapter: number,
  verse: number,
  signal?: AbortSignal,
): Promise<{
  translation: string;
  sanskrit: string | null;
  transliteration: string | null;
  translator: string;
  url: string;
} | null> {
  const url = `https://heritage.iitk.ac.in/api/SBG/${chapter}/${verse}/`;
  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json', 'User-Agent': 'DragonDawwaComparativeResearch/1.0' },
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const body = (await res.json()) as {
    verse?: { ref?: string } | null;
    moolams?: HeritageTextRow[];
    translations?: HeritageTextRow[];
    transliterations?: HeritageTextRow[];
  };

  const moolam =
    (body.moolams ?? []).find(m => m.is_primary)
    ?? (body.moolams ?? []).find(m => /devanagari/i.test(String(m.script ?? '')))
    ?? (body.moolams ?? [])[0]
    ?? null;
  const sanskrit = String(moolam?.text ?? '').replace(/\s+/g, ' ').trim() || null;

  const translations = body.translations ?? [];
  const english = translations.filter(t => {
    const code = langCode(t);
    return code === 'en' || code.startsWith('en') || /english/i.test(code);
  });
  // Prefer well-known attributed editions when present; never invent wording.
  const preferredOrder = ['etsiva', 'etgb', 'etadi', 'etpurohit'];
  english.sort((a, b) => {
    const ai = preferredOrder.indexOf(String(a.slug ?? '').toLowerCase());
    const bi = preferredOrder.indexOf(String(b.slug ?? '').toLowerCase());
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const chosen = english[0] ?? null;
  const translation = String(chosen?.text ?? '')
    .replace(/^\s*\d+\.\d+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (translation.length < 20) return null;

  const trlitRows = (body.transliterations ?? []).filter(t => {
    const sourceType = String(t.source_type ?? '').toLowerCase();
    const script = String(t.target_script_code ?? t.script ?? t.scheme ?? '').toLowerCase();
    return sourceType === 'moolam' && (/iast|latin|iso|en/.test(script) || script === 'iast');
  });
  const transliteration = String(trlitRows[0]?.text ?? '')
    .replace(/\s+/g, ' ')
    .trim() || null;

  return {
    translation: translation.slice(0, 1200),
    sanskrit,
    transliteration,
    translator: authorName(chosen ?? {}),
    url: `https://heritage.iitk.ac.in/SBG/${chapter}.${verse}`,
  };
}

export function createHinduAdapter(): TraditionSourceAdapter {
  return {
    tradition: 'hinduism',
    providerId: 'iitk-heritage',
    displayName: 'IIT Kanpur Heritage / Gita Supersite',
    rights: { ...HINDU_SOURCE_RIGHTS },
    async fetchPrimary(query) {
      if (query.fixtureMode) {
        const loc = parseGitaLocator(query.locatorHint ?? query.question);
        if (loc?.knownMissing) {
          return missingEditionResult(
            'iitk-heritage',
            loc.raw,
            `Non-Existent Citation Notice: ${loc.raw} is outside the Bhagavad Gita (chapters 1–18). No keyword verse was substituted.`,
          );
        }
        if (loc && loc.verse == null) {
          return missingEditionResult(
            'iitk-heritage',
            loc.raw,
            `${loc.raw} names a chapter only. Provide an explicit verse (e.g. Bhagavad Gita 2.47); verse 1 was not invented.`,
          );
        }
        const records = hinduFixtureRecords(query);
        if (!records.length) {
          return missingEditionResult(
            'iitk-heritage',
            loc?.raw ?? 'requested passage',
            'No fixture text exists for this Hindu locator. Bhagavad Gita 2.47 wording was not relabelled.',
          );
        }
        return {
          availability: 'simulated',
          records,
          detail: 'Simulated Hindu primary text (fixture). Not a live IITK Heritage call.',
          provider: 'iitk-heritage',
          liveCallMade: false,
        };
      }
      const loc = parseGitaLocator(query.locatorHint ?? query.question);
      if (!loc) {
        return missingEditionResult(
          'iitk-heritage',
          'unspecified',
          'No Hindu work/section/verse locator resolved (e.g. Bhagavad Gita 2.47). No model memory was substituted.',
        );
      }
      if (loc.knownMissing) {
        return missingEditionResult(
          'iitk-heritage',
          loc.raw,
          `Non-Existent Citation Notice: ${loc.raw} is outside the Bhagavad Gita (chapters 1–18). No keyword verse was substituted.`,
        );
      }
      if (loc.verse == null) {
        return missingEditionResult(
          'iitk-heritage',
          loc.raw,
          `${loc.raw} names a chapter only. Provide an explicit verse (e.g. Bhagavad Gita 2.47); verse 1 was not invented.`,
        );
      }
      const signal = query.signal ?? AbortSignal.timeout(15_000);
      const now = new Date().toISOString();
      try {
        const opened = await fetchGitaHeritage(loc.chapter, loc.verse, signal);
        if (!opened) {
          return {
            ...missingEditionResult('iitk-heritage', loc.raw),
            liveCallMade: true,
          };
        }
        const originalText = opened.sanskrit || opened.transliteration;
        const record: ComparativeEvidenceRecord = {
          id: `hinduism:gita:${loc.chapter}.${loc.verse}:${digest(opened.translation)}`,
          tradition: 'hinduism',
          school: query.schoolHint ?? null,
          work: 'Bhagavad Gītā',
          locator: loc.raw,
          edition: 'IITK Heritage Scripture Server (Gita Supersite successor)',
          translatorOrAuthor: opened.translator,
          language: 'en',
          sourceClass: 'translation',
          canonicalUrl: opened.url,
          retrievedAt: now,
          revisionOrDigest: digest(opened.translation),
          permittedExcerpt: opened.translation,
          context: [
            opened.sanskrit ? `Sanskrit moolam: ${opened.sanskrit.slice(0, 220)}` : null,
            opened.transliteration ? `Transliteration kept separate: ${opened.transliteration.slice(0, 220)}` : null,
          ]
            .filter(Boolean)
            .join(' ')
            || 'Transliteration not returned by this Heritage extract.',
          rights: { ...HINDU_SOURCE_RIGHTS, canonicalUrl: opened.url },
          originalText,
          translationText: opened.translation,
        };
        return {
          availability: 'live',
          records: [record],
          detail: `Opened ${loc.raw} from IITK Heritage Scripture Server (${opened.translator}).`,
          provider: 'iitk-heritage',
          liveCallMade: true,
        };
      } catch (err) {
        return unavailableResult('iitk-heritage', err instanceof Error ? err.message : 'Hindu adapter failed.');
      }
    },
  };
}
