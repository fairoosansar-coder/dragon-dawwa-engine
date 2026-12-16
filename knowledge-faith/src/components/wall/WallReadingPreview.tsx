import { useId, useState, type ReactNode } from 'react';
import { ArrowUpRight, BookOpen, ChevronDown, Headphones } from 'lucide-react';
import type { FaithWallPost } from '../../lib/verseShare.ts';
import { profileFontClass } from '../../lib/typography.ts';

export function WallReadingPreview({ post, sourceHref, episodeHref, audio, referenceClip }: {
  post: FaithWallPost;
  sourceHref: string;
  episodeHref: string | null;
  audio: ReactNode;
  referenceClip: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const readingId = useId();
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
  return (
    <section className="scholar-reading" data-expanded={expanded}>
      <div className="scholar-reading-title">
        <Icon aria-hidden />
        <h3 lang={post.podcastTitle || post.deedTitle ? post.lang : undefined} dir="auto">{title}</h3>
        {post.hadithGrade && <span className="scholar-reading-grade">{post.hadithGrade}</span>}
      </div>
      <div id={readingId} data-wall-reading-body className="scholar-reading-body">
        {podcast && <p className="scholar-audio-kind">{referenceClip ? 'Verse audio reference' : 'Podcast'}{post.podcastDuration && !referenceClip && ` · ${post.podcastDuration}`}</p>}
        {post.arabic && (!podcast || expanded) && <p lang="ar" dir="rtl" className="scholar-arabic quran-face">{post.arabic}</p>}
        {post.translation && (!podcast || expanded || !hasReflection) && (
          <p lang={post.lang} dir="auto" className={`scholar-translation ${profileFontClass(post.lang, post.translation)}`}>{post.translation}</p>
        )}
        {hasReflection && (podcast || expanded || !post.translation) && (
          <p lang={post.lang} dir="auto" className="scholar-reflection">{post.reflection}</p>
        )}
        {expanded && podcast && citations.length > 0 && (
          <ul className="scholar-citations" aria-label="Episode references">
            {citations.map((citation, i) => <li key={`${i}:${citation}`}>{citation}</li>)}
          </ul>
        )}
        {expanded && audio && <div className="wall-art scholar-reading-audio">{audio}</div>}
        {expanded && podcast && !post.podcastAudioUrl && <p className="scholar-audio-kind">This post has no audio attachment.</p>}
      </div>
      <div className="scholar-reading-actions">
        <button type="button" aria-expanded={expanded} aria-controls={readingId} onClick={() => setExpanded(v => !v)}>
          {expanded ? 'Show less' : disclosure}<ChevronDown aria-hidden />
        </button>
        {(!podcast || episodeHref) && (
          <a href={episodeHref || sourceHref}>{podcast ? 'Open shared episode' : post.hadithCollection ? 'Hadith source' : 'Open verse'}<ArrowUpRight aria-hidden /></a>
        )}
      </div>
    </section>
  );
}
