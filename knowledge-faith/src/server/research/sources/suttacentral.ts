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

export const BUDDHIST_SOURCE_RIGHTS = {
  source: 'SuttaCentral Bilara data',
  conditions:
    'Pin a revision. Preserve collection, discourse, segment IDs, original language, and translator. Check edition-specific permissions. Identify Theravāda or another tradition explicitly. Never generalise one monk’s interpretation to all Buddhists.',
  generatedWork: false,
  checkedOn: CHECKED_ON,
  attributionRequired: true,
  fullTextStorageAllowed: true,
  narrationReuseAllowed: false,
  canonicalUrl: 'https://suttacentral.net/',
} as const;

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

/** Recognise common Pāli Canon locators: MN 10, DN 22, SN 56.11, AN 3.65, Metta Sutta, Karaniya. */
export function parseSuttaLocator(text: string): { collection: string; discourse: string; raw: string } | null {
  const nikaya = text.match(/\b(DN|MN|SN|AN|Kp|Iti|Ud|Snp|Thag|Thig|Dhp)\s*([0-9]+(?:\.[0-9]+)?)\b/i);
  if (nikaya) {
    const collection = nikaya[1]!.toUpperCase();
    const discourse = nikaya[2]!;
    return { collection, discourse, raw: `${collection} ${discourse}` };
  }
  if (/mett[aā]|karaniya|karaṇīya/i.test(text)) {
    return { collection: 'Snp', discourse: '1.8', raw: 'Snp 1.8 (Karaṇīya Metta Sutta)' };
  }
  if (/satipa[tṭ]+h[aā]na/i.test(text)) {
    return { collection: 'MN', discourse: '10', raw: 'MN 10 (Satipaṭṭhāna Sutta)' };
  }
  return null;
}

function prefersTheravada(query: PrimaryTextQuery): boolean {
  return /theravad|sri\s*lanka|sinhala|සිංහල|ථේරවාද/i.test(`${query.question} ${query.schoolHint ?? ''} ${query.language}`);
}

export function buddhistFixtureRecords(query: PrimaryTextQuery): ComparativeEvidenceRecord[] {
  const now = new Date().toISOString();
  const loc = parseSuttaLocator(query.locatorHint ?? query.question) ?? {
    collection: 'Snp',
    discourse: '1.8',
    raw: 'Snp 1.8 (Karaṇīya Metta Sutta)',
  };
  const pali = 'Mettañ ca sabba-lokasmiṃ mānasam bhāvaye aparimāṇaṃ';
  const translation =
    query.language === 'ta'
      ? 'எல்லா உலகிலும் அளவற்ற அன்பையே மனதில் வளர்க்க வேண்டும்.'
      : query.language === 'si'
        ? 'සියලු ලෝකය තුළ අපරිමිත මෙත්තාව මනසින් වඩන්න.'
        : 'One should cultivate a boundless heart of loving-kindness for all the world.';
  const school = prefersTheravada(query) ? 'Theravāda (Pāli Canon priority)' : 'Buddhist (tradition not generalised)';
  const segmentId = `${loc.collection.toLowerCase()}${loc.discourse.replace('.', '')}:1.1`;
  return [
    {
      id: `buddhism:sc:${loc.collection}.${loc.discourse}:${segmentId}:fixture`,
      tradition: 'buddhism',
      school,
      work: loc.raw,
      locator: `${loc.raw} · segment ${segmentId}`,
      edition: `SuttaCentral Bilara ${SUTTACENTRAL_PINNED_REVISION} (fixture)`,
      translatorOrAuthor: 'Bhikkhu Sujato (fixture attribution)',
      language: query.language,
      sourceClass: 'translation',
      canonicalUrl: `https://suttacentral.net/${loc.collection.toLowerCase()}${loc.discourse.replace('.', '')}`,
      retrievedAt: now,
      revisionOrDigest: digest(`${SUTTACENTRAL_PINNED_REVISION}|${translation}`),
      permittedExcerpt: translation,
      context: `Pāli: ${pali}. Pinned revision ${SUTTACENTRAL_PINNED_REVISION}. Local Sri Lankan scholarship is labelled separately when cited.`,
      rights: { ...BUDDHIST_SOURCE_RIGHTS },
      originalText: pali,
      translationText: translation,
    },
  ];
}

async function fetchSuttaCentral(
  loc: { collection: string; discourse: string },
  signal?: AbortSignal,
): Promise<{ pali: string | null; translation: string; url: string; translator: string } | null> {
  const uid = `${loc.collection.toLowerCase()}${loc.discourse.replace('.', '')}`;
  const url = `https://suttacentral.net/api/suttas/${uid}?lang=en&siteLanguage=en`;
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const body = (await res.json()) as {
    translation?: { text?: string; author_uid?: string; author?: string };
    root_text?: { text?: string };
    suttaplex?: { original_title?: string };
  };
  const translation = String(body.translation?.text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (translation.length < 20) return null;
  const pali = String(body.root_text?.text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || null;
  return {
    pali,
    translation: translation.slice(0, 1500),
    url: `https://suttacentral.net/${uid}`,
    translator: body.translation?.author || body.translation?.author_uid || 'SuttaCentral translator',
  };
}

export function createSuttaCentralAdapter(): TraditionSourceAdapter {
  return {
    tradition: 'buddhism',
    providerId: 'suttacentral-bilara',
    displayName: 'SuttaCentral Bilara',
    rights: { ...BUDDHIST_SOURCE_RIGHTS },
    async fetchPrimary(query) {
      if (query.fixtureMode) {
        return {
          availability: 'simulated',
          records: buddhistFixtureRecords(query),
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
      const signal = query.signal ?? AbortSignal.timeout(15_000);
      const now = new Date().toISOString();
      try {
        const opened = await fetchSuttaCentral(loc, signal);
        if (!opened) {
          return missingEditionResult('suttacentral-bilara', loc.raw);
        }
        const school = prefersTheravada(query) ? 'Theravāda (Pāli Canon priority)' : null;
        const segmentId = `${loc.collection.toLowerCase()}${loc.discourse.replace('.', '')}:opened`;
        // Live SC API responses are tip-of-tree for the uid — do not label them as the
        // fixture pin. Hash the retrieved text only; fixtures keep SUTTACENTRAL_PINNED_REVISION.
        const contentDigest = digest(opened.translation);
        const record: ComparativeEvidenceRecord = {
          id: `buddhism:sc:${loc.collection}.${loc.discourse}:${contentDigest}`,
          tradition: 'buddhism',
          school,
          work: loc.raw,
          locator: `${loc.raw} · segment ${segmentId}`,
          edition: 'SuttaCentral API (live, unpinned tip)',
          translatorOrAuthor: opened.translator,
          language: 'en',
          sourceClass: 'translation',
          canonicalUrl: opened.url,
          retrievedAt: now,
          revisionOrDigest: contentDigest,
          permittedExcerpt: opened.translation,
          context: opened.pali
            ? `Pāli excerpt: ${opened.pali.slice(0, 280)}. Live retrieval — not pinned to ${SUTTACENTRAL_PINNED_REVISION}.`
            : `Pāli root text not returned for this uid. Live retrieval — not pinned to ${SUTTACENTRAL_PINNED_REVISION}.`,
          rights: { ...BUDDHIST_SOURCE_RIGHTS, canonicalUrl: opened.url },
          originalText: opened.pali,
          translationText: opened.translation,
        };
        return {
          availability: 'live',
          records: [record],
          detail: `Opened ${loc.raw} from SuttaCentral live API (unpinned tip; fixture pin ${SUTTACENTRAL_PINNED_REVISION} unused).`,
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
