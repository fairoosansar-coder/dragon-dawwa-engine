/**
 * One-off preview helper — same Bayan narrator voice ID across
 * Tamil lead-in → Arabic 17:78 quotation → Tamil explanation.
 * Does NOT change production Bayan routing, mushaf defaults, or Railway.
 *
 * Usage:
 *   bun scripts/preview-bayan-same-voice-arabic-ta.mts
 *
 * Media is assembled externally (Composio/ElevenLabs + ffmpeg) under the
 * Project store media/bayan-same-voice-arabic-preview/ path. This script
 * documents the intended timeline + verifies display-tag strip.
 */
import assert from 'node:assert/strict';
import {
  cleanSpeakableBayanText,
  isElevenAudioDeliveryTag,
} from '../src/shared/research/bayanAudio.ts';

/** Opening Card A narrator (Agent 07 registry) — Tamil-primary Samarth PVC. */
export const SAME_VOICE_ID = '0Xr3l2lRTBCHqKRYOVtZ';

/** Verified Uthmani 17:78 from public/data/quran-en.json (not an invocation). */
export const AYAH_17_78_UTHMANI =
  'أَقِمِ ٱلصَّلَوٰةَ لِدُلُوكِ ٱلشَّمۡسِ إِلَىٰ غَسَقِ ٱلَّيۡلِ وَقُرۡءَانَ ٱلۡفَجۡرِۖ إِنَّ قُرۡءَانَ ٱلۡفَجۡرِ كَانَ مَشۡهُودٗا';

const ARABIC_TTS_INPUT = `[reverent] [short pause] ${AYAH_17_78_UTHMANI.split('ۖ')[0]}ۖ [brief pause] ${AYAH_17_78_UTHMANI.split('ۖ')[1].trim()}`;

const DISPLAY = cleanSpeakableBayanText(ARABIC_TTS_INPUT);
assert.equal(/reverent|brief pause|short pause/i.test(DISPLAY), false);
assert.match(DISPLAY, /أَقِمِ/);
assert.match(DISPLAY, /مَشۡهُود/);
assert.equal(isElevenAudioDeliveryTag('reverent'), true);
assert.equal(isElevenAudioDeliveryTag('brief pause'), true);
assert.equal(isElevenAudioDeliveryTag('short pause'), true);

console.log(
  JSON.stringify(
    {
      sameVoiceId: SAME_VOICE_ID,
      model: 'eleven_v4',
      languages: ['ta', 'ar', 'ta'],
      ayah: '17:78',
      labelSameVoiceArabic: 'AI-generated Arabic (same narrator voice ID)',
      labelHumanReciter: 'Al-Husary human_reciter comparison (separate asset)',
      labelAlternative:
        'ALTERNATIVE — Arabic-capable voice bPMKpgEe88vKSwusXTMU (explicit voice switch; not same-identity)',
      displayVerse: DISPLAY,
      note:
        'Production still routes Arabic to human mushaf / ar-XA. Preview-only same-ID handoff.',
    },
    null,
    2,
  ),
);
