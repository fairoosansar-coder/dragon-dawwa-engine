import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertDistinctComparativeVoiceIds,
  comparativeStudioRoleForSpeaker,
  comparativeStudioVoiceForSpeaker,
} from '../src/server/audio/comparativeStudioVoices.ts';
import { enforceHalalVocalDuffPrompt } from '../src/server/audio/elevenlabsSound.ts';
import {
  canonicalQuranUrl,
  canonicalSuttaCentralUrl,
  normalizeComparativeCanonicalUrl,
} from '../src/shared/research/canonicalUrls.ts';

describe('Second Descent studio cast + halal audio guardrails', () => {
  it('maps four roles to four distinct ElevenLabs voiceIds', () => {
    const ids = assertDistinctComparativeVoiceIds();
    assert.deepEqual(
      [
        comparativeStudioVoiceForSpeaker('Brother Feroz (Host)').role,
        comparativeStudioVoiceForSpeaker('Islamic Scholar Desk').role,
        comparativeStudioVoiceForSpeaker('Buddhism Desk').role,
        comparativeStudioVoiceForSpeaker('Comparative Editor').role,
      ],
      ['host', 'islamic', 'tradition', 'comparative'],
    );
    assert.equal(new Set(ids).size, 4);
    assert.equal(comparativeStudioRoleForSpeaker('Christianity Desk'), 'tradition');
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
  });
});
