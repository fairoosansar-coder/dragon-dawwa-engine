import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  lookupSunnahCrossLink,
  resetSunnahReferenceCache,
  setSunnahReferenceLinksForTest,
  sunnahLinkKey,
} from '../src/server/sunnahReference.ts';
import { sunnahComHadithUrl, sunnahNumberForUrl } from '../src/shared/sunnahReference.ts';

const refDir = join(dirname(fileURLToPath(import.meta.url)), '../data/reference');
const mapPathGz = join(refDir, 'sunnah-linked-map.json.gz');

test('sunnah linked map ships exact accepted-link counts', async () => {
  const { gunzipSync } = await import('node:zlib');
  const meta = JSON.parse(gunzipSync(readFileSync(mapPathGz)).toString('utf8')) as {
    acceptedLinks: number;
    sameNumber: number;
    differentNumber: number;
    unresolvedUnlinked: number;
    links: Record<string, unknown>;
  };
  assert.equal(meta.acceptedLinks, 27_837);
  assert.equal(meta.sameNumber, 21_962);
  assert.equal(meta.differentNumber, 5_875);
  assert.equal(meta.unresolvedUnlinked, 8_635);
  assert.equal(Object.keys(meta.links).length, 27_837);
});

test('different-number Sahih Muslim 93 maps to Sunnah 8 a / URN 301020 without integer coercion', () => {
  const link = lookupSunnahCrossLink('muslim', '93');
  assert.ok(link);
  assert.equal(link.sunnahCollection, 'muslim');
  assert.equal(link.sunnahNumber, '8 a');
  assert.equal(typeof link.sunnahNumber, 'string');
  assert.equal(link.arabicURN, 301_020);
  assert.equal(link.match, 'different');
  assert.equal(sunnahNumberForUrl(link.sunnahNumber), '8a');
  assert.equal(sunnahComHadithUrl(link.sunnahCollection, link.sunnahNumber), 'https://sunnah.com/muslim:8a');
  // Numeric op number still resolves; stored Sunnah number stays the printed string.
  assert.deepEqual(lookupSunnahCrossLink('muslim', 93), link);
});

test('letter-suffixed Sunnah numbers stay strings (Bukhari 402.2 → 402b)', () => {
  const link = lookupSunnahCrossLink('bukhari', '402.2');
  assert.ok(link);
  assert.equal(link.sunnahNumber, '402b');
  assert.equal(typeof link.sunnahNumber, 'string');
  assert.equal(link.match, 'different');
  assert.equal(sunnahComHadithUrl(link.sunnahCollection, link.sunnahNumber), 'https://sunnah.com/bukhari:402b');
});

test('same-number Bukhari 2 is linked; unresolved Bukhari 1 and Malik stay unlinked when absent from map', () => {
  const same = lookupSunnahCrossLink('bukhari', '2');
  assert.ok(same);
  assert.equal(same.sunnahNumber, '2');
  assert.equal(same.match, 'same');

  // Bukhari 1 is number-only-unverified in the handover — must stay unlinked
  assert.equal(lookupSunnahCrossLink('bukhari', '1'), null);
  // Shipped dump-only map has no Malik links; lookup follows the map (no hard-coded block).
  assert.equal(lookupSunnahCrossLink('malik', '1'), null);
  assert.equal(lookupSunnahCrossLink('malik', 1), null);
  // number-only / unresolved classic keys are absent from the accepted map
  assert.equal(lookupSunnahCrossLink('abudawud', '3'), null);
  assert.equal(sunnahLinkKey('muslim', '93'), 'muslim\t93');
});

test('lookupSunnahCrossLink serves accepted Malik links from the map (no hard block)', () => {
  try {
    setSunnahReferenceLinksForTest({
      'malik\t1': {
        sunnahCollection: 'malik',
        sunnahNumber: '1',
        arabicURN: 910000,
        match: 'same',
      },
    });
    const link = lookupSunnahCrossLink('malik', '1');
    assert.ok(link);
    assert.equal(link.sunnahCollection, 'malik');
    assert.equal(link.sunnahNumber, '1');
    assert.equal(link.arabicURN, 910000);
    assert.equal(link.match, 'same');
  } finally {
    resetSunnahReferenceCache();
  }
});
