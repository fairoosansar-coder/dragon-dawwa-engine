import './src/server/loadEnv.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { HADITH_COLLECTIONS, PRAYER_METHODS, RECITERS, quranPronunciationEdition, toLang } from './src/shared/sources.ts';
import { dedupeRefs, parseRefs, refKey, type HadithRef } from './src/shared/refs.ts';
import type { PodcastLine } from './src/shared/types.ts';
import { getSurah, getSurahArabic, getSurahMeaning, getVerses, listSurahs, locateJuz, locatePage } from './src/server/quran.ts';
import { audioManifestEdition, listQuranEncEditions, loadAudioManifest, loadMukhtasar, MEANING_AUDIO_NOT_LISTED } from './src/server/quranenc.ts';
import { fetchMcpMorphology, fetchMcpTafsir, listMcpEditions, searchMcpQuran } from './src/server/quranMcp.ts';
import { parseEditionId, readTafsirQuery, type McpEditionType } from './src/shared/quranMcp.ts';
import { readEditionQuery } from './src/shared/quranenc.ts';
import { getAsma } from './src/server/asma.ts';
import { getHadith, getSection, listSections } from './src/server/hadith.ts';
import { getPrayerTimes } from './src/server/prayer.ts';
import { getHijriMonth } from './src/server/hijriMonth.ts';
import { suggestZakahFields } from './src/server/zakahDraft.ts';
import { UpstreamError } from './src/server/http.ts';
import { encyclopediaEvidence, hadithEvidence, verseEvidence } from './src/server/grounding.ts';
import { loadHadeeth, loadHadeethCategories, loadHadeethList, searchHadeeth } from './src/server/hadeethenc.ts';
import { pageByRelevance } from './src/shared/hadeethenc.ts';
import { askPilot, loadPilotEpisode } from './src/server/pilot.ts';
import { loadKnowledgeShelf, loadLibrary, loadLibraryItem } from './src/server/islamhouse.ts';
import { loadBookDetail, loadBookMeta, loadBookShelf, loadBookStats } from './src/server/bookShelf.ts';
import { readingPages } from './src/server/pdfPages.ts';
import { readLibraryItem } from './src/server/libraryRead.ts';
import {
  PREPARED_TEXT_QUARANTINE_MESSAGE,
  preparedTextQuarantined,
} from './src/shared/bookReadiness.ts';
import { allowedMediaUrl, probeMedia, readMedia } from './src/server/media.ts';
import { listNames, readName } from './src/server/names.ts';
import { cancelSharedResearchJob, getSharedResearchJob, startSharedResearchJob } from './src/server/research/jobs.ts';
import { listCommunityPodcasts, publishCommunityPodcast } from './src/server/research/communityPodcasts.ts';
import {
  addReplyToServerWallPost,
  answerServerQuestion,
  authenticateGoogleCredential,
  buildGoogleOAuthStart,
  clearGoogleOAuthNonceCookie,
  clearSeekerCookie,
  createServerQuestion,
  createServerWallPost,
  deleteServerWallPost,
  exchangeGoogleOAuthCode,
  getGoogleAuthConfig,
  getRequestSeeker,
  getServerAdminSettings,
  getServerUserProfile,
  GOOGLE_CALLBACK_ALIASES,
  listServerQuestions,
  listServerWallPosts,
  loginSeekerAccount,
  moderateServerWallPost,
  probeGoogleRedirectUriAccepted,
  reactToServerWallPost,
  viewerWallReactions,
  readGoogleOAuthNonceCookie,
  registerSeekerAccount,
  isPlatformAuditor,
  isSiteOwner,
  requireSiteOwner,
  reissueSeekerTokenForRequest,
  requirePlatformAuditor,
  requireSeekerAuth,
  revokeSeekerSessionFromRequest,
  setGoogleOAuthNonceCookie,
  setSeekerCookie,
  updateSeekerAccountProfile,
  updateServerAdminSettings,
  updateServerWallPost,
} from './src/server/seekerAuth.ts';
import {
  getArchiveSession,
  resolveArchiveSessionForUser,
  listArchiveSessionsForUser,
  readArchiveAudioBase64,
  upsertArchiveSession,
} from './src/server/research/archiveStore.ts';
import {
  listPlatformAuditSessions,
  logPlatformAuditStoreInventory,
  recordCompletedResearchForAudit,
  backfillPlatformAuditFromLocalCaches,
} from './src/server/research/platformAuditIndex.ts';
import { coordinateQuestion } from './src/shared/research/coordinator.ts';
import { buildReportModel } from './src/shared/research/report.ts';
import { roundtableFromResearch } from './src/shared/research/roundtable.ts';
import { sanitizePodcastHostName } from './src/shared/podcastHost.ts';
import type { ResearchJobResponse, ResearchScope } from './src/shared/contracts/v1.ts';
import { dossierEvidence, quoteFromEvidence, researchTopic } from './src/server/research.ts';
import { attachVerification, verifyScript } from './src/shared/research.ts';
import type { EncyclopediaHadith } from './src/shared/hadeethenc.ts';
import {
  ask,
  generateJson,
  geminiConfigured,
  narrate,
  narrateDialogue,
  VOICES,
  writePodcast,
  type SourceFetchers,
} from './src/server/gemini.ts';
import { anthropicConfigured } from './src/server/anthropic.ts';
import { executeDragonDawwaAnalysis } from './src/engine/server/hadithEngine.ts';
import { streamEpisodeAudio } from './src/server/r2Audio.ts';
import { replayCategoryAnalysis, replayHadithAnalysis, replaySharedResearch } from './src/server/researchIdempotency.ts';
import { resolveDomainConfig } from './src/server/research/agentConfig.ts';
import { getResearchFollowUpThread, runResearchFollowUp } from './src/server/research/followup.ts';
import { randomUUID } from 'node:crypto';
import { getResearchJob, seedResearchJob, startResearchJob } from './src/engine/server/researchJobs.ts';
import { synthesizeRoundtableVoice } from './src/engine/server/geminiTtsService.ts';
import { loadLocalizedAyahStudy } from './src/server/ayahStudyService.ts';
import { isStudioArabicMode } from './src/shared/studioArabicNarration.ts';
import { getHadithTtsStatus, synthesizeHadithVoice } from './src/server/elevenlabsTts.ts';
import { buildMeditativeBayanPackage } from './src/server/audio/bayanPackage.ts';
import {
  ensureHalalStem,
  type HalalStemId,
  HALAL_STEM_SPECS,
} from './src/server/audio/halalSoundDesign.ts';
import { buildClassicRoundtablePremix } from './src/server/audio/roundtablePremix.ts';
import { RoundtableMixCancelledError } from './src/server/audio/roundtableVoices.ts';
import {
  islamicBayanSectionsComplete,
  type IslamicBayanDiscourse,
  type RoundtableTurn,
} from './src/shared/sevenAgentTypes.ts';
import {
  getSevenAgentDossierById,
  listSevenAgentHistory,
  runSevenAgentResearch,
  toggleServerSavedDossier,
} from './src/server/sevenAgentService.ts';
import {
  cancelSevenAgentAsyncJob,
  publicSevenAgentAsyncPayload,
  readSevenAgentAsyncJob,
  startSevenAgentAsyncJob,
} from './src/server/research/sevenAgentJobs.ts';
import { SEVEN_AGENT_ASYNC_TERMINAL } from './src/shared/research/sevenAgentAsync.ts';
import { serveHadithShareLanding, serveVerseOgImage, serveVerseShareLanding } from './src/server/shareLanding.ts';
import { extractHadithFromMedia } from './src/engine/server/hadithOcrService.ts';
import { transcribeAudioWithGemini } from './src/engine/server/geminiAudioTranscribe.ts';
import { ummahQuranMiddleware } from './src/engine/server/ummahQuran.ts';
import { ummahStudyMiddleware } from './src/engine/server/ummahStudy.ts';
import { publicAppUrl, viteDevServerOptions } from './src/server/publicUrl.ts';
import { EditorialStore, parseEditorAccounts } from './src/server/spiritual/editorialStore.ts';
import { spiritualRouter } from './src/server/spiritual/routes.ts';
import { studioRouter } from './src/server/studio/routes.ts';
import { HumanReviewStore } from './src/server/research/humanReviewStore.ts';
import { humanReviewRouter } from './src/server/research/humanReviewRoutes.ts';
import { comparativeResearchRouter } from './src/server/research/comparative/routes.ts';
import { comparativeResearchEnabled } from './src/shared/research/comparative.ts';
import { applyPersistDir, persistRoot } from './src/server/persist.ts';
import { collectionSummary } from './src/server/hadeethenc/collection.ts';
import { listSavedEpisodes, readSavedEpisode, saveEpisodeAudio } from './src/server/research/savedWork.ts';

applyPersistDir();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const fetchers: SourceFetchers = {
  verses: getVerses,
  hadith: (ref, lang) => getHadith(ref.collection, ref.number, lang),
  encyclopedia: async (phrase, lang, offset = 0) => {
    const found = await searchHadeeth(lang, phrase.slice(0, 120));
    const page = pageByRelevance(found.items, offset);
    const records = await Promise.all(page.map(item => loadHadeeth(lang, item.id).catch(() => null)));
    return encyclopediaEvidence(
      records.filter((item): item is EncyclopediaHadith => item !== null),
      offset,
    );
  },
};

const app = express();
app.disable('x-powered-by');
if (process.env.CODESPACES === 'true' || process.env.CODESPACE_NAME) {
  app.set('trust proxy', 1);
}
app.use(ummahQuranMiddleware);
app.use(ummahStudyMiddleware);
app.use(['/api/extract-hadith-media', '/api/transcribe-audio', '/api/research/episodes', '/api/research/seven-agents/save', '/api/research/seven-agents/studio-mix', '/api/research/seven-agents/bayan-mix', '/api/archive'], express.json({ limit: '20mb' }));
app.use(express.json({ limit: '64kb' }));

type Handler = (req: Request, res: Response) => Promise<unknown>;
const route = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

function text(value: unknown, max: number, field: string): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) throw new UpstreamError(`${field} is required`, 400);
  if (s.length > max) throw new UpstreamError(`${field} must be at most ${max} characters`, 400);
  return s;
}

const AI_WINDOW_MS = 15 * 60_000;

function rateLimiter(limit: number, message = 'Too many AI requests. Please wait a few minutes and try again.') {
  const usage = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const recent = (usage.get(key) ?? []).filter(t => now - t < AI_WINDOW_MS);
    if (recent.length >= limit) {
      res.status(429).json({ error: message });
      return;
    }
    recent.push(now);
    usage.set(key, recent);
    if (usage.size > 10_000) usage.clear();
    next();
  };
}

/** Daily cap per authenticated seeker (preferred) or IP — protects Parallel Search spend. */
function dailyRateLimiter(limit: number, message = 'Daily research limit reached. Please try again tomorrow.') {
  const usage = new Map<string, { day: string; count: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const seeker = getRequestSeeker(req);
    const key = seeker?.id ? `user:${seeker.id}` : `ip:${req.ip ?? 'unknown'}`;
    const day = new Date().toISOString().slice(0, 10);
    const current = usage.get(key);
    const count = current && current.day === day ? current.count : 0;
    if (count >= limit) {
      res.status(429).json({ error: message });
      return;
    }
    usage.set(key, { day, count: count + 1 });
    if (usage.size > 20_000) usage.clear();
    next();
  };
}

const aiLimiter = rateLimiter(Number(process.env.AI_REQUESTS_PER_15_MIN ?? 30));
// The roundtable player synthesises one request per script line.
const ttsLimiter = rateLimiter(Number(process.env.TTS_REQUESTS_PER_15_MIN ?? 240));
const researchDailyLimiter = dailyRateLimiter(
  Number(process.env.RESEARCH_DAILY_LIMIT ?? 40),
  'Daily research limit reached. Please try again tomorrow.',
);

function releaseInfo(): { sha: string; builtAt: string } {
  try {
    const parsed = JSON.parse(readFileSync(path.join(process.cwd(), 'build-info.json'), 'utf8')) as {
      sha?: unknown;
      builtAt?: unknown;
    };
    if (
      typeof parsed.sha === 'string' &&
      /^[0-9a-f]{7,40}$|^unknown$|^dev$/.test(parsed.sha) &&
      typeof parsed.builtAt === 'string' &&
      parsed.builtAt.length <= 40
    ) {
      return { sha: parsed.sha, builtAt: parsed.builtAt };
    }
  } catch {
    // A dev start before the production build has no stamp file.
  }
  const sha = process.env.RAILWAY_GIT_COMMIT_SHA ?? '';
  return { sha: /^[0-9a-f]{7,40}$/i.test(sha) ? sha.toLowerCase() : 'unknown', builtAt: 'unknown' };
}

app.get('/api/health', (_req, res) => {
  res.json({
    comparativeResearch: comparativeResearchEnabled(),
    status: 'ok',
    app: 'DRAGON DAWWA',
    ai: geminiConfigured(),
    anthropic: anthropicConfigured(),
    release: releaseInfo(),
  });
});

app.get('/s/v/:surah/:ayah', route(serveVerseShareLanding));
app.get('/s/v/:surah/:ayah/:lang', route(serveVerseShareLanding));
app.get('/share/verse/:surah/:ayah', route(serveVerseShareLanding));
app.get('/api/og/verse/:surah/:ayah', route(serveVerseOgImage));
app.get('/s/h/:id/:number', route(serveHadithShareLanding));
app.get('/s/h/:id', route(serveHadithShareLanding));

app.get('/api/config', (_req, res) => {
  res.json({
    ai: geminiConfigured(),
    anthropic: anthropicConfigured(),
    comparativeResearch: comparativeResearchEnabled(),
    reciters: RECITERS,
    voices: VOICES,
    prayerMethods: PRAYER_METHODS,
    hadithCollections: HADITH_COLLECTIONS,
  });
});

function editionKeyFrom(value: unknown): string | undefined {
  const requested = readEditionQuery(value);
  if ('error' in requested) throw new UpstreamError(requested.error, 400);
  return requested.key;
}

app.get('/api/quran/surahs', route(async (_req, res) => res.json(await listSurahs())));
app.get('/api/quran/page/:n', route(async (req, res) => res.json(await locatePage(Number(req.params.n)))));
app.get('/api/quran/juz/:n', route(async (req, res) => res.json(await locateJuz(Number(req.params.n)))));
app.get('/api/quran/editions', route(async (req, res) => res.json(await listQuranEncEditions(toLang(req.query.lang)))));
app.get(
  '/api/quran/audio-manifest',
  route(async (req, res) => {
    const manifest = await loadAudioManifest(audioManifestEdition(req.query.edition));
    if (!manifest) throw new UpstreamError(MEANING_AUDIO_NOT_LISTED, 404);
    res.json({ translation: manifest.translation, count: manifest.count, files: [...manifest.files] });
  }),
);
app.get('/api/asma', route(async (_req, res) => res.json(await getAsma())));

app.get(
  '/api/quran/surah/:n/arabic',
  route(async (req, res) => res.json(await getSurahArabic(Number(req.params.n), quranPronunciationEdition(req.query.pronunciation)))),
);

app.get(
  '/api/quran/surah/:n/meaning',
  route(async (req, res) => res.json(await getSurahMeaning(Number(req.params.n), toLang(req.query.lang), editionKeyFrom(req.query.edition)))),
);

app.get(
  '/api/quran/tafsir',
  route(async (req, res) => {
    const surah = Number(req.query.surah);
    res.json(await loadMukhtasar(toLang(req.query.lang), surah));
  }),
);

function mcpEditionType(value: unknown): McpEditionType {
  if (value === 'quran' || value === 'tafsir' || value === 'translation') return value;
  throw new UpstreamError('That edition list cannot be requested.', 400);
}

const localizedAyahStudyHandler = route(async (req, res) => {
  const surah = Number(req.params.surah ?? req.query.surah ?? 1);
  const ayah = Number(req.params.ayah ?? req.query.ayah ?? 1);
  if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1 || ayah > 286) {
    throw new UpstreamError('Invalid surah or ayah reference.', 400);
  }
  const lang = toLang(req.query.lang);
  const edition = typeof req.query.edition === 'string' && req.query.edition.trim() ? req.query.edition.trim() : undefined;
  res.json(await loadLocalizedAyahStudy(surah, ayah, lang, edition));
});

app.get('/api/ummah/quran/study/:surah/:ayah', localizedAyahStudyHandler);
app.get('/api/quran/tafsir/translate', localizedAyahStudyHandler);

app.get(
  '/api/quran/mcp/editions',
  route(async (req, res) => {
    res.json(await listMcpEditions(mcpEditionType(req.query.type)));
  }),
);

app.get(
  '/api/quran/mcp/tafsir',
  route(async (req, res) => {
    const read = readTafsirQuery(req.query.ayah, req.query.edition);
    if ('error' in read) throw new UpstreamError(read.error, 400);
    res.json(await fetchMcpTafsir(read.ayah, read.edition));
  }),
);

app.get(
  '/api/quran/mcp/morphology',
  route(async (req, res) => {
    res.json(await fetchMcpMorphology(typeof req.query.ayah === 'string' ? req.query.ayah : ''));
  }),
);

app.get(
  '/api/quran/mcp/search',
  route(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2 || q.length > 200) throw new UpstreamError('Enter a short search.', 400);
    const edition = req.query.edition == null || req.query.edition === '' ? null : parseEditionId(req.query.edition);
    if (req.query.edition && !edition) throw new UpstreamError('That edition cannot be used. No other translation was substituted.', 400);
    const surahRaw = req.query.surah;
    const surah = surahRaw == null || surahRaw === '' ? null : Number(surahRaw);
    if (surah != null && (!Number.isInteger(surah) || surah < 1 || surah > 114)) throw new UpstreamError('Surah must be between 1 and 114', 400);
    res.json(await searchMcpQuran(q, edition, surah));
  }),
);

app.get(
  '/api/quran/surah/:n',
  route(async (req, res) =>
    res.json(
      await getSurah(
        Number(req.params.n),
        toLang(req.query.lang),
        quranPronunciationEdition(req.query.pronunciation),
        editionKeyFrom(req.query.edition),
      ),
    ),
  ),
);

app.get(
  '/api/quran/verses',
  route(async (req, res) => {
    const refs = dedupeRefs(String(req.query.refs ?? '').split(',').flatMap(parseRefs), refKey, 60);
    res.json(
      await getVerses(refs, toLang(req.query.lang), quranPronunciationEdition(req.query.pronunciation), editionKeyFrom(req.query.edition)),
    );
  }),
);

app.get(
  '/api/hadith/:collection/sections',
  route(async (req, res) => res.json(await listSections(String(req.params.collection), toLang(req.query.lang)))),
);

app.get(
  '/api/hadith/:collection/section/:n',
  route(async (req, res) => {
    const raw = Number(req.query.limit);
    const limit = Number.isInteger(raw) && raw > 0 ? raw : undefined;
    res.json(await getSection(String(req.params.collection), Number(req.params.n), toLang(req.query.lang), limit));
  }),
);

app.get(
  '/api/hadith/:collection/:number',
  route(async (req, res) => {
    const hadith = await getHadith(String(req.params.collection), Number(req.params.number), toLang(req.query.lang));
    if (!hadith) throw new UpstreamError('Hadith not found', 404);
    res.json(hadith);
  }),
);

function pageNumber(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 500 ? n : 1;
}

app.get(
  '/api/hadeeth/categories',
  route(async (req, res) =>
    res.json(await loadHadeethCategories(toLang(req.query.lang), typeof req.query.parent === 'string' ? req.query.parent : undefined)),
  ),
);

app.get(
  '/api/hadeeth/list',
  route(async (req, res) => res.json(await loadHadeethList(toLang(req.query.lang), String(req.query.category ?? ''), pageNumber(req.query.page)))),
);

app.get(
  '/api/hadeeth/search',
  route(async (req, res) => {
    const phrase = text(req.query.q, 120, 'q');
    if (phrase.length < 2) throw new UpstreamError('q must be at least 2 characters', 400);
    res.json(await searchHadeeth(toLang(req.query.lang), phrase));
  }),
);

app.get('/api/hadeeth/:id', route(async (req, res) => res.json(await loadHadeeth(toLang(req.query.lang), String(req.params.id)))));

app.get(
  '/api/library/items',
  route(async (req, res) =>
    res.json(
      await loadLibrary(
        String(req.query.topic ?? ''),
        toLang(req.query.lang),
        pageNumber(req.query.page),
        typeof req.query.category === 'string' ? req.query.category : undefined,
      ),
    ),
  ),
);

app.get(
  '/api/library/read/:id',
  route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new UpstreamError('Unknown item', 404);
    const sectionParam = req.query.section ?? req.query.page;
    const requestedPage =
      typeof sectionParam === 'string' && /^\d+$/.test(sectionParam)
        ? Math.max(1, Number(sectionParam))
        : undefined;
    const document = await readLibraryItem(id, toLang(req.query.lang), new Date(), requestedPage);
    if (req.query.pages !== '1') {
      res.json(document);
      return;
    }
    // Enforce prepared-text quarantine before PDF page extraction. Original PDF
    // media links remain on the document for download/open.
    if (preparedTextQuarantined(id)) {
      res.json({
        ...document,
        pages: [],
        pageSource: 'none',
        pageAttachmentId: null,
        limitation: document.limitation || PREPARED_TEXT_QUARANTINE_MESSAGE,
      });
      return;
    }
    const pages = await readingPages(document);
    const hasProse = document.blocks.some(block => block.kind === 'paragraph');
    const pdf = document.media.find(file => file.kind === 'pdf');
    const pageSource =
      pages.length === 0 ? 'none' : hasProse ? 'text' : pdf ? 'pdf' : 'text';
    res.json({
      ...document,
      pages,
      pageSource,
      pageAttachmentId: pageSource === 'pdf' ? pdf?.sourceUrl ?? null : null,
    });
  }),
);

function bookShelfQuery(req: Request) {
  const category = Number(req.query.category);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  if (q && q.length < 3) throw new UpstreamError('Search needs at least 3 characters', 400);
  return {
    lang: toLang(req.query.lang),
    page: pageNumber(req.query.page),
    categoryId: Number.isInteger(category) && category > 0 ? category : null,
    q,
    essential: req.query.shelf === 'essential',
    shelf: req.query.shelf === 'audio' ? 'audio' as const : req.query.shelf === 'new' ? 'new' as const : undefined,
    format: req.query.format === 'pdf' ? 'pdf' as const : 'any' as const,
    sort: req.query.sort === 'title' ? 'title' as const : 'newest' as const,
  };
}

app.get('/api/library/books/meta', route(async (req, res) => res.json(await loadBookMeta(toLang(req.query.lang)))));
app.get('/api/library/books/stats', route(async (req, res) => res.json(await loadBookStats(toLang(req.query.lang)))));

app.get(
  '/api/library/books/:id',
  route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new UpstreamError('Unknown book', 404);
    res.json(await loadBookDetail(id, toLang(req.query.lang)));
  }),
);

app.get('/api/library/books', route(async (req, res) => res.json(await loadBookShelf(bookShelfQuery(req)))));

app.get('/api/library/media', async (req, res, next) => {
  try {
    const url = allowedMediaUrl(typeof req.query.url === 'string' ? req.query.url : '');
    if (!url) throw new UpstreamError('That file address is not an IslamHouse media file.', 400);
    // Lightweight size probe for the Publication file UI (avoids embedding CF/HTML errors).
    if (req.query.check === '1') {
      await probeMedia(url);
      res.json({ ok: true });
      return;
    }
    const file = await readMedia(url);
    res.setHeader('Content-Type', file.type.split(';')[0] || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(file.body);
  } catch (err) {
    next(err instanceof UpstreamError ? err : new UpstreamError(err instanceof Error ? err.message : 'The file could not be read.', 502));
  }
});

app.get(
  '/api/episodes/:id/stream',
  route(async (req, res) => {
    await streamEpisodeAudio(res, String(req.params.id), req.headers.range);
  }),
);

app.get('/api/names', route(async (_req, res) => res.json(await listNames())));
app.get('/api/names/:id', route(async (req, res) => res.json(await readName(String(req.params.id)))));

const sevenAgentHandler = route(async (req, res) => {
  const qRaw = req.method === 'POST' ? (req.body?.question ?? req.body?.q) : (req.query.q ?? req.query.question);
  const question = text(qRaw, 2000, 'question');
  const lang = toLang(req.method === 'POST' ? req.body?.lang : req.query.lang);
  const jobRaw = req.method === 'POST' ? req.body?.jobId ?? req.body?.job : req.query.jobId ?? req.query.job;
  const jobId = typeof jobRaw === 'string' && jobRaw.trim() ? jobRaw.trim() : null;
  const seeker = getRequestSeeker(req);
  const preferAsync =
    req.method === 'POST' &&
    (req.body?.async === true || req.query.async === '1' || req.body?.async === '1');
  if (preferAsync) {
    // Return immediately — client polls /api/research/status/:jobId every 2s.
    const { job } = startSevenAgentAsyncJob({
      question,
      lang,
      researchJobId: jobId,
      userId: seeker?.id,
      userEmail: seeker?.email,
      researchScope: 'islamic',
    });
    res.status(202).json(publicSevenAgentAsyncPayload(job));
    return;
  }
  const dossier = await runSevenAgentResearch(question, lang, {
    jobId,
    ownerId: seeker?.id,
  });
  recordCompletedResearchForAudit({
    dossier,
    userId: seeker?.id,
    userEmail: seeker?.email,
    researchScope: 'islamic',
  });
  res.json(dossier);
});

// Paid Parallel Search + Claude/Gemini synthesis — auth + daily cap required.
app.get('/api/research/seven-agents', requireSeekerAuth, researchDailyLimiter, sevenAgentHandler);
app.post('/api/research/seven-agents', requireSeekerAuth, researchDailyLimiter, sevenAgentHandler);

/**
 * Unified async research status poll (Islamic Deep Research 7-Agent jobs).
 * Comparative keeps /api/research/comparative/jobs/:id; Islamic uses this path.
 * Registered before /api/research/seven-agents/:id so "status" is never captured as an id.
 */
app.get(
  '/api/research/status/:jobId',
  requireSeekerAuth,
  route(async (req, res) => {
    const id = String(req.params.jobId ?? '').trim();
    if (!id) throw new UpstreamError('jobId is required', 400);
    const found = readSevenAgentAsyncJob(id);
    if (!found) throw new UpstreamError('Research job not found.', 404);
    res.json(publicSevenAgentAsyncPayload(found));
  }),
);

/**
 * SSE stream for Islamic Deep Research status — heartbeats every 12s so mobile LTE
 * (~30s idle timeouts) do not surface WebKit "Load failed" while synthesis continues.
 */
app.get(
  '/api/research/status/:jobId/stream',
  requireSeekerAuth,
  (req, res, next) => {
    void (async () => {
      try {
        const id = String(req.params.jobId ?? '').trim();
        if (!id) throw new UpstreamError('jobId is required', 400);
        const found = readSevenAgentAsyncJob(id);
        if (!found) throw new UpstreamError('Research job not found.', 404);

        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') res.flushHeaders();

        let closed = false;
        let tick: ReturnType<typeof setInterval> | undefined;
        let heartbeat: ReturnType<typeof setInterval> | undefined;
        const stopStream = () => {
          if (closed) return;
          closed = true;
          if (tick) clearInterval(tick);
          if (heartbeat) clearInterval(heartbeat);
          if (!res.writableEnded) {
            try { res.end(); } catch { /* socket already gone */ }
          }
        };
        const writeEvent = (event: string, data: unknown) => {
          if (closed || res.writableEnded) return;
          try {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          } catch {
            stopStream();
          }
        };

        writeEvent('status', publicSevenAgentAsyncPayload(found));
        let lastStage = found.asyncStage;
        let lastUpdated = found.updatedAt;

        heartbeat = setInterval(() => {
          if (closed || res.writableEnded) return;
          try {
            res.write(`: heartbeat ${Date.now()}\n\n`);
            writeEvent('heartbeat', { t: Date.now(), jobId: id });
          } catch {
            stopStream();
          }
        }, 12_000);

        tick = setInterval(() => {
          if (closed || res.writableEnded) return;
          const current = readSevenAgentAsyncJob(id);
          if (!current) {
            writeEvent('error', { error: 'Research job not found.' });
            stopStream();
            return;
          }
          if (current.asyncStage !== lastStage || current.updatedAt !== lastUpdated) {
            lastStage = current.asyncStage;
            lastUpdated = current.updatedAt;
            writeEvent('status', publicSevenAgentAsyncPayload(current));
          }
          if (SEVEN_AGENT_ASYNC_TERMINAL.has(current.asyncStage)) {
            writeEvent('done', publicSevenAgentAsyncPayload(current));
            stopStream();
          }
        }, 1_500);

        // `req` close tracks the request message; also watch the response for LTE drops.
        req.on('close', stopStream);
        res.on('close', stopStream);
      } catch (err) {
        next(err);
      }
    })();
  },
);

/** Seeker cancel for Islamic Deep Research async synthesis (stops stage publish + marks cancelled). */
app.post(
  '/api/research/status/:jobId/cancel',
  requireSeekerAuth,
  route(async (req, res) => {
    const id = String(req.params.jobId ?? '').trim();
    if (!id) throw new UpstreamError('jobId is required', 400);
    const found = cancelSevenAgentAsyncJob(id);
    if (!found) throw new UpstreamError('Research job not found.', 404);
    res.json(publicSevenAgentAsyncPayload(found));
  }),
);

app.get(
  '/api/research/seven-agents/history',
  requireSeekerAuth,
  route(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await listSevenAgentHistory(getRequestSeeker(req)!.id));
  }),
);

app.post(
  '/api/research/seven-agents/save',
  requireSeekerAuth,
  route(async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : undefined;
    const question = typeof req.body?.question === 'string' ? req.body.question : undefined;
    const lang = toLang(req.body?.lang);
    const dossier = req.body?.dossier && typeof req.body.dossier === 'object' ? req.body.dossier : undefined;
    const saved = typeof req.body?.saved === 'boolean' ? req.body.saved : undefined;
    res.json(await toggleServerSavedDossier(getRequestSeeker(req)!.id, { id, question, lang, dossier, saved }));
  }),
);

/**
 * 7-Agent Roundtable studio mix: multi-voice TTS + ElevenLabs/ffmpeg foley +
 * halal vocal/duff ambient beds. Body may supply turns (preferred) or dossierId.
 * Registered before `/:id` so `studio-mix` is never captured as an id.
 */
app.post(
  '/api/research/seven-agents/studio-mix',
  // Paid multi-voice TTS + sound-gen — match comparative studio-mix / dialogue auth.
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const lang = toLang(req.body?.lang);
    const dossierId =
      typeof req.body?.dossierId === 'string' ? req.body.dossierId.trim() : '';

    // Prefer server-stored turns when a dossier id resolves — never synthesize
    // unbounded client scripts under a known dossier identity. Fall back to
    // bounded client turns when the live board has not been persisted yet.
    let turns: RoundtableTurn[] = [];
    let dossierStatus: string | null = null;
    let retrievedPassages: Array<{ locator?: string | null; arabic?: string | null }> = [];
    if (dossierId) {
      const found = await getSevenAgentDossierById(dossierId, lang, { ownerId: getRequestSeeker(req)?.id }).catch(() => null);
      dossierStatus = found?.status ?? null;
      if (found?.roundtableTurns?.length) {
        turns = found.roundtableTurns;
      }
      if (found?.retrievedPassages?.length) {
        retrievedPassages = found.retrievedPassages;
      }
    }
    if (!turns.length && Array.isArray(req.body?.turns)) {
      turns = req.body.turns as RoundtableTurn[];
    }
    if (!turns.length) {
      throw new UpstreamError('turns or dossierId with roundtable dialogue is required.', 400);
    }

    // Never TTS / ffmpeg-mix synthesis stubs — sources_only / unavailable boards stay silent.
    const joinedText = turns.map(t => String(t?.text ?? '')).join('\n');
    const looksLikeUnavailableStub =
      dossierStatus === 'sources_only' ||
      dossierStatus === 'unavailable' ||
      /executive verdict is unavailable until live|Opened sources were found for|Classical fiqh rulings are not asserted|Modern Science foresight is deferred|We report only the opened Hadith|Please review the opened passages below|நிர்வாகத் தீர்ப்பு கிடைக்கவில்லை|විධායක තීන්දුව නොමැත/i.test(
        joinedText,
      );
    if (looksLikeUnavailableStub) {
      throw new UpstreamError(
        'Studio mix disabled while live synthesis is unavailable — retry 7-agent synthesis first.',
        409,
      );
    }

    // Synthesis budget — mirror /api/voice/dialogue bounds (request-level aiLimiter
    // alone does not cover per-chunk TTS fan-out).
    const MAX_TURNS = 24;
    const MAX_TOTAL_CHARS = 12_000;
    if (turns.length > MAX_TURNS) {
      throw new UpstreamError(`Provide at most ${MAX_TURNS} roundtable turns for studio mix.`, 400);
    }
    const totalChars = turns.reduce(
      (n, turn) => n + String(turn?.text ?? '').trim().length,
      0,
    );
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new UpstreamError(
        `Roundtable text must total at most ${MAX_TOTAL_CHARS} characters for studio mix.`,
        400,
      );
    }
    // Stop paid synthesis when the browser aborts (seek / navigation / new Play).
    const cancel = new AbortController();
    const onClientGone = () => {
      if (!cancel.signal.aborted) cancel.abort();
    };
    // Do not listen on req 'close' — after body parse it can fire on a healthy request
    // and cancel synthesis mid-flight. Use aborted + response close before writableEnded.
    const onResponseClose = () => {
      if (!res.writableEnded) onClientGone();
    };
    req.on('aborted', onClientGone);
    res.on('close', onResponseClose);

    try {
      // Card B: parallel Google Cloud TTS (concurrency ~5) + one continuous premixed MP3
      // (−16 LUFS / −21 dB bed / −15 dB chimes). Cache hits return with zero start delay.
      const premix = await buildClassicRoundtablePremix({
        turns,
        lang,
        dossierId,
        retrievedPassages,
        signal: cancel.signal,
      });
      if (cancel.signal.aborted || Boolean((req as { aborted?: boolean }).aborted)) {
        throw new UpstreamError('Studio mix cancelled by client.', 499);
      }
      res.json({
        dossierId: premix.dossierId,
        voiceCast: premix.voiceCast,
        cues: premix.cues,
        pack: premix.pack,
        mix: premix.mix,
        timingMs: premix.timingMs,
        cached: premix.cached,
        ttsConcurrency: premix.ttsConcurrency,
        route: premix.route,
      });
    } catch (err) {
      if (
        err instanceof RoundtableMixCancelledError
        || cancel.signal.aborted
        || Boolean((req as { aborted?: boolean }).aborted)
      ) {
        throw new UpstreamError('Studio mix cancelled by client.', 499);
      }
      throw err;
    } finally {
      req.off('aborted', onClientGone);
      res.off('close', onResponseClose);
    }
  }),
);

/**
 * Halal goosebump stem fetch (once-per-stem disk cache). Used by solo agent
 * signature stingers and mixer diagnostics — never invents API keys.
 * Auth + AI rate limit; preferProcedural avoids paid burn on the HTTP GET path
 * (mixers still call ElevenLabs once-per-stem when configured).
 */
app.get(
  '/api/research/seven-agents/halal-stem/:stemId',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const raw = String(req.params.stemId || '').trim();
    const allowed = new Set(HALAL_STEM_SPECS.map(s => s.id));
    if (!allowed.has(raw as HalalStemId)) {
      throw new UpstreamError(`Unknown halal stem "${raw}".`, 404);
    }
    const stemAbort = new AbortController();
    const onClientGone = () => stemAbort.abort();
    req.on('aborted', onClientGone);
    res.on('close', onClientGone);
    let stem;
    try {
      stem = await ensureHalalStem(raw as HalalStemId, {
        preferProcedural: true,
        signal: stemAbort.signal,
      });
    } finally {
      req.off('aborted', onClientGone);
      res.off('close', onClientGone);
    }
    res.json({
      id: stem.id,
      fileName: stem.fileName,
      mimeType: stem.mimeType,
      durationSeconds: stem.durationSeconds,
      cached: stem.cached,
      engine: stem.engine,
      audioBase64: stem.audioBase64,
      cueMarkers: ['hook', 'arabic_recitation', 'climax', 'dua'],
    });
  }),
);

/**
 * Agent 07 Meditative Bayan dual-voice TTS package:
 * female Presenter headings (+ bed/SFX) + male scholar narration, vocal/duff bed, heading chimes.
 */
app.post(
  '/api/research/seven-agents/bayan-mix',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const lang = toLang(req.body?.lang);
    const dossierId =
      typeof req.body?.dossierId === 'string' ? req.body.dossierId.trim() : '';

    let islamicBayan: IslamicBayanDiscourse | null = null;
    let verdictHeadline = '';
    let executiveSummary = '';
    let dossierStatus: string | null = null;
    let retrievedPassages: Array<{ locator?: string | null; arabic?: string | null }> = [];

    if (dossierId) {
      const found = await getSevenAgentDossierById(dossierId, lang, { ownerId: getRequestSeeker(req)?.id }).catch(() => null);
      dossierStatus = found?.status ?? null;
      if (found) {
        islamicBayan = found.islamicBayan ?? null;
        verdictHeadline = found.verdictHeadline ?? '';
        executiveSummary = found.executiveSummary ?? '';
        retrievedPassages = found.retrievedPassages ?? [];
      }
    }

    const bodyBayan = req.body?.islamicBayan;
    if (!islamicBayanSectionsComplete(islamicBayan) && bodyBayan && typeof bodyBayan === 'object') {
      islamicBayan = {
        openingInvocation: String(bodyBayan.openingInvocation ?? '').trim(),
        quranicPropheticAnchor: String(bodyBayan.quranicPropheticAnchor ?? '').trim(),
        fiqhHikmah: String(bodyBayan.fiqhHikmah ?? '').trim(),
        modernForesightNaseehah: String(bodyBayan.modernForesightNaseehah ?? '').trim(),
      };
    }
    if (!verdictHeadline && typeof req.body?.verdictHeadline === 'string') {
      verdictHeadline = req.body.verdictHeadline.trim();
    }
    if (!executiveSummary && typeof req.body?.executiveSummary === 'string') {
      executiveSummary = req.body.executiveSummary.trim();
    }

    if (
      dossierStatus === 'sources_only'
      || dossierStatus === 'unavailable'
      || (!islamicBayanSectionsComplete(islamicBayan) && !executiveSummary.trim())
    ) {
      throw new UpstreamError(
        'Meditative Bayan mix disabled while live synthesis is unavailable — retry 7-agent synthesis first.',
        409,
      );
    }

    const cancel = new AbortController();
    const onClientGone = () => {
      if (!cancel.signal.aborted) cancel.abort();
    };
    const onResponseClose = () => {
      if (!res.writableEnded) onClientGone();
    };
    // Do not listen on req 'close' — after body parse it can cancel a healthy Bayan mix.
    req.on('aborted', onClientGone);
    res.on('close', onResponseClose);

    try {
      const pack = await buildMeditativeBayanPackage({
        lang,
        islamicBayan,
        verdictHeadline,
        executiveSummary,
        retrievedPassages,
        compareHumanReciter: req.body?.arabicNarration === 'human-reciter-comparison',
        signal: cancel.signal,
      });
      res.json({
        dossierId: dossierId || null,
        pack: 'meditative-bayan',
        ...pack,
      });
    } finally {
      req.off('aborted', onClientGone);
      res.off('close', onResponseClose);
    }
  }),
);

app.get(
  '/api/research/seven-agents/:id',
  route(async (req, res) => {
    const id = String(req.params.id ?? '').trim();
    const lang = toLang(req.query.lang);
    const jobRaw = req.query.jobId ?? req.query.job;
    const jobId = typeof jobRaw === 'string' && jobRaw.trim() ? jobRaw.trim() : null;
    res.setHeader('Cache-Control', 'private, no-store');
    const found = await getSevenAgentDossierById(id, lang, { jobId, ownerId: getRequestSeeker(req)?.id });
    if (!found) throw new UpstreamError('Research dossier not found.', 404);
    res.json(found);
  }),
);

app.post(
  '/api/research/jobs',
  requireSeekerAuth,
  researchDailyLimiter,
  rateLimiter(20, 'Too many research jobs. Please wait a few minutes.'),
  route(async (req, res) => {
    const question = text(req.body?.question, 4000, 'question');
    const lang = toLang(req.body?.lang);
    const entryRaw = typeof req.body?.entry === 'string' ? req.body.entry : '';
    const force = req.body?.force === true;
    const requestedHost = typeof req.body?.hostName === 'string' ? req.body.hostName : null;
    if (!entryRaw) {
      if (!force) {
        const replay = await replaySharedResearch(question, lang, 'knowledge', null);
        if (replay) {
          sendCompletedResearch(res, withRequestedHost(replay, requestedHost), {});
          return;
        }
      }
      const id = startSharedResearchJob(question, lang, undefined, { hostName: requestedHost });
      res.status(202).json({ id, contractVersion: '1.0.0' });
      return;
    }
    const entries: ResearchScope[] = ['knowledge', 'quran', 'hadith', 'books'];
    if (!entries.includes(entryRaw as ResearchScope)) throw new UpstreamError('Unknown research entry', 400);
    const bookId = Number(req.body?.bookId);
    const decision = coordinateQuestion({
      question,
      entry: entryRaw as ResearchScope,
      language: lang,
      bookId: Number.isInteger(bookId) && bookId > 0 ? bookId : null,
      forwarded: req.body?.forwarded === true,
      clarified: req.body?.clarified === true,
      priorQuestion: typeof req.body?.priorQuestion === 'string' ? req.body.priorQuestion.slice(0, 4000) : null,
    });
    if (decision.action === 'clarify') {
      res.json({ action: 'clarify', clarificationId: decision.clarificationId, contractVersion: '1.0.0' });
      return;
    }
    const researched = decision.assignment.forwardedFrom ? `${question}` : question;
    if (!force) {
      const replay = await replaySharedResearch(researched, lang, entryRaw, decision.assignment);
      if (replay) {
        sendCompletedResearch(res, withRequestedHost(replay, requestedHost), {
          action: decision.action,
          scope: decision.assignment.scope,
          noticeId: decision.assignment.noticeId,
        });
        return;
      }
    }
    const deskRaw = typeof req.body?.desk === 'string' ? req.body.desk : entryRaw;
    const id = startSharedResearchJob(researched, lang, undefined, {
      assignment: decision.assignment,
      force,
      desk: deskRaw,
      hostName: requestedHost,
    });
    res.status(202).json({
      action: decision.action,
      id,
      scope: decision.assignment.scope,
      noticeId: decision.assignment.noticeId,
      contractVersion: '1.0.0',
    });
  }),
);

app.post(
  '/api/research',
  requireSeekerAuth,
  researchDailyLimiter,
  rateLimiter(20, 'Too many research jobs. Please wait a few minutes.'),
  route(async (req, res) => {
    const question = text(req.body?.question ?? req.body?.topic, 4000, 'question');
    const lang = toLang(req.body?.lang);
    const id = startSharedResearchJob(question, lang);
    res.status(202).json({ id, contractVersion: '1.0.0' });
  }),
);

app.get('/api/sources/hadeethenc', route(async (_req, res) => res.json(collectionSummary())));

app.get('/api/research/episodes', requireSeekerAuth, route(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ episodes: listSavedEpisodes(getRequestSeeker(req)!.id) });
}));

app.get(
  '/api/research/episodes/:id',
  requireSeekerAuth,
  route(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const episode = readSavedEpisode(getRequestSeeker(req)!.id, String(req.params.id));
    if (!episode) throw new UpstreamError('Unknown saved episode', 404);
    res.json(episode);
  }),
);

app.post(
  '/api/research/episodes',
  requireSeekerAuth,
  route(async (req, res) => {
    const lines = Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 24) : [];
    if (!lines.length) throw new UpstreamError('A saved episode needs its transcript.', 400);
    const audio = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : undefined;
    const saved = saveEpisodeAudio(
      getRequestSeeker(req)!.id,
      {
        id: text(req.body?.id, 120, 'id'),
        jobId: typeof req.body?.jobId === 'string' ? req.body.jobId.slice(0, 80) : '',
        question: text(req.body?.question, 800, 'question'),
        language: toLang(req.body?.language ?? req.body?.lang),
        participants: Array.isArray(req.body?.participants)
          ? req.body.participants.slice(0, 12).map((item: { id?: string; role?: string; team?: string }) => ({
              id: String(item?.id ?? '').slice(0, 80),
              role: String(item?.role ?? '').slice(0, 120),
              team: String(item?.team ?? '').slice(0, 40),
            }))
          : [],
        lines: lines.map((line: { speaker?: string; role?: string; text?: string }) => ({
          speaker: String(line?.speaker ?? '').slice(0, 120),
          role: String(line?.role ?? '').slice(0, 120),
          text: String(line?.text ?? '').slice(0, 4000),
        })),
        sources: Array.isArray(req.body?.sources) ? req.body.sources.slice(0, 40).map((item: unknown) => String(item).slice(0, 300)) : [],
        reportHtml: typeof req.body?.reportHtml === 'string' ? req.body.reportHtml.slice(0, 80_000) : '',
        mimeType: typeof req.body?.mimeType === 'string' ? req.body.mimeType.slice(0, 80) : 'audio/wav',
        savedAt: new Date().toISOString(),
        hasAudio: Boolean(audio),
      },
      audio,
    );
    res.status(201).json({ id: saved.id, hasAudio: saved.hasAudio });
  }),
);

app.get('/api/research/podcasts', route(async (_req, res) => res.json({ episodes: listCommunityPodcasts() })));

app.post(
  '/api/research/podcasts',
  requireSeekerAuth,
  route(async (req, res) => {
    if (req.body?.shared !== true) throw new UpstreamError('A podcast is published only when it is explicitly shared.', 400);
    const question = text(req.body?.question, 800, 'question');
    const lines = Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 24) : [];
    const participants = Array.isArray(req.body?.participants) ? req.body.participants.slice(0, 12) : [];
    const reportHtml = typeof req.body?.reportHtml === 'string' ? req.body.reportHtml.slice(0, 400_000) : '';
    if (!lines.length || !reportHtml) throw new UpstreamError('A shared episode needs its script and full report.', 400);
    const episode = publishCommunityPodcast({
      id: text(req.body?.id, 80, 'id'),
      question,
      language: toLang(req.body?.language ?? req.body?.lang),
      participants: participants.map((item: { id?: string; role?: string; team?: string }) => ({
        id: String(item?.id ?? '').slice(0, 80),
        role: String(item?.role ?? '').slice(0, 120),
        team: String(item?.team ?? '').slice(0, 40),
      })),
      lines: lines.map((line: { speaker?: string; role?: string; text?: string }) => ({
        speaker: String(line?.speaker ?? '').slice(0, 120),
        role: String(line?.role ?? '').slice(0, 120),
        text: String(line?.text ?? '').slice(0, 4000),
      })),
      reportHtml,
      createdAt: new Date().toISOString(),
    });
    res.status(201).json(episode);
  }),
);

const wallLimiter = rateLimiter(Number(process.env.WALL_POSTS_PER_15_MIN ?? 120));

app.get(
  '/api/auth/session',
  route(async (req, res) => {
    const user = getRequestSeeker(req);
    if (!user) {
      res.json({ authenticated: false, user: null, token: null, googleAuth: getGoogleAuthConfig() });
      return;
    }
    // Re-issue with the same session id so logout invalidates prior re-issues too.
    const token = reissueSeekerTokenForRequest(req, user);
    setSeekerCookie(res, token);
    res.json({ authenticated: true, user, token, googleAuth: getGoogleAuthConfig() });
  }),
);

app.get(
  '/api/auth/me',
  route(async (req, res) => {
    const user = getRequestSeeker(req);
    if (!user) {
      res.json({ authenticated: false, user: null, isPlatformAuditor: false, isSiteOwner: false });
      return;
    }
    res.json({
      authenticated: true,
      user,
      isPlatformAuditor: isPlatformAuditor(user),
      isSiteOwner: isSiteOwner(user),
    });
  }),
);

/** Personal Saved Archive — full hydration (dossier + bayan/podcast masters). */
app.get(
  '/api/archive',
  requireSeekerAuth,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req)!;
    res.json({ items: listArchiveSessionsForUser(seeker.id) });
  }),
);

app.post(
  '/api/archive',
  requireSeekerAuth,
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req)!;
    const body = req.body ?? {};
    try {
      const session = upsertArchiveSession({
        id: typeof body.id === 'string' ? body.id : undefined,
        question: typeof body.question === 'string' ? body.question : undefined,
        language: body.language ?? body.lang,
        researchScope: typeof body.researchScope === 'string' ? body.researchScope : undefined,
        userId: seeker.id,
        userEmail: seeker.email,
        createdAt: typeof body.createdAt === 'string' ? body.createdAt : undefined,
        dossier: body.dossier && typeof body.dossier === 'object' ? body.dossier : undefined,
        bayanPayload: body.bayanPayload,
        podcastPayload: body.podcastPayload,
        status: body.status,
      });
      res.status(201).json(session);
    } catch (err) {
      const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status?: number }).status) : 0;
      if (status >= 400 && status < 600) {
        throw new UpstreamError(err instanceof Error ? err.message : 'Archive save failed.', status);
      }
      throw err;
    }
  }),
);

app.get(
  '/api/archive/:id',
  requireSeekerAuth,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req)!;
    const rawId = String(req.params.id);
    // Prefer the caller's owner-scoped / owned-legacy session before any bare-id
    // file — bare dossier ids may still point at another account's leftover or
    // a stale pre-scope save that lacks the latest masters.
    let session = resolveArchiveSessionForUser(seeker.id, rawId);
    if (!session) {
      const exact = getArchiveSession(rawId);
      if (exact && isPlatformAuditor(seeker)) {
        session = exact;
      } else if (exact && exact.userId !== seeker.id) {
        throw new UpstreamError('Archive session belongs to another account.', 403);
      } else {
        session = exact;
      }
    }
    if (!session) throw new UpstreamError('Archive session not found.', 404);
    if (session.userId !== seeker.id && !isPlatformAuditor(seeker)) {
      throw new UpstreamError('Archive session belongs to another account.', 403);
    }
    res.json(session);
  }),
);

app.post(
  '/api/archive/:id',
  requireSeekerAuth,
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req)!;
    const body = req.body ?? {};
    try {
      const session = upsertArchiveSession({
        id: String(req.params.id),
        question: typeof body.question === 'string' ? body.question : undefined,
        language: body.language ?? body.lang,
        researchScope: typeof body.researchScope === 'string' ? body.researchScope : undefined,
        userId: seeker.id,
        userEmail: seeker.email,
        createdAt: typeof body.createdAt === 'string' ? body.createdAt : undefined,
        dossier: body.dossier && typeof body.dossier === 'object' ? body.dossier : undefined,
        bayanPayload: body.bayanPayload,
        podcastPayload: body.podcastPayload,
        status: body.status,
      });
      res.json(session);
    } catch (err) {
      const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status?: number }).status) : 0;
      if (status >= 400 && status < 600) {
        throw new UpstreamError(err instanceof Error ? err.message : 'Archive save failed.', status);
      }
      throw err;
    }
  }),
);

app.get(
  '/api/archive/:id/audio/:kind',
  requireSeekerAuth,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req)!;
    const id = String(req.params.id);
    const kindRaw = String(req.params.kind || '').toLowerCase();
    const kind = kindRaw === 'bayan' || kindRaw === 'podcast' ? kindRaw : null;
    if (!kind) throw new UpstreamError('Unknown archive audio kind.', 404);
    const session = getArchiveSession(id);
    if (!session) throw new UpstreamError('Archive session not found.', 404);
    if (session.userId !== seeker.id && !isPlatformAuditor(seeker)) {
      throw new UpstreamError('Archive session belongs to another account.', 403);
    }
    const audio = readArchiveAudioBase64(id, kind);
    if (!audio) throw new UpstreamError('Archive audio not found.', 404);
    res.json(audio);
  }),
);

/** Platform Audit — all users' research sessions (email allowlist only). */
app.get(
  '/api/admin/all-researches',
  requirePlatformAuditor,
  route(async (req, res) => {
    const page = listPlatformAuditSessions({
      language: typeof req.query.language === 'string' ? req.query.language : undefined,
      email: typeof req.query.email === 'string' ? req.query.email : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      offset: req.query.offset ? Number(req.query.offset) : undefined,
    });
    res.json({
      researches: page.items,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
    });
  }),
);

app.get(
  '/api/admin/researches/:id',
  requirePlatformAuditor,
  route(async (req, res) => {
    const session = getArchiveSession(String(req.params.id));
    if (!session) throw new UpstreamError('Research session not found.', 404);
    res.json(session);
  }),
);

app.get(
  '/api/auth/google/config',
  route(async (req, res) => {
    const probe = await probeGoogleRedirectUriAccepted(req);
    res.json({
      ...getGoogleAuthConfig(),
      redirectUriAccepted: probe.accepted,
      expectedOrigin: `${req.protocol}://${req.get('host') || 'dragon-dawwa-production.up.railway.app'}`,
      expectedRedirectUri: probe.redirectUri,
      googleConsoleCredentialsUrl:
        'https://console.cloud.google.com/apis/credentials?project=ummahconnect-staging-261017',
    });
  }),
);

app.get(
  '/api/auth/google/start',
  wallLimiter,
  route(async (req, res) => {
    const started = buildGoogleOAuthStart(req, req.query.returnTo, req.query.callbackPath);
    if (req.query.probe === '1') {
      const probe = await probeGoogleRedirectUriAccepted(req, req.query.callbackPath);
      if (!probe.accepted) {
        const returnTo = typeof req.query.returnTo === 'string' && req.query.returnTo.startsWith('#/')
          ? req.query.returnTo
          : '#/hub';
        res.redirect(
          302,
          `/?auth_error=origin_or_redirect_not_registered&expected_redirect=${encodeURIComponent(probe.redirectUri)}${returnTo}`,
        );
        return;
      }
    }
    setGoogleOAuthNonceCookie(res, started.nonce);
    res.redirect(302, started.url);
  }),
);

const handleGoogleOAuthCallback = route(async (req, res) => {
  const oauthError = typeof req.query.error === 'string' ? req.query.error.trim() : '';
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
  if (oauthError || !code || !state) {
    clearGoogleOAuthNonceCookie(res);
    clearSeekerCookie(res);
    const reason = encodeURIComponent(oauthError || 'missing_code');
    res.redirect(302, `/?auth_error=${reason}#/quran/wall`);
    return;
  }
  const cookieNonce = readGoogleOAuthNonceCookie(req);
  try {
    const { token, returnTo } = await exchangeGoogleOAuthCode({ code, state, cookieNonce });
    clearGoogleOAuthNonceCookie(res);
    setSeekerCookie(res, token);
    const hash = returnTo.startsWith('#') ? returnTo : `#${returnTo}`;
    res.redirect(302, `/?dd_seeker_handoff=${encodeURIComponent(token)}${hash}`);
  } catch (err) {
    clearGoogleOAuthNonceCookie(res);
    clearSeekerCookie(res);
    throw err;
  }
});

for (const callbackAlias of GOOGLE_CALLBACK_ALIASES) {
  app.get(callbackAlias, wallLimiter, handleGoogleOAuthCallback);
}

app.post(
  '/api/auth/google/credential',
  wallLimiter,
  route(async (req, res) => {
    const { token, user } = await authenticateGoogleCredential({
      credential: req.body?.credential,
      accessToken: req.body?.accessToken ?? req.body?.access_token,
    });
    setSeekerCookie(res, token);
    res.status(200).json({ ok: true, token, user });
  }),
);

app.post(
  '/api/auth/google/access-token',
  wallLimiter,
  route(async (req, res) => {
    const { token, user } = await authenticateGoogleCredential({
      accessToken: req.body?.accessToken ?? req.body?.access_token,
      credential: req.body?.credential,
    });
    setSeekerCookie(res, token);
    res.status(200).json({ ok: true, token, user });
  }),
);

app.post(
  '/api/auth/register',
  wallLimiter,
  route(async (req, res) => {
    const { token, user } = registerSeekerAccount(req.body ?? {});
    setSeekerCookie(res, token);
    res.status(201).json({ token, user });
  }),
);

app.post(
  '/api/auth/login',
  wallLimiter,
  route(async (req, res) => {
    const { token, user } = loginSeekerAccount(req.body ?? {});
    setSeekerCookie(res, token);
    res.status(200).json({ token, user });
  }),
);

app.patch(
  '/api/auth/profile',
  wallLimiter,
  route(async (req, res) => {
    const current = getRequestSeeker(req);
    if (!current) throw new UpstreamError('Sign in to update your Seeker profile.', 401);
    const { token, user } = updateSeekerAccountProfile(current, req.body ?? {});
    setSeekerCookie(res, token);
    res.status(200).json({ token, user });
  }),
);

app.post(
  '/api/auth/profile',
  wallLimiter,
  route(async (req, res) => {
    const current = getRequestSeeker(req);
    if (!current) throw new UpstreamError('Sign in to update your Seeker profile.', 401);
    const { token, user } = updateSeekerAccountProfile(current, req.body ?? {});
    setSeekerCookie(res, token);
    res.status(200).json({ token, user });
  }),
);

app.post(
  '/api/auth/logout',
  route(async (req, res) => {
    revokeSeekerSessionFromRequest(req);
    clearSeekerCookie(res);
    res.status(200).json({ ok: true });
  }),
);

app.get(
  '/api/profiles/:id',
  route(async (req, res) => {
    const idOrHandle = String(req.params.id ?? '');
    if (idOrHandle === 'me') {
      const current = getRequestSeeker(req);
      if (!current) throw new UpstreamError('Sign in to view your profile.', 401);
      const result = getServerUserProfile(current.id) ?? { profile: current, posts: [] };
      res.json(result);
      return;
    }
    const result = getServerUserProfile(idOrHandle);
    if (!result) throw new UpstreamError('Seeker profile not found.', 404);
    res.json(result);
  }),
);

app.put(
  '/api/profiles/me',
  wallLimiter,
  route(async (req, res) => {
    const current = getRequestSeeker(req);
    if (!current) throw new UpstreamError('Sign in to update your Seeker profile.', 401);
    const { token, user } = updateSeekerAccountProfile(current, req.body ?? {});
    setSeekerCookie(res, token);
    res.status(200).json({ token, user });
  }),
);

app.get(
  '/api/podcasts',
  route(async (req, res) => {
    const ownerId = getRequestSeeker(req)?.id;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      episodes: [...(ownerId ? listSavedEpisodes(ownerId) : []), ...listCommunityPodcasts()],
    });
  }),
);

app.get('/api/wall/posts', route(async (req, res) => {
  const posts = listServerWallPosts();
  const seeker = getRequestSeeker(req);
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ posts, viewerReactions: seeker ? viewerWallReactions(posts, seeker) : {} });
}));

app.post(
  '/api/wall/posts',
  requireSeekerAuth,
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req);
    const post = createServerWallPost(req.body ?? {}, seeker);
    res.status(201).json(post);
  }),
);

app.patch(
  '/api/wall/posts/:id',
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req);
    const reflection = typeof req.body?.reflection === 'string' ? req.body.reflection : '';
    const post = updateServerWallPost(String(req.params.id), reflection, seeker, req.body?.theme);
    res.status(200).json(post);
  }),
);

app.post(
  '/api/wall/posts/:id/react',
  wallLimiter,
  route(async (req, res) => {
    const reactionId = typeof req.body?.reactionId === 'string' ? req.body.reactionId : 'amin';
    const selection = typeof req.body?.active === 'boolean'
      ? { active: req.body.active, seeker: getRequestSeeker(req) }
      : undefined;
    res.status(200).json(reactToServerWallPost(String(req.params.id), reactionId, selection));
  }),
);

app.post(
  '/api/wall/posts/:id/ameen',
  wallLimiter,
  route(async (req, res) => {
    res.status(200).json(reactToServerWallPost(String(req.params.id), 'amin'));
  }),
);

app.post(
  '/api/wall/posts/:id/replies',
  requireSeekerAuth,
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req);
    const replyText = typeof req.body?.text === 'string' ? req.body.text : '';
    const reply = addReplyToServerWallPost(String(req.params.id), replyText, seeker);
    res.status(201).json(reply);
  }),
);

app.delete(
  '/api/wall/posts/:id',
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req);
    const result = deleteServerWallPost(String(req.params.id), seeker);
    res.status(200).json(result);
  }),
);

app.get('/api/admin/wall/posts', requireSiteOwner, route(async (req, res) => {
  res.json({ posts: listServerWallPosts(getRequestSeeker(req)) });
}));

app.patch(
  '/api/admin/wall/posts/:id',
  requireSiteOwner,
  wallLimiter,
  route(async (req, res) => {
    const post = moderateServerWallPost(String(req.params.id), req.body ?? {});
    res.status(200).json(post);
  }),
);

app.get(
  '/api/admin/settings',
  route(async (_req, res) => {
    res.json(getServerAdminSettings());
  }),
);

app.put(
  '/api/admin/settings',
  requireSiteOwner,
  wallLimiter,
  route(async (req, res) => {
    res.json(updateServerAdminSettings(req.body ?? {}));
  }),
);

app.get(
  '/api/admin/questions',
  requireSiteOwner,
  route(async (_req, res) => {
    res.json({ questions: listServerQuestions() });
  }),
);

app.post(
  '/api/questions',
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req);
    const q = createServerQuestion(req.body ?? {}, seeker);
    res.status(201).json(q);
  }),
);

app.patch(
  '/api/admin/questions/:id',
  requireSiteOwner,
  wallLimiter,
  route(async (req, res) => {
    const seeker = getRequestSeeker(req);
    const updated = answerServerQuestion(String(req.params.id), req.body ?? {}, seeker);
    res.status(200).json(updated);
  }),
);

app.get(
  '/api/research/jobs/:id',
  route(async (req, res) => {
    const job = getSharedResearchJob(String(req.params.id));
    if (!job) throw new UpstreamError('Unknown research job', 404);
    res.json(job);
  }),
);

/** SSE heartbeat stream for shared research jobs (Fiqh desk poll on mobile LTE). */
app.get(
  '/api/research/jobs/:id/stream',
  requireSeekerAuth,
  (req, res, next) => {
    void (async () => {
      try {
        const id = String(req.params.id ?? '').trim();
        if (!id) throw new UpstreamError('Unknown research job', 404);
        const first = getSharedResearchJob(id);
        if (!first) throw new UpstreamError('Unknown research job', 404);

        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') res.flushHeaders();

        let closed = false;
        let tick: ReturnType<typeof setInterval> | undefined;
        let heartbeat: ReturnType<typeof setInterval> | undefined;
        const stopStream = () => {
          if (closed) return;
          closed = true;
          if (tick) clearInterval(tick);
          if (heartbeat) clearInterval(heartbeat);
          if (!res.writableEnded) {
            try { res.end(); } catch { /* socket already gone */ }
          }
        };
        const writeEvent = (event: string, data: unknown) => {
          if (closed || res.writableEnded) return;
          try {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          } catch {
            stopStream();
          }
        };

        writeEvent('status', first);
        let lastStatus = first.job.status;
        let lastFinished = first.job.finishedAt;

        heartbeat = setInterval(() => {
          if (closed || res.writableEnded) return;
          try {
            res.write(`: heartbeat ${Date.now()}\n\n`);
            writeEvent('heartbeat', { t: Date.now(), jobId: id });
          } catch {
            stopStream();
          }
        }, 12_000);

        tick = setInterval(() => {
          if (closed || res.writableEnded) return;
          const current = getSharedResearchJob(id);
          if (!current) {
            writeEvent('error', { error: 'Unknown research job' });
            stopStream();
            return;
          }
          if (current.job.status !== lastStatus || current.job.finishedAt !== lastFinished) {
            lastStatus = current.job.status;
            lastFinished = current.job.finishedAt;
            writeEvent('status', current);
          }
          if (current.job.status !== 'running' && current.job.status !== 'queued') {
            writeEvent('done', current);
            stopStream();
          }
        }, 1_500);

        req.on('close', stopStream);
        res.on('close', stopStream);
      } catch (err) {
        next(err);
      }
    })();
  },
);

app.post(
  '/api/research/jobs/:id/cancel',
  route(async (req, res) => {
    const job = cancelSharedResearchJob(String(req.params.id));
    if (!job) throw new UpstreamError('Unknown research job', 404);
    res.json(job);
  }),
);

app.get(
  '/api/knowledge/:path',
  route(async (req, res) =>
    res.json(
      await loadKnowledgeShelf(
        String(req.params.path),
        toLang(req.query.lang),
        pageNumber(req.query.page),
        typeof req.query.category === 'string' ? req.query.category : undefined,
      ),
    ),
  ),
);

app.get('/api/studio/pilot', route(async (req, res) => res.json(await loadPilotEpisode(toLang(req.query.lang)))));

app.post(
  '/api/studio/pilot/ask',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const question = text(req.body?.question, 500, 'question');
    const chapter = typeof req.body?.chapterId === 'string' ? req.body.chapterId : '';
    res.json(await askPilot(question, toLang(req.body?.lang), chapter));
  }),
);

app.get(
  '/api/library/item',
  route(async (req, res) => res.json(await loadLibraryItem(String(req.query.id ?? ''), toLang(req.query.lang), String(req.query.topic ?? '')))),
);

app.get(
  '/api/prayer',
  route(async (req, res) =>
    res.json(
      await getPrayerTimes(
        Number(req.query.lat),
        Number(req.query.lng),
        Number(req.query.method),
        Number(req.query.school),
        typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined,
        Number(req.query.latAdj),
      ),
    ),
  ),
);

app.get(
  '/api/hijri-month',
  route(async (req, res) => res.json(await getHijriMonth(Number(req.query.year), Number(req.query.month)))),
);

app.post(
  '/api/spiritual/zakah-draft',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    requireAi();
    const description = text(req.body?.description, 1000, 'description');
    res.json(await suggestZakahFields(description, generateJson));
  }),
);

app.post(
  '/api/ask',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const question = text(req.body?.question, 500, 'question');
    res.json(await ask(question, toLang(req.body?.lang), fetchers));
  }),
);

app.post('/api/podcast/generate', requireSeekerAuth, aiLimiter, (req, res, next) => {
  podcastScriptRoute(req, res, next);
});

app.post('/api/podcasts/generate', requireSeekerAuth, aiLimiter, (req, res, next) => {
  podcastScriptRoute(req, res, next);
});

app.post(
  '/api/podcast/script',
  requireSeekerAuth,
  aiLimiter,
  (req, res, next) => {
    podcastScriptRoute(req, res, next);
  },
);

const podcastScriptRoute = route(async (req, res) => {
  const hostName = sanitizePodcastHostName(req.body?.hostName);
  const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId.slice(0, 80) : '';
  if (jobId) {
    const script = scriptFromResearchJob(jobId, hostName);
    if (!script) throw new UpstreamError('That research job has no spoken script yet.', 422);
    res.json({ hostName, script });
    return;
  }
  const topic = text(req.body?.topic, 300, 'topic');
  const lang = toLang(req.body?.lang);
  const minutes = Math.min(Math.max(Number(req.body?.minutes) || 2, 1), 5);
    const refs = Array.isArray(req.body?.refs)
      ? dedupeRefs((req.body.refs as unknown[]).flatMap(r => parseRefs(String(r))), refKey, 8)
      : [];
    const hadithRefs: HadithRef[] = Array.isArray(req.body?.hadith)
      ? (req.body.hadith as HadithRef[]).slice(0, 4).map(h => ({ collection: String(h.collection), number: Number(h.number) }))
      : [];
    const explicit =
      refs.length || hadithRefs.length
        ? [
            ...verseEvidence(await getVerses(refs, lang)),
            ...hadithEvidence(
              (await Promise.all(hadithRefs.map(h => getHadith(h.collection, h.number, lang).catch(() => null)))).filter(
                h => h !== null,
              ),
            ),
          ]
        : [];
    const dossier = explicit.length ? null : await researchTopic({ topic, questions: [topic], lang });
    const evidence = explicit.length ? explicit : dossierEvidence(dossier!);
    if (!evidence.length) {
      throw new UpstreamError(dossier?.unanswered[0] ?? 'No sources could be retrieved for this topic.', 422);
    }
    const synthesisContext =
      typeof req.body?.synthesisContext === 'string' && req.body.synthesisContext.trim()
        ? req.body.synthesisContext.trim()
        : dossier
          ? [
              ...dossier.references.map(ref => `${ref.locator}: ${ref.passage}`),
              ...dossier.disagreements,
            ].join('\n\n')
          : null;
    const script = geminiConfigured()
      ? await writePodcast(topic, lang, minutes, evidence, generateJson, hostName, synthesisContext)
      : quoteFromEvidence(topic, lang, evidence, hostName);
    res.json({ ...attachVerification(script, verifyScript(script.lines, evidence), dossier?.unanswered ?? []), hostName });
});

app.post(
  '/api/voice/narrate',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const body = text(req.body?.text, 3000, 'text');
    const style = typeof req.body?.style === 'string' ? req.body.style : '';
    res.json(await narrate(body, req.body?.voice, style, toLang(req.body?.lang)));
  }),
);

app.post(
  '/api/voice/dialogue',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const lines: PodcastLine[] = Array.isArray(req.body?.lines)
      ? (req.body.lines as PodcastLine[]).slice(0, 60).map(l => ({
          speaker: l.speaker === 'Guest'
            || l.speaker === "Dr. Layla (Qur'an Specialist)"
            || l.speaker === 'Dr. Zainab (Hadith & Fiqh)'
            || l.speaker === 'Shaykh Farhan (Contemporary Fatwa & Field Research)'
            ? l.speaker
            : 'Host',
          text: String(l.text ?? '').trim(),
          citations: [],
        }))
      : [];
    const total = lines.reduce((n, l) => n + l.text.length, 0);
    if (!lines.length || total > 6000) throw new UpstreamError('Provide 1-60 lines totalling at most 6000 characters', 400);
    res.json(await narrateDialogue(lines, req.body?.hostVoice, req.body?.guestVoice));
  }),
);

function withRequestedHost(replay: ResearchJobResponse, hostName: string | null): ResearchJobResponse {
  if (!hostName?.trim()) return replay;
  return { ...replay, job: { ...replay.job, hostName: sanitizePodcastHostName(hostName) } };
}

function scriptFromResearchJob(jobId: string, hostName: string) {
  const stored = getSharedResearchJob(jobId);
  if (!stored?.dossier || stored.job.status !== 'done') return null;
  if (stored.job.parallel?.status === 'running' && stored.dossier.passages.length === 0) return null;
  const model = buildReportModel(stored.job, stored.dossier);
  const parallelFirst = [
    ...stored.dossier.passages.filter(p => p.source.provider === 'Parallel'),
    ...stored.dossier.passages.filter(p => p.source.provider !== 'Parallel'),
  ];
  return roundtableFromResearch({
    question: stored.job.question,
    language: stored.job.language,
    agents: stored.job.agents,
    answer: model.answer,
    passages: parallelFirst.map(passage => ({
      locator: passage.locator,
      text: passage.text,
      context: passage.context,
      provider: passage.source.provider,
      role: passage.role,
    })),
    disagreements: stored.dossier.disagreements,
    insufficientEvidence: stored.dossier.answer?.insufficientEvidence === true,
    unresolved: (stored.job.materialParts ?? []).filter(part => part.status === 'unresolved').map(part => part.note),
    status: stored.job.status,
    investigation: stored.job.investigation,
    hostName,
  });
}

function sendCompletedResearch(res: Response, replay: ResearchJobResponse, extra: Record<string, unknown>) {
  res.status(200).json({
    ...extra,
    id: replay.job.id,
    status: 'done',
    contractVersion: '1.0.0',
    job: replay.job,
    dossier: replay.dossier,
  });
}

function requireAi() {
  if (!geminiConfigured()) throw new UpstreamError('AI features are not configured on this server (GEMINI_API_KEY missing).', 503);
}

function engineFailure(err: unknown, fallback: string): UpstreamError {
  if (err instanceof UpstreamError) return err;
  console.error(err);
  const message = err instanceof Error ? err.message : '';
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(message)) return new UpstreamError('Gemini is temporarily unavailable. Please retry.', 503);
  return new UpstreamError(fallback, 502);
}

app.post(
  '/api/research/followup',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const dossierId = text(req.body?.dossierId, 160, 'dossierId');
    const originalQuestion = typeof req.body?.originalQuestion === 'string' ? req.body.originalQuestion.slice(0, 4000) : '';
    const previousSynthesis = typeof req.body?.previousSynthesis === 'string' ? req.body.previousSynthesis.slice(0, 12000) : '';
    const userCounterArgument = text(req.body?.userCounterArgument, 1200, 'userCounterArgument');
    const language = toLang(req.body?.language);
    const openedSources = Array.isArray(req.body?.openedSources)
      ? (req.body.openedSources as unknown[]).slice(0, 12).map(item => {
          const row = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          return {
            id: typeof row.id === 'string' ? row.id.slice(0, 80) : undefined,
            label: typeof row.label === 'string' ? row.label.slice(0, 200) : 'Opened source',
            text: typeof row.text === 'string' ? row.text.slice(0, 2000) : undefined,
            url: typeof row.url === 'string' ? row.url.slice(0, 500) : undefined,
          };
        })
      : [];
    res.json(
      await runResearchFollowUp({
        dossierId,
        originalQuestion,
        previousSynthesis,
        openedSources,
        userCounterArgument,
        language,
      }),
    );
  }),
);

app.get(
  '/api/research/followup/:dossierId',
  route(async (req, res) => {
    const dossierId = String(req.params.dossierId ?? '').slice(0, 160);
    const thread = getResearchFollowUpThread(dossierId);
    if (!thread) {
      res.status(404).json({ error: 'No follow-up thread for this dossier yet.' });
      return;
    }
    res.json(thread);
  }),
);

app.post(
  '/api/analyze',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const hadith = text(req.body?.hadith_input, 4000, 'hadith_input');
    const isnad = typeof req.body?.isnad_input === 'string' ? req.body.isnad_input.slice(0, 2000) : '';
    const language = toLang(req.body?.preferred_language);
    const category = typeof req.body?.category === 'string' ? req.body.category.slice(0, 160) : '';
    const domain = category ? resolveDomainConfig(category) : null;
    if (category && !domain) throw new UpstreamError('This category has no research agents configured.', 400);
    if (domain?.controller === 'parallel') {
      const replay = await replayCategoryAnalysis(hadith, language, domain.label);
      if (replay) {
        res.status(200).json(replay);
        return;
      }
    } else {
      const replay = await replayHadithAnalysis(hadith, language);
      if (replay) {
        res.status(200).json(replay);
        return;
      }
    }
    const id = startResearchJob(
      () => executeDragonDawwaAnalysis(hadith, isnad, language, undefined, category || undefined),
      err => engineFailure(err, 'The hadith research engine could not complete this request. Please retry.').message,
    );
    res.status(202).json({ id, status: 'running' });
  }),
);

app.get(
  '/api/analyze/:id',
  route(async (req, res) => {
    const job = getResearchJob(String(req.params.id));
    if (!job) throw new UpstreamError('Research job not found. Please run it again.', 404);
    res.set('Cache-Control', 'no-store');
    if (job.status === 'done') return res.json({ id: job.id, status: 'done', analysis: job.result });
    if (job.status === 'error') return res.json({ id: job.id, status: 'error', error: job.error });
    res.json({ id: job.id, status: 'running' });
  }),
);

app.get(
  '/api/tts/hadith/status',
  route(async (_req, res) => {
    res.json(getHadithTtsStatus());
  }),
);

const hadithTtsHandler = route(async (req, res) => {
  const body = text(req.body?.text, 3000, 'text');
  const voiceProfile =
    typeof req.body?.voiceProfile === 'string'
      ? req.body.voiceProfile.slice(0, 40)
      : typeof req.body?.voice === 'string'
        ? req.body.voice.slice(0, 40)
        : 'tariq';
  const lang = req.body?.lang ?? 'en';
  const speed = req.body?.speed ?? 1;
  const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.slice(0, 40) : undefined;
  const speaker = typeof req.body?.speaker === 'string' ? req.body.speaker.slice(0, 80) : undefined;
  const voiceName =
    typeof req.body?.voiceName === 'string' ? req.body.voiceName.slice(0, 40) : undefined;
  const voiceId =
    typeof req.body?.voiceId === 'string' ? req.body.voiceId.trim().slice(0, 64) : undefined;
  const withTimestamps = req.body?.withTimestamps === true;
  const sameNarratorArabic = req.body?.sameNarratorArabic === true;
  const studioArabicMode: unknown = req.body?.studioArabicMode;
  if (studioArabicMode !== undefined && !isStudioArabicMode(studioArabicMode)) {
    throw new UpstreamError('Invalid Arabic narration mode.', 400);
  }
  const result = await synthesizeHadithVoice({
    text: body,
    lang,
    voiceProfile,
    speed,
    modelId,
    speaker,
    voiceName,
    voiceId,
    sameNarratorArabic,
    studioArabicMode,
    requirePodcastSeatVoice: req.body?.requirePodcastSeatVoice === true,
    wallHadithArabic: req.body?.wallHadithArabic === true,
    requireNarration: req.body?.requireNarration === true,
    withTimestamps,
  });
  res.json(result);
});

app.post('/api/tts/hadith', ttsLimiter, hadithTtsHandler);
app.post('/api/tts/elevenlabs', ttsLimiter, hadithTtsHandler);

app.post(
  '/api/tts',
  requireSeekerAuth,
  ttsLimiter,
  route(async (req, res) => {
    const body = text(req.body?.text, 3000, 'text');
    const speaker = typeof req.body?.speaker === 'string' ? req.body.speaker.slice(0, 80) : 'Host';
    const voice = typeof req.body?.voiceName === 'string' ? req.body.voiceName.slice(0, 40) : undefined;
    const lang = toLang(req.body?.lang);
    requireAi();
    try {
      res.json(await synthesizeRoundtableVoice(body, speaker, voice, lang));
    } catch (err) {
      throw engineFailure(err, 'Gemini neural voice failed. The robotic system voice is not used. Please retry.');
    }
  }),
);

function base64Field(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new UpstreamError(`${field} is required`, 400);
  return value;
}

const MEDIA_TYPE = /^(image\/[a-z0-9.+-]+|application\/pdf|text\/plain|audio\/[a-z0-9.+-]+)$/i;

function mediaType(value: unknown, fallback: string): string {
  const type = typeof value === 'string' && value ? value.split(';')[0].trim() : fallback;
  if (!MEDIA_TYPE.test(type)) throw new UpstreamError('Unsupported file type', 415);
  return type;
}

app.post(
  '/api/extract-hadith-media',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const file = base64Field(req.body?.file_base64, 'file_base64');
    const type = mediaType(req.body?.mime_type, 'image/jpeg');
    const notes = typeof req.body?.user_notes === 'string' ? req.body.user_notes.slice(0, 1000) : undefined;
    requireAi();
    try {
      res.json(await extractHadithFromMedia(file, type, notes));
    } catch (err) {
      throw engineFailure(err, 'The media service could not read this file.');
    }
  }),
);

app.post(
  '/api/transcribe-audio',
  requireSeekerAuth,
  aiLimiter,
  route(async (req, res) => {
    const audio = base64Field(req.body?.audio_base64, 'audio_base64');
    const type = mediaType(req.body?.mime_type, 'audio/webm');
    requireAi();
    try {
      res.json(await transcribeAudioWithGemini(audio, type));
    } catch (err) {
      throw engineFailure(err, 'Speech transcription failed. Please retry.');
    }
  }),
);

const dataDir = persistRoot();
const editorAccounts = parseEditorAccounts(process.env.EDITORIAL_USERS);
app.use(
  spiritualRouter({
    store: new EditorialStore(path.join(dataDir, 'editorial.json')),
    accounts: editorAccounts,
    fetchers,
    model: generateJson,
    aiConfigured: geminiConfigured,
    aiLimiter,
    reportLimiter: rateLimiter(Number(process.env.REPORTS_PER_15_MIN ?? 10), 'Too many reports. Please wait a few minutes and try again.'),
  }),
);
app.use(
  studioRouter({
    accounts: editorAccounts,
    aiLimiter,
  }),
);

const reviewStore = new HumanReviewStore(path.join(dataDir, 'human-reviews.json'));
app.use(humanReviewRouter({ accounts: editorAccounts, reviews: reviewStore }));
app.use(
  comparativeResearchRouter({
    requireAuth: requireSeekerAuth,
    dailyLimiter: researchDailyLimiter,
    fixtureModeDefault: process.env.NODE_TEST_CONTEXT === '1',
  }),
);
if (process.env.REVIEW_DEMO === '1') {
  app.post('/api/review-demo/seed', (req, res) => {
    const id = typeof req.body?.id === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(req.body.id) ? req.body.id : randomUUID();
    if (!req.body?.analysis || typeof req.body.analysis !== 'object') {
      res.status(400).json({ error: 'analysis is required' });
      return;
    }
    seedResearchJob(id, req.body.analysis);
    res.status(201).json({ id, status: 'done' });
  });
}

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const parserStatus = (err as { status?: unknown; expose?: unknown }).expose === true ? Number((err as { status?: unknown }).status) : 0;
  const status = err instanceof UpstreamError ? err.status : parserStatus || 500;
  if (status >= 500) console.error(err);
  const message =
    err instanceof UpstreamError ? err.message : status === 413 ? 'Upload is too large' : parserStatus ? 'Invalid request body' : 'Unexpected server error';
  res.status(status).json({ error: message });
});

const httpServer = http.createServer(app);

if (isProduction) {
  const dist = path.resolve(import.meta.dirname, 'dist');
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: { middlewareMode: true, ...viteDevServerOptions(PORT, httpServer) },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(
    `DRAGON DAWWA running on ${publicAppUrl(PORT)} (${isProduction ? 'production' : 'development'}); Gemini neural TTS ${geminiConfigured() ? 'on' : 'off'}; Claude synthesis ${anthropicConfigured() ? 'on' : 'off'}`,
  );
  // Platform Audit: inventory volume + materialize history/saved dossiers into archive index.
  try {
    logPlatformAuditStoreInventory();
    const backfill = backfillPlatformAuditFromLocalCaches();
    console.info('[platform-audit-index] boot-backfill', backfill);
  } catch (err) {
    console.error('[platform-audit-index] boot failed', err instanceof Error ? err.message : err);
  }
});
