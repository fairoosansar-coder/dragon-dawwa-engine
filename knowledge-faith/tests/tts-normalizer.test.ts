import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countArabicScriptBlocks,
  normalizeHadithNumberForSpeech,
  normalizeSurahAyahForSpeech,
  normalizeTextForTts,
  splitArabicAndVernacular,
} from '../src/server/audio/ttsNormalizer.ts';
import { ARABIC_TTS_VOICE } from '../src/server/audio/arabicVerseTts.ts';
import { BAYAN_ELEVENLABS_TIMEOUT_MS } from '../src/server/audio/bayanVoices.ts';
import { stampRoundtableChapters } from '../src/shared/sevenAgentTypes.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('TTS normalizer — Surah:Ayah & Hadith numbers', () => {
  it('speaks Surah:Ayah without clock-time reading', () => {
    assert.equal(normalizeSurahAyahForSpeech('See 9:60 carefully.', 'en'), 'See Surah 9, verse 60 carefully.');
    assert.equal(
      normalizeSurahAyahForSpeech('பார்க்க 9:60', 'ta'),
      'பார்க்க சூரா 9, வசனம் 60',
    );
    assert.equal(
      normalizeSurahAyahForSpeech('බලන්න 9:60', 'si'),
      'බලන්න සූරා 9, වාක්‍ය 60',
    );
  });

  it('speaks Hadith collection numbers as localized speech', () => {
    assert.match(normalizeHadithNumberForSpeech('Bukhari 7563 says…', 'en'), /Hadith 7563/);
    assert.match(normalizeHadithNumberForSpeech('Bukhari 7563 says…', 'ta'), /புகாரி ஹதீஸ் 7563/);
    assert.match(normalizeHadithNumberForSpeech('Bukhari 7563 says…', 'si'), /බුහාරි හදීස් 7563/);
  });

  it('transliterates Islamic names for ta/si TTS while preserving Arabic', () => {
    const ta = normalizeTextForTts(
      'Brother Feroz asks Shaykh Yusuf al-Azhari about Sahih al-Bukhari 1 and 2:255.',
      'ta',
    );
    assert.match(ta, /சகோதரர் ஃபெரோஸ்/);
    assert.match(ta, /ஷேக் யூசுப் அல்-அஸ்ஹரி/);
    assert.match(ta, /ஸஹீஹ் அல்-புகாரி ஹதீஸ் 1|ஸஹீஹ் அல்-புகாரி/);
    assert.match(ta, /சூரா 2, வசனம் 255/);

    const withArabic = normalizeTextForTts(
      'Dr. Layla recited وَقُل رَّبِّ زِدْنِى عِلْمًا then explained 96:1.',
      'ta',
    );
    assert.match(withArabic, /[\u0600-\u06FF]/);
    assert.match(withArabic, /சூரா 96, வசனம் 1/);
  });
});

describe('Arabic speech split + Bayan zero-stall wiring', () => {
  it('splits Arabic blocks ahead of vernacular translation', () => {
    const parts = splitArabicAndVernacular(
      'Anchor: إِنَّ مَعَ الْعُسْرِ يُسْرًا — with hardship comes ease (94:5).',
    );
    assert.ok(parts.some(p => p.kind === 'arabic'));
    assert.ok(parts.some(p => p.kind === 'vernacular'));
    assert.equal(parts.find(p => p.kind === 'arabic')!.text.includes('عُسْر'), true);
    assert.equal(countArabicScriptBlocks([parts.map(p => p.text).join(' ')]), 1);
  });

  it('preserves single letters, marks, quotations and adjacent vernacular', () => {
    for (const quote of ['ق', 'صٓ', '«مُدْهَامَّتَانِ»', 'ﷲ', 'إِنَّ مَعَ الْعُسْرِ يُسْرًا.']) {
      assert.deepEqual(splitArabicAndVernacular(`Before ${quote} after.`), [
        { kind: 'vernacular', text: 'Before' },
        { kind: 'arabic', text: quote },
        { kind: 'vernacular', text: 'after.' },
      ]);
    }
    assert.deepEqual(splitArabicAndVernacular('Reference ١٢ is next.'), [
      { kind: 'vernacular', text: 'Reference ١٢ is next.' },
    ]);
  });

  it('keeps ar-XA Wavenet-B / Standard-B reverent settings', () => {
    assert.equal(ARABIC_TTS_VOICE.primary, 'ar-XA-Wavenet-B');
    assert.equal(ARABIC_TTS_VOICE.fallback, 'ar-XA-Standard-B');
    assert.equal(ARABIC_TTS_VOICE.speakingRate, 0.86);
    assert.equal(ARABIC_TTS_VOICE.pitch, -2.0);
    assert.equal(BAYAN_ELEVENLABS_TIMEOUT_MS, 0);
  });

  it('speaks percentages in ta/si before TTS', () => {
    assert.match(normalizeTextForTts('Zakat is 2.5% of wealth.', 'ta'), /2\.5 சதவீதம்/);
    assert.match(normalizeTextForTts('Zakat is 2.5% of wealth.', 'si'), /2\.5 ප්‍රතිශතය/);
    assert.match(normalizeTextForTts('Zakat is 2.5% of wealth.', 'en'), /2\.5 percent/);
  });

  it('strips expressive cues and chunks Google Bayan speech by UTF-8 budget', () => {
    const bayan = read('src/server/audio/bayanVoices.ts');
    const ffmpeg = read('src/server/audio/ffmpegTools.ts');
    assert.match(bayan, /prepSpokenBroadcastProsody/);
    assert.match(bayan, /chunkSpeechForGoogleTts/);
    assert.match(bayan, /GOOGLE_TTS_MAX_INPUT_BYTES|GEMINI_CLOUD_TTS_MAX_INPUT_BYTES/);
    assert.match(bayan, /stitchMp3Parts/);
    assert.match(ffmpeg, /concat.*-safe|'-f',\s*'concat'/);
    assert.equal(/Buffer\.concat\(mp3Parts\)/.test(bayan), false);
    assert.match(bayan, /BAYAN_GOOGLE_VOICES|assertMaleOnlyBayanVoice/);
  });

  it('does not treat per-attempt TTS timeouts as client cancel', () => {
    const arabic = read('src/server/audio/arabicVerseTts.ts');
    const bayan = read('src/server/audio/bayanVoices.ts');
    assert.match(arabic, /if \(signal\?\.aborted\)/);
    assert.equal(/TimeoutError.*AbortError|AbortError.*TimeoutError/.test(arabic), false);
    assert.match(bayan, /Caller cancel aborts the package/);
  });

  it('wires normalizer + arabic + parallel Bayan + continuous Play', () => {
    const premix = read('src/server/audio/roundtablePremix.ts');
    const bayanPkg = read('src/server/audio/bayanPackage.ts');
    const bayanVoices = read('src/server/audio/bayanVoices.ts');
    const bayanMix = read('src/server/audio/bayanMeditativeMix.ts');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const native = read('src/server/nativeRoundtable.ts');
    const director = read('src/server/audio/prosodyDirector.ts');
    assert.match(premix, /normalizeTextForTts/);
    assert.match(premix, /synthesizeStudioArabicMasterClip/);
    assert.match(premix, /bedDb:\s*-19/);
    assert.match(premix, /variableTurnGaps:\s*true/);
    assert.match(premix, /groupSegmentsIntoBatches/);
    assert.match(bayanPkg, /mapWithConcurrency/);
    assert.match(bayanPkg, /synthesizeStudioArabicMasterClip/);
    assert.match(bayanPkg, /normalizeTextForTts/);
    assert.match(bayanMix, /concat.*-safe|'-f',\s*'concat'/);
    assert.match(bayanVoices, /BAYAN_GOOGLE_VOICES|synthesizeBayanGoogleCloud/);
    assert.match(bayanVoices, /assertMaleOnlyBayanVoice/);
    assert.match(pack, /fetchBayanMix|fetchRoundtableMix/);
    assert.match(pack, /startBayanLineByLine|startRoundtableLineByLine/);
    assert.match(director, /quran_tarteel/);
    assert.match(native, /LOGICAL DISCOVERY ARC|Logical Discovery Arc|Cold Open Hook|NAMED NATURAL HANDOFFS/);
  });

  it('stamps the true 5-act documentary chapters', () => {
    const stamped = stampRoundtableChapters([
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Hook.' },
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Welcome panel.' },
      { speaker: 'Dr. Tariq al-Mansoor', role: 'Hadith', voiceProfile: 'tariq', text: 'Evidence.' },
      { speaker: 'Shaykh Farhan al-Rashed', role: 'Fiqh', voiceProfile: 'yusuf', text: 'Ruling.' },
      { speaker: 'Dr. Zainab al-Mubarak', role: 'Science Foresight', voiceProfile: 'noor', text: 'Foresight.' },
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Du’a.' },
    ]);
    assert.equal(stamped[0]!.chapter, 'Cold Open Hook');
    assert.equal(stamped[0]!.actId, 'opening_scene');
    assert.equal(stamped[1]!.chapter, 'Host Welcome & Panel');
    assert.match(stamped[2]!.chapter || '', /Scriptural Evidence/);
    assert.match(stamped[3]!.chapter || '', /Climax/);
    assert.match(stamped[4]!.chapter || '', /Climax|Science/);
    assert.match(stamped[5]!.chapter || '', /Closing Takeaway/);
    assert.equal(stamped[5]!.actId, 'closing');
  });
});
