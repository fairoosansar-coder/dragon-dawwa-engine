import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POSTER_BRAND_NAME,
  POSTER_BRAND_SITE,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  formatPosterCitationText,
  formatPosterShareTitle,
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

test('PNG share caption is citation + site only — never Arabic or translation', () => {
  const text = formatPosterCitationText({
    citation: 'Surah Al-Baqarah · 2:255',
    arabic: 'ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ',
    translation: 'Allah — there is no god except Him. [1] footnote',
    lang: 'en',
  });
  assert.equal(text, 'Surah Al-Baqarah · 2:255\nhttps://openpassage.page');
  assert.doesNotMatch(text, /ٱللَّهُ/);
  assert.doesNotMatch(text, /Allah/);
  assert.doesNotMatch(text, /#\/quran/);
  assert.doesNotMatch(text, /\?surah=/);
});

test('PNG share title is citation · Dragon Dawwa', () => {
  assert.equal(formatPosterShareTitle('Surah Al-Baqarah · 2:255'), 'Surah Al-Baqarah · 2:255 · Dragon Dawwa');
  assert.equal(formatPosterShareTitle('  '), 'Open Passage · Dragon Dawwa');
});

test('poster filename is a stable png slug', () => {
  assert.equal(posterFilename('Surah Al-Baqarah · 2:255'), 'open-passage-surah-al-baqarah-2-255.png');
  assert.match(posterFilename('Sahih Bukhari #1'), /\.png$/);
});
