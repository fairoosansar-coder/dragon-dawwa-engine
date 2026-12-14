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
    assert.deepEqual(extractSurahAyahRefs('See Qur’an 4:103 and 2:238'), [
      { surah: 4, ayah: 103 },
      { surah: 2, ayah: 238 },
    ]);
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

  it('refuses mushaf reciter for hadith-marked Arabic', () => {
    const quran = JSON.parse(
      readFileSync(path.join(root, 'public/data/quran-en.json'), 'utf8'),
    ) as { surahs: Array<{ v: Array<[string, string]> }> };
    const arabic = quran.surahs[0]!.v[0]![0]!;
    const match = matchHumanAyah({
      arabicText: arabic,
      surroundingText: 'Bukhari Hadith 1 reports this matn',
    });
    assert.equal(match, null);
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
          text: 'Qur’an 4:103 is clear. [SFX: soft chime] Also Bukhari 99999 is invented.',
        },
      ],
      evidence,
    );
    assert.equal(grounded.length, 1);
    assert.match(grounded[0]!.text, /Qur’an 4:103/);
    assert.doesNotMatch(grounded[0]!.text, /Bukhari 99999/);
    assert.match(grounded[0]!.text, /opened hadith evidence/i);
    assert.doesNotMatch(grounded[0]!.text, /SFX|AUDIO CUE/i);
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

  it('wires human ayah + forbids Arabic→seat fallback in Bayan and Roundtable packages', () => {
    const bayan = read('src/server/audio/bayanPackage.ts');
    const premix = read('src/server/audio/roundtablePremix.ts');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const parse = read('src/components/roundtable/parsePodcastScript.ts');
    const board = read('src/components/research/SevenAgentResearchBoard.tsx');
    const stage7 = read('src/server/sevenAgentService.ts');

    assert.match(bayan, /resolveHumanAyahClip/);
    assert.match(bayan, /Seat\/narrator TTS is forbidden for Arabic/);
    assert.doesNotMatch(bayan, /fall through to narrator voice on the Arabic text/);

    assert.match(premix, /resolveHumanAyahClip/);
    assert.match(premix, /Seat TTS is forbidden for Arabic/);
    assert.doesNotMatch(premix, /Fall through to seat voice if ar-XA is unavailable/);

    assert.match(parse, /Agent 07 is Shaykh Yusuf/);
    assert.match(pack, /splitArabicAndVernacular/);
    assert.match(pack, /never put EL delivery tags/);
    assert.match(board, /not Agent 07 card synthesis/);
    assert.match(board, /stopLeftoverBayanPlayback/);
    assert.match(stage7, /groundRoundtableTurns/);
  });

  it('splits Arabic ahead of vernacular for narrator handoff', () => {
    const parts = splitArabicAndVernacular(
      'Allah says: إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَوْقُوتًا — prayer is timed.',
    );
    assert.ok(parts.some(p => p.kind === 'arabic'));
    assert.ok(parts.some(p => p.kind === 'vernacular' && /timed|prayer/i.test(p.text)));
  });
});
