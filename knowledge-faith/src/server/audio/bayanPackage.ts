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
  const mixSegments: BayanScriptSegment[] = [];
  const voiceCast: BayanPackageResult['voiceCast'] = [];

  for (const segment of segments) {
    if (input.signal?.aborted) throw new Error('Bayan package cancelled by client.');
    // Keep each TTS chunk as its own clip — never Buffer.concat encoded MP3/WAV
    // (a second frame header mid-buffer breaks toPcmWav and drops the movement).
    const chunks = chunkSpeechForTts(segment.text, 2200);
    const parts = chunks.length ? chunks : [segment.text];
    for (let i = 0; i < parts.length; i++) {
      if (input.signal?.aborted) throw new Error('Bayan package cancelled by client.');
      const voice = await synthesizeBayanVoice({
        text: parts[i]!,
        role: segment.role,
        lang,
        speakRate: segment.speakRate,
        signal: input.signal,
      });
      const segmentId = i === 0 ? segment.id : `${segment.id}#${i + 1}`;
      clips.push({
        segmentId,
        role: segment.role,
        movementId: segment.movementId,
        audioBase64: voice.audioBase64,
        mimeType: voice.mimeType,
      });
      mixSegments.push({
        ...segment,
        id: segmentId,
        text: parts[i]!,
        displayText: segment.displayText || parts[i]!,
      });
      voiceCast.push({
        segmentId,
        role: segment.role,
        provider: voice.provider,
        modelId: voice.modelId,
        voiceId: voice.voiceId,
      });
    }
  }

  const mix = await mixMeditativeBayanEpisode({
    clips,
    segments: mixSegments,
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
