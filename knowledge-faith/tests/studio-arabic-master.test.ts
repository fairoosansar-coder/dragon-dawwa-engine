import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { buildMeditativeBayanPackage } from '../src/server/audio/bayanPackage.ts';
import { offlineSynthWav } from '../src/server/audio/bayanVoices.ts';
import { ffmpegAvailable } from '../src/server/audio/ffmpegTools.ts';
import { buildClassicRoundtablePremix } from '../src/server/audio/roundtablePremix.ts';
import { AGENT_REGISTRY } from '../src/shared/agentRegistry.ts';
import { WALL_HADITH_ARABIC_VOICE } from '../src/shared/wallHadithNarration.ts';

it('renders mixed Bayan and Podcast passages in the assigned Arabic voices', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'studio-arabic-master-'));
  const settings = {
    DD_PERSIST_DIR: directory,
    R2_BUCKET: '',
    ELEVENLABS_API_KEY: 'studio-master-test-fixture',
    BAYAN_ARABIC_HUMAN_RECITER: '1',
  };
  for (const [key, value] of Object.entries(settings)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
  }
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const calls: Array<{ text: string; voice: string; lang: string; model: string }> = [];
  const audio = Uint8Array.from(Buffer.from(offlineSynthWav(0.4).audioBase64, 'base64'));
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit = {}) => {
    const endpoint = new URL(url);
    const body = JSON.parse(String(options.body ?? '{}'));
    if (endpoint.hostname !== 'api.elevenlabs.io') throw new Error('Unexpected network destination');
    if (endpoint.pathname === '/v1/text-to-dialogue') {
      const [{ text, voice_id: voice }] = body.inputs;
      calls.push({ text, voice, lang: body.language_code, model: body.model_id });
    } else if (endpoint.pathname.startsWith('/v1/text-to-speech/')) {
      const voice = endpoint.pathname.split('/')[3]!;
      calls.push({ text: body.text, voice, lang: body.language_code, model: body.model_id });
    } else {
      return new Response(null, { status: 503 });
    }
    return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg' } });
  });

  const verse = 'قُلْ هُوَ اللَّهُ أَحَدٌ';
  const bayan = await buildMeditativeBayanPackage({
    lang: 'en', executiveSummary: `Begin the reading. ${verse} Return to the explanation.`,
  });
  const arabic = calls.filter(call => call.lang === 'ar');
  assert.equal(arabic.length, 1);
  assert.equal(arabic[0]?.voice, WALL_HADITH_ARABIC_VOICE);
  assert.equal(arabic[0]?.model, 'eleven_v4');
  assert.ok(arabic[0]?.text.includes(verse));
  assert.ok(bayan.voiceCast.some(part => part.voiceId === WALL_HADITH_ARABIC_VOICE));
  assert.ok(calls.some(c => c.text.includes('Return') && c.voice === AGENT_REGISTRY['07'].elevenLabsVoiceId));

  calls.length = 0;
  const podcast = await buildClassicRoundtablePremix({
    lang: 'en', bypassCache: true,
    turns: [
      { id: 'rt:0', role: 'host', voiceProfile: 'tariq', speaker: 'Brother Feroz', text: `Opening. ${verse} Please continue.` },
      { id: 'rt:1', role: 'scholar', voiceProfile: 'yusuf', speaker: 'AGENT 07', text: `Listen. ${verse} Closing.` },
    ],
  });
  for (const [seat, prose] of [['host', 'Please continue'], ['07', 'Closing']] as const) {
    const id = AGENT_REGISTRY[seat].elevenLabsVoiceId;
    assert.ok(calls.some(c => c.voice === id && c.lang === 'en' && c.text.includes(prose)));
    assert.ok(calls.some(c => c.voice === id && c.lang === 'ar' && c.text.includes(verse) && c.model === 'eleven_v4'));
  }
  assert.equal(podcast.route, 'elevenlabs-parallel-premix');
  assert.deepEqual(new Set(podcast.voiceCast.map(clip => clip.speaker)), new Set(['Brother Feroz', 'AGENT 07']));
  if (ffmpegAvailable()) {
    assert.ok(bayan.ok && bayan.mix.audioBase64, bayan.mix.detail);
    assert.ok(podcast.ok && podcast.mix.audioBase64, podcast.mix.detail);
    assert.equal(podcast.mix.speechTimings.length, podcast.voiceCast.length);
  }
});
