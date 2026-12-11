import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanHadithTextForSpeech,
  modelPreservesAudioDeliveryTags,
} from '../src/server/elevenlabsTts.ts';
import {
  cleanSpeakableBayanText,
  ELEVEN_AUDIO_DELIVERY_TAGS,
  EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT,
  prepBayanElevenV3Speech,
  prepElevenLabsDeliverySpeech,
  prepSpokenBroadcastProsody,
} from '../src/shared/research/bayanAudio.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Expressive ElevenLabs delivery tags', () => {
  it('allowlists creative performance tags including clears throat', () => {
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('clears throat'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('warmly'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('reverent'));
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /clears throat/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /reverent/);
  });

  it('injects reverent + clears throat around Arabic Bayan handoffs', () => {
    const spoken = prepBayanElevenV3Speech(
      'ඒක සම්පූර්ණයෙන්ම මුලාශ්‍ර වැරදියට වටහාගැනීමක්. إِنَّ الْمُسْلِمِينَ وَالْمُسْلِمَاتِ — නියත වශයෙන්ම මුස්ලිම් පිරිමින්ට සහ මුස්ලිම් ගැහැනුන්ට.',
      'narrator',
    );
    assert.match(spoken, /\[reverent\]/);
    assert.match(spoken, /\[clears throat\]/);
    assert.match(spoken, /إِنَّ الْمُسْلِمِينَ/);
    assert.equal(/\[reverent\]/.test(cleanSpeakableBayanText(spoken)), false);
    assert.equal(/\[clears throat\]/.test(prepSpokenBroadcastProsody(spoken)), false);
  });

  it('preserves clears throat for eleven_v4 and strips for Google/non-tag models', () => {
    const raw = '[thoughtful] [clears throat] Trust Allah [citation: Bukhari 1]';
    const kept = cleanHadithTextForSpeech(raw, { preserveDeliveryTags: true });
    assert.match(kept, /\[thoughtful\]/);
    assert.match(kept, /\[clears throat\]/);
    assert.equal(/citation/i.test(kept), false);
    const stripped = cleanHadithTextForSpeech(raw, { preserveDeliveryTags: false });
    assert.equal(/\[thoughtful\]/.test(stripped), false);
    assert.equal(/\[clears throat\]/.test(stripped), false);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_v4'), true);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_multilingual_v2'), false);
  });

  it('Card B keeps EL delivery prep separate from Google strip path', () => {
    const rt = read('src/server/audio/roundtableVoices.ts');
    const bayan = read('src/server/audio/bayanVoices.ts');
    const premix = read('src/server/audio/roundtablePremix.ts');
    assert.match(rt, /prepElevenLabsDeliverySpeech/);
    assert.match(rt, /forEleven/);
    assert.match(rt, /forGoogle/);
    assert.match(rt, /prepSpokenBroadcastProsody/);
    assert.match(bayan, /prepBayanElevenV3Speech/);
    assert.match(bayan, /forEleven/);
    assert.match(bayan, /forGoogle/);
    assert.match(premix, /rt-premix-v16-el-tags-closing-hum/);
  });

  it('script prompts instruct Host + Agents to emit allowlisted tags', () => {
    const agentConfig = read('src/server/research/agentConfig.ts');
    const seven = read('src/server/sevenAgentService.ts');
    const native = read('src/server/nativeRoundtable.ts');
    assert.match(agentConfig, /EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT/);
    assert.match(seven, /clears throat/);
    assert.match(seven, /allowlisted ElevenLabs delivery tags/);
    assert.match(native, /allowlisted ElevenLabs delivery tags/);
    const host = prepElevenLabsDeliverySpeech(
      'Wait — that citation cannot be right. Let us open the ayah carefully.',
      'host',
    );
    assert.match(host, /\[[a-z ]+\]/i);
  });
});
