import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AGENT07_ORATOR_BAYAN_CRAFT,
  LOGICAL_DISCOVERY_ARC,
  dossierLanguageInstruction,
} from '../src/server/research/agentConfig.ts';
import { citedRoundtableFromAgents } from '../src/server/sevenAgentService.ts';
import { studioDirection } from '../src/shared/research/studioDialogue.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

type Payload = Parameters<typeof citedRoundtableFromAgents>[1];
const fixture = {
  quransummary: 'The opened ayah answers reliance with trust.',
  hadithSummary: 'Bukhari prints a numbered report about gifts.',
  isnadSummary: 'The opened chain names continuous thiqah narrators.',
  fiqhSummary: 'All four madhhabs treat a gift as non-loan.',
  maqasidSummary: 'The root preserves Hifz al-Mal without wasting wealth.',
  scienceSummary: 'Staged-change research rediscovers identity norms before institutions.',
  executiveSummary: 'Look at whether repayment was agreed.',
} as Payload;

describe('broadcast narrative storytelling (Stage-2)', () => {
  it('bans committee roll-call and requires Logical Discovery Arc in prompts', () => {
    assert.match(LOGICAL_DISCOVERY_ARC, /Paradox \/ Tension/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Investigation & Pushback/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Turning Point/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Deeper Logic/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Mind-Opening Climax/);
    assert.match(LOGICAL_DISCOVERY_ARC, /NEVER a dry committee|FORBIDDEN: speakers simply repeating/i);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /master orator/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /vivid metaphors/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /rhetorical questions/);
    for (const lang of ['en', 'ta', 'si'] as const) {
      const instr = dossierLanguageInstruction(lang);
      assert.match(instr, /Logical Discovery Arc|LOGICAL DISCOVERY ARC/);
      assert.match(instr, /roll-call|committee/i);
      assert.match(studioDirection(lang), /Logical Discovery Arc|Paradox|Pushback/);
    }
    const native = read('src/server/nativeRoundtable.ts');
    const service = read('src/server/sevenAgentService.ts');
    assert.match(native, /LOGICAL_DISCOVERY_ARC/);
    assert.match(service, /LOGICAL_DISCOVERY_ARC/);
    assert.match(service, /AGENT07_ORATOR_BAYAN_CRAFT/);
    assert.match(service, /seven-agent-v13/);
  });

  it('orders the deterministic fallback as Logical Discovery Arc, not agent roll-call', () => {
    const turns = citedRoundtableFromAgents('Is a gift really a loan?', fixture, [], 'en');
    assert.equal(turns.length, 11);
    assert.equal(turns[0]!.speaker, 'Brother Feroz (Host)');
    assert.equal(turns[1]!.speaker, 'Brother Feroz (Host)');
    assert.match(turns[1]!.text, /tension|proof|wisdom|Dragon Dawwa Live/i);
    assert.doesNotMatch(turns[1]!.text, /convene Qur.?an, Hadith, Isnad, Fiqh, Maqasid, Science, and Bayan/i);
    assert.equal(turns[2]!.speaker, 'Dr. Layla al-Kasimi');
    assert.equal(turns[3]!.speaker, 'Brother Feroz (Host)'); // Investigation & Pushback
    assert.equal(turns[4]!.speaker, 'Dr. Tariq al-Mansoor'); // Turning Point
    assert.equal(turns[5]!.speaker, 'Shaykh Imran al-Hasani');
    assert.equal(turns[6]!.speaker, 'Shaykh Farhan al-Rashed'); // Deeper Logic
    assert.equal(turns[7]!.speaker, 'Dr. Amina al-Kindi');
    assert.equal(turns[8]!.speaker, 'Dr. Zainab al-Mubarak'); // Mind-Opening Climax
    assert.equal(turns[9]!.speaker, 'Shaykh Yusuf al-Azhari');
    assert.equal(turns[10]!.speaker, 'Brother Feroz (Host)');
  });

  it('aims Investigation & Pushback at evidence-ready Hadith when Qur’an is a limitation stub', () => {
    const turns = citedRoundtableFromAgents(
      'Is a gift really a loan?',
      {
        ...fixture,
        quransummary: '',
        // Hadith carries the only opened claim Feroz should stress-test.
      } as Payload,
      [],
      'en',
    );
    // Probe still precedes Turning Point so Tariq → Imran stay contiguous.
    const probe = turns[3]!;
    assert.equal(probe.speaker, 'Brother Feroz (Host)');
    assert.doesNotMatch(probe.text, /short spoken version|not available from the opened/i);
    assert.match(probe.text, /Wait\.|passage itself|how you read it|which words/i);
    assert.equal(turns[4]!.speaker, 'Dr. Tariq al-Mansoor');
    assert.match(turns[4]!.text, /gift|Bukhari|exchange/i);
    assert.equal(turns[5]!.speaker, 'Shaykh Imran al-Hasani');
    assert.match(turns[5]!.text, /Tariq just opened|chain/i);
  });

  it('omits Investigation & Pushback when neither Qur’an nor Hadith evidence is ready', () => {
    const turns = citedRoundtableFromAgents(
      'Is a gift really a loan?',
      {
        ...fixture,
        quransummary: '',
        hadithSummary: '',
      } as Payload,
      [],
      'en',
    );
    assert.equal(turns.length, 10);
    assert.equal(turns[2]!.speaker, 'Dr. Layla al-Kasimi');
    assert.equal(turns[3]!.speaker, 'Dr. Tariq al-Mansoor');
    assert.equal(turns[4]!.speaker, 'Shaykh Imran al-Hasani');
  });
});
