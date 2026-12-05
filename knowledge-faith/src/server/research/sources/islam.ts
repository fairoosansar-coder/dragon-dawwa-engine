/**
 * Islamic primary-text adapter — reuses QuranEnc, Arabic text, HadeethEnc, and
 * offline Sunnah.com cache paths already wired through ResearchPorts.
 * Collection, numbering scheme, and grader stay separated from provider confidence.
 */

import { createHash } from 'node:crypto';
import {
  quoteWithoutMidSentenceTruncate,
  type ComparativeEvidenceRecord,
} from '../../../shared/research/comparative.ts';
import {
  canonicalQuranUrl,
  normalizeComparativeCanonicalUrl,
} from '../../../shared/research/canonicalUrls.ts';
import { sunnahComHadithUrl } from '../../../shared/sunnahReference.ts';
import { getHadith } from '../../hadith.ts';
import type { ResearchPorts } from '../engine.ts';
import type { AdapterFetchResult, PrimaryTextQuery, TraditionSourceAdapter } from './types.ts';
import { auditCanonicalBounds, QURAN_AYAH_COUNTS } from '../../../shared/research/canonicalBounds.ts';
import { missingEditionResult } from './types.ts';

/**
 * Named mercy narrations for “Hadith” + 21:107 / mercy themes.
 * Numbers are hadith-api classic-reader keys; Sunnah.com cites come from the
 * accepted crosswalk (Muslim reader 6030 ↔ Sunnah 2319 a — not reader 2319).
 */
const NAMED_MERCY_HADITH_TARGETS = [
  { collection: 'bukhari', number: 6013, label: 'Sahih al-Bukhari' },
  { collection: 'muslim', number: 6030, label: 'Sahih Muslim' },
  { collection: 'tirmidhi', number: 1924, label: 'Jami` at-Tirmidhi' },
] as const;

const CHECKED_ON = '2026-12-02';

/** Mercy-themed Hadith fixtures paired with Qur’an 21:107 — never presented as live. */
const MERCY_HADITH_FIXTURES: ReadonlyArray<{
  collection: string;
  number: string;
  sunnahPath: string;
  english: string;
  arabic: string;
}> = [
  {
    collection: 'Sahih al-Bukhari',
    number: '6013',
    sunnahPath: 'bukhari:6013',
    english:
      'Narrated Jarir bin Abdullah: Allah\'s Messenger (ﷺ) said, "Allah will not be merciful to those who are not merciful to mankind."',
    arabic: 'عَنْ جَرِيرِ بْنِ عَبْدِ اللَّهِ قَالَ قَالَ رَسُولُ اللَّهِ صلى الله عليه وسلم لاَ يَرْحَمُ اللَّهُ مَنْ لاَ يَرْحَمُ النَّاسَ',
  },
  {
    collection: 'Sahih Muslim',
    number: '2319',
    sunnahPath: 'muslim:2319',
    english:
      'Aisha reported that Allah\'s Messenger (ﷺ) never beat anyone with his hand, neither a woman nor a servant, except when fighting in the cause of Allah — showing the Messenger\'s forbearing, merciful character.',
    arabic: 'عَنْ عَائِشَةَ أَنَّ رَسُولَ اللَّهِ صلى الله عليه وسلم مَا ضَرَبَ شَيْئًا قَطُّ بِيَدِهِ وَلاَ امْرَأَةً وَلاَ خَادِمًا إِلاَّ أَنْ يُجَاهِدَ فِي سَبِيلِ اللَّهِ',
  },
  {
    collection: 'Jami` at-Tirmidhi',
    number: '1924',
    sunnahPath: 'tirmidhi:1924',
    english:
      'Abdullah bin Amr narrated that the Messenger of Allah (ﷺ) said: "The merciful are shown mercy by the Most Merciful. Be merciful to those on the earth, and you will be shown mercy from Who is above the heavens."',
    arabic: 'الرَّاحِمُونَ يَرْحَمُهُمُ الرَّحْمَنُ ارْحَمُوا مَنْ فِي الأَرْضِ يَرْحَمْكُمْ مَنْ فِي السَّمَاءِ',
  },
];

function wantsThematicHadith(question: string): boolean {
  return /\bhadith\b|ḥadīth|حديث|ஹதீஸ்|හදීස්/i.test(question);
}

function mercyTheme(question: string): boolean {
  return (
    /\b(?:mercy|merciful|compassion|ra[hḥ]ma)\b|رحمة|கருணை|දයාව|21\s*[:：]\s*107/i.test(question)
  );
}

const HADITH_COLLECTION_ALIASES: Array<{
  re: RegExp;
  collection: string;
  label: string;
}> = [
  { re: /(?:sahih\s+al[- ]?)?bukhari|bukh[aā]r[iī]/i, collection: 'bukhari', label: 'Sahih al-Bukhari' },
  { re: /(?:sahih\s+)?muslim/i, collection: 'muslim', label: 'Sahih Muslim' },
  { re: /(?:jami[`'']?\s*(?:at[- ])?)?tirmidh[iī]/i, collection: 'tirmidhi', label: 'Jami` at-Tirmidhi' },
  { re: /abu\s*dawud|abudawud/i, collection: 'abudawud', label: 'Sunan Abu Dawud' },
  { re: /nasai|an[- ]nasai/i, collection: 'nasai', label: 'Sunan an-Nasa\'i' },
  { re: /ibn\s*majah/i, collection: 'ibnmajah', label: 'Sunan Ibn Majah' },
];

export interface ExplicitHadithCitation {
  collection: string;
  label: string;
  number: number;
}

/**
 * Parse explicit Hadith citations before keyword search.
 * Supports ranges with hyphen/en-dash: "Sahih al-Bukhari 6014–6015" → 6014 and 6015;
 * "Sahih Muslim 2569" → muslim:2569.
 */
export function parseExplicitHadithCitations(text: string): ExplicitHadithCitation[] {
  const out: ExplicitHadithCitation[] = [];
  const seen = new Set<string>();
  const normalized = text.replace(/\u2013|\u2014/g, '-');

  for (const alias of HADITH_COLLECTION_ALIASES) {
    // Wrap the collection alternation so number/range always binds to the whole alias.
    const re = new RegExp(
      `(?:${alias.re.source})\\s*(?:hadith|no\\.?|#)?\\s*(\\d{1,5})(?:\\s*[-–]\\s*(\\d{1,5}))?`,
      'gi',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalized)) !== null) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : start;
      if (!Number.isInteger(start) || start < 1) continue;
      const hi = Number.isInteger(end) && end >= start ? end : start;
      // Cap range expansion to avoid accidental huge spans.
      const last = Math.min(hi, start + 9);
      for (let n = start; n <= last; n++) {
        const key = `${alias.collection}:${n}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ collection: alias.collection, label: alias.label, number: n });
      }
    }
  }
  return out;
}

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

export interface QuranAyahHint {
  surah: number;
  ayah: number;
}

export interface QuranSurahCitation {
  surah: number;
  ayah: number | null;
  raw: string;
  /** Outside Qur’an 1–114 (or ayah beyond surah length when ayah is present). */
  knownMissing?: boolean;
}

/**
 * Detect explicit Surah N / Surah N:Ayah citations, including out-of-range traps
 * such as “Surah 115 of the Qur’an”. Valid refs stay openable; invalid ones are
 * flagged so callers never keyword-substitute eschatology verses.
 */
export function parseQuranSurahCitation(question: string): QuranSurahCitation | null {
  const text = question.replace(/\s+/g, ' ').trim();
  // Unicode-aware boundaries; tight locator syntax (no span across other scriptures).
  const ub = String.raw`(?<![\p{L}\p{N}_])`;
  const ue = String.raw`(?![\p{L}\p{N}_])`;
  const withAyah =
    text.match(new RegExp(
      `${ub}(?:surah|sura|سورة|சூரா|සූරා)${ue}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `${ub}(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${ue}\\s+(?:surah|sura|سورة|சூரா|සූරා)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}\\s*,?\\s+(?:of\\s+(?:the\\s+)?)?(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}\\s*,?\\s+(?:surah|sura|سورة|சூரா|සූරා)${ue}(?!\\s*\\d)`,
      'iu',
    ));
  if (withAyah) {
    const surah = Number(withAyah[1]);
    const ayah = Number(withAyah[2]);
    if (!Number.isInteger(surah) || !Number.isInteger(ayah)) return null;
    const maxAyah = surah >= 1 && surah <= 114 ? (QURAN_AYAH_COUNTS[surah - 1] ?? 0) : 0;
    const knownMissing = surah < 1 || surah > 114 || ayah < 1 || ayah > maxAyah;
    return {
      surah,
      ayah,
      raw: `Surah ${surah}:${ayah}`,
      knownMissing,
    };
  }
  const surahOnly =
    text.match(new RegExp(
      `${ub}(?:surah|sura|سورة|சூரா|සූරා)${ue}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})\\s+of\\s+(?:the\\s+)?(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `${ub}(?:surah|sura|سورة|சூரா|සූරා)${ue}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})${ue}(?!\\s*[:：.]\\s*\\d)`,
      'iu',
    ));
  if (surahOnly) {
    const surah = Number(surahOnly[1]);
    if (!Number.isInteger(surah)) return null;
    return {
      surah,
      ayah: null,
      raw: `Surah ${surah}`,
      knownMissing: surah < 1 || surah > 114,
    };
  }
  return null;
}

/**
 * Resolve a Qur’an surah:ayah only when the locator is explicitly Islamic.
 * Bare `N:N` tokens (e.g. Micah 6:8, Gita 2.47 written with a colon) must not
 * be treated as Qur’an locators — that misattributes foreign verses.
 * Out-of-range Surah N citations return null here; use parseQuranSurahCitation
 * for the Non-Existent Citation Notice path.
 */
export function ayahHint(question: string): QuranAyahHint | null {
  const text = question.replace(/\s+/g, ' ').trim();
  const cited = parseQuranSurahCitation(text);
  if (cited?.knownMissing) return null;
  if (cited && cited.ayah != null && !cited.knownMissing) {
    return { surah: cited.surah, ayah: cited.ayah };
  }
  // Prefer explicit Qur’an / Surah markers with tight locator syntax (no cross-scripture span).
  const ub = String.raw`(?<![\p{L}\p{N}_])`;
  const ue = String.raw`(?![\p{L}\p{N}_])`;
  const explicit =
    text.match(new RegExp(
      `${ub}(?:surah|sura|سورة|சூரா|සූරා)${ue}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `${ub}(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${ue}\\s+(?:surah|sura)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}\\s*,?\\s+(?:of\\s+(?:the\\s+)?)?(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${ue}`,
      'iu',
    ))
    ?? text.match(new RegExp(
      `(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${ue}\\s*,?\\s+(?:surah|sura|سورة|சூரா|සූරා)${ue}(?!\\s*\\d)`,
      'iu',
    ));
  if (explicit) {
    const surah = Number(explicit[1]);
    const ayah = Number(explicit[2]);
    const maxAyah = surah >= 1 && surah <= 114 ? (QURAN_AYAH_COUNTS[surah - 1] ?? 0) : 0;
    if (Number.isInteger(surah) && Number.isInteger(ayah) && surah >= 1 && surah <= 114 && ayah >= 1 && ayah <= maxAyah) {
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
  const maxAyah = QURAN_AYAH_COUNTS[surah - 1] ?? 0;
  if (ayah > maxAyah) return null;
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
  const records: ComparativeEvidenceRecord[] = [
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
      canonicalUrl: canonicalQuranUrl(resolved.surah, resolved.ayah),
      retrievedAt: now,
      revisionOrDigest: digest(text),
      permittedExcerpt: translation,
      context: 'Fixture Islamic scripture record for Qur’an 21:107 only. Not a live QuranEnc call.',
      rights: {
        ...ISLAM_SOURCE_RIGHTS,
        canonicalUrl: canonicalQuranUrl(resolved.surah, resolved.ayah),
      },
      originalText: arabic,
      translationText: translation,
    },
  ];
  // Thematic Hadith discovery for “and Hadith” with 21:107 / mercy — fixture Sunnah locators.
  if (wantsThematicHadith(query.question) && mercyTheme(query.question)) {
    for (const item of MERCY_HADITH_FIXTURES) {
      const excerpt = quoteWithoutMidSentenceTruncate(item.english);
      const body = `${item.arabic}\n${excerpt}`;
      records.push({
        id: `islam:hadith:${item.sunnahPath}:fixture`,
        tradition: 'islam',
        school: null,
        work: item.collection,
        locator: item.number,
        edition: 'fixture-sunnah-hadeethenc-style',
        translatorOrAuthor: 'Fixture published Hadith translation',
        language: query.language === 'en' ? 'en' : query.language,
        sourceClass: 'translation',
        canonicalUrl: `https://sunnah.com/${item.sunnahPath.replace(':', '/')}`,
        retrievedAt: now,
        revisionOrDigest: digest(body),
        permittedExcerpt: excerpt,
        context: `Fixture thematic Hadith for mercy / Qur’an 21:107 pairing (${item.collection} ${item.number}). Not a live Sunnah/HadeethEnc call.`,
        rights: { ...ISLAM_SOURCE_RIGHTS, canonicalUrl: `https://sunnah.com/${item.sunnahPath.replace(':', '/')}` },
        originalText: item.arabic,
        translationText: excerpt,
      });
    }
  }
  return records;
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
      const askText = `${query.locatorHint ?? ''} ${query.question}`.trim();
      const boundsAudit = auditCanonicalBounds(askText);
      const invalidQuran = boundsAudit.invalid.filter(item => item.corpus === 'quran');
      if (invalidQuran.length) {
        const lang = query.language;
        const quranNotices = boundsAudit.invalid
          .map((item, index) => (item.corpus === 'quran'
            ? (boundsAudit.notices[lang][index] ?? boundsAudit.notices.en[index] ?? '')
            : ''))
          .filter(Boolean)
          .join(' ');
        return missingEditionResult(
          'islam-corpus',
          invalidQuran.map(item => item.cited).join('; '),
          quranNotices || `Non-Existent Citation Notice: ${invalidQuran.map(item => item.cited).join('; ')}. True bounds: surahs 1–114.`,
        );
      }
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
              canonicalUrl:
                normalizeComparativeCanonicalUrl(verse.url, {
                  work: 'Qur’an',
                  locator: `${verse.surah}:${verse.ayah}`,
                  tradition: 'islam',
                }) ?? canonicalQuranUrl(verse.surah, verse.ayah),
              retrievedAt: now,
              revisionOrDigest: verse.version ?? digest(text),
              permittedExcerpt: verse.translation || verse.arabic,
              context: null,
              rights: {
                ...ISLAM_SOURCE_RIGHTS,
                canonicalUrl:
                  normalizeComparativeCanonicalUrl(verse.url, {
                    work: 'Qur’an',
                    locator: `${verse.surah}:${verse.ayah}`,
                    tradition: 'islam',
                  }) ?? canonicalQuranUrl(verse.surah, verse.ayah),
              },
              originalText: verse.arabic,
              translationText: verse.translation,
            });
          }
        }
        const phrases = query.question.split(/\s+/).filter(w => w.length > 3).slice(0, 4);
        const askText = `${query.locatorHint ?? ''} ${query.question}`;
        const explicitCitations = parseExplicitHadithCitations(askText);
        let openedExplicitHadith = 0;

        const pushHadithRecord = async (
          target: { collection: string; number: number; label: string },
        ): Promise<boolean> => {
          try {
            // Prefer the request language; fall back to English so explicit cites are never dropped.
            let hit = await getHadith(target.collection, target.number, query.language);
            if (!hit?.text && query.language !== 'en') {
              hit = await getHadith(target.collection, target.number, 'en');
            }
            if (!hit?.text) return false;
            const excerpt = quoteWithoutMidSentenceTruncate(hit.text);
            const readerNumber = hit.number ?? target.number;
            const sunnahCollection = hit.sunnahCollection ?? target.collection;
            const sunnahNumber = hit.sunnahNumber ?? null;
            const url = sunnahNumber
              ? sunnahComHadithUrl(sunnahCollection, sunnahNumber)
              : `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-${target.collection}/${readerNumber}.min.json`;
            const locator = sunnahNumber ?? String(readerNumber);
            if (records.some(r => r.work !== 'Qur’an' && (r.locator === locator || r.id.endsWith(`:${readerNumber}`)))) {
              return true;
            }
            const numberingNote = sunnahNumber
              ? hit.sunnahMatch === 'different'
                ? `hadith-api reader #${readerNumber}; accepted Sunnah.com cite ${sunnahCollection}:${sunnahNumber} (numbering differs from reader edition).`
                : `hadith-api reader #${readerNumber}; Sunnah.com ${sunnahCollection}:${sunnahNumber}.`
              : `hadith-api reader #${readerNumber}. No accepted Sunnah.com cross-link for this key.`;
            const gradeNote = hit.grades?.length
              ? `Published grade: ${hit.grades.map(g => [g.name, g.grade].filter(Boolean).join(': ')).filter(Boolean).join('; ')}`
              : 'Grade not supplied by source.';
            records.push({
              id: `islam:hadith:${target.collection}:${readerNumber}`,
              tradition: 'islam',
              school: null,
              work: target.label,
              locator,
              edition: 'hadith-api (fawazahmed0) classic-reader edition',
              translatorOrAuthor: null,
              language: query.language,
              sourceClass: 'translation',
              canonicalUrl: url,
              retrievedAt: now,
              revisionOrDigest: digest(excerpt),
              permittedExcerpt: excerpt,
              context: `${numberingNote} ${gradeNote}`,
              rights: { ...ISLAM_SOURCE_RIGHTS, canonicalUrl: url },
              originalText: hit.arabic,
              translationText: hit.text,
            });
            return true;
          } catch {
            return false;
          }
        };

        // 1) Explicit collection+number (/ranges) first — never keyword-substitute these away.
        for (const cite of explicitCitations) {
          if (await pushHadithRecord(cite)) openedExplicitHadith += 1;
        }

        // Named mercy locators require an explicit Hadith ask — never inject on “mercy” / 21:107 alone.
        const explicitHadithAsk = wantsThematicHadith(query.question) || explicitCitations.length > 0;
        if (explicitHadithAsk && mercyTheme(query.question) && openedExplicitHadith === 0) {
          // Prefer named mercy locators via correct hadith-api reader keys + Sunnah crosswalk.
          for (const target of NAMED_MERCY_HADITH_TARGETS) {
            await pushHadithRecord(target);
          }
        }
        // Keyword / subject search only when no explicit numbers were opened.
        if (
          openedExplicitHadith === 0
          && explicitHadithAsk
          && ports.searchStudyHadith
          && records.filter(r => r.work !== 'Qur’an').length < 2
        ) {
          // Broader classic-collection search when named locators were unavailable.
          // Derive phrases from the question; only add mercy stems when the theme is mercy.
          const studyPhrases = mercyTheme(query.question)
            ? ['mercy', 'merciful', 'رحم', 'rahma', ...phrases.slice(0, 2)]
            : phrases.slice(0, 4);
          const study = await ports.searchStudyHadith(
            query.language,
            query.question,
            studyPhrases,
            ['bukhari', 'muslim', 'tirmidhi'],
            signal,
          );
          for (const hit of study.slice(0, 3)) {
            const excerpt = quoteWithoutMidSentenceTruncate(hit.text || '');
            if (!excerpt) continue;
            const locator = String(hit.number ?? hit.id);
            if (records.some(r => r.locator === locator && r.work !== 'Qur’an')) continue;
            records.push({
              id: `islam:hadith:${hit.collectionName ?? hit.id}:${hit.number ?? hit.id}`,
              tradition: 'islam',
              school: null,
              work: hit.collectionName || 'Hadith',
              locator,
              edition: 'hadith-api (fawazahmed0) classic-reader edition',
              translatorOrAuthor: null,
              language: query.language,
              sourceClass: 'translation',
              canonicalUrl: hit.url,
              retrievedAt: now,
              revisionOrDigest: digest(excerpt),
              permittedExcerpt: excerpt,
              context: hit.grade
                ? `hadith-api reader #${locator}. Published grade: ${hit.grade}`
                : `hadith-api reader #${locator}. Grade not supplied by source.`,
              rights: { ...ISLAM_SOURCE_RIGHTS, canonicalUrl: hit.url },
              originalText: hit.arabic,
              translationText: hit.text,
            });
          }
        }
        if (
          openedExplicitHadith === 0
          && phrases.length
          && ports.searchHadeeth
          && records.filter(r => r.work !== 'Qur’an').length < 2
        ) {
          // Subject-derived HadeethEnc phrase; mercy keyword only for mercy-themed Hadith asks.
          const searchPhrase =
            explicitHadithAsk && mercyTheme(query.question)
              ? 'mercy'
              : phrases[0]!;
          const found = await ports.searchHadeeth(query.language, searchPhrase, 1, signal);
          for (const item of found.slice(0, 2)) {
            const loaded = await ports.loadHadeeth(query.language, item.id, signal);
            const excerpt = quoteWithoutMidSentenceTruncate(loaded.text || loaded.title || '');
            if (!excerpt) continue;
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
              permittedExcerpt: excerpt,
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
      // Keep Qur’an + Hadith records; allow up to five when explicit citations opened a range.
      const quranRecords = records.filter(r => r.work === 'Qur’an');
      const hadithRecords = records.filter(r => r.work !== 'Qur’an').slice(0, 5);
      const capped = [...quranRecords, ...hadithRecords];
      return {
        availability: 'live',
        records: capped,
        detail: `Opened ${capped.length} Islamic primary record(s).`,
        provider: 'islam-corpus',
        liveCallMade: true,
      };
    },
  };
}
