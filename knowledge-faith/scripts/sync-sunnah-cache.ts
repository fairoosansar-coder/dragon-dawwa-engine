#!/usr/bin/env node
/**
 * Official Sunnah.com offline cache sync (monthly / on-demand).
 *
 * - Downloads https://sunnah.com/HadithTable.sql.gz (or `--local <path>`)
 * - Stream-parses INSERT tuples only → rebuilds data/reference/sunnah-reference.sqlite atomically
 * - Optional rate-limited API backfill (`--api-backfill`) for collections missing from the dump
 * - Re-runs the normalized full-text linked_reader matcher and refreshes sunnah-linked-map.json.gz
 *
 * Docs: https://api.sunnah.com · https://sunnah.api-docs.io
 * Snapshot: https://sunnah.com/HadithTable.sql.gz
 *
 * SUNNAH_API_KEY is server/script-only (never VITE_*). Live reader routes must NOT call api.sunnah.com.
 */
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { config as loadDotenv } from 'dotenv';
import {
  ApiBackfillError,
  backfillMissingCollections,
  DEFAULT_BACKFILL_COLLECTIONS,
} from './sunnah-cache/apiBackfill.ts';
import { recordApiUsage, resolveApiRequestCap } from './sunnah-cache/apiBudget.ts';
import { rebuildSunnahSqlite } from './sunnah-cache/buildSqlite.ts';
import {
  packageLinkedReader,
  runLinkedReaderMatcher,
  writeLinkedMap,
} from './sunnah-cache/linkedMatcher.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = join(ROOT, 'data/reference');
const DUMP_URL = 'https://sunnah.com/HadithTable.sql.gz';

loadDotenv({ path: join(ROOT, '.env') });
loadDotenv({ path: join(ROOT, '..', '.env') });

function usage(): never {
  console.log(`Usage: tsx scripts/sync-sunnah-cache.ts [options]

Options:
  --local <path>          Use a local HadithTable.sql[.gz] instead of downloading
  --out-dir <path>        Output directory (default: data/reference)
  --api-backfill          Backfill OP collections missing from the dump via api.sunnah.com
  --collections <list>    Comma list for API backfill (default: malik)
  --editions-dir <path>   Local OP edition JSON directory for the matcher
  --skip-matcher          Skip linked_reader rematch / map export
  --max-api-requests <n>  Cap API calls this run (default 5000/day budget)
  --help                  Show this help

Env:
  SUNNAH_API_KEY          Required only with --api-backfill (X-API-Key). Never expose as VITE_*.
`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = {
    local: null as string | null,
    outDir: DEFAULT_OUT,
    apiBackfill: false,
    collections: [...DEFAULT_BACKFILL_COLLECTIONS],
    editionsDir: null as string | null,
    skipMatcher: false,
    maxApiRequests: null as number | null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--help' || a === '-h') usage();
    else if (a === '--local') opts.local = resolve(argv[++i] ?? '');
    else if (a === '--out-dir') opts.outDir = resolve(argv[++i] ?? '');
    else if (a === '--api-backfill') opts.apiBackfill = true;
    else if (a === '--collections') {
      opts.collections = String(argv[++i] ?? '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    } else if (a === '--editions-dir') opts.editionsDir = resolve(argv[++i] ?? '');
    else if (a === '--skip-matcher') opts.skipMatcher = true;
    else if (a === '--max-api-requests') opts.maxApiRequests = Number(argv[++i]);
    else {
      console.error(`Unknown argument: ${a}`);
      usage();
    }
  }
  return opts;
}

async function downloadDump(dest: string): Promise<void> {
  mkdirSync(dirname(dest), { recursive: true });
  const res = await fetch(DUMP_URL, {
    headers: {
      'User-Agent': 'OpenPassage-SunnahCacheSync/1.0 (+https://github.com/fairoosansar-coder/dragon-dawwa-engine)',
      Accept: 'application/gzip, application/octet-stream, */*',
    },
    redirect: 'follow',
  });
  if (!res.ok || !res.body) {
    throw new Error(
      `Failed to download ${DUMP_URL} (${res.status}). Cloudflare may block automated fetches — use --local <HadithTable.sql.gz>.`,
    );
  }
  const tmp = `${dest}.partial`;
  await pipeline(res.body as unknown as NodeJS.ReadableStream, createWriteStream(tmp));
  // Atomic replace of the downloaded snapshot cache copy
  if (existsSync(dest)) unlinkSync(dest);
  const { renameSync } = await import('node:fs');
  renameSync(tmp, dest);
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.outDir, { recursive: true });

  let dumpPath = opts.local;
  if (!dumpPath) {
    dumpPath = join(opts.outDir, 'HadithTable.sql.gz');
    console.log(`[sync] downloading ${DUMP_URL}`);
    await downloadDump(dumpPath);
  } else if (!existsSync(dumpPath)) {
    throw new Error(`Local dump not found: ${dumpPath}`);
  }
  console.log(`[sync] dump: ${dumpPath}`);

  const apiKey = process.env.SUNNAH_API_KEY?.trim() ?? '';
  if (opts.apiBackfill && !apiKey) {
    throw new Error('SUNNAH_API_KEY is required for --api-backfill (server-only; never VITE_*)');
  }

  let apiCap: number | undefined;
  if (opts.apiBackfill) {
    const resolved = resolveApiRequestCap(opts.outDir, opts.maxApiRequests);
    apiCap = resolved.cap;
    console.log(
      `[sync] API budget ${resolved.day}: used=${resolved.used} remaining=${resolved.remaining} runCap=${resolved.cap}`,
    );
  }

  const built = await rebuildSunnahSqlite({
    dumpPath,
    outDir: opts.outDir,
    apiBackfillCollections: opts.apiBackfill ? opts.collections : [],
    afterDump: opts.apiBackfill
      ? async db => {
          console.log('[sync] API backfill for missing collections:', opts.collections.join(', '));
          try {
            const result = await backfillMissingCollections({
              apiKey,
              collections: opts.collections,
              db,
              maxRequests: apiCap,
            });
            const budget = recordApiUsage(opts.outDir, result.requests);
            console.log('[sync] API backfill result:', result, 'budget:', budget);
          } catch (err) {
            // Persist spent requests even when the backfill aborts mid-run.
            const spent = err instanceof ApiBackfillError ? err.requests : 0;
            if (spent > 0) {
              const budget = recordApiUsage(opts.outDir, spent);
              console.error(`[sync] API backfill failed after ${spent} requests; budget:`, budget);
            }
            throw err;
          }
        }
      : undefined,
  });

  console.log('[sync] sqlite ready:', built);

  if (!opts.skipMatcher) {
    console.log('[sync] re-running linked_reader matcher (OP text/grades untouched)');
    // Throws if required editions cannot be loaded — existing map artifacts are left untouched.
    const matched = await runLinkedReaderMatcher({
      sqlitePath: built.sqlitePath,
      editionsDir: opts.editionsDir,
    });
    if (matched.acceptedLinks <= 0) {
      throw new Error(
        'Matcher produced zero accepted links; refusing to overwrite the shipped sunnah-linked-map',
      );
    }
    packageLinkedReader(built.sqlitePath, matched);
    const written = await writeLinkedMap(opts.outDir, matched, {
      sourceSha256: built.sourceSha256,
      sqliteRows: built.rows,
      collections: built.collections,
    });
    console.log('[sync] linked map written:', written.gzPath);
  } else {
    console.log('[sync] skipped matcher (--skip-matcher)');
  }

  console.log('[sync] done. Live routes must keep reading local SQLite/reference only — never api.sunnah.com.');
}

main().catch(err => {
  console.error('[sync] failed:', err);
  process.exit(1);
});
