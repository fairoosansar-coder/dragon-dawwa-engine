import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement, type ReactElement } from 'react';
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

async function withTestRoot(check: (render: (element: ReactElement) => Promise<void>) => Promise<void>) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://dragon.example/#/hub' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document,
    Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const root = createRoot(document.getElementById('root')!);
  try {
    await check(async element => { await act(async () => root.render(element)); });
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test('WallPostCard syncs reply thread visibility when readingPreview changes without remounting', async () => {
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
  await withTestRoot(async render => {
    // Hub -> Scholar collapses reply threads that opened by default on the hub.
    await render(createElement(WallPostCard, { ...baseProps, readingPreview: false }));
    assert.ok(document.querySelector('[data-wall-replies-section="post-with-replies"]'));

    await render(createElement(WallPostCard, { ...baseProps, readingPreview: true }));
    assert.equal(document.querySelector('[data-wall-replies-section="post-with-replies"]'), null);

    // Scholar -> Hub expands existing reply threads on the normal hub feed.
    await render(createElement(WallPostCard, { ...baseProps, readingPreview: false }));
    assert.ok(document.querySelector('[data-wall-replies-section="post-with-replies"]'));

    // Manual toggle still works while readingPreview is unchanged.
    const trigger = document.querySelector<HTMLButtonElement>('[data-wall-reply-trigger="post-with-replies"]');
    assert.ok(trigger);
    await act(async () => { trigger.click(); });
    assert.equal(document.querySelector('[data-wall-replies-section="post-with-replies"]'), null);
  });
});

test('the Faith Wall opens the original Hadith and its audio controls independently', async () => {
  const post: FaithWallPost = {
    ...hadith, hadithCollection: 'HadeethEnc 65426', hadithNumber: 65426, url: '#/hadith/65426?lang=en',
    arabic: 'قَالَ: «مَنْ صَلَّى صَلاَتَنَا وَاسْتَقْبَلَ قِبْلَتَنَا».\n\nشرح الحديث.',
    translation: 'Anas reported: "Whoever performs our prayer."\n\nExplanation of the narration.',
  };
  await withTestRoot(async render => {
    await render(createElement(WallReadingPreview, {
      post, sourceHref: post.url, episodeHref: null, referenceClip: false,
      wallHadith: true, audio: createElement('audio', { controls: true }),
    }));
    const button = (name: string) => Array.from(document.querySelectorAll('button')).find(el => el.textContent === name)!;
    const body = document.querySelector('[data-wall-reading-body]')!;
    const player = document.querySelector('audio')!;
    const listenButton = button('Listen');
    const panel = document.getElementById(listenButton.getAttribute('aria-controls')!)!;
    assert.equal(body.querySelector('[lang="ar"]')?.textContent, 'مَنْ صَلَّى صَلاَتَنَا وَاسْتَقْبَلَ قِبْلَتَنَا');
    assert.match(body.textContent, /Whoever performs our prayer/);
    assert.doesNotMatch(body.textContent, /Anas reported|Explanation of the narration/);
    assert.equal(document.querySelector('h3')?.textContent, 'HadeethEnc 65426');
    assert.equal(document.querySelector('a')?.getAttribute('href'), post.url);
    await act(async () => listenButton.click());
    assert.equal(panel.dataset.controlsOpen, 'true');
    assert.equal(button('Read full Hadith').getAttribute('aria-expanded'), 'false');
    await act(async () => button('Read full Hadith').click());
    assert.equal(body.querySelector('[lang="ar"]')?.textContent, post.arabic);
    assert.equal(body.querySelector('[lang="en"]')?.textContent, post.translation);
    assert.ok(body.textContent?.includes(post.reflection));
    await act(async () => button('Show less').click());
    assert.equal(panel.dataset.controlsOpen, 'true');
    await act(async () => button('Hide audio').click());
    assert.equal(panel.dataset.controlsOpen, 'false');
    assert.equal(document.querySelector('audio'), player);
  });
});

test('an archived separate introduction leads into the translated report on the collapsed Wall card', async () => {
  const translation = 'Anas reported:\r\n \r\nA complete report.\r\n\r\nExplanation of the passage.';
  const post: FaithWallPost = { ...hadith, hadithCollection: 'HadeethEnc 65426', translation };
  await withTestRoot(async render => {
    await render(createElement(WallReadingPreview, {
      post, sourceHref: post.url, episodeHref: null, audio: null, referenceClip: false, wallHadith: true,
    }));
    const excerpt = document.querySelector('.scholar-translation');
    assert.equal(excerpt?.textContent, 'A complete report.');
    const toggle = document.querySelector<HTMLButtonElement>('button[aria-controls]');
    assert.ok(toggle);
    await act(async () => toggle.click());
    assert.equal(excerpt?.textContent, translation);
  });
});

test('collapsed Wall Hadith excerpts keep quoted sayings in narrative reports, questions, and long chains', async () => {
  const longChain = `${'عَنْ فُلَانٍ رَضِيَ اللَّهُ عَنْهُ '.repeat(20)}قَالَ: `;
  assert.ok(longChain.length > 400);
  const cases: Array<{ arabic: string; translation: string; expectedArabic: string; expectedTranslation: string }> = [
    {
      arabic: 'عَنْ أَبِي هُرَيْرَةَ قَالَ: قَالَ النَّبِيُّ: «لَا تَغْضَبْ»، فَرَدَّدَ مِرَارًا قَالَ: «لَا تَغْضَبْ».',
      translation: 'Abu Hurayrah reported: The Prophet said: "Do not be angry." The man repeated his request, and he said: "Do not be angry."',
      expectedArabic: 'لَا تَغْضَبْ',
      expectedTranslation: 'Do not be angry.',
    },
    {
      arabic: `${longChain}«إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ».`,
      translation: 'Anas reported: "Do you know what is best"?',
      expectedArabic: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ',
      expectedTranslation: 'Do you know what is best',
    },
  ];
  await withTestRoot(async render => {
    for (const item of cases) {
      const post: FaithWallPost = {
        ...hadith,
        hadithCollection: 'HadeethEnc 65426',
        arabic: item.arabic,
        translation: item.translation,
      };
      await render(createElement(WallReadingPreview, {
        post, sourceHref: post.url, episodeHref: null, audio: null, referenceClip: false, wallHadith: true,
      }));
      assert.equal(document.querySelector('[lang="ar"]')?.textContent, item.expectedArabic);
      assert.equal(document.querySelector('.scholar-translation')?.textContent, item.expectedTranslation);
    }
  });
});

test('collapsed line clamp targets scholar reflection paragraphs and skips Faith Wall Hadith excerpts', async () => {
  const css = readFileSync(new URL('../src/components/wall/wall-reading-preview.css', import.meta.url), 'utf8');
  const clampMatch = css.match(/([^\n{}]+)\s*\{[^}]*-webkit-line-clamp:\s*2;/u);
  assert.ok(clampMatch, 'expected a collapsed two-line clamp rule in wall-reading-preview.css');
  const clampSelector = clampMatch[1].trim();
  const podcast: FaithWallPost = {
    ...hadith, type: 'podcast', hadithCollection: undefined,
    hadithNumber: undefined, hadithGrade: undefined, podcastTitle: 'Prayer on a journey',
  };
  await withTestRoot(async render => {
    await render(createElement(WallReadingPreview, {
      post: podcast, sourceHref: podcast.url, episodeHref: null, audio: null, referenceClip: false,
    }));
    const clampedPodcast = Array.from(document.querySelectorAll(clampSelector));
    assert.equal(clampedPodcast.length, 1);
    assert.equal(clampedPodcast[0].tagName, 'P');
    assert.equal(clampedPodcast[0].textContent, podcast.reflection);

    await render(createElement(WallReadingPreview, {
      post: hadith, sourceHref: hadith.url, episodeHref: null, audio: null, referenceClip: false, wallHadith: true,
    }));
    assert.equal(document.querySelectorAll(clampSelector).length, 0);
  });
});

test('the Wall preview keeps a quoted question after a long attribution and before commentary', async () => {
  const translation = 'Anas reported that '.repeat(35) + 'he asked: “Who is speaking?” The narrator then explained.';
  await withTestRoot(async render => {
    await render(createElement(WallReadingPreview, {
      post: { ...hadith, translation }, sourceHref: hadith.url, episodeHref: null,
      audio: null, referenceClip: false, wallHadith: true,
    }));
    assert.equal(document.querySelector('.scholar-translation')?.textContent, 'Who is speaking?');
  });
});

test('collapsed Wall Hadith excerpts keep a saying followed by an ASCII comma or semicolon', async () => {
  const translation = 'Anas reported that '.repeat(20) + 'he said: "Do not be angry", the man repeated his request.';
  await withTestRoot(async render => {
    await render(createElement(WallReadingPreview, {
      post: { ...hadith, translation }, sourceHref: hadith.url, episodeHref: null,
      audio: null, referenceClip: false, wallHadith: true,
    }));
    assert.equal(document.querySelector('.scholar-translation')?.textContent, 'Do not be angry');
    await render(createElement(WallReadingPreview, {
      post: { ...hadith, translation: 'Anas reported: "Do not be angry"; the man repeated his request.' },
      sourceHref: hadith.url, episodeHref: null, audio: null, referenceClip: false, wallHadith: true,
    }));
    assert.equal(document.querySelector('.scholar-translation')?.textContent, 'Do not be angry');
  });
});

test('collapsed Wall Hadith excerpts preserve nested quotations and do not truncate to quoted terms', async () => {
  const cases: Array<{ arabic: string; translation: string; expectedArabic: string; expectedTranslation: string }> = [
    {
      arabic: 'عَنْ أَبِي هُرَيْرَةَ قَالَ: «يَقُولُ اللَّهُ: «أَنَا مَعَهُ» إِذَا ذَكَرَنِي».',
      translation: 'Abu Hurayrah reported: The Prophet said: "Allah says: "I am as My servant thinks" and I am with him."',
      expectedArabic: 'يَقُولُ اللَّهُ: «أَنَا مَعَهُ» إِذَا ذَكَرَنِي',
      expectedTranslation: 'Allah says: "I am as My servant thinks" and I am with him.',
    },
    {
      arabic: 'قَالَ: «الإِحْسَانُ» أَنْ تَعْبُدَ اللَّهَ كَأَنَّكَ تَرَاهُ.',
      translation: 'The Prophet said: "Al-Ihsan" means to worship Allah as if you see Him.',
      expectedArabic: 'قَالَ: «الإِحْسَانُ» أَنْ تَعْبُدَ اللَّهَ كَأَنَّكَ تَرَاهُ.',
      expectedTranslation: 'The Prophet said: "Al-Ihsan" means to worship Allah as if you see Him.',
    },
    {
      arabic: 'قَالَ: «يَقُولُ اللَّهُ: «أَنَا مَعَهُ».',
      translation: 'The Prophet said: “Allah says: “I am with him” and I guard him.”',
      expectedArabic: 'قَالَ: «يَقُولُ اللَّهُ: «أَنَا مَعَهُ».',
      expectedTranslation: 'Allah says: “I am with him” and I guard him.',
    },
  ];
  await withTestRoot(async render => {
    for (const item of cases) {
      await render(createElement(WallReadingPreview, {
        post: { ...hadith, arabic: item.arabic, translation: item.translation },
        sourceHref: hadith.url, episodeHref: null, audio: null, referenceClip: false, wallHadith: true,
      }));
      assert.equal(document.querySelector('[lang="ar"]')?.textContent, item.expectedArabic);
      assert.equal(document.querySelector('.scholar-translation')?.textContent, item.expectedTranslation);
    }
  });
});
