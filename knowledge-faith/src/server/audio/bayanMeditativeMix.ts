/**
 * Meditative Bayan master mix (halal goosebump):
 * bayan_intro_swell (3s) · bayan_vocal_pad_loop bed (−19 dB) · Qur’an/Hadith reverence duck
 * to −48 dB 400ms before ar-XA (+ masjid aecho + aura) · bed back 500ms after · climax +4.5 dB pad
 * in last 15% with bayan_climax_choir_swell + 2.5s fade-out · −16 LUFS soft loudnorm (#163).
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  BAYAN_HEADING_CHIME_PROMPT,
  BAYAN_MOVEMENT_CHIME_PROMPT,
  type BayanScriptSegment,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import type { StudioCueMarker } from '../../shared/research/comparative.ts';
import { persistRoot } from '../persist.ts';
import {
  buildClimaxPadVolumeExpression,
  buildHalalCueMarkers,
  buildReverenceVolumeExpression,
  containsArabicScript,
  ensureHalalStem,
  isArabicBayanSegmentId,
  type ReverenceWindow,
} from './halalSoundDesign.ts';
import {
  MIX_SAMPLE_RATE as SAMPLE_RATE,
  type MixFailCode,
  applyMasjidAecho,
  copyWavIfValid,
  ffmpegAvailable,
  runFfmpeg,
  runFfprobeDurationSeconds,
  writeSilenceWavNode,
} from './ffmpegTools.ts';
import { bayanNarrationEnvelope } from './bayanNarrationEnvelope.ts';
import { PROSODY_BEAT_PRESETS } from './prosodyDirector.ts';

export interface BayanMixClip {
  segmentId: string;
  role: BayanVoiceRole;
  movementId: string;
  audioBase64: string;
  mimeType?: string;
  /** ar-XA revelation clip — triggers reverence duck + masjid aura. */
  kind?: 'arabic' | 'vernacular';
}

export interface BayanMixTiming {
  segmentId: string;
  role: BayanVoiceRole;
  movementId: string;
  offsetSec: number;
  durationSec: number;
  /** Base64 RMS bytes at 40 ms per frame, measured before adding ambience. */
  voiceRms40ms?: string;
  kind?: 'arabic' | 'vernacular';
}

export interface BayanMixReport {
  ok: boolean;
  engine: 'ffmpeg' | 'unavailable';
  mimeType: string;
  audioBase64: string | null;
  loudnessTargetLufs: number;
  bedDb: number;
  headingChimeDb: number;
  speechTimings: BayanMixTiming[];
  cuesUsed: Array<{ id: string; type: string; engine: string; cached: boolean }>;
  /** Hook / arabic_recitation / climax / dua markers for UI visualizers. */
  cueMarkers: StudioCueMarker[];
  detail: string;
  failCode?: MixFailCode;
}

const LOUDNESS_TARGET = -16;
/** Narration bed under speech — aligned with Card B (−19 dB); +4.5 dB on climax pad. */
const BED_DB = -19;
const HEADING_CHIME_DB = -15;
const MOVEMENT_CHIME_DB = -15;
const INTRO_SEC = 3;
const HEADING_BREATH_SEC = 0.6;
const MOVEMENT_GAP_CHIME_SEC = 1.2;
const OUTRO_FADE_SEC = 2.5;
const TARTEEL_PRE_SEC = PROSODY_BEAT_PRESETS.quran_tarteel.preSilenceMs / 1000;
const TARTEEL_POST_SEC = PROSODY_BEAT_PRESETS.quran_tarteel.postSilenceMs / 1000;

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function assertMixNotCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Bayan mix cancelled by client.');
}

function tmpDir(): string {
  const dir = path.join(persistRoot(), 'audio-cache', 'bayan-mix-tmp');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function writeB64(file: string, b64: string): void {
  writeFileSync(file, Buffer.from(b64, 'base64'));
}

function cleanupWork(work: string): void {
  try {
    rmSync(work, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

async function toPcmWav(
  inputFile: string,
  outputFile: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (copyWavIfValid(inputFile, outputFile)) return true;
  if (!ffmpegAvailable()) return false;
  const attempts: string[][] = [
    [
      '-i', inputFile, '-ac', '2', '-ar', String(SAMPLE_RATE),
      '-af', 'aresample=async=1:first_pts=0', '-c:a', 'pcm_s16le', outputFile,
    ],
    [
      '-i', inputFile, '-ac', '2', '-ar', String(SAMPLE_RATE),
      '-af', 'aformat=sample_fmts=s16:channel_layouts=stereo,aresample=44100',
      '-c:a', 'pcm_s16le', outputFile,
    ],
  ];
  for (const args of attempts) {
    assertMixNotCancelled(signal);
    try {
      if (existsSync(outputFile)) rmSync(outputFile, { force: true });
    } catch {
      /* ignore */
    }
    const result = await runFfmpeg(args, signal);
    if (result.code === 0 && existsSync(outputFile)) {
      const dur = await runFfprobeDurationSeconds(outputFile, signal);
      if (dur > 0.08) return true;
    }
  }
  return false;
}

/** Soft loudness — loudnorm → dynaudnorm → alimiter → copy (#163). */
async function softNormalize(
  inputFile: string,
  outputFile: string,
  lufs = LOUDNESS_TARGET,
  signal?: AbortSignal,
): Promise<{ ok: boolean; filter: string }> {
  const attempts: Array<{ filter: string; args: string[] }> = [
    {
      filter: 'loudnorm',
      args: [
        '-i', inputFile, '-af', `loudnorm=I=${lufs}:TP=-1.5:LRA=11`,
        '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', outputFile,
      ],
    },
    {
      filter: 'dynaudnorm',
      args: [
        '-i', inputFile, '-af', 'dynaudnorm=f=75:g=15',
        '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', outputFile,
      ],
    },
    {
      filter: 'volume+alimiter',
      args: [
        '-i', inputFile, '-af', 'volume=1.15,alimiter=limit=0.96',
        '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', outputFile,
      ],
    },
    {
      filter: 'copy',
      args: [
        '-i', inputFile, '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', outputFile,
      ],
    },
  ];
  for (const attempt of attempts) {
    assertMixNotCancelled(signal);
    try {
      if (existsSync(outputFile)) rmSync(outputFile, { force: true });
    } catch {
      /* ignore */
    }
    const result = await runFfmpeg(attempt.args, signal);
    if (result.code === 0 && existsSync(outputFile)) {
      const dur = await runFfprobeDurationSeconds(outputFile, signal);
      if (dur > 0.1) return { ok: true, filter: attempt.filter };
    }
  }
  return { ok: false, filter: 'none' };
}

async function writeSilenceWav(
  outputFile: string,
  durationSec: number,
  signal?: AbortSignal,
): Promise<boolean> {
  assertMixNotCancelled(signal);
  if (ffmpegAvailable()) {
    const result = await runFfmpeg(
      [
        '-f', 'lavfi', '-i', `anullsrc=r=${SAMPLE_RATE}:cl=stereo`,
        '-t', String(Math.max(0.05, durationSec)),
        '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', outputFile,
      ],
      signal,
    );
    if (result.code === 0 && existsSync(outputFile)) return true;
  }
  return writeSilenceWavNode(outputFile, durationSec);
}

async function materializeCueWav(
  work: string,
  token: string,
  prompt: string,
  durationSeconds: number,
  kind: 'sfx' | 'music',
  signal?: AbortSignal,
): Promise<{ wav: string; engine: string; cached: boolean } | null> {
  assertMixNotCancelled(signal);
  // Lazy import keeps heading/movement chimes on the shared ElevenLabs path.
  const { generateStudioSound } = await import('./elevenlabsSound.ts');
  const generated = await generateStudioSound({
    kind,
    prompt,
    durationSeconds,
    signal,
  });
  assertMixNotCancelled(signal);
  const rawExt = generated.mimeType.includes('wav') ? 'wav' : 'mp3';
  const raw = path.join(work, `cue-raw-${token}.${rawExt}`);
  const wav = path.join(work, `cue-${token}.wav`);
  writeB64(raw, generated.audioBase64);
  if (!(await toPcmWav(raw, wav, signal))) return null;
  return { wav, engine: generated.engine, cached: generated.cached };
}

async function materializeHalalStemWav(
  work: string,
  token: string,
  stemId: Parameters<typeof ensureHalalStem>[0],
  signal?: AbortSignal,
): Promise<{ wav: string; engine: string; cached: boolean } | null> {
  assertMixNotCancelled(signal);
  const stem = await ensureHalalStem(stemId, { signal });
  assertMixNotCancelled(signal);
  const rawExt = stem.mimeType.includes('wav') ? 'wav' : 'mp3';
  const raw = path.join(work, `stem-raw-${token}.${rawExt}`);
  const wav = path.join(work, `stem-${token}.wav`);
  writeB64(raw, stem.audioBase64);
  if (!(await toPcmWav(raw, wav, signal))) return null;
  return { wav, engine: stem.engine, cached: stem.cached };
}

/**
 * Master a dual-voice Bayan episode from TTS clips + structured segments.
 */
export async function mixMeditativeBayanEpisode(input: {
  clips: BayanMixClip[];
  segments: readonly BayanScriptSegment[];
  signal?: AbortSignal;
}): Promise<BayanMixReport> {
  const cuesUsed: BayanMixReport['cuesUsed'] = [];
  const empty = (detail: string, failCode: MixFailCode = 'UNKNOWN'): BayanMixReport => ({
    ok: false,
    engine: 'unavailable',
    mimeType: 'audio/mpeg',
    audioBase64: null,
    loudnessTargetLufs: LOUDNESS_TARGET,
    bedDb: BED_DB,
    headingChimeDb: HEADING_CHIME_DB,
    speechTimings: [],
    cuesUsed,
    cueMarkers: [],
    detail,
    failCode,
  });

  if (!input.clips.length) return empty('No Bayan speech clips to mix.', 'NO_SPEECH');
  // Intro/outro pads + concat + bed mix still require ffmpeg for every format.
  if (!ffmpegAvailable()) {
    return empty(
      'ffmpeg unavailable in runtime image (need deploy apt package ffmpeg); cannot assemble Bayan episode.',
      'FFMPEG_UNAVAILABLE',
    );
  }

  const work = mkdtempSync(path.join(tmpDir(), 'bayan-'));
  try {
    assertMixNotCancelled(input.signal);
    const speechById = new Map(input.clips.map(c => [c.segmentId, c]));
    const timelineParts: string[] = [];
    const speechTimings: BayanMixTiming[] = [];
    let cursor = INTRO_SEC;

    const introSilence = path.join(work, 'intro-pad.wav');
    if (!(await writeSilenceWav(introSilence, INTRO_SEC, input.signal))) {
      return empty('Failed to create intro pad.');
    }
    timelineParts.push(introSilence);

    const headingChime = await materializeCueWav(
      work,
      'heading-chime',
      BAYAN_HEADING_CHIME_PROMPT,
      1.1,
      'sfx',
      input.signal,
    );
    if (headingChime) {
      cuesUsed.push({
        id: 'bayan:sfx:heading-chime',
        type: 'sfx',
        engine: headingChime.engine,
        cached: headingChime.cached,
      });
    }
    const movementChime = await materializeCueWav(
      work,
      'movement-chime',
      BAYAN_MOVEMENT_CHIME_PROMPT,
      MOVEMENT_GAP_CHIME_SEC,
      'sfx',
      input.signal,
    );
    if (movementChime) {
      cuesUsed.push({
        id: 'bayan:sfx:movement-chime',
        type: 'sfx',
        engine: movementChime.engine,
        cached: movementChime.cached,
      });
    }

    const ordered = input.segments.length
      ? input.segments
      : input.clips.map(c => ({
          id: c.segmentId,
          movementId: c.movementId as BayanScriptSegment['movementId'],
          role: c.role,
          text: '',
          speakRate: c.role === 'narrator' ? 0.92 : 0.97,
          chapterLabel: c.movementId,
        }));

    for (let i = 0; i < ordered.length; i++) {
      assertMixNotCancelled(input.signal);
      const seg = ordered[i]!;
      const clip = speechById.get(seg.id);
      if (!clip?.audioBase64 || clip.audioBase64.length < 32) continue;

      const ext = (clip.mimeType || '').includes('wav') ? 'wav' : 'mp3';
      const raw = path.join(work, `speech-raw-${i}.${ext}`);
      const wav = path.join(work, `speech-${i}.wav`);
      writeB64(raw, clip.audioBase64);
      if (!(await toPcmWav(raw, wav, input.signal))) continue;
      const norm = path.join(work, `speech-norm-${i}.wav`);
      const loud = await softNormalize(wav, norm, LOUDNESS_TARGET, input.signal);
      const dryNarration = loud.ok ? norm : wav;
      let speechClip = dryNarration;
      const clipKind: 'arabic' | 'vernacular' =
        clip.kind
        || (isArabicBayanSegmentId(seg.id) || containsArabicScript(seg.text) ? 'arabic' : 'vernacular');

      // Masjid aecho on Arabic ar-XA speech before timeline concat.
      if (clipKind === 'arabic') {
        const wet = path.join(work, `speech-aecho-${i}.wav`);
        if (await applyMasjidAecho(speechClip, wet, input.signal)) {
          speechClip = wet;
        }
        // Tarteel reverence pads (450ms pre / 650ms post).
        if (TARTEEL_PRE_SEC > 0.05) {
          const pre = path.join(work, `tarteel-pre-${i}.wav`);
          await writeSilenceWav(pre, TARTEEL_PRE_SEC, input.signal);
          timelineParts.push(pre);
          cursor += TARTEEL_PRE_SEC;
        }
      }

      const dur = await runFfprobeDurationSeconds(speechClip, input.signal);
      if (!(dur > 0.1)) continue;

      speechTimings.push({
        segmentId: seg.id,
        role: seg.role,
        movementId: seg.movementId,
        offsetSec: cursor,
        durationSec: dur,
        voiceRms40ms: (await bayanNarrationEnvelope(dryNarration, input.signal)) ?? '',
        kind: clipKind,
      });
      timelineParts.push(speechClip);
      cursor += dur;

      if (clipKind === 'arabic' && TARTEEL_POST_SEC > 0.05) {
        const post = path.join(work, `tarteel-post-${i}.wav`);
        await writeSilenceWav(post, TARTEEL_POST_SEC, input.signal);
        timelineParts.push(post);
        cursor += TARTEEL_POST_SEC;
      }

      if (seg.role === 'presenter' && headingChime) {
        const breath = path.join(work, `breath-${i}.wav`);
        await writeSilenceWav(breath, HEADING_BREATH_SEC, input.signal);
        timelineParts.push(breath);
        cursor += HEADING_BREATH_SEC;

        // Duck heading chime to −15 dB into a short PCM clip.
        const ducked = path.join(work, `heading-chime-${i}.wav`);
        const duck = await runFfmpeg([
          '-i', headingChime.wav,
          '-af', `volume=${dbToLinear(HEADING_CHIME_DB).toFixed(4)}`,
          '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', ducked,
        ], input.signal);
        if (duck.code === 0 && existsSync(ducked)) {
          timelineParts.push(ducked);
          cursor += (await runFfprobeDurationSeconds(ducked, input.signal)) || 1.0;
        }
      }

      const next = ordered[i + 1];
      const movementBoundary =
        next && next.movementId !== seg.movementId && seg.role === 'narrator';
      if (movementBoundary && movementChime) {
        const ducked = path.join(work, `movement-chime-${i}.wav`);
        const duck = await runFfmpeg([
          '-i', movementChime.wav,
          '-af', `volume=${dbToLinear(MOVEMENT_CHIME_DB).toFixed(4)}`,
          '-t', String(MOVEMENT_GAP_CHIME_SEC),
          '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', ducked,
        ], input.signal);
        if (duck.code === 0 && existsSync(ducked)) {
          timelineParts.push(ducked);
          cursor += (await runFfprobeDurationSeconds(ducked, input.signal)) || MOVEMENT_GAP_CHIME_SEC;
        }
      }
    }

    if (!speechTimings.length) {
      return empty(
        ffmpegAvailable()
          ? 'No valid Bayan speech clips after normalize [ALL_CLIPS_DECODE_FAILED].'
          : 'No valid Bayan speech clips after normalize [FFMPEG_UNAVAILABLE].',
        ffmpegAvailable() ? 'ALL_CLIPS_DECODE_FAILED' : 'FFMPEG_UNAVAILABLE',
      );
    }

    const outroPad = path.join(work, 'outro-pad.wav');
    await writeSilenceWav(outroPad, OUTRO_FADE_SEC, input.signal);
    timelineParts.push(outroPad);
    const totalDuration = cursor + OUTRO_FADE_SEC;

    const listFile = path.join(work, 'concat.txt');
    writeFileSync(
      listFile,
      timelineParts.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    );
    const speechOut = path.join(work, 'speech-timeline.wav');
    assertMixNotCancelled(input.signal);
    const concat = await runFfmpeg([
      '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'pcm_s16le', speechOut,
    ], input.signal);
    if (concat.code !== 0 || !existsSync(speechOut)) {
      return empty(`ffmpeg concat failed. ${concat.stderr.slice(0, 180)}`);
    }

    const speechNorm = path.join(work, 'speech-loud.wav');
    const loudness = await softNormalize(speechOut, speechNorm, LOUDNESS_TARGET, input.signal);
    const speechForMix = loudness.ok ? speechNorm : speechOut;

    const arabicWindows: ReverenceWindow[] = speechTimings
      .filter(t => t.kind === 'arabic')
      .map(t => ({ startSec: t.offsetSec, endSec: t.offsetSec + t.durationSec }));

    const bedSeed = await materializeHalalStemWav(
      work,
      'vocal-pad-loop',
      'bayan_vocal_pad_loop',
      input.signal,
    );
    let bedForMix: string | null = null;
    if (bedSeed) {
      cuesUsed.push({
        id: 'bayan:music:bayan_vocal_pad_loop',
        type: 'music',
        engine: bedSeed.engine,
        cached: bedSeed.cached,
      });
      // Opening hook duck is the *outside* level; reverence (−48 dB) always wins on ar-XA.
      const hookDuck = dbToLinear(BED_DB - 3).toFixed(6);
      const bedLin = dbToLinear(BED_DB).toFixed(6);
      const outsideHook = `if(lt(t\\,${INTRO_SEC.toFixed(2)})\\,${hookDuck}\\,${bedLin})`;
      const reverenceExpr = buildReverenceVolumeExpression(
        arabicWindows,
        BED_DB,
        -48,
        0.4,
        0.5,
        outsideHook,
      );
      const climax = buildClimaxPadVolumeExpression(totalDuration, 0, 4.5, OUTRO_FADE_SEC, 0.15);
      const bedRev = path.join(work, 'bed-reverence.wav');
      const bedPass1 = await runFfmpeg([
        '-stream_loop',
        '-1',
        '-i',
        bedSeed.wav,
        '-t',
        String(totalDuration),
        '-af',
        `volume='${reverenceExpr}':eval=frame,afade=t=in:st=0:d=${INTRO_SEC.toFixed(2)}`,
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        bedRev,
      ], input.signal);
      if (bedPass1.code === 0 && existsSync(bedRev)) {
        // Pass 2: climax +4.5 dB pad boost over last 15% + 2.5s fade-out (relative to unity).
        const bedFull = path.join(work, 'bed-full.wav');
        const bedPass2 = await runFfmpeg([
          '-i',
          bedRev,
          '-af',
          `volume='${climax.expr}':eval=frame`,
          '-ac',
          '2',
          '-ar',
          String(SAMPLE_RATE),
          '-c:a',
          'pcm_s16le',
          bedFull,
        ], input.signal);
        bedForMix = bedPass2.code === 0 && existsSync(bedFull) ? bedFull : bedRev;
      } else {
        // Fallback: static bed level if complex volume expr fails.
        const bedSimple = path.join(work, 'bed-simple.wav');
        const simple = await runFfmpeg([
          '-stream_loop', '-1', '-i', bedSeed.wav, '-t', String(totalDuration),
          '-af', `volume=${bedLin},afade=t=in:st=0:d=${INTRO_SEC.toFixed(2)},afade=t=out:st=${Math.max(0, totalDuration - OUTRO_FADE_SEC).toFixed(2)}:d=${OUTRO_FADE_SEC.toFixed(2)}`,
          '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', bedSimple,
        ], input.signal);
        bedForMix = simple.code === 0 && existsSync(bedSimple) ? bedSimple : bedSeed.wav;
      }
    }

    const introSwell = await materializeHalalStemWav(
      work,
      'intro-swell',
      'bayan_intro_swell',
      input.signal,
    );
    if (introSwell) {
      cuesUsed.push({
        id: 'bayan:sfx:bayan_intro_swell',
        type: 'sfx',
        engine: introSwell.engine,
        cached: introSwell.cached,
      });
    }

    const climaxChoir = await materializeHalalStemWav(
      work,
      'climax-choir',
      'bayan_climax_choir_swell',
      input.signal,
    );
    if (climaxChoir) {
      cuesUsed.push({
        id: 'bayan:music:bayan_climax_choir_swell',
        type: 'music',
        engine: climaxChoir.engine,
        cached: climaxChoir.cached,
      });
    }

    const revelationAura = arabicWindows.length
      ? await materializeHalalStemWav(work, 'revelation-aura', 'arabic_revelation_aura', input.signal)
      : null;
    if (revelationAura) {
      cuesUsed.push({
        id: 'bayan:sfx:arabic_revelation_aura',
        type: 'sfx',
        engine: revelationAura.engine,
        cached: revelationAura.cached,
      });
    }

    const duaTiming = speechTimings.find(t => t.movementId === 'naseehah' && t.role === 'narrator');
    const cueMarkers = buildHalalCueMarkers({
      totalDurationSec: totalDuration,
      hookDurationSec: INTRO_SEC,
      arabicWindows,
      duaOffsetSec: duaTiming?.offsetSec ?? null,
      duaDurationSec: duaTiming?.durationSec,
    });

    const mastered = path.join(work, 'bayan-master.mp3');
    const inputs: string[] = ['-i', speechForMix];
    const filterParts = [
      // Intro fade-in on speech timeline (includes leading pad).
      `[0:a]afade=t=in:st=0:d=${INTRO_SEC.toFixed(2)},afade=t=out:st=${Math.max(0, totalDuration - OUTRO_FADE_SEC).toFixed(2)}:d=${OUTRO_FADE_SEC.toFixed(2)}[speech]`,
    ];
    const mixLabels = ['[speech]'];
    let nextInput = 1;

    if (bedForMix) {
      inputs.push('-i', bedForMix);
      filterParts.push(`[${nextInput}:a]anull[bed]`);
      mixLabels.push('[bed]');
      nextInput += 1;
    }

    if (introSwell) {
      inputs.push('-i', introSwell.wav);
      filterParts.push(
        `[${nextInput}:a]volume=${dbToLinear(HEADING_CHIME_DB).toFixed(4)},afade=t=in:st=0:d=0.35,afade=t=out:st=2.2:d=0.7,adelay=120|120[introswell]`,
      );
      mixLabels.push('[introswell]');
      nextInput += 1;
    }

    if (climaxChoir) {
      const climaxStart = Math.max(0, totalDuration * 0.85);
      const climaxDelayMs = Math.round(climaxStart * 1000);
      // Cap choir to remaining episode so a 6s stem never overruns the master.
      const playDur = Math.min(6, Math.max(0.5, totalDuration - climaxStart));
      const fadeOut = Math.min(OUTRO_FADE_SEC, Math.max(0.4, playDur * 0.4));
      const fadeOutStart = Math.max(0.5, playDur - fadeOut);
      // Same absolute reverence duck as the bed — Arabic overlapping climax stays −48 dB.
      const choirDb = BED_DB + 4.5;
      const choirVolExpr = buildReverenceVolumeExpression(
        arabicWindows,
        choirDb,
        -48,
        0.4,
        0.5,
      );
      inputs.push('-i', climaxChoir.wav);
      filterParts.push(
        `[${nextInput}:a]atrim=0:${playDur.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${Math.min(0.8, playDur * 0.2).toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)},adelay=${climaxDelayMs}|${climaxDelayMs},volume='${choirVolExpr}':eval=frame[climax]`,
      );
      mixLabels.push('[climax]');
      nextInput += 1;
    }

    // Masjid room aura on every Arabic window (cap 6 to keep filter graphs bounded).
    if (revelationAura) {
      const auraWindows = arabicWindows.slice(0, 6);
      for (let ai = 0; ai < auraWindows.length; ai++) {
        const w = auraWindows[ai]!;
        const delayMs = Math.round(Math.max(0, w.startSec - 0.15) * 1000);
        const volDb = ai === 0 ? -22 : -26;
        inputs.push('-i', revelationAura.wav);
        filterParts.push(
          `[${nextInput}:a]volume=${dbToLinear(volDb).toFixed(4)},afade=t=in:st=0:d=0.25,afade=t=out:st=1.3:d=0.6,adelay=${delayMs}|${delayMs}[aura${ai}]`,
        );
        mixLabels.push(`[aura${ai}]`);
        nextInput += 1;
      }
    }

    let mapLabel = '[speech]';
    if (mixLabels.length > 1) {
      filterParts.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=2:normalize=0[mix]`,
      );
      mapLabel = '[mix]';
    }

    assertMixNotCancelled(input.signal);
    const mix = await runFfmpeg([
      ...inputs,
      '-filter_complex', filterParts.join(';'),
      '-map', mapLabel,
      '-ac', '2',
      '-ar', String(SAMPLE_RATE),
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      mastered,
    ], input.signal);

    if (mix.code !== 0 || !existsSync(mastered)) {
      // Fail closed — never return speech-only audioBase64 (clients would play dry as "master").
      return {
        ok: false,
        engine: 'ffmpeg',
        mimeType: 'audio/mpeg',
        audioBase64: null,
        loudnessTargetLufs: LOUDNESS_TARGET,
        bedDb: BED_DB,
        headingChimeDb: HEADING_CHIME_DB,
        speechTimings,
        cuesUsed,
        cueMarkers,
        failCode: 'MASTER_ENCODE_FAILED',
        detail: `Master encode failed [MASTER_ENCODE_FAILED]. ${mix.stderr.slice(0, 160)}`,
      };
    }

    return {
      ok: true,
      engine: 'ffmpeg',
      mimeType: 'audio/mpeg',
      audioBase64: readFileSync(mastered).toString('base64'),
      loudnessTargetLufs: LOUDNESS_TARGET,
      bedDb: BED_DB,
      headingChimeDb: HEADING_CHIME_DB,
      speechTimings,
      cuesUsed,
      cueMarkers,
      detail: `Meditative Bayan goosebump mix: ${speechTimings.length} segment(s), bed ${BED_DB} dB w/ reverence duck + climax +4.5 dB, loudness=${loudness.filter} @ ${LOUDNESS_TARGET} LUFS, markers=${cueMarkers.map(m => m.id).join(',')}.`,
    };
  } catch (err) {
    if (input.signal?.aborted || (err instanceof Error && /cancelled/i.test(err.message))) {
      return empty('Bayan mix cancelled by client.');
    }
    throw err;
  } finally {
    cleanupWork(work);
  }
}

export function bayanMixOsTmpHint(): string {
  return os.tmpdir();
}
