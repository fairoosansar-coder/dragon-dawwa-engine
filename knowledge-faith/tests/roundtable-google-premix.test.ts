import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mapWithConcurrency,
  ROUNDTABLE_STUDIO_CAST,
  ROUNDTABLE_TTS_CONCURRENCY,
  roundtableTtsRouteSummary,
} from '../src/server/audio/roundtableVoices.ts';
import { bayanTtsRouteSummary } from '../src/server/audio/bayanVoices.ts';
import {
  buildClassicRoundtablePremix,
  chunkSpeechForGoogleTts,
  GOOGLE_TTS_MAX_INPUT_BYTES,
} from '../src/server/audio/roundtablePremix.ts';
import { stampRoundtableChapters } from '../src/shared/sevenAgentTypes.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Roundtable Google Cloud TTS + parallel premix', () => {
  it('keeps Card A + Card B Google fallback map + ElevenLabs Download route when configured', () => {
    const bayanPrimary = bayanTtsRouteSummary('en').primary;
    const rtPrimary = roundtableTtsRouteSummary('en').primary;
    assert.ok(bayanPrimary === 'elevenlabs' || bayanPrimary === 'google');
    assert.ok(rtPrimary === 'elevenlabs' || rtPrimary === 'google');
    assert.equal(ROUNDTABLE_STUDIO_CAST['07'].google.ta.voiceName, 'ta-IN-Wavenet-D');
    assert.equal(ROUNDTABLE_STUDIO_CAST['05'].google.ta.voiceName, 'ta-IN-Wavenet-C');
    assert.equal(ROUNDTABLE_STUDIO_CAST.host.google.si.voiceName, 'si-LK-Standard-B');
    assert.equal(ROUNDTABLE_STUDIO_CAST['01'].google.si.voiceName, 'si-LK-Standard-A');
    assert.equal(ROUNDTABLE_STUDIO_CAST['07'].google.si.voiceName, 'si-LK-Standard-B');
    assert.match(ROUNDTABLE_STUDIO_CAST['01'].google.en.voiceName, /Chirp3-HD-Aoede/);
    assert.equal(ROUNDTABLE_TTS_CONCURRENCY, 5);
  });

  it('mapWithConcurrency preserves order at concurrency 5', async () => {
    const items = Array.from({ length: 12 }, (_, i) => i);
    const started: number[] = [];
    const results = await mapWithConcurrency(items, 5, async (n) => {
      started.push(n);
      await new Promise(r => setTimeout(r, 5));
      return n * 2;
    });
    assert.deepEqual(results, items.map(n => n * 2));
    assert.equal(started.length, 12);
  });

  it('mapWithConcurrency stops dequeuing after the first worker failure', async () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    const started: number[] = [];
    await assert.rejects(
      () =>
        mapWithConcurrency(items, 5, async (n) => {
          started.push(n);
          await new Promise(r => setTimeout(r, 15));
          if (n === 2) throw new Error('boom-seat-2');
          return n;
        }),
      /boom-seat-2/,
    );
    // At most the first wave (~5) plus a few already-dequeued jobs — never all 20.
    assert.ok(started.length < items.length, `started=${started.length}`);
    assert.ok(started.includes(2));
  });

  it('wires Stage-2 schedule + studio-mix parallel premix + Card B player cache', () => {
    const server = read('server.ts');
    const jobs = read('src/server/research/sevenAgentJobs.ts');
    const premix = read('src/server/audio/roundtablePremix.ts');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const bayan = read('src/server/audio/bayanVoices.ts');
    const rtVoices = read('src/server/audio/roundtableVoices.ts');
    assert.match(server, /buildClassicRoundtablePremix/);
    assert.match(server, /RoundtableMixCancelledError/);
    assert.match(jobs, /scheduleRoundtablePremix/);
    assert.match(premix, /bedDb:\s*-19/);
    assert.match(premix, /Promise\.all|mapWithConcurrency/);
    assert.match(premix, /inflightPremix|join-inflight/);
    assert.match(premix, /voiceSettingsFingerprint|PREMIX_CACHE_VERSION/);
    assert.match(premix, /if \(!budgetChunks\.length\) continue/);
    assert.match(premix, /chunkSpeechForGoogleTts|GOOGLE_TTS_MAX_INPUT_BYTES/);
    assert.match(premix, /t\.id \|\| ''|chapter/);
    assert.match(premix, /offline-synth|skipping durable cache/);
    assert.match(pack, /roundtablePremixRef/);
    assert.match(pack, /Invalidate any previous episode|roundtablePremixRef\.current = null/);
    // Card A: Google fallback map — female Presenter heading + male Narrator body.
    assert.match(bayan, /synthesizeBayanGoogleCloud|BAYAN_GOOGLE_VOICES/);
    assert.match(bayan, /assertMaleOnlyBayanVoice/);
    assert.match(bayan, /ta-IN-Wavenet-D|en-US-Chirp3-HD-Charon|si-LK-Standard-B/);
    assert.match(bayan, /en-US-Chirp3-HD-Aoede|ta-IN-Wavenet-A/);
    // Chirp3 attempts must omit speakingRate/pitch so fallback EN voices are not rejected.
    assert.match(rtVoices, /Chirp3-HD rejects speakingRate\/pitch|buildGoogleAttempts/);
    assert.match(rtVoices, /RoundtableMixCancelledError/);
    // Card B SI prefers Classic Standard-A/B with Gemini-TTS prebuilt fallback.
    assert.match(rtVoices, /synthesizeGoogleGeminiSiSeat|gemini-2\.5-flash-tts/);
    assert.match(rtVoices, /si-LK-Standard|isGeminiPrebuiltVoice/);
    // Gemini AI narrate rescue when Cloud TTS fails — never ElevenLabs speech.
    assert.match(rtVoices, /synthesizeGeminiAiSeat|Gemini AI narrate/);
    assert.equal(/falling back to ElevenLabs|synthesizeElevenV3Voice/.test(rtVoices), false);
    assert.match(premix, /speechComplete|soft-skipped\|silence pad/);
    assert.match(premix, /poolAbort|AbortSignal\.any/);
    assert.match(premix, /GEMINI_CLOUD_TTS_MAX_INPUT_BYTES|lang === 'si'/);
    assert.match(jobs, /sources_only|unavailable/);
  });

  it('chunks Google TTS input under the UTF-8 byte budget', () => {
    const tamilUnit = 'நம்பிக்கை '; // multi-byte Tamil
    const long = tamilUnit.repeat(800);
    const chunks = chunkSpeechForGoogleTts(long);
    assert.ok(chunks.length > 1);
    const enc = new TextEncoder();
    for (const chunk of chunks) {
      assert.ok(enc.encode(chunk).byteLength <= GOOGLE_TTS_MAX_INPUT_BYTES);
    }
  });

  it('chunks breath-marked Tamil so final SSML stays under the Cloud byte budget', async () => {
    const { toGoogleCloudSsml } = await import('../src/shared/research/bayanAudio.ts');
    const unit = 'இது ஒரு சோதனை... ';
    const long = unit.repeat(100);
    const plainChunks = chunkSpeechForGoogleTts(long);
    assert.equal(plainChunks.length, 1, 'plain text fits in one Classic chunk');
    const enc = new TextEncoder();
    assert.ok(enc.encode(toGoogleCloudSsml(long)).byteLength > GOOGLE_TTS_MAX_INPUT_BYTES);
    const ssmlChunks = chunkSpeechForGoogleTts(long, GOOGLE_TTS_MAX_INPUT_BYTES, toGoogleCloudSsml);
    assert.ok(ssmlChunks.length > 1);
    for (const chunk of ssmlChunks) {
      assert.ok(enc.encode(toGoogleCloudSsml(chunk)).byteLength <= GOOGLE_TTS_MAX_INPUT_BYTES);
    }
  });

  it('chunks Sinhala under the tighter Gemini-TTS UTF-8 byte budget', async () => {
    const { GEMINI_CLOUD_TTS_MAX_INPUT_BYTES, truncateUtf8Bytes } = await import(
      '../src/server/audio/ttsUtf8.ts'
    );
    const sinhalaUnit = 'අස්සලාමු අලෙයිකුම් ';
    const long = sinhalaUnit.repeat(600);
    const chunks = chunkSpeechForGoogleTts(long, GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
    assert.ok(chunks.length > 1);
    const enc = new TextEncoder();
    for (const chunk of chunks) {
      assert.ok(enc.encode(chunk).byteLength <= GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
    }
    const trimmed = truncateUtf8Bytes(long, GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
    assert.ok(enc.encode(trimmed).byteLength <= GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
  });

  it('offline parallel premix returns continuous mix timings under soft budget', async () => {
    const prev = {
      offline: process.env.DD_BAYAN_OFFLINE_TTS,
      googleTts: process.env.GOOGLE_TTS_API_KEY,
      googleApi: process.env.GOOGLE_API_KEY,
      gemini: process.env.GEMINI_API_KEY,
      eleven: process.env.ELEVENLABS_API_KEY,
      leven: process.env.LEVENLABS_API_KEY,
      elevenAlt: process.env.ELEVEN_LABS_API_KEY,
    };
    process.env.DD_BAYAN_OFFLINE_TTS = '1';
    delete process.env.GOOGLE_TTS_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.LEVENLABS_API_KEY;
    delete process.env.ELEVEN_LABS_API_KEY;
    try {
      const turns = stampRoundtableChapters([
        { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Opening beat.' },
        { speaker: 'Dr. Layla al-Kasimi', role: 'Qur’an', voiceProfile: 'noor', text: 'Ayah mirror.' },
        { speaker: 'Dr. Tariq al-Mansoor', role: 'Hadith', voiceProfile: 'tariq', text: 'Hadith citation.' },
        { speaker: 'Shaykh Farhan al-Rashed', role: 'Fiqh', voiceProfile: 'yusuf', text: 'Fiqh balance.' },
        { speaker: 'Dr. Zainab al-Mubarak', role: 'Science', voiceProfile: 'noor', text: 'Science foresight.' },
        { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Closing takeaway.' },
        { speaker: 'Shaykh Yusuf al-Azhari', role: 'Bayan', voiceProfile: 'yusuf', text: 'Bayan seal.' },
        { speaker: 'Dr. Amina al-Kindi', role: 'Maqasid', voiceProfile: 'noor', text: 'Maqasid note.' },
      ]);
      const started = Date.now();
      const result = await buildClassicRoundtablePremix({
        turns,
        lang: 'ta',
        dossierId: `timing-bench-${Date.now()}`,
        bypassCache: true,
      });
      const elapsed = Date.now() - started;
      console.info(
        `[timing] offline 8-voice Tamil premix elapsedMs=${elapsed} reportedMs=${result.timingMs} ok=${result.mix.ok} engine=${result.mix.engine}`,
      );
      assert.equal(result.ttsConcurrency, 5);
      assert.equal(result.route, 'google-parallel-premix');
      // Offline synth + ffmpeg should stay well under the live ~4s Google budget when keys are absent.
      assert.ok(elapsed < 20_000, `offline premix took ${elapsed}ms`);
      assert.equal(result.mix.ok, true, result.mix.detail);
      assert.ok(result.mix.audioBase64 && result.mix.audioBase64.length > 64);
      assert.equal(result.mix.speechTimings.length, 8);
      // Continuous timeline — no zero-duration stalls between surviving clips.
      for (let i = 1; i < result.mix.speechTimings.length; i++) {
        const prevT = result.mix.speechTimings[i - 1]!;
        const cur = result.mix.speechTimings[i]!;
        assert.ok(cur.offsetSec >= prevT.offsetSec + prevT.durationSec - 0.05);
      }
    } finally {
      const restore = (key: string, value: string | undefined) => {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      };
      restore('DD_BAYAN_OFFLINE_TTS', prev.offline);
      restore('GOOGLE_TTS_API_KEY', prev.googleTts);
      restore('GOOGLE_API_KEY', prev.googleApi);
      restore('GEMINI_API_KEY', prev.gemini);
      restore('ELEVENLABS_API_KEY', prev.eleven);
      restore('LEVENLABS_API_KEY', prev.leven);
      restore('ELEVEN_LABS_API_KEY', prev.elevenAlt);
    }
  });
});
