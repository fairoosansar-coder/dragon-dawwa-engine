/**
 * Shared ffmpeg/ffprobe helpers for studio mixes.
 * Production Railpack images must include the `ffmpeg` apt package (see railpack.json).
 * When the binary is missing, callers surface FFMPEG_UNAVAILABLE (gap/concat still need ffmpeg).
 */

import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pcmToWav } from '../wav.ts';

export type MixFailCode =
  | 'FFMPEG_UNAVAILABLE'
  | 'EMPTY_TTS'
  | 'ALL_CLIPS_DECODE_FAILED'
  | 'CONCAT_FAILED'
  | 'NO_SPEECH'
  | 'MASTER_ENCODE_FAILED'
  | 'CANCELLED'
  | 'UNKNOWN';

/** FFmpeg masjid room echo applied to Arabic ar-XA speech clips before concat. */
export const MASJID_AECHO_FILTER = 'aecho=0.8:0.88:45:0.28';

const SAMPLE_RATE = 44100;
/** Mix loop keeps clips with duration > this (seconds). */
export const MIX_MIN_SPEECH_SEC = 0.1;
/** Header peek window — enough for fmt/fact/LIST then data size without loading PCM payload. */
const WAV_HEADER_PEEK_BYTES = 12 * 1024;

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
    // PCM WAV only — ADPCM/other encodings must fall through to ffprobe.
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
    // Valid PCM WAV header implies an audio stream without probing payload.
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

/** Peek a bounded prefix of a file (never loads the full PCM payload). */
function readFilePrefix(file: string, maxBytes: number): Buffer | null {
  try {
    if (!existsSync(file)) return null;
    const fd = openSync(file, 'r');
    try {
      const buf = Buffer.alloc(maxBytes);
      const n = readSync(fd, buf, 0, maxBytes, 0);
      return n > 0 ? buf.subarray(0, n) : null;
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

export interface PcmWavHeaderInfo {
  dataOffset: number;
  dataBytes: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

/**
 * Parse an uncompressed PCM WAV header (format tag 1) from a bounded peek.
 * Returns null for ADPCM/other encodings so ffprobe/ffmpeg handle them.
 */
export function readPcmWavHeader(file: string): PcmWavHeaderInfo | null {
  try {
    const buf = readFilePrefix(file, WAV_HEADER_PEEK_BYTES);
    if (!buf || buf.length < 44) return null;
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
      return null;
    }
    let offset = 12;
    let audioFormat = 0;
    let sampleRate = 0;
    let channels = 0;
    let bitsPerSample = 0;
    let dataBytes = 0;
    let dataOffset = 0;
    while (offset + 8 <= buf.length) {
      const id = buf.toString('ascii', offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (id === 'fmt ' && size >= 16 && start + 16 <= buf.length) {
        audioFormat = buf.readUInt16LE(start);
        // Only uncompressed PCM (1). Extensible PCM (0xFFFE) and ADPCM need ffprobe.
        if (audioFormat !== 1) return null;
        channels = buf.readUInt16LE(start + 2);
        sampleRate = buf.readUInt32LE(start + 4);
        bitsPerSample = buf.readUInt16LE(start + 14);
      } else if (id === 'data') {
        dataBytes = size;
        dataOffset = start;
        break;
      }
      // Skip chunk body in the peek buffer (do not require payload to be present).
      offset = start + size + (size % 2);
      if (offset > buf.length && id !== 'data') {
        // Chunk extends past peek — if we already have fmt PCM + data size, still usable.
        break;
      }
    }
    if (audioFormat !== 1) return null;
    if (!(sampleRate > 0 && channels > 0 && bitsPerSample > 0 && dataBytes > 0)) return null;
    const bytesPerSec = sampleRate * channels * (bitsPerSample / 8);
    if (!(bytesPerSec > 0)) return null;
    return {
      dataOffset,
      dataBytes,
      durationSec: dataBytes / bytesPerSec,
      sampleRate,
      channels,
      bitsPerSample,
    };
  } catch {
    return null;
  }
}

/** Duration from PCM WAV header only; 0 when not PCM or unreadable. */
export function wavHeaderDurationSeconds(file: string): number {
  return readPcmWavHeader(file)?.durationSec ?? 0;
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
 * If the input is already mix-ready PCM stereo @ SAMPLE_RATE and long enough,
 * stream-copy it to output without decoding. Mono / odd-rate / short clips
 * return false so ffmpeg can upmix+resample (or pad) — otherwise stereo
 * adelay/amix rejects mono cues and the master falls back to speech-only.
 */
export function copyWavIfValid(
  inputFile: string,
  outputFile: string,
  minDurationSec = MIX_MIN_SPEECH_SEC,
): boolean {
  try {
    const info = readPcmWavHeader(inputFile);
    if (!info) return false;
    // Only bypass decode when already stereo 44.1 kHz PCM above the keep-threshold.
    if (info.channels !== 2 || info.sampleRate !== SAMPLE_RATE) return false;
    if (!(info.durationSec > minDurationSec)) return false;
    // Stream/OS copy — avoid buffering the full PCM payload in JS memory.
    copyFileSync(inputFile, outputFile);
    const out = readPcmWavHeader(outputFile);
    return Boolean(
      out
      && out.channels === 2
      && out.sampleRate === SAMPLE_RATE
      && out.durationSec > minDurationSec,
    );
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

/**
 * Join Google Cloud TTS MP3 frames safely. Raw Buffer.concat drops later frames
 * in toPcmWav / ffmpeg demux — use concat demuxer (copy, then re-encode fallback).
 */
export async function stitchMp3Parts(
  parts: Buffer[],
  signal?: AbortSignal,
  logPrefix = '[studio-tts]',
): Promise<Buffer | null> {
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0]!;
  if (!ffmpegAvailable()) {
    console.warn(`${logPrefix} ffmpeg unavailable — cannot stitch multi-chunk Google MP3`);
    return null;
  }
  const work = mkdtempSync(path.join(tmpdir(), 'google-mp3-'));
  try {
    const listLines: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const file = path.join(work, `p${i}.mp3`);
      writeFileSync(file, parts[i]!);
      listLines.push(`file '${file.replace(/'/g, "'\\''")}'`);
    }
    const listFile = path.join(work, 'concat.txt');
    writeFileSync(listFile, listLines.join('\n'), 'utf8');
    const out = path.join(work, 'out.mp3');
    let result = await runFfmpeg(
      ['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out],
      signal,
    );
    if (result.code !== 0 || !existsSync(out)) {
      try {
        rmSync(out, { force: true });
      } catch {
        /* ignore */
      }
      result = await runFfmpeg(
        [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listFile,
          '-c:a',
          'libmp3lame',
          '-b:a',
          '128k',
          '-ar',
          '44100',
          '-ac',
          '1',
          out,
        ],
        signal,
      );
    }
    if (result.code !== 0 || !existsSync(out)) {
      console.warn(
        `${logPrefix} MP3 stitch failed (${summarizeFfmpegStderr(result.stderr, 160)})`,
      );
      return null;
    }
    return readFileSync(out);
  } finally {
    try {
      rmSync(work, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/**
 * Apply masjid spatial reverb (`aecho=0.8:0.88:45:0.28`) to a stereo PCM WAV.
 * Returns false when ffmpeg is unavailable or the filter fails (caller keeps dry).
 */
export async function applyMasjidAecho(
  inputWav: string,
  outputWav: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!ffmpegAvailable()) return false;
  if (!existsSync(inputWav)) return false;
  const result = await runFfmpeg(
    [
      '-i',
      inputWav,
      '-af',
      MASJID_AECHO_FILTER,
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      '-c:a',
      'pcm_s16le',
      outputWav,
    ],
    signal,
  );
  return result.code === 0 && existsSync(outputWav);
}

export { SAMPLE_RATE as MIX_SAMPLE_RATE };
