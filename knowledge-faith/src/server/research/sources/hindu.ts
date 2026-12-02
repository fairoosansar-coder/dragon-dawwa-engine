/**
 * Hinduism — IIT Kanpur Heritage Scripture Server / permitted primary text adapter.
 * Records work, section, verse, translator, commentator, and school.
 * Transliteration is never presented as translation.
 */

import { createHash } from 'node:crypto';
import type { ComparativeEvidenceRecord } from '../../../shared/research/comparative.ts';
import type { AdapterFetchResult, PrimaryTextQuery, TraditionSourceAdapter } from './types.ts';
import { missingEditionResult, unavailableResult } from './types.ts';

const CHECKED_ON = '2026-12-02';

export const HINDU_SOURCE_RIGHTS = {
  source: 'IIT Kanpur Heritage / Gita Supersite (where covered) + permitted editions',
  conditions:
    'Check actual API delivery and rights for every edition. Record work, section, verse, translator, commentator, and school. Distinguish transliteration from translation and published scholarship from AI drafts. When full-text storage is restricted, keep excerpt + canonical link.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: false,
  narrationReuseAllowed: false,
  canonicalUrl: 'https://www.gitasupersite.iitk.ac.in/',
} as const;

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

/** Parse Bhagavad Gita style locators: "BG 2.47", "Gita 2:47", "Bhagavad Gita 2.47". */
export function parseGitaLocator(text: string): { chapter: number; verse: number; raw: string } | null {
  const m = text.match(/\b(?:bhagavad\s*gita|gita|bg)\s*(\d{1,2})\s*[:.]\s*(\d{1,3})\b/i)
    ?? text.match(/\b(\d{1,2})\s*[:.]\s*(\d{1,3})\b.*\bgita\b/i);
  if (!m) return null;
  const chapter = Number(m[1]);
  const verse = Number(m[2]);
  if (!Number.isInteger(chapter) || !Number.isInteger(verse) || chapter < 1 || chapter > 18 || verse < 1) return null;
  return { chapter, verse, raw: `Bhagavad Gita ${chapter}.${verse}` };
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
      canonicalUrl: `https://www.gitasupersite.iitk.ac.in/srimad?language=dv&field_chapter_value=${resolved.chapter}&field_nsutra_value=${resolved.verse}`,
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

/**
 * Best-effort Heritage scrape of the public Gita Supersite HTML page.
 * If the page shape changes or the edition is missing, return missing_edition —
 * never invent a verse from model memory.
 */
async function fetchGitaSupersite(
  chapter: number,
  verse: number,
  signal?: AbortSignal,
): Promise<{ translation: string; transliteration: string | null; url: string } | null> {
  const url = `https://www.gitasupersite.iitk.ac.in/srimad?language=dv&field_chapter_value=${chapter}&field_nsutra_value=${verse}`;
  const res = await fetch(url, {
    signal,
    headers: { Accept: 'text/html', 'User-Agent': 'DragonDawwaComparativeResearch/1.0' },
  });
  if (!res.ok) return null;
  const html = await res.text();
  // Conservative extract: look for English meaning blocks; abstain if none found.
  const eng = html.match(/<div[^>]*class="[^"]*translation[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
    ?? html.match(/English\s*(?:Meaning|Translation)[:\s]*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\//i);
  const raw = eng ? eng[1]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (raw.length < 20) return null;
  return { translation: raw.slice(0, 1200), transliteration: null, url };
}

export function createHinduAdapter(): TraditionSourceAdapter {
  return {
    tradition: 'hinduism',
    providerId: 'iitk-heritage',
    displayName: 'IIT Kanpur Heritage / Gita Supersite',
    rights: { ...HINDU_SOURCE_RIGHTS },
    async fetchPrimary(query) {
      if (query.fixtureMode) {
        const records = hinduFixtureRecords(query);
        if (!records.length) {
          return missingEditionResult(
            'iitk-heritage',
            parseGitaLocator(query.locatorHint ?? query.question)?.raw ?? 'requested passage',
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
      const signal = query.signal ?? AbortSignal.timeout(15_000);
      const now = new Date().toISOString();
      try {
        const opened = await fetchGitaSupersite(loc.chapter, loc.verse, signal);
        if (!opened) {
          return missingEditionResult('iitk-heritage', loc.raw);
        }
        const record: ComparativeEvidenceRecord = {
          id: `hinduism:gita:${loc.chapter}.${loc.verse}:${digest(opened.translation)}`,
          tradition: 'hinduism',
          school: query.schoolHint ?? null,
          work: 'Bhagavad Gītā',
          locator: loc.raw,
          edition: 'Gita Supersite (IITK)',
          translatorOrAuthor: 'As published on Gita Supersite',
          language: 'en',
          sourceClass: 'translation',
          canonicalUrl: opened.url,
          retrievedAt: now,
          revisionOrDigest: digest(opened.translation),
          permittedExcerpt: opened.translation,
          context: opened.transliteration
            ? `Transliteration kept separate: ${opened.transliteration}`
            : 'Transliteration not returned by this page extract.',
          rights: { ...HINDU_SOURCE_RIGHTS, canonicalUrl: opened.url },
          originalText: opened.transliteration,
          translationText: opened.translation,
        };
        return {
          availability: 'live',
          records: [record],
          detail: `Opened ${loc.raw} from Gita Supersite.`,
          provider: 'iitk-heritage',
          liveCallMade: true,
        };
      } catch (err) {
        return unavailableResult('iitk-heritage', err instanceof Error ? err.message : 'Hindu adapter failed.');
      }
    },
  };
}
