/**
 * Orchestrate Agent 07 Meditative Bayan: single-narrator script → parallel TTS → master mix.
 * Zero-stall continuous MP3: normalize → Arabic ar-XA clips → vernacular → ffmpeg (−16 LUFS).
 */

import {
  coalesceSpeechPartsForSynthesis,
  parseBayanDualVoiceScript,
  type BayanScriptSegment,
} from '../../shared/research/bayanAudio.ts';
import type { IslamicBayanDiscourse } from '../../shared/sevenAgentTypes.ts';
import type { Lang } from '../../shared/sources.ts';
import { chunkSpeechForTts } from '../research/comparative/routes.ts';
import { synthesizeArabicVerseClip } from './arabicVerseTts.ts';
import {
  mixMeditativeBayanEpisode,
  type BayanMixReport,
} from './bayanMeditativeMix.ts';
import {
  bayanOfflineTtsAllowed,
  bayanTtsRouteSummary,
  synthesizeBayanVoice,
  type BayanTtsProvider,
} from './bayanVoices.ts';
import {
  ayahHintsFromPassages,
  resolveHumanAyahClip,
  type AyahHint,
} from './humanAyahAudio.ts';
import {
  directProsodyBatch,
  inferRoundtableBeat,
} from './prosodyDirector.ts';
import { mapWithConcurrency, ROUNDTABLE_TTS_CONCURRENCY } from './roundtableVoices.ts';
import {
  normalizeTextForTts,
  splitArabicAndVernacular,
} from './ttsNormalizer.ts';

export interface BayanPackageResult {
  ok: boolean;
  lang: Lang;
  segments: BayanScriptSegment[];
  voiceCast: Array<{
    segmentId: string;
    role: string;
    provider: BayanTtsProvider;
    modelId: string;
    voiceId: string;
  }>;
  route: ReturnType<typeof bayanTtsRouteSummary>;
  mix: BayanMixReport;
}

const MAX_SEGMENTS = 16;
const MAX_TOTAL_CHARS = 14_000;

interface BayanClipJob {
  segmentId: string;
  role: BayanScriptSegment['role'];
  movementId: BayanScriptSegment['movementId'];
  speakRate: number;
  text: string;
  displayText: string;
  kind: 'arabic' | 'vernacular';
}

export async function buildMeditativeBayanPackage(input: {
  lang: Lang;
  islamicBayan?: IslamicBayanDiscourse | null;
  verdictHeadline?: string;
  executiveSummary?: string;
  /** Opened Surah:Ayah hints for exact human mushaf matching. */
  ayahHints?: readonly AyahHint[] | null;
  retrievedPassages?: ReadonlyArray<{ locator?: string | null; arabic?: string | null }> | null;
  signal?: AbortSignal;
}): Promise<BayanPackageResult> {
  const lang = input.lang;
  const ayahHints = [
    ...(input.ayahHints || []),
    ...ayahHintsFromPassages(input.retrievedPassages),
  ];
  const segments = parseBayanDualVoiceScript({
    lang,
    islamicBayan: input.islamicBayan,
    verdictHeadline: input.verdictHeadline,
    executiveSummary: input.executiveSummary,
  });

  if (!segments.length) {
    return {
      ok: false,
      lang,
      segments,
      voiceCast: [],
      route: bayanTtsRouteSummary(lang),
      mix: {
        ok: false,
        engine: 'unavailable',
        mimeType: 'audio/mpeg',
        audioBase64: null,
        loudnessTargetLufs: -16,
        bedDb: -19,
        headingChimeDb: -15,
        speechTimings: [],
        cuesUsed: [],
        cueMarkers: [],
        detail: 'No speakable Bayan segments.',
      },
    };
  }

  if (segments.length > MAX_SEGMENTS) {
    throw new Error(`Bayan package supports at most ${MAX_SEGMENTS} Bayan segments.`);
  }
  const totalChars = segments.reduce((n, s) => n + s.text.length, 0);
  if (totalChars > MAX_TOTAL_CHARS) {
    throw new Error(`Bayan text must total at most ${MAX_TOTAL_CHARS} characters.`);
  }

  const jobs: BayanClipJob[] = [];
  for (const segment of segments) {
    const parts = splitArabicAndVernacular(segment.text);
    const expanded = coalesceSpeechPartsForSynthesis(
      parts.length ? parts : [{ kind: 'vernacular' as const, text: segment.text }],
    );
    let partIdx = 0;
    for (const part of expanded) {
      if (part.kind === 'arabic') {
        const segmentId =
          partIdx === 0 && expanded.length === 1
            ? segment.id
            : `${segment.id}:ar${partIdx || ''}`;
        jobs.push({
          segmentId,
          role: segment.role,
          movementId: segment.movementId,
          speakRate: 0.86,
          text: part.text,
          displayText: segment.displayText || part.text,
          kind: 'arabic',
        });
        partIdx += 1;
        continue;
      }
      const normalized = normalizeTextForTts(part.text, lang);
      const chunks = chunkSpeechForTts(normalized || part.text, 2200);
      const pieces = chunks.length ? chunks : [normalized || part.text];
      for (let i = 0; i < pieces.length; i++) {
        const text = String(pieces[i] || '').trim();
        // Skip tag-only remnants (Google would strip to empty and abort).
        if (!text || !text.replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim()) continue;
        const segmentId =
          partIdx === 0 && i === 0 && expanded.length === 1 && pieces.length === 1
            ? segment.id
            : `${segment.id}#${partIdx + 1}${pieces.length > 1 ? `.${i + 1}` : ''}`;
        jobs.push({
          segmentId,
          role: segment.role,
          movementId: segment.movementId,
          speakRate: segment.speakRate,
          text,
          displayText: segment.displayText || text,
          kind: 'vernacular',
        });
      }
      partIdx += 1;
    }
  }

  if (!jobs.length) {
    return {
      ok: false,
      lang,
      segments,
      voiceCast: [],
      route: bayanTtsRouteSummary(lang),
      mix: {
        ok: false,
        engine: 'unavailable',
        mimeType: 'audio/mpeg',
        audioBase64: null,
        loudnessTargetLufs: -16,
        bedDb: -19,
        headingChimeDb: -15,
        speechTimings: [],
        cuesUsed: [],
        cueMarkers: [],
        detail: 'No speakable Bayan clips after normalize/split.',
      },
    };
  }

  const poolAbort = new AbortController();
  const onOuterAbort = () => {
    if (!poolAbort.signal.aborted) poolAbort.abort();
  };
  input.signal?.addEventListener('abort', onOuterAbort, { once: true });
  const poolSignal =
    typeof AbortSignal.any === 'function' && input.signal
      ? AbortSignal.any([input.signal, poolAbort.signal])
      : poolAbort.signal;

  let synthResults: Array<{
    job: BayanClipJob;
    provider: BayanTtsProvider;
    modelId: string;
    voiceId: string;
    audioBase64: string;
    mimeType: string;
  }>;
  // Episode-level clears-throat budget (≤1 in first 10s) — must survive parallel jobs.
  let clearsThroatUsed = false;
  let episodeElapsedSec = 0;
  try {
    // Sequential prosody for verncular cue budget; TTS still parallelized below would
    // re-race throat injection — direct each job here in order then synth in parallel.
    const directedJobs: Array<{ job: BayanClipJob; speakText: string }> = [];
    for (const job of jobs) {
      if (job.kind === 'arabic') {
        const directed = directProsodyBatch({
          text: job.text,
          beat: 'quran_tarteel',
          lang: 'ar',
          langKind: 'arabic',
          role: 'narrator',
          googlePath: true,
          episodeElapsedSec,
          allowClearsThroat: false,
        });
        const arabicText = String(directed.text || job.text)
          .replace(/\[[^\]]*\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        directedJobs.push({ job, speakText: arabicText || job.text });
        episodeElapsedSec += Math.max(1.2, (arabicText || job.text).length / 14)
          + (directed.preset.preSilenceMs + directed.preset.postSilenceMs) / 1000;
        continue;
      }
      const beat = inferRoundtableBeat({
        speaker: job.role === 'presenter' ? 'presenter' : 'Shaykh Yusuf al-Azhari',
        text: job.text,
        isHook: job.movementId === 'opening' && episodeElapsedSec < 10,
        isClosing: job.movementId === 'naseehah',
        isEmpathy: job.movementId === 'hikmah',
      });
      const allowThroat = !clearsThroatUsed && episodeElapsedSec <= 10;
      const directed = directProsodyBatch({
        text: job.text,
        beat,
        lang,
        langKind: 'vernacular',
        role: job.role,
        episodeElapsedSec,
        allowClearsThroat: allowThroat,
      });
      if (/\[\s*clears\s+throat\s*\]/i.test(directed.text)) {
        clearsThroatUsed = true;
      }
      directedJobs.push({ job, speakText: directed.text });
      episodeElapsedSec += Math.max(
        1.5,
        directed.text.replace(/\[[^\]]*\]/g, '').length / 14,
      );
    }

    synthResults = await mapWithConcurrency(
      directedJobs,
      ROUNDTABLE_TTS_CONCURRENCY,
      async directedJob => {
        if (input.signal?.aborted || poolAbort.signal.aborted) {
          throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
        const { job, speakText } = directedJob;
        if (job.kind === 'arabic') {
          // Strip any leftover Latin delivery tags — never TTS-tag recorded verses.
          const arabicText = speakText.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
          // Prefer rights-cleared human mushaf when exact ayah matches; never for hadith/du‘ā.
          const human = await resolveHumanAyahClip({
            arabicText,
            surroundingText: `${job.displayText} ${job.text}`,
            hints: ayahHints,
            signal: poolSignal,
          });
          if (human) {
            console.info(
              `[bayan-arabic] human_reciter ${human.match.surah}:${human.match.ayah} ${human.match.reciterId}`,
            );
            return {
              job,
              provider: human.provider,
              modelId: human.modelId,
              voiceId: human.voiceId,
              audioBase64: human.audioBase64,
              mimeType: human.mimeType,
            };
          }
          const arabic = await synthesizeArabicVerseClip({
            text: arabicText,
            signal: poolSignal,
          });
          if (arabic) {
            return {
              job,
              provider: arabic.provider,
              modelId: arabic.modelId,
              voiceId: arabic.voiceId,
              audioBase64: arabic.audioBase64,
              mimeType: arabic.mimeType,
            };
          }
          // Never Arabic→narrator/seat fallback. Offline CI may use a labeled fixture.
          if (bayanOfflineTtsAllowed()) {
            const offline = await synthesizeBayanVoice({
              text: arabicText,
              role: job.role,
              lang,
              speakRate: job.speakRate,
              signal: poolSignal,
              alreadyDirected: true,
            });
            return {
              job,
              provider: 'offline-synth',
              modelId: offline.modelId,
              voiceId: offline.voiceId,
              audioBase64: offline.audioBase64,
              mimeType: offline.mimeType,
            };
          }
          throw new Error(
            'Arabic Bayan clip unavailable: no rights-cleared ayah match and ar-XA failed. Seat/narrator TTS is forbidden for Arabic.',
          );
        }
        const voice = await synthesizeBayanVoice({
          text: speakText,
          role: job.role,
          lang,
          speakRate: job.speakRate,
          signal: poolSignal,
          alreadyDirected: true,
        });
        return {
          job,
          provider: voice.provider,
          modelId: voice.modelId,
          voiceId: voice.voiceId,
          audioBase64: voice.audioBase64,
          mimeType: voice.mimeType,
        };
      },
    );
  } catch (err) {
    if (!poolAbort.signal.aborted) poolAbort.abort();
    throw err;
  } finally {
    input.signal?.removeEventListener('abort', onOuterAbort);
  }

  const clips = synthResults.map(r => ({
    segmentId: r.job.segmentId,
    role: r.job.role,
    movementId: r.job.movementId,
    audioBase64: r.audioBase64,
    mimeType: r.mimeType,
    kind: r.job.kind,
  }));
  const mixSegments: BayanScriptSegment[] = synthResults.map(r => ({
    id: r.job.segmentId,
    movementId: r.job.movementId,
    role: r.job.role,
    text: r.job.text,
    displayText: r.job.displayText,
    speakRate: r.job.speakRate,
    chapterLabel: segments.find(s => r.job.segmentId.startsWith(s.id.split('#')[0]!))?.chapterLabel
      || r.job.movementId,
  }));
  const voiceCast = synthResults.map(r => ({
    segmentId: r.job.segmentId,
    role: r.job.role,
    provider: r.provider,
    modelId: r.modelId,
    voiceId: r.voiceId,
  }));

  const mix = await mixMeditativeBayanEpisode({
    clips,
    segments: mixSegments,
    signal: input.signal,
  });

  return {
    ok: mix.ok,
    lang,
    segments,
    voiceCast,
    route: bayanTtsRouteSummary(lang),
    mix,
  };
}
