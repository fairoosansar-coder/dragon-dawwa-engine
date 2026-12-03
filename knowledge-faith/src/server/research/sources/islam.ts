/**
 * Islamic primary-text adapter — reuses QuranEnc, Arabic text, HadeethEnc, and
 * offline Sunnah.com cache paths already wired through ResearchPorts.
 * Collection, numbering scheme, and grader stay separated from provider confidence.
 */

import { createHash } from 'node:crypto';
import type { ComparativeEvidenceRecord } from '../../../shared/research/comparative.ts';
import type { ResearchPorts } from '../engine.ts';
import type { AdapterFetchResult, PrimaryTextQuery, TraditionSourceAdapter } from './types.ts';
import { missingEditionResult } from './types.ts';

const CHECKED_ON = '2026-12-02';

export const ISLAM_SOURCE_RIGHTS = {
  source: 'QuranEnc / AlQuran Cloud / HadeethEnc / hadith-api / offline Sunnah.com cache',
  conditions:
    'Reuse existing Islamic corpus adapters. Distinguish Arabic scripture, published translation, tafsir, narration, grade, and scholarly opinion. Provider confidence is never a hadith grade. Collection and numbering scheme are recorded when opened.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: true,
  narrationReuseAllowed: true,
  canonicalUrl: 'https://quranenc.com/',
} as const;

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

/**
 * Resolve a Qur’an surah:ayah only when the locator is explicitly Islamic.
 * Bare `N:N` tokens (e.g. Micah 6:8, Gita 2.47 written with a colon) must not
 * be treated as Qur’an locators — that misattributes foreign verses.
 */
export function ayahHint(question: string): { surah: number; ayah: number } | null {
  const text = question.replace(/\s+/g, ' ').trim();
  // Prefer explicit Qur’an / Surah markers (including Arabic digits separators already normalised above).
  const explicit =
    text.match(
      /\b(?:qur['’ʼ]?an|quran|surah|sura|ayah|aya|آية|سورة|குர்ஆன்|சூரா|කුර්ආන|සූරා)\b[^0-9]{0,24}\b(\d{1,3})\s*[:：]\s*(\d{1,3})\b/i,
    )
    ?? text.match(/\b(\d{1,3})\s*[:：]\s*(\d{1,3})\b[^A-Za-z0-9]{0,12}\b(?:qur['’ʼ]?an|quran|surah|sura)\b/i);
  if (explicit) {
    const surah = Number(explicit[1]);
    const ayah = Number(explicit[2]);
    if (Number.isInteger(surah) && Number.isInteger(ayah) && surah >= 1 && surah <= 114 && ayah >= 1) {
      return { surah, ayah };
    }
  }
  // Reject Bible / Gita / sutta-shaped prefixes before accepting a bare N:N.
  const bibleOrOther = /\b(?:micah|matthew|mark|luke|john|romans|genesis|exodus|psalm|isaiah|hebrews|revelation|bhagavad|gita|bg|mn|dn|sn|an|snp)\s+\d{1,3}\s*[:.：]/i.test(text);
  if (bibleOrOther) return null;
  // Only accept a bare N:N when the question also signals Islamic scripture intent.
  if (!/\b(?:qur['’ʼ]?an|quran|islam|islamic|ayah|surah|mercy to the worlds|رحمة)\b|قرآن|آية/i.test(text)) {
    return null;
  }
  const bare = text.match(/\b(\d{1,3})\s*[:：]\s*(\d{1,3})\b/);
  if (!bare) return null;
  const surah = Number(bare[1]);
  const ayah = Number(bare[2]);
  if (!Number.isInteger(surah) || !Number.isInteger(ayah) || surah < 1 || surah > 114 || ayah < 1) return null;
  return { surah, ayah };
}

/** Fixture evidence for offline / acceptance tests — never presented as live. */
export function islamFixtureRecords(query: PrimaryTextQuery): ComparativeEvidenceRecord[] {
  const now = new Date().toISOString();
  const ayah = ayahHint(query.question);
  // Fixture Arabic/translation is only for 21:107 — never relabel under another ayah.
  if (ayah && !(ayah.surah === 21 && ayah.ayah === 107)) return [];
  const resolved = ayah ?? { surah: 21, ayah: 107 };
  const arabic = 'وَمَا أَرْسَلْنَاكَ إِلَّا رَحْمَةً لِّلْعَالَمِينَ';
  const translation =
    query.language === 'ta'
      ? 'நாம் உம்மை அகிலத்தாருக்குக் கருணையாகவே அனுப்பினோம்.'
      : query.language === 'si'
        ? 'අපි ඔබව සමස්ත ලෝකයන්ට දයාවක් ලෙස ම පිටත් කළෙමු.'
        : 'And We have not sent you, [O Muhammad], except as a mercy to the worlds.';
  const text = `${arabic}\n${translation}`;
  return [
    {
      id: `islam:quran:${resolved.surah}:${resolved.ayah}:fixture`,
      tradition: 'islam',
      school: null,
      work: 'Qur’an',
      locator: `${resolved.surah}:${resolved.ayah}`,
      edition: 'fixture-quranenc-style',
      translatorOrAuthor: 'Fixture published translation',
      language: query.language,
      sourceClass: 'scripture',
      canonicalUrl: `https://quranenc.com/en/browse/english_saheeh/${resolved.surah}/${resolved.ayah}`,
      retrievedAt: now,
      revisionOrDigest: digest(text),
      permittedExcerpt: translation,
      context: 'Fixture Islamic scripture record for Qur’an 21:107 only. Not a live QuranEnc call.',
      rights: { ...ISLAM_SOURCE_RIGHTS },
      originalText: arabic,
      translationText: translation,
    },
  ];
}

export function createIslamAdapter(ports?: ResearchPorts): TraditionSourceAdapter {
  return {
    tradition: 'islam',
    providerId: 'islam-corpus',
    displayName: 'Islamic corpus (QuranEnc / HadeethEnc / Sunnah cache)',
    rights: { ...ISLAM_SOURCE_RIGHTS },
    async fetchPrimary(query) {
      // Fixture mode is explicit only. Missing ports must not silently simulate —
      // callers (HTTP routes) must supply defaultResearchPorts() for live opens.
      if (query.fixtureMode) {
        const records = islamFixtureRecords(query);
        if (!records.length) {
          return missingEditionResult(
            'islam-corpus',
            ayahHint(query.locatorHint ?? query.question)
              ? `${ayahHint(query.locatorHint ?? query.question)!.surah}:${ayahHint(query.locatorHint ?? query.question)!.ayah}`
              : 'requested ayah',
            'No fixture text exists for this Qur’an locator. 21:107 wording was not relabelled.',
          );
        }
        return {
          availability: 'simulated',
          records,
          detail: 'Simulated Islamic primary texts (fixture). Not a live QuranEnc/HadeethEnc call.',
          provider: 'islam-corpus',
          liveCallMade: false,
        };
      }
      if (!ports) {
        return {
          availability: 'unavailable',
          records: [],
          detail: 'Islamic ResearchPorts were not supplied. No fixture or model memory was substituted.',
          provider: 'islam-corpus',
          liveCallMade: false,
        };
      }
      const signal = query.signal ?? AbortSignal.timeout(20_000);
      const ayah = ayahHint(query.locatorHint ?? query.question);
      const records: ComparativeEvidenceRecord[] = [];
      const now = new Date().toISOString();
      try {
        if (ayah) {
          const verses = await ports.getVerses([{ surah: ayah.surah, ayah: ayah.ayah }], query.language, signal);
          for (const verse of verses) {
            const text = [verse.arabic, verse.translation].filter(Boolean).join('\n');
            records.push({
              id: `islam:quran:${verse.surah}:${verse.ayah}:${verse.edition ?? 'opened'}`,
              tradition: 'islam',
              school: null,
              work: 'Qur’an',
              locator: `${verse.surah}:${verse.ayah}`,
              edition: verse.edition,
              translatorOrAuthor: verse.translator,
              language: query.language,
              sourceClass: 'scripture',
              canonicalUrl: verse.url,
              retrievedAt: now,
              revisionOrDigest: verse.version ?? digest(text),
              permittedExcerpt: verse.translation || verse.arabic,
              context: null,
              rights: { ...ISLAM_SOURCE_RIGHTS, canonicalUrl: verse.url },
              originalText: verse.arabic,
              translationText: verse.translation,
            });
          }
        }
        const phrases = query.question.split(/\s+/).filter(w => w.length > 3).slice(0, 4);
        if (phrases.length && ports.searchHadeeth) {
          const found = await ports.searchHadeeth(query.language, phrases[0]!, 1, signal);
          for (const item of found.slice(0, 2)) {
            const loaded = await ports.loadHadeeth(query.language, item.id, signal);
            const excerpt = loaded.text || loaded.title;
            records.push({
              id: `islam:hadith:${loaded.id}`,
              tradition: 'islam',
              school: null,
              work: 'Hadith',
              locator: loaded.id,
              edition: loaded.version ?? null,
              translatorOrAuthor: loaded.attribution ?? null,
              language: query.language,
              sourceClass: 'translation',
              canonicalUrl: loaded.url,
              retrievedAt: now,
              revisionOrDigest: loaded.version ?? digest(excerpt),
              permittedExcerpt: excerpt.slice(0, 800),
              context: loaded.grade ? `Published grade: ${loaded.grade}` : 'Grade not supplied by source.',
              rights: { ...ISLAM_SOURCE_RIGHTS, canonicalUrl: loaded.url },
              originalText: loaded.arabic,
              translationText: loaded.text,
            });
          }
        }
      } catch (err) {
        if (!records.length) {
          return {
            availability: 'unavailable',
            records: [],
            detail: err instanceof Error ? err.message : 'Islamic adapters failed.',
            provider: 'islam-corpus',
            liveCallMade: true,
          };
        }
      }
      if (!records.length) {
        return missingEditionResult(
          'islam-corpus',
          query.locatorHint ?? 'requested passage',
          'No Islamic primary text matched the locator. No model memory was substituted.',
        );
      }
      return {
        availability: 'live',
        records,
        detail: `Opened ${records.length} Islamic primary record(s).`,
        provider: 'islam-corpus',
        liveCallMade: true,
      };
    },
  };
}
