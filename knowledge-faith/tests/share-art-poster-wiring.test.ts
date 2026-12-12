import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

test('PNG share caption helper never embeds Arabic or translation', () => {
  const src = read('src/client/lib/posterGenerator.ts');
  assert.match(src, /formatPosterCitationText/);
  assert.match(src, /https:\/\/\$\{POSTER_BRAND_SITE\}/);
  assert.match(src, /DRAGON DAWWA · \$\{POSTER_BRAND_SITE\}|POSTER_BRAND_NAME\} · \$\{POSTER_BRAND_SITE\}/);
  assert.match(src, /formatPosterShareTitle/);
  // Share caption must not concatenate arabic/translation into the text payload.
  const fn = src.slice(src.indexOf('export function formatPosterCitationText'));
  const body = fn.slice(0, fn.indexOf('export function posterFilename'));
  assert.doesNotMatch(body, /input\.arabic/);
  assert.doesNotMatch(body, /input\.translation/);
});

test('SharePosterModal uses citation title + clean citation text for navigator.share', () => {
  const src = read('src/client/components/SharePosterModal.tsx');
  assert.match(src, /formatPosterShareTitle/);
  assert.match(src, /formatPosterCitationText/);
  assert.match(src, /navigator\.share\(\{[\s\S]*files: \[file\][\s\S]*title[\s\S]*text: citationText/);
});

test('SharePosterModal exposes seven theme swatches plus Random with localStorage persistence', () => {
  const src = read('src/client/components/SharePosterModal.tsx');
  assert.match(src, /share-poster-theme-picker/);
  assert.match(src, /share-poster-theme-random/);
  assert.match(src, /POSTER_THEMES\.map/);
  assert.match(src, /loadStoredPosterThemeChoice/);
  assert.match(src, /storePosterThemeChoice/);
  assert.match(src, /resolvePosterTheme/);
  assert.match(src, /themeId: palette\.id/);

  const generator = read('src/client/lib/posterGenerator.ts');
  assert.match(generator, /export const POSTER_THEMES/);
  assert.match(generator, /emerald-noir/);
  assert.match(generator, /lapis-night/);
  assert.match(generator, /rosewood-mihrab/);
  assert.match(generator, /ink-and-brass/);
  assert.match(generator, /malachite-vault/);
  assert.match(generator, /saffron-obsidian/);
  assert.match(generator, /azure-minaret/);
  assert.match(generator, /POSTER_THEME_STORAGE_KEY/);
});

test('Qur’an Read ayah menu and Ayah Study expose Share Art Poster', () => {
  const sheet = read('src/components/quran/ReadingSheet.tsx');
  assert.match(sheet, /menuShareArtPoster/);
  assert.match(sheet, /data-verse-menu/);
  assert.match(sheet, /SharePosterModal/);

  const study = read('src/components/quran/AyahStudyPanel.tsx');
  assert.match(study, /ayah-study-share-art-poster-btn/);
  assert.match(study, /SharePosterModal/);
});

test('Hadith, Saved Archive, and 7-Agent surfaces wire Share Art Poster', () => {
  const hadith = read('src/components/cards.tsx');
  assert.match(hadith, /share-hadith-poster-btn/);
  assert.match(hadith, /share-verse-art-poster-btn/);
  assert.match(hadith, /menuShareArtPoster/);

  const record = read('src/components/RecordShare.tsx');
  assert.match(record, /menuShareArtPoster/);

  const board = read('src/components/research/SevenAgentResearchBoard.tsx');
  assert.match(board, /board-share-poster-btn/);
  assert.match(board, /share-agent-\$\{agent\.agentNumber\}-art-poster-btn/);
  assert.match(board, /share-agent-7-art-poster-btn/);
  assert.match(board, /Share Art Poster/);

  const dossier = read('src/engine/DossierWorkbench.tsx');
  assert.match(dossier, /dossier-share-art-poster-btn/);
  assert.match(dossier, /Share Art Poster/);

  const saved = read('src/views/SavedLibraryView.tsx');
  assert.match(saved, /saved-share-art-poster-btn/);
  assert.match(saved, /SharePosterModal/);
});
