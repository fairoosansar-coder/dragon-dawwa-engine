/**
 * Comparative Studio mastering: TTS lines + foley SFX + ducked vocal/duff bed via ffmpeg.
 * Loudness target ≈ −16 LUFS. Gaps 250–450ms between speakers.
 * All speech is normalized to the same PCM format before concat so mixed-rate
 * MP3/WAV clips do not collapse to the first line.
 */

import { createHash } from 'node:crypto';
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
import type {
  ComparativeStudioCue,
  StudioCueMarker,
} from '../../shared/research/comparative.ts';
import { persistRoot } from '../persist.ts';
import { generateStudioSound } from './elevenlabsSound.ts';
import {
  buildClimaxPadVolumeExpression,
  buildHalalCueMarkers,
  buildReverenceVolumeExpression,
  ensureHalalStem,
  type HalalStemId,
  type ReverenceWindow,
} from './halalSoundDesign.ts';
import {
  MIX_SAMPLE_RATE as SAMPLE_RATE,
  type MixFailCode,
  applyMasjidAecho,
  copyWavIfValid,
  ffmpegAvailable,
  runFfmpeg,
  runFfprobeDurationSeconds,
  runFfprobeHasAudioStream,
  summarizeFfmpegStderr,
  writeSilenceWavNode,
} from './ffmpegTools.ts';
import {
  resolveTurnGapMs,
  TURN_GAP_AFTER_QURAN_MS,
  TURN_GAP_SAME_SPEAKER_MS,
  TURN_GAP_SPEAKER_CHANGE_MS,
} from '../../shared/research/ttsBatching.ts';

export interface MixSpeechClip {
  lineId: string;
  speaker: string;
  audioBase64: string;
  mimeType?: string;
  /** ar-XA revelation clip — triggers reverence duck + masjid aura. */
  kind?: 'arabic' | 'vernacular';
  /**
   * Silence after this clip before the next (ms). When omitted, mixer uses
   * `gapMs` / variable turn-gap schedule (180 / 320 / 500 after Qur’an).
   */
  gapAfterMs?: number;
}

export interface MixSpeechTiming {
  lineId: string;
  offsetSec: number;
  durationSec: number;
  kind?: 'arabic' | 'vernacular';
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
  /** Hook / arabic_recitation / climax / dua markers for UI visualizers. */
  cueMarkers: StudioCueMarker[];
  detail: string;
  /** Machine-readable reason when ok=false (UI / ops). */
  failCode?: MixFailCode;
  /**
   * When the Roundtable `seven:music:opening-hum` bed was stream_loop'd,
   * the extended bed length in seconds (≈ speechDuration).
   */
  fullBedExtendedSec?: number;
}

/**
 * Map goosebump cue ids onto cached named stems when present.
 * Only Roundtable `seven:*` cues (and explicit goosebump ids) — never comparative
 * `cue:music:opening-hum` / `cue:sfx:opening-chime`, which keep their own prompts.
 */
function resolveHalalStemIdFromCue(cueId: string): HalalStemId | null {
  const id = String(cueId || '');
  if (id.startsWith('cue:')) return null;
  if (id.includes('podcast_hook_pulse')) return 'podcast_hook_pulse';
  if (id.includes('seven:sfx:opening-chime')) return 'podcast_hook_pulse';
  if (id.includes('podcast_transition_whoosh')) return 'podcast_transition_whoosh';
  if (id.includes('arabic_revelation_aura')) return 'arabic_revelation_aura';
  if (id.includes('seven:music:opening-hum') || id.includes('bayan_vocal_pad')) {
    return 'bayan_vocal_pad_loop';
  }
  if (id.includes('seven:music:closing-hum') || id.includes('bayan_climax_choir')) {
    return 'bayan_climax_choir_swell';
  }
  return null;
}

/** Keep cue filenames inside the work dir — never interpolate raw client ids. */
function safeCueFileToken(id: string, index: number): string {
  const cleaned = String(id || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 64);
  return cleaned || `cue-${index}`;
}

async function writeSilenceWav(outputFile: string, durationSec = 0.35): Promise<boolean> {
  if (ffmpegAvailable()) {
    const result = await runFfmpeg([
      '-f',
      'lavfi',
      '-i',
      `anullsrc=r=${SAMPLE_RATE}:cl=stereo`,
      '-t',
      String(Math.max(0.2, durationSec)),
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      '-c:a',
      'pcm_s16le',
      outputFile,
    ]);
    if (result.code === 0 && existsSync(outputFile)) return true;
    console.error(
      `[studio-mix] lavfi silence failed (${result.code}): ${summarizeFfmpegStderr(result.stderr)}`,
    );
  }
  return writeSilenceWavNode(outputFile, durationSec);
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

/**
 * Resample every clip to uniform stereo PCM/WAV and verify audible duration.
 * Tries several decode strategies so short / odd-rate TTS clips do not abort the mix.
 */
async function toPcmWav(inputFile: string, outputFile: string): Promise<boolean> {
  // WAV clips (offline synth / procedural beds) can bypass ffmpeg entirely.
  if (copyWavIfValid(inputFile, outputFile)) return true;

  if (!ffmpegAvailable()) {
    console.error(
      `[studio-mix] cannot decode ${path.basename(inputFile)} — ffmpeg unavailable and input is not WAV.`,
    );
    return false;
  }

  const attempts: string[][] = [
    [
      '-i',
      inputFile,
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      '-af',
      'aresample=async=1:first_pts=0',
      '-c:a',
      'pcm_s16le',
      outputFile,
    ],
    [
      '-i',
      inputFile,
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-c:a',
      'pcm_s16le',
      outputFile,
    ],
    [
      '-err_detect',
      'ignore_err',
      '-i',
      inputFile,
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      '-af',
      'aformat=sample_fmts=s16:channel_layouts=stereo,aresample=44100',
      '-c:a',
      'pcm_s16le',
      outputFile,
    ],
  ];

  let lastStderr = '';
  for (const args of attempts) {
    try {
      if (existsSync(outputFile)) rmSync(outputFile, { force: true });
    } catch {
      /* ignore */
    }
    const result = await runFfmpeg(args);
    lastStderr = result.stderr;
    if (result.code !== 0 || !existsSync(outputFile)) continue;
    const hasAudio = await runFfprobeHasAudioStream(outputFile);
    const dur = await runFfprobeDurationSeconds(outputFile);
    if (hasAudio && dur > 0.1) return true;
    // Very short but valid speech — pad to ≥0.25s so loudnorm/dynaudnorm stay stable.
    if (hasAudio && dur > 0) {
      const padded = `${outputFile}.pad.wav`;
      const padOk = await runFfmpeg([
        '-i',
        outputFile,
        '-af',
        `apad=pad_dur=${Math.max(0.25, 0.35 - dur).toFixed(3)}`,
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        padded,
      ]);
      if (padOk.code === 0 && existsSync(padded)) {
        try {
          rmSync(outputFile, { force: true });
        } catch {
          /* ignore */
        }
        // rename via read/write — avoid cross-device rename surprises
        writeFileSync(outputFile, readFileSync(padded));
        try {
          rmSync(padded, { force: true });
        } catch {
          /* ignore */
        }
        const paddedDur = await runFfprobeDurationSeconds(outputFile);
        if (paddedDur > 0.1) return true;
      }
    }
  }
  if (lastStderr) {
    console.error(`[studio-mix] toPcmWav failed: ${summarizeFfmpegStderr(lastStderr)}`);
  }
  return false;
}

/** Soft loudness pass — never hard-fail short clips; fall back to dynaudnorm / alimiter / copy. */
async function normalizeSpeechLoudness(
  inputFile: string,
  outputFile: string,
  loudnessTargetLufs: number,
): Promise<{ ok: boolean; filter: string }> {
  const attempts: Array<{ filter: string; args: string[] }> = [
    {
      filter: 'loudnorm',
      args: [
        '-i',
        inputFile,
        '-af',
        `loudnorm=I=${loudnessTargetLufs}:TP=-1.5:LRA=11`,
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        outputFile,
      ],
    },
    {
      filter: 'dynaudnorm',
      args: [
        '-i',
        inputFile,
        '-af',
        'dynaudnorm=f=75:g=15',
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        outputFile,
      ],
    },
    {
      filter: 'volume+alimiter',
      args: [
        '-i',
        inputFile,
        '-af',
        'volume=1.15,alimiter=limit=0.96',
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        outputFile,
      ],
    },
    {
      filter: 'copy',
      args: [
        '-i',
        inputFile,
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        '-c:a',
        'pcm_s16le',
        outputFile,
      ],
    },
  ];

  for (const attempt of attempts) {
    try {
      if (existsSync(outputFile)) rmSync(outputFile, { force: true });
    } catch {
      /* ignore */
    }
    const result = await runFfmpeg(attempt.args);
    if (result.code === 0 && existsSync(outputFile)) {
      const dur = await runFfprobeDurationSeconds(outputFile);
      if (dur > 0.1) return { ok: true, filter: attempt.filter };
    }
  }
  return { ok: false, filter: 'none' };
}

/**
 * Mix speech clips with optional SFX/music cues.
 * Music/ambient is ducked under speech and emphasized at opening/closing.
 * Optional bedDb / chimeDb / gapMs let classic roundtable stay under speech (−19 / −15).
 * Opening music beds are stream_loop'd across the full speech duration so the
 * ambient channel never cuts mid-episode (radio continuity under turns + gaps).
 * When closing-hum is present, the full-episode bed ducks into it (no double stack).
 */
export async function mixComparativeEpisode(input: {
  clips: MixSpeechClip[];
  cues?: readonly ComparativeStudioCue[];
  signal?: AbortSignal;
  /** Ambient / vocal-duff bed level in dB (default ≈ −19). Classic roundtable uses −19. */
  bedDb?: number;
  /** Transition chime / foley level in dB (default ≈ −14). Classic roundtable uses −15. */
  chimeDb?: number;
  /**
   * Fallback gap between speech clips in ms (default 350).
   * Prefer per-clip `gapAfterMs` or variable turn gaps (180 / 320 / 500 after Qur’an)
   * when `variableTurnGaps` is true (Card B Roundtable).
   */
  gapMs?: number;
  /** Enable 180 / 320 / 500ms schedule from clip kind + speaker (Card B). */
  variableTurnGaps?: boolean;
}): Promise<ComparativeMixReport> {
  const loudnessTargetLufs = -16;
  const bedDb = typeof input.bedDb === 'number' ? input.bedDb : -19;
  const chimeDb = typeof input.chimeDb === 'number' ? input.chimeDb : -14;
  const bedVolume = Math.pow(10, bedDb / 20);
  const chimeVolume = Math.pow(10, chimeDb / 20);
  const gapMs = typeof input.gapMs === 'number' ? Math.max(80, input.gapMs) : 350;
  const variableTurnGaps = input.variableTurnGaps === true;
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
    cueMarkers: [],
    detail,
    failCode: 'UNKNOWN',
    ...extras,
  });

  if (!input.clips.length) {
    return emptyReport('No speech clips to mix.', { failCode: 'NO_SPEECH' });
  }

  // Gap generation + concat + loudnorm still require ffmpeg for every format —
  // do not bypass this guard for WAV-only inputs until a full Node assembly path exists.
  const hasFfmpeg = ffmpegAvailable();
  if (!hasFfmpeg) {
    console.error(
      `[studio-mix] FFMPEG_UNAVAILABLE — refusing ${input.clips.length} clip(s); gap/concat need ffmpeg.`,
    );
    return emptyReport(
      'ffmpeg unavailable in runtime image (need deploy apt package ffmpeg); cannot assemble episode.',
      { failCode: 'FFMPEG_UNAVAILABLE' },
    );
  }

  // Exclusive per-render directory — never share filenames across concurrent mixes.
  const work = mkdtempSync(path.join(tmpDir(), 'ep-'));

  try {
    // Normalize every speech clip to identical PCM so concat cannot fail on rate/codec mismatch.
    // Soft-skip corrupt/empty clips instead of aborting the whole episode when other clips are valid.
    const speechWavs: string[] = [];
    /** Parallel gap-after-ms for each kept speech wav (last entry unused). */
    const speechGapAfterMs: number[] = [];
    const keptClipMeta: Array<{ speaker: string; kind: 'arabic' | 'vernacular' }> = [];
    const speechTimings: MixSpeechTiming[] = [];
    const skippedClips: number[] = [];
    let emptyTtsCount = 0;
    let decodedSpeechCount = 0;
    let cursorSec = 0;
    for (let i = 0; i < input.clips.length; i++) {
      const clip = input.clips[i]!;
      const ext = (clip.mimeType || '').includes('wav') ? 'wav' : 'mp3';
      const raw = path.join(work, `speech-raw-${String(i).padStart(3, '0')}.${ext}`);
      const wav = path.join(work, `speech-${String(i).padStart(3, '0')}.wav`);
      const b64 = String(clip.audioBase64 || '').trim();
      if (b64.length < 32) {
        skippedClips.push(i);
        emptyTtsCount += 1;
        console.error(
          `[studio-mix] clip ${i} (${clip.lineId}) missing/empty TTS payload; soft-skipping.`,
        );
        continue;
      }
      writeB64(raw, b64);
      let decodedOk = await toPcmWav(raw, wav);
      let usedSilencePad = false;
      if (!decodedOk) {
        // Silence pad only to keep timeline continuity beside real speech clips.
        decodedOk = await writeSilenceWav(wav, 0.35);
        usedSilencePad = decodedOk;
        if (decodedOk) {
          console.error(
            `[studio-mix] clip ${i} (${clip.lineId}) decode failed; inserted short silence pad.`,
          );
        }
      }
      if (!decodedOk) {
        skippedClips.push(i);
        console.error(
          `[studio-mix] clip ${i} (${clip.lineId}) pcm normalize failed; soft-skipping (not aborting episode). ffmpeg=${hasFfmpeg ? 'ok' : 'missing'}`,
        );
        continue;
      }
      let dur = await runFfprobeDurationSeconds(wav);
      if (!(dur > 0.1)) {
        skippedClips.push(i);
        console.error(
          `[studio-mix] clip ${i} (${clip.lineId}) duration ${dur}s too short; soft-skipping.`,
        );
        continue;
      }

      // Per-clip loudness with soft fallbacks — never abort the episode on short-clip loudnorm.
      const clipNorm = path.join(work, `speech-norm-${String(i).padStart(3, '0')}.wav`);
      const clipLoud = await normalizeSpeechLoudness(wav, clipNorm, loudnessTargetLufs);
      let speechClip = clipLoud.ok ? clipNorm : wav;
      if (!clipLoud.ok) {
        console.error(
          `[studio-mix] clip ${i} (${clip.lineId}) loudness normalize soft-failed (${clipLoud.filter}); keeping PCM wav.`,
        );
      }
      const kind = clip.kind === 'arabic' ? 'arabic' : 'vernacular';
      // Masjid aecho on Arabic ar-XA speech before concat (additive to aura stem).
      if (kind === 'arabic') {
        const wet = path.join(work, `speech-aecho-${String(i).padStart(3, '0')}.wav`);
        if (await applyMasjidAecho(speechClip, wet)) {
          speechClip = wet;
        }
      }
      dur = (await runFfprobeDurationSeconds(speechClip)) || dur;

      if (!usedSilencePad) decodedSpeechCount += 1;
      speechTimings.push({
        lineId: clip.lineId,
        offsetSec: cursorSec,
        durationSec: dur,
        kind,
      });
      keptClipMeta.push({ speaker: clip.speaker, kind });
      speechWavs.push(speechClip);
      // Gap after this clip resolved once we know the next kept clip (filled below).
      speechGapAfterMs.push(
        typeof clip.gapAfterMs === 'number' ? Math.max(80, clip.gapAfterMs) : -1,
      );
      cursorSec += dur; // gaps added after schedule resolve
    }

    if (!speechWavs.length || decodedSpeechCount === 0) {
      const failCode: MixFailCode = !hasFfmpeg
        ? 'FFMPEG_UNAVAILABLE'
        : emptyTtsCount === input.clips.length
          ? 'EMPTY_TTS'
          : 'ALL_CLIPS_DECODE_FAILED';
      const reason =
        failCode === 'FFMPEG_UNAVAILABLE'
          ? 'ffmpeg binary missing in runtime image'
          : failCode === 'EMPTY_TTS'
            ? 'all TTS payloads empty/silent'
            : 'decode/normalize failed for every clip';
      return emptyReport(
        `ffmpeg normalize failed for all ${input.clips.length} clip(s)${
          skippedClips.length ? ` (including clip ${skippedClips[0]})` : ''
        }; refusing empty episode [${failCode}: ${reason}].`,
        { failCode },
      );
    }

    // Resolve per-boundary gaps: explicit gapAfterMs → variable schedule → flat gapMs.
    for (let i = 0; i < speechWavs.length; i++) {
      if (i >= speechWavs.length - 1) {
        speechGapAfterMs[i] = 0;
        continue;
      }
      if (speechGapAfterMs[i]! >= 80) continue;
      const prev = keptClipMeta[i]!;
      const next = keptClipMeta[i + 1]!;
      if (variableTurnGaps) {
        speechGapAfterMs[i] = resolveTurnGapMs({
          prevKind: prev.kind,
          nextKind: next.kind,
          prevSpeaker: prev.speaker,
          nextSpeaker: next.speaker,
        });
      } else {
        speechGapAfterMs[i] = gapMs;
      }
    }

    // Rebuild cursor with resolved gaps for accurate speechTimings.
    cursorSec = 0;
    for (let i = 0; i < speechTimings.length; i++) {
      speechTimings[i]!.offsetSec = cursorSec;
      cursorSec += speechTimings[i]!.durationSec;
      if (i < speechTimings.length - 1) {
        cursorSec += (speechGapAfterMs[i] || 0) / 1000;
      }
    }

    // Generate unique silence WAVs for each distinct gap duration used.
    const gapFileByMs = new Map<number, string>();
    const uniqueGaps = [...new Set(speechGapAfterMs.filter(ms => ms >= 80))];
    for (const ms of uniqueGaps) {
      const silence = path.join(work, `gap-${ms}.wav`);
      const gapOk = await runFfmpeg([
        '-f', 'lavfi',
        '-i', `anullsrc=r=${SAMPLE_RATE}:cl=stereo`,
        '-t', String(ms / 1000),
        '-ac', '2',
        '-ar', String(SAMPLE_RATE),
        '-c:a', 'pcm_s16le',
        silence,
      ]);
      if (gapOk.code !== 0 || !existsSync(silence)) {
        return emptyReport(`ffmpeg gap generation failed (${ms}ms). ${gapOk.stderr.slice(0, 180)}`);
      }
      gapFileByMs.set(ms, silence);
    }
    // Report representative gap (after-Qur’an when variable; else flat).
    const reportGapMs = variableTurnGaps
      ? TURN_GAP_AFTER_QURAN_MS
      : gapMs;

    const listFile = path.join(work, 'concat.txt');
    const listBody = speechWavs
      .flatMap((f, idx) => {
        const rows = [`file '${f.replace(/'/g, "'\\''")}'`];
        if (idx < speechWavs.length - 1) {
          const ms = speechGapAfterMs[idx] || gapMs;
          const silence = gapFileByMs.get(ms);
          if (silence) {
            rows.push(`file '${silence.replace(/'/g, "'\\''")}'`);
          }
        }
        return rows;
      })
      .join('\n');
    writeFileSync(listFile, listBody, 'utf8');
    // Use representative gap in the mix report (variable schedule reports after-Qur’an 500).
    const gapMsForReport = reportGapMs;
    void TURN_GAP_SAME_SPEAKER_MS;
    void TURN_GAP_SPEAKER_CHANGE_MS;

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
    // Key cue offsets to surviving clip IDs (speechTimings), not original input indices —
    // skipped clips would otherwise shift later offsets onto the wrong lineIds.
    const lineIdToOffset = new Map(
      speechTimings.map(timing => [timing.lineId, timing.offsetSec] as const),
    );
    // Also map base ids (strip #n) so chunked TTS clips still anchor cues.
    for (const [lineId, offset] of [...lineIdToOffset.entries()]) {
      const base = lineId.replace(/#\d+$/, '');
      if (base !== lineId && !lineIdToOffset.has(base)) {
        lineIdToOffset.set(base, offset);
      }
    }

    // Generate and place every non-pause cue (opening + closing + mid-scene).
    // Full-episode music beds are stream_loop'd so the radio bed never dies mid-show
    // (sound-gen clips max ~22s; Bayan uses the same pattern).
    type PlacedCue = {
      id: string;
      file: string;
      delayMs: number;
      type: 'sfx' | 'music';
      volume: number;
      durationSec: number;
      /** Continuous under-speech bed spanning the whole episode (radio channel feel). */
      fullBed?: boolean;
    };
    // Only the seven-agent Roundtable opening bed loops full-episode.
    // Comparative `cue:music:opening-hum` and scene-anchored music keep placement/duration.
    const isFullEpisodeBed = (cue: ComparativeStudioCue): boolean =>
      cue.type === 'music' && cue.id.includes('seven:music:opening-hum');
    let fullBedExtendedSec: number | undefined;
    const placed: PlacedCue[] = [];
    const cueList = input.cues ?? [];
    const arabicWindows: ReverenceWindow[] = speechTimings
      .filter(t => t.kind === 'arabic')
      .map(t => ({ startSec: t.offsetSec, endSec: t.offsetSec + t.durationSec }));

    for (let cueIdx = 0; cueIdx < cueList.length; cueIdx++) {
      const cue = cueList[cueIdx]!;
      if (cue.type === 'pause') continue;
      const stemId = resolveHalalStemIdFromCue(cue.id);
      let audioBase64: string;
      let mimeType: string;
      let engine: string;
      let cached: boolean;
      if (stemId) {
        const stem = await ensureHalalStem(stemId, { signal: input.signal });
        audioBase64 = stem.audioBase64;
        mimeType = stem.mimeType;
        engine = stem.engine;
        cached = stem.cached;
      } else {
        const generated = await generateStudioSound({
          kind: cue.type === 'music' ? 'music' : 'sfx',
          prompt: cue.prompt,
          durationSeconds: cue.durationSeconds,
          signal: input.signal,
        });
        audioBase64 = generated.audioBase64;
        mimeType = generated.mimeType;
        engine = generated.engine;
        cached = generated.cached;
      }
      cuesUsed.push({
        id: cue.id,
        type: cue.type,
        engine,
        cached,
      });
      const fileToken = safeCueFileToken(cue.id, cueIdx);
      const rawExt = mimeType.includes('wav') ? 'wav' : 'mp3';
      const raw = path.join(work, `cue-raw-${fileToken}.${rawExt}`);
      const wav = path.join(work, `cue-${fileToken}.wav`);
      writeB64(raw, audioBase64);
      if (!(await toPcmWav(raw, wav))) continue;
      let cueDur = (await runFfprobeDurationSeconds(wav)) || cue.durationSeconds || 3;
      const seedDur = cueDur;
      const fullBed = isFullEpisodeBed(cue);
      let placedFile = wav;

      if (fullBed && Math.abs(speechDuration - cueDur) > 0.08) {
        // Fit seed bed to the full speech timeline (loop when short; trim when longer).
        const bedFull = path.join(work, `cue-bed-full-${fileToken}.wav`);
        const bedExtend = await runFfmpeg([
          '-stream_loop',
          '-1',
          '-i',
          wav,
          '-t',
          String(speechDuration),
          '-ac',
          '2',
          '-ar',
          String(SAMPLE_RATE),
          '-c:a',
          'pcm_s16le',
          bedFull,
        ]);
        if (bedExtend.code === 0 && existsSync(bedFull)) {
          placedFile = bedFull;
          cueDur = speechDuration;
          fullBedExtendedSec = speechDuration;
          console.info(
            `[studio-mix] full-bed fit seven:music:opening-hum seed=${seedDur.toFixed(2)}s → ${speechDuration.toFixed(2)}s`,
          );
        }
      } else if (fullBed) {
        fullBedExtendedSec = cueDur;
      }

      let delaySec = 0;
      if (fullBed) {
        // Continuous bed starts with the episode (covers gaps between turns).
        delaySec = 0;
      } else if (
        cue.type === 'music'
        && cue.id.includes('seven:music:closing-hum')
      ) {
        // Card B only: outro swell near the *end* of speech — never lastId start.
        // Comparative `cue:music:closing-hum` keeps beforeLineId placement below.
        // Long closing turns must keep the full-episode bed under the whole sign-off;
        // beforeLineId=lastId would otherwise place this cue mid-closing and starve
        // the remainder once the opening bed hands off.
        delaySec = Math.max(0, speechDuration - Math.min(cueDur, 4));
      } else if (cue.beforeLineId && lineIdToOffset.has(cue.beforeLineId)) {
        delaySec = lineIdToOffset.get(cue.beforeLineId)!;
      } else if (cue.actId === 'closing') {
        delaySec = Math.max(0, speechDuration - Math.min(cueDur, 4));
      } else if (cue.actId === 'common_seat') {
        delaySec = speechDuration * 0.45;
      } else {
        delaySec = 0;
      }

      placed.push({
        id: cue.id,
        file: placedFile,
        delayMs: Math.round(delaySec * 1000),
        type: cue.type,
        // Ambient bed / transition chime levels (classic roundtable: −19 / −15).
        volume: cue.type === 'music' ? bedVolume : chimeVolume,
        durationSec: cueDur,
        fullBed,
      });
    }

    // Card B only: when seven:music:closing-hum is present, duck the full-episode
    // bed into the *tail* outro window — never at last-turn start.
    // Do not match comparative cue:music:closing-hum.
    const closingHum = placed.find(
      c =>
        c.type === 'music'
        && c.id.includes('seven:music:closing-hum')
        && !c.fullBed,
    );
    const closingHumPlacedSec =
      typeof closingHum?.delayMs === 'number' ? closingHum.delayMs / 1000 : undefined;
    const closingHumTailSec = Math.min(closingHum?.durationSec ?? 4, 4);
    // Prefer end-of-speech handoff even if a stale cue somehow lands earlier.
    const closingHumDelaySec =
      typeof closingHumPlacedSec === 'number'
        ? Math.max(closingHumPlacedSec, speechDuration - closingHumTailSec)
        : undefined;

    // Loudness-normalize speech first with soft fallbacks (never abort on short-clip loudnorm).
    const speechNorm = path.join(work, 'speech-norm.wav');
    const loudness = await normalizeSpeechLoudness(speechOut, speechNorm, loudnessTargetLufs);
    const speechForMix = loudness.ok ? speechNorm : speechOut;

    const mastered = path.join(work, 'master.mp3');
    const inputs = ['-i', speechForMix];
    const filterParts = ['[0:a]anull[speech]'];
    const mixLabels = ['[speech]'];

    for (let i = 0; i < placed.length; i++) {
      const cue = placed[i]!;
      inputs.push('-i', cue.file);
      const inputIdx = i + 1;
      const label = `cue${i}`;
      if (cue.fullBed) {
        // Episode-length fade so bed never cuts mid-speech (radio channel under dialogue).
        const fadeIn = Math.min(3.5, Math.max(1.2, cue.durationSec * 0.04));
        let fadeOut = Math.min(2.5, Math.max(1.5, cue.durationSec * 0.05));
        let fadeOutStart = Math.max(fadeIn + 0.1, cue.durationSec - fadeOut);
        // Hand off into closing-hum: start ducking ~0.6s before the outro swell.
        if (
          typeof closingHumDelaySec === 'number'
          && closingHumDelaySec > fadeIn + 0.8
          && closingHumDelaySec < cue.durationSec - 0.4
        ) {
          fadeOut = Math.min(2.5, Math.max(1.6, (closingHum?.durationSec ?? 4) * 0.55));
          fadeOutStart = Math.max(fadeIn + 0.1, closingHumDelaySec - 0.6);
          // Keep fade inside the bed timeline if the outro sits near the end.
          if (fadeOutStart + fadeOut > cue.durationSec) {
            fadeOut = Math.max(0.8, cue.durationSec - fadeOutStart);
          }
        }
        // Qur'an/Hadith reverence wins over opening hook duck (−3 dB / first 8s).
        // Hook level is the *outside* expression so Arabic windows still reach −48 dB.
        const hookDuck = Math.pow(10, (bedDb - 3) / 20).toFixed(6);
        const bedLin = Math.pow(10, bedDb / 20).toFixed(6);
        const outsideHook = `if(lt(t\\,8)\\,${hookDuck}\\,${bedLin})`;
        const reverenceExpr = buildReverenceVolumeExpression(
          arabicWindows,
          bedDb,
          -48,
          0.4,
          0.5,
          outsideHook,
        );
        const climax = buildClimaxPadVolumeExpression(cue.durationSec, 0, 4.5, 2.5, 0.15);
        filterParts.push(
          `[${inputIdx}:a]volume='${reverenceExpr}':eval=frame,volume='${climax.expr}':eval=frame,afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)}[${label}]`,
        );
      } else {
        // Closing choir / outro: trim to placed duration so a 6s stem cannot overrun the episode.
        const isClosingChoir =
          cue.type === 'music'
          && (cue.id.includes('seven:music:closing-hum') || cue.id.includes('bayan_climax'));
        const isAura = cue.id.includes('arabic_revelation_aura');
        const playDur = isClosingChoir
          ? Math.min(cue.durationSec, Math.max(0.4, speechDuration - cue.delayMs / 1000))
          : cue.durationSec;
        const fadeIn = Math.min(0.8, Math.max(0.2, playDur * 0.15));
        const fadeOut = Math.min(1.5, Math.max(0.4, playDur * 0.25));
        const fadeOutStart = Math.max(fadeIn + 0.1, playDur - fadeOut);
        const trimPrefix = isClosingChoir && playDur + 0.05 < cue.durationSec
          ? `atrim=0:${playDur.toFixed(3)},asetpts=PTS-STARTPTS,`
          : '';
        // Duck non-aura beds/hook under Arabic (adelay keeps t on the episode timeline).
        const shouldReverenceDuck =
          !isAura
          && (cue.type === 'music' || cue.id.includes('podcast_hook_pulse'));
        const cueBedDb = 20 * Math.log10(Math.max(1e-6, cue.volume));
        const cueVolExpr = shouldReverenceDuck
          ? buildReverenceVolumeExpression(arabicWindows, cueBedDb, -48, 0.4, 0.5)
          : cue.volume.toFixed(6);
        // Fade dry cue, adelay onto the episode timeline, then reverence-duck by wall-clock t.
        if (shouldReverenceDuck) {
          filterParts.push(
            `[${inputIdx}:a]${trimPrefix}afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)},adelay=${cue.delayMs}|${cue.delayMs},volume='${cueVolExpr}':eval=frame[${label}]`,
          );
        } else {
          filterParts.push(
            `[${inputIdx}:a]${trimPrefix}volume=${cue.volume},afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)},adelay=${cue.delayMs}|${cue.delayMs}[${label}]`,
          );
        }
      }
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

    const skipNote = skippedClips.length
      ? ` Soft-skipped clip(s) ${skippedClips.join(',')}.`
      : '';

    const duaCue = cueList.find(c => c.actId === 'closing' && c.type === 'music');
    const duaOffset =
      typeof closingHumDelaySec === 'number'
        ? closingHumDelaySec
        : (duaCue && lineIdToOffset.has(duaCue.beforeLineId || '')
          ? lineIdToOffset.get(duaCue.beforeLineId || '')
          : speechDuration * 0.9);
    const cueMarkers = buildHalalCueMarkers({
      totalDurationSec: speechDuration,
      hookDurationSec: 8,
      arabicWindows,
      duaOffsetSec: typeof duaOffset === 'number' ? duaOffset : null,
      duaDurationSec: 4,
    });

    if (mix.code !== 0 || !existsSync(mastered)) {
      const wav = readFileSync(speechForMix);
      return {
        ok: false,
        engine: 'ffmpeg',
        mimeType: 'audio/wav',
        audioBase64: wav.toString('base64'),
        loudnessTargetLufs,
        gapMs: gapMsForReport,
        cuesUsed,
        speechTimings,
        cueMarkers,
        failCode: 'MASTER_ENCODE_FAILED',
        detail: `Master encode failed [MASTER_ENCODE_FAILED]; speech-only returned for debug.${skipNote} ${mix.stderr.slice(0, 160)}`,
      };
    }

    const out = readFileSync(mastered);
    const bedNote =
      typeof fullBedExtendedSec === 'number'
        ? ` Full-bed loop=${fullBedExtendedSec.toFixed(2)}s (seven:music:opening-hum).`
        : '';
    return {
      ok: true,
      engine: 'ffmpeg',
      mimeType: 'audio/mpeg',
      audioBase64: out.toString('base64'),
      loudnessTargetLufs,
      gapMs: gapMsForReport,
      cuesUsed,
      speechTimings,
      cueMarkers,
      fullBedExtendedSec,
      detail: `Mixed ${speechWavs.length}/${input.clips.length} speech clip(s) with ${cuesUsed.length} cue(s); loudness=${loudness.filter} target ${loudnessTargetLufs} LUFS; markers=${cueMarkers.map(m => m.id).join(',')}.${skipNote}${bedNote}`,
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
