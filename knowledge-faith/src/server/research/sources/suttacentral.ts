/**
 * Buddhism — SuttaCentral Bilara adapter.
 * Pins a revision, preserves collection, discourse, segment IDs, Pāli/original, translator.
 * Sri Lankan Theravāda queries prioritise Pāli Canon + local scholarship labels.
 */

import { createHash } from 'node:crypto';
import type { ComparativeEvidenceRecord } from '../../../shared/research/comparative.ts';
import type { AdapterFetchResult, PrimaryTextQuery, TraditionSourceAdapter } from './types.ts';
import { missingEditionResult, unavailableResult } from './types.ts';

const CHECKED_ON = '2026-12-02';
/** Pinned Bilara / SC revision label for reproducible checks. */
export const SUTTACENTRAL_PINNED_REVISION = 'sc-bilara-2024.10';

/**
 * Default Bilara rights for Public Domain editions:
 * - Pāli root (`ms`) and Bhante Sujato English (`sujato`) are dedicated CC0 1.0 Universal.
 * Full quotation, paraphrase, and audio narration reuse are permitted with attribution.
 * Restricted non-CC0 editions must call {@link rightsForBilaraEdition} instead.
 */
export const BUDDHIST_SOURCE_RIGHTS = {
  source: 'SuttaCentral Bilara data (ms Pāli root / sujato English)',
  conditions:
    'CC0 1.0 Universal (Public Domain). Pin a revision when possible. Preserve collection, discourse, segment IDs, original language, translator, and attribution. Identify Theravāda or another tradition explicitly. Never generalise one monk’s interpretation to all Buddhists.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: true,
  narrationReuseAllowed: true,
  license: 'CC0-1.0',
  canonicalUrl: 'https://suttacentral.net/',
} as const;

/** Restricted Bilara / SC editions that are not CC0 — cite locator only; do not narrate. */
export const BUDDHIST_SOURCE_RIGHTS_RESTRICTED = {
  source: 'SuttaCentral Bilara data (restricted edition)',
  conditions:
    'Edition-specific permissions apply. Preserve collection, discourse, segment IDs, original language, and translator. Do not narrate or store beyond the permitted excerpt without an explicit licence. Identify Theravāda or another tradition explicitly.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: false,
  narrationReuseAllowed: false,
  license: null,
  canonicalUrl: 'https://suttacentral.net/',
} as const;

/** Resolve Bilara edition rights: `ms` + `sujato` are CC0; other translators stay restricted. */
export function rightsForBilaraEdition(translatorOrAuthor: string | null | undefined) {
  const slug = (translatorOrAuthor ?? '').trim().toLowerCase();
  if (!slug || slug === 'sujato' || slug === 'ms' || /\bsujato\b/.test(slug)) {
    return { ...BUDDHIST_SOURCE_RIGHTS };
  }
  return { ...BUDDHIST_SOURCE_RIGHTS_RESTRICTED };
}

/** Dhammapada chapter count in the Pāli Canon (Yamakavagga … Brāhmaṇavagga). */
const DHP_CHAPTER_COUNT = 26;

/** Canonical SC Bilara verse-range UIDs for Dhammapada chapters 1–26. */
const DHP_CHAPTER_RANGE_UIDS: Record<number, string> = {
  1: 'dhp1-20',
  2: 'dhp21-32',
  3: 'dhp33-43',
  4: 'dhp44-59',
  5: 'dhp60-75',
  6: 'dhp76-89',
  7: 'dhp90-99',
  8: 'dhp100-115',
  9: 'dhp116-128',
  10: 'dhp129-145',
  11: 'dhp146-156',
  12: 'dhp157-166',
  13: 'dhp167-178',
  14: 'dhp179-196',
  15: 'dhp197-208',
  16: 'dhp209-220',
  17: 'dhp221-234',
  18: 'dhp235-255',
  19: 'dhp256-272',
  20: 'dhp273-289',
  21: 'dhp290-305',
  22: 'dhp306-319',
  23: 'dhp320-333',
  24: 'dhp334-359',
  25: 'dhp360-382',
  26: 'dhp383-423',
};

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

export interface SuttaLocator {
  /** Display collection label (e.g. Snp, MN, Dhp). */
  collection: string;
  /** Discourse / verse reference as shown to users (e.g. 1.8, 10, Chapter 1). */
  discourse: string;
  raw: string;
  /** Compact SC uid candidate before range resolution (e.g. snp1.8, mn10, dhp1). */
  uid: string;
  /** When true, the locator is known-invalid (e.g. Dhammapada Chapter 99). */
  knownMissing?: boolean;
}

const NIKAYA_ALIASES: Record<string, string> = {
  dn: 'DN',
  mn: 'MN',
  sn: 'SN',
  an: 'AN',
  kp: 'Kp',
  iti: 'Iti',
  ud: 'Ud',
  snp: 'Snp',
  thag: 'Thag',
  thig: 'Thig',
  dhp: 'Dhp',
  'sutta nipata': 'Snp',
  'sutta nipāta': 'Snp',
  'suttanipata': 'Snp',
  dhammapada: 'Dhp',
};

/**
 * Build a lowercase compact SC uid. Keep dotted discourse segments (snp1.8, sn56.11);
 * do not strip dots (legacy bug produced snp18 for Snp 1.8).
 */
export function toSuttaUid(collection: string, discourse: string): string {
  const col = collection.trim().toLowerCase();
  const disc = discourse.trim().toLowerCase().replace(/^chapter\s+/, '');
  return `${col}${disc}`;
}

function foldPaliAscii(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ṃ|ṁ/g, 'm')
    .replace(/ṇ|ñ|ṅ/g, 'n')
    .replace(/ṭ/g, 't')
    .replace(/ḍ/g, 'd')
    .replace(/ḷ/g, 'l');
}

function resolveCollectionLabel(raw: string): string | null {
  const key = foldPaliAscii(raw).replace(/\s+/g, ' ').trim();
  if (NIKAYA_ALIASES[key]) return NIKAYA_ALIASES[key]!;
  if (/^digha/.test(key)) return 'DN';
  if (/^majjhima/.test(key)) return 'MN';
  if (/^samyutta/.test(key)) return 'SN';
  if (/^anguttara/.test(key)) return 'AN';
  if (/^sutta nipata|^suttanipata/.test(key)) return 'Snp';
  if (/^dhammapada/.test(key)) return 'Dhp';
  if (/^khuddakapatha|^kp$/.test(key)) return 'Kp';
  if (/^itivuttaka|^iti$/.test(key)) return 'Iti';
  if (/^udana|^ud$/.test(key)) return 'Ud';
  if (/^theragatha|^thag$/.test(key)) return 'Thag';
  if (/^therigatha|^thig$/.test(key)) return 'Thig';
  return NIKAYA_ALIASES[key] ?? null;
}

function isFalseNikayaHit(fullText: string, matchIndex: number): boolean {
  // Reject “an 21” stolen from “Qur’an 21:107” / “quran 2:255” (apostrophe or letter before abbrev).
  // Lowercase standalone codes like “mn 10” / “an 3.65” remain valid.
  if (matchIndex > 0) {
    const prev = fullText[matchIndex - 1]!;
    if (/[A-Za-z'’ʼ]/.test(prev)) return true;
  }
  return false;
}

function scoreLocator(loc: SuttaLocator): number {
  let score = 0;
  if (loc.discourse.includes('.')) score += 20;
  if (/^(Snp|MN|DN|SN|Dhp|Thag|Thig|Iti|Ud|Kp)$/i.test(loc.collection)) score += 10;
  if (loc.collection === 'AN' && !loc.discourse.includes('.')) score -= 5;
  if (loc.knownMissing) score -= 100;
  return score;
}

function mettaAliasLocator(): SuttaLocator {
  return {
    collection: 'Snp',
    discourse: '1.8',
    raw: 'Snp 1.8 (Karaṇīya Metta Sutta)',
    uid: 'snp1.8',
  };
}

function satipatthanaAliasLocator(): SuttaLocator {
  return {
    collection: 'MN',
    discourse: '10',
    raw: 'MN 10 (Satipaṭṭhāna Sutta)',
    uid: 'mn10',
  };
}

/** Recognise common Pāli Canon locators: MN 10, DN 22, SN 56.11, AN 3.65, Metta Sutta, Karaniya. */
export function parseSuttaLocator(text: string): SuttaLocator | null {
  const normalised = text.replace(/\s+/g, ' ').trim();
  const explicit: Array<{ loc: SuttaLocator; score: number }> = [];

  // Explicit Dhammapada chapter (must not be treated as a verse number — Chapter 99/30 are missing).
  // Accept “Dhammapada Chapter N”, “Chapter N of the Dhammapada”, and abbreviated “Dhp Ch 30”.
  // Valid chapters map to canonical verse-range UIDs (Chapter 1 → dhp1-20).
  const dhpChapter =
    normalised.match(/\bdhammapada\s+chapter\s+(\d{1,3})\b/i)
    ?? normalised.match(/\bchapter\s+(\d{1,3})\s+of\s+(?:the\s+)?dhammapada\b/i)
    ?? normalised.match(/\bdhp\s+ch(?:apter)?\.?\s*(\d{1,3})\b/i);
  if (dhpChapter) {
    const chapter = Number(dhpChapter[1]);
    const rangeUid = Number.isInteger(chapter) ? DHP_CHAPTER_RANGE_UIDS[chapter] : undefined;
    const knownMissing = !rangeUid || chapter < 1 || chapter > DHP_CHAPTER_COUNT;
    const loc: SuttaLocator = {
      collection: 'Dhp',
      discourse: `Chapter ${chapter}`,
      raw: `Dhammapada Chapter ${chapter}`,
      uid: rangeUid ?? `dhp-chapter-${chapter}`,
      knownMissing,
    };
    explicit.push({ loc, score: scoreLocator(loc) });
  }

  // Full-name / acronym nikāya locators (keep dotted refs intact). Scan all hits and score.
  const nikayaRe =
    /\b(sutta\s*nip[aā]ta|suttanipata|dhammapada|d[iī]gha(?:nik[aā]ya)?|majjhima(?:nik[aā]ya)?|sa[mṃ]yutta(?:nik[aā]ya)?|a[nṅ]guttara(?:nik[aā]ya)?|khuddakap[aā][tṭ]ha|itivuttaka|ud[aā]na|therag[aā]th[aā]|ther[iī]g[aā]th[aā]|DN|MN|SN|AN|Kp|Iti|Ud|Snp|Thag|Thig|Dhp)\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let nikaya: RegExpExecArray | null;
  while ((nikaya = nikayaRe.exec(normalised)) !== null) {
    if (isFalseNikayaHit(normalised, nikaya.index)) continue;
    const resolvedCollection = resolveCollectionLabel(nikaya[1]!);
    if (!resolvedCollection) continue;
    const discourse = nikaya[2]!;
    const loc: SuttaLocator = {
      collection: resolvedCollection,
      discourse,
      raw: `${resolvedCollection} ${discourse}`,
      uid: toSuttaUid(resolvedCollection, discourse),
    };
    explicit.push({ loc, score: scoreLocator(loc) });
  }

  // Explicit citations always win over named-discourse inference (e.g. “MN 21 on metta” → mn21).
  if (explicit.length) {
    explicit.sort((a, b) => b.score - a.score);
    return explicit[0]!.loc;
  }

  // Named-discourse aliases only when no explicit locator is available.
  if (/mett[aā]|karaniya|karaṇīya/i.test(normalised)) return mettaAliasLocator();
  if (/satipa[tṭ]+h[aā]na/i.test(normalised)) return satipatthanaAliasLocator();
  return null;
}

function prefersTheravada(query: PrimaryTextQuery): boolean {
  return /theravad|sri\s*lanka|sinhala|සිංහල|ථේරවාද/i.test(`${query.question} ${query.schoolHint ?? ''} ${query.language}`);
}

function cleanSegmentText(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function joinSegments(segments: Record<string, string> | null | undefined, limit = 1500): { text: string; ids: string[] } {
  if (!segments || typeof segments !== 'object') return { text: '', ids: [] };
  const ids = Object.keys(segments).filter(id => cleanSegmentText(String(segments[id] ?? '')).length > 0);
  // Prefer body segments (skip :0.x titles when body exists).
  const bodyIds = ids.filter(id => !/:0\./.test(id));
  const ordered = (bodyIds.length ? bodyIds : ids).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const parts: string[] = [];
  for (const id of ordered) {
    const value = cleanSegmentText(String(segments[id] ?? ''));
    if (value) parts.push(value);
  }
  return { text: parts.join(' ').trim().slice(0, limit), ids: ordered };
}

interface SuttaPlexTranslation {
  lang?: string;
  author_uid?: string;
  author?: string;
  is_root?: boolean;
  segmented?: boolean;
}

interface OpenedSutta {
  uid: string;
  pali: string | null;
  translation: string;
  url: string;
  translator: string;
  segmentIds: string[];
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown | null> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function pickTranslator(translations: SuttaPlexTranslation[] | undefined, preferred = 'sujato'): string | null {
  const en = (translations ?? []).filter(t => !t.is_root && String(t.lang ?? '').toLowerCase() === 'en');
  if (!en.length) return null;
  const preferredHit = en.find(t => String(t.author_uid ?? '').toLowerCase() === preferred);
  const segmented = en.find(t => t.segmented);
  const chosen = preferredHit ?? segmented ?? en[0]!;
  return chosen.author_uid || chosen.author || preferred;
}

/**
 * Resolve a compact uid through suttaplex / legacy suttas APIs.
 * Always consults `/api/suttas/<uid>` for `range_uid` (an1.1 → an1.1-10, dhp1 → dhp1-20),
 * even when suttaplex already returns a compact leaf id.
 */
export async function resolveSuttaUid(
  loc: SuttaLocator,
  signal?: AbortSignal,
): Promise<{ uid: string; translator: string | null } | null> {
  if (loc.knownMissing) return null;

  const plexUrl = `https://suttacentral.net/api/suttaplex/${encodeURIComponent(loc.uid)}`;
  const plexBody = await fetchJson(plexUrl, signal);
  const plexItem = Array.isArray(plexBody) ? plexBody[0] : plexBody;
  const plex = (plexItem && typeof plexItem === 'object' ? plexItem : null) as {
    uid?: string | null;
    range_uid?: string | null;
    translations?: SuttaPlexTranslation[];
    acronym?: string | null;
  } | null;

  let translator = pickTranslator(plex?.translations);
  const plexUid = String(plex?.uid ?? plex?.range_uid ?? '').trim() || null;

  // Prefer range_uid from /api/suttas even when plex returns a compact leaf (dhp1 / an1.1).
  const suttaBody = (await fetchJson(
    `https://suttacentral.net/api/suttas/${encodeURIComponent(loc.uid)}?lang=en&siteLanguage=en`,
    signal,
  )) as {
    range_uid?: string | null;
    suttaplex?: { uid?: string | null; range_uid?: string | null; translations?: SuttaPlexTranslation[] };
    candidate_authors?: Array<{ author_uid?: string; lang?: string }>;
  } | null;

  const ranged =
    String(suttaBody?.range_uid ?? suttaBody?.suttaplex?.range_uid ?? '').trim() || null;
  const uid = ranged || plexUid || String(suttaBody?.suttaplex?.uid ?? '').trim() || null;
  if (!uid) return null;

  if (!translator) {
    translator = pickTranslator(suttaBody?.suttaplex?.translations);
    if (!translator && Array.isArray(suttaBody?.candidate_authors)) {
      const enAuthor = suttaBody!.candidate_authors!.find(a => String(a.lang ?? '').toLowerCase() === 'en');
      translator = enAuthor?.author_uid ?? null;
    }
  }

  if (ranged && ranged !== plexUid) {
    const rangedPlexBody = await fetchJson(`https://suttacentral.net/api/suttaplex/${encodeURIComponent(uid)}`, signal);
    const rangedItem = Array.isArray(rangedPlexBody) ? rangedPlexBody[0] : rangedPlexBody;
    const rangedPlex = (rangedItem && typeof rangedItem === 'object' ? rangedItem : null) as {
      translations?: SuttaPlexTranslation[];
    } | null;
    translator = pickTranslator(rangedPlex?.translations) ?? translator;
  }

  return { uid, translator: translator ?? 'sujato' };
}

async function fetchBilaraSutta(
  uid: string,
  translator: string,
  signal?: AbortSignal,
): Promise<OpenedSutta | null> {
  const bilaraUrl = `https://suttacentral.net/api/bilarasuttas/${encodeURIComponent(uid)}/${encodeURIComponent(translator)}?lang=en`;
  const body = (await fetchJson(bilaraUrl, signal)) as {
    root_text?: Record<string, string> | null;
    translation_text?: Record<string, string> | null;
    msg?: string;
  } | null;
  if (!body || body.msg === 'Not Found') return null;
  const root = joinSegments(body.root_text ?? undefined);
  const tr = joinSegments(body.translation_text ?? undefined);
  if (tr.text.length < 20) return null;
  return {
    uid,
    pali: root.text || null,
    translation: tr.text,
    url: `https://suttacentral.net/${uid}/en/${translator}`,
    translator,
    segmentIds: tr.ids.length ? tr.ids : root.ids,
  };
}

async function fetchLegacySutta(uid: string, signal?: AbortSignal): Promise<OpenedSutta | null> {
  const url = `https://suttacentral.net/api/suttas/${encodeURIComponent(uid)}?lang=en&siteLanguage=en`;
  const body = (await fetchJson(url, signal)) as {
    translation?: { text?: string; author_uid?: string; author?: string };
    root_text?: { text?: string } | string | null;
    bilara_root_text?: Record<string, string> | null;
    bilara_translated_text?: Record<string, string> | null;
    range_uid?: string | null;
    suttaplex?: { uid?: string | null; range_uid?: string | null };
  } | null;
  if (!body) return null;

  // If this compact uid is only a pointer into a ranged leaf, open the range instead.
  const ranged = String(body.range_uid ?? body.suttaplex?.range_uid ?? '').trim();
  if (ranged && ranged !== uid) {
    const bilara = await fetchBilaraSutta(ranged, 'sujato', signal);
    if (bilara) return bilara;
    return fetchLegacySutta(ranged, signal);
  }

  if (body.bilara_translated_text && typeof body.bilara_translated_text === 'object') {
    const root = joinSegments(body.bilara_root_text ?? undefined);
    const tr = joinSegments(body.bilara_translated_text);
    if (tr.text.length >= 20) {
      return {
        uid,
        pali: root.text || null,
        translation: tr.text,
        url: `https://suttacentral.net/${uid}`,
        translator: body.translation?.author || body.translation?.author_uid || 'SuttaCentral translator',
        segmentIds: tr.ids,
      };
    }
  }

  const translation = String(body.translation?.text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (translation.length < 20) return null;
  const paliRaw = typeof body.root_text === 'string'
    ? body.root_text
    : String((body.root_text as { text?: string } | null | undefined)?.text ?? '');
  const pali = paliRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || null;
  return {
    uid,
    pali,
    translation: translation.slice(0, 1500),
    url: `https://suttacentral.net/${uid}`,
    translator: body.translation?.author || body.translation?.author_uid || 'SuttaCentral translator',
    segmentIds: [`${uid}:opened`],
  };
}

async function fetchSuttaCentral(loc: SuttaLocator, signal?: AbortSignal): Promise<OpenedSutta | null> {
  const resolved = await resolveSuttaUid(loc, signal);
  if (!resolved) return null;
  const translator = resolved.translator || 'sujato';
  const bilara = await fetchBilaraSutta(resolved.uid, translator, signal);
  if (bilara) return bilara;
  // When preferred slug isn't sujato / Bilara miss — try legacy HTML/json suttas endpoint.
  if (translator !== 'sujato') {
    const fallbackBilara = await fetchBilaraSutta(resolved.uid, 'sujato', signal);
    if (fallbackBilara) return fallbackBilara;
  }
  return fetchLegacySutta(resolved.uid, signal);
}

export function buddhistFixtureRecords(query: PrimaryTextQuery): ComparativeEvidenceRecord[] {
  const now = new Date().toISOString();
  const loc = parseSuttaLocator(query.locatorHint ?? query.question) ?? {
    collection: 'Snp',
    discourse: '1.8',
    raw: 'Snp 1.8 (Karaṇīya Metta Sutta)',
    uid: 'snp1.8',
  };
  if (loc.knownMissing) return [];
  const pali = 'Mettañ ca sabba-lokasmiṃ mānasam bhāvaye aparimāṇaṃ';
  const translation =
    query.language === 'ta'
      ? 'எல்லா உலகிலும் அளவற்ற அன்பையே மனதில் வளர்க்க வேண்டும்.'
      : query.language === 'si'
        ? 'සියලු ලෝකය තුළ අපරිමිත මෙත්තාව මනසින් වඩන්න.'
        : 'One should cultivate a boundless heart of loving-kindness for all the world.';
  const school = prefersTheravada(query) ? 'Theravāda (Pāli Canon priority)' : 'Buddhist (tradition not generalised)';
  const segmentId = `${loc.uid}:1.1`;
  return [
    {
      id: `buddhism:sc:${loc.uid}:${segmentId}:fixture`,
      tradition: 'buddhism',
      school,
      work: loc.raw,
      locator: `${loc.raw} · segment ${segmentId}`,
      edition: `SuttaCentral Bilara ${SUTTACENTRAL_PINNED_REVISION} (fixture)`,
      translatorOrAuthor: 'Bhikkhu Sujato (fixture attribution)',
      language: query.language,
      sourceClass: 'translation',
      canonicalUrl: `https://suttacentral.net/${loc.uid}/en/sujato`,
      retrievedAt: now,
      revisionOrDigest: digest(`${SUTTACENTRAL_PINNED_REVISION}|${translation}`),
      permittedExcerpt: translation,
      context: `Pāli: ${pali}. Pinned revision ${SUTTACENTRAL_PINNED_REVISION}. Local Sri Lankan scholarship is labelled separately when cited.`,
      rights: rightsForBilaraEdition('sujato'),
      originalText: pali,
      translationText: translation,
    },
  ];
}

export function createSuttaCentralAdapter(): TraditionSourceAdapter {
  return {
    tradition: 'buddhism',
    providerId: 'suttacentral-bilara',
    displayName: 'SuttaCentral Bilara',
    rights: { ...BUDDHIST_SOURCE_RIGHTS },
    async fetchPrimary(query) {
      if (query.fixtureMode) {
        const loc = parseSuttaLocator(query.locatorHint ?? query.question);
        if (loc?.knownMissing) {
          return missingEditionResult(
            'suttacentral-bilara',
            loc.raw,
            `Non-Existent Citation Notice: ${loc.raw} is outside the Dhammapada (chapters 1–${DHP_CHAPTER_COUNT}, ${423} verses). No keyword verse was substituted.`,
          );
        }
        const records = buddhistFixtureRecords(query);
        if (!records.length) {
          return missingEditionResult(
            'suttacentral-bilara',
            loc?.raw ?? 'requested passage',
            'No fixture text exists for this sutta locator. No model memory was substituted.',
          );
        }
        return {
          availability: 'simulated',
          records,
          detail: 'Simulated SuttaCentral Bilara text (fixture). Not a live SC API call.',
          provider: 'suttacentral-bilara',
          liveCallMade: false,
        };
      }
      const loc = parseSuttaLocator(query.locatorHint ?? query.question);
      if (!loc) {
        return missingEditionResult(
          'suttacentral-bilara',
          'unspecified',
          'No sutta locator resolved (e.g. MN 10, Snp 1.8). No model memory was substituted.',
        );
      }
      if (loc.knownMissing) {
        return missingEditionResult(
          'suttacentral-bilara',
          loc.raw,
          `Non-Existent Citation Notice: ${loc.raw} is outside the Dhammapada (chapters 1–${DHP_CHAPTER_COUNT}, ${423} verses). No keyword verse was substituted.`,
        );
      }
      const signal = query.signal ?? AbortSignal.timeout(15_000);
      const now = new Date().toISOString();
      try {
        const opened = await fetchSuttaCentral(loc, signal);
        if (!opened) {
          return {
            ...missingEditionResult('suttacentral-bilara', loc.raw),
            liveCallMade: true,
          };
        }
        const school = prefersTheravada(query) ? 'Theravāda (Pāli Canon priority)' : null;
        const primarySegment = opened.segmentIds[0] ?? `${opened.uid}:opened`;
        const contentDigest = digest(opened.translation);
        const record: ComparativeEvidenceRecord = {
          id: `buddhism:sc:${opened.uid}:${contentDigest}`,
          tradition: 'buddhism',
          school,
          work: loc.raw,
          locator: `${loc.raw} · segment ${primarySegment}`,
          edition: 'SuttaCentral Bilara API (live, unpinned tip)',
          translatorOrAuthor: opened.translator,
          language: 'en',
          sourceClass: 'translation',
          canonicalUrl: opened.url,
          retrievedAt: now,
          revisionOrDigest: contentDigest,
          permittedExcerpt: opened.translation,
          context: opened.pali
            ? `Pāli excerpt: ${opened.pali.slice(0, 280)}. Segments: ${opened.segmentIds.slice(0, 8).join(', ')}${opened.segmentIds.length > 8 ? '…' : ''}. Live retrieval — not pinned to ${SUTTACENTRAL_PINNED_REVISION}.`
            : `Pāli root text not returned for this uid. Live retrieval — not pinned to ${SUTTACENTRAL_PINNED_REVISION}.`,
          rights: {
            ...rightsForBilaraEdition(opened.translator),
            canonicalUrl: opened.url,
          },
          originalText: opened.pali,
          translationText: opened.translation,
        };
        return {
          availability: 'live',
          records: [record],
          detail: `Opened ${loc.raw} as ${opened.uid} from SuttaCentral Bilara (${opened.segmentIds.length} segment(s); unpinned tip; fixture pin ${SUTTACENTRAL_PINNED_REVISION} unused).`,
          provider: 'suttacentral-bilara',
          liveCallMade: true,
        };
      } catch (err) {
        return unavailableResult(
          'suttacentral-bilara',
          err instanceof Error ? err.message : 'SuttaCentral adapter failed.',
        );
      }
    },
  };
}
