import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import {
  HADITH_TABLE_COLUMNS,
  INTEGER_COLUMNS,
  type HadithTableColumn,
  type HadithTableRow,
} from './columns.ts';

const TOKEN = /'((?:[^'\\]|\\.|'')*)'|(NULL|-?\d+(?:\.\d+)?)/y;
const ESCAPE = /\\(.)|''/g;
const ESCAPES: Record<string, string> = {
  '0': '\0',
  n: '\n',
  t: '\t',
  r: '\r',
  b: '\b',
  Z: '\x1a',
  '\\': '\\',
  "'": "'",
  '"': '"',
  '%': '\\%',
  _: '\\_',
};

function unescapeField(raw: string): string {
  return raw.replace(ESCAPE, (full, ch: string | undefined) => {
    if (full === "''") return "'";
    return ESCAPES[ch ?? ''] ?? ch ?? '';
  });
}

/** Parse one `(…)` VALUES tuple into a HadithTable row. Numbers stay strings except integer columns. */
export function parseTuple(tuple: string): HadithTableRow {
  const s = tuple.trim();
  if (!s.startsWith('(') || !s.endsWith(')')) {
    throw new Error(`Expected parenthesized tuple, got: ${s.slice(0, 80)}`);
  }
  TOKEN.lastIndex = 1;
  const values: Array<string | number | null> = [];
  while (true) {
    const m = TOKEN.exec(s);
    if (!m) throw new Error(`Bad field ${values.length} in tuple`);
    let value: string | number | null;
    if (m[1] != null) {
      value = unescapeField(m[1]);
    } else if (m[2] === 'NULL') {
      value = null;
    } else {
      value = m[2]!;
    }
    values.push(value);
    const pos = TOKEN.lastIndex;
    if (s[pos] === ')') {
      if (pos !== s.length - 1) throw new Error('Trailing junk after tuple');
      break;
    }
    if (s[pos] !== ',') throw new Error(`Expected comma after field ${values.length}`);
    TOKEN.lastIndex = pos + 1;
  }
  if (values.length !== HADITH_TABLE_COLUMNS.length) {
    throw new Error(`Expected ${HADITH_TABLE_COLUMNS.length} fields, got ${values.length}`);
  }
  const row = {} as HadithTableRow;
  for (let i = 0; i < HADITH_TABLE_COLUMNS.length; i++) {
    const col = HADITH_TABLE_COLUMNS[i]!;
    const raw = values[i]!;
    if (raw == null) {
      row[col] = null;
      continue;
    }
    if (INTEGER_COLUMNS.has(col)) {
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(n)) throw new Error(`Non-integer for ${col}: ${raw}`);
      row[col] = Math.trunc(n);
    } else {
      // Keep hadithNumber / babID / bookNumber as strings — never coerce "8 a" / "402b".
      row[col] = String(raw);
    }
  }
  return row;
}

/**
 * True when `text` contains a `;` outside a SQL single-quoted string.
 * Semicolons inside hadith text (or HTML entities) must not end INSERT groups.
 */
export function hasUnquotedSemicolon(text: string): boolean {
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === "'") {
        if (text[i + 1] === "'") {
          i += 1;
          continue;
        }
        inStr = false;
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      continue;
    }
    if (ch === ';') return true;
  }
  return false;
}

/** Strip a trailing statement terminator that sits outside quotes. */
export function stripTrailingUnquotedSemicolon(text: string): string {
  const trimmed = text.trimEnd();
  let inStr = false;
  let lastUnquoted = -1;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === "'") {
        if (trimmed[i + 1] === "'") {
          i += 1;
          continue;
        }
        inStr = false;
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      continue;
    }
    if (ch === ';') lastUnquoted = i;
  }
  if (lastUnquoted === trimmed.length - 1) return trimmed.slice(0, -1).trimEnd();
  return trimmed;
}

/** Split a VALUES payload into top-level `(…)` tuples (supports multi-tuple single-line inserts). */
export function splitTuples(valuesPayload: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  for (let i = 0; i < valuesPayload.length; i++) {
    const ch = valuesPayload[i]!;
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === "'") {
        if (valuesPayload[i + 1] === "'") {
          i += 1;
          continue;
        }
        inStr = false;
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      continue;
    }
    if (ch === '(') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        out.push(valuesPayload.slice(start, i + 1));
        start = -1;
      }
    }
  }
  if (depth !== 0) throw new Error('Unbalanced parentheses in INSERT VALUES');
  return out;
}

export interface ParseDumpStats {
  rows: number;
  insertGroups: number;
  schemaColumns: string[];
}

export type RowHandler = (row: HadithTableRow) => void;

export function openDumpReadable(path: string): Readable {
  const file = createReadStream(path);
  return (path.endsWith('.gz') ? file.pipe(createGunzip()) : file) as Readable;
}

/**
 * Stream-parse a MariaDB/MySQL HadithTable dump.
 * Only INSERT INTO tuples are consumed; DROP / CREATE / LOCK / SET are ignored.
 */
export async function parseHadithTableDump(
  pathOrStream: string | Readable,
  onRow: RowHandler,
): Promise<ParseDumpStats> {
  const stream = typeof pathOrStream === 'string' ? openDumpReadable(pathOrStream) : pathOrStream;
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  let insideInsert = false;
  let insertBuffer = '';
  let insertGroups = 0;
  let rows = 0;
  const schemaColumns: string[] = [];
  let inCreate = false;

  const flushInsert = () => {
    const payload = stripTrailingUnquotedSemicolon(insertBuffer.trim());
    if (!payload) {
      insideInsert = false;
      insertBuffer = '';
      return;
    }
    for (const tuple of splitTuples(payload)) {
      onRow(parseTuple(tuple));
      rows += 1;
    }
    insertBuffer = '';
    insideInsert = false;
  };

  for await (const line of rl) {
    const s = line.replace(/\r$/, '');
    const trimmed = s.trim();

    if (!insideInsert) {
      if (/^CREATE TABLE\s+`?HadithTable`?/i.test(trimmed)) {
        inCreate = true;
        schemaColumns.length = 0;
        continue;
      }
      if (inCreate) {
        // Only column definitions (Python importer: lines starting as `name` TYPE …).
        // Skip PRIMARY/UNIQUE/KEY clauses that also contain backtick identifiers.
        const col = /^\s*`([^`]+)`\s+[A-Za-z]/.exec(s);
        if (col) schemaColumns.push(col[1]!);
        if (/^\)\s*(ENGINE|;)/i.test(trimmed) || trimmed === ');') inCreate = false;
        continue;
      }
      if (
        /^(DROP|LOCK|UNLOCK|SET|\/\*!|--)/i.test(trimmed) ||
        trimmed === '' ||
        (/^CREATE\b/i.test(trimmed) && !/^CREATE TABLE\s+`?HadithTable`?/i.test(trimmed))
      ) {
        continue;
      }
      const insertMatch = /^INSERT INTO\s+`?HadithTable`?\s+VALUES\s*(.*)$/i.exec(trimmed);
      if (!insertMatch) continue;
      insertGroups += 1;
      const rest = insertMatch[1] ?? '';
      if (rest) {
        insertBuffer = rest;
        if (hasUnquotedSemicolon(rest)) flushInsert();
        else insideInsert = true;
      } else {
        insideInsert = true;
        insertBuffer = '';
      }
      continue;
    }

    insertBuffer += (insertBuffer ? '\n' : '') + s;
    if (hasUnquotedSemicolon(s)) flushInsert();
  }

  if (insideInsert) {
    throw new Error(
      'Unfinished INSERT INTO HadithTable at end of dump (missing terminating semicolon). Refusing incomplete import.',
    );
  }

  if (!schemaColumns.length) {
    throw new Error('HadithTable CREATE TABLE schema was not found in the dump');
  }
  if (schemaColumns.join(',') !== HADITH_TABLE_COLUMNS.join(',')) {
    throw new Error(
      `HadithTable column order mismatch. Expected [${HADITH_TABLE_COLUMNS.join(', ')}] but dump has [${schemaColumns.join(', ')}]`,
    );
  }
  if (!rows) throw new Error('No HadithTable INSERT rows parsed from dump');
  return { rows, insertGroups, schemaColumns };
}

export function columnIndex(): Record<HadithTableColumn, number> {
  return Object.fromEntries(HADITH_TABLE_COLUMNS.map((c, i) => [c, i])) as Record<
    HadithTableColumn,
    number
  >;
}
