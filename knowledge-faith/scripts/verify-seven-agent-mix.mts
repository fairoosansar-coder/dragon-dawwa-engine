import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { mixComparativeEpisode } from '../src/server/audio/comparativeEpisodeMix.ts';
import { buildGuaranteedSevenAgentStudioCues } from '../src/shared/research/sevenAgentStudioCues.ts';
import { stampRoundtableChapters, type RoundtableTurn } from '../src/shared/sevenAgentTypes.ts';

function sineWavBase64(durationSec = 1.2, hz = 180): string {
  const sampleRate = 44100;
  const samples = Math.floor(sampleRate * durationSec);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.05) * Math.min(1, (durationSec - t) / 0.08);
    const sample = Math.sin(2 * Math.PI * hz * t) * 0.35 * env;
    buf.writeInt16LE((sample * 32767) | 0, 44 + i * 2);
  }
  return buf.toString('base64');
}

function ffprobe(file: string): Promise<{ duration: number; meanVolume: string; maxVolume: string }> {
  return new Promise(resolve => {
    const child = spawn(
      'ffmpeg',
      ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let err = '';
    child.stderr.on('data', (c: Buffer) => {
      err += c.toString('utf8');
    });
    child.on('close', () => {
      const mean = err.match(/mean_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? 'n/a';
      const max = err.match(/max_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? 'n/a';
      const m = err.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
      const dur = m
        ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
        : 0;
      resolve({ duration: dur, meanVolume: mean, maxVolume: max });
    });
  });
}

const turns: RoundtableTurn[] = stampRoundtableChapters([
  {
    speaker: 'Brother Feroz (Host)',
    role: 'Host',
    voiceProfile: 'tariq',
    text: 'Opening scene about a sudden trial.',
  },
  {
    speaker: 'Dr. Tariq al-Mansoor',
    role: 'Hadith',
    voiceProfile: 'tariq',
    text: 'Scriptural evidence from the hadith corpus.',
  },
  {
    speaker: 'Shaykh Farhan al-Rashed',
    role: 'Fiqh',
    voiceProfile: 'yusuf',
    text: 'Jurisprudence and hikmah application.',
  },
  {
    speaker: 'Dr. Zainab al-Mubarak',
    role: 'Science',
    voiceProfile: 'noor',
    text: 'Modern science foresight without replacing revelation.',
  },
  {
    speaker: 'Brother Feroz (Host)',
    role: 'Host',
    voiceProfile: 'tariq',
    text: 'Closing synthesis for the listener.',
  },
]);

const cues = buildGuaranteedSevenAgentStudioCues(turns);
const clips = turns.map((t, i) => ({
  lineId: t.id || `rt:${i}`,
  speaker: t.speaker,
  audioBase64: sineWavBase64(1.1 + i * 0.05, 160 + i * 20),
  mimeType: 'audio/wav',
}));

const mix = await mixComparativeEpisode({ clips, cues });
console.log(
  JSON.stringify(
    {
      ok: mix.ok,
      engine: mix.engine,
      cuesUsed: mix.cuesUsed,
      speechTimings: mix.speechTimings,
      detail: mix.detail,
    },
    null,
    2,
  ),
);
if (!mix.ok || !mix.audioBase64) process.exit(1);
if (!Array.isArray(mix.speechTimings) || mix.speechTimings.length !== clips.length) {
  console.error('FAIL: expected per-clip speechTimings');
  process.exit(1);
}
if (!(mix.speechTimings[0]!.offsetSec === 0)) {
  console.error('FAIL: first clip should start at 0');
  process.exit(1);
}

const outDir = '/opt/cursor/artifacts';
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'seven-agent-roundtable-mix-verify.mp3');
writeFileSync(outFile, Buffer.from(mix.audioBase64, 'base64'));

const stats = await ffprobe(outFile);
console.log('ffprobe:', stats);
const mean = Number(stats.meanVolume);
if (!(stats.duration > 4)) {
  console.error('FAIL: mix too short');
  process.exit(1);
}
if (!(Number.isFinite(mean) && mean > -45 && mean < -5)) {
  console.error('FAIL: unexpected mean volume (expected audible mix, not silence)');
  process.exit(1);
}
if (mix.cuesUsed.length < 3) {
  console.error('FAIL: expected multiple cues mixed');
  process.exit(1);
}
console.log('PASS: intro/outro beds and transition cues audibly mixed →', outFile);
