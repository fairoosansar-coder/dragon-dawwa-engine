/**
 * Meditative Bayan master mix:
 * intro 0–3.5s fade+chime · under-speech bed −20.5 dB · heading breath 0.6s + chime −15 dB ·
 * 1.2s chime between movements · 4s outro fade · −16 LUFS speech with soft loudnorm/dynaudnorm (#163).
 */

import { spawn } from 'node:child_process';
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
  BAYAN_BED_PROMPT,
  BAYAN_HEADING_CHIME_PROMPT,
  BAYAN_MOVEMENT_CHIME_PROMPT,
  type BayanScriptSegment,
  type BayanVoiceRole,
} from '../../shared/research/bayanAudio.ts';
import { persistRoot } from '../persist.ts';
import { generateStudioSound } from './elevenlabsSound.ts';

export interface BayanMixClip {
  segmentId: string;
  role: BayanVoiceRole;
  movementId: string;
  audioBase64: string;
  mimeType?: string;
}

export interface BayanMixTiming {
  segmentId: string;
  role: BayanVoiceRole;
  movementId: string;
  offsetSec: number;
  durationSec: number;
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
  detail: string;
}

const SAMPLE_RATE = 44100;
const LOUDNESS_TARGET = -16;
const BED_DB = -20.5;
const HEADING_CHIME_DB = -15;
const MOVEMENT_CHIME_DB = -15;
const INTRO_SEC = 3.5;
const HEADING_BREATH_SEC = 0.6;
const MOVEMENT_GAP_CHIME_SEC = 1.2;
const OUTRO_FADE_SEC = 4;

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function runFfmpeg(
  args: string[],
  signal?: AbortSignal,
): Promise<{ code: number; stderr: string }> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve({ code: 1, stderr: 'aborted' });
      return;
    }
    const child = spawn('ffmpeg', ['-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const onAbort = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('close', code => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ code: code ?? 1, stderr });
    });
    child.on('error', err => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ code: 1, stderr: String(err) });
    });
  });
}

function runFfprobeDurationSeconds(file: string, signal?: AbortSignal): Promise<number> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve(0);
      return;
    }
    const child = spawn(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let out = '';
    const onAbort = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    child.on('close', () => {
      signal?.removeEventListener('abort', onAbort);
      const n = Number(out.trim());
      resolve(Number.isFinite(n) && n > 0 ? n : 0);
    });
    child.on('error', () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(0);
    });
  });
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
  const result = await runFfmpeg(
    [
      '-f', 'lavfi', '-i', `anullsrc=r=${SAMPLE_RATE}:cl=stereo`,
      '-t', String(Math.max(0.05, durationSec)),
      '-ac', '2', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', outputFile,
    ],
    signal,
  );
  return result.code === 0 && existsSync(outputFile);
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

/**
 * Master a dual-voice Bayan episode from TTS clips + structured segments.
 */
export async function mixMeditativeBayanEpisode(input: {
  clips: BayanMixClip[];
  segments: readonly BayanScriptSegment[];
  signal?: AbortSignal;
}): Promise<BayanMixReport> {
  const cuesUsed: BayanMixReport['cuesUsed'] = [];
  const empty = (detail: string): BayanMixReport => ({
    ok: false,
    engine: 'unavailable',
    mimeType: 'audio/mpeg',
    audioBase64: null,
    loudnessTargetLufs: LOUDNESS_TARGET,
    bedDb: BED_DB,
    headingChimeDb: HEADING_CHIME_DB,
    speechTimings: [],
    cuesUsed,
    detail,
  });

  if (!input.clips.length) return empty('No Bayan speech clips to mix.');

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
          speakRate: c.role === 'narrator' ? 0.92 : 1,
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
      const speechClip = loud.ok ? norm : wav;
      const dur = await runFfprobeDurationSeconds(speechClip, input.signal);
      if (!(dur > 0.1)) continue;

      speechTimings.push({
        segmentId: seg.id,
        role: seg.role,
        movementId: seg.movementId,
        offsetSec: cursor,
        durationSec: dur,
      });
      timelineParts.push(speechClip);
      cursor += dur;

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
          cursor += MOVEMENT_GAP_CHIME_SEC;
        }
      }
    }

    if (!speechTimings.length) return empty('No valid Bayan speech clips after normalize.');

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

    const bedSeed = await materializeCueWav(
      work,
      'vocal-duff-bed',
      BAYAN_BED_PROMPT,
      Math.min(22, Math.max(8, totalDuration)),
      'music',
      input.signal,
    );
    let bedForMix: string | null = null;
    if (bedSeed) {
      cuesUsed.push({
        id: 'bayan:music:vocal-duff-bed',
        type: 'music',
        engine: bedSeed.engine,
        cached: bedSeed.cached,
      });
      // Extend / loop bed across the full episode (sound-gen clips max ~22s).
      const bedFull = path.join(work, 'bed-full.wav');
      const bedExtend = await runFfmpeg([
        '-stream_loop',
        '-1',
        '-i',
        bedSeed.wav,
        '-t',
        String(totalDuration),
        '-af',
        `volume=${dbToLinear(BED_DB).toFixed(4)},afade=t=in:st=0:d=${INTRO_SEC.toFixed(2)},afade=t=out:st=${Math.max(0, totalDuration - OUTRO_FADE_SEC).toFixed(2)}:d=${OUTRO_FADE_SEC.toFixed(2)}`,
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        bedFull,
      ], input.signal);
      if (bedExtend.code === 0 && existsSync(bedFull)) {
        bedForMix = bedFull;
      } else {
        bedForMix = bedSeed.wav;
      }
    }

    const introChime = await materializeCueWav(
      work,
      'intro-chime',
      BAYAN_HEADING_CHIME_PROMPT,
      2.2,
      'sfx',
      input.signal,
    );
    if (introChime) {
      cuesUsed.push({
        id: 'bayan:sfx:intro-chime',
        type: 'sfx',
        engine: introChime.engine,
        cached: introChime.cached,
      });
    }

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
      // Bed already volume-ducked + faded to full episode length.
      filterParts.push(`[${nextInput}:a]anull[bed]`);
      mixLabels.push('[bed]');
      nextInput += 1;
    }

    if (introChime) {
      inputs.push('-i', introChime.wav);
      filterParts.push(
        `[${nextInput}:a]volume=${dbToLinear(HEADING_CHIME_DB).toFixed(4)},afade=t=in:st=0:d=0.4,afade=t=out:st=1.4:d=0.7,adelay=200|200[inchime]`,
      );
      mixLabels.push('[inchime]');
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
      const wav = readFileSync(speechForMix);
      return {
        ok: true,
        engine: 'ffmpeg',
        mimeType: 'audio/wav',
        audioBase64: wav.toString('base64'),
        loudnessTargetLufs: LOUDNESS_TARGET,
        bedDb: BED_DB,
        headingChimeDb: HEADING_CHIME_DB,
        speechTimings,
        cuesUsed,
        detail: `Master encode skipped; returned ${loudness.filter}-normalized speech. ${mix.stderr.slice(0, 160)}`,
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
      detail: `Meditative Bayan mix: ${speechTimings.length} segment(s), bed ${BED_DB} dB, heading chime ${HEADING_CHIME_DB} dB, loudness=${loudness.filter} @ ${LOUDNESS_TARGET} LUFS.`,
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
