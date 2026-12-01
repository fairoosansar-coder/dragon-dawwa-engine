import { gunzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
export { sunnahComHadithUrl, sunnahNumberForUrl } from '../shared/sunnahReference.ts';

/**
 * Read-only Sunnah.com dual-reference lookup from the local reference cache.
 * Populated offline by `scripts/sync-sunnah-cache.ts` (SQL dump ± API backfill).
 * This module must NEVER call api.sunnah.com or read SUNNAH_API_KEY.
 */

/** Sunnah.com cross-link for an Open Passage classic-reader key. Numbers stay strings. */
export interface SunnahCrossLink {
  sunnahCollection: string;
  /** Printed Sunnah.com hadith number (e.g. "8 a", "402b"). Never coerced to integer. */
  sunnahNumber: string;
  arabicURN: number;
  match: 'same' | 'different';
}

interface LinkedMapFile {
  version: number;
  acceptedLinks: number;
  links: Record<
    string,
    {
      sunnahCollection: string;
      sunnahNumber: string;
      arabicURN: number;
      match: 'same' | 'different';
    }
  >;
}

const REF_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../data/reference');
const MAP_PATH_GZ = join(REF_DIR, 'sunnah-linked-map.json.gz');
const MAP_PATH = join(REF_DIR, 'sunnah-linked-map.json');

let cached: Map<string, SunnahCrossLink> | null = null;

function readLinkedMapJson(): LinkedMapFile {
  if (existsSync(MAP_PATH_GZ)) {
    return JSON.parse(gunzipSync(readFileSync(MAP_PATH_GZ)).toString('utf8')) as LinkedMapFile;
  }
  return JSON.parse(readFileSync(MAP_PATH, 'utf8')) as LinkedMapFile;
}

function loadMap(): Map<string, SunnahCrossLink> {
  if (cached) return cached;
  const raw = readLinkedMapJson();
  const map = new Map<string, SunnahCrossLink>();
  for (const [key, value] of Object.entries(raw.links)) {
    // Keys are "collection\\tnumber"; never parse number as integer.
    map.set(key, {
      sunnahCollection: value.sunnahCollection,
      sunnahNumber: String(value.sunnahNumber),
      arabicURN: value.arabicURN,
      match: value.match,
    });
  }
  cached = map;
  return map;
}

/** Build the lookup key. `opNumber` must remain the edition's printed string form. */
export function sunnahLinkKey(opCollection: string, opNumber: string | number): string {
  return `${opCollection}\t${String(opNumber)}`;
}

/**
 * Return an accepted Sunnah.com cross-link for a classic-reader key, or null.
 * Keys absent from the accepted map stay unlinked (including Malik until API-backfill rematch).
 */
export function lookupSunnahCrossLink(opCollection: string, opNumber: string | number): SunnahCrossLink | null {
  return loadMap().get(sunnahLinkKey(opCollection, opNumber)) ?? null;
}

/** Test helper: reset the in-memory cache (e.g. after swapping the map path in tests). */
export function resetSunnahReferenceCache(): void {
  cached = null;
}

/** Test helper: inject accepted links (including Malik after API-backfill rematch). */
export function setSunnahReferenceLinksForTest(links: Record<string, SunnahCrossLink>): void {
  cached = new Map(Object.entries(links));
}
