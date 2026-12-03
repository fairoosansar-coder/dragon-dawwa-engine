/**
 * ElevenLabs Sound Generation for Comparative Studio foley + halal vocal/duff beds.
 * Caches by prompt hash under persistRoot()/audio-cache/sfx|music.
 * Graceful null when key missing, endpoint unavailable, or unsubscribed.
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
  engine: 'elevenlabs-sound' | 'silence-fallback';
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

function silenceWavBase64(durationSeconds: number): string {
  // Minimal silent WAV (mono 16-bit 24kHz) — used when generation is unavailable.
  const sampleRate = 24000;
  const samples = Math.max(1, Math.floor(sampleRate * Math.min(12, Math.max(0.2, durationSeconds))));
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
  return buffer.toString('base64');
}

/**
 * Generate (or cache) a sound bed. Music/ambient prompts are forced through the
 * halal vocal+duff guardrail. Failures return a short silence fallback — never throw.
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
        };
      }
    } catch {
      /* ignore */
    }
  }

  if (!elevenlabsConfigured(apiKey())) {
    return {
      audioBase64: silenceWavBase64(durationSeconds),
      mimeType: 'audio/wav',
      cached: false,
      kind: input.kind,
      prompt,
      engine: 'silence-fallback',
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
        prompt_influence: 0.35,
      }),
      signal: input.signal,
    });
    if (!res.ok) {
      return {
        audioBase64: silenceWavBase64(durationSeconds),
        mimeType: 'audio/wav',
        cached: false,
        kind: input.kind,
        prompt,
        engine: 'silence-fallback',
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
    };
  } catch {
    return {
      audioBase64: silenceWavBase64(durationSeconds),
      mimeType: 'audio/wav',
      cached: false,
      kind: input.kind,
      prompt,
      engine: 'silence-fallback',
    };
  }
}
