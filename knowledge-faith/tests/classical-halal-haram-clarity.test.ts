/**
 * Prompt-contract: Agents 01/02/04/07 must lead with classical Halal/Haram
 * rulings (never omit LGBTQ prohibition / assisting-in-sin) and Agent 02 must
 * cite question-matched Hadith anchors (Zakat + same-sex) for the live bug query.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS,
  DIRECT_MORAL_AND_LEGAL_CLARITY,
  LIVE_DOSSIER_OUTPUT_SCHEMA,
  RECONCILIATION_BASE_PROMPT,
  REBUTTAL_AND_SYNTHESIS_PERSONA,
  sevenAgentLiveSynthesisSystemPrompt,
} from '../src/server/research/agentConfig.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sevenAgentSource = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');
const agentConfigSource = readFileSync(path.join(root, 'src/server/research/agentConfig.ts'), 'utf8');

/** Exact English / Tamil seeker asks from the live bug report. */
export const ZAKAT_LGBTQ_SEEKER_QUERIES = {
  en: 'Can Zakat or charity be given to the LGBTQ community?',
  ta: 'முஸ்லிம் ஒருவர் LGBTQ சமூகத்திற்கு நன்கொடை அளிப்பது அனுமதிக்கப்பட்டதா?',
} as const;

/**
 * Golden expected ruling language Agents 01/02/04/07 must cover for the
 * Zakat/LGBTQ query (prompt-contract sample — not a live LLM response).
 */
export const ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT = {
  prohibitionSameSexActs: /same-sex|liwat|people of Lut|قوم لوط|லூத்/i,
  assistingInSin: /Al-Ma['’]?idah\s*5:2|5:2|cooperat(?:e|ing) in sin|assisting in sin|وَلَا تَعَاوَنُوا/i,
  zakatEightAsnaf: /eight asnaf|8 (?:categories|asnaf)|asnaf|Zakat.*(?:eight|8)/i,
  sadaqahVsZakat: /Sadaqah|voluntary charity|humanitarian/i,
  agent02ZakatAnchors: /1395|1458/,
  agent02SameSexAnchors: /5885|4462/,
} as const;

describe('classical Halal/Haram clarity — Stage-1/Stage-2 prompt contract', () => {
  it('exports DIRECT MORAL & LEGAL CLARITY for Agents 01, 02, 04, and 07', () => {
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /DIRECT MORAL & LEGAL CLARITY/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /Agents 01, 02, 04, and 07/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /Al-Ma'idah 5:2/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /وَلَا تَعَاوَنُوا عَلَى الْإِثْمِ وَالْعُدْوَانِ/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /Never omit|euphemize|secularize/i);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /same-sex acts/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /assisting in sin|not cooperating in sin/i);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /eight asnaf/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /Sadaqah/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /BEFORE any nuanced/);
    // Must not force inventing unopened locators.
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /without inventing a collection number/);
    assert.match(DIRECT_MORAL_AND_LEGAL_CLARITY, /OPENED EVIDENCE PACKET/);
  });

  it('requires Agent 02 topic-specific Hadith anchors (Zakat + same-sex)', () => {
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /AGENT 02 TOPIC-SPECIFIC HADITH ANCHORS/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /Dr\. Tariq al-Mansoor/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /1395/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /1458/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /5885/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /4462/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /generic pillar/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /Cite those exact collection numbers ONLY when/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /never invent a collection number/);
    assert.match(AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS, /BOTH topical sides|combined Zakat\+LGBTQ/i);
  });

  it('bakes clarity + Agent 02 anchors into Stage-1 schema and live system prompt only', () => {
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /DIRECT MORAL & LEGAL CLARITY/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /AGENT 02 TOPIC-SPECIFIC HADITH ANCHORS/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Al-Ma'idah 5:2/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Halal\/Haram/);
    // Stage-2 Agent 07 + Roundtable
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /bayanOpening\/bayanAnchor MUST state the classical Halal\/Haram/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Agents 01\/02\/04\/07 must not soften/);

    assert.match(REBUTTAL_AND_SYNTHESIS_PERSONA, /DIRECT MORAL & LEGAL CLARITY/);
    assert.match(REBUTTAL_AND_SYNTHESIS_PERSONA, /Exact Surah:Ayah \/ collection numbers come only from opened evidence/);
    // Heavy 7-agent anchor blocks stay off desk reconciliation / follow-ups.
    assert.equal(RECONCILIATION_BASE_PROMPT.includes('AGENT 02 TOPIC-SPECIFIC HADITH ANCHORS'), false);
    assert.equal(RECONCILIATION_BASE_PROMPT.includes('وَلَا تَعَاوَنُوا عَلَى الْإِثْمِ وَالْعُدْوَانِ'), false);

    const liveEn = sevenAgentLiveSynthesisSystemPrompt('en');
    const liveTa = sevenAgentLiveSynthesisSystemPrompt('ta');
    for (const prompt of [liveEn, liveTa]) {
      assert.match(prompt, /DIRECT MORAL & LEGAL CLARITY/);
      assert.match(prompt, /AGENT 02 TOPIC-SPECIFIC HADITH ANCHORS/);
      assert.match(prompt, /1395/);
      assert.match(prompt, /5885/);
      assert.match(prompt, /Al-Ma'idah 5:2/);
      assert.match(prompt, /without inventing a collection number/);
    }
  });

  it('wires clarity constants into Stage-1 user prompt and Stage-2 roundtable', () => {
    assert.match(sevenAgentSource, /DIRECT_MORAL_AND_LEGAL_CLARITY/);
    assert.match(sevenAgentSource, /AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS/);
    assert.match(sevenAgentSource, /dossierSynthesisUserPrompt/);
    assert.match(sevenAgentSource, /Bukhari 1395\/1458/);
    assert.match(sevenAgentSource, /Bukhari 5885 \/ Abu Dawud 4462/);
    assert.match(sevenAgentSource, /Stage-2 Roundtable: Agents 01, 02, 04, and 07/);
    assert.match(sevenAgentSource, /never invent a new collection number to satisfy clarity/);
    assert.match(sevenAgentSource, /seven-agent-v11/);
    assert.match(agentConfigSource, /export const DIRECT_MORAL_AND_LEGAL_CLARITY/);
    assert.match(agentConfigSource, /export const AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS/);
    assert.match(agentConfigSource, /Moral-clarity \+ Agent 02 anchors stay here/);
  });

  it('encodes the Zakat/LGBTQ English+Tamil bug query expected ruling contract', () => {
    assert.match(ZAKAT_LGBTQ_SEEKER_QUERIES.en, /Zakat|LGBTQ/i);
    assert.match(ZAKAT_LGBTQ_SEEKER_QUERIES.ta, /LGBTQ|நன்கொடை/);

    // Prompt text itself must satisfy the contract the live agents are told to meet.
    const contractSurface = [
      DIRECT_MORAL_AND_LEGAL_CLARITY,
      AGENT02_TOPIC_SPECIFIC_HADITH_ANCHORS,
      LIVE_DOSSIER_OUTPUT_SCHEMA,
      sevenAgentLiveSynthesisSystemPrompt('en'),
    ].join('\n');

    assert.match(contractSurface, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.prohibitionSameSexActs);
    assert.match(contractSurface, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.assistingInSin);
    assert.match(contractSurface, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.zakatEightAsnaf);
    assert.match(contractSurface, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.sadaqahVsZakat);
    assert.match(contractSurface, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.agent02ZakatAnchors);
    assert.match(contractSurface, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.agent02SameSexAnchors);

    // Sample expected ruling language (document what Agents 01/02/04/07 should say).
    const sampleExpectedRuling = [
      'Classical ruling first: same-sex acts are prohibited in the Qur’an (people of Lut) and authentic Sunnah;',
      'Surah Al-Ma’idah 5:2 forbids cooperating in sin — funding or assisting LGBTQ advocacy of the forbidden act is not allowed;',
      'Zakat may only go to the eight asnaf; voluntary Sadaqah may cover narrow humanitarian need that does not promote the sin;',
      'Agent 02 anchors: Sahih al-Bukhari 1395 / 1458 (Zakat) and Sahih al-Bukhari 5885 / Sunan Abi Dawud 4462 (gender imitation / related prohibition).',
    ].join(' ');
    assert.match(sampleExpectedRuling, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.prohibitionSameSexActs);
    assert.match(sampleExpectedRuling, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.assistingInSin);
    assert.match(sampleExpectedRuling, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.zakatEightAsnaf);
    assert.match(sampleExpectedRuling, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.sadaqahVsZakat);
    assert.match(sampleExpectedRuling, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.agent02ZakatAnchors);
    assert.match(sampleExpectedRuling, ZAKAT_LGBTQ_EXPECTED_RULING_CONTRACT.agent02SameSexAnchors);
  });
});
