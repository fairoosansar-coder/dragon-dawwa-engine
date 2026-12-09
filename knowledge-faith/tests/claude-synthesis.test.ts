import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  anthropicConfigured,
  anthropicSynthesisModel,
  hasAnthropicApiKey,
} from '../src/server/anthropic.ts';
import {
  AGENT07_TAMIL_SPOKEN_BAYAN_STYLE,
  REBUTTAL_AND_SYNTHESIS_PERSONA,
  RATIONAL_CIVILIZATIONAL_PROOF_DNA,
  LIVE_DOSSIER_OUTPUT_SCHEMA,
  dossierLanguageInstruction,
  finalSynthesisSystemPrompt,
  followUpRebuttalSystemPrompt,
} from '../src/server/research/agentConfig.ts';
import { hostReconciliationUserPrompt } from '../src/server/research/finalSynthesis.ts';
import { getDragonDawwaSystemInstruction } from '../src/engine/server/hadithEngine.ts';
import { answerPrompt, podcastPrompt } from '../src/server/grounding.ts';

describe('Claude synthesis hybrid wiring', () => {
  it('treats placeholder and empty Anthropic keys as unset', () => {
    assert.equal(hasAnthropicApiKey(undefined), false);
    assert.equal(hasAnthropicApiKey(''), false);
    assert.equal(hasAnthropicApiKey('MY_ANTHROPIC_API_KEY'), false);
    assert.equal(hasAnthropicApiKey('sk-ant-real'), true);
    assert.equal(anthropicConfigured({}), false);
    assert.equal(anthropicConfigured({ ANTHROPIC_API_KEY: 'sk-ant-real' }), true);
  });

  it('defaults ANTHROPIC_SYNTHESIS_MODEL to claude-sonnet-5-5', () => {
    assert.equal(anthropicSynthesisModel({}), 'claude-sonnet-5-5');
    assert.equal(anthropicSynthesisModel({ ANTHROPIC_SYNTHESIS_MODEL: 'claude-sonnet-4-5' }), 'claude-sonnet-5-5');
    assert.equal(anthropicSynthesisModel({ ANTHROPIC_SYNTHESIS_MODEL: 'claude-sonnet-5-5' }), 'claude-sonnet-5-5');
  });

  it('embeds the Rational Da’wah Mentor persona in synthesis and follow-up prompts', () => {
    assert.match(REBUTTAL_AND_SYNTHESIS_PERSONA, /Lead Scholarly Synthesizer and Rational Mentor/);
    assert.match(REBUTTAL_AND_SYNTHESIS_PERSONA, /STEEL-MAN & EMPATHIZE/);
    assert.match(REBUTTAL_AND_SYNTHESIS_PERSONA, /Never invent a citation/);
    assert.equal(finalSynthesisSystemPrompt('en').includes(REBUTTAL_AND_SYNTHESIS_PERSONA), true);
    assert.equal(followUpRebuttalSystemPrompt('en').includes(REBUTTAL_AND_SYNTHESIS_PERSONA), true);
    assert.equal(getDragonDawwaSystemInstruction('en').includes(REBUTTAL_AND_SYNTHESIS_PERSONA), true);
    assert.equal(getDragonDawwaSystemInstruction('ta').includes(REBUTTAL_AND_SYNTHESIS_PERSONA), true);

    const followUp = answerPrompt('Why does Islam allow fighting?', 'en', [{
      id: 'Q1',
      kind: 'quran',
      label: "Qur'an 2:190",
      arabic: '',
      text: 'Fight in the way of Allah those who fight you.',
      attribution: 'Saheeh International',
      grades: [],
    }]);
    assert.equal(followUp.includes(REBUTTAL_AND_SYNTHESIS_PERSONA), true);
    assert.equal(podcastPrompt('Patience', 'en', [], 2).includes(REBUTTAL_AND_SYNTHESIS_PERSONA), true);
  });

  it('bakes Rational & Civilizational Proof DNA and live dossier schema into every synthesis prompt', () => {
    assert.match(RATIONAL_CIVILIZATIONAL_PROOF_DNA, /Primordial Universality/);
    assert.match(RATIONAL_CIVILIZATIONAL_PROOF_DNA, /23-Year Prophetic Proof/);
    assert.match(RATIONAL_CIVILIZATIONAL_PROOF_DNA, /Micro-to-Macro Coherence/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /CORE VERDICT/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /1 Step Ahead of Modern Science/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Individual Findings from All 7 Specialist Agents/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /TWO-STAGE DEEP SYNTHESIS/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /8-VOICE SCHOLARLY ROUNDTABLE/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Ibn Kath/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Hifz al-Din/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /MASTER BAYAN SCREENWRITER|spoken Bayan|Master Bayan/i);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /NEVER use xAI\/Grok/);
    const en = finalSynthesisSystemPrompt('en');
    const ta = finalSynthesisSystemPrompt('ta');
    const si = finalSynthesisSystemPrompt('si');
    assert.equal(en.includes(RATIONAL_CIVILIZATIONAL_PROOF_DNA), true);
    // Desk reconciliation omits LIVE_DOSSIER Gold Ring roster (Agents 01–07 / Isnad role card);
    // seven-agent live path adds it via sevenAgentLiveSynthesisSystemPrompt.
    assert.equal(en.includes(LIVE_DOSSIER_OUTPUT_SCHEMA), false);
    assert.equal(en.includes('Individual Findings from All 7 Specialist Agents'), false);
    assert.match(dossierLanguageInstruction('ta'), /ZERO ENGLISH LEAKAGE/);
    assert.match(dossierLanguageInstruction('ta'), /Pechu Tamizh/);
    assert.match(dossierLanguageInstruction('ta'), /பேச்சுத் தமிழ் பயான் நடை/);
    assert.match(dossierLanguageInstruction('ta'), /கொஞ்சம் யோசிச்சுப் பாருங்க/);
    assert.match(dossierLanguageInstruction('ta'), /புரியணும்/);
    assert.match(dossierLanguageInstruction('ta'), /ஈமான்/);
    assert.match(dossierLanguageInstruction('ta'), /சுஜூத்/);
    assert.match(dossierLanguageInstruction('ta'), /அல்ஹம்துலில்லாஹ்/);
    assert.match(dossierLanguageInstruction('ta'), /Human Hook & Spiritual Awakening/);
    assert.match(dossierLanguageInstruction('ta'), /Primary Revelation Anchor/);
    assert.match(dossierLanguageInstruction('ta'), /Deep Logical & Maqasid Unpacking/);
    assert.match(dossierLanguageInstruction('ta'), /Practical Transformation & Closing Du/);
    assert.match(dossierLanguageInstruction('ta'), /Agents 01–06|Agents 01-06/);
    assert.equal(dossierLanguageInstruction('ta').includes(AGENT07_TAMIL_SPOKEN_BAYAN_STYLE), true);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Human Hook & Spiritual Awakening/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Practical Transformation & Closing Du/);
    assert.match(LIVE_DOSSIER_OUTPUT_SCHEMA, /Shaykh Yusuf al-Azhari/);
    assert.match(dossierLanguageInstruction('si'), /ZERO ENGLISH LEAKAGE/);
    assert.match(dossierLanguageInstruction('si'), /Kathā Sinhala/);
    assert.equal(ta.includes(dossierLanguageInstruction('ta')), true);
    assert.equal(si.includes(dossierLanguageInstruction('si')), true);
    const taHost = hostReconciliationUserPrompt({
      question: 'தவ்வாக்கல் என்றால் என்ன?',
      language: 'ta',
      categoryLabel: 'Qur’an & Tafsir',
      agents: [],
      baseExecutiveReport: '## Category\nQur’an & Tafsir',
      basePodcastScript: 'BROTHER FEROZ (HOST): அஸ்ஸலாமு அலைக்கும்.',
    });
    assert.match(taHost, /பேச்சுத் தமிழ் பயான் நடை/);
    assert.match(taHost, /கொஞ்சம் யோசிச்சுப் பாருங்க/);
    assert.match(taHost, /அல்ஹம்துலில்லாஹ்/);
  });

  it('keeps opened-sources-only discipline in the host reconciliation brief', () => {
    const user = hostReconciliationUserPrompt({
      question: 'What does Qur’an 2:216 teach?',
      language: 'en',
      categoryLabel: 'Qur’an & Tafsir',
      agents: [{
        id: 'mushaf',
        role: 'Mushaf reading',
        persona: 'Dr. Tariq al-Mansoor',
        speaker: 'DR. TARIQ:',
        status: 'ran',
        finding: 'Opened 2:216 Arabic.',
        sources: [{ title: '2:216', url: 'https://example.test/2-216', excerpt: 'Fighting has been enjoined upon you' }],
      }],
      baseExecutiveReport: '## Category\nQur’an & Tafsir',
      basePodcastScript: 'BROTHER FEROZ (HOST): Assalamu Alaikum.',
    });
    assert.match(user, /never invent/i);
    assert.match(user, /Opened 2:216/);
    assert.match(user, /Not a hadith grade/);
  });
});
