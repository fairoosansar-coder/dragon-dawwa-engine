import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  copyWavIfValid,
  ffmpegAvailable,
  wavHeaderDurationSeconds,
  writeSilenceWavNode,
} from '../src/server/audio/ffmpegTools.ts';
import { mixComparativeEpisode } from '../src/server/audio/comparativeEpisodeMix.ts';
import { pcmToWav } from '../src/server/wav.ts';

function toneWavBase64(durationSec = 0.9, hz = 220): string {
  const sampleRate = 44100;
  const samples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.05) * Math.min(1, (durationSec - t) / 0.08);
    pcm.writeInt16LE(((Math.sin(2 * Math.PI * hz * t) * 0.3 * env) * 32767) | 0, i * 2);
  }
  return pcmToWav(pcm, sampleRate).toString('base64');
}

/** Stereo PCM WAV (mix-ready layout) for copyWavIfValid bypass tests. */
function stereoToneWavBase64(durationSec = 0.9, hz = 220): string {
  const sampleRate = 44100;
  const frames = Math.floor(sampleRate * durationSec);
  const stereoPcm = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.05) * Math.min(1, (durationSec - t) / 0.08);
    const sample = ((Math.sin(2 * Math.PI * hz * t) * 0.3 * env) * 32767) | 0;
    stereoPcm.writeInt16LE(sample, i * 4);
    stereoPcm.writeInt16LE(sample, i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + stereoPcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(stereoPcm.length, 40);
  return Buffer.concat([header, stereoPcm]).toString('base64');
}

describe('ffmpeg mix tools', () => {
  it('writes Node silence WAV with readable duration without lavfi', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-silence-'));
    const out = path.join(dir, 'silence.wav');
    try {
      assert.equal(writeSilenceWavNode(out, 0.4), true);
      assert.ok(existsSync(out));
      const dur = wavHeaderDurationSeconds(out);
      assert.ok(dur > 0.35 && dur < 0.5, `expected ~0.4s silence, got ${dur}`);
      const buf = readFileSync(out);
      assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
      assert.equal(buf.readUInt16LE(22), 2); // stereo
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('copies mix-ready stereo WAV clips without requiring ffmpeg decode', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-copywav-'));
    const src = path.join(dir, 'src.wav');
    const dst = path.join(dir, 'dst.wav');
    try {
      writeFileSync(src, Buffer.from(stereoToneWavBase64(0.5), 'base64'));
      assert.equal(copyWavIfValid(src, dst), true);
      assert.ok(wavHeaderDurationSeconds(dst) > 0.4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('mixes speech from mono WAV by upmixing through ffmpeg', async () => {
    assert.equal(ffmpegAvailable(), true);
    const clips = Array.from({ length: 3 }, (_, i) => ({
      lineId: `rt:${i}`,
      speaker: `Speaker ${i}`,
      // Mono procedural-style WAV — must still mix (ffmpeg upmix path).
      audioBase64: toneWavBase64(0.55 + i * 0.02, 180 + i * 15),
      mimeType: 'audio/wav',
    }));
    const mix = await mixComparativeEpisode({ clips, cues: [] });
    assert.equal(mix.ok, true, mix.detail);
    assert.ok(mix.audioBase64 && mix.audioBase64.length > 64);
    assert.equal(mix.speechTimings.length, 3);
  });

  it('does not bypass decode for short WAV clips that need padding', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-shortwav-'));
    const src = path.join(dir, 'src.wav');
    const dst = path.join(dir, 'dst.wav');
    try {
      // Mono short tone — must not bypass (needs pad + stereo upmix).
      writeFileSync(src, Buffer.from(toneWavBase64(0.09), 'base64'));
      assert.equal(copyWavIfValid(src, dst), false);
      assert.equal(existsSync(dst), false);
      assert.ok(wavHeaderDurationSeconds(src) > 0.08);
      assert.ok(wavHeaderDurationSeconds(src) <= 0.1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not bypass decode for mono WAV cues that need stereo upmix', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-monowav-'));
    const src = path.join(dir, 'src.wav');
    const dst = path.join(dir, 'dst.wav');
    try {
      // pcmToWav produces mono — procedural beds/chimes are mono.
      writeFileSync(src, Buffer.from(toneWavBase64(0.8), 'base64'));
      assert.equal(copyWavIfValid(src, dst), false);
      assert.equal(existsSync(dst), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('mixes six valid WAV clips successfully when ffmpeg is present', async () => {
    assert.equal(ffmpegAvailable(), true, 'local CI/dev must have ffmpeg for this assertion');
    const clips = Array.from({ length: 6 }, (_, i) => ({
      lineId: `rt:${i}`,
      speaker: `Speaker ${i}`,
      audioBase64: stereoToneWavBase64(0.55 + i * 0.02, 180 + i * 15),
      mimeType: 'audio/wav',
    }));
    const mix = await mixComparativeEpisode({ clips, cues: [] });
    assert.equal(mix.ok, true, mix.detail);
    assert.ok(mix.audioBase64 && mix.audioBase64.length > 64);
    assert.equal(mix.speechTimings.length, 6);
    assert.equal(mix.failCode, undefined);
  });

  it('refuses empty TTS with EMPTY_TTS fail code', async () => {
    const clips = Array.from({ length: 6 }, (_, i) => ({
      lineId: `rt:${i}`,
      speaker: `Speaker ${i}`,
      audioBase64: '',
      mimeType: 'audio/mpeg',
    }));
    const mix = await mixComparativeEpisode({ clips, cues: [] });
    assert.equal(mix.ok, false);
    assert.equal(mix.failCode, 'EMPTY_TTS');
    assert.match(mix.detail, /EMPTY_TTS|refusing empty episode/);
  });

  it('ships railpack.json with ffmpeg deploy apt package', () => {
    const railpack = readFileSync(
      new URL('../railpack.json', import.meta.url),
      'utf8',
    );
    assert.match(railpack, /"ffmpeg"/);
    assert.match(railpack, /aptPackages/);
  });
});
