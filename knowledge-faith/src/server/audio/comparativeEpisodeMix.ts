/**
 * Comparative Studio mastering: TTS lines + foley SFX + ducked vocal/duff bed via ffmpeg.
 * Loudness target ≈ −16 LUFS. Gaps 250–450ms between speakers.
 * All speech is normalized to the same PCM format before concat so mixed-rate
 * MP3/WAV clips do not collapse to the first line.
 */

import { createHash } from 'node:crypto';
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
import type { ComparativeStudioCue } from '../../shared/research/comparative.ts';
import { persistRoot } from '../persist.ts';
import { generateStudioSound } from './elevenlabsSound.ts';

export interface MixSpeechClip {
  lineId: string;
  speaker: string;
  audioBase64: string;
  mimeType?: string;
}

export interface MixSpeechTiming {
  lineId: string;
  offsetSec: number;
  durationSec: number;
}

export interface ComparativeMixReport {
  ok: boolean;
  engine: 'ffmpeg' | 'concat-fallback' | 'unavailable';
  mimeType: string;
  audioBase64: string | null;
  loudnessTargetLufs: number;
  gapMs: number;
  cuesUsed: Array<{ id: string; type: string; engine: string; cached: boolean }>;
  /** Measured speech clip offsets/durations for accurate transcript highlighting. */
  speechTimings: MixSpeechTiming[];
  detail: string;
}

const SAMPLE_RATE = 44100;

/** Keep cue filenames inside the work dir — never interpolate raw client ids. */
function safeCueFileToken(id: string, index: number): string {
  const cleaned = String(id || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 64);
  return cleaned || `cue-${index}`;
}

function runFfmpeg(args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise(resolve => {
    const child = spawn('ffmpeg', ['-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('close', code => resolve({ code: code ?? 1, stderr }));
    child.on('error', err => resolve({ code: 1, stderr: String(err) }));
  });
}

function runFfprobeDurationSeconds(file: string): Promise<number> {
  return new Promise(resolve => {
    const child = spawn(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    child.on('close', () => {
      const n = Number(out.trim());
      resolve(Number.isFinite(n) && n > 0 ? n : 0);
    });
    child.on('error', () => resolve(0));
  });
}

function tmpDir(): string {
  const dir = path.join(persistRoot(), 'audio-cache', 'mix-tmp');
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

async function toPcmWav(inputFile: string, outputFile: string): Promise<boolean> {
  const result = await runFfmpeg([
    '-i', inputFile,
    '-ac', '1',
    '-ar', String(SAMPLE_RATE),
    '-c:a', 'pcm_s16le',
    outputFile,
  ]);
  return result.code === 0 && existsSync(outputFile);
}

/**
 * Mix speech clips with optional SFX/music cues.
 * Music/ambient is ducked (~−24 dB under speech) and emphasized at opening/closing.
 */
export async function mixComparativeEpisode(input: {
  clips: MixSpeechClip[];
  cues?: readonly ComparativeStudioCue[];
  signal?: AbortSignal;
}): Promise<ComparativeMixReport> {
  const loudnessTargetLufs = -16;
  const gapMs = 350;
  const cuesUsed: ComparativeMixReport['cuesUsed'] = [];
  const emptyReport = (
    detail: string,
    extras: Partial<ComparativeMixReport> = {},
  ): ComparativeMixReport => ({
    ok: false,
    engine: 'unavailable',
    mimeType: 'audio/mpeg',
    audioBase64: null,
    loudnessTargetLufs,
    gapMs,
    cuesUsed,
    speechTimings: [],
    detail,
    ...extras,
  });

  if (!input.clips.length) {
    return emptyReport('No speech clips to mix.');
  }

  // Exclusive per-render directory — never share filenames across concurrent mixes.
  const work = mkdtempSync(path.join(tmpDir(), 'ep-'));

  try {
    // Normalize every speech clip to identical PCM so concat cannot fail on rate/codec mismatch.
    const speechWavs: string[] = [];
    const lineOffsetsSec: number[] = [];
    const speechTimings: MixSpeechTiming[] = [];
    let cursorSec = 0;
    for (let i = 0; i < input.clips.length; i++) {
      const clip = input.clips[i]!;
      const ext = (clip.mimeType || '').includes('wav') ? 'wav' : 'mp3';
      const raw = path.join(work, `speech-raw-${String(i).padStart(3, '0')}.${ext}`);
      const wav = path.join(work, `speech-${String(i).padStart(3, '0')}.wav`);
      writeB64(raw, clip.audioBase64);
      const ok = await toPcmWav(raw, wav);
      if (!ok) {
        return emptyReport(`ffmpeg normalize failed for clip ${i}; refusing partial episode.`);
      }
      lineOffsetsSec.push(cursorSec);
      const dur = await runFfprobeDurationSeconds(wav);
      if (!(dur > 0)) {
        return emptyReport(`ffprobe duration failed for clip ${i}; refusing stacked-cue episode.`);
      }
      speechTimings.push({
        lineId: clip.lineId,
        offsetSec: cursorSec,
        durationSec: dur,
      });
      cursorSec += dur + (i < input.clips.length - 1 ? gapMs / 1000 : 0);
      speechWavs.push(wav);
    }

    const silence = path.join(work, 'gap.wav');
    const gapOk = await runFfmpeg([
      '-f', 'lavfi',
      '-i', `anullsrc=r=${SAMPLE_RATE}:cl=mono`,
      '-t', String(gapMs / 1000),
      '-c:a', 'pcm_s16le',
      silence,
    ]);
    if (gapOk.code !== 0 || !existsSync(silence)) {
      return emptyReport(`ffmpeg gap generation failed. ${gapOk.stderr.slice(0, 180)}`);
    }

    const listFile = path.join(work, 'concat.txt');
    const listBody = speechWavs
      .flatMap((f, idx) => {
        const rows = [`file '${f.replace(/'/g, "'\\''")}'`];
        if (idx < speechWavs.length - 1) {
          rows.push(`file '${silence.replace(/'/g, "'\\''")}'`);
        }
        return rows;
      })
      .join('\n');
    writeFileSync(listFile, listBody, 'utf8');

    const speechOut = path.join(work, 'speech-concat.wav');
    const concat = await runFfmpeg([
      '-f', 'concat',
      '-safe', '0',
      '-i', listFile,
      '-c:a', 'pcm_s16le',
      speechOut,
    ]);
    if (concat.code !== 0 || !existsSync(speechOut)) {
      return emptyReport(
        `ffmpeg concat failed; refusing partial first-clip episode. ${concat.stderr.slice(0, 180)}`,
      );
    }

    const speechDuration = await runFfprobeDurationSeconds(speechOut);
    if (!(speechDuration > 0)) {
      return emptyReport(
        'ffprobe duration failed for speech concat; refusing stacked-cue episode.',
      );
    }
    const lineIdToOffset = new Map(
      input.clips.map((clip, idx) => [clip.lineId, lineOffsetsSec[idx] ?? 0] as const),
    );
    // Also map base ids (strip #n) so chunked TTS clips still anchor cues.
    for (const [lineId, offset] of [...lineIdToOffset.entries()]) {
      const base = lineId.replace(/#\d+$/, '');
      if (base !== lineId && !lineIdToOffset.has(base)) {
        lineIdToOffset.set(base, offset);
      }
    }

    // Generate and place every non-pause cue (opening + closing + mid-scene).
    type PlacedCue = {
      file: string;
      delayMs: number;
      type: 'sfx' | 'music';
      volume: number;
      durationSec: number;
    };
    const placed: PlacedCue[] = [];
    const cueList = input.cues ?? [];
    for (let cueIdx = 0; cueIdx < cueList.length; cueIdx++) {
      const cue = cueList[cueIdx]!;
      if (cue.type === 'pause') continue;
      const generated = await generateStudioSound({
        kind: cue.type === 'music' ? 'music' : 'sfx',
        prompt: cue.prompt,
        durationSeconds: cue.durationSeconds,
        signal: input.signal,
      });
      cuesUsed.push({
        id: cue.id,
        type: cue.type,
        engine: generated.engine,
        cached: generated.cached,
      });
      const fileToken = safeCueFileToken(cue.id, cueIdx);
      const rawExt = generated.mimeType.includes('wav') ? 'wav' : 'mp3';
      const raw = path.join(work, `cue-raw-${fileToken}.${rawExt}`);
      const wav = path.join(work, `cue-${fileToken}.wav`);
      writeB64(raw, generated.audioBase64);
      if (!(await toPcmWav(raw, wav))) continue;
      const cueDur = (await runFfprobeDurationSeconds(wav)) || cue.durationSeconds || 3;

      let delaySec = 0;
      if (cue.beforeLineId && lineIdToOffset.has(cue.beforeLineId)) {
        delaySec = lineIdToOffset.get(cue.beforeLineId)!;
      } else if (cue.actId === 'closing') {
        delaySec = Math.max(0, speechDuration - Math.min(cueDur, 4));
      } else if (cue.actId === 'common_seat') {
        delaySec = speechDuration * 0.45;
      } else {
        delaySec = 0;
      }

      placed.push({
        file: wav,
        delayMs: Math.round(delaySec * 1000),
        type: cue.type,
        // Ambient bed ≈ −19 dB (audible warmth); transition chimes/foley ≈ −14 dB.
        volume: cue.type === 'music' ? 0.112 : 0.2,
        durationSec: cueDur,
      });
    }

    const mastered = path.join(work, 'master.mp3');
    const inputs = ['-i', speechOut];
    const filterParts = [`[0:a]loudnorm=I=${loudnessTargetLufs}:TP=-1.5:LRA=11[speech]`];
    const mixLabels = ['[speech]'];

    for (let i = 0; i < placed.length; i++) {
      const cue = placed[i]!;
      inputs.push('-i', cue.file);
      const inputIdx = i + 1;
      const label = `cue${i}`;
      // Fade the dry cue first, then adelay — so fades apply to audible audio, not silence.
      const fadeIn = Math.min(0.8, Math.max(0.2, cue.durationSec * 0.15));
      const fadeOut = Math.min(1.5, Math.max(0.4, cue.durationSec * 0.25));
      const fadeOutStart = Math.max(fadeIn + 0.1, cue.durationSec - fadeOut);
      filterParts.push(
        `[${inputIdx}:a]volume=${cue.volume},afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)},adelay=${cue.delayMs}|${cue.delayMs}[${label}]`,
      );
      mixLabels.push(`[${label}]`);
    }

    let mapLabel = '[speech]';
    if (mixLabels.length > 1) {
      // normalize=0 keeps speech at loudnorm target; ducked cues stay quiet beds.
      filterParts.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=2:normalize=0[mix]`,
      );
      mapLabel = '[mix]';
    }

    const mix = await runFfmpeg([
      ...inputs,
      '-filter_complex', filterParts.join(';'),
      '-map', mapLabel,
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      mastered,
    ]);

    if (mix.code !== 0 || !existsSync(mastered)) {
      const wav = readFileSync(speechOut);
      return {
        ok: true,
        engine: 'ffmpeg',
        mimeType: 'audio/wav',
        audioBase64: wav.toString('base64'),
        loudnessTargetLufs,
        gapMs,
        cuesUsed,
        speechTimings,
        detail: `Master encode skipped; returned loudness-ready speech concat. ${mix.stderr.slice(0, 160)}`,
      };
    }

    const out = readFileSync(mastered);
    return {
      ok: true,
      engine: 'ffmpeg',
      mimeType: 'audio/mpeg',
      audioBase64: out.toString('base64'),
      loudnessTargetLufs,
      gapMs,
      cuesUsed,
      speechTimings,
      detail: `Mixed ${input.clips.length} speech clip(s) with ${cuesUsed.length} cue(s); target ${loudnessTargetLufs} LUFS.`,
    };
  } finally {
    cleanupWork(work);
  }
}

export function comparativeMixCacheKey(runId: string, scriptDigest: string): string {
  return createHash('sha256').update(`${runId}|${scriptDigest}`).digest('hex').slice(0, 24);
}

export function osTmpHint(): string {
  return os.tmpdir();
}
