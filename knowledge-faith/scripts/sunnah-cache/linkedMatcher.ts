import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGzip, gunzipSync } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { OP_READER_COLLECTIONS } from './columns.ts';

const TAGS =
  /<\/?[A-Za-z][^>]*>|\[\/?(?:narrator|prematn|matn|postmatn|sanad|isnad|grade|footnote|comment)(?:\s+[^\]]*)?\]/gi;

function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

/** Exact normalized signature used by the handover compare.py matcher. */
export function textSignature(raw: string | null | undefined): string {
  if (!raw) return '';
  let t = decodeEntities(raw.replace(TAGS, ' ')).normalize('NFKD').toLocaleLowerCase();
  let out = '';
  for (const ch of t) {
    if (ch === 'ـ') continue;
    // letters + digits only (Unicode alnum), never fuzzy / translated.
    if (/[\p{L}\p{N}]/u.test(ch)) out += ch;
  }
  return out.length >= 24 ? sha256Text(out) : '';
}

function mapCollection(collection: string, bookNumber: string): string {
  if (collection === 'forty') {
    if (bookNumber === '1') return 'nawawi';
    if (bookNumber === '2') return 'qudsi';
    return 'forty/3';
  }
  return collection;
}

interface EditionHadith {
  hadithnumber: number | string;
  text: string;
  grades?: unknown[];
  reference?: { book?: number | string };
}

interface EditionFile {
  hadiths: EditionHadith[];
}

interface OpEntry {
  ara?: { sig: string; filled: boolean; book: string; grades: unknown[] };
  eng?: { sig: string; filled: boolean; book: string; grades: unknown[] };
  tam?: { sig: string; filled: boolean; book: string; grades: unknown[] };
}

export type MatchStatus =
  | 'text-same-number'
  | 'text-different-number'
  | 'ambiguous-text-or-reader-key'
  | 'ambiguous-number-only'
  | 'number-only-unverified'
  | 'no-exact-link'
  | 'no-source-collection';

export interface AcceptedLink {
  sunnahCollection: string;
  /** Printed Sunnah number — always a string (e.g. "8 a", "402b"). */
  sunnahNumber: string;
  arabicURN: number;
  match: 'same' | 'different';
}

export interface MatcherResult {
  acceptedLinks: number;
  sameNumber: number;
  differentNumber: number;
  unresolvedUnlinked: number;
  links: Record<string, AcceptedLink>;
  statusCounts: Record<string, number>;
}

type EditionLoad =
  | { ok: true; file: EditionFile }
  | { ok: false; reason: string };

async function loadEditionJson(
  collection: string,
  lang: 'eng' | 'ara' | 'tam',
  editionsDir: string | null,
  fetchImpl: typeof fetch,
): Promise<EditionLoad> {
  const stem = `${lang}-${collection}`;
  if (editionsDir) {
    for (const name of [`${stem}.json`, `${stem}.min.json`]) {
      const path = join(editionsDir, name);
      if (existsSync(path)) {
        const file = JSON.parse(readFileSync(path, 'utf8')) as EditionFile;
        if (!file?.hadiths?.length) return { ok: false, reason: `${path} has no hadiths` };
        return { ok: true, file };
      }
    }
    return { ok: false, reason: `missing local edition ${stem} under ${editionsDir}` };
  }
  const url = `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/${stem}.min.json`;
  try {
    const res = await fetchImpl(url);
    if (!res.ok) return { ok: false, reason: `${url} → HTTP ${res.status}` };
    const file = (await res.json()) as EditionFile;
    if (!file?.hadiths?.length) return { ok: false, reason: `${url} has no hadiths` };
    return { ok: true, file };
  } catch (err) {
    return { ok: false, reason: `${url} failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * Re-run the normalized full-text linked_reader matcher against the offline SQLite cache.
 * Never overwrites Open Passage text/grades; unresolved keys stay unlinked; numbers stay strings.
 */
export async function runLinkedReaderMatcher(opts: {
  sqlitePath: string;
  editionsDir?: string | null;
  fetchImpl?: typeof fetch;
  collections?: readonly string[];
  log?: (msg: string) => void;
}): Promise<MatcherResult> {
  const log = opts.log ?? console.log;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const collections = opts.collections ?? OP_READER_COLLECTIONS;
  const db = new DatabaseSync(opts.sqlitePath, { readOnly: true });

  try {
    const table = db.prepare('SELECT * FROM HadithTable').all() as Array<Record<string, unknown>>;
    const byNum = new Map<string, Set<number>>();
    const idx = new Map<string, Set<number>>();
    const rindex = new Map<string, Set<string>>();
    const urnmap = new Map<number, Record<string, unknown>>();
    const srcCount = new Map<string, number>();

    for (const r of table) {
      const mapped = mapCollection(String(r.collection), String(r.bookNumber ?? ''));
      const urn = Number(r.arabicURN);
      urnmap.set(urn, r);
      srcCount.set(mapped, (srcCount.get(mapped) ?? 0) + 1);
      const numKey = `${mapped}\t${String(r.hadithNumber)}`;
      if (!byNum.has(numKey)) byNum.set(numKey, new Set());
      byNum.get(numKey)!.add(urn);
      for (const [lang, field] of [
        ['ara', 'arabicText'],
        ['eng', 'englishText'],
      ] as const) {
        const sig = textSignature(r[field] as string | null);
        if (!sig) continue;
        const k = `${mapped}\t${lang}\t${sig}`;
        if (!idx.has(k)) idx.set(k, new Set());
        idx.get(k)!.add(urn);
      }
    }

    const op = new Map<string, OpEntry>();
    const ambiguousEditions = new Set<string>();
    const seenLangKeys = new Set<string>();
    const missingRequired: string[] = [];
    let loadedRequired = 0;

    for (const collection of collections) {
      for (const lang of ['ara', 'eng', 'tam'] as const) {
        if (lang === 'tam' && collection !== 'bukhari' && collection !== 'muslim') continue;
        const required = lang === 'ara' || lang === 'eng';
        const loaded = await loadEditionJson(collection, lang, opts.editionsDir ?? null, fetchImpl);
        if (!loaded.ok) {
          if (required) missingRequired.push(`${lang}-${collection}: ${loaded.reason}`);
          else log(`[matcher] optional edition skipped: ${lang}-${collection} (${loaded.reason})`);
          continue;
        }
        const file = loaded.file;
        if (required) loadedRequired += 1;
        log(`[matcher] loaded ${lang}-${collection}: ${file.hadiths.length} rows`);
        for (const h of file.hadiths) {
          const n = String(h.hadithnumber);
          const key = `${collection}\t${n}`;
          const langKey = `${collection}\t${n}\t${lang}`;
          if (seenLangKeys.has(langKey)) ambiguousEditions.add(key);
          seenLangKeys.add(langKey);
          const entry = op.get(key) ?? {};
          entry[lang] = {
            sig: textSignature(h.text),
            filled: Boolean(h.text?.trim()),
            book: String(h.reference?.book ?? ''),
            grades: h.grades ?? [],
          };
          op.set(key, entry);
        }
      }
    }

    if (missingRequired.length) {
      throw new Error(
        `Required OP editions unavailable; refusing to publish linked map (existing artifacts preserved):\n- ${missingRequired.join('\n- ')}`,
      );
    }
    if (!loadedRequired || op.size === 0) {
      throw new Error(
        'Matcher loaded zero OP reader keys; refusing to publish an empty linked map over existing artifacts',
      );
    }

    // Build reverse index of OP signatures for uniqueness checks.
    for (const [key, entry] of op) {
      const [collection, n] = key.split('\t') as [string, string];
      for (const lang of ['ara', 'eng'] as const) {
        const sig = entry[lang]?.sig;
        if (!sig) continue;
        const rk = `${collection}\t${lang}\t${sig}`;
        if (!rindex.has(rk)) rindex.set(rk, new Set());
        rindex.get(rk)!.add(n);
      }
    }

    const links: Record<string, AcceptedLink> = {};
    const statusCounts: Record<string, number> = {};
    let sameNumber = 0;
    let differentNumber = 0;

    for (const [key, entry] of op) {
      const [collection, n] = key.split('\t') as [string, string];
      const strict = new Set<number>();
      const allc = new Set<number>();
      for (const lang of ['ara', 'eng'] as const) {
        const sig = entry[lang]?.sig;
        if (!sig) continue;
        const found = idx.get(`${collection}\t${lang}\t${sig}`) ?? new Set();
        for (const u of found) allc.add(u);
        if (found.size === 1 && (rindex.get(`${collection}\t${lang}\t${sig}`)?.size ?? 0) === 1) {
          for (const u of found) strict.add(u);
        }
      }
      const same = byNum.get(`${collection}\t${n}`) ?? new Set();
      let status: MatchStatus;
      if (!srcCount.has(collection)) status = 'no-source-collection';
      else if (
        ambiguousEditions.has(key) ||
        strict.size > 1 ||
        (strict.size > 0 && [...allc].some(u => !strict.has(u))) ||
        (allc.size > 0 && strict.size === 0)
      ) {
        status = 'ambiguous-text-or-reader-key';
      } else if (strict.size === 1) {
        const urn = [...strict][0]!;
        status = same.has(urn) ? 'text-same-number' : 'text-different-number';
      } else if (same.size > 1) status = 'ambiguous-number-only';
      else if (same.size === 1) status = 'number-only-unverified';
      else status = 'no-exact-link';

      statusCounts[status] = (statusCounts[status] ?? 0) + 1;

      if (status === 'text-same-number' || status === 'text-different-number') {
        const urn = [...strict][0]!;
        const ref = urnmap.get(urn)!;
        const sunnahNumber = String(ref.hadithNumber);
        const sunnahCollection = mapCollection(String(ref.collection), String(ref.bookNumber ?? ''));
        links[key] = {
          sunnahCollection,
          sunnahNumber,
          arabicURN: urn,
          match: status === 'text-same-number' ? 'same' : 'different',
        };
        if (status === 'text-same-number') sameNumber += 1;
        else differentNumber += 1;
      }
    }

    const acceptedLinks = Object.keys(links).length;
    const unresolvedUnlinked = [...op.keys()].length - acceptedLinks;
    log(
      `[matcher] accepted=${acceptedLinks} same=${sameNumber} different=${differentNumber} unresolved=${unresolvedUnlinked}`,
    );

    return {
      acceptedLinks,
      sameNumber,
      differentNumber,
      unresolvedUnlinked,
      links,
      statusCounts,
    };
  } finally {
    db.close();
  }
}

/** Write the accepted-link map used by the live reader (gzip preferred). Never includes OP text/grades. */
export async function writeLinkedMap(
  outDir: string,
  result: MatcherResult,
  extra: Record<string, unknown> = {},
): Promise<{ jsonPath: string; gzPath: string }> {
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    acceptedLinks: result.acceptedLinks,
    sameNumber: result.sameNumber,
    differentNumber: result.differentNumber,
    unresolvedUnlinked: result.unresolvedUnlinked,
    statusCounts: result.statusCounts,
    ...extra,
    links: result.links,
  };
  const jsonPath = join(outDir, 'sunnah-linked-map.json');
  const gzPath = join(outDir, 'sunnah-linked-map.json.gz');
  const body = JSON.stringify(payload);
  const tmpJson = `${jsonPath}.tmp-${process.pid}`;
  const tmpGz = `${gzPath}.tmp-${process.pid}`;

  writeFileSync(tmpJson, body);
  // Validate JSON round-trip before publishing.
  JSON.parse(readFileSync(tmpJson, 'utf8'));

  const gzip = createGzip();
  const out = createWriteStream(tmpGz);
  gzip.pipe(out);
  gzip.end(body);
  await finished(out);
  // Validate gzip round-trip before publishing.
  JSON.parse(gunzipSync(readFileSync(tmpGz)).toString('utf8'));

  // Atomic replace: never truncate the live map before the new artifact is ready.
  renameSync(tmpJson, jsonPath);
  renameSync(tmpGz, gzPath);
  return { jsonPath, gzPath };
}

/** Upsert classic_crosswalk + linked_reader view from matcher output (does not alter HadithTable text). */
export function packageLinkedReader(sqlitePath: string, result: MatcherResult): void {
  const db = new DatabaseSync(sqlitePath);
  try {
    db.exec(`
      DROP VIEW IF EXISTS linked_reader;
      DROP TABLE IF EXISTS classic_crosswalk;
      CREATE TABLE classic_crosswalk (
        op_collection TEXT,
        op_number TEXT,
        status TEXT,
        unique_normalized_text_language TEXT,
        sunnah_arabicURN TEXT,
        sunnah_hadithNumber TEXT,
        sunnah_book TEXT,
        op_english_book TEXT,
        same_number_candidate_urns TEXT,
        any_exact_text_candidate_urns TEXT
      );
      CREATE UNIQUE INDEX reader_key ON classic_crosswalk(op_collection, op_number);
      CREATE UNIQUE INDEX accepted_urn ON classic_crosswalk(sunnah_arabicURN) WHERE sunnah_arabicURN IS NOT NULL;
    `);
    const insert = db.prepare(
      `INSERT INTO classic_crosswalk(
        op_collection, op_number, status, unique_normalized_text_language,
        sunnah_arabicURN, sunnah_hadithNumber, sunnah_book, op_english_book,
        same_number_candidate_urns, any_exact_text_candidate_urns
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    db.exec('BEGIN');
    for (const [key, link] of Object.entries(result.links)) {
      const [opCollection, opNumber] = key.split('\t') as [string, string];
      insert.run(
        opCollection,
        opNumber,
        link.match === 'same' ? 'text-same-number' : 'text-different-number',
        '',
        String(link.arabicURN),
        link.sunnahNumber,
        null,
        null,
        null,
        null,
      );
    }
    db.exec('COMMIT');
    db.exec(`
      CREATE VIEW linked_reader AS
      SELECT c.op_collection, c.op_number, c.status, c.unique_normalized_text_language, s.*
      FROM classic_crosswalk c
      JOIN HadithTable s ON c.sunnah_arabicURN = CAST(s.arabicURN AS TEXT);
    `);
    const integrity = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
    if (integrity[0]?.integrity_check !== 'ok') {
      throw new Error(`integrity_check failed after packaging: ${JSON.stringify(integrity)}`);
    }
  } finally {
    db.close();
  }
}
