import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { getHadith, resolveArabicHadiths } from '../src/server/hadith.ts';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const pinnedArabic = JSON.parse(readFileSync(join(fixtures, 'ara-malik-1.json'), 'utf8')) as {
  hadithnumber: number;
  text: string;
};
const pinnedEnglish = JSON.parse(readFileSync(join(fixtures, 'eng-malik-1.json'), 'utf8')) as {
  hadithnumber: number;
  text: string;
};

test('pinned ara-malik #1 fixture is non-empty (handover expected 1024 Arabic chars)', () => {
  assert.equal(pinnedArabic.hadithnumber, 1);
  assert.equal(pinnedArabic.text.length, 1024);
  assert.equal(pinnedEnglish.hadithnumber, 1);
  assert.ok(pinnedEnglish.text.length > 100);
});

test('resolveArabicHadiths(malik, 1) returns pinned Arabic even if individual CDN item is flaky', async () => {
  const rows = await resolveArabicHadiths('malik', 1);
  assert.ok(rows.length >= 1);
  assert.equal(rows[0]?.text, pinnedArabic.text);
  assert.equal(
    createHash('sha256').update(rows[0]!.text, 'utf8').digest('hex'),
    createHash('sha256').update(pinnedArabic.text, 'utf8').digest('hex'),
  );
});

test('GET-equivalent getHadith(malik, 1, en) returns arabic + english; no Sunnah cross-link', async () => {
  const hadith = await getHadith('malik', 1, 'en');
  assert.ok(hadith, 'hadith must be found');
  assert.equal(hadith.collection, 'malik');
  assert.equal(hadith.number, 1);
  assert.equal(hadith.arabic, pinnedArabic.text);
  assert.ok(hadith.arabic && hadith.arabic.length === 1024);
  assert.equal(hadith.text, pinnedEnglish.text);
  // Open Passage grades/text untouched; shipped map has no Malik links (unlinked until rematch)
  assert.equal(hadith.sunnahCollection, undefined);
  assert.equal(hadith.sunnahNumber, undefined);
  assert.equal(hadith.arabicURN, undefined);
});
