import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  assertDistinctComparativeVoiceIds,
  comparativeStudioRoleForSpeaker,
  comparativeStudioVoiceForSpeaker,
  isRecognizedComparativeStudioSpeaker,
  normalizeComparativeSpeakerLabel,
} from '../src/server/audio/comparativeStudioVoices.ts';
import {
  enforceHalalVocalDuffPrompt,
  proceduralAtmosphereWavBase64,
} from '../src/server/audio/elevenlabsSound.ts';
import {
  canonicalQuranUrl,
  canonicalSunnahUrl,
  canonicalSuttaCentralUrl,
  normalizeComparativeCanonicalUrl,
} from '../src/shared/research/canonicalUrls.ts';

describe('Second Descent studio cast + halal audio guardrails', () => {
  it('maps four roles to four distinct ElevenLabs voiceIds', () => {
    const ids = assertDistinctComparativeVoiceIds();
    assert.deepEqual(
      [
        comparativeStudioVoiceForSpeaker('Comparative Host')!.role,
        comparativeStudioVoiceForSpeaker('Islamic Scholar Desk')!.role,
        comparativeStudioVoiceForSpeaker('Buddhism Desk')!.role,
        comparativeStudioVoiceForSpeaker('Comparative Editor')!.role,
      ],
      ['host', 'islamic', 'tradition', 'comparative'],
    );
    assert.equal(new Set(ids).size, 4);
    assert.equal(comparativeStudioRoleForSpeaker('Christianity Desk'), 'tradition');
  });

  it('does not cast seven-agent personas onto the comparative host voice', () => {
    for (const label of ['Layla', 'Tariq', 'Zainab', 'Yusuf', 'Amina', 'Omar', 'Nadia']) {
      assert.equal(isRecognizedComparativeStudioSpeaker(label), false);
      assert.equal(comparativeStudioVoiceForSpeaker(label), null);
    }
    // Shared "Brother Feroz (Host)" label belongs to Islamic Card B registry cast.
    assert.equal(isRecognizedComparativeStudioSpeaker('Brother Feroz (Host)'), false);
    assert.equal(comparativeStudioVoiceForSpeaker('Brother Feroz (Host)'), null);
    assert.equal(isRecognizedComparativeStudioSpeaker('Comparative Host'), true);
    assert.equal(
      isRecognizedComparativeStudioSpeaker('Brother Feroz (Comparative Host)'),
      true,
    );
    assert.equal(
      normalizeComparativeSpeakerLabel('Brother Feroz (Host)'),
      'Brother Feroz (Comparative Host)',
    );
  });

  it('strips melodic instruments from music prompts', () => {
    const guarded = enforceHalalVocalDuffPrompt('soft piano and violin ambient with guitar');
    assert.match(guarded, /vocal humming|duff/i);
    assert.match(guarded, /NO string instruments/i);
    assert.match(guarded, /NO.*piano/i);
    // User-supplied instrument words are scrubbed before the hard ban lines.
    const withoutBanLines = guarded
      .split('\n')
      .filter(line => !/^NO |^Strictly|^human vocal|^Low,/i.test(line.trim()))
      .join(' ');
    assert.equal(/piano|violin|guitar/i.test(withoutBanLines), false);
  });

  it('mixes all cues after normalizing speech to a shared PCM rate', () => {
    const mix = readFileSync(
      new URL('../src/server/audio/comparativeEpisodeMix.ts', import.meta.url),
      'utf8',
    );
    assert.match(mix, /toPcmWav/);
    assert.match(mix, /cleanupWork\(work\)/);
    assert.match(mix, /mkdtempSync/);
    assert.match(mix, /beforeLineId/);
    assert.match(mix, /for \(let cueIdx = 0; cueIdx < cueList\.length/);
    assert.equal(mix.includes('cueFiles[0]'), false);
    assert.match(mix, /refusing empty episode|refusing partial/);
    assert.match(mix, /normalizeSpeechLoudness/);
    assert.match(mix, /dynaudnorm/);
    assert.match(mix, /soft-skipping \(not aborting episode\)/);
    assert.match(mix, /decodedSpeechCount/);
    assert.match(mix, /speechTimings\.map\(timing => \[timing\.lineId/);
    assert.match(mix, /normalize=0/);
    assert.match(mix, /afade=t=in.*adelay/);
    assert.match(mix, /refusing stacked-cue episode/);
    assert.match(mix, /FFMPEG_UNAVAILABLE|failCode/);
    assert.match(mix, /ffmpegAvailable|writeSilenceWavNode/);
    // Audible atmosphere levels via dB → linear (default ≈ −19 / −14; classic roundtable −19).
    assert.match(mix, /bedDb/);
    assert.match(mix, /chimeDb/);
    assert.match(mix, /bedVolume/);
    assert.match(mix, /chimeVolume/);
    assert.match(mix, /Math\.pow\(10, bedDb \/ 20\)/);
    // Radio continuity: stream_loop opening music beds across full speech duration.
    assert.match(mix, /stream_loop/);
    assert.match(mix, /fullBed/);
    assert.match(mix, /isFullEpisodeBed/);
    // Closing handoff ducks opening bed into closing-hum.
    assert.match(mix, /closingHumDelaySec/);
  });

  it('builds a non-silent procedural atmosphere WAV when ElevenLabs is unavailable', () => {
    const b64 = proceduralAtmosphereWavBase64(1.5, 'sfx');
    const buf = Buffer.from(b64, 'base64');
    assert.ok(buf.length > 44);
    assert.equal(buf.toString('utf8', 0, 4), 'RIFF');
    let peak = 0;
    for (let i = 44; i + 1 < buf.length; i += 2) {
      const sample = Math.abs(buf.readInt16LE(i));
      if (sample > peak) peak = sample;
    }
    assert.ok(peak > 100, `expected audible procedural peak, got ${peak}`);
  });

  it('grounds the well opening only when the opened record supports it', () => {
    const writer = readFileSync(
      new URL('../src/server/research/comparative/dossierWriter.ts', import.meta.url),
      'utf8',
    );
    assert.match(writer, /function recordSupportsWellScene/);
    assert.match(writer, /wellOpening/);
    assert.match(writer, /Before we name any doctrine, we open with the primary record itself/);
  });

  it('keeps Metta-specific localization gated to Snp 1.8 records in dossierWriter', () => {
    const writer = readFileSync(
      new URL('../src/server/research/comparative/dossierWriter.ts', import.meta.url),
      'utf8',
    );
    assert.match(writer, /function isMettaSuttaRecord/);
    assert.match(writer, /function isRahmahRecord/);
    assert.match(writer, /isMettaSuttaRecord\(record\)/);
    assert.match(writer, /never invent Metta\/Rahmah doctrine/);
    // Metta teaching body must only appear behind the Snp 1.8 gate.
    const mettaTeachingIdx = writer.indexOf('කරණීය මෙත්තා');
    const gateIdx = writer.indexOf('isMettaSuttaRecord(record)');
    assert.ok(mettaTeachingIdx > 0 && gateIdx > 0 && gateIdx < mettaTeachingIdx);
  });

  it('normalizes public canonical source URLs', () => {
    assert.equal(canonicalQuranUrl(21, 107, 108), 'https://quran.com/21/107-108');
    assert.equal(
      normalizeComparativeCanonicalUrl(
        'https://quranenc.com/en/browse/english_saheeh/21/107',
      ),
      'https://quran.com/21/107',
    );
    assert.equal(
      normalizeComparativeCanonicalUrl(
        'https://quranenc.com/api/v1/translation/aya/english_rwwad/21/107',
      ),
      'https://quran.com/21/107',
    );
    assert.equal(
      canonicalSuttaCentralUrl('snp1.8'),
      'https://suttacentral.net/snp1.8/en/sujato',
    );
    assert.equal(
      normalizeComparativeCanonicalUrl('http://localhost:5173/api/research/session/x'),
      null,
    );
    // Preserve sunnah.com collection:number colon (never rewrite to slash).
    assert.equal(canonicalSunnahUrl('bukhari:6013'), 'https://sunnah.com/bukhari:6013');
    assert.equal(
      normalizeComparativeCanonicalUrl(null, {
        work: 'Sahih al-Bukhari',
        locator: 'bukhari:6013',
        tradition: 'islam',
      }),
      'https://sunnah.com/bukhari:6013',
    );
  });
});
