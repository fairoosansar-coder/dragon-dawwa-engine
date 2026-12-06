import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LIVE_DOSSIER_OUTPUT_SCHEMA,
  dossierLanguageInstruction,
} from '../src/server/research/agentConfig.ts';
import { citedRoundtableFromAgents } from '../src/server/sevenAgentService.ts';
import { prepSpokenBroadcastProsody } from '../src/shared/research/bayanAudio.ts';
import { seekerSubQuestionOutline } from '../src/shared/research/questions.ts';
import { studioDirection } from '../src/shared/research/studioDialogue.ts';
import { AGENT_REGISTRY, STUDIO_CAST_ORDER } from '../src/shared/agentRegistry.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

type Payload = Parameters<typeof citedRoundtableFromAgents>[1];
const fixture = {
  quransummary: 'The opened ayah answers reliance with trust.',
  hadithSummary: 'Bukhari prints a numbered report about gifts.',
  isnadSummary: 'The opened chain names continuous thiqah narrators.',
  fiqhSummary: 'All four madhhabs treat a gift as non-loan.',
  maqasidSummary: 'The root preserves Hifz al-Mal without wasting wealth.',
  scienceSummary: 'No experiment was included in the evidence.',
  executiveSummary: 'Look at whether repayment was agreed.',
} as Payload;

describe('two-stage deep synthesis + podcast realism', () => {
  it('raises Stage-1 schema depth for Agents 01–06 primary texts', () => {
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /STAGE 1/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /SUB-QUESTIONS/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Surah:Ayah/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Ibn Kath/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /al-Ṭabarī|al-Tabari|Ṭabarī|Tabari/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Qurṭubī|Qurtub/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Bukhari \/ Muslim \/ Sunan/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /SPECIFIC Isnad\/Rijal/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /four Madhhabs/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Shurut/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Hifz al-Din/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Hifz al-Nafs/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Hifz al-Nasl/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Hifz al-Aql/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Hifz al-Mal/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /empirical fields/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /STAGE 2/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /800–1200 words/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /8-VOICE SCHOLARLY ROUNDTABLE/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Chris\/Daniel\/Bill\/Sarah/);
  });

  it('outlines seeker sub-questions for Stage-1 enforcement', () => {
    const numbered = seekerSubQuestionOutline(
      '1. What does the ayah say?\n2. How do the four madhhabs apply it?\n3. What science claim is cautious?',
    );
    assert.equal(numbered.length, 3);
    assert.match(numbered[0]!, /ayah/i);
    assert.match(numbered[1]!, /madhhab/i);
    const single = seekerSubQuestionOutline('What is tawakkul?');
    assert.equal(single.length, 1);
  });

  it('builds an ordinary 8-voice documentary roundtable from the registry cast', () => {
    const turns = citedRoundtableFromAgents('Is a gift really a loan?', fixture, [], 'en');
    assert.equal(turns.length, 10);
    const speakers = new Set(turns.map(t => t.speaker));
    assert.equal(speakers.size, 8);
    for (const id of STUDIO_CAST_ORDER) {
      assert.equal(speakers.has(AGENT_REGISTRY[id].name), true, AGENT_REGISTRY[id].name);
    }
    assert.equal(turns.some(t => /^(HOST|HADITH|FIQH|SCIENCE)$/i.test(t.speaker)), false);
    assert.equal(turns.some(t => /Chris|Daniel|Bill|Sarah/i.test(t.speaker)), false);
  });

  it('requires breath-pause / em-dash spoken prosody in studio direction + TTS prep', () => {
    assert.match(studioDirection('en'), /\.\.\./);
    assert.match(studioDirection('en'), /—/);
    assert.match(studioDirection('en'), /8-voice|Brother Feroz/);
    assert.match(dossierLanguageInstruction('en'), /\.\.\.|—/);
    assert.match(dossierLanguageInstruction('ta'), /8-Voice|breath pauses/);
    assert.match(dossierLanguageInstruction('si'), /breath pauses/);
    const prepped = prepSpokenBroadcastProsody(
      'Wait a second - the ayah itself says trust... then act. [SFX: chime]',
    );
    assert.match(prepped, /—/);
    assert.match(prepped, /\.\.\./);
    assert.doesNotMatch(prepped, /\[SFX/i);
  });

  it('keeps Card B LIVE ACOUSTIC STUDIO STAGE on registry orbs with mix fail surfacing', () => {
    const stage = read('src/components/research/SevenAgentLiveStudioStage.tsx');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const board = read('src/components/research/SevenAgentResearchBoard.tsx');
    const service = read('src/server/sevenAgentService.ts');
    const server = read('server.ts');
    assert.match(stage, /LIVE ACOUSTIC STUDIO STAGE/);
    assert.match(stage, /Dr\. Layla al-Kasimi/);
    assert.match(stage, /Shaykh Yusuf al-Azhari/);
    assert.equal(stage.includes('Chris · Daniel · Bill · Sarah'), false);
    assert.match(pack, /mix\?\.failCode/);
    assert.match(board, /falling back to voice-only playback/);
    assert.equal(board.includes('Studio mix unavailable — using voice-only playback'), false);
    assert.match(server, /bedDb: -20\.5/);
    assert.match(server, /chimeDb: -15/);
    assert.match(server, /synthesizeRoundtableStudioVoice/);
    assert.match(service, /maxTokens:\s*16384/);
    assert.match(service, /maxTokens:\s*8192/);
    assert.match(service, /seven-agent-v9/);
  });
});
