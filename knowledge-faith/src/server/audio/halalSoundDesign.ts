/**
 * Halal goosebump sound-design stem library for Card A Bayan, Card B Roundtable,
 * and Agents 01–07 solo cards.
 *
 * Strictly instrument-free: human a cappella vocal harmonies, single-sided Duff
 * frame drums, natural environmental textures, spatial reverb only.
 * Zero strings / wind / electronic instruments.
 *
 * Generation: ElevenLabs Sound Effects `v1/sound-generation` once per stem,
 * then reuse from disk cache (persistRoot audio-cache). Procedural Web Audio /
 * FFmpeg-style WAV DSP when ElevenLabs is unavailable — never invent API keys.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { elevenlabsConfigured } from '../elevenlabsTts.ts';
import { persistRoot } from '../persist.ts';
import {
  enforceHalalVocalDuffPrompt,
  generateStudioSound,
} from './elevenlabsSound.ts';
import { ffmpegAvailable, runFfmpeg } from './ffmpegTools.ts';
import type { ReverenceWindow } from '../../shared/research/halalCueMarkers.ts';

/** Named stems required by the goosebump brief. */
export type HalalStemId =
  | 'bayan_intro_swell'
  | 'bayan_vocal_pad_loop'
  | 'bayan_climax_choir_swell'
  | 'podcast_hook_pulse'
  | 'podcast_transition_whoosh'
  | 'arabic_revelation_aura'
  | 'agent_01_stinger'
  | 'agent_02_stinger'
  | 'agent_03_stinger'
  | 'agent_04_stinger'
  | 'agent_05_stinger'
  | 'agent_06_stinger'
  | 'agent_07_stinger';

export type {
  StudioCueMarker as HalalCueMarker,
  StudioCueMarkerKind as HalalCueMarkerKind,
  ReverenceWindow,
} from '../../shared/research/halalCueMarkers.ts';
export {
  activeHalalCueMarker,
  buildHalalCueMarkers,
} from '../../shared/research/halalCueMarkers.ts';

export interface HalalStemSpec {
  id: HalalStemId;
  fileName: string;
  durationSeconds: number;
  /** Prefer seamless loop generation for beds. */
  seamlessLoop?: boolean;
  kind: 'sfx' | 'music';
  prompt: string;
  /** Procedural recipe seed for deterministic offline fallback. */
  proceduralSeed: number;
  /** Agent seat when this is a signature stinger. */
  agentSeat?: '01' | '02' | '03' | '04' | '05' | '06' | '07';
}

export interface HalalStemResult {
  id: HalalStemId;
  fileName: string;
  audioBase64: string;
  mimeType: string;
  durationSeconds: number;
  cached: boolean;
  engine: 'elevenlabs-sound' | 'procedural-fallback' | 'disk-cache' | 'public-stem';
  absolutePath: string | null;
}

/** Bumped when procedural DSP floor / public-stem seed changes (invalidate quiet caches). */
const STEM_CACHE_VERSION = 'halal-goosebump-v2-d2a2';

/** D2 ≈ 73.42 Hz · A2 ≈ 110 Hz — audible a cappella drone under speech. */
export const HALAL_DRONE_D2_HZ = 73.42;
export const HALAL_DRONE_A2_HZ = 110;
/** Duff pulse tempos (BPM) used by procedural beds. */
export const HALAL_DUFF_BPM_SLOW = 58;
export const HALAL_DUFF_BPM_HOOK = 84;

export const HALAL_STEM_SPECS: readonly HalalStemSpec[] = [
  {
    id: 'bayan_intro_swell',
    fileName: 'bayan_intro_swell.mp3',
    durationSeconds: 3,
    kind: 'sfx',
    proceduralSeed: 0xb401,
    prompt:
      'soft reverent a cappella human vocal harmony swell rising gently over three seconds, single distant duff frame-drum heartbeat under breath, warm masjid spatial reverb only, no string instruments, no wind instruments, no electronic instruments, no melody lead',
  },
  {
    id: 'bayan_vocal_pad_loop',
    fileName: 'bayan_vocal_pad_loop.mp3',
    durationSeconds: 16,
    seamlessLoop: true,
    kind: 'music',
    proceduralSeed: 0xb416,
    prompt:
      'seamless looping soft a cappella human vocal humming pad with gentle slow single-sided duff frame-drum pulse, contemplative under-speech bed, natural room air, spatial reverb only, no strings, no winds, no synth, no melodic instruments, loopable with matched start and end',
  },
  {
    id: 'bayan_climax_choir_swell',
    fileName: 'bayan_climax_choir_swell.mp3',
    durationSeconds: 6,
    kind: 'music',
    proceduralSeed: 0xb4c1,
    prompt:
      'goosebump a cappella human choir harmony swell lasting six seconds, layered soft nasal vocal pads without lyrics, distant single duff pulse, deep masjid spatial reverb, no string or wind or electronic instruments',
  },
  {
    id: 'podcast_hook_pulse',
    fileName: 'podcast_hook_pulse.mp3',
    durationSeconds: 8,
    kind: 'sfx',
    proceduralSeed: 0xd0d8,
    prompt:
      'eight-second opening podcast hook pulse of soft human vocal hum pulses and single-sided duff frame-drum heartbeats building curiosity, natural room tone, spatial reverb only, no strings, no winds, no electronic instruments',
  },
  {
    id: 'podcast_transition_whoosh',
    fileName: 'podcast_transition_whoosh.mp3',
    durationSeconds: 1.4,
    kind: 'sfx',
    proceduralSeed: 0xd014,
    prompt:
      'one point four second soft cloth-and-air transition whoosh of natural environmental texture with faint human breath and tiny duff brush, no string instruments, no wind instruments, no electronic swoosh synth',
  },
  {
    id: 'arabic_revelation_aura',
    fileName: 'arabic_revelation_aura.mp3',
    durationSeconds: 2,
    kind: 'sfx',
    proceduralSeed: 0xa2a2,
    prompt:
      'two-second sacred Arabic revelation aura of soft a cappella vocal air and distant masjid room resonance, extremely gentle, no drums loud, no string or wind or electronic instruments, reverence only',
  },
  {
    id: 'agent_01_stinger',
    fileName: 'agent_01_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '01',
    proceduralSeed: 0xa601,
    prompt:
      'one point two second Agent 01 Qur\'an Tafsir signature stinger: soft parchment page breath, faint a cappella hum halo, warm spatial reverb, no instruments',
  },
  {
    id: 'agent_02_stinger',
    fileName: 'agent_02_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '02',
    proceduralSeed: 0xa602,
    prompt:
      'one point two second Agent 02 Hadith Sunnah signature stinger: quiet manuscript seal tap with soft single duff brush and low vocal hum, no melodic instruments',
  },
  {
    id: 'agent_03_stinger',
    fileName: 'agent_03_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '03',
    proceduralSeed: 0xa603,
    prompt:
      'one point two second Agent 03 Isnad Rijal signature stinger: precise soft wooden pulse chain of three tiny duff taps under breathy vocal air, no strings',
  },
  {
    id: 'agent_04_stinger',
    fileName: 'agent_04_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '04',
    proceduralSeed: 0xa604,
    prompt:
      'one point two second Agent 04 Fiqh Usul signature stinger: measured deep a cappella hum pillar with one soft duff heart, scholarly room tone, no winds',
  },
  {
    id: 'agent_05_stinger',
    fileName: 'agent_05_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '05',
    proceduralSeed: 0xa605,
    prompt:
      'one point two second Agent 05 Maqasid Arabic signature stinger: soft linguistic breath texture and gentle vocal vowel bloom in spatial reverb, no electronic instruments',
  },
  {
    id: 'agent_06_stinger',
    fileName: 'agent_06_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '06',
    proceduralSeed: 0xa606,
    prompt:
      'one point two second Agent 06 Modern Science signature stinger: clear crystalline room-tone pulse with soft a cappella overtone shimmer, natural only, no synth leads',
  },
  {
    id: 'agent_07_stinger',
    fileName: 'agent_07_stinger.mp3',
    durationSeconds: 1.2,
    kind: 'sfx',
    agentSeat: '07',
    proceduralSeed: 0xa607,
    prompt:
      'one point two second Agent 07 Bayan Master signature stinger: warm multi-voice a cappella amen-like hum swell with distant single duff, masjid reverb, no strings or winds',
  },
] as const;

const STEM_BY_ID = new Map(HALAL_STEM_SPECS.map(s => [s.id, s]));

export function halalStemSpec(id: HalalStemId): HalalStemSpec {
  const spec = STEM_BY_ID.get(id);
  if (!spec) throw new Error(`Unknown halal stem: ${id}`);
  return spec;
}

export function agentStingerId(seat: '01' | '02' | '03' | '04' | '05' | '06' | '07'): HalalStemId {
  return `agent_${seat}_stinger` as HalalStemId;
}

function apiKey(): string {
  return (
    process.env.ELEVENLABS_API_KEY
    ?? process.env.LEVENLABS_API_KEY
    ?? process.env.ELEVEN_LABS_API_KEY
    ?? ''
  ).trim();
}

function stemCacheDir(): string {
  const dir = path.join(persistRoot(), 'audio-cache', 'halal-stems', STEM_CACHE_VERSION);
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  return dir;
}

export function halalStemCachePath(id: HalalStemId): string {
  return path.join(stemCacheDir(), halalStemSpec(id).fileName);
}

function metaPath(id: HalalStemId): string {
  return `${halalStemCachePath(id)}.meta.json`;
}

/** Hard strip of non-halal instrument vocabulary from any stem prompt. */
export function enforceHalalGoosebumpPrompt(prompt: string): string {
  return enforceHalalVocalDuffPrompt(
    prompt
      .replace(/\b(orchestra|synth(?:hesizer)?|electronic|bassline|pad lead|lead guitar)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

/**
 * Resolve `public/audio/stems/<file>` when present (repo seed or deploy bake).
 * Prefers exact fileName, then `.wav` sibling.
 */
export function publicHalalStemPath(id: HalalStemId): string | null {
  const spec = halalStemSpec(id);
  const roots = [
    path.join(process.cwd(), 'public', 'audio', 'stems'),
    path.join(process.cwd(), 'knowledge-faith', 'public', 'audio', 'stems'),
  ];
  const names = [
    spec.fileName,
    spec.fileName.replace(/\.mp3$/i, '.wav'),
    `${id}.wav`,
    `${id}.mp3`,
  ];
  for (const root of roots) {
    for (const name of names) {
      const candidate = path.join(root, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function readPublicHalalStem(id: HalalStemId): HalalStemResult | null {
  const cachedPath = publicHalalStemPath(id);
  if (!cachedPath) return null;
  try {
    const buf = readFileSync(cachedPath);
    if (buf.length <= 64) return null;
    const isWav = cachedPath.endsWith('.wav');
    const spec = halalStemSpec(id);
    return {
      id,
      fileName: isWav ? spec.fileName.replace(/\.mp3$/i, '.wav') : spec.fileName,
      audioBase64: buf.toString('base64'),
      mimeType: isWav ? 'audio/wav' : 'audio/mpeg',
      durationSeconds: spec.durationSeconds,
      cached: true,
      engine: 'public-stem',
      absolutePath: cachedPath,
    };
  } catch {
    return null;
  }
}

/**
 * Procedural halal stem: D2/A2 a cappella drone + 58/84 BPM Duff pulse.
 * Loops are phase-closed (integer cycles) so 16s beds can seamless-loop.
 * Amplitude floor is high enough to stay audible after −19 dB bed gain.
 */
export function proceduralHalalStemWavBase64(
  spec: Pick<HalalStemSpec, 'durationSeconds' | 'seamlessLoop' | 'proceduralSeed' | 'kind' | 'id'>,
): string {
  const sampleRate = 44100;
  const duration = Math.max(0.35, Math.min(22, spec.durationSeconds));
  const samples = Math.max(1, Math.floor(sampleRate * duration));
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

  let seed = (spec.proceduralSeed >>> 0) || 0xA11AA;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  const bpm =
    spec.id.includes('hook') || spec.id.includes('climax') || spec.id.includes('intro')
      ? HALAL_DUFF_BPM_HOOK
      : HALAL_DUFF_BPM_SLOW;
  // Integer cycles across `duration` so seamlessLoop beds do not click at the seam.
  const d2Hz = Math.max(1, Math.round(duration * HALAL_DRONE_D2_HZ)) / duration;
  const a2Hz = Math.max(1, Math.round(duration * HALAL_DRONE_A2_HZ)) / duration;
  const pulseHz = Math.max(1, Math.round(duration * (bpm / 60))) / duration;
  const duffBase = 58 + (spec.proceduralSeed % 11);
  const duffHz = Math.max(1, Math.round(duration * duffBase)) / duration;
  const colorHz = Math.max(1, Math.round(duration * (spec.id.includes('whoosh') ? 55 : 92))) / duration;

  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    // Seamless loops must not bake edge fades — mixers afade the episode bed once.
    const fadeIn = spec.seamlessLoop
      ? 1
      : Math.min(1, t / Math.min(0.25, duration * 0.12));
    const fadeOut = spec.seamlessLoop
      ? 1 // phase-closed loop — keep level; endpoints match via integer cycles
      : Math.min(1, (duration - t) / Math.min(0.35, duration * 0.2));
    const env = fadeIn * fadeOut;

    const fifthHz = Math.max(1, Math.round(duration * colorHz * 1.5)) / duration;
    const drone =
      Math.sin(2 * Math.PI * d2Hz * t) * 0.22
      + Math.sin(2 * Math.PI * a2Hz * t) * 0.18
      + Math.sin(2 * Math.PI * colorHz * t) * 0.07
      + Math.sin(2 * Math.PI * fifthHz * t) * 0.045;
    // Noise breaks loop phase continuity — keep it off seamless beds.
    const air = spec.seamlessLoop ? 0 : next() * 0.022;
    const beatPhase = t % (1 / pulseHz);
    const duffPulse = Math.exp(-(beatPhase * (spec.id.includes('whoosh') ? 14 : 8)));
    const duff =
      Math.sin(2 * Math.PI * duffHz * t)
      * duffPulse
      * (spec.id.includes('aura') ? 0.03 : 0.14);
    const whoosh =
      spec.id.includes('whoosh')
        ? next() * 0.08 * Math.sin(Math.PI * (t / duration))
        : 0;
    const sample = Math.max(-1, Math.min(1, (drone + air + duff + whoosh) * env));
    buffer.writeInt16LE((sample * 0.92 * 32767) | 0, 44 + i * 2);
  }
  return buffer.toString('base64');
}

async function maybeEncodeMp3(wavBase64: string, outFile: string): Promise<{ mime: string; b64: string } | null> {
  if (!ffmpegAvailable()) return null;
  const wavPath = `${outFile}.tmp.wav`;
  try {
    writeFileSync(wavPath, Buffer.from(wavBase64, 'base64'));
    const result = await runFfmpeg([
      '-y',
      '-i',
      wavPath,
      '-ac',
      '2',
      '-ar',
      '44100',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      outFile,
    ]);
    if (result.code !== 0 || !existsSync(outFile)) return null;
    return { mime: 'audio/mpeg', b64: readFileSync(outFile).toString('base64') };
  } catch {
    return null;
  } finally {
    try {
      if (existsSync(wavPath)) unlinkSync(wavPath);
    } catch {
      /* ignore */
    }
  }
}

/** In-flight ElevenLabs/named-cache generation — coalesce concurrent mixer calls per id. */
const halalStemInFlight = new Map<string, Promise<HalalStemResult>>();

function readHalalStemDiskCache(id: HalalStemId): HalalStemResult | null {
  const spec = halalStemSpec(id);
  const file = halalStemCachePath(id);
  const metaFile = metaPath(id);
  const wavFile = file.replace(/\.mp3$/i, '.wav');
  const wavMeta = metaFile.replace(/\.mp3\.meta\.json$/i, '.wav.meta.json');
  const cachedPath = existsSync(file) ? file : existsSync(wavFile) ? wavFile : null;
  if (!cachedPath) return null;
  try {
    const buf = readFileSync(cachedPath);
    if (buf.length <= 64) return null;
    const isWav = cachedPath.endsWith('.wav');
    let mimeType = isWav ? 'audio/wav' : 'audio/mpeg';
    const tryMeta = isWav ? wavMeta : metaFile;
    try {
      const meta = JSON.parse(readFileSync(tryMeta, 'utf8')) as { mimeType?: string };
      if (meta.mimeType) mimeType = meta.mimeType;
    } catch {
      /* keep extension default */
    }
    return {
      id,
      fileName: isWav ? spec.fileName.replace(/\.mp3$/i, '.wav') : spec.fileName,
      audioBase64: buf.toString('base64'),
      mimeType,
      durationSeconds: spec.durationSeconds,
      cached: true,
      engine: 'disk-cache',
      absolutePath: cachedPath,
    };
  } catch {
    return null;
  }
}

/** Ephemeral procedural audio — never writes the shared named-stem cache. */
function ephemeralProceduralStem(id: HalalStemId): HalalStemResult {
  const spec = halalStemSpec(id);
  const wavB64 = proceduralHalalStemWavBase64(spec);
  return {
    id,
    fileName: spec.fileName.replace(/\.mp3$/i, '.wav'),
    audioBase64: wavB64,
    mimeType: 'audio/wav',
    durationSeconds: spec.durationSeconds,
    cached: false,
    engine: 'procedural-fallback',
    absolutePath: null,
  };
}

/**
 * Ensure a named stem exists on disk (generate once, then reuse).
 * Prefer ElevenLabs; fall back to procedural DSP. Never invent paid API keys.
 *
 * `preferProcedural` (HTTP stem route): serve disk cache when present, otherwise
 * return ephemeral procedural audio and never poison the shared ElevenLabs cache.
 *
 * Coalesced mixer generation ignores per-caller AbortSignals so one cancelled
 * mix cannot return procedural fallback to other waiters or skip the cache write.
 */
export async function ensureHalalStem(
  id: HalalStemId,
  options?: { signal?: AbortSignal; forceRefresh?: boolean; preferProcedural?: boolean },
): Promise<HalalStemResult> {
  if (options?.signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  // HTTP / smoke path: reuse real cache if mixers already filled it; never write procedural.
  if (options?.preferProcedural) {
    if (!options.forceRefresh) {
      const cached = readHalalStemDiskCache(id);
      if (cached) return cached;
      const fromPublic = readPublicHalalStem(id);
      if (fromPublic) return fromPublic;
    }
    return ephemeralProceduralStem(id);
  }

  if (!options?.forceRefresh) {
    const cached = readHalalStemDiskCache(id);
    if (cached) return cached;
    // Repo / deploy seed under public/audio/stems — use when disk cache is cold.
    const fromPublic = readPublicHalalStem(id);
    if (fromPublic) return fromPublic;
  }

  const inflightKey = String(id);
  let pending = options?.forceRefresh ? undefined : halalStemInFlight.get(inflightKey);
  if (!pending) {
    // Shared generation must not take a caller AbortSignal — aborting one waiter
    // must not poison siblings with uncached procedural audio.
    pending = ensureHalalStemGenerateAndCache(id).finally(() => {
      if (halalStemInFlight.get(inflightKey) === pending) {
        halalStemInFlight.delete(inflightKey);
      }
    });
    if (!options?.forceRefresh) {
      halalStemInFlight.set(inflightKey, pending);
    }
  }

  const result = await pending;
  if (options?.signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }
  return result;
}

/** Generate stem and persist to the shared named-stem cache (mixer path only). */
async function ensureHalalStemGenerateAndCache(id: HalalStemId): Promise<HalalStemResult> {
  const spec = halalStemSpec(id);
  const file = halalStemCachePath(id);
  const metaFile = metaPath(id);

  const prompt = enforceHalalGoosebumpPrompt(spec.prompt);
  const promptHash = createHash('sha256')
    .update(`${STEM_CACHE_VERSION}|${id}|${prompt}|${spec.durationSeconds}`)
    .digest('hex')
    .slice(0, 16);

  if (elevenlabsConfigured(apiKey())) {
    // Bound shared generation so a stalled ElevenLabs request cannot pin
    // `halalStemInFlight` forever — timeout falls through to procedural + cache.
    const generated = await generateStudioSound({
      kind: spec.kind,
      prompt,
      durationSeconds: spec.durationSeconds,
      signal: AbortSignal.timeout(45_000),
    });
    if (generated.engine === 'elevenlabs-sound' && generated.audioBase64.length > 64) {
      const buf = Buffer.from(generated.audioBase64, 'base64');
      try {
        writeFileSync(file, buf);
        writeFileSync(
          metaFile,
          JSON.stringify({
            id,
            promptHash,
            mimeType: generated.mimeType,
            engine: generated.engine,
            cachedAt: new Date().toISOString(),
          }),
          'utf8',
        );
      } catch {
        /* ignore */
      }
      return {
        id,
        fileName: spec.fileName,
        audioBase64: generated.audioBase64,
        mimeType: generated.mimeType,
        durationSeconds: spec.durationSeconds,
        cached: generated.cached,
        engine: 'elevenlabs-sound',
        absolutePath: existsSync(file) ? file : null,
      };
    }
  }

  // Mixer procedural fallback — persist so later HTTP preferProcedural can reuse.
  const wavB64 = proceduralHalalStemWavBase64(spec);
  const encoded = await maybeEncodeMp3(wavB64, file);
  if (encoded) {
    try {
      writeFileSync(
        metaFile,
        JSON.stringify({
          id,
          promptHash,
          mimeType: encoded.mime,
          engine: 'procedural-fallback',
          cachedAt: new Date().toISOString(),
        }),
        'utf8',
      );
    } catch {
      /* ignore */
    }
    return {
      id,
      fileName: spec.fileName,
      audioBase64: encoded.b64,
      mimeType: encoded.mime,
      durationSeconds: spec.durationSeconds,
      cached: false,
      engine: 'procedural-fallback',
      absolutePath: file,
    };
  }

  const wavFile = file.replace(/\.mp3$/i, '.wav');
  try {
    writeFileSync(wavFile, Buffer.from(wavB64, 'base64'));
    writeFileSync(
      metaFile.replace(/\.mp3\.meta\.json$/i, '.wav.meta.json'),
      JSON.stringify({
        id,
        promptHash,
        mimeType: 'audio/wav',
        engine: 'procedural-fallback',
        cachedAt: new Date().toISOString(),
      }),
      'utf8',
    );
  } catch {
    /* ignore */
  }

  return {
    id,
    fileName: spec.fileName.replace(/\.mp3$/i, '.wav'),
    audioBase64: wavB64,
    mimeType: 'audio/wav',
    durationSeconds: spec.durationSeconds,
    cached: false,
    engine: 'procedural-fallback',
    absolutePath: existsSync(wavFile) ? wavFile : null,
  };
}

/** Warm all catalog stems (once-per-stem). Safe for CI with procedural fallback. */
export async function ensureAllHalalStems(signal?: AbortSignal): Promise<HalalStemResult[]> {
  const out: HalalStemResult[] = [];
  for (const spec of HALAL_STEM_SPECS) {
    if (signal?.aborted) break;
    out.push(await ensureHalalStem(spec.id, { signal }));
  }
  return out;
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Merge Arabic windows whose pre/post fade envelopes would overlap so the
 * recovery ramp of an earlier window cannot fight the next recitation duck.
 */
export function mergeReverenceWindows(
  windows: readonly ReverenceWindow[],
  preFadeSec = 0.4,
  postFadeSec = 0.5,
): ReverenceWindow[] {
  const sorted = windows
    .filter((w) => Number.isFinite(w.startSec) && Number.isFinite(w.endSec) && w.endSec > w.startSec)
    .map((w) => ({ startSec: w.startSec, endSec: w.endSec }))
    .sort((a, b) => a.startSec - b.startSec);
  if (!sorted.length) return [];
  const out: ReverenceWindow[] = [{ ...sorted[0]! }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = out[out.length - 1]!;
    // Merge when next pre-fade would begin before previous post-fade ends.
    if (cur.startSec - preFadeSec <= last.endSec + postFadeSec) {
      last.endSec = Math.max(last.endSec, cur.endSec);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

/**
 * FFmpeg volume expression: bed ducks to reverenceLinear beginning 400ms before
 * each Arabic window and recovers 500ms after. When `outsideExpr` is set (e.g.
 * opening-hook duck), that expression is used only outside reverence envelopes —
 * Qur'an/Hadith silence always wins over the hook level.
 */
export function buildReverenceVolumeExpression(
  windows: readonly ReverenceWindow[],
  bedDb: number,
  reverenceDb = -48,
  preFadeSec = 0.4,
  postFadeSec = 0.5,
  outsideExpr?: string,
): string {
  const bed = dbToLinear(bedDb);
  const rev = dbToLinear(reverenceDb);
  const merged = mergeReverenceWindows(windows, preFadeSec, postFadeSec);
  const outside = outsideExpr && outsideExpr.trim() ? outsideExpr : bed.toFixed(6);
  if (!merged.length) return outside;

  // Nested if() chain evaluated per-frame.
  // Pre-fade ramps from the *outside* level (hook or bed) into reverence so a
  // hook-window Arabic clip still reaches −48 dB instead of staying at hook duck.
  let expr = outside;
  for (let i = merged.length - 1; i >= 0; i--) {
    const w = merged[i]!;
    const pre0 = Math.max(0, w.startSec - preFadeSec);
    const pre1 = Math.max(pre0, w.startSec);
    const post0 = Math.max(w.endSec, w.startSec);
    const post1 = post0 + postFadeSec;
    const preDur = Math.max(0.001, pre1 - pre0);
    const postDur = Math.max(0.001, post1 - post0);
    const outsideNum = Number(outside);
    const outsideIsConst = Number.isFinite(outsideNum);
    const outsideTerm = outsideIsConst ? outsideNum.toFixed(6) : `(${outside})`;
    const preRamp = `${outsideTerm}+(${rev}-${outsideTerm})*((t-${pre0.toFixed(3)})/${preDur.toFixed(3)})`;
    const postRamp = `${rev.toFixed(6)}+(${outsideTerm}-${rev.toFixed(6)})*((t-${post0.toFixed(3)})/${postDur.toFixed(3)})`;
    expr =
      `if(between(t\\,${pre0.toFixed(3)}\\,${pre1.toFixed(3)})\\,${preRamp}\\,` +
      `if(between(t\\,${pre1.toFixed(3)}\\,${post0.toFixed(3)})\\,${rev.toFixed(6)}\\,` +
      `if(between(t\\,${post0.toFixed(3)}\\,${post1.toFixed(3)})\\,${postRamp}\\,${expr})))`;
  }
  return expr;
}

/**
 * Climax pad boost: last 15% of episode gains +4.5 dB relative to bed,
 * then 2.5s fade-out to silence at the end.
 */
export function buildClimaxPadVolumeExpression(
  totalDurationSec: number,
  bedDb: number,
  climaxBoostDb = 4.5,
  fadeOutSec = 2.5,
  climaxPortion = 0.15,
): { expr: string; climaxStartSec: number; fadeOutStartSec: number } {
  const bed = dbToLinear(bedDb);
  const climax = dbToLinear(bedDb + climaxBoostDb);
  const climaxStart = Math.max(0, totalDurationSec * (1 - climaxPortion));
  const fadeOutStart = Math.max(climaxStart, totalDurationSec - fadeOutSec);
  const riseDur = Math.max(0.001, fadeOutStart - climaxStart);
  const fallDur = Math.max(0.001, totalDurationSec - fadeOutStart);
  const rise = `${bed}+(${climax}-${bed})*((t-${climaxStart.toFixed(3)})/${riseDur.toFixed(3)})`;
  const fall = `${climax}+(0-${climax})*((t-${fadeOutStart.toFixed(3)})/${fallDur.toFixed(3)})`;
  const expr =
    `if(lt(t\\,${climaxStart.toFixed(3)})\\,${bed.toFixed(6)}\\,` +
    `if(lt(t\\,${fadeOutStart.toFixed(3)})\\,${rise}\\,` +
    `if(lt(t\\,${totalDurationSec.toFixed(3)})\\,${fall}\\,0)))`;
  return { expr, climaxStartSec: climaxStart, fadeOutStartSec: fadeOutStart };
}

export function isArabicBayanSegmentId(segmentId: string): boolean {
  return /:ar\d*$/i.test(segmentId) || /:arabic/i.test(segmentId);
}

export function containsArabicScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text || '');
}
