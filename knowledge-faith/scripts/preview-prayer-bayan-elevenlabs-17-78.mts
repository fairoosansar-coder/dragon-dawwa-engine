/**
 * One-off preview helper for Al-Isra 17:78 ElevenLabs verse splice.
 * Does NOT change production Bayan routing, archive masters, or mushaf defaults.
 *
 * Usage (after placing stems + verse clip under OUT_DIR):
 *   bun scripts/preview-prayer-bayan-elevenlabs-17-78.mts
 *
 * Expects:
 *   media stems are assembled externally (Composio/ElevenLabs + ffmpeg).
 * This script only documents the intended timeline + verifies display-tag strip.
 */
import assert from 'node:assert/strict';
import {
  cleanSpeakableBayanText,
  isElevenAudioDeliveryTag,
} from '../src/shared/research/bayanAudio.ts';

const TTS_INPUT = `[thoughtfully] [slow and measured]
أَقِمِ الصَّلَاةَ لِدُلُوكِ الشَّمْسِ إِلَىٰ غَسَقِ اللَّيْلِ وَقُرْآنَ الْفَجْرِ ۖ
[brief pause]
إِنَّ قُرْآنَ الْفَجْرِ كَانَ مَشْهُودًا`;

const DISPLAY = cleanSpeakableBayanText(TTS_INPUT);
assert.equal(/thoughtfully|slow and measured|brief pause/i.test(DISPLAY), false);
assert.match(DISPLAY, /أَقِمِ/);
assert.equal(isElevenAudioDeliveryTag('thoughtfully'), true);
assert.equal(isElevenAudioDeliveryTag('brief pause'), true);
assert.equal(isElevenAudioDeliveryTag('slow and measured'), false);

console.log(
  JSON.stringify(
    {
      voiceId: 'bPMKpgEe88vKSwusXTMU',
      model: 'eleven_v4',
      ayah: '17:78',
      label: 'AI-generated Arabic',
      displayVerse: DISPLAY,
      note:
        'Production mushaf/Al-Husary path unchanged. Reuse one generated clip for both Bayan occurrences.',
    },
    null,
    2,
  ),
);
