import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import {
  hasUnquotedSemicolon,
  parseHadithTableDump,
  parseTuple,
  splitTuples,
} from '../scripts/sunnah-cache/parseDump.ts';
import { rebuildSunnahSqlite } from '../scripts/sunnah-cache/buildSqlite.ts';
import { runLinkedReaderMatcher, textSignature } from '../scripts/sunnah-cache/linkedMatcher.ts';
import {
  ApiBackfillError,
  backfillMissingCollections,
} from '../scripts/sunnah-cache/apiBackfill.ts';
import { resolveApiRequestCap, recordApiUsage, readApiBudget, DAILY_LIMIT } from '../scripts/sunnah-cache/apiBudget.ts';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/sunnah');
const miniDump = join(fixtures, 'HadithTable-mini.sql.gz');

test('parseTuple keeps letter-suffixed hadith numbers as strings', () => {
  const row = parseTuple(
    "('muslim','1',1.00,'1','1','8 a',8,301020,'باب','نص','',301021,'Chapter','English','Sahih','2020-01-01',NULL)",
  );
  assert.equal(row.hadithNumber, '8 a');
  assert.equal(typeof row.hadithNumber, 'string');
  assert.equal(row.arabicURN, 301020);
  assert.equal(row.collection, 'muslim');
});

test('splitTuples handles multi-tuple VALUES payloads', () => {
  const tuples = splitTuples("(1),(2),(3)");
  // Our parser expects full SQL tuples; ensure parenthesis splitting works.
  assert.deepEqual(tuples, ['(1)', '(2)', '(3)']);
});

test('stream-parse mini dump ignores DROP/CREATE/LOCK and rebuilds SQLite atomically', async () => {
  assert.ok(existsSync(miniDump));
  const outDir = mkdtempSync(join(tmpdir(), 'sunnah-sync-'));
  try {
    const built = await rebuildSunnahSqlite({ dumpPath: miniDump, outDir });
    assert.equal(built.rows, 3);
    assert.ok(existsSync(built.sqlitePath));
    const db = new DatabaseSync(built.sqlitePath, { readOnly: true });
    try {
      const integrity = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
      assert.equal(integrity[0]?.integrity_check, 'ok');
      const muslim = db
        .prepare(`SELECT hadithNumber FROM HadithTable WHERE collection = 'muslim'`)
        .get() as { hadithNumber: string };
      assert.equal(muslim.hadithNumber, '8 a');
      assert.equal(typeof muslim.hadithNumber, 'string');
      assert.equal(built.collections.bukhari, 2);
      assert.equal(built.collections.muslim, 1);
      assert.equal(built.collections.malik, undefined);
    } finally {
      db.close();
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('parseHadithTableDump counts INSERT groups from gzipped fixture', async () => {
  let n = 0;
  const stats = await parseHadithTableDump(miniDump, () => {
    n += 1;
  });
  assert.equal(n, 3);
  assert.equal(stats.rows, 3);
  assert.ok(stats.insertGroups >= 1);
});

test('textSignature is stable and ignores tags', () => {
  const a = textSignature('Hello [matn]world of testing signatures[/matn] here!!');
  const b = textSignature('hello world of testing signatures here');
  assert.ok(a);
  assert.equal(a, b);
});

test('API backfill inserts missing collection without touching existing rows', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'sunnah-api-'));
  try {
    const built = await rebuildSunnahSqlite({ dumpPath: miniDump, outDir });
    const db = new DatabaseSync(built.sqlitePath);
    try {
      const fetchImpl: typeof fetch = async (input, init) => {
        const url = String(input);
        assert.ok(url.startsWith('https://api.sunnah.com/v1/'));
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('X-API-Key'), 'test-key');
        if (url.includes('/collections/malik/books?')) {
          return new Response(JSON.stringify({ data: [{ bookNumber: '1' }], next: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/collections/malik/books/1/hadiths')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  collection: 'malik',
                  bookNumber: '1',
                  chapterId: '1',
                  hadithNumber: '1',
                  hadith: [
                    {
                      lang: 'en',
                      urn: 910001,
                      body: 'Malik english fixture',
                      chapterTitle: 'Prayer',
                      grades: [{ grade: 'Sahih' }],
                    },
                    {
                      lang: 'ar',
                      urn: 910000,
                      body: 'نص مالكي',
                      chapterTitle: 'الصلاة',
                      grades: [],
                    },
                  ],
                },
              ],
              next: null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('not found', { status: 404 });
      };

      const result = await backfillMissingCollections({
        apiKey: 'test-key',
        collections: ['malik', 'bukhari'],
        db,
        fetchImpl,
        maxRequests: 10,
      });
      assert.deepEqual(result.collections, ['malik']);
      assert.deepEqual(result.skipped, ['bukhari']);
      assert.equal(result.inserted, 1);
      const malik = db
        .prepare(`SELECT hadithNumber, englishText FROM HadithTable WHERE collection = 'malik'`)
        .get() as { hadithNumber: string; englishText: string };
      assert.equal(malik.hadithNumber, '1');
      assert.equal(malik.englishText, 'Malik english fixture');
      const bukhariStill = (
        db.prepare(`SELECT COUNT(*) AS n FROM HadithTable WHERE collection = 'bukhari'`).get() as {
          n: number;
        }
      ).n;
      assert.equal(bukhariStill, 2);
    } finally {
      db.close();
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('server hadith/sunnah modules never call Sunnah API or read SUNNAH_API_KEY', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  for (const rel of ['src/server/hadith.ts', 'src/server/sunnahReference.ts', 'src/shared/sunnahReference.ts']) {
    const src = readFileSync(join(root, rel), 'utf8');
    // Comments may mention the hostname as a prohibition; forbid live call sites.
    assert.equal(/https:\/\/api\.sunnah\.com/.test(src), false, rel);
    assert.equal(/fetch\s*\([^)]*sunnah/i.test(src), false, rel);
    assert.equal(/X-API-Key/.test(src), false, rel);
    assert.equal(/process\.env\.SUNNAH_API_KEY/.test(src), false, rel);
    assert.equal(/VITE_SUNNAH/.test(src), false, rel);
  }
});

test('gzip fixture is readable as a stream', async () => {
  const stream = createReadStream(miniDump).pipe(createGunzip());
  let bytes = 0;
  for await (const chunk of stream) bytes += (chunk as Buffer).length;
  assert.ok(bytes > 100);
});

test('hasUnquotedSemicolon ignores semicolons inside SQL string fields', () => {
  assert.equal(hasUnquotedSemicolon("('a','text; more')"), false);
  assert.equal(hasUnquotedSemicolon("('a','&quot;quoted&quot;');"), true);
  assert.equal(hasUnquotedSemicolon("('a','done');"), true);
});

const FULL_CREATE = `CREATE TABLE \`HadithTable\` (
  \`collection\` TEXT,
  \`bookNumber\` TEXT,
  \`babID\` TEXT,
  \`englishBabNumber\` TEXT,
  \`arabicBabNumber\` TEXT,
  \`hadithNumber\` TEXT,
  \`ourHadithNumber\` INT,
  \`arabicURN\` INT,
  \`arabicBabName\` TEXT,
  \`arabicText\` TEXT,
  \`arabicgrade1\` TEXT,
  \`englishURN\` INT,
  \`englishBabName\` TEXT,
  \`englishText\` TEXT,
  \`englishgrade1\` TEXT,
  \`last_updated\` TEXT,
  \`xrefs\` TEXT
) ENGINE=InnoDB;`;

test('INSERT flush does not truncate when English text contains a semicolon', async () => {
  const sql = `DROP TABLE IF EXISTS \`HadithTable\`;
${FULL_CREATE}
LOCK TABLES \`HadithTable\` WRITE;
INSERT INTO \`HadithTable\` VALUES
('bukhari','1',1.00,'1','1','1',1,100010,'باب','عربي','',100011,'Chapter','He said; then &quot;quoted&quot; continued','Sahih','2020-01-01',NULL),
('bukhari','1',1.00,'1','1','2',2,100020,'باب','عربي2','',100021,'Chapter','Second row','Sahih','2020-01-01',NULL),
('muslim','1',1.00,'1','1','8 a',8,301020,'باب','نص','',301021,'Chapter','Third','Sahih','2020-01-01',NULL);
UNLOCK TABLES;
`;
  const dir = mkdtempSync(join(tmpdir(), 'sunnah-semi-'));
  const dump = join(dir, 'semi.sql.gz');
  try {
    writeFileSync(dump, gzipSync(Buffer.from(sql, 'utf8')));
    let n = 0;
    const stats = await parseHadithTableDump(dump, () => {
      n += 1;
    });
    assert.equal(n, 3);
    assert.equal(stats.rows, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unfinished INSERT at EOF is rejected', async () => {
  const sql = `DROP TABLE IF EXISTS \`HadithTable\`;
${FULL_CREATE}
INSERT INTO \`HadithTable\` VALUES
('bukhari','1',1.00,'1','1','1',1,100010,'باب','عربي','',100011,'Chapter','One','Sahih','2020-01-01',NULL),
`;
  const dir = mkdtempSync(join(tmpdir(), 'sunnah-eof-'));
  const dump = join(dir, 'eof.sql.gz');
  try {
    writeFileSync(dump, gzipSync(Buffer.from(sql, 'utf8')));
    await assert.rejects(
      () => parseHadithTableDump(dump, () => {}),
      /Unfinished INSERT INTO HadithTable/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CREATE TABLE KEY clauses do not pollute column list', async () => {
  const keyed = `CREATE TABLE \`HadithTable\` (
  \`collection\` TEXT,
  \`bookNumber\` TEXT,
  \`babID\` TEXT,
  \`englishBabNumber\` TEXT,
  \`arabicBabNumber\` TEXT,
  \`hadithNumber\` TEXT,
  \`ourHadithNumber\` INT,
  \`arabicURN\` INT,
  \`arabicBabName\` TEXT,
  \`arabicText\` TEXT,
  \`arabicgrade1\` TEXT,
  \`englishURN\` INT,
  \`englishBabName\` TEXT,
  \`englishText\` TEXT,
  \`englishgrade1\` TEXT,
  \`last_updated\` TEXT,
  \`xrefs\` TEXT,
  PRIMARY KEY (\`arabicURN\`),
  UNIQUE KEY \`englishURN\` (\`englishURN\`),
  KEY \`source_number\` (\`collection\`,\`hadithNumber\`)
) ENGINE=InnoDB;
INSERT INTO \`HadithTable\` VALUES
('bukhari','1',1.00,'1','1','1',1,100010,'باب','عربي','',100011,'Chapter','One','Sahih','2020-01-01',NULL);
`;
  const dir = mkdtempSync(join(tmpdir(), 'sunnah-keys-'));
  const dump = join(dir, 'keys.sql.gz');
  try {
    writeFileSync(dump, gzipSync(Buffer.from(keyed, 'utf8')));
    let n = 0;
    const stats = await parseHadithTableDump(dump, () => {
      n += 1;
    });
    assert.equal(n, 1);
    assert.deepEqual(stats.schemaColumns, [
      'collection',
      'bookNumber',
      'babID',
      'englishBabNumber',
      'arabicBabNumber',
      'hadithNumber',
      'ourHadithNumber',
      'arabicURN',
      'arabicBabName',
      'arabicText',
      'arabicgrade1',
      'englishURN',
      'englishBabName',
      'englishText',
      'englishgrade1',
      'last_updated',
      'xrefs',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CREATE TABLE column-order mismatch is rejected', async () => {
  const sql = `CREATE TABLE \`HadithTable\` (
  \`bookNumber\` TEXT,
  \`collection\` TEXT,
  \`babID\` TEXT,
  \`englishBabNumber\` TEXT,
  \`arabicBabNumber\` TEXT,
  \`hadithNumber\` TEXT,
  \`ourHadithNumber\` INT,
  \`arabicURN\` INT,
  \`arabicBabName\` TEXT,
  \`arabicText\` TEXT,
  \`arabicgrade1\` TEXT,
  \`englishURN\` INT,
  \`englishBabName\` TEXT,
  \`englishText\` TEXT,
  \`englishgrade1\` TEXT,
  \`last_updated\` TEXT,
  \`xrefs\` TEXT
) ENGINE=InnoDB;
INSERT INTO \`HadithTable\` VALUES
('bukhari','1',1.00,'1','1','1',1,100010,'باب','عربي','',100011,'Chapter','One','Sahih','2020-01-01',NULL);
`;
  const dir = mkdtempSync(join(tmpdir(), 'sunnah-schema-'));
  const dump = join(dir, 'schema.sql.gz');
  try {
    writeFileSync(dump, gzipSync(Buffer.from(sql, 'utf8')));
    await assert.rejects(
      () => parseHadithTableDump(dump, () => {}),
      /column order mismatch/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('matcher aborts when required editions cannot be loaded (preserves existing map)', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'sunnah-match-fail-'));
  try {
    const built = await rebuildSunnahSqlite({ dumpPath: miniDump, outDir });
    await assert.rejects(
      () =>
        runLinkedReaderMatcher({
          sqlitePath: built.sqlitePath,
          collections: ['bukhari'],
          fetchImpl: async () => {
            throw new Error('cdn down');
          },
        }),
      /Required OP editions unavailable|refusing to publish/,
    );
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('API daily budget persists outside sqlite and clamps run caps', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sunnah-budget-'));
  try {
    const first = resolveApiRequestCap(dir, 100);
    assert.equal(first.cap, 100);
    assert.equal(first.remaining, DAILY_LIMIT);
    recordApiUsage(dir, 90);
    const second = resolveApiRequestCap(dir, 50);
    assert.equal(second.used, 90);
    assert.equal(second.cap, 50);
    recordApiUsage(dir, 50);
    assert.throws(() => resolveApiRequestCap(dir, 'nope'), /nonnegative integer/);
    const almost = resolveApiRequestCap(dir, 10_000);
    assert.equal(almost.cap, DAILY_LIMIT - 140);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('failed API backfill still reports spent requests for budget accounting', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'sunnah-fail-budget-'));
  try {
    const built = await rebuildSunnahSqlite({ dumpPath: miniDump, outDir });
    const db = new DatabaseSync(built.sqlitePath);
    try {
      let calls = 0;
      await assert.rejects(
        () =>
          backfillMissingCollections({
            apiKey: 'test-key',
            collections: ['malik'],
            db,
            maxRequests: 10,
            fetchImpl: async () => {
              calls += 1;
              if (calls === 1) {
                return new Response(JSON.stringify({ data: [{ bookNumber: '1' }], next: null }), {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' },
                });
              }
              return new Response('boom', { status: 500 });
            },
          }),
        (err: unknown) => {
          assert.ok(err instanceof ApiBackfillError);
          assert.equal(err.requests, 2);
          recordApiUsage(outDir, err.requests);
          return true;
        },
      );
      assert.equal(readApiBudget(outDir).used, 2);
    } finally {
      db.close();
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
