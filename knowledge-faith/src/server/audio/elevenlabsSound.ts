/**
 * ElevenLabs Sound Generation for Comparative Studio foley + halal vocal/duff beds.
 * Caches by prompt hash under persistRoot()/audio-cache/sfx|music.
 * On failure: procedural audible ffmpeg-style WAV fallback (never silent atmosphere).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';
import { persistRoot } from '../persist.ts';

export type SoundBedKind = 'sfx' | 'music';

export interface SoundGenerationResult {
  audioBase64: string;
  mimeType: string;
  cached: boolean;
  kind: SoundBedKind;
  prompt: string;
  engine: 'elevenlabs-sound' | 'procedural-fallback';
  httpStatus?: number | null;
}

function apiKey(): string {
  return (
    process.env.ELEVENLABS_API_KEY
    ?? process.env.LEVENLABS_API_KEY
    ?? process.env.ELEVEN_LABS_API_KEY
    ?? ''
  ).trim();
}

function cacheDir(kind: SoundBedKind): string {
  const dir = path.join(persistRoot(), 'audio-cache', kind);
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  return dir;
}

function cachePath(kind: SoundBedKind, hash: string): string {
  return path.join(cacheDir(kind), `${hash}.bin`);
}

function hashPrompt(kind: SoundBedKind, prompt: string, durationSeconds: number): string {
  return createHash('sha256')
    .update(`el-sound|${kind}|${durationSeconds}|${prompt}`)
    .digest('hex')
    .slice(0, 32);
}

/** Hard guardrail: vocal hum + duff only — never melodic / string / wind instruments. */
export function enforceHalalVocalDuffPrompt(prompt: string): string {
  const cleaned = prompt
    .replace(/\b(guitar|piano|violin|flute|trumpet|saxophone|synth|orchestra|strings?|woodwind|brass|melody|melodic|instrumental bed)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [
    'Strictly halal Islamic atmospheric bed only:',
    'human vocal humming a cappella nasheed pad and soft frame drum duff pulse only.',
    'NO string instruments, NO wind instruments, NO melodic instruments, NO piano, NO guitar, NO synth leads.',
    'Low, soft, sparse, contemplative, under speech.',
    cleaned || 'quiet vocal hum pad with soft distant duff',
  ].join(' ');
}

/**
 * Audible procedural fallback: warm room-tone noise + soft resonant chime.
 * Never return digital silence for atmosphere cues.
 */
export function proceduralAtmosphereWavBase64(
  durationSeconds: number,
  kind: SoundBedKind = 'sfx',
): string {
  const sampleRate = 44100;
  const samples = Math.max(1, Math.floor(sampleRate * Math.min(12, Math.max(0.3, durationSeconds))));
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Simple LCG for reproducible soft noise.
  let seed = kind === 'music' ? 0xC0FFEE : 0xA5A5A5;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  const chimeHz = kind === 'music' ? 196 : 523.25; // G3 bed / C5 chime
  const pulseHz = 2.2; // soft duff-ish amplitude pulse for music beds
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const env =
      Math.min(1, t / 0.08)
      * Math.min(1, (samples / sampleRate - t) / Math.max(0.15, durationSeconds * 0.25));
    const noise = next() * (kind === 'music' ? 0.04 : 0.03);
    const tone = Math.sin(2 * Math.PI * chimeHz * t) * (kind === 'music' ? 0.05 : 0.12)
      * Math.exp(-t * (kind === 'music' ? 0.35 : 2.8));
    const pulse = kind === 'music'
      ? (0.5 + 0.5 * Math.sin(2 * Math.PI * pulseHz * t)) * 0.03 * Math.sin(2 * Math.PI * 90 * t)
      : 0;
    const sample = Math.max(-1, Math.min(1, (noise + tone + pulse) * env));
    buffer.writeInt16LE((sample * 0.7 * 32767) | 0, 44 + i * 2);
  }
  return buffer.toString('base64');
}

/**
 * Generate (or cache) a sound bed. Music/ambient prompts are forced through the
 * halal vocal+duff guardrail. Failures return an audible procedural WAV — never throw.
 */
export async function generateStudioSound(input: {
  kind: SoundBedKind;
  prompt: string;
  durationSeconds?: number;
  signal?: AbortSignal;
}): Promise<SoundGenerationResult> {
  const durationSeconds = Math.min(22, Math.max(0.4, input.durationSeconds ?? 4));
  const prompt =
    input.kind === 'music'
      ? enforceHalalVocalDuffPrompt(input.prompt)
      : input.prompt.replace(/\s+/g, ' ').trim().slice(0, 900);
  const hash = hashPrompt(input.kind, prompt, durationSeconds);
  const file = cachePath(input.kind, hash);

  if (existsSync(file)) {
    try {
      const buf = readFileSync(file);
      if (buf.length > 32) {
        return {
          audioBase64: buf.toString('base64'),
          mimeType: 'audio/mpeg',
          cached: true,
          kind: input.kind,
          prompt,
          engine: 'elevenlabs-sound',
          httpStatus: null,
        };
      }
    } catch {
      /* ignore */
    }
  }

  if (!elevenlabsConfigured(apiKey())) {
    console.warn('[comparative/sfx] ElevenLabs key missing; using procedural atmosphere fallback');
    return {
      audioBase64: proceduralAtmosphereWavBase64(durationSeconds, input.kind),
      mimeType: 'audio/wav',
      cached: false,
      kind: input.kind,
      prompt,
      engine: 'procedural-fallback',
      httpStatus: null,
    };
  }

  try {
    const res = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': apiKey(),
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: prompt,
        duration_seconds: durationSeconds,
        prompt_influence: 0.45,
      }),
      signal: input.signal,
    });
    if (!res.ok) {
      console.warn(
        `[comparative/sfx] ElevenLabs sound-generation HTTP ${res.status}; using procedural atmosphere fallback`,
      );
      return {
        audioBase64: proceduralAtmosphereWavBase64(durationSeconds, input.kind),
        mimeType: 'audio/wav',
        cached: false,
        kind: input.kind,
        prompt,
        engine: 'procedural-fallback',
        httpStatus: res.status,
      };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    try {
      writeFileSync(file, buf);
    } catch {
      /* ignore cache write */
    }
    return {
      audioBase64: buf.toString('base64'),
      mimeType: res.headers.get('content-type') || 'audio/mpeg',
      cached: false,
      kind: input.kind,
      prompt,
      engine: 'elevenlabs-sound',
      httpStatus: res.status,
    };
  } catch (err) {
    console.warn(
      `[comparative/sfx] ElevenLabs sound-generation error (${err instanceof Error ? err.message.slice(0, 120) : 'error'}); using procedural atmosphere fallback`,
    );
    return {
      audioBase64: proceduralAtmosphereWavBase64(durationSeconds, input.kind),
      mimeType: 'audio/wav',
      cached: false,
      kind: input.kind,
      prompt,
      engine: 'procedural-fallback',
      httpStatus: null,
    };
  }
}
