import { usePendingAction } from '../../lib/usePendingAction.ts';
import { ThemeSwatches, WallThemePreview } from './WallThemePicker.tsx';
import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  Edit3,
  Globe,
  Headphones,
  Heart,
  LogIn,
  Pause,
  Play,
  Plus,
  ScrollText,
  Search,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { pauseAudio, playAudio, resumeAudio, useAudioState } from '../../lib/audio.ts';
import { profileFontClass, wallFontClass } from '../../lib/typography.ts';
import { SeekerAvatar } from '../SeekerAuthModal.tsx';
import { ReflectionModal, presetReadingLink, type PresetVerseOption } from './ReflectionModal.tsx';
import { WallPostCard } from './WallPostCard.tsx';
import { SEEKER_AUTH_EVENT, useSeekerAuth } from '../../lib/seekerAuth.ts';
import { useApp } from '../../lib/store.tsx';
import {
  formatQuotedTranslation,
  renderVerseImage,
} from '../../lib/verseImage.ts';
import {
  addFaithWallReply,
  deleteFaithWallPost,
  defaultWallTheme,
  FAITH_WALL_EVENT,
  listFaithWallPosts,
  refreshCommunityWallPosts,
  publishFaithWallPost,
  readCommunityCircle,
  readingLinkHash,
  sanitizeWallTheme,
  toggleCommunityCirclePart,
  toggleFaithWallBookmark,
  toggleFaithWallReaction,
  toggleSunnahJoin,
  updateFaithWallPost,
  type CompletedPodcastOption,
  type FaithWallPost,
  type GoodDeedCategory,
  type WallPostTheme,
  type WallPostType,
} from '../../lib/verseShare.ts';
import { recitationUrl, type Lang } from '../../shared/sources.ts';
import { FEATURED_HADEETH_ID } from '../../views/hadithEncyclopediaCopy.ts';

const SPOTLIGHT_ASMA = [
  { id: 'al_ahad', translit: 'Al-Aḥad', arabic: 'الْأَحَدُ', meaning: 'The Unique One', query: 'Al-Baqara' },
  { id: 'al_qayyum', translit: 'Al-Qayyūm', arabic: 'الْقَيُّومُ', meaning: 'The Sustainer', query: '2:255' },
  { id: 'al_fattah', translit: 'Al-Fattāḥ', arabic: 'الْفَتَّاحُ', meaning: 'The Opener of Relief', query: 'Ash-Sharh' },
  { id: 'al_alim', translit: 'Al-ʿAlīm', arabic: 'الْعَلِيمُ', meaning: 'The All-Knowing', query: '4:101' },
] as const;

const FEATURED_CONTRIBUTORS = [
  {
    id: 'drlaylaalkasimi',
    name: 'Dr. Layla al-Kasimi',
    role: 'Qur’anic Studies Fellow',
    emblem: 'rub-el-hizb' as const,
    topic: 'Surah Al-Baqara 2:255',
  },
  {
    id: 'brotherferozansar',
    name: 'Brother Feroz Ansar',
    role: 'Community Researcher',
    emblem: 'octagon-rosette' as const,
    topic: 'Surah An-Nisa 4:101 · Podcast',
  },
  {
    id: 'ustadhtariqm',
    name: 'Ustadh Tariq M.',
    role: 'Verified Teacher',
    emblem: 'crescent-star' as const,
    topic: 'Surah Ash-Sharh 94:5',
  },
  {
    id: 'sheikhfarhansiddiqui',
    name: 'Sheikh Farhan Siddiqui',
    role: 'Classical Tafsir Circle',
    emblem: 'emerald-lamp' as const,
    topic: 'Surah Al-Baqara 2:286',
  },
] as const;

const GOOD_DEED_PRESETS: Record<
  GoodDeedCategory,
  {
    label: string;
    title: string;
    surah: number;
    ayah: number;
    surahName: string;
    arabic: string;
    translation: string;
    defaultNote: string;
  }
> = {
  charity: {
    label: 'Charity',
    title: 'Quiet Daily Sadaqah & Helping Someone in Need',
    surah: 2,
    ayah: 261,
    surahName: 'Al-Baqara',
    arabic: 'مَّثَلُ ٱلَّذِينَ يُنفِقُونَ أَمْوَٰلَهُمْ فِى سَبِيلِ ٱللَّهِ كَمَثَلِ حَبَّةٍ أَنۢبَتَتْ سَبْعَ سَنَابِلَ',
    translation: 'The example of those who spend their wealth in the way of Allah is like a seed which grows seven spikes.',
    defaultNote: 'Gave a quiet daily Sadaqah today—may Allah accept and bless every giver.',
  },
  dhikr: {
    label: 'Dhikr',
    title: 'Read Surah Al-Kahf on Friday & Morning Adhkar',
    surah: 18,
    ayah: 10,
    surahName: 'Al-Kahf',
    arabic: 'رَبَّنَآ ءَاتِنَا مِن لَّدُنكَ رَحْمَةً وَهَيِّئْ لَنَا مِنْ أَمْرِنَا رَشَدًا',
    translation: 'Our Lord, grant us from Yourself mercy and prepare for us from our affair right guidance.',
    defaultNote: 'Completed my morning Adhkar and Surah Al-Kahf recitation—join this Sunnah today!',
  },
  kindness: {
    label: 'Kindness',
    title: 'Good Word, Forgiveness & Kindness to Family and Neighbors',
    surah: 16,
    ayah: 90,
    surahName: 'An-Nahl',
    arabic: 'إِنَّ ٱللَّهَ يَأْمُرُ بِٱلْعَدْلِ وَٱلْإِحْسَٰنِ وَإِيتَآئِ ذِى ٱلْقُرْبَىٰ',
    translation: 'Indeed, Allah orders justice and good conduct and giving to relatives.',
    defaultNote: 'Reached out to family and shared a kind word today for the sake of Allah.',
  },
};

export function WallFeed({ compact = false, readingPreview = false }: { compact?: boolean; readingPreview?: boolean }) {
  const { saved, lang, t } = useApp();
  const { user, openModal: openAuthModal } = useSeekerAuth();
  const audio = useAudioState();
  const [posts, setPosts] = useState<FaithWallPost[]>(() => listFaithWallPosts());
  const [circle, setCircle] = useState(() => readCommunityCircle());
  const [wallView, setWallView] = useState<'community' | 'mine' | 'saved'>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.hash.includes('view=mine') || window.location.hash.includes('tab=mine')) return 'mine';
      if (window.location.hash.includes('view=saved') || window.location.hash.includes('tab=saved')) return 'saved';
    }
    return 'community';
  });
  const [langFilter, setLangFilter] = useState<'all' | Lang>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerDoor, setComposerDoor] = useState<'reflection' | 'podcast' | null>(null);
  const [goodDeedOpen, setGoodDeedOpen] = useState(false);
  const [goodDeedAnonymous, setGoodDeedAnonymous] = useState(true);
  const [goodDeedCategory, setGoodDeedCategory] = useState<GoodDeedCategory>('dhikr');
  const [goodDeedTheme, setGoodDeedTheme] = useState<WallPostTheme>(() => defaultWallTheme('good_deed'));
  const publish = usePendingAction();
  const [goodDeedNote, setGoodDeedNote] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const dailyAyahAudioId = 'wall-ayah-94-5';
  const dailyAyahPlaying = audio.id === dailyAyahAudioId && (audio.status === 'playing' || audio.status === 'loading');

  useEffect(() => {
    const sync = () => {
      setPosts(listFaithWallPosts());
      setCircle(readCommunityCircle());
    };
    const syncHashView = () => {
      if (typeof window === 'undefined') return;
      const h = window.location.hash;
      if (h.includes('view=mine') || h.includes('tab=mine')) setWallView('mine');
      else if (h.includes('view=saved') || h.includes('tab=saved')) setWallView('saved');
      else if (h.startsWith('#/quran/wall') || h.startsWith('#/hub/wall')) setWallView('community');
    };
    window.addEventListener(FAITH_WALL_EVENT, sync);
    window.addEventListener(SEEKER_AUTH_EVENT, sync);
    window.addEventListener('hashchange', syncHashView);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FAITH_WALL_EVENT, sync);
      window.removeEventListener(SEEKER_AUTH_EVENT, sync);
      window.removeEventListener('hashchange', syncHashView);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      void refreshCommunityWallPosts(controller.signal).catch(() => {
        // The current feed remains readable when the connection is interrupted.
      });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const isOwnedByUser = (post: FaithWallPost): boolean => {
    if (!user || post.isAnonymous) return false;
    if (post.userId && post.userId === user.id) return true;
    return false;
  };

  const myPosts = useMemo(
    () => (user ? posts.filter(post => isOwnedByUser(post)) : []),
    [posts, user],
  );
  const savedPosts = useMemo(
    () => posts.filter(post => post.saved),
    [posts],
  );
  const myTotalAmeen = useMemo(
    () => myPosts.reduce((sum, post) => sum + (post.likes ?? 1), 0),
    [myPosts],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = !compact && wallView === 'mine' ? myPosts : !compact && wallView === 'saved' ? savedPosts : posts;
    return base.filter(post => {
      if (langFilter !== 'all' && post.lang !== langFilter) return false;
      if (!q) return true;
      return (
        post.surahName.toLowerCase().includes(q) ||
        `${post.surah}:${post.ayah}`.includes(q) ||
        post.translation.toLowerCase().includes(q) ||
        post.reflection.toLowerCase().includes(q) ||
        (post.authorName ?? '').toLowerCase().includes(q) ||
        (post.podcastTitle ?? '').toLowerCase().includes(q) ||
        (post.deedTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [posts, myPosts, savedPosts, compact, wallView, langFilter, searchQuery]);

  const displayed = compact ? filtered.slice(0, 2) : filtered;

  const handleReact = (postId: string, reactionId: string) => {
    setPosts(toggleFaithWallReaction(postId, reactionId));
  };

  const handleJoinSunnah = (postId: string) => {
    setPosts(toggleSunnahJoin(postId));
  };

  const handleToggleSave = (postId: string) => {
    setPosts(toggleFaithWallBookmark(postId));
  };

  const handleAddReply = async (postId: string, text: string) => {
    await addFaithWallReply(postId, text);
    setPosts(listFaithWallPosts());
  };

  const handleCopy = async (post: FaithWallPost) => {
    const attribution = post.isAnonymous ? 'Anonymous Seeker' : post.authorName || 'Community Seeker';
    const text = [
      post.arabic,
      formatQuotedTranslation(post.translation),
      post.reflection ? `Reflection: “${post.reflection}” — ${attribution}` : '',
      `Surah ${post.surahName} ${post.surah}:${post.ayah} · Dragon Dawwa Faith Wall`,
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(post.id);
      window.setTimeout(() => setCopiedId(current => (current === post.id ? null : current)), 2200);
    } catch {
      /* ignore */
    }
  };

  const handleExportCard = async (post: FaithWallPost) => {
    setDownloadingId(post.id);
    const drawn = await renderVerseImage(
      {
        surah: post.surah,
        ayah: post.ayah,
        surahName: post.surahName,
        arabic: post.arabic,
        translation: post.translation,
      },
      post.lang,
      sanitizeWallTheme(post.theme),
    );
    setDownloadingId(null);
    if ('error' in drawn) {
      setToast(drawn.error);
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = drawn.sheet;
    anchor.download = `verse-${post.surah}-${post.ayah}.png`;
    anchor.click();
    setToast(`Exported 1200×675 HD card (${sanitizeWallTheme(post.theme)} theme).`);
    window.setTimeout(() => setToast(null), 2600);
  };

  const handleCreatePost = async (input: {
    type?: WallPostType;
    preset: PresetVerseOption;
    podcast?: CompletedPodcastOption;
    reflection: string;
    authorName: string;
    theme: WallPostTheme;
    isAnonymous?: boolean;
  }) => {
    const { type, preset, podcast, reflection, authorName, theme, isAnonymous } = input;
    const hash = type === 'podcast' ? '#/podcast' : presetReadingLink(preset);
    const created = await publishFaithWallPost({
      type: type ?? 'reflection',
      isAnonymous: Boolean(isAnonymous),
      verse: {
        surah: preset.surah,
        ayah: preset.ayah,
        surahName: preset.surahName,
        arabic: preset.arabic,
        translation: preset.translation,
      },
      lang: preset.lang,
      url: hash,
      reflection,
      theme,
      podcastId: podcast?.id,
      podcastTitle: podcast?.title,
      podcastAudioUrl: podcast?.audioUrl,
      podcastDuration: podcast?.duration,
      podcastCitations: podcast?.citations,
      hadithCollection: preset.hadithCollection,
      hadithNumber: preset.hadithNumber,
      hadithGrade: preset.hadithGrade,
      authorName: isAnonymous ? 'Anonymous Seeker' : user ? user.name : authorName,
      authorRole: isAnonymous ? 'Sincere Sunnah Pledge' : user ? user.kunyah : undefined,
    });
    setPosts(listFaithWallPosts());
    setComposerOpen(false);
    setToast(
      created.status === 'pending'
        ? 'Submitted for Admin Moderation Review! Track status on your Profile.'
        : user
          ? 'Published to your Personal Profile & Community Faith Wall!'
          : 'Shared to the Public Faith Wall!',
    );
    window.setTimeout(() => setToast(null), 3200);
  };

  const handlePublishGoodDeed = async () => {
    const spec = GOOD_DEED_PRESETS[goodDeedCategory];
    const hash = readingLinkHash({
      surah: spec.surah,
      ayah: spec.ayah,
      lang: 'en',
      edition: 'english_rwwad',
      mode: 'book',
    });
    await publishFaithWallPost({
      type: 'good_deed',
      isAnonymous: goodDeedAnonymous,
      deedCategory: goodDeedCategory,
      deedTitle: spec.title,
      verse: {
        surah: spec.surah,
        ayah: spec.ayah,
        surahName: spec.surahName,
        arabic: spec.arabic,
        translation: spec.translation,
      },
      lang: 'en',
      url: hash,
      reflection: goodDeedNote.trim() || spec.defaultNote,
      theme: goodDeedTheme,
    });
    setPosts(listFaithWallPosts());
    setGoodDeedOpen(false);
    setGoodDeedNote('');
    setGoodDeedTheme(defaultWallTheme('good_deed'));
    setToast(
      goodDeedAnonymous
        ? 'Shared your Sunnah pledge anonymously! May Allah accept.'
        : 'Shared your Good Deed pledge to the Community Faith Wall!',
    );
    window.setTimeout(() => setToast(null), 3200);
  };

  const handleSaveEdit = async (postId: string, reflection: string, theme: WallPostTheme) => {
    await updateFaithWallPost(postId, reflection, theme);
    setPosts(listFaithWallPosts());
    setToast('Updated your Faith Wall reflection.');
    window.setTimeout(() => setToast(null), 2800);
  };

  const handleDeletePost = async (postId: string) => {
    await deleteFaithWallPost(postId);
    setPosts(listFaithWallPosts());
    setToast('Removed reflection from your Faith Wall.');
    window.setTimeout(() => setToast(null), 2800);
  };

  if (compact) {
    return (
      <section data-faith-wall className="space-y-4">
        <header
          data-faith-wall-hero
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs"
        >
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                <Globe className="h-3 w-3 text-emerald-700" aria-hidden />
                <span>Community Faith Wall</span>
              </span>
              <span className="text-xs text-stone-500">{posts.length} reflections</span>
            </div>
            <h2 className="mt-1 text-base font-semibold tracking-tight text-stone-900 sm:text-lg">
              Reflections & Illuminated Ayahs
            </h2>
          </div>
          <a
            href="#/quran/wall"
            data-faith-wall-cta
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#073C30] px-3.5 py-2 text-xs font-semibold text-[#F5EEDC] transition hover:bg-[#0A2E23]"
          >
            <span>Open Faith Wall →</span>
          </a>
        </header>

        <div data-faith-wall-grid data-faith-wall-stream className={readingPreview ? 'scholar-reading-list' : 'grid grid-cols-1 gap-4 lg:grid-cols-2'}>
          {displayed.map(post => (
            <WallPostCard
              key={post.id}
              readingPreview={readingPreview}
              post={post}
              owned={isOwnedByUser(post)}
              onReact={handleReact}
              onJoinSunnah={handleJoinSunnah}
              onToggleSave={handleToggleSave}
              onAddReply={handleAddReply}
              onExportCard={item => void handleExportCard(item)}
              onCopyPost={item => void handleCopy(item)}
              onSaveEdit={handleSaveEdit}
              onDeletePost={handleDeletePost}
              copied={copiedId === post.id}
              exporting={downloadingId === post.id}
            />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      data-faith-wall
      className={`${profileFontClass(lang)} w-full`}
    >
      <header className="relative isolate mb-5 overflow-hidden rounded-3xl border border-gold/50 bg-[#0b382c] shadow-sm">
        <img src="/assets/geometric-carved-arch.jpg" alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[75%_50%]" />
        <div aria-hidden className="absolute inset-0 bg-linear-to-r from-[#082b22] via-[#082b22]/85 to-[#082b22]/20" />
        <div className="relative px-5 py-7 sm:px-8 sm:py-10">
          <h1 className="font-display text-3xl font-semibold leading-tight text-[#f9e7b9] sm:text-4xl">{t.quranFaithWall}</h1>
        </div>
      </header>
      <div className="grid w-full grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,680px)_320px] xl:gap-6">
        {/* TABLE 2 (Center Feed Column): 1-Tap Daily Benefit Stories Row + 3-Pill Share Bar + Post Stream */}
        <div data-faith-wall-center className="min-w-0 space-y-4">
          {/* 1. Top of Center Feed: 4 Simple Daily Benefit Cards (Stories Row) */}
          <div
            data-testid="daily-benefit-stories"
            className={`${wallFontClass(lang)} grid grid-cols-2 gap-2.5 sm:grid-cols-4`}
          >
            {/* Card 1: Daily Ayah */}
            <a
              href={`#/quran/book?surah=94&ayah=5&lang=${lang}`}
              data-testid="daily-story-ayah"
              className="group flex flex-col justify-between rounded-2xl border border-[#D4AF37]/45 bg-white p-3 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#073C30]"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4EFE4] text-[#073C30]">
                <BookOpen className="h-4 w-4" aria-hidden />
              </span>
              <div className="mt-2">
                <p className="text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                  Daily Ayah
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-stone-600">
                  Surah Ash-Sharh 94:5 · With hardship comes ease
                </p>
              </div>
            </a>

            {/* Card 2: Hadith of the Day */}
            <a
              href={`#/hadith/${FEATURED_HADEETH_ID}?lang=${lang}`}
              data-testid="daily-story-hadith"
              className="group flex flex-col justify-between rounded-2xl border border-[#D4AF37]/45 bg-white p-3 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#073C30]"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4EFE4] text-[#073C30]">
                <ScrollText className="h-4 w-4" aria-hidden />
              </span>
              <div className="mt-2">
                <p className="text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                  Hadith of the Day
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-stone-600">
                  Love for your brother what you love for yourself
                </p>
              </div>
            </a>

            {/* Card 3: Listen to the ayah */}
            <button
              type="button"
              data-testid="daily-story-audio"
              aria-pressed={dailyAyahPlaying}
              onClick={() => {
                if (dailyAyahPlaying) pauseAudio();
                else if (audio.id === dailyAyahAudioId && audio.status === 'paused') resumeAudio();
                else {
                  void playAudio(
                    dailyAyahAudioId,
                    recitationUrl('ar.alafasy', 6095),
                  );
                }
              }}
              className="group flex flex-col justify-between rounded-2xl border border-[#D4AF37]/45 bg-white p-3 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#073C30] cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#073C30] text-[#D4AF37]">
                {dailyAyahPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                )}
              </span>
              <div className="mt-2">
                <p className="text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                  Listen to the ayah
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-stone-600">
                  {dailyAyahPlaying ? t.pause : 'Alafasy'} · 94:5
                </p>
              </div>
            </button>

            {/* Card 4: Sunnah Today */}
            <button
              type="button"
              data-testid="daily-story-sunnah"
              onClick={() => {
                setGoodDeedCategory('dhikr');
                setGoodDeedOpen(true);
              }}
              className="group flex flex-col justify-between rounded-2xl border border-[#D4AF37]/45 bg-white p-3 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#073C30] cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E8F2EC] text-[#073C30]">
                <Sparkles className="h-4 w-4 text-[#073C30]" aria-hidden />
              </span>
              <div className="mt-2">
                <p className="text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                  Sunnah Today
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-stone-600">
                  Read Surah Al-Kahf & Morning Adhkar
                </p>
              </div>
            </button>
          </div>

          {/* 2. Unified Social Composer & 3-Pill Share Bar (Ayah Card · Good Deed · Podcast) */}
          <header
            data-faith-wall-hero
            className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs"
          >
            {/* Top Row: Avatar + Direct Allocated-Page Publishing Bar + Good Deed Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <a
                  href="#/profile"
                  aria-label={t.navProfile}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#073C30] text-[#F5EEDC] ring-2 ring-emerald-600/30"
                >
                  <SeekerAvatar
                    avatarUrl={user?.avatarUrl}
                    name={user?.name}
                    emblem={user?.emblem}
                    size={18}
                  />
                </a>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-stone-900 sm:text-sm">
                    Publish Directly from Study Desks
                  </p>
                  <p className="text-xs leading-relaxed text-stone-600">
                    Open any of the 6,236 Qur’an Ayahs, Canonical Hadiths, or Research Podcasts to share directly to the Faith Wall.
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="composer-good-deed-btn"
                aria-expanded={goodDeedOpen}
                onClick={() => setGoodDeedOpen(open => !open)}
                style={{
                  backgroundColor: goodDeedOpen ? '#D4AF37' : '#073C30',
                  color: goodDeedOpen ? '#031812' : '#F5EEDC',
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#073C30] px-3.5 py-2 text-xs font-bold text-[#F5EEDC] shadow-2xs transition hover:bg-[#0A2E23] cursor-pointer"
              >
                <Heart className={`h-3.5 w-3.5 ${goodDeedOpen ? 'text-[#031812]' : 'text-[#D4AF37]'}`} aria-hidden />
                <span>+ Share Good Deed / Sunnah</span>
              </button>
            </div>

            {/* Direct Allocated Desk Links (All 114 Surahs · Full Hadith Library · Research Podcasts) */}
            <div
              data-testid="allocated-pages-publish-bar"
              className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              <a
                href="#/quran"
                data-testid="publish-from-quran-link"
                className="group flex items-center gap-2.5 rounded-xl border border-[#D4AF37]/50 bg-[#FAF7F0] px-3 py-2 text-left transition hover:border-[#073C30] hover:bg-emerald-50/50"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#073C30] text-[#D4AF37]">
                  <BookOpen className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                    Share from Qur’an Reader →
                  </p>
                  <p className="truncate text-[10px] text-stone-600">
                    All 114 Surahs · Illuminated Ayah Card
                  </p>
                </div>
              </a>

              <a
                href="#/hadith"
                data-testid="publish-from-hadith-link"
                className="group flex items-center gap-2.5 rounded-xl border border-[#D4AF37]/50 bg-[#FAF7F0] px-3 py-2 text-left transition hover:border-[#073C30] hover:bg-emerald-50/50"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#073C30] text-[#D4AF37]">
                  <ScrollText className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                    Share from Hadith Library →
                  </p>
                  <p className="truncate text-[10px] text-stone-600">
                    Kutub al-Sittah & HadeethEnc Cards
                  </p>
                </div>
              </a>

              <a
                href="#/podcast"
                data-testid="publish-from-podcast-link"
                className="group flex items-center gap-2.5 rounded-xl border border-[#D4AF37]/50 bg-[#FAF7F0] px-3 py-2 text-left transition hover:border-[#073C30] hover:bg-emerald-50/50"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#073C30] text-[#D4AF37]">
                  <Headphones className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-stone-900 group-hover:text-[#073C30]">
                    Share from Podcast Studio →
                  </p>
                  <p className="truncate text-[10px] text-stone-600">
                    Generated Hadith & Research Episodes
                  </p>
                </div>
              </a>
            </div>

            {/* Ultra-Simple 1-Tap Good Deed Composer Drawer (Anonymous Toggle + 3 Category Chips) */}
            {goodDeedOpen && (
              <div
                data-testid="good-deed-composer-drawer"
                className="mt-3 space-y-3 rounded-2xl border border-[#073C30]/20 bg-[#FAF7F0] p-3.5 text-stone-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-stone-900">
                      Share a Good Deed or Sunnah Pledge
                    </p>
                    <p className="text-[11px] text-stone-600">
                      Inspire others to join a Sunnah without showing off.
                    </p>
                  </div>

                  {/* Single Anonymous Seeker Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={goodDeedAnonymous}
                    data-testid="good-deed-anonymous-toggle"
                    onClick={() => setGoodDeedAnonymous(v => !v)}
                    className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 shadow-2xs cursor-pointer"
                  >
                    <span>Anonymous</span>
                    <span
                      className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition ${
                        goodDeedAnonymous ? 'bg-[#073C30] justify-end' : 'bg-stone-300 justify-start'
                      }`}
                    >
                      <span className="h-4 w-4 rounded-full bg-white shadow-2xs" />
                    </span>
                  </button>
                </div>

                {/* 3 Quick Category Chips: Charity · Dhikr · Kindness */}
                <div className="grid grid-cols-3 gap-2">
                  {(['charity', 'dhikr', 'kindness'] as const).map(cat => {
                    const spec = GOOD_DEED_PRESETS[cat];
                    const active = goodDeedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        data-testid={`good-deed-cat-${cat}`}
                        aria-pressed={active}
                        onClick={() => setGoodDeedCategory(cat)}
                        style={
                          active
                            ? { backgroundColor: '#073C30', color: '#FFFFFF' }
                            : undefined
                        }
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'border-[#073C30] bg-[#073C30] text-[#FFFFFF] shadow-2xs'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-[#073C30]/40'
                        }`}
                      >
                        {spec.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-stone-700">Post theme</p>
                  <ThemeSwatches selected={goodDeedTheme} onSelect={setGoodDeedTheme} />
                  <WallThemePreview theme={goodDeedTheme} title={GOOD_DEED_PRESETS[goodDeedCategory].title}>
                    <div className="wall-art-inset mt-3 rounded-lg border p-3 text-center">
                      <p dir="rtl" lang="ar" className="quran-face text-xl leading-loose">{GOOD_DEED_PRESETS[goodDeedCategory].arabic}</p>
                      <p className="mt-1 text-xs leading-relaxed">{GOOD_DEED_PRESETS[goodDeedCategory].translation}</p>
                    </div>
                  </WallThemePreview>
                </div>
                {publish.error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">{publish.error}</p>}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    maxLength={240}
                    aria-label="Good deed or Sunnah pledge"
                    value={goodDeedNote}
                    onChange={event => setGoodDeedNote(event.target.value)}
                    placeholder={GOOD_DEED_PRESETS[goodDeedCategory].defaultNote}
                    className="flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:border-[#073C30] focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="publish-good-deed-btn"
                    disabled={publish.pending}
                    onClick={() => void publish.run(handlePublishGoodDeed)}
                    style={{ backgroundColor: '#073C30', color: '#FFFFFF' }}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#073C30] px-4 py-2 text-xs font-bold text-[#FFFFFF] shadow-sm transition hover:bg-[#0A2E23] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                    <span>Post Good Deed</span>
                  </button>
                </div>
              </div>
            )}

            {/* Bottom Row of Unified Header: Segmented Feed Tabs + Language Filter + Search */}
            <div
              data-faith-wall-toolbar
              className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3"
            >
              {/* Segmented View Tabs */}
              <div
                role="group"
                aria-label="Faith Wall view"
                className="inline-flex w-full min-w-0 items-center rounded-xl bg-stone-100 p-0.5 sm:w-auto"
              >
                <button
                  type="button"
                  data-wall-view="community"
                  aria-pressed={wallView === 'community'}
                  onClick={() => setWallView('community')}
                  className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1.5 sm:text-xs ${
                    wallView === 'community'
                      ? 'bg-white font-semibold text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <span className="truncate">Community ({posts.length})</span>
                </button>
                <button
                  type="button"
                  data-wall-view="mine"
                  aria-pressed={wallView === 'mine'}
                  onClick={() => setWallView('mine')}
                  className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1.5 sm:text-xs ${
                    wallView === 'mine'
                      ? 'bg-white font-semibold text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <User className="h-3 w-3 shrink-0 text-emerald-700" aria-hidden />
                  <span className="truncate">My Wall ({myPosts.length})</span>
                </button>
                <button
                  type="button"
                  data-wall-view="saved"
                  aria-pressed={wallView === 'saved'}
                  onClick={() => setWallView('saved')}
                  className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1.5 sm:text-xs ${
                    wallView === 'saved'
                      ? 'bg-white font-semibold text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Bookmark className="h-3 w-3 shrink-0 text-emerald-700" aria-hidden />
                  <span className="truncate">Saved ({savedPosts.length})</span>
                </button>
              </div>

              {/* Compact Language Pills + Search */}
              <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:w-auto">
                <div
                  role="group"
                  aria-label="Filter Faith Wall by language"
                  className="inline-flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar sm:flex-none"
                >
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'en', label: 'EN' },
                      { id: 'ta', label: 'தமிழ்' },
                      { id: 'si', label: 'සිංහල' },
                    ] as const
                  ).map(tab => {
                    const active = langFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        data-wall-lang-filter={tab.id}
                        aria-pressed={active}
                        onClick={() => setLangFilter(tab.id)}
                        className={`min-h-11 shrink-0 rounded-lg px-2.5 py-2 text-[11px] font-medium transition sm:min-h-0 sm:py-1 ${
                          active
                            ? 'bg-[#073C30] font-semibold text-white'
                            : 'bg-stone-100 text-stone-600 hover:bg-stone-200/75'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <label className="relative block w-full min-w-0 sm:w-44">
                  <span className="sr-only">Search Faith Wall</span>
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" aria-hidden />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={event => setSearchQuery(event.target.value)}
                    placeholder="Search surah or note…"
                    className="min-h-11 w-full rounded-lg border border-stone-200 bg-stone-50 py-2 pl-7 pr-2.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-emerald-700 focus:bg-white focus:outline-none sm:min-h-0 sm:py-1.5"
                  />
                </label>
              </div>
            </div>
          </header>

          {toast && (
            <div
              role="status"
              data-faith-wall-toast
              className="flex items-center justify-between rounded-xl border border-emerald-700/25 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-950 shadow-2xs"
            >
              <span>✦ {toast}</span>
              <button type="button" onClick={() => setToast(null)} className="text-xs text-emerald-800 hover:underline">
                Dismiss
              </button>
            </div>
          )}

          {/* Personal Wall (My Wall) Profile Header or Sign-in Gate */}
          {wallView === 'mine' && (
            user ? (
              <div
                data-my-wall-profile
                className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#073C30] text-[#F5EEDC] ring-2 ring-emerald-600/35">
                      <SeekerAvatar avatarUrl={user.avatarUrl} name={user.name} emblem={user.emblem} size={22} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-semibold text-stone-900">{user.name}</h3>
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700/20 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                          <ShieldCheck className="h-3 w-3 text-emerald-600" aria-hidden />
                          {user.authProvider === 'google' || user.provider === 'google' ? 'Verified Google Seeker' : 'Verified Seeker'}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-emerald-800">{user.kunyah}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 text-center">
                      <p className="text-xs font-bold text-stone-900">{myPosts.length}</p>
                      <p className="text-[10px] text-stone-500">Cards</p>
                    </div>
                    <div className="rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 text-center">
                      <p className="text-xs font-bold text-stone-900">{myTotalAmeen}</p>
                      <p className="text-[10px] text-stone-500">Dhikr</p>
                    </div>
                    <div className="rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 text-center">
                      <p className="text-xs font-bold text-stone-900">{saved.verses.length + savedPosts.length}</p>
                      <p className="text-[10px] text-stone-500">Saved</p>
                    </div>
                    <button
                      type="button"
                      data-my-wall-edit-profile
                      onClick={() => openAuthModal()}
                      className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
                    >
                      <Edit3 className="h-3 w-3 text-emerald-700" aria-hidden />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                data-my-wall-signin-gate
                className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white p-4 text-center shadow-2xs sm:flex-row sm:text-left"
              >
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                    ✦ Personal Faith Wall
                  </p>
                  <h3 className="text-base font-semibold text-stone-900">
                    Sign in to curate your Personal Faith Wall
                  </h3>
                  <p className="max-w-xl text-xs leading-relaxed text-stone-600">
                    Save your illuminated 16:9 Qur’an verse cards under your verified Seeker name and kunyah, edit reflections anytime, and keep all your shared ayahs in one place.
                  </p>
                </div>
                <button
                  type="button"
                  data-my-wall-gate-signin
                  onClick={() => openAuthModal()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#073C30] px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#0A2E23]"
                >
                  <LogIn className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                  <span>Sign In</span>
                </button>
              </div>
            )
          )}

          {/* Empty State for My Wall when signed in */}
          {wallView === 'mine' && user && displayed.length === 0 && (
            <div
              data-my-wall-empty
              className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center"
            >
              <p className="text-base font-semibold text-stone-900">
                Your Personal Faith Wall is ready for your first reflection
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-stone-500">
                Share an illuminated 16:9 verse card from the Qur’an Reader or use the composer above to publish your first reflection.
              </p>
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#073C30] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0A2E23]"
              >
                <Plus className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                <span>Share Your First Reflection</span>
              </button>
            </div>
          )}

          {/* Social Post Stream */}
          <div
            data-faith-wall-grid
            data-faith-wall-stream
            className="space-y-4"
          >
            {displayed.map(post => (
              <WallPostCard
                key={post.id}
                post={post}
                owned={isOwnedByUser(post)}
                onReact={handleReact}
                onJoinSunnah={handleJoinSunnah}
                onToggleSave={handleToggleSave}
                onAddReply={handleAddReply}
                onExportCard={item => void handleExportCard(item)}
                onCopyPost={item => void handleCopy(item)}
                onSaveEdit={handleSaveEdit}
                onDeletePost={handleDeletePost}
                copied={copiedId === post.id}
                exporting={downloadingId === post.id}
              />
            ))}
          </div>
        </div>

        {/* TABLE 3: Right rail on lg+; stacks under the feed on phones so the 3-column wall collapses sensibly */}
        <aside
          data-faith-wall-right-rail
          className="space-y-4 lg:sticky lg:top-[70px]"
        >
          {/* 1. Weekly Community Reading Circle Card */}
          <div
            data-testid="weekly-community-circle"
            className="rounded-2xl border border-[#D4AF37]/50 bg-white p-4 text-center shadow-2xs"
          >
            <span className="mx-auto inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F4EFE4] text-[#073C30]">
              <Sparkles className="h-4 w-4 text-[#073C30]" aria-hidden />
            </span>

            <h3 className="mt-2 text-xs font-bold uppercase tracking-wider text-stone-900">
              Community Reading Circle
            </h3>
            <p className="mt-0.5 text-sm font-bold text-[#073C30]">
              Jumu’ah Kahf & Salawat Circle
            </p>

            {/* Circular Donut Progress Ring */}
            <div className="relative mx-auto my-3 flex h-28 w-28 items-center justify-center">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="#EFE7D6"
                  strokeWidth="8"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="#C6A15A"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={`${Math.round(2.51 * circle.percent)} 251`}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-extrabold text-stone-900">
                  {circle.percent}%
                </span>
                <span className="text-[10px] font-semibold text-stone-500">
                  complete
                </span>
              </div>
            </div>

            <p className="text-[11px] font-medium text-stone-600">
              <strong className="text-stone-900">{circle.completedCount}</strong> of{' '}
              <strong className="text-stone-900">{circle.targetCount}</strong> Seekers completed today
            </p>

            <button
              type="button"
              data-testid="complete-circle-part-btn"
              aria-pressed={circle.userCompleted}
              onClick={() => setCircle(toggleCommunityCirclePart())}
              style={{
                backgroundColor: circle.userCompleted ? '#E8F2EC' : '#073C30',
                color: circle.userCompleted ? '#073C30' : '#FFFFFF',
              }}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-[#073C30]/30 px-3 py-2.5 text-xs font-bold shadow-2xs transition cursor-pointer"
            >
              {circle.userCompleted ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#073C30]" aria-hidden />
                  <span>Completed My Part · Alḥamdulillāh</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden />
                  <span>I Completed My Part</span>
                </>
              )}
            </button>
          </div>

          {/* 2. Contextual Asma-ul-Husna Spotlight */}
          <div
            data-wall-right-asma
            className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                <Sparkles className="h-3.5 w-3.5 text-[#C6A15A]" aria-hidden />
                <span>Asma-ul-Husna in Feed</span>
              </span>
              <a
                href="#/spiritual/names"
                className="text-[11px] font-medium text-emerald-800 hover:underline"
              >
                All 99 →
              </a>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-500">
              Click a Divine Name to filter reflections anchored to its verses:
            </p>

            <div className="mt-2.5 space-y-1.5">
              {SPOTLIGHT_ASMA.map(item => {
                const active = searchQuery === item.query;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSearchQuery(active ? '' : item.query)}
                    className={`flex min-h-11 w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-amber-400 bg-amber-50/90 text-amber-950'
                        : 'border-stone-200/80 bg-stone-50/60 hover:border-amber-300 hover:bg-amber-50/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-stone-900">
                        ✦ {item.translit}
                      </p>
                      <p className="text-xs leading-relaxed text-stone-600">{item.meaning}</p>
                    </div>
                    <span lang="ar" dir="rtl" className="quran-face text-base text-amber-900">
                      {item.arabic}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Featured Community Scholars & Contributors */}
          <div
            data-wall-right-contributors
            className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-stone-900">
                Verified Contributors
              </h3>
              <a
                href="#/profile"
                className="text-[11px] font-medium text-emerald-800 hover:underline"
              >
                My Profile →
              </a>
            </div>
            <p className="mt-0.5 text-[11px] text-stone-500">
              Explore portfolios of scholars and community researchers:
            </p>

            <ul className="mt-3 space-y-2.5">
              {FEATURED_CONTRIBUTORS.map(person => (
                <li key={person.id}>
                  <a
                    href={`#/profile/${person.id}`}
                    className="group flex items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-stone-50"
                  >
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#073C30] text-[#F5EEDC] ring-1 ring-emerald-600/30">
                      <SeekerAvatar name={person.name} emblem={person.emblem} size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-stone-900 group-hover:text-[#073C30] group-hover:underline">
                        {person.name}
                      </p>
                      <p className="text-xs leading-relaxed text-stone-600">
                        {person.role} · {person.topic}
                      </p>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </section>
  );
}
