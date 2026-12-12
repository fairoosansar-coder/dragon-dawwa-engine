import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POSTER_BRAND_NAME,
  POSTER_BRAND_SITE,
  POSTER_HEIGHT,
  POSTER_THEMES,
  POSTER_THEME_STORAGE_KEY,
  POSTER_WIDTH,
  formatPosterCitationText,
  formatPosterShareTitle,
  getPosterTheme,
  isPosterThemeChoice,
  isPosterThemeId,
  pickRandomPosterTheme,
  posterFilename,
  resolvePosterTheme,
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
  assert.equal(
    posterFilename('Surah Al-Baqarah · 2:255', 'lapis-night'),
    'open-passage-surah-al-baqarah-2-255-lapis-night.png',
  );
  assert.match(posterFilename('Sahih Bukhari #1'), /\.png$/);
});

test('exposes seven distinct named poster themes', () => {
  assert.equal(POSTER_THEMES.length, 7);
  const ids = POSTER_THEMES.map(theme => theme.id);
  assert.deepEqual(ids, [
    'emerald-noir',
    'lapis-night',
    'rosewood-mihrab',
    'ink-and-brass',
    'malachite-vault',
    'saffron-obsidian',
    'azure-minaret',
  ]);
  const names = new Set(POSTER_THEMES.map(theme => theme.name));
  assert.equal(names.size, 7);
  const outerBgs = new Set(POSTER_THEMES.map(theme => theme.bgOuter.toLowerCase()));
  assert.equal(outerBgs.size, 7, 'each theme needs a distinct outer background');
  const golds = new Set(POSTER_THEMES.map(theme => theme.gold.toLowerCase()));
  assert.equal(golds.size, 7, 'each theme needs a distinct metal accent');
  for (const theme of POSTER_THEMES) {
    assert.ok(theme.swatch);
    assert.ok(theme.swatchAccent);
    assert.ok(theme.ivory);
    assert.ok(theme.arabic);
    assert.equal(getPosterTheme(theme.id).id, theme.id);
    assert.equal(isPosterThemeId(theme.id), true);
  }
  assert.equal(isPosterThemeId('not-a-theme'), false);
  assert.equal(isPosterThemeChoice('random'), true);
  assert.equal(isPosterThemeChoice('emerald-noir'), true);
  assert.equal(POSTER_THEME_STORAGE_KEY, 'open-passage.poster-theme');
});

test('resolvePosterTheme honors named choice and random pool', () => {
  assert.equal(resolvePosterTheme('saffron-obsidian').id, 'saffron-obsidian');
  const random = pickRandomPosterTheme();
  assert.ok(isPosterThemeId(random.id));
  const excluded = pickRandomPosterTheme('emerald-noir');
  assert.notEqual(excluded.id, 'emerald-noir');
});
