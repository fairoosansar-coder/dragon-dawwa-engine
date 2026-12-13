import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LIVE_DOSSIER_OUTPUT_SCHEMA,
  LOGICAL_DISCOVERY_ARC,
  AGENT07_ORATOR_BAYAN_CRAFT,
  dossierLanguageInstruction,
} from '../src/server/research/agentConfig.ts';
import { citedRoundtableFromAgents } from '../src/server/sevenAgentService.ts';
import {
  prepElevenLabsDeliverySpeech,
  prepSpokenBroadcastProsody,
} from '../src/shared/research/bayanAudio.ts';
import { seekerSubQuestionOutline } from '../src/shared/research/questions.ts';
import { speakableTurn, studioDirection } from '../src/shared/research/studioDialogue.ts';
import { AGENT_REGISTRY, STUDIO_CAST_ORDER } from '../src/shared/agentRegistry.ts';
import { mergePostSynthesisTurns } from '../src/server/sevenAgentService.ts';
import { userFacingResearchQuestion } from '../src/shared/modernWorldBenchmarks.ts';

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
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /700–1000 words/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /8-VOICE SCHOLARLY ROUNDTABLE/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /LOGICAL DISCOVERY ARC|Logical Discovery Arc/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /committee roll-call/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Chris\/Daniel\/Bill\/Sarah/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Paradox \/ Tension/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Investigation & Pushback/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Turning Point/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Deeper Logic/);
    assert.match(LOGICAL_DISCOVERY_ARC, /Mind-Opening Climax/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /vivid metaphors/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /rhetorical questions/);
  });

  it('outlines seeker sub-questions for Stage-1 enforcement', () => {
    const numbered = seekerSubQuestionOutline(
      '1. What does the ayah say?\n2. How do the four madhhabs apply it?\n3. What science claim is cautious?',
    );
    assert.equal(numbered.length, 3);
    assert.match(numbered[0]!, /ayah/i);
    assert.match(numbered[1]!, /madhhab/i);
    // Production path collapses newlines — flattened numbered lists must still split.
    const flattened = seekerSubQuestionOutline(
      '1. Explain the ayah. 2. Compare the madhhabs.'.replace(/\s+/g, ' '),
    );
    assert.equal(flattened.length, 2);
    assert.match(flattened[0]!, /ayah/i);
    assert.match(flattened[1]!, /madhhab/i);
    // Preamble before the first marker must still yield the list.
    const preamble = seekerSubQuestionOutline(
      'Please answer both: 1. Explain the ayah. 2. Compare the madhhabs.'.replace(/\s+/g, ' '),
    );
    assert.equal(preamble.length, 2);
    assert.match(preamble[0]!, /ayah/i);
    // Space-separated items without sentence terminators between markers.
    const spaced = seekerSubQuestionOutline(
      '1. Explain the ayah 2. Compare the madhhabs 3. Note the science caution'.replace(/\s+/g, ' '),
    );
    assert.equal(spaced.length, 3);
    assert.match(spaced[1]!, /madhhab/i);
    // Citation numbers must never be treated as a flattened list.
    const citations = seekerSubQuestionOutline(
      'What does Surah 18. teach beside Surah 2. on patience?',
    );
    assert.equal(citations.length, 1);
    assert.match(citations[0]!, /Surah 18/i);
    // Citation noise before a real sequential list must not block the list.
    const afterCitation = seekerSubQuestionOutline(
      'On Surah 18. please cover: 1. The ayah meaning. 2. The patience lesson.'.replace(/\s+/g, ' '),
    );
    assert.equal(afterCitation.length, 2);
    assert.match(afterCitation[0]!, /ayah/i);
    // Short nonempty asks (e.g. Why?) must not be dropped.
    const shortAsk = seekerSubQuestionOutline(
      'What does the ayah mean? Why? Where is the evidence?',
    );
    assert.equal(shortAsk.length, 3);
    assert.match(shortAsk[1]!, /^Why\??$/i);
    const single = seekerSubQuestionOutline('What is tawakkul?');
    assert.equal(single.length, 1);
  });

  it('builds an ordinary 8-voice documentary roundtable from the registry cast', () => {
    const turns = citedRoundtableFromAgents('Is a gift really a loan?', fixture, [], 'en');
    // Paradox + Welcome + Layla + Host pushback + 6 specialists + Yusuf + Host close = 11 beats.
    assert.equal(turns.length, 11);
    const speakers = new Set(turns.map(t => t.speaker));
    assert.equal(speakers.size, 8);
    for (const id of STUDIO_CAST_ORDER) {
      assert.equal(speakers.has(AGENT_REGISTRY[id].name), true, AGENT_REGISTRY[id].name);
    }
    assert.equal(turns.some(t => /^(HOST|HADITH|FIQH|SCIENCE)$/i.test(t.speaker)), false);
    assert.equal(turns.some(t => /Chris|Daniel|Bill|Sarah/i.test(t.speaker)), false);
    assert.match(turns[0]!.chapter || '', /Cold Open/);
    assert.match(turns[1]!.text, /Dragon Dawwa Live|Welcome/i);
    // Logical Discovery Arc: Host pushback after Layla; Turning Point Imran after Tariq.
    assert.equal(turns[3]!.speaker, 'Brother Feroz (Host)');
    assert.equal(turns[5]!.speaker, 'Shaykh Imran al-Hasani');
    assert.match(turns[5]!.text, /Imran|Tariq|chain|இம்ரான்|ඉම්රාන්|continuous|thiqah/i);
    // Sequence-correct handoffs: Farhan after Imran; Zainab after Amina — never stale Tariq/Farhan labels.
    assert.match(turns[6]!.text, /Imran|இம்ரான்|ඉම්රාන්/i);
    assert.doesNotMatch(turns[6]!.text, /Dr\. Tariq just opened|டாக்டர் தாரிக் குறிப்பிட்ட/i);
    assert.match(turns[8]!.text, /Amina|அமீனா|අමීනා/i);
    assert.doesNotMatch(turns[8]!.text, /Shaykh Farhan’s limit seriously|ஷேக் ஃபர்ஹான் சொன்ன வரம்புடன்:/i);
  });

  it('accepts multiword Arabic quotations without an 8-char unbroken run', () => {
    const shortWords = 'وَقُل رَّبِّ زِدْنِى عِلْمًا';
    assert.equal(/[\u0600-\u06FF]{8,}/.test(shortWords), false);
    assert.ok(((shortWords.match(/[\u0600-\u06FF]/g) || []).length >= 8));
    const turns = citedRoundtableFromAgents(
      'Increase me in knowledge?',
      {
        ...fixture,
        isnadSummary: 'The chain is sound and widely attested.',
      } as Payload,
      [
        {
          agentNumber: 3,
          agentId: 'isnad_rijal',
          title: 'Isnad',
          personaName: 'Shaykh Imran al-Hasani',
          roleBadge: 'Isnad',
          verdictBadge: 'SOURCES FOUND',
          confidenceScore: '—',
          summary: 'The chain is sound and widely attested.',
          arabicQuote: shortWords,
          keyPoints: [],
          citations: [],
        },
      ],
      'en',
    );
    const imran = turns.find(t => t.speaker === 'Shaykh Imran al-Hasani')!;
    assert.match(imran.text, /[\u0600-\u06FF]/);
    assert.match(imran.text, /chain is sound/i);
  });

  it('does not claim Isnad audits when Arabic quote decorates a limitation stub', () => {
    const turns = citedRoundtableFromAgents(
      'Is a gift really a loan?',
      {
        ...fixture,
        isnadSummary: 'No reliable chain evidence is available.',
      } as Payload,
      [
        {
          agentNumber: 3,
          agentId: 'isnad_rijal',
          title: 'Isnad',
          personaName: 'Shaykh Imran al-Hasani',
          roleBadge: 'Isnad',
          verdictBadge: 'SOURCES FOUND',
          confidenceScore: '—',
          summary: 'No reliable chain evidence is available.',
          arabicQuote: 'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ',
          keyPoints: [],
          citations: [],
        },
      ],
      'en',
    );
    const imran = turns.find(t => t.speaker === 'Shaykh Imran al-Hasani')!;
    const farhan = turns.find(t => t.speaker === 'Shaykh Farhan al-Rashed')!;
    assert.doesNotMatch(imran.text, /[\u0600-\u06FF]/);
    assert.match(imran.text, /No reliable chain evidence/i);
    assert.doesNotMatch(farhan.text, /Imran just audited/i);
  });

  it('leaves limitation stubs unprefixed instead of claiming opened evidence', () => {
    const empty = {
      ...fixture,
      isnadSummary: '',
      maqasidSummary: '',
    } as Payload;
    const turns = citedRoundtableFromAgents('Is a gift really a loan?', empty, [], 'en');
    const imran = turns.find(t => t.speaker === 'Shaykh Imran al-Hasani')!;
    const farhan = turns.find(t => t.speaker === 'Shaykh Farhan al-Rashed')!;
    const amina = turns.find(t => t.speaker === 'Dr. Amina al-Kindi')!;
    assert.doesNotMatch(imran.text, /chain Dr\. Tariq just opened/i);
    // Prior Isnad stub → Farhan must not credit an audit that never happened.
    assert.doesNotMatch(farhan.text, /Imran just audited|இம்ரான் சரிபார்த்த/i);
    assert.doesNotMatch(amina.text, /Arabic wording adds|Arabic root/i);
    // Mid-sentence / short explicit denials are stubs (not only ^-anchored openers).
    const midDenial = citedRoundtableFromAgents(
      'Is a gift really a loan?',
      {
        ...fixture,
        isnadSummary: 'For this narration the chain was not opened in the source set.',
        maqasidSummary: 'No Arabic root dossier was opened for this ask.',
      } as Payload,
      [],
      'en',
    );
    const imranDenied = midDenial.find(t => t.speaker === 'Shaykh Imran al-Hasani')!;
    const aminaDenied = midDenial.find(t => t.speaker === 'Dr. Amina al-Kindi')!;
    assert.doesNotMatch(imranDenied.text, /chain Dr\. Tariq just opened/i);
    assert.doesNotMatch(aminaDenied.text, /Arabic wording adds/i);
    // Incidental “no chain” inside a real finding is not a stub.
    const realIsnad = citedRoundtableFromAgents(
      'Is a gift really a loan?',
      {
        ...fixture,
        isnadSummary:
          'The opened isnad is continuous; classical notes discuss no chain break in this report.',
      } as Payload,
      [],
      'en',
    );
    const imranReal = realIsnad.find(t => t.speaker === 'Shaykh Imran al-Hasani')!;
    assert.match(imranReal.text, /chain Dr\. Tariq just opened|continuous/i);
  });

  it('requires pause-tag spoken prosody (no em dashes) in studio direction + TTS prep', () => {
    assert.match(studioDirection('en'), /short pause/);
    assert.match(studioDirection('en'), /long pause/);
    assert.match(studioDirection('en'), /8-voice|Brother Feroz/);
    assert.match(dossierLanguageInstruction('en'), /short pause|long pause/);
    assert.match(dossierLanguageInstruction('ta'), /8-Voice|short pause/);
    assert.match(dossierLanguageInstruction('si'), /short pause|long pause/);
    const prepped = prepSpokenBroadcastProsody(
      'Wait a second - the ayah itself says trust... then act. [SFX: chime]',
    );
    assert.equal(/[—–]/.test(prepped), false);
    assert.match(prepped, /\.\.\./);
    assert.doesNotMatch(prepped, /\[SFX/i);
    const elPrepped = prepElevenLabsDeliverySpeech(
      'Wait a second - the ayah itself says trust. Then we act.',
      'host',
    );
    assert.match(elPrepped, /\[short pause\]/);
    assert.equal(/[—–]/.test(elPrepped), false);
    // Breath ellipses / pause tags must not inflate sentence count / reject merger.
    const withBreath =
      'Wait a second... the ayah itself says trust. Then we act with dignity. That is the takeaway.';
    assert.equal(speakableTurn(withBreath, 'en'), true);
    const base = citedRoundtableFromAgents('Is a gift really a loan?', fixture, [], 'en');
    // Index 2 is Layla (after cold open + Host welcome) — keep Host welcome intact for merge.
    const breathed = base.map((t, i) =>
      i === 2 ? { ...t, text: withBreath } : t,
    );
    assert.equal(mergePostSynthesisTurns(base, breathed, 'en')?.length, base.length);
  });

  it('keeps flattened numbered lists after userFacingResearchQuestion collapse', () => {
    const raw = '1. Explain the ayah.\n2. Compare the madhhabs.';
    const collapsed = userFacingResearchQuestion(raw);
    assert.equal(/\n/.test(collapsed), false);
    const outline = seekerSubQuestionOutline(collapsed);
    assert.equal(outline.length, 2);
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
    assert.match(server, /buildClassicRoundtablePremix/);
    const premix = read('src/server/audio/roundtablePremix.ts');
    assert.match(premix, /bedDb: -19/);
    assert.match(premix, /chimeDb: -15/);
    assert.match(premix, /mapWithConcurrency|ROUNDTABLE_TTS_CONCURRENCY/);
    assert.match(service, /maxTokens:\s*16384/);
    assert.match(service, /STAGE7_LLM_TIMEOUT_MS|stage7GenerateJson/);
    const stage7 = read('src/server/research/stage7Studio.ts');
    assert.match(stage7, /STAGE7_MAX_OUTPUT_TOKENS/);
    assert.match(service, /seven-agent-v14/);
    assert.match(service, /LOGICAL_DISCOVERY_ARC/);
    assert.match(dossierLanguageInstruction('en'), /Logical Discovery Arc|LOGICAL DISCOVERY ARC/);
    assert.match(dossierLanguageInstruction('ta'), /Logical Discovery Arc|LOGICAL DISCOVERY ARC/);
    assert.match(dossierLanguageInstruction('si'), /Logical Discovery Arc|LOGICAL DISCOVERY ARC/);
  });
});
