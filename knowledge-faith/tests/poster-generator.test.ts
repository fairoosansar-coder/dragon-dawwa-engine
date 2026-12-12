import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POSTER_BRAND_NAME,
  POSTER_BRAND_SITE,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  formatPosterCitationText,
  posterFilename,
} from '../src/client/lib/posterGenerator.ts';

test('poster canvas is museum portrait 1080×1350', () => {
  assert.equal(POSTER_WIDTH, 1080);
  assert.equal(POSTER_HEIGHT, 1350);
});

test('brand footer uses openpassage.page with no query params', () => {
  assert.equal(POSTER_BRAND_SITE, 'openpassage.page');
  assert.equal(POSTER_BRAND_NAME, 'DRAGON DAWWA');
  assert.ok(!POSTER_BRAND_SITE.includes('?'));
  assert.ok(!POSTER_BRAND_SITE.includes('#'));
});

test('citation text is clean and includes brand site without reader URLs', () => {
  const text = formatPosterCitationText({
    citation: 'Surah Al-Baqarah · 2:255',
    arabic: 'ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ',
    translation: 'Allah — there is no god except Him. [1] footnote',
    lang: 'en',
  });
  assert.match(text, /ٱللَّهُ/);
  assert.match(text, /Allah — there is no god except Him\./);
  assert.doesNotMatch(text, /\[1\]/);
  assert.match(text, /Surah Al-Baqarah · 2:255/);
  assert.match(text, /openpassage\.page/);
  assert.doesNotMatch(text, /#\/quran/);
  assert.doesNotMatch(text, /\?surah=/);
});

test('poster filename is a stable png slug', () => {
  assert.equal(posterFilename('Surah Al-Baqarah · 2:255'), 'open-passage-surah-al-baqarah-2-255.png');
  assert.match(posterFilename('Sahih Bukhari #1'), /\.png$/);
});
