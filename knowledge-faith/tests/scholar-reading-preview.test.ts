import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { WallPostCard } from '../src/components/wall/WallPostCard.tsx';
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

test('WallPostCard syncs reply thread visibility when readingPreview changes without remounting', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://dragon.example/#/hub' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document,
    Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const postWithReplies: FaithWallPost = {
    ...hadith,
    id: 'post-with-replies',
    replies: [{ id: 'r1', postId: 'post-with-replies', authorName: 'Seeker', authorRole: 'Member', text: 'Beneficial reminder.', createdAt: '2026-12-16' }],
  };
  const baseProps = {
    post: postWithReplies,
    owned: false,
    onReact: () => {},
    onToggleSave: () => {},
    onAddReply: () => {},
    onExportCard: () => {},
    onCopyPost: () => {},
    onSaveEdit: () => {},
    onDeletePost: () => {},
    copied: false,
    exporting: false,
  };
  const root = createRoot(document.getElementById('root')!);
  try {
    // Hub -> Scholar collapses reply threads that opened by default on the hub.
    await act(async () => { root.render(createElement(WallPostCard, { ...baseProps, readingPreview: false })); });
    assert.ok(document.querySelector('[data-wall-replies-section="post-with-replies"]'));

    await act(async () => { root.render(createElement(WallPostCard, { ...baseProps, readingPreview: true })); });
    assert.equal(document.querySelector('[data-wall-replies-section="post-with-replies"]'), null);

    // Scholar -> Hub expands existing reply threads on the normal hub feed.
    await act(async () => { root.render(createElement(WallPostCard, { ...baseProps, readingPreview: false })); });
    assert.ok(document.querySelector('[data-wall-replies-section="post-with-replies"]'));

    // Manual toggle still works while readingPreview is unchanged.
    const trigger = document.querySelector<HTMLButtonElement>('[data-wall-reply-trigger="post-with-replies"]');
    assert.ok(trigger);
    await act(async () => { trigger.click(); });
    assert.equal(document.querySelector('[data-wall-replies-section="post-with-replies"]'), null);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
