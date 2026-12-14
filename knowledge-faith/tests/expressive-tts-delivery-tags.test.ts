import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanHadithTextForSpeech,
  modelPreservesAudioDeliveryTags,
} from '../src/server/elevenlabsTts.ts';
import { mergeNativeTurns } from '../src/server/nativeRoundtable.ts';
import { mergePostSynthesisTurns } from '../src/server/sevenAgentService.ts';
import {
  cleanBayanTextKeepingExpressiveCues,
  cleanSpeakableBayanText,
  coalesceSpeechPartsForSynthesis,
  ELEVEN_AUDIO_DELIVERY_TAGS,
  EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT,
  parseBayanDualVoiceScript,
  prepBayanElevenV3Speech,
  prepBayanSpeechKeepingExistingTags,
  prepElevenLabsDeliverySpeech,
  prepSpokenBroadcastProsody,
  toGoogleCloudSsml,
} from '../src/shared/research/bayanAudio.ts';
import { speakableTurn } from '../src/shared/research/studioDialogue.ts';
import { splitArabicAndVernacular } from '../src/server/audio/ttsNormalizer.ts';
import type { RoundtableTurn } from '../src/shared/sevenAgentTypes.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Expressive ElevenLabs delivery tags', () => {
  it('allowlists creative performance tags including clears throat and pause tags', () => {
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('clears throat'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('warmly'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('reverent'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('short pause'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('brief pause'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('thoughtfully'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('curious'));
    assert.ok(ELEVEN_AUDIO_DELIVERY_TAGS.includes('long pause'));
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /clears throat/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /reverent/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /short pause|brief pause/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /thoughtfully/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /curious/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /long pause/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /whispering/);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /dashhhhh|em dashes/i);
    assert.match(EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT, /ordinary sentences may go untagged/i);
  });

  it('injects reverent + clears throat around Arabic Bayan handoffs', () => {
    const spoken = prepBayanElevenV3Speech(
      'ඒක සම්පූර්ණයෙන්ම මුලාශ්‍ර වැරදියට වටහාගැනීමක්. إِنَّ الْمُسْلِمِينَ وَالْمُسْلِمَاتِ — නියත වශයෙන්ම මුස්ලිම් පිරිමින්ට සහ මුස්ලිම් ගැහැනුන්ට.',
      'narrator',
    );
    assert.match(spoken, /\[reverent\]/);
    assert.match(spoken, /\[clears throat\]/);
    assert.match(spoken, /إِنَّ الْمُسْلِمِينَ/);
    assert.equal(/[—–]/.test(spoken), false);
    assert.match(spoken, /\[short pause\]|\[long pause\]/);
    assert.equal(/\[reverent\]/.test(cleanSpeakableBayanText(spoken)), false);
    assert.equal(/\[clears throat\]/.test(prepSpokenBroadcastProsody(spoken)), false);
  });

  it('does not create tag-only vernacular clips before Arabic Bayan passages', () => {
    const arabicLed = 'بسم الله الرحمن الرحيم This is the meaning.';
    const kept = prepBayanSpeechKeepingExistingTags(arabicLed);
    assert.equal(/^\s*\[/.test(kept), false);
    const injected = prepBayanElevenV3Speech(arabicLed, 'narrator');
    const coalesced = coalesceSpeechPartsForSynthesis(splitArabicAndVernacular(injected));
    assert.ok(coalesced.every(p => p.kind === 'arabic' || !/^\s*\[[^\]]+\]\s*(\[[^\]]+\]\s*)*$/.test(p.text)));
    assert.ok(coalesced.some(p => p.kind === 'arabic'));
    assert.ok(coalesced.some(p => p.kind === 'vernacular' && /meaning/i.test(p.text)));
    const segments = parseBayanDualVoiceScript({
      lang: 'en',
      islamicBayan: {
        openingInvocation: arabicLed,
        quranicPropheticAnchor: 'Anchor without Arabic.',
        fiqhHikmah: 'Hikmah without Arabic.',
        modernForesightNaseehah: 'Closing without Arabic.',
      },
    });
    const opening = segments.find(s => s.id === 'bayan:opening:narration');
    assert.ok(opening);
    assert.equal(/^\s*\[/.test(opening!.text), false);
    const pkg = read('src/server/audio/bayanPackage.ts');
    assert.match(pkg, /coalesceSpeechPartsForSynthesis/);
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
    assert.match(premix, /rt-premix-v22-human-ayah-no-seat/);
    assert.match(premix, /coalesceSpeechPartsForSynthesis/);
  });

  it('script prompts instruct Host + Agents to emit allowlisted tags', () => {
    const agentConfig = read('src/server/research/agentConfig.ts');
    const seven = read('src/server/sevenAgentService.ts');
    const native = read('src/server/nativeRoundtable.ts');
    assert.match(agentConfig, /EXPRESSIVE_TTS_DELIVERY_TAGS_CRAFT/);
    assert.match(seven, /clears throat/);
    assert.match(seven, /short pause/);
    assert.match(native, /short pause/);
    assert.match(native, /allowlisted ElevenLabs delivery tags/);
    const host = prepElevenLabsDeliverySpeech(
      'Wait — that citation cannot be right. Let us open the ayah carefully.',
      'host',
    );
    assert.match(host, /\[[a-z ]+\]/i);
    assert.equal(/[—–]/.test(host), false);
    assert.match(host, /\[short pause\]/);
  });

  it('strips delivery tags from Bayan reading view while TTS keeps tagged originals', () => {
    const board = read('src/components/research/SevenAgentResearchBoard.tsx');
    assert.match(board, /cleanSpeakableBayanText/);
    assert.match(board, /islamic-bayan-sections/);
    assert.match(board, /Strip EL delivery tags for reading view/);
    assert.equal(
      cleanSpeakableBayanText('[thoughtful] [clears throat] [short pause] Bismillah a seeker asks.'),
      'Bismillah a seeker asks.',
    );
    assert.equal(
      /whispering/i.test(cleanSpeakableBayanText('[whispering] Soft aside.')),
      false,
    );
  });

  it('preserves translator/source brackets while stripping delivery and stage cues', () => {
    const ayah = 'Say, "He is Allah, [who is] One"';
    assert.equal(cleanSpeakableBayanText(ayah), ayah);
    assert.equal(
      cleanSpeakableBayanText('Indeed, with hardship [will be] ease.'),
      'Indeed, with hardship [will be] ease.',
    );
    assert.equal(
      cleanSpeakableBayanText(
        '[thoughtfully] [brief pause] [slow and measured] Say, "He is Allah, [who is] One"',
      ),
      ayah,
    );
    assert.equal(
      cleanSpeakableBayanText('[warmly] [SFX soft bed] Peace [who is] near.'),
      'Peace [who is] near.',
    );
    // Non-allowlisted leftover delivery cues still leave display / Google speech.
    assert.equal(
      cleanSpeakableBayanText('[quietly] [laughs] [thoughtful pause] Hold fast.'),
      'Hold fast.',
    );
    // Google / broadcast prep must keep translator brackets after cue strip.
    const google = prepSpokenBroadcastProsody(
      '[curious] Say, "He is Allah, [who is] One". Indeed, with hardship [will be] ease.',
    );
    assert.match(google, /\[who is\]/);
    assert.match(google, /\[will be\]/);
    assert.doesNotMatch(google, /curious/i);
    // Eleven keep-path also preserves translator brackets beside delivery tags.
    const kept = cleanBayanTextKeepingExpressiveCues(
      '[thoughtfully] [quietly] [laughs] [thoughtful pause] Say, "He is Allah, [who is] One"',
    );
    assert.match(kept, /\[thoughtfully\]/);
    assert.match(kept, /\[who is\]/);
    assert.doesNotMatch(kept, /quietly|laughs|thoughtful pause/i);
  });

  it('strips non-allowlisted delivery cues across display, Google prosody, and SSML while keeping translator brackets', () => {
    const input =
      '[quietly] [laughs] [thoughtful pause] [deep breath] [soft voice] [with warmth] Say, [O Muhammad], "Worship [only] Allah, [who is] One."';
    const expected = 'Say, [O Muhammad], "Worship [only] Allah, [who is] One."';
    assert.equal(cleanSpeakableBayanText(input), expected);

    const google = prepSpokenBroadcastProsody(input);
    assert.doesNotMatch(google, /quietly|laughs|thoughtful pause|deep breath|soft voice|with warmth/i);
    assert.match(google, /\[O Muhammad\]/);
    assert.match(google, /\[only\]/);
    assert.match(google, /\[who is\]/);

    const ssml = toGoogleCloudSsml(input);
    assert.doesNotMatch(ssml, /quietly|laughs|thoughtful pause|deep breath|soft voice|with warmth/i);
    assert.match(ssml, /\[O Muhammad\]/);
    assert.match(ssml, /\[who is\]/);
  });

  it('preserves ambiguous source glosses that overlap delivery vocabulary', () => {
    const glossed =
      'He went to the [grave]. Keep [fast]. Be [quiet]. Hearts were [moved]. Hold the [beat]. Prefer [silence]. Draw a [breath].';
    assert.equal(cleanSpeakableBayanText(glossed), glossed);
    assert.match(
      cleanSpeakableBayanText('[quietly] He went to the [grave].'),
      /\[grave\]/,
    );
    assert.doesNotMatch(
      cleanSpeakableBayanText('[quietly] He went to the [grave].'),
      /quietly/i,
    );
  });

  it('maps authored pause tags into Google SSML breaks before cue strip', () => {
    const ssml = toGoogleCloudSsml('First [short pause] second [long pause] third.');
    assert.match(ssml, /First <break time="450ms"\/>/);
    assert.match(ssml, /<break time="800ms"\/>/);
    assert.doesNotMatch(ssml, /short pause|long pause/i);
  });

  it('does not count pause tags against speakableTurn word limit', () => {
    const words = Array.from({ length: 64 }, (_, i) => `word${i + 1}`).join(' ');
    const tagged = `[thoughtful] ${words} [short pause] [long pause] [short pause] [long pause]`;
    assert.equal(speakableTurn(tagged, 'en'), true);
  });

  it('does not insert pauses inside Dr./Mr./Prof./No. abbreviations', () => {
    const el = prepElevenLabsDeliverySpeech(
      'Dr. Layla opens the ayah. Prof. Farhan answers. No. 5 is the key verse.',
      'scholar',
    );
    assert.equal(/Dr\.\s*\[short pause\]/i.test(el), false);
    assert.equal(/Prof\.\s*\[short pause\]/i.test(el), false);
    assert.equal(/No\.\s*\[short pause\]/i.test(el), false);
    assert.match(el, /Dr\.\s+Layla/);
    assert.match(el, /\[short pause\]/);
    const google = prepSpokenBroadcastProsody(
      'Dr. Layla opens the ayah. Prof. Farhan answers.',
    );
    assert.equal(/Dr\.\s*\.\.\./i.test(google), false);
    assert.match(google, /Dr\.\s+Layla/);
  });

  it('keeps ellipsis pauses after No/Dr and breathes after sentence-final No.', () => {
    const glued = prepElevenLabsDeliverySpeech('No... then trust Allah.', 'narrator');
    assert.match(glued, /No\s*\[short pause\]/i);
    assert.equal(/\bNo\.\.\./.test(glued), false);
    const finalNo = prepElevenLabsDeliverySpeech('That is a hard No. Then we continue.', 'narrator');
    assert.match(finalNo, /No\.\s*\[short pause\]\s*Then/i);
    const googleGlued = prepSpokenBroadcastProsody('No... then trust Allah.');
    assert.match(googleGlued, /No\s*\.\.\./);
    const googleFinal = prepSpokenBroadcastProsody('That is a hard No. Then we continue.');
    assert.match(googleFinal, /No\.\s*\.\.\.\s*Then/);
  });

  it('allows allowlisted tags through speakableTurn and merge helpers', () => {
    assert.equal(
      speakableTurn('[thoughtful] [short pause] Wait. Is that in the ayah itself, or your reading of it?', 'en'),
      true,
    );
    assert.equal(speakableTurn('[SFX bed] Wait.', 'en'), false);
    assert.equal(speakableTurn('[whispering] Soft aside here now.', 'en'), false);
    const base: RoundtableTurn[] = [
      {
        speaker: 'Brother Feroz (Host)',
        role: 'host',
        text: 'Is repayment required for every gift?',
        voiceProfile: 'noor',
      },
      {
        speaker: 'Dr. Layla al-Kasimi',
        role: 'quran',
        text: 'The opened ayah frames gifts as trust, not debt.',
        voiceProfile: 'tariq',
      },
      {
        speaker: 'Brother Feroz (Host)',
        role: 'host',
        text: 'Which words in the passage make that difference?',
        voiceProfile: 'noor',
      },
    ];
    const tagged = base.map((t, i) =>
      i === 1
        ? { ...t, text: '[reverent] The opened ayah frames gifts as trust, not debt.' }
        : i === 0
          ? { ...t, text: '[thoughtful] Is repayment required for every gift?' }
          : t,
    );
    assert.deepEqual(mergePostSynthesisTurns(base, tagged, 'en'), tagged);
    assert.deepEqual(mergeNativeTurns(base, tagged, 'en'), tagged);
    assert.equal(
      mergeNativeTurns(base, tagged.map((t, i) => (i === 1 ? { ...t, text: '[SFX] boom' } : t)), 'en'),
      null,
    );
  });
});
