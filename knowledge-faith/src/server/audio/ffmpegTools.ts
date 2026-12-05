/**
 * Shared ffmpeg/ffprobe helpers for studio mixes.
 * Production Railpack images must include the `ffmpeg` apt package (see railpack.json).
 * When the binary is missing, callers can fall back to Node WAV writers and surface FFMPEG_UNAVAILABLE.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pcmToWav } from '../wav.ts';

export type MixFailCode =
  | 'FFMPEG_UNAVAILABLE'
  | 'EMPTY_TTS'
  | 'ALL_CLIPS_DECODE_FAILED'
  | 'CONCAT_FAILED'
  | 'NO_SPEECH'
  | 'CANCELLED'
  | 'UNKNOWN';

const SAMPLE_RATE = 44100;

let cachedFfmpeg: string | null | undefined;
let cachedFfprobe: string | null | undefined;

function probeBinary(candidates: Array<string | undefined>): string | null {
  for (const bin of candidates) {
    if (!bin) continue;
    try {
      const result = spawnSync(bin, ['-version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5_000,
      });
      if (result.status === 0) return bin;
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Resolve ffmpeg once per process. Null when not installed in the runtime image. */
export function resolveFfmpegBin(): string | null {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg;
  cachedFfmpeg = probeBinary([
    process.env.FFMPEG_PATH?.trim(),
    'ffmpeg',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
  ]);
  if (!cachedFfmpeg) {
    console.error(
      '[studio-mix] ffmpeg binary not found in PATH — install via railpack deploy aptPackages (ffmpeg) or set FFMPEG_PATH.',
    );
  }
  return cachedFfmpeg;
}

export function resolveFfprobeBin(): string | null {
  if (cachedFfprobe !== undefined) return cachedFfprobe;
  cachedFfprobe = probeBinary([
    process.env.FFPROBE_PATH?.trim(),
    'ffprobe',
    '/usr/bin/ffprobe',
    '/usr/local/bin/ffprobe',
  ]);
  return cachedFfprobe;
}

export function ffmpegAvailable(): boolean {
  return Boolean(resolveFfmpegBin());
}

/** Reset cached binary paths — tests only. */
export function resetFfmpegBinaryCache(): void {
  cachedFfmpeg = undefined;
  cachedFfprobe = undefined;
}

export function runFfmpeg(
  args: string[],
  signal?: AbortSignal,
): Promise<{ code: number; stderr: string }> {
  return new Promise(resolve => {
    const bin = resolveFfmpegBin();
    if (!bin) {
      resolve({ code: 127, stderr: 'ffmpeg binary not found (FFMPEG_UNAVAILABLE)' });
      return;
    }
    if (signal?.aborted) {
      resolve({ code: 1, stderr: 'aborted' });
      return;
    }
    const child = spawn(bin, ['-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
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

export function runFfprobeDurationSeconds(
  file: string,
  signal?: AbortSignal,
): Promise<number> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve(0);
      return;
    }
    const fromHeader = wavHeaderDurationSeconds(file);
    if (fromHeader > 0) {
      resolve(fromHeader);
      return;
    }
    const bin = resolveFfprobeBin();
    if (!bin) {
      resolve(0);
      return;
    }
    const child = spawn(
      bin,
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

export function runFfprobeHasAudioStream(
  file: string,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    if (wavHeaderDurationSeconds(file) > 0) {
      resolve(true);
      return;
    }
    const bin = resolveFfprobeBin();
    if (!bin) {
      resolve(false);
      return;
    }
    const child = spawn(
      bin,
      [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'csv=p=0',
        file,
      ],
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
      resolve(/audio/i.test(out));
    });
    child.on('error', () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    });
  });
}

/** Read duration from a PCM WAV header without ffprobe. */
export function wavHeaderDurationSeconds(file: string): number {
  try {
    if (!existsSync(file)) return 0;
    const buf = readFileSync(file);
    if (buf.length < 44) return 0;
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
      return 0;
    }
    let offset = 12;
    let sampleRate = 0;
    let channels = 0;
    let bitsPerSample = 0;
    let dataBytes = 0;
    while (offset + 8 <= buf.length) {
      const id = buf.toString('ascii', offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (start + size > buf.length) break;
      if (id === 'fmt ' && size >= 16) {
        channels = buf.readUInt16LE(start + 2);
        sampleRate = buf.readUInt32LE(start + 4);
        bitsPerSample = buf.readUInt16LE(start + 14);
      } else if (id === 'data') {
        dataBytes = size;
        break;
      }
      offset = start + size + (size % 2);
    }
    if (!(sampleRate > 0 && channels > 0 && bitsPerSample > 0 && dataBytes > 0)) return 0;
    const bytesPerSec = sampleRate * channels * (bitsPerSample / 8);
    if (!(bytesPerSec > 0)) return 0;
    return dataBytes / bytesPerSec;
  } catch {
    return 0;
  }
}

/** Pure-Node stereo silence WAV — used when ffmpeg lavfi is unavailable. */
export function writeSilenceWavNode(outputFile: string, durationSec = 0.35): boolean {
  try {
    const seconds = Math.max(0.05, durationSec);
    const frames = Math.floor(SAMPLE_RATE * seconds);
    // Stereo interleaved silence via mono zero PCM (pcmToWav is mono) then upmix by duplicating.
    const mono = Buffer.alloc(frames * 2);
    const monoWav = pcmToWav(mono, SAMPLE_RATE);
    // Convert mono WAV → stereo PCM WAV for mix pipeline consistency.
    const dataOffset = 44;
    const monoPcm = monoWav.subarray(dataOffset);
    const stereoPcm = Buffer.alloc(monoPcm.length * 2);
    for (let i = 0; i < frames; i++) {
      const sample = monoPcm.readInt16LE(i * 2);
      stereoPcm.writeInt16LE(sample, i * 4);
      stereoPcm.writeInt16LE(sample, i * 4 + 2);
    }
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + stereoPcm.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(2, 22); // stereo
    header.writeUInt32LE(SAMPLE_RATE, 24);
    header.writeUInt32LE(SAMPLE_RATE * 2 * 2, 28);
    header.writeUInt16LE(4, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(stereoPcm.length, 40);
    writeFileSync(outputFile, Buffer.concat([header, stereoPcm]));
    return existsSync(outputFile);
  } catch (err) {
    console.error(
      `[studio-mix] Node silence WAV failed: ${err instanceof Error ? err.message.slice(0, 120) : 'error'}`,
    );
    return false;
  }
}

/**
 * If the input is already a valid RIFF/WAV, copy it to output (optionally as-is).
 * Returns true when the output has audible duration > 0.08s.
 */
export function copyWavIfValid(inputFile: string, outputFile: string): boolean {
  try {
    const buf = readFileSync(inputFile);
    if (buf.length < 44) return false;
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
      return false;
    }
    writeFileSync(outputFile, buf);
    return wavHeaderDurationSeconds(outputFile) > 0.08;
  } catch {
    return false;
  }
}

export function summarizeFfmpegStderr(stderr: string, max = 220): string {
  const cleaned = String(stderr || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.slice(0, max);
}

export { SAMPLE_RATE as MIX_SAMPLE_RATE };
