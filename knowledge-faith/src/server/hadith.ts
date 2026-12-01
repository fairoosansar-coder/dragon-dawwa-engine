import { DAY, fetchJson, UpstreamError } from './http.ts';
import { segmentHadithRecord } from '../shared/hadithSegmentation.ts';
import { passageSupportsTopic } from '../shared/research.ts';
import { findCollection, hadithEdition, type Lang } from '../shared/sources.ts';
import type { Grade, Hadith, HadithSection } from '../shared/types.ts';
import { localizeHadith, translateStudyTexts } from './hadithTranslate.ts';
import { lookupSunnahCrossLink } from './sunnahReference.ts';

// Open Passage classic-reader text comes from the hadith-api CDN editions.
// Sunnah.com dual-refs come ONLY from the local reference map / SQLite cache
// (see sunnahReference.ts + scripts/sync-sunnah-cache.ts). Never call api.sunnah.com here.
const BASE = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';

interface RawHadith {
  hadithnumber: number;
  text: string;
  grades: Grade[];
  reference: { book: number; hadith: number };
}

interface RawFile {
  metadata: { name: string; section: Record<string, string> };
  hadiths: RawHadith[];
}

/** Complete Arabic editions cached per collection for individual-file fallbacks (e.g. Malik). */
const arabicEditionCache = new Map<string, Promise<RawFile | null>>();

interface RawInfo {
  [collection: string]: {
    metadata: {
      sections: Record<string, string>;
      section_details: Record<string, { hadithnumber_first: number; hadithnumber_last: number }>;
      last_hadithnumber: number;
    };
  };
}

let sectionIndex: Promise<Map<string, { sections: HadithSection[]; last: number }>> | null = null;

/** The upstream index is several MB, so it is reduced once to section titles and ranges. */
function loadSectionIndex() {
  sectionIndex ??= fetchJson<RawInfo>(`${BASE}/info.min.json`, DAY, 30_000)
    .then(info => {
      const map = new Map<string, { sections: HadithSection[]; last: number }>();
      for (const [id, { metadata }] of Object.entries(info)) {
        const sections = Object.entries(metadata.sections)
          .filter(([key, title]) => key !== '0' && title)
          .map(([key, title]) => ({
            id: Number(key),
            title,
            first: metadata.section_details[key]?.hadithnumber_first ?? 0,
            last: metadata.section_details[key]?.hadithnumber_last ?? 0,
          }));
        map.set(id, { sections, last: metadata.last_hadithnumber });
      }
      return map;
    })
    .catch(err => {
      sectionIndex = null;
      throw err;
    });
  return sectionIndex;
}

function requireCollection(id: string) {
  const collection = findCollection(id);
  if (!collection) throw new UpstreamError('Unknown hadith collection', 400);
  return collection;
}

export async function listSections(
  collectionId: string,
  lang: Lang = 'en',
): Promise<{ sections: HadithSection[]; last: number; machineTranslation: boolean }> {
  requireCollection(collectionId);
  const entry = (await loadSectionIndex()).get(collectionId);
  if (!entry) throw new UpstreamError('Collection index unavailable', 502);
  if (lang === 'en') return { ...entry, machineTranslation: false };
  const rendered = await translateStudyTexts(
    entry.sections.map(section => section.title),
    lang,
  );
  const sections = entry.sections.map((section, i) => ({
    ...section,
    title: rendered[i]?.machineTranslation ? rendered[i].text : section.title,
    machineTranslation: Boolean(rendered[i]?.machineTranslation),
  }));
  return { sections, last: entry.last, machineTranslation: sections.some(section => section.machineTranslation) };
}

function hadithNumberKey(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function merge(
  collectionId: string,
  translated: RawHadith[],
  arabic: RawHadith[],
  lang: Lang,
  sectionTitles: Record<string, string>,
): Hadith[] {
  const collection = requireCollection(collectionId);
  // Normalize keys so a string "1" from a bad upstream payload still matches numeric 1.
  const arabicByNumber = new Map<number, string>();
  for (const h of arabic) {
    const key = hadithNumberKey(h.hadithnumber);
    if (key != null && h.text?.trim()) arabicByNumber.set(key, h.text);
  }
  return translated
    .filter(h => h.text.trim())
    .map(h => {
      const key = hadithNumberKey(h.hadithnumber);
      const cross = key != null ? lookupSunnahCrossLink(collection.id, key) : null;
      return {
        collection: collection.id,
        collectionName: collection.name,
        number: h.hadithnumber,
        arabic: key != null ? (arabicByNumber.get(key) ?? null) : null,
        text: h.text,
        lang,
        grades: h.grades ?? [],
        book: h.reference?.book ?? 0,
        section: sectionTitles[String(h.reference?.book)] ?? null,
        ...(cross
          ? {
              sunnahCollection: cross.sunnahCollection,
              sunnahNumber: cross.sunnahNumber,
              arabicURN: cross.arabicURN,
              sunnahMatch: cross.match,
            }
          : {}),
      };
    });
}

async function arabicFile(collectionId: string, path: string): Promise<RawFile | null> {
  try {
    return await fetchJson<RawFile>(`${BASE}/editions/ara-${collectionId}/${path}.min.json`, 7 * DAY);
  } catch {
    return null;
  }
}

function loadCompleteArabicEdition(collectionId: string): Promise<RawFile | null> {
  let pending = arabicEditionCache.get(collectionId);
  if (!pending) {
    pending = fetchJson<RawFile>(`${BASE}/editions/ara-${collectionId}.min.json`, 7 * DAY, 30_000)
      .then(file => file)
      .catch(() => {
        arabicEditionCache.delete(collectionId);
        return null;
      });
    arabicEditionCache.set(collectionId, pending);
  }
  return pending;
}

/**
 * Prefer the individual Arabic CDN item; if it is missing/fails, fall back to the
 * complete `ara-{collection}` edition (pinned upstream source for Malik recovery).
 */
export async function resolveArabicHadiths(collectionId: string, number: number): Promise<RawHadith[]> {
  const individual = await arabicFile(collectionId, String(number));
  if (individual?.hadiths?.length) return individual.hadiths;
  const complete = await loadCompleteArabicEdition(collectionId);
  if (!complete?.hadiths?.length) return [];
  const row = complete.hadiths.find(h => hadithNumberKey(h.hadithnumber) === number);
  return row ? [row] : [];
}

export async function getSection(
  collectionId: string,
  section: number,
  lang: Lang,
  limit?: number,
): Promise<{ items: Hadith[]; total: number }> {
  const collection = requireCollection(collectionId);
  if (!Number.isInteger(section) || section < 1) throw new UpstreamError('Invalid section', 400);
  const edition = hadithEdition(collection, lang);
  const translated = await fetchJson<RawFile>(
    `${BASE}/editions/${edition.edition}/sections/${section}.min.json`,
    7 * DAY,
  );
  let arabicHadiths = (await arabicFile(collection.id, `sections/${section}`))?.hadiths ?? [];
  if (!arabicHadiths.length) {
    const complete = await loadCompleteArabicEdition(collection.id);
    if (complete?.hadiths?.length) {
      const wanted = new Set(
        translated.hadiths.map(h => hadithNumberKey(h.hadithnumber)).filter((n): n is number => n != null),
      );
      arabicHadiths = complete.hadiths.filter(h => {
        const key = hadithNumberKey(h.hadithnumber);
        return key != null && wanted.has(key);
      });
    }
  }
  const merged = merge(collection.id, translated.hadiths, arabicHadiths, edition.lang, translated.metadata.section);
  const cap = limit && Number.isFinite(limit) ? Math.max(1, Math.min(Math.floor(limit), merged.length)) : merged.length;
  const sliced = merged.slice(0, cap);
  // Warm remaining section items in background if a page limit was requested
  if (cap < merged.length && lang !== 'en' && edition.lang === 'en') {
    const rest = merged.slice(cap);
    setImmediate(() => {
      void localizeHadith(rest, lang, edition.lang).catch(() => {});
    });
  }
  const items = (await localizeHadith(sliced, lang, edition.lang)).map(item => ({
    ...item,
    segmented: segmentHadithRecord({
      arabic: item.arabic,
      text: item.text,
      lang: item.lang,
    }),
  }));
  return { items, total: merged.length };
}

export async function getHadith(collectionId: string, number: number, lang: Lang): Promise<Hadith | null> {
  const collection = requireCollection(collectionId);
  if (!Number.isInteger(number) || number < 1) return null;
  const edition = hadithEdition(collection, lang);
  let translated: RawFile;
  try {
    translated = await fetchJson<RawFile>(`${BASE}/editions/${edition.edition}/${number}.min.json`, 7 * DAY);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 404) return null;
    throw err;
  }
  const arabicHadiths = await resolveArabicHadiths(collection.id, number);
  const merged = merge(collection.id, translated.hadiths, arabicHadiths, edition.lang, translated.metadata.section);
  if (!merged[0]) return null;
  const [localized] = await localizeHadith(merged.slice(0, 1), lang, edition.lang);
  if (!localized) return null;
  return {
    ...localized,
    segmented: segmentHadithRecord({
      arabic: localized.arabic,
      text: localized.text,
      lang: localized.lang,
    }),
  };
}

export interface StudyHadith extends Hadith {
  /** Hadith number inside the book, as printed by the edition file. */
  inBook: number;
}

function distinctivePair(question: string, phrases: readonly string[]): boolean {
  const blob = `${question}\n${phrases.join('\n')}`;
  return /\b(?:torah|tawrah|taurat|tawrat)\b/i.test(blob) && /\bhebrew\b/i.test(blob);
}

/** Rank edition rows by the question’s own wording. The hadith text is not rewritten. */
export function rankEditionHadiths(
  question: string,
  phrases: readonly string[],
  hadiths: readonly { hadithnumber: number; text: string }[],
  limit = 3,
): number[] {
  const pair = distinctivePair(question, phrases);
  const scored = hadiths
    .map(hadith => {
      const text = hadith.text ?? '';
      if (!text.trim()) return { number: hadith.hadithnumber, score: 0 };
      const pairHit = pair && /torah|tawrah|taurat|tawrat/i.test(text) && /hebrew/i.test(text);
      const supported = passageSupportsTopic(question, text) || phrases.some(phrase => phrase.length > 2 && passageSupportsTopic(phrase, text));
      const score = (pairHit ? 50 : 0) + (supported ? 10 : 0);
      return { number: hadith.hadithnumber, score };
    })
    .filter(item => item.score >= (pair ? 50 : 10));
  scored.sort((a, b) => b.score - a.score || a.number - b.number);
  const best = scored[0]?.score ?? 0;
  return scored
    .filter(item => item.score >= best)
    .slice(0, limit)
    .map(item => item.number)
    .sort((a, b) => a - b);
}

/**
 * Search the hadith-api study editions by wording.
 * A collection that returns a match stops the scan. The next collection is opened only when this one lacks the narration.
 */
export async function findStudyHadiths(
  lang: Lang,
  question: string,
  phrases: readonly string[],
  collectionIds: readonly string[],
): Promise<StudyHadith[]> {
  const ids = collectionIds.length ? collectionIds : ['bukhari'];
  for (const collectionId of ids) {
    const collection = findCollection(collectionId);
    if (!collection) continue;
    const edition = hadithEdition(collection, 'en');
    let file: RawFile;
    try {
      file = await fetchJson<RawFile>(`${BASE}/editions/${edition.edition}.min.json`, 7 * DAY, 20_000);
    } catch (err) {
      if (err instanceof UpstreamError && err.status === 404) continue;
      throw err;
    }
    const numbers = rankEditionHadiths(question, phrases, file.hadiths, 3);
    const matches: StudyHadith[] = [];
    for (const number of numbers) {
      const row = file.hadiths.find(hadith => hadith.hadithnumber === number);
      const full = await getHadith(collectionId, number, lang);
      if (!full) continue;
      matches.push({ ...full, inBook: row?.reference?.hadith ?? 0 });
    }
    if (matches.length) return matches;
  }
  return [];
}
