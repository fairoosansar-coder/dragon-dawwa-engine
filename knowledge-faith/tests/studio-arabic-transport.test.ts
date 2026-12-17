import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { resolveFfmpegBin } from '../src/server/audio/ffmpegTools.ts';
import { comparativeStudioCast } from '../src/server/audio/comparativeStudioVoices.ts';
import { synthesizeHadithVoice, synthesizeStudioArabic } from '../src/server/elevenlabsTts.ts';
import { AGENT_REGISTRY, STUDIO_CAST_ORDER } from '../src/shared/agentRegistry.ts';
import { WALL_HADITH_ARABIC_VOICE } from '../src/shared/wallHadithNarration.ts';

const source = 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ';
interface DialogueBody {
  model_id: string;
  language_code: string;
  inputs: { voice_id: string; text: string }[];
}

function mockEnvironment(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'studio-arabic-tts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [key, value] of Object.entries({
    DD_PERSIST_DIR: dir,
    ELEVENLABS_API_KEY: 'mock-studio-arabic-dialogue',
    R2_BUCKET: '',
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

function provider(t: TestContext, respond: () => Response = () => new Response(new Uint8Array(128), {
  headers: { 'Content-Type': 'audio/mpeg' },
})) {
  mockEnvironment(t);
  const requests: DialogueBody[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.elevenlabs.io/v1/text-to-dialogue?output_format=mp3_44100_128');
    assert.equal(init.method, 'POST');
    requests.push(JSON.parse(String(init.body)));
    return respond();
  });
  return requests;
}

test('Bayan and individual readings share the approved narrator and one cached synthesis', async t => {
  const requests = provider(t);
  for (const mode of ['bayan', 'agent'] as const) {
    const input = { text: '[FX:wind] ' + source, studioArabicMode: mode, lang: 'ar', modelId: 'wrong', voiceId: 'wrong', speaker: 'Agent 07' };
    const [first, concurrent] = await Promise.all([synthesizeHadithVoice(input), synthesizeHadithVoice(input)]);
    assert.equal(first.audioBase64, concurrent.audioBase64);
    assert.equal(first.studioArabicMode, mode);
    assert.equal(first.voiceId, WALL_HADITH_ARABIC_VOICE);
    assert.equal(first.modelUsed, 'eleven_v4');
    assert.equal((await synthesizeHadithVoice(input)).cached, true);
  }
  const wall = await synthesizeHadithVoice({ text: source, wallHadithArabic: true, lang: 'ar' });
  assert.equal(wall.voiceProfile, 'wall-hadith-arabic');
  assert.equal(wall.studioArabicMode, undefined);
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.deepEqual(request, { model_id: 'eleven_v4', language_code: 'ar', inputs: [{ voice_id: WALL_HADITH_ARABIC_VOICE, text: '[thoughtful] ' + source }] });
  }
});

test('the Podcast speaker owns the Arabic across eight Islamic seats and comparative desks', async t => {
  const requests = provider(t);
  const voices = [...STUDIO_CAST_ORDER.map(id => ({
    speaker: id === '07' ? 'AGENT 7' : AGENT_REGISTRY[id].name,
    voice: AGENT_REGISTRY[id].elevenLabsVoiceId,
  })), ...Object.values(comparativeStudioCast()).map(seat => ({ speaker: seat.label, voice: seat.elevenLabsVoiceId }))];
  for (const { speaker, voice } of voices) {
    const response = await synthesizeStudioArabic({ text: source, mode: 'podcast', speaker });
    assert.equal(response.voiceId, voice, speaker);
    assert.equal(response.studioArabicMode, 'podcast');
    assert.ok(requests.some(r => r.inputs[0]?.voice_id === voice), speaker);
  }
  const alias = await synthesizeStudioArabic({ text: source, mode: 'podcast', speaker: 'Agent 07' });
  assert.equal(alias.cached, true);
  assert.equal(alias.voiceId, AGENT_REGISTRY['07'].elevenLabsVoiceId);
  for (const speaker of ['', 'Unassigned Guest']) {
    await assert.rejects(synthesizeStudioArabic({ text: source, mode: 'podcast', speaker }), /recognized Podcast speaker/);
  }
});

test('Arabic failure never substitutes another speaker, provider or model and a retry can succeed', async t => {
  let fail = true;
  const requests = provider(t, () => fail ? new Response(null, { status: 422 }) : new Response(new Uint8Array(128)));
  const input = { text: 'قِرَاءَةٌ هَادِئَةٌ', mode: 'podcast' as const, speaker: 'Dr. Amina' };
  await assert.rejects(synthesizeStudioArabic(input), /HTTP 422/);
  assert.equal(requests.length, 1);
  fail = false;
  const success = await synthesizeStudioArabic(input);
  assert.equal(success.cached, false);
  assert.equal(success.voiceId, AGENT_REGISTRY['05'].elevenLabsVoiceId);
  assert.deepEqual(requests[0], requests[1]);
});

test('long studio narration sends the last passage and joins all clips into decodable audio', async t => {
  const bin = resolveFfmpegBin();
  if (!bin) return t.skip('FFmpeg is required for joining master audio');
  const fixture = spawnSync(bin, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.18', '-f', 'mp3', 'pipe:1']);
  assert.equal(fixture.status, 0);
  const requests = provider(t, () => new Response(new Uint8Array(fixture.stdout), { headers: { 'Content-Type': 'audio/mpeg' } }));
  const text = Array.from({ length: 150 }, (_, index) => source + ' ' + index + '.').join(' ');
  const result = await synthesizeStudioArabic({ text, mode: 'bayan' });
  const spoken = requests.map(r => r.inputs[0]!.text.replace(/^\[thoughtful\] /, '')).join(' ');
  assert.equal(spoken, text);
  assert.ok(requests.length >= 3);
  const pcm = spawnSync(bin, ['-v', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '16000', '-ac', '1', 'pipe:1'], {
    input: Buffer.from(result.audioBase64, 'base64'),
  });
  assert.equal(pcm.status, 0);
  assert.ok(pcm.stdout.length / 32000 >= requests.length * 0.16);
});

test('cancelled Bayan and Agent listeners cannot cancel each other’s shared Arabic request', async t => {
  mockEnvironment(t);
  let finish!: (body: Response) => void;
  let begin!: (signal: AbortSignal) => void;
  const response = new Promise<Response>(resolve => { finish = resolve; });
  const started = new Promise<AbortSignal>(resolve => { begin = resolve; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls++;
    begin(init.signal!);
    return response;
  });
  const text = 'قِرَاءَةٌ مُشْتَرَكَةٌ';
  const controller = new AbortController();
  const bayan = synthesizeStudioArabic({ text, mode: 'bayan', signal: controller.signal });
  const agent = synthesizeStudioArabic({ text, mode: 'agent', signal: new AbortController().signal });
  const providerSignal = await started;
  controller.abort();
  await assert.rejects(bayan, { name: 'AbortError' });
  assert.equal(providerSignal.aborted, false);
  finish(new Response(new Uint8Array(128)));
  assert.equal((await agent).studioArabicMode, 'agent');
  assert.equal(calls, 1);
});

test('vernacular beside an Arabic quotation enforces the same server-selected Podcast seat', async t => {
  mockEnvironment(t);
  const actual: { id: string; language: string; text: string; style: number }[] = [];
  let fail = true;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const match = /^\/v1\/text-to-speech\/([^/]+)$/.exec(path);
    assert.ok(match);
    const body = JSON.parse(String(init.body));
    actual.push({ id: match[1]!, language: body.language_code, text: body.text, style: body.voice_settings.style });
    return fail ? new Response(null, { status: 422 }) : new Response(new Uint8Array(128));
  });
  const input = {
    text: '[thoughtful] Consider its meaning.', lang: 'en', requirePodcastSeatVoice: true,
    speaker: 'AGENT 07', voiceId: 'wrong', voiceSettings: { style: 0.11 },
  };
  await assert.rejects(synthesizeHadithVoice(input), /selected Podcast voice is unavailable/);
  fail = false;
  const clip = await synthesizeHadithVoice(input);
  assert.equal(clip.voiceId, AGENT_REGISTRY['07'].elevenLabsVoiceId);
  assert.equal(clip.engine, 'elevenlabs-v4');
  assert.deepEqual(actual.at(-1), {
    id: clip.voiceId, language: 'en', text: '[thoughtful] Consider its meaning.', style: 0.11,
  });
  assert.ok(actual.every(call => call.id === clip.voiceId));
  const before = actual.length;
  assert.equal((await synthesizeHadithVoice(input)).voiceId, clip.voiceId);
  assert.equal(actual.length, before);
});
