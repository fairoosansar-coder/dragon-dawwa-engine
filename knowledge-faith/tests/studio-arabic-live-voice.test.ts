import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { LineByLineTtsController } from '../src/lib/lineByLineTts.ts';
import { AGENT_REGISTRY, SPECIALIST_CAST_ORDER, agentRegistryEntryForSpeaker } from '../src/shared/agentRegistry.ts';
import { agentSpokenReport, type SpecialistAgentFinding } from '../src/shared/sevenAgentTypes.ts';
import type { StudioArabicMode } from '../src/shared/studioArabicNarration.ts';
import { WALL_HADITH_ARABIC_MODEL, WALL_HADITH_ARABIC_VOICE } from '../src/shared/wallHadithNarration.ts';

const verse = 'رَبِّ زِدْنِي عِلْمًا';
const seat = AGENT_REGISTRY['02'];
const agent = {
  agentId: 'hadith_sunnah', agentNumber: 2, title: 'Report', personaName: seat.name, roleBadge: '',
  verdictBadge: 'Evidence', confidenceScore: '', detailedAnalysis: 'தமிழில் விளக்கம்.', summary: '',
  arabicQuote: verse, keyPoints: ['மேலும் படியுங்கள்.'], citations: [],
} satisfies SpecialistAgentFinding;

interface SpokenRequest {
  text: string;
  lang: string;
  speaker: string;
  studioArabicMode?: StudioArabicMode;
  requirePodcastSeatVoice?: boolean;
}

function synthResult(request: SpokenRequest) {
  const voice = request.studioArabicMode && request.studioArabicMode !== 'podcast'
    ? WALL_HADITH_ARABIC_VOICE : agentRegistryEntryForSpeaker(request.speaker).elevenLabsVoiceId;
  return {
    studioArabicMode: request.studioArabicMode, voiceId: voice, engine: 'elevenlabs-v4',
    modelUsed: WALL_HADITH_ARABIC_MODEL, audioBase64: Buffer.alloc(128, 2).toString('base64'),
  };
}

function playback() {
  let advance: (() => void) | undefined;
  const controller = new LineByLineTtsController({
    stopCurrent: () => {}, pauseCurrent: () => {},
    playAudioLine: async (_id, _src, start, end) => { advance = end; start(); },
  });
  return {
    controller,
    async finish() {
      for (let i = 0; i < 24 && controller.getSnapshot().status === 'playing'; i++) {
        advance?.();
        await tick();
      }
      assert.equal(controller.getSnapshot().status, 'idle');
    },
  };
}

test('live Studio isolates actual quotations and preserves speakers, turn seeks and vernacular across all modes', async t => {
  const { controller, finish } = playback();
  t.after(() => controller.stop());
  const requests: SpokenRequest[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)) as SpokenRequest;
    requests.push(request);
    return Response.json(synthResult(request));
  });

  for (const mode of ['bayan', 'podcast', 'agent'] as const) {
    const mixed = mode === 'agent' ? agentSpokenReport(agent) : `ආරම්භය ${verse} පැහැදිලි කිරීම.`;
    const speaker = mode === 'bayan' ? AGENT_REGISTRY['07'].name : seat.name;
    const lang = mode === 'agent' ? 'ta' : 'si';
    requests.length = 0;
    await controller.startSession({
      sessionId: mode, studioArabicMode: mode, lang, lines: ['', mixed, 'Another turn.'],
      lineSpeakers: [null, speaker, AGENT_REGISTRY['01'].name], startIndex: 1,
    });
    const snapshot = controller.getSnapshot();
    assert.deepEqual(snapshot.sourceStartLineIndices, [-1, 0, 3]);
    assert.deepEqual(snapshot.lineSourceIndices, [1, 1, 1, 2]);
    await finish();
    const arabic = requests.filter(r => r.studioArabicMode);
    assert.equal(arabic.length, 1);
    assert.deepEqual([arabic[0].text, arabic[0].lang, arabic[0].studioArabicMode, arabic[0].speaker],
      [verse, 'ar', mode, speaker]);
    if (mode === 'podcast') {
      assert.deepEqual(requests.filter(r => r.requirePodcastSeatVoice).map(r => [r.lang, r.speaker]),
        [[lang, speaker], [lang, speaker]]);
    } else {
      assert.ok(!requests.some(r => r.requirePodcastSeatVoice));
    }
    assert.ok(!requests.some(r => r.lang !== 'ar' && r.text.includes(verse)));
  }
  const alreadyQuoted = agentSpokenReport({ ...agent, detailedAnalysis: `Explanation: ${verse}` });
  assert.equal(alreadyQuoted.split(verse).length, 2);
  assert.ok(!agentSpokenReport({ ...agent, arabicQuote: undefined }).includes(verse));
});

test('the same Arabic quotation uses the selected podcast participant or the approved agent reader across all seven cards', async t => {
  const { controller, finish } = playback();
  t.after(() => controller.stop());
  const quote = 'الْحَمْدُ لِلَّهِ';
  const speakers = SPECIALIST_CAST_ORDER.map(id => AGENT_REGISTRY[id].name);
  const requests: SpokenRequest[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)) as SpokenRequest;
    requests.push(request);
    return Response.json(synthResult(request));
  });

  await controller.startSession({ sessionId: 'podcast-seats', lang: 'en', studioArabicMode: 'podcast',
    lines: speakers.map(() => quote), lineSpeakers: speakers });
  await finish();
  assert.deepEqual(requests.map(r => [r.speaker, r.studioArabicMode]), speakers.map(s => [s, 'podcast']));
  requests.length = 0;
  for (const speaker of speakers) {
    await controller.startSession({ sessionId: speaker, lang: 'en', studioArabicMode: 'agent',
      lines: [quote], lineSpeakers: [speaker] });
    await finish();
  }
  assert.deepEqual(requests.map(r => [r.speaker, r.studioArabicMode]), speakers.map(s => [s, 'agent']));
});

test('live Arabic rejects a different voice or old response; Podcast commentary rejects a mismatched seat', async t => {
  const { controller } = playback();
  t.after(() => controller.stop());
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const browserSpeak = t.mock.fn();
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: { speechSynthesis: { speak: browserSpeak, cancel() {} } },
  });
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  let wrongVoice = true;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)) as SpokenRequest;
    return Response.json({ ...synthResult(request), ...(wrongVoice ? { voiceId: 'different' } : { studioArabicMode: undefined }) });
  });
  for (const mode of ['bayan', 'podcast', 'agent'] as const) {
    await controller.startSession({
      sessionId: mode, studioArabicMode: mode, lang: 'en', lines: ['بِسْمِ اللَّهِ'], lineSpeakers: [seat.name],
    });
    assert.equal(controller.getSnapshot().status, 'failed');
    assert.match(controller.getSnapshot().error || '', /could not be verified/);
    assert.deepEqual(controller.getSnapshot().prefetchedIndices, []);
  }
  await controller.startSession({
    sessionId: 'wrong-seat-intro', studioArabicMode: 'podcast', lang: 'en',
    lines: [`First read ${verse}`], lineSpeakers: [seat.name],
  });
  assert.equal(controller.getSnapshot().status, 'failed');
  assert.deepEqual(controller.getSnapshot().requestedIndices, [0]);
  wrongVoice = false;
  await controller.startSession({
    sessionId: 'old-voice-contract', studioArabicMode: 'agent', lang: 'en',
    lines: ['السَّلَامُ عَلَيْكُمْ'], lineSpeakers: [seat.name],
  });
  assert.equal(controller.getSnapshot().status, 'failed');
  assert.equal(browserSpeak.mock.callCount(), 0);
});
