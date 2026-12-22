import { useId, useState, type ReactNode } from 'react';
import { ArrowUpRight, BookOpen, ChevronDown, Headphones } from 'lucide-react';
import type { FaithWallPost } from '../../lib/verseShare.ts';
import { profileFontClass } from '../../lib/typography.ts';
import { wallReportParagraph } from '../../shared/wallHadithNarration.ts';

function previewQuotation(paragraph: string): string | undefined {
  const start = /(?:^|[:：])\s*([«“"])/u.exec(paragraph);
  if (!start) return undefined;
  const open = start[1];
  const close = open === '«' ? '»' : open === '“' ? '”' : '"';
  const contentStart = start.index + start[0].length;
  let depth = 1;
  let contentEnd = -1;
  for (let i = contentStart; i < paragraph.length; i++) {
    const ch = paragraph[i];
    if (open === '"') {
      if (ch === '"') {
        const prev = paragraph[i - 1] ?? '';
        const next = paragraph[i + 1] ?? '';
        if (/[\s([{—–\-:："]/u.test(prev) && /[^\s.,!?;:،؛؟۔)\]}"]/u.test(next)) depth++;
        else depth--;
      }
    } else if (ch === open) {
      depth++;
    } else if (ch === close) {
      depth--;
    }
    if (depth === 0) {
      contentEnd = i;
      break;
    }
  }
  if (contentEnd <= contentStart) return undefined;
  const content = paragraph.slice(contentStart, contentEnd);
  if (!content.trim()) return undefined;
  const after = paragraph.slice(contentEnd + 1);
  const completesParagraph = /^[.!?؟۔]?\s*$/u.test(after);
  const endsSentence = /[.!?؟۔…][»”"']*$/u.test(content.trimEnd()) && /^(?:\s|$)/u.test(after);
  const followedByBoundary = /^[.!?؟۔،؛,;](?:\s|$)/u.test(after);
  return completesParagraph || endsSentence || followedByBoundary ? content : undefined;
}

function readingExcerpt(text: string, kind: 'arabic' | 'translation' | 'reflection'): string {
  const paragraph = wallReportParagraph(text, kind === 'translation');
  // A feed preview can show the first reported quotation, including a question or
  // a saying followed by the narrator's commentary. Full reading keeps that context.
  const excerpt = kind === 'reflection' ? paragraph : previewQuotation(paragraph) ?? paragraph;
  const words = excerpt.split(/\s+/u);
  const limit = kind === 'arabic' ? 9 : 14;
  return words.length > limit ? words.slice(0, limit).join(' ') + '…' : excerpt;
}

export function WallReadingPreview({ post, sourceHref, episodeHref, audio, referenceClip, wallHadith = false }: {
  post: FaithWallPost;
  sourceHref: string;
  episodeHref: string | null;
  audio: ReactNode;
  referenceClip: boolean;
  wallHadith?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [listenOpen, setListenOpen] = useState(false);
  const readingId = useId();
  const audioId = `${readingId}-audio`;
  const podcast = post.type === 'podcast';
  const collection = post.hadithCollection?.trim();
  const hasHadithNumber = post.hadithNumber != null
    && collection?.match(/(?:^|[\s#№])(\d+)$/u)?.[1] === String(post.hadithNumber);
  const reference = collection
    ? collection + (post.hadithNumber != null && !hasHadithNumber ? ` #${post.hadithNumber}` : '')
    : `${post.surahName} ${post.surah}:${post.ayah}`;
  const title = podcast ? post.podcastTitle || reference : post.deedTitle || reference;
  const Icon = podcast ? Headphones : BookOpen;
  const disclosure = podcast ? 'Episode details' : post.hadithCollection ? 'Read full Hadith' : 'Read full post';
  const citations = post.podcastCitations ?? [];
  const hasReflection = post.reflection && post.reflection !== post.translation;
  const showExcerpt = wallHadith && !expanded;
  return (
    <section className={wallHadith ? 'scholar-reading wall-art wall-hadith-reading' : 'scholar-reading'} data-expanded={expanded}>
      <div className="scholar-reading-title">
        <Icon aria-hidden />
        <h3 lang={post.podcastTitle || post.deedTitle ? post.lang : undefined} dir="auto">{title}</h3>
        {post.hadithGrade && <span className="scholar-reading-grade">{post.hadithGrade}</span>}
      </div>
      <div id={readingId} data-wall-reading-body className="scholar-reading-body">
        {podcast && <p className="scholar-audio-kind">{referenceClip ? 'Verse audio reference' : 'Podcast'}{post.podcastDuration && !referenceClip && ` · ${post.podcastDuration}`}</p>}
        {post.arabic && (!podcast || expanded) && (
          <p lang="ar" dir="rtl" className="scholar-arabic quran-face">{showExcerpt ? readingExcerpt(post.arabic, 'arabic') : post.arabic}</p>
        )}
        {post.translation && (!podcast || expanded || !hasReflection) && (
          <p lang={post.lang} dir="auto" className={`scholar-translation ${profileFontClass(post.lang, post.translation)}`}>{showExcerpt ? readingExcerpt(post.translation, 'translation') : post.translation}</p>
        )}
        {hasReflection && (podcast || expanded || !post.translation) && (
          <div className="scholar-reflection">
            {wallHadith && expanded && <span className="wall-reflection-label">Author’s reflection</span>}
            <p lang={post.lang} dir="auto">{showExcerpt ? readingExcerpt(post.reflection, 'reflection') : post.reflection}</p>
          </div>
        )}
        {expanded && podcast && citations.length > 0 && (
          <ul className="scholar-citations" aria-label="Episode references">
            {citations.map((citation, i) => <li key={`${i}:${citation}`}>{citation}</li>)}
          </ul>
        )}
        {!wallHadith && expanded && audio && <div className="wall-art scholar-reading-audio">{audio}</div>}
        {expanded && podcast && !post.podcastAudioUrl && <p className="scholar-audio-kind">This post has no audio attachment.</p>}
      </div>
      <div className="scholar-reading-actions">
        <button type="button" aria-expanded={expanded} aria-controls={readingId} onClick={() => setExpanded(v => !v)}>
          {expanded ? 'Show less' : disclosure}<ChevronDown aria-hidden />
        </button>
        {wallHadith && audio && (
          <button type="button" aria-expanded={listenOpen} aria-controls={audioId}
            onClick={() => setListenOpen(open => !open)}>
            <Headphones aria-hidden />{listenOpen ? 'Hide audio' : 'Listen'}
          </button>
        )}
        {(!podcast || episodeHref) && (
          <a href={episodeHref || sourceHref}>{podcast ? 'Open shared episode' : post.hadithCollection ? 'Hadith source' : 'Open verse'}<ArrowUpRight aria-hidden /></a>
        )}
      </div>
      {wallHadith && audio && <div id={audioId} className="wall-hadith-audio" data-controls-open={listenOpen}>{audio}</div>}
    </section>
  );
}
