import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  copyWavIfValid,
  ffmpegAvailable,
  MASJID_AECHO_FILTER,
  runFfmpeg,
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

  it('stream_loops seven:music:opening-hum beyond the seed clip for Roundtable', async () => {
    assert.equal(ffmpegAvailable(), true);
    const clips = Array.from({ length: 5 }, (_, i) => ({
      lineId: `rt:${i}`,
      speaker: `Speaker ${i}`,
      audioBase64: stereoToneWavBase64(0.85, 190 + i * 12),
      mimeType: 'audio/wav',
    }));
    const mix = await mixComparativeEpisode({
      clips,
      gapMs: 350,
      bedDb: -21,
      chimeDb: -15,
      cues: [
        {
          id: 'seven:music:opening-hum',
          type: 'music',
          prompt:
            'soft a cappella vocal hum with gentle duff pulse, no melodic instruments',
          durationSeconds: 1,
          beforeLineId: 'rt:0',
          label: 'Vocal & Duff Bed',
          actId: 'opening_scene',
        },
      ],
    });
    assert.equal(mix.ok, true, mix.detail);
    assert.ok(
      typeof mix.fullBedExtendedSec === 'number' && mix.fullBedExtendedSec > 3.5,
      `expected full-bed loop > seed (1s), got ${mix.fullBedExtendedSec}`,
    );
    assert.match(mix.detail, /Full-bed loop=/);
    // Speech timeline alone is already > seed; bed must have been extended to match it.
    const speechSpan =
      (mix.speechTimings.at(-1)?.offsetSec ?? 0)
      + (mix.speechTimings.at(-1)?.durationSec ?? 0);
    assert.ok(Math.abs((mix.fullBedExtendedSec ?? 0) - speechSpan) < 0.35);

    // Late speech-gap energy must remain audible (bed still present beyond 1s seed).
    const prev = mix.speechTimings[mix.speechTimings.length - 2]!;
    const last = mix.speechTimings[mix.speechTimings.length - 1]!;
    const gapStart = prev.offsetSec + prev.durationSec;
    const gapMid = gapStart + Math.max(0.05, (last.offsetSec - gapStart) / 2);
    assert.ok(gapMid > 1.2, `late gap should sit past seed clip (${gapMid})`);
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-bed-late-'));
    try {
      const master = path.join(dir, 'master.mp3');
      const slice = path.join(dir, 'late-gap.wav');
      writeFileSync(master, Buffer.from(mix.audioBase64!, 'base64'));
      const cut = await runFfmpeg([
        '-i', master,
        '-ss', String(gapMid),
        '-t', '0.12',
        '-ac', '1',
        '-ar', '44100',
        '-c:a', 'pcm_s16le',
        slice,
      ]);
      assert.equal(cut.code, 0, cut.stderr.slice(0, 160));
      const pcm = readFileSync(slice);
      let peak = 0;
      for (let i = 44; i + 1 < pcm.length; i += 2) {
        const sample = Math.abs(pcm.readInt16LE(i));
        if (sample > peak) peak = sample;
      }
      assert.ok(peak > 80, `expected audible bed in late gap, peak=${peak}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ducks full-episode opening-hum when closing-hum is also placed', async () => {
    assert.equal(ffmpegAvailable(), true);
    // Long final turn (>4s) — closing-hum must NOT anchor at last-turn start
    // (beforeLineId), or the bed handoff would silence atmosphere mid-closing.
    const clips = [
      {
        lineId: 'rt:0',
        speaker: 'Speaker 0',
        audioBase64: stereoToneWavBase64(0.7, 180),
        mimeType: 'audio/wav',
      },
      {
        lineId: 'rt:1',
        speaker: 'Speaker 1',
        audioBase64: stereoToneWavBase64(0.7, 200),
        mimeType: 'audio/wav',
      },
      {
        lineId: 'rt:2',
        speaker: 'Speaker 2',
        audioBase64: stereoToneWavBase64(0.7, 220),
        mimeType: 'audio/wav',
      },
      {
        lineId: 'rt:3',
        speaker: 'Speaker 3',
        audioBase64: stereoToneWavBase64(5.2, 240),
        mimeType: 'audio/wav',
      },
    ];
    const mix = await mixComparativeEpisode({
      clips,
      gapMs: 300,
      bedDb: -19,
      chimeDb: -15,
      cues: [
        {
          id: 'seven:music:opening-hum',
          type: 'music',
          prompt:
            'soft a cappella vocal hum with gentle duff pulse, no melodic instruments',
          durationSeconds: 1,
          beforeLineId: 'rt:0',
          label: 'Vocal & Duff Bed',
          actId: 'opening_scene',
        },
        {
          id: 'seven:music:closing-hum',
          type: 'music',
          prompt:
            'warm human vocal hum swell after closing, a cappella only',
          durationSeconds: 2,
          beforeLineId: 'rt:3',
          label: 'Vocal & Duff Bed · Outro',
          actId: 'closing',
        },
      ],
    });
    assert.equal(mix.ok, true, mix.detail);
    assert.ok(
      typeof mix.fullBedExtendedSec === 'number' && mix.fullBedExtendedSec > 2.5,
      `expected full-bed loop, got ${mix.fullBedExtendedSec}`,
    );
    assert.equal(mix.cuesUsed.some(c => c.id.includes('opening-hum')), true);
    assert.equal(mix.cuesUsed.some(c => c.id.includes('closing-hum')), true);

    const last = mix.speechTimings.at(-1)!;
    const midClosing = last.offsetSec + Math.min(2.0, last.durationSec * 0.4);
    assert.ok(
      midClosing > last.offsetSec + 0.5,
      `mid-closing probe should sit after last-turn start (${midClosing})`,
    );
    // Opening bed must still be audible mid-closing speech (before end-tail handoff).
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-bed-closing-'));
    try {
      const master = path.join(dir, 'master.mp3');
      const slice = path.join(dir, 'mid-closing.wav');
      writeFileSync(master, Buffer.from(mix.audioBase64!, 'base64'));
      const cut = await runFfmpeg([
        '-i', master,
        '-ss', String(midClosing),
        '-t', '0.12',
        '-ac', '1',
        '-ar', '44100',
        '-c:a', 'pcm_s16le',
        slice,
      ]);
      assert.equal(cut.code, 0, cut.stderr.slice(0, 160));
      const pcm = readFileSync(slice);
      let peak = 0;
      for (let i = 44; i + 1 < pcm.length; i += 2) {
        const sample = Math.abs(pcm.readInt16LE(i));
        if (sample > peak) peak = sample;
      }
      assert.ok(peak > 80, `expected audible bed mid-closing speech, peak=${peak}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not full-loop comparative cue:music:opening-hum', async () => {
    assert.equal(ffmpegAvailable(), true);
    const clips = Array.from({ length: 3 }, (_, i) => ({
      lineId: `cmp:${i}`,
      speaker: `Speaker ${i}`,
      audioBase64: stereoToneWavBase64(0.7, 200 + i * 10),
      mimeType: 'audio/wav',
    }));
    const mix = await mixComparativeEpisode({
      clips,
      gapMs: 300,
      cues: [
        {
          id: 'cue:music:opening-hum',
          type: 'music',
          prompt: 'soft vocal hum pad under comparative opening',
          durationSeconds: 1,
          beforeLineId: 'cmp:0',
          label: 'Bed: Subtle vocal hum',
          actId: 'opening_scene',
        },
      ],
    });
    assert.equal(mix.ok, true, mix.detail);
    assert.equal(mix.fullBedExtendedSec, undefined);
    assert.equal(/Full-bed loop=/.test(mix.detail), false);
  });

  it('ships railpack.json with ffmpeg deploy apt package', () => {
    const railpack = readFileSync(
      new URL('../railpack.json', import.meta.url),
      'utf8',
    );
    assert.match(railpack, /"ffmpeg"/);
    assert.match(railpack, /aptPackages/);
  });

  it('masjid aecho filter matches DD-287 Tarteel spec', () => {
    assert.equal(MASJID_AECHO_FILTER, 'aecho=0.8:0.88:45:0.28');
  });
});
