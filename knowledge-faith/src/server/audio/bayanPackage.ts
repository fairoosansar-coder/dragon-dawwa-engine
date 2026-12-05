/**
 * Orchestrate Agent 07 Meditative Bayan: dual-voice script → TTS → master mix.
 */

import {
  parseBayanDualVoiceScript,
  type BayanScriptSegment,
} from '../../shared/research/bayanAudio.ts';
import type { IslamicBayanDiscourse } from '../../shared/sevenAgentTypes.ts';
import type { Lang } from '../../shared/sources.ts';
import { chunkSpeechForTts } from '../research/comparative/routes.ts';
import {
  mixMeditativeBayanEpisode,
  type BayanMixReport,
} from './bayanMeditativeMix.ts';
import {
  bayanTtsRouteSummary,
  synthesizeBayanVoice,
  type BayanTtsProvider,
} from './bayanVoices.ts';

export interface BayanPackageResult {
  ok: boolean;
  lang: Lang;
  segments: BayanScriptSegment[];
  voiceCast: Array<{
    segmentId: string;
    role: string;
    provider: BayanTtsProvider;
    modelId: string;
    voiceId: string;
  }>;
  route: ReturnType<typeof bayanTtsRouteSummary>;
  mix: BayanMixReport;
}

const MAX_SEGMENTS = 16;
const MAX_TOTAL_CHARS = 14_000;

export async function buildMeditativeBayanPackage(input: {
  lang: Lang;
  islamicBayan?: IslamicBayanDiscourse | null;
  verdictHeadline?: string;
  executiveSummary?: string;
  signal?: AbortSignal;
}): Promise<BayanPackageResult> {
  const lang = input.lang;
  const segments = parseBayanDualVoiceScript({
    lang,
    islamicBayan: input.islamicBayan,
    verdictHeadline: input.verdictHeadline,
    executiveSummary: input.executiveSummary,
  });

  if (!segments.length) {
    return {
      ok: false,
      lang,
      segments,
      voiceCast: [],
      route: bayanTtsRouteSummary(lang),
      mix: {
        ok: false,
        engine: 'unavailable',
        mimeType: 'audio/mpeg',
        audioBase64: null,
        loudnessTargetLufs: -16,
        bedDb: -20.5,
        headingChimeDb: -15,
        speechTimings: [],
        cuesUsed: [],
        detail: 'No speakable Bayan segments.',
      },
    };
  }

  if (segments.length > MAX_SEGMENTS) {
    throw new Error(`Bayan package supports at most ${MAX_SEGMENTS} dual-voice segments.`);
  }
  const totalChars = segments.reduce((n, s) => n + s.text.length, 0);
  if (totalChars > MAX_TOTAL_CHARS) {
    throw new Error(`Bayan text must total at most ${MAX_TOTAL_CHARS} characters.`);
  }

  const clips = [];
  const voiceCast: BayanPackageResult['voiceCast'] = [];

  for (const segment of segments) {
    if (input.signal?.aborted) throw new Error('Bayan package cancelled by client.');
    const chunks = chunkSpeechForTts(segment.text, 2200);
    const chunkBuffers: Buffer[] = [];
    let lastClip = null as Awaited<ReturnType<typeof synthesizeBayanVoice>> | null;
    for (const chunk of chunks.length ? chunks : [segment.text]) {
      if (input.signal?.aborted) throw new Error('Bayan package cancelled by client.');
      const voice = await synthesizeBayanVoice({
        text: chunk,
        role: segment.role,
        lang,
        speakRate: segment.speakRate,
        signal: input.signal,
      });
      lastClip = voice;
      chunkBuffers.push(Buffer.from(voice.audioBase64, 'base64'));
    }
    if (!lastClip || !chunkBuffers.length) continue;
    // Concatenate MP3/WAV chunk buffers when a segment was split.
    const audioBase64 =
      chunkBuffers.length === 1
        ? chunkBuffers[0]!.toString('base64')
        : Buffer.concat(chunkBuffers).toString('base64');
    clips.push({
      segmentId: segment.id,
      role: segment.role,
      movementId: segment.movementId,
      audioBase64,
      mimeType: lastClip.mimeType,
    });
    voiceCast.push({
      segmentId: segment.id,
      role: segment.role,
      provider: lastClip.provider,
      modelId: lastClip.modelId,
      voiceId: lastClip.voiceId,
    });
  }

  const mix = await mixMeditativeBayanEpisode({
    clips,
    segments,
    signal: input.signal,
  });

  return {
    ok: mix.ok,
    lang,
    segments,
    voiceCast,
    route: bayanTtsRouteSummary(lang),
    mix,
  };
}
