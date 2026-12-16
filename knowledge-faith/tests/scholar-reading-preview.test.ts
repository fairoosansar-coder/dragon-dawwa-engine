import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WallReadingPreview } from '../src/components/wall/WallReadingPreview.tsx';
import { type FaithWallPost } from '../src/lib/verseShare.ts';

const hadith: FaithWallPost = {
  id: 'preview-hadith', surah: 1, ayah: 1, surahName: 'Sahih al-Bukhari',
  arabic: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ', translation: 'Actions are judged by intentions.',
  reflection: 'A reflection on intention.', lang: 'en', url: '#/hadith', createdAt: '2026-12-16',
  hadithCollection: 'Sahih al-Bukhari', hadithNumber: 1, hadithGrade: 'Sahih',
};

function preview(post: FaithWallPost, episodeHref: string | null = null) {
  return renderToStaticMarkup(createElement(WallReadingPreview, {
    post, sourceHref: post.url, episodeHref,
    audio: createElement('audio', { controls: true, src: '/test-master.mp3' }), referenceClip: false,
  }));
}

test('the Scholar Hadith excerpt retains its Arabic, translation, grade, source and full-reading disclosure', () => {
  const markup = preview(hadith);
  assert.match(markup, /Sahih al-Bukhari #1/);
  assert.match(markup, /scholar-reading-grade">Sahih/);
  assert.match(markup, /lang="ar" dir="rtl"/);
  assert.ok(markup.includes(hadith.arabic));
  assert.ok(markup.includes(hadith.translation));
  assert.match(markup, /href="#\/hadith"/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /Read full Hadith/);
  assert.doesNotMatch(markup, /<audio/);
});

test('the Scholar podcast shows the saved episode link only for a published episode', () => {
  const podcast: FaithWallPost = { ...hadith, type: 'podcast', hadithCollection: undefined,
    hadithNumber: undefined, hadithGrade: undefined, podcastTitle: 'Prayer on a journey' };
  const published = preview(podcast, '#/podcast?episode=published&lang=en');
  assert.match(published, /Prayer on a journey/);
  assert.match(published, /Episode details/);
  assert.match(published, /Open shared episode/);
  assert.match(published, /href="#\/podcast\?episode=published/);
  assert.doesNotMatch(preview(podcast), /Open shared episode|<audio/);
});

test('a reference already ending in the Hadith ID keeps a single identifier and its original source', () => {
  const post = { ...hadith, hadithCollection: 'HADEETHENC 65426', hadithNumber: 65426, url: '#/hadith/encyclopedia/65426' };
  const markup = preview(post);
  assert.match(markup, /HADEETHENC 65426<\/h3>/);
  assert.doesNotMatch(markup, /65426 #65426/);
  assert.ok(markup.includes(`href="${post.url}"`));
});
