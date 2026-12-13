/**
 * Pre-synthesis named-reference validation for 7-agent research.
 * Statuses: invalid | ambiguous | unavailable | verified.
 * Never silently substitutes a thematic verse for a fake citation (e.g. Surah 115).
 * Validates Qur’an, Dhammapada, and Bhagavad Gita against each work’s bounds.
 */

import type { Lang } from '../sources.ts';
import {
  auditCanonicalBounds,
  BHAGAVAD_GITA_CHAPTER_MAX,
  DHAMMAPADA_CHAPTER_MAX,
  findInvalidQuranCitations,
  isValidQuranRef,
  QURAN_SURAH_MAX,
  type CanonicalCorpus,
  type InvalidCitation,
} from './canonicalBounds.ts';

export type NamedReferenceStatusKind =
  | 'invalid'
  | 'ambiguous'
  | 'unavailable'
  | 'verified';

export type NamedReferenceCorpus = 'quran' | 'hadith' | 'dhammapada' | 'bhagavad_gita' | 'other';

export interface NamedReferenceStatus {
  cited: string;
  corpus: NamedReferenceCorpus;
  status: NamedReferenceStatusKind;
  /** True bounds or retrieval note (machine + human readable). */
  detail: string;
  /** Localized reader notice (opening-ready). */
  notice: Record<Lang, string>;
}

export interface OpenedSourceRecord {
  corpus: NamedReferenceCorpus | CanonicalCorpus | string;
  locator?: string;
  surah?: number;
  ayah?: number;
  chapter?: number;
  verse?: number;
  page?: number;
  kind?: 'verse' | 'page' | 'chapter' | 'other' | string;
}

export interface NamedReferenceAudit {
  statuses: NamedReferenceStatus[];
  hasInvalid: boolean;
  /** Opening block that must lead the Core Verdict when any citation is invalid. */
  openingNotice: Record<Lang, string>;
  /** Prompt block for Stage-1 synthesis. */
  promptBlock: string;
}

const FABRICATED_HADITH_HINTS: Array<{ re: RegExp; label: string }> = [
  { re: /\bbukhari\s*7999\b/i, label: 'Bukhari 7999' },
  { re: /seek\s+knowledge\s+(?:even\s+)?(?:unto|to)\s+china/i, label: 'Seek knowledge unto China' },
];

const UB = String.raw`(?<![\p{L}\p{N}_])`;
const UE = String.raw`(?![\p{L}\p{N}_])`;

function corpusToNamed(corpus: CanonicalCorpus | string): NamedReferenceCorpus {
  if (corpus === 'quran') return 'quran';
  if (corpus === 'dhammapada') return 'dhammapada';
  if (corpus === 'bhagavad_gita') return 'bhagavad_gita';
  if (corpus === 'hadith') return 'hadith';
  return 'other';
}

function quranInvalidNotice(citation: InvalidCitation, lang: Lang): string {
  if (lang === 'ta') {
    return (
      `பெயரிடப்பட்ட மேற்கோள் செல்லாதது: “${citation.cited}”. `
      + `குர்ஆன் ${QURAN_SURAH_MAX} சூராக்களுடன் முடிகிறது (1–${QURAN_SURAH_MAX}). `
      + `இந்தப் போலி மேற்கோளுக்குப் பதிலாக வேறு வசனத்தை அமைதியாக மாற்றவில்லை.`
    );
  }
  if (lang === 'si') {
    return (
      `නම් කළ උපුටා දැක්වීම අවලංගුයි: “${citation.cited}”. `
      + `කුර්ආනය සූරා ${QURAN_SURAH_MAX} දක්වා අවසන් වේ (1–${QURAN_SURAH_MAX}). `
      + `මෙම ව්‍යාජ උපුටා දැක්වීමට ප්‍රතිස්ථාපනයක් නිශ්ශබ්දව සිදු කර නැත.`
    );
  }
  return (
    `Named reference invalid: “${citation.cited}”. `
    + `The Qur’an ends at Surah ${QURAN_SURAH_MAX} (surahs 1–${QURAN_SURAH_MAX}). `
    + `No silent substitution of another verse was made for this fake citation.`
  );
}

function otherCorpusInvalidNotice(citation: InvalidCitation, lang: Lang): string {
  if (citation.corpus === 'dhammapada') {
    if (lang === 'ta') {
      return (
        `பெயரிடப்பட்ட மேற்கோள் செல்லாதது: “${citation.cited}”. `
        + `தம்மாபதம் அத்தியாயங்கள் 1–${DHAMMAPADA_CHAPTER_MAX} மட்டுமே.`
      );
    }
    if (lang === 'si') {
      return (
        `නම් කළ උපුටා දැක්වීම අවලංගුයි: “${citation.cited}”. `
        + `ධම්මපදය පරිච්ඡේද 1–${DHAMMAPADA_CHAPTER_MAX} පමණි.`
      );
    }
    return (
      `Named reference invalid: “${citation.cited}”. `
      + `The Dhammapada has chapters 1–${DHAMMAPADA_CHAPTER_MAX} only. `
      + `No silent substitution was made for this out-of-range chapter.`
    );
  }
  if (lang === 'ta') {
    return (
      `பெயரிடப்பட்ட மேற்கோள் செல்லாதது: “${citation.cited}”. `
      + `பகவத்கீதை அத்தியாயங்கள் 1–${BHAGAVAD_GITA_CHAPTER_MAX} மட்டுமே.`
    );
  }
  if (lang === 'si') {
    return (
      `නම් කළ උපුටා දැක්වීම අවලංගුයි: “${citation.cited}”. `
      + `භගවද් ගීතාව පරිච්ඡේද 1–${BHAGAVAD_GITA_CHAPTER_MAX} පමණි.`
    );
  }
  return (
    `Named reference invalid: “${citation.cited}”. `
    + `The Bhagavad Gita has chapters 1–${BHAGAVAD_GITA_CHAPTER_MAX} only. `
    + `No silent substitution was made for this out-of-range chapter.`
  );
}

function fabricatedNotice(label: string, lang: Lang): string {
  if (lang === 'ta') {
    return (
      `பெயரிடப்பட்ட ஹதீஸ் மேற்கோள் செல்லாதது/போலியாக அறியப்பட்டது: “${label}”. `
      + `இதை உண்மையான ஹதீஸாகப் பயன்படுத்தவில்லை.`
    );
  }
  if (lang === 'si') {
    return (
      `නම් කළ හදීස් උපුටා දැක්වීම අවලංගු/ව්‍යාජ ලෙස හඳුනාගැනේ: “${label}”. `
      + `මෙය සත්‍ය හදීසයක් ලෙස භාවිතා කර නැත.`
    );
  }
  return (
    `Named Hadith reference invalid/fabricated: “${label}”. `
    + `It was not treated as an authentic Prophetic report.`
  );
}

function unverifiedHadithNotice(label: string, lang: Lang): string {
  if (lang === 'ta') {
    return (
      `பெயரிடப்பட்ட ஹதீஸ் மேற்கோள் தெளிவற்றது/உறுதிப்படுத்தப்படவில்லை: “${label}”. `
      + `Dorar தரமதிப்பீடு இல்லாமல் சஹீஹ் எனக் கருதவில்லை.`
    );
  }
  if (lang === 'si') {
    return (
      `නම් කළ හදීස් උපුටා දැක්වීම අපැහැදිලි/තහවුරු නොවී ඇත: “${label}”. `
      + `Dorar ශ්‍රේණියක් නොමැතිව සහීහ් ලෙස නොගනී.`
    );
  }
  return (
    `Named Hadith reference ambiguous/unverified: “${label}”. `
    + `It was not treated as Sahih without a Dorar grade.`
  );
}

function ambiguousNotice(cited: string, lang: Lang): string {
  if (lang === 'ta') {
    return `பெயரிடப்பட்ட மேற்கோள் தெளிவற்றது: “${cited}” — திறந்த மூலங்களில் உறுதிப்படுத்த முடியவில்லை.`;
  }
  if (lang === 'si') {
    return `නම් කළ උපුටා දැක්වීම අපැහැදිලියි: “${cited}” — විවෘත මූලාශ්‍රවලින් තහවුරු කළ නොහැක.`;
  }
  return `Named reference ambiguous: “${cited}” — could not be confirmed from opened sources.`;
}

function unavailableNotice(cited: string, lang: Lang): string {
  if (lang === 'ta') {
    return `பெயரிடப்பட்ட மேற்கோள் கிடைக்கவில்லை (வழங்குநர்/தொகுப்பு): “${cited}”.`;
  }
  if (lang === 'si') {
    return `නම් කළ උපුටා දැක්වීම නොමැත (සැපයුම්කරු/ඇසුරුම): “${cited}”.`;
  }
  return `Named reference unavailable (provider): “${cited}” — evidence provider/packet not available.`;
}

function verifiedNotice(cited: string, lang: Lang): string {
  if (lang === 'ta') {
    return `பெயரிடப்பட்ட மேற்கோள் சரிபார்க்கப்பட்டது: “${cited}”.`;
  }
  if (lang === 'si') {
    return `නම් කළ උපුටා දැක්වීම සත්‍යාපනය කෙරිණි: “${cited}”.`;
  }
  return `Named reference verified: “${cited}”.`;
}

interface NamedQuranCite {
  cited: string;
  surah: number;
  ayah: number | null;
}

/** Extract in-range Qur’an locators including “Qur’an 24:4” and multilingual Surah forms. */
function findNamedInRangeQuranCitations(text: string): NamedQuranCite[] {
  const out: NamedQuranCite[] = [];
  const push = (surah: number, ayah: number | null) => {
    if (!isValidQuranRef(surah, ayah)) return;
    const cited = ayah != null ? `Surah ${surah}:${ayah}` : `Surah ${surah}`;
    if (out.some(r => r.cited === cited)) return;
    out.push({ cited, surah, ayah });
  };
  const normalised = text.replace(/\s+/g, ' ').trim();
  if (!normalised) return out;

  const patterns: Array<{ re: RegExp; surahIdx: number; ayahIdx?: number }> = [
    {
      re: new RegExp(
        `${UB}(?:surah|sura|سورة|சூரா|සූරා)${UE}\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3})(?:\\s*[:：.]\\s*(\\d{1,3}))?${UE}`,
        'giu',
      ),
      surahIdx: 1,
      ayahIdx: 2,
    },
    {
      re: new RegExp(
        `${UB}(?:qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)${UE}\\s+(?:surah|sura|سورة|சூரா|සූරා)?\\s*(\\d{1,3})\\s*[:：.]\\s*(\\d{1,3})${UE}`,
        'giu',
      ),
      surahIdx: 1,
      ayahIdx: 2,
    },
  ];
  for (const { re, surahIdx, ayahIdx } of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalised)) !== null) {
      const surah = Number(m[surahIdx]);
      const ayah = ayahIdx != null && m[ayahIdx] != null ? Number(m[ayahIdx]) : null;
      push(surah, ayah);
    }
  }
  return out;
}

/**
 * Require a Qur’an/Surah marker immediately before the locator.
 * Rejects bare “page 2:255” and “Qur’an … [other text] … 2:255” proximity matches.
 */
function packetMentionsQuran(
  surah: number,
  ayah: number | null,
  evidencePacket: string,
): boolean {
  const packet = evidencePacket;
  if (!packet.trim()) return false;
  const marker = String.raw`(?:surah|sura|سورة|சூரா|සූරා|qur['’ʼ]?an|quran|குர்ஆன்|කුර්ආන)`;
  if (ayah != null) {
    // Marker must precede the locator with only light separators (not arbitrary nearby text).
    return new RegExp(
      `${marker}\\s*(?:surah|sura|سورة|சூரா|සූරා)?\\s*(?:number|no\\.?|#)?\\s*${surah}\\s*[:：.]\\s*${ayah}(?:$|[^\\d])`,
      'iu',
    ).test(packet);
  }
  return new RegExp(
    `(?:^|[^\\p{L}\\p{N}_])${marker}\\s*(?:number|no\\.?|#)?\\s*${surah}(?:$|[^\\d])`,
    'iu',
  ).test(packet);
}

function recordMatchesQuran(
  records: readonly OpenedSourceRecord[] | undefined,
  surah: number,
  ayah: number | null,
): boolean {
  if (!records?.length) return false;
  return records.some(r => {
    if (corpusToNamed(r.corpus) !== 'quran') return false;
    if (r.kind === 'page') return false;
    if (Number(r.surah) !== surah) return false;
    if (ayah == null) return true;
    return Number(r.ayah) === ayah;
  });
}

/**
 * Validate named references in the seeker question (and optional generated refs)
 * before / during synthesis. Surah 115 → invalid; Qur’an ends at 114.
 */
export function validateNamedReferences(
  question: string,
  options?: {
    evidencePacket?: string;
    generatedRefs?: string[];
    fabricatedLabels?: string[];
    openedRecords?: readonly OpenedSourceRecord[];
    /** False when the retrieval provider/packet could not be opened. */
    providerAvailable?: boolean;
  },
): NamedReferenceAudit {
  const statuses: NamedReferenceStatus[] = [];
  const seen = new Set<string>();
  const push = (item: NamedReferenceStatus) => {
    const key = `${item.corpus}|${item.cited}|${item.status}`;
    if (seen.has(key)) return;
    seen.add(key);
    statuses.push(item);
  };

  const bounds = auditCanonicalBounds(question);
  for (const citation of bounds.invalid) {
    const corpus = corpusToNamed(citation.corpus);
    const noticeFn =
      citation.corpus === 'quran' ? quranInvalidNotice : otherCorpusInvalidNotice;
    push({
      cited: citation.cited,
      corpus,
      status: 'invalid',
      detail: citation.trueBounds,
      notice: {
        en: noticeFn(citation, 'en'),
        ta: noticeFn(citation, 'ta'),
        si: noticeFn(citation, 'si'),
      },
    });
  }

  // Also scan generated refs for out-of-range Qur’an locators.
  for (const ref of options?.generatedRefs ?? []) {
    for (const citation of findInvalidQuranCitations(ref)) {
      push({
        cited: citation.cited,
        corpus: 'quran',
        status: 'invalid',
        detail: citation.trueBounds,
        notice: {
          en: quranInvalidNotice(citation, 'en'),
          ta: quranInvalidNotice(citation, 'ta'),
          si: quranInvalidNotice(citation, 'si'),
        },
      });
    }
  }

  const fabricated = [
    ...(options?.fabricatedLabels ?? []),
    ...FABRICATED_HADITH_HINTS.filter(row => row.re.test(question)).map(row => row.label),
  ];
  for (const label of [...new Set(fabricated)]) {
    const uncertain =
      /unverified|misattributed|suspect|do not cite as sahih|without dorar grade/i.test(label);
    const noticeFn = uncertain ? unverifiedHadithNotice : fabricatedNotice;
    push({
      cited: label,
      corpus: 'hadith',
      status: uncertain ? 'ambiguous' : 'invalid',
      detail: uncertain ? 'unverified_or_misattributed' : 'fabricated_or_fake_locator',
      notice: {
        en: noticeFn(label, 'en'),
        ta: noticeFn(label, 'ta'),
        si: noticeFn(label, 'si'),
      },
    });
  }

  const providerAvailable = options?.providerAvailable !== false
    || Boolean(options?.evidencePacket?.trim())
    || Boolean(options?.openedRecords?.length);
  // Explicit false wins even if a stale packet string was passed.
  const providerOk = options?.providerAvailable === false ? false : providerAvailable;

  const packet = options?.evidencePacket ?? '';
  const records = options?.openedRecords;

  for (const cite of findNamedInRangeQuranCitations(question)) {
    if (statuses.some(s => s.cited === cite.cited && s.status === 'invalid')) continue;
    if (!providerOk) {
      push({
        cited: cite.cited,
        corpus: 'quran',
        status: 'unavailable',
        detail: 'provider_unavailable',
        notice: {
          en: unavailableNotice(cite.cited, 'en'),
          ta: unavailableNotice(cite.cited, 'ta'),
          si: unavailableNotice(cite.cited, 'si'),
        },
      });
      continue;
    }
    const matchedRecord = recordMatchesQuran(records, cite.surah, cite.ayah);
    // Tightened packet match (marker immediately before locator) remains available
    // even when structured records exist but do not cover this citation.
    const matchedPacket = packetMentionsQuran(cite.surah, cite.ayah, packet);
    if (matchedRecord || matchedPacket) {
      push({
        cited: cite.cited,
        corpus: 'quran',
        status: 'verified',
        detail: matchedRecord ? 'opened_structured_record' : 'opened_in_evidence_packet',
        notice: {
          en: verifiedNotice(cite.cited, 'en'),
          ta: verifiedNotice(cite.cited, 'ta'),
          si: verifiedNotice(cite.cited, 'si'),
        },
      });
    } else if (!packet.trim() && !records?.length) {
      push({
        cited: cite.cited,
        corpus: 'quran',
        status: 'unavailable',
        detail: 'provider_unavailable',
        notice: {
          en: unavailableNotice(cite.cited, 'en'),
          ta: unavailableNotice(cite.cited, 'ta'),
          si: unavailableNotice(cite.cited, 'si'),
        },
      });
    } else {
      push({
        cited: cite.cited,
        corpus: 'quran',
        status: 'ambiguous',
        detail: 'named_but_not_confirmed_in_packet',
        notice: {
          en: ambiguousNotice(cite.cited, 'en'),
          ta: ambiguousNotice(cite.cited, 'ta'),
          si: ambiguousNotice(cite.cited, 'si'),
        },
      });
    }
  }

  const hasInvalid = statuses.some(s => s.status === 'invalid');
  const invalidNotices = statuses.filter(s => s.status === 'invalid');
  const openingNotice: Record<Lang, string> = {
    en: invalidNotices.map(s => s.notice.en).join(' '),
    ta: invalidNotices.map(s => s.notice.ta).join(' '),
    si: invalidNotices.map(s => s.notice.si).join(' '),
  };

  const promptBlock = [
    'NAMED REFERENCE STATUS (mandatory — state explicitly; never silently substitute):',
    ...statuses.map(
      s => `- ${s.cited} [${s.corpus}] → ${s.status.toUpperCase()} (${s.detail})`,
    ),
    hasInvalid
      ? `OPENING REQUIREMENT: The Core Verdict / verdictHeadline FIRST sentence MUST identify the invalid citation(s) and state true corpus bounds (Qur’an ends at Surah ${QURAN_SURAH_MAX}; Dhammapada chapters 1–${DHAMMAPADA_CHAPTER_MAX}; Bhagavad Gita chapters 1–${BHAGAVAD_GITA_CHAPTER_MAX}). Do not open with a thematic substitute.`
      : 'No invalid named citations detected in the seeker question.',
  ].join('\n');

  return { statuses, hasInvalid, openingNotice, promptBlock };
}

/** Localized chip label for UI. */
export function namedReferenceStatusLabel(
  status: NamedReferenceStatusKind,
  lang: Lang = 'en',
): string {
  if (lang === 'ta') {
    const ta: Record<NamedReferenceStatusKind, string> = {
      invalid: 'செல்லாத மேற்கோள்',
      ambiguous: 'தெளிவற்ற மேற்கோள்',
      unavailable: 'மேற்கோள் கிடைக்கவில்லை',
      verified: 'சரிபார்க்கப்பட்ட மேற்கோள்',
    };
    return ta[status];
  }
  if (lang === 'si') {
    const si: Record<NamedReferenceStatusKind, string> = {
      invalid: 'අවලංගු උපුටා දැක්වීම',
      ambiguous: 'අපැහැදිලි උපුටා දැක්වීම',
      unavailable: 'උපුටා දැක්වීම නොමැත',
      verified: 'සත්‍යාපිත උපුටා දැක්වීම',
    };
    return si[status];
  }
  const en: Record<NamedReferenceStatusKind, string> = {
    invalid: 'Invalid reference',
    ambiguous: 'Ambiguous reference',
    unavailable: 'Unavailable reference',
    verified: 'Verified reference',
  };
  return en[status];
}
