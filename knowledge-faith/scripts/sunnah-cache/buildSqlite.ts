import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { finished } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { HADITH_TABLE_COLUMNS, type HadithTableRow } from './columns.ts';
import { parseHadithTableDump } from './parseDump.ts';

const DDL = `
CREATE TABLE HadithTable (
  collection TEXT,
  bookNumber TEXT,
  babID TEXT,
  englishBabNumber TEXT,
  arabicBabNumber TEXT,
  hadithNumber TEXT,
  ourHadithNumber INTEGER NOT NULL,
  arabicURN INTEGER PRIMARY KEY,
  arabicBabName TEXT,
  arabicText TEXT,
  arabicgrade1 TEXT,
  englishURN INTEGER NOT NULL UNIQUE,
  englishBabName TEXT,
  englishText TEXT,
  englishgrade1 TEXT,
  last_updated TEXT,
  xrefs TEXT
);
CREATE INDEX source_number ON HadithTable(collection, hadithNumber);
CREATE INDEX source_book ON HadithTable(collection, bookNumber);
CREATE TABLE import_meta(
  source_sha256 TEXT,
  parsed_rows INTEGER,
  insert_groups INTEGER,
  synced_at TEXT,
  dump_source TEXT,
  api_backfill_collections TEXT
);
CREATE TABLE sync_meta(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export interface BuildSqliteResult {
  sqlitePath: string;
  rows: number;
  insertGroups: number;
  sourceSha256: string;
  collections: Record<string, number>;
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  const stream = createReadStream(path);
  stream.on('data', chunk => hash.update(chunk));
  await finished(stream);
  return hash.digest('hex');
}

function insertRow(db: DatabaseSync, row: HadithTableRow): void {
  const placeholders = HADITH_TABLE_COLUMNS.map(() => '?').join(',');
  const cols = HADITH_TABLE_COLUMNS.join(',');
  const values = HADITH_TABLE_COLUMNS.map(c => row[c]);
  db.prepare(`INSERT OR REPLACE INTO HadithTable (${cols}) VALUES (${placeholders})`).run(...values);
}

/**
 * Rebuild `sunnah-reference.sqlite` atomically:
 * temp file → insert dump rows → integrity_check → rename into place.
 */
export async function rebuildSunnahSqlite(opts: {
  dumpPath: string;
  outDir: string;
  apiBackfillCollections?: string[];
  afterDump?: (db: DatabaseSync) => Promise<void> | void;
}): Promise<BuildSqliteResult> {
  mkdirSync(opts.outDir, { recursive: true });
  const finalPath = join(opts.outDir, 'sunnah-reference.sqlite');
  const tempPath = join(opts.outDir, `sunnah-reference.sqlite.tmp-${process.pid}`);
  const bakPath = join(opts.outDir, 'sunnah-reference.sqlite.bak');

  if (existsSync(tempPath)) unlinkSync(tempPath);

  const sourceSha256 = await sha256File(opts.dumpPath);
  const db = new DatabaseSync(tempPath);
  let rows = 0;
  let insertGroups = 0;
  try {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec(DDL);
    db.exec('BEGIN');
    const stats = await parseHadithTableDump(opts.dumpPath, row => {
      insertRow(db, row);
      rows += 1;
    });
    insertGroups = stats.insertGroups;
    db.exec('COMMIT');

    const dumpCount = (
      db.prepare('SELECT COUNT(*) AS n FROM HadithTable').get() as { n: number }
    ).n;
    if (dumpCount !== rows) {
      throw new Error(`Row count mismatch after dump: parsed ${rows}, sqlite ${dumpCount}`);
    }

    if (opts.afterDump) {
      db.exec('BEGIN');
      await opts.afterDump(db);
      db.exec('COMMIT');
    }

    const integrity = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
      throw new Error(`PRAGMA integrity_check failed: ${JSON.stringify(integrity)}`);
    }

    const finalCount = (
      db.prepare('SELECT COUNT(*) AS n FROM HadithTable').get() as { n: number }
    ).n;
    db.prepare(
      `INSERT INTO import_meta(source_sha256, parsed_rows, insert_groups, synced_at, dump_source, api_backfill_collections)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      sourceSha256,
      finalCount,
      insertGroups,
      new Date().toISOString(),
      opts.dumpPath,
      (opts.apiBackfillCollections ?? []).join(',') || null,
    );

    const collections: Record<string, number> = {};
    for (const row of db.prepare(
      'SELECT collection, COUNT(*) AS n FROM HadithTable GROUP BY collection ORDER BY collection',
    ).all() as Array<{ collection: string; n: number }>) {
      collections[row.collection] = row.n;
    }

    // Re-check after meta inserts
    const integrity2 = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
    if (integrity2.length !== 1 || integrity2[0]?.integrity_check !== 'ok') {
      throw new Error(`PRAGMA integrity_check failed after meta: ${JSON.stringify(integrity2)}`);
    }

    db.close();

    if (existsSync(finalPath)) {
      copyFileSync(finalPath, bakPath);
    }
    renameSync(tempPath, finalPath);
    if (existsSync(bakPath)) {
      try {
        unlinkSync(bakPath);
      } catch {
        /* best-effort cleanup */
      }
    }

    return {
      sqlitePath: finalPath,
      rows: finalCount,
      insertGroups,
      sourceSha256,
      collections,
    };
  } catch (err) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    if (existsSync(tempPath)) unlinkSync(tempPath);
    throw err;
  }
}

export function openReadonlySqlite(path: string): DatabaseSync {
  return new DatabaseSync(path, { readOnly: true });
}

export function referenceDirFromModule(metaUrl: string): string {
  return join(dirname(new URL(metaUrl).pathname), '../../data/reference');
}
