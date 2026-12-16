import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toLang } from '../src/shared/sources.ts';
import {
  GEMINI_CLOUD_TTS_MAX_INPUT_BYTES,
  chunkSpeechForGoogleTts,
  truncateUtf8Bytes,
} from '../src/server/audio/ttsUtf8.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Sinhala audio + LIVE orb polish', () => {
  it('toLang accepts si-LK / sinhala aliases without collapsing to en', () => {
    assert.equal(toLang('si'), 'si');
    assert.equal(toLang('si-LK'), 'si');
    assert.equal(toLang('SI-lk'), 'si');
    assert.equal(toLang('sinhala'), 'si');
    assert.equal(toLang('si_LK'), 'si');
    assert.equal(toLang('ta-IN'), 'ta');
    assert.equal(toLang('en-US'), 'en');
  });

  it('wires Card B SI Gemini-TTS + Gemini AI fallback and Card A ElevenLabs→Gemini rescue', () => {
    const rt = read('src/server/audio/roundtableVoices.ts');
    const bayan = read('src/server/audio/bayanVoices.ts');
    const premix = read('src/server/audio/roundtablePremix.ts');
    const gemini = read('src/server/gemini.ts');
    const wav = read('src/server/wav.ts');
    assert.match(rt, /synthesizeGoogleGeminiSiSeat/);
    assert.match(rt, /gemini-2\.5-flash-tts/);
    assert.match(rt, /synthesizeGeminiAiSeat/);
    assert.match(rt, /sampleRateHertz:\s*24000/);
    assert.match(rt, /toLang\(/);
    assert.match(rt, /stitchMonoWavBase64|chunkSpeechForGoogleTts/);
    assert.match(rt, /narrate\(piece, voiceName, style, input\.lang, input\.signal\)/);
    assert.match(bayan, /await synthesizeBayanGeminiAiRescue\(/);
    assert.match(bayan, /await synthesizeRegistryElevenLabsVoice\(/);
    assert.match(bayan, /stitchMonoWavBase64|narrate\(piece, voiceName, style, input\.lang, input\.signal\)/);
    assert.match(bayan, /const pieces = chunkSpeechForGoogleTts\(/);
    assert.equal(/gemini-2\.5-flash-tts/.test(bayan), false);
    assert.match(gemini, /'Leda'/);
    assert.match(gemini, /signal\?: AbortSignal/);
    assert.match(wav, /stitchMonoWavBase64/);
    assert.match(premix, /chunkSpeechForGoogleTts\(/);
    assert.match(premix, /lang === 'si' \? GEMINI_CLOUD_TTS_MAX_INPUT_BYTES/);
  });

  it('keeps Sinhala UTF-8 under Gemini Cloud TTS byte ceiling', () => {
    const unit = 'ශාස්ත්‍රීය වටමේස සංවාදය ';
    const long = unit.repeat(500);
    const chunks = chunkSpeechForGoogleTts(long, GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
    const enc = new TextEncoder();
    assert.ok(chunks.length > 1);
    for (const chunk of chunks) {
      assert.ok(enc.encode(chunk).byteLength <= GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
    }
    assert.equal(chunks.join(' ').replace(/\s+/g, ''), long.replace(/\s+/g, ''));
    const one = truncateUtf8Bytes(long, GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
    assert.ok(one.length > 0);
    assert.ok(enc.encode(one).byteLength <= GEMINI_CLOUD_TTS_MAX_INPUT_BYTES);
  });

  it('adds aggressive LIVE orb sparkles and solid play icons', () => {
    const sparkle = read('src/components/research/LiveOrbSparkleField.tsx');
    const seven = read('src/components/research/SevenAgentLiveStudioStage.tsx');
    const comparative = read('src/components/research/ComparativeLiveStudioStage.tsx');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const board = read('src/components/research/SevenAgentResearchBoard.tsx');
    assert.match(sparkle, /live-orb-sparkle-field/);
    assert.match(sparkle, /useAggressiveVocalAmplitude/);
    assert.match(sparkle, /particleBudget|420|1400/);
    assert.match(seven, /LiveOrbSparkleField/);
    assert.match(seven, /amplitude \* \(solo \? 0\.55 : 0\.72\)|amplitude \* 0\.72|amplitude \* 0\.62/);
    assert.match(seven, /grid-cols-4/);
    assert.match(seven, /data-cast-count|seven-agent-orb-grid/);
    assert.match(comparative, /LiveOrbSparkleField/);
    assert.match(comparative, /fill-current/);
    assert.match(pack, /roundtable-studio-play-btn[\s\S]*fill-current/);
    assert.match(pack, /bayan-studio-play-btn[\s\S]*fill-current/);
    const listeningPanels = read('src/components/research/studioListeningPanels.css');
    assert.match(pack, /data-testid="roundtable-studio-bar" className="research-podcast-transport"/);
    assert.match(listeningPanels, /\.research-podcast-transport button\s*\{[^}]*min-height:\s*44px/);
    assert.match(board, /science-card-listen-btn[\s\S]*Play className/);
    assert.match(board, /listen-agent-[\s\S]*Play className|fill-current text-\[#B45309\]/);
  });
});
