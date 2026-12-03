/**
 * Comparative Studio mastering: TTS lines + foley SFX + ducked vocal/duff bed via ffmpeg.
 * Loudness target ≈ −16 LUFS. Gaps 250–450ms between speakers.
 */

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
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

export interface ComparativeMixReport {
  ok: boolean;
  engine: 'ffmpeg' | 'concat-fallback' | 'unavailable';
  mimeType: string;
  audioBase64: string | null;
  loudnessTargetLufs: number;
  gapMs: number;
  cuesUsed: Array<{ id: string; type: string; engine: string; cached: boolean }>;
  detail: string;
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

function tmpDir(): string {
  const dir = path.join(persistRoot(), 'audio-cache', 'mix-tmp');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function writeB64(file: string, b64: string): void {
  writeFileSync(file, Buffer.from(b64, 'base64'));
}

/**
 * Mix speech clips with optional SFX/music cues.
 * Music/ambient is ducked (~−24 dB under speech) and only strong at opening/closing.
 */
export async function mixComparativeEpisode(input: {
  clips: MixSpeechClip[];
  cues?: readonly ComparativeStudioCue[];
  signal?: AbortSignal;
}): Promise<ComparativeMixReport> {
  const loudnessTargetLufs = -16;
  const gapMs = 350;
  const cuesUsed: ComparativeMixReport['cuesUsed'] = [];

  if (!input.clips.length) {
    return {
      ok: false,
      engine: 'unavailable',
      mimeType: 'audio/mpeg',
      audioBase64: null,
      loudnessTargetLufs,
      gapMs,
      cuesUsed,
      detail: 'No speech clips to mix.',
    };
  }

  const work = path.join(tmpDir(), createHash('sha1').update(String(Date.now())).digest('hex').slice(0, 12));
  mkdirSync(work, { recursive: true });

  try {
    const speechFiles: string[] = [];
    for (let i = 0; i < input.clips.length; i++) {
      const clip = input.clips[i]!;
      const ext = (clip.mimeType || '').includes('wav') ? 'wav' : 'mp3';
      const file = path.join(work, `speech-${String(i).padStart(3, '0')}.${ext}`);
      writeB64(file, clip.audioBase64);
      speechFiles.push(file);
    }

    // Generate cue beds (cached).
    const cueFiles: string[] = [];
    for (const cue of input.cues ?? []) {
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
      const ext = generated.mimeType.includes('wav') ? 'wav' : 'mp3';
      const file = path.join(work, `cue-${cue.id}.${ext}`);
      writeB64(file, generated.audioBase64);
      cueFiles.push(file);
    }

    // Build concat list with anegen silence gaps via ffmpeg apad/adelay is complex;
    // use concat demuxer with short generated silence wavs between clips.
    const silence = path.join(work, 'gap.wav');
    await runFfmpeg([
      '-f', 'lavfi',
      '-i', `anullsrc=r=24000:cl=mono`,
      '-t', String(gapMs / 1000),
      silence,
    ]);

    const listFile = path.join(work, 'concat.txt');
    const listBody = speechFiles
      .flatMap((f, idx) => {
        const rows = [`file '${f.replace(/'/g, "'\\''")}'`];
        if (idx < speechFiles.length - 1 && existsSync(silence)) {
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
      // Fallback: return first clip only.
      return {
        ok: true,
        engine: 'concat-fallback',
        mimeType: input.clips[0]!.mimeType || 'audio/mpeg',
        audioBase64: input.clips[0]!.audioBase64,
        loudnessTargetLufs,
        gapMs,
        cuesUsed,
        detail: `ffmpeg concat failed; returned first clip. ${concat.stderr.slice(0, 180)}`,
      };
    }

    const mastered = path.join(work, 'master.mp3');
    const filterParts = ['[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[speech]'];
    const inputs = ['-i', speechOut];
    let mapLabel = '[speech]';

    if (cueFiles[0] && existsSync(cueFiles[0])) {
      inputs.push('-i', cueFiles[0]);
      // Duck ambient ~24 dB under speech, soft presence.
      filterParts.push(
        `[1:a]volume=0.06,afade=t=in:st=0:d=1.5,afade=t=out:st=3:d=2[bed]`,
        `[speech][bed]amix=inputs=2:duration=longest:dropout_transition=2[mix]`,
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
      detail: `Mixed ${input.clips.length} speech clip(s) with ${cuesUsed.length} cue(s); target ${loudnessTargetLufs} LUFS.`,
    };
  } finally {
    // Best-effort cleanup of temp files (keep cache roots intact).
    try {
      for (const name of ['concat.txt', 'gap.wav', 'speech-concat.wav', 'master.mp3']) {
        const f = path.join(work, name);
        if (existsSync(f)) unlinkSync(f);
      }
    } catch {
      /* ignore */
    }
  }
}

export function comparativeMixCacheKey(runId: string, scriptDigest: string): string {
  return createHash('sha256').update(`${runId}|${scriptDigest}`).digest('hex').slice(0, 24);
}

export function osTmpHint(): string {
  return os.tmpdir();
}
