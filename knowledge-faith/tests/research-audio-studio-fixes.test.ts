import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyArabicSpeechKind,
  extractSurahAyahRefs,
  normalizeArabicForMatch,
  splitArabicAndVernacular,
} from '../src/shared/research/arabicSpeechKind.ts';
import {
  buildSpokenEvidenceIndex,
  groundRoundtableTurns,
  spokenEvidenceIdentifiers,
} from '../src/shared/research/groundSpokenScript.ts';
import {
  deriveStudioPlaybackState,
  validateStudioAudioReadiness,
} from '../src/shared/research/archiveSession.ts';
import { parsePodcastScript } from '../src/components/roundtable/parsePodcastScript.ts';
import { studioCastIdForSpeaker } from '../src/shared/agentRegistry.ts';
import { matchHumanAyah } from '../src/server/audio/humanAyahAudio.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Research audio studio fixes', () => {
  it('maps AGENT 7 / AGENT 07 labels to Shaykh Yusuf, not Amina', () => {
    const lines = parsePodcastScript(
      'HOST: Welcome.\nAGENT 7: The synthesis closes.\nAGENT 07: Amen.\nDR. AMINA: Lexical note.',
    );
    assert.equal(lines[1]?.speaker, 'Shaykh Yusuf al-Azhari');
    assert.equal(lines[2]?.speaker, 'Shaykh Yusuf al-Azhari');
    assert.equal(lines[3]?.speaker, 'Dr. Amina al-Kindi');
    assert.equal(studioCastIdForSpeaker('AGENT 7'), '07');
    assert.equal(studioCastIdForSpeaker('Shaykh Yusuf al-Azhari'), '07');
  });

  it('classifies Qur’an vs hadith/du‘ā Arabic and extracts Surah:Ayah', () => {
    assert.equal(
      classifyArabicSpeechKind({
        arabicText: 'حَافِظُوا عَلَى الصَّلَوَاتِ',
        surroundingText: 'Qur’an 2:238 says',
      }),
      'quran',
    );
    assert.equal(
      classifyArabicSpeechKind({
        arabicText: 'اللهم صل على محمد',
        surroundingText: 'Closing du‘a',
      }),
      'hadith_or_dua',
    );
    assert.deepEqual(extractSurahAyahRefs('See Qur’an 4:103 and Surah 2:238'), [
      { surah: 4, ayah: 103 },
      { surah: 2, ayah: 238 },
    ]);
    assert.deepEqual(extractSurahAyahRefs('Meet at 4:103 today'), []);
  });

  it('matches Al-Fatihah 1:1 exactly for human mushaf audio', () => {
    const quran = JSON.parse(
      readFileSync(path.join(root, 'public/data/quran-en.json'), 'utf8'),
    ) as { surahs: Array<{ v: Array<[string, string]> }> };
    const arabic = quran.surahs[0]!.v[0]![0]!;
    const match = matchHumanAyah({
      arabicText: arabic,
      surroundingText: 'Opening Qur’an 1:1',
    });
    assert.ok(match);
    assert.equal(match!.surah, 1);
    assert.equal(match!.ayah, 1);
    assert.equal(match!.globalAyahNumber, 1);
    assert.equal(match!.reciterId, 'ar.alafasy');
    assert.match(match!.audioUrl, /cdn\.islamic\.network.*ar\.alafasy\/1\.mp3/);
    assert.equal(
      normalizeArabicForMatch(arabic),
      normalizeArabicForMatch(match!.arabic),
    );
  });

  it('refuses mushaf reciter for hadith-marked Arabic and rejects loose substring matches', () => {
    const quran = JSON.parse(
      readFileSync(path.join(root, 'public/data/quran-en.json'), 'utf8'),
    ) as { surahs: Array<{ v: Array<[string, string]> }> };
    const arabic = quran.surahs[0]!.v[0]![0]!;
    assert.equal(
      matchHumanAyah({
        arabicText: arabic,
        surroundingText: 'Bukhari Hadith 1 reports this matn',
      }),
      null,
    );
    // Opened Qur’an dossier hints must not override an explicit hadith/du‘ā clip.
    assert.equal(
      matchHumanAyah({
        arabicText: arabic,
        surroundingText: 'Closing du‘a after the lesson',
        hints: [{ surah: 1, ayah: 1, locator: 'Qur’an 1:1' }],
      }),
      null,
    );
    assert.equal(
      classifyArabicSpeechKind({
        arabicText: arabic,
        surroundingText: 'Sahih Muslim reports the Prophet ﷺ said',
        quranLocator: 'Qur’an 1:1',
      }),
      'hadith_or_dua',
    );
    // Fragment of 2:255 must not resolve to a longer/shorter ayah.
    const ayatKursi = quran.surahs[1]!.v[254]![0]!;
    const fragment = ayatKursi.slice(0, Math.max(20, Math.floor(ayatKursi.length / 3)));
    assert.equal(
      matchHumanAyah({
        arabicText: fragment,
        surroundingText: 'Qur’an 2:255',
        hints: [{ surah: 2, ayah: 255 }],
      }),
      null,
    );
  });

  it('matches short exact ayahs when Surah:Ayah hints are present', () => {
    const quran = JSON.parse(
      readFileSync(path.join(root, 'public/data/quran-en.json'), 'utf8'),
    ) as { surahs: Array<{ v: Array<[string, string]> }> };
    // 112:1 is short — historically misclassified as du‘ā without a locator.
    const arabic = quran.surahs[111]!.v[0]![0]!;
    const match = matchHumanAyah({
      arabicText: arabic,
      surroundingText: arabic,
      hints: [{ surah: 112, ayah: 1, locator: 'Qur’an 112:1' }],
    });
    assert.ok(match);
    assert.equal(match!.surah, 112);
    assert.equal(match!.ayah, 1);
  });

  it('grounds roundtable turns: strips stage directions and unopened citations', () => {
    const evidence = buildSpokenEvidenceIndex({
      passages: [
        {
          locator: 'Qur’an 4:103',
          text: 'Indeed, prayer has been decreed upon the believers a decree of specified times.',
          arabic: 'إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَوْقُوتًا',
        },
        {
          locator: 'Sahih Muslim 1907',
          collection: 'Muslim',
          number: '1907',
          text: 'Prayer is light.',
        },
      ],
    });
    const ids = spokenEvidenceIdentifiers(evidence);
    assert.ok(ids.includes('quran:4:103'));
    assert.ok(ids.includes('muslim:1907'));

    const grounded = groundRoundtableTurns(
      [
        {
          speaker: 'Brother Feroz (Host)',
          role: 'Host',
          voiceProfile: 'tariq',
          text: '[AUDIO CUE: INTRO UP]',
        },
        {
          speaker: 'Dr. Layla al-Kasimi',
          role: 'Qur’an',
          voiceProfile: 'noor',
          text: 'Qur’an 4:103 is clear. [SFX: soft chime] Also Sahih al-Bukhari 99999 is invented. Meet at 4:30. A Muslim 5 times a day.',
        },
      ],
      evidence,
    );
    assert.equal(grounded.length, 1);
    assert.match(grounded[0]!.text, /Qur’an 4:103/);
    assert.doesNotMatch(grounded[0]!.text, /Bukhari 99999/);
    assert.match(grounded[0]!.text, /opened hadith evidence/i);
    assert.doesNotMatch(grounded[0]!.text, /SFX|AUDIO CUE/i);
    assert.match(grounded[0]!.text, /Meet at 4:30/);
    assert.match(grounded[0]!.text, /A Muslim 5 times/);
  });

  it('derives distinct ready / playable / master / failed playback states', () => {
    assert.equal(
      deriveStudioPlaybackState({
        scriptReady: true,
        payload: null,
        audioReadiness: 'unknown',
      }),
      'ready',
    );
    assert.equal(
      deriveStudioPlaybackState({
        scriptReady: true,
        payload: { audioUrl: '/a.mp3' },
        audioReadiness: 'unknown',
      }),
      'playable',
    );
    assert.equal(
      deriveStudioPlaybackState({
        scriptReady: true,
        payload: {
          audioUrl: '/a.mp3',
          language: 'en',
          trackKind: 'bayan',
          scriptDigest: 'abc',
        },
        audioReadiness: validateStudioAudioReadiness(
          {
            audioUrl: '/a.mp3',
            language: 'en',
            trackKind: 'bayan',
            scriptDigest: 'abc',
          },
          { language: 'en', trackKind: 'bayan', scriptDigest: 'abc' },
        ),
      }),
      'master',
    );
    assert.equal(
      deriveStudioPlaybackState({
        scriptReady: true,
        payload: { audioUrl: '/a.mp3', language: 'ta' },
        audioReadiness: 'mismatch',
      }),
      'failed',
    );
  });

  it('wires Bayan same-narrator Arabic + keeps Roundtable human ayah', () => {
    const bayan = read('src/server/audio/bayanPackage.ts');
    const premix = read('src/server/audio/roundtablePremix.ts');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const parse = read('src/components/roundtable/parsePodcastScript.ts');
    const board = read('src/components/research/SevenAgentResearchBoard.tsx');
    const stage7 = read('src/server/sevenAgentService.ts');
    const bayanAudio = read('src/shared/research/bayanAudio.ts');

    assert.match(bayan, /BAYAN_ELEVENLABS_NARRATOR_VOICE_ID/);
    assert.match(bayan, /same_narrator/);
    assert.match(bayan, /BAYAN_ARABIC_HUMAN_RECITER/);
    assert.match(bayan, /Refusing human mushaf \/ ar-XA silent substitute/);
    assert.match(bayan, /synthesizeRegistryElevenLabsVoice/);
    assert.match(bayanAudio, /BAYAN_MASTER_REVISION/);
    assert.match(bayanAudio, /v22-same-narrator-ar/);

    assert.match(premix, /resolveHumanAyahClip/);
    assert.match(premix, /Seat TTS is forbidden for Arabic/);
    assert.match(premix, /rt-premix-v22-human-ayah-no-seat/);
    assert.match(premix, /human-ayah\+ar-xa-no-seat/);
    assert.doesNotMatch(premix, /Fall through to seat voice if ar-XA is unavailable/);

    assert.match(parse, /Agent 07 is Shaykh Yusuf/);
    assert.match(pack, /splitArabicAndVernacular/);
    assert.match(pack, /atomic Arabic then vernacular LBL rows/);
    assert.match(pack, /bayanLblSourceToSegRef/);
    assert.match(pack, /bayanLblStartForSegment/);
    assert.match(pack, /Number\.MAX_SAFE_INTEGER/);
    assert.match(pack, /never compare them to post-batch/);
    assert.match(pack, /Never blank a/);
    assert.match(pack, /just because it \*starts\* with a cue/);
    assert.match(pack, /Keep one slot per turn/);
    assert.match(pack, /BAYAN_MASTER_REVISION/);
    assert.match(pack, /sameNarratorArabic:\s*true/);
    assert.match(pack, /bayanNarratorSpeaker\('narrator'\)/);
    assert.match(bayan, /lang:\s*'ar'/);
    const hadithTts = read('src/server/elevenlabsTts.ts');
    assert.match(hadithTts, /detectTtsLangKind\(cleaned\) === 'arabic'/);
    assert.match(hadithTts, /sameNarratorArabic === true/);
    assert.match(hadithTts, /arabic-lbl-v4-bayan-same-narrator/);
    assert.match(hadithTts, /effectiveModel/);
    assert.match(hadithTts, /elevenlabs-same-narrator/);
    assert.match(hadithTts, /lang: 'ar'/);
    assert.match(hadithTts, /Refusing human mushaf \/ ar-XA silent substitute/);
    assert.match(hadithTts, /resolveHumanAyahClip/);
    assert.match(hadithTts, /synthesizeArabicVerseClip/);
    const lineTts = read('src/lib/lineByLineTts.ts');
    assert.match(lineTts, /sameNarratorArabic/);
    assert.match(lineTts, /browser SpeechSynthesis was not used/);
    assert.match(lineTts, /failSameNarratorArabic/);
    assert.match(lineTts, /detectTtsLangKind\(lineText\) === 'arabic'/);
    assert.match(lineTts, /status: 'failed'/);
    assert.match(pack, /bayanLblOwnsTransport/);
    assert.match(pack, /Keep audioOwnerRef \/ ownedLblSessionRef/);
    assert.match(pack, /sharedLineTts\.getSnapshot\(\)\.status === 'failed'/);
    assert.match(pack, /audioOwnerRef\.current === 'mix'\) return/);
    assert.match(pack, /live\.status !== 'failed'/);
    assert.match(read('server.ts'), /sameNarratorArabic/);
    assert.ok(board.includes('title="Full Bayan (Card A master)"'));
    assert.match(board, /Play full Bayan · Card A/);
    assert.match(board, /stopLeftoverBayanPlayback/);
    assert.match(stage7, /groundRoundtableTurns/);
    assert.match(stage7, /groundStage7Turns/);
  });

  it('splits Arabic ahead of vernacular for narrator handoff', () => {
    const parts = splitArabicAndVernacular(
      'Allah says: إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَوْقُوتًا — prayer is timed.',
    );
    assert.ok(parts.some(p => p.kind === 'arabic'));
    assert.ok(parts.some(p => p.kind === 'vernacular' && /timed|prayer/i.test(p.text)));
  });
});
