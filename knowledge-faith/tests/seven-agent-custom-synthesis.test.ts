import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { questionsToResearch, separateQuestions } from '../src/shared/research/questions.ts';
import { REBUTTAL_AND_SYNTHESIS_PERSONA } from '../src/server/research/agentConfig.ts';
import { GEMINI_SYNTHESIS_FALLBACK_MODEL } from '../src/server/research/finalSynthesis.ts';
import { anthropicSynthesisModel } from '../src/server/anthropic.ts';
import {
  DEFAULT_GEMINI_SYNTHESIS_MODELS,
  resolveGeminiSynthesisModels,
} from '../src/server/synthesisModels.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sevenAgentSource = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');
const boardSource = readFileSync(
  path.join(root, 'src/components/research/SevenAgentResearchBoard.tsx'),
  'utf8',
);

describe('custom seven-agent synthesis path', () => {
  it('wires Claude Sonnet first with current Gemini synthesis chain and logs Anthropic→Gemini reason', () => {
    assert.equal(anthropicSynthesisModel({}), 'claude-sonnet-5-5');
    assert.equal(GEMINI_SYNTHESIS_FALLBACK_MODEL, 'gemini-3.5-flash');
    assert.equal(resolveGeminiSynthesisModels({})[0], 'gemini-3.5-flash');
    assert.equal(DEFAULT_GEMINI_SYNTHESIS_MODELS[0], 'gemini-3.5-flash');
    assert.equal(
      (DEFAULT_GEMINI_SYNTHESIS_MODELS as readonly string[]).includes('gemini-2.5-flash'),
      false,
    );
    assert.match(sevenAgentSource, /completeAnthropicJson/);
    assert.match(sevenAgentSource, /resolveGeminiSynthesisModels/);
    assert.match(sevenAgentSource, /Anthropic→Gemini fallback reason/);
    assert.match(sevenAgentSource, /sevenAgentLiveSynthesisSystemPrompt/);
    assert.match(sevenAgentSource, /dossierPayloadComplete/);
    assert.match(REBUTTAL_AND_SYNTHESIS_PERSONA, /Lead Scholarly Synthesizer/);
    assert.equal(/Promise\.race\(\[[\s\S]*5500/.test(sevenAgentSource), false);
    assert.match(sevenAgentSource, /consultParallel/);
    assert.match(sevenAgentSource, /parallelRequestForDesk\('knowledge'/);
    assert.match(sevenAgentSource, /generateRoundtableAfterSynthesis/);
    assert.match(sevenAgentSource, /sevenAgentLiveSynthesisEnabled/);
    assert.match(
      sevenAgentSource,
      /Stage-7 Gemini flash post-synthesis|citation-woven dossier fallback/,
    );
    assert.match(sevenAgentSource, /seven-agent-v14/);
    assert.match(sevenAgentSource, /ta-bayan-pechu-v7/);
    assert.match(sevenAgentSource, /maxTokens:\s*16384/);
    assert.match(sevenAgentSource, /seekerSubQuestionOutline/);
    assert.match(sevenAgentSource, /Ibn Kath/);
    assert.match(sevenAgentSource, /Hifz al-Din/);
    assert.match(sevenAgentSource, /8-voice|8-Voice/);
    assert.match(sevenAgentSource, /RATIONAL_CIVILIZATIONAL_PROOF_DNA/);
    assert.match(sevenAgentSource, /LIVE_DOSSIER_OUTPUT_SCHEMA/);
    assert.match(sevenAgentSource, /dossierLanguageInstruction/);
    assert.match(sevenAgentSource, /AGENT07_TAMIL_SPOKEN_BAYAN_STYLE/);
    assert.match(sevenAgentSource, /Human Hook & Spiritual Awakening/);
    assert.match(sevenAgentSource, /Practical Transformation & Closing Du/);
    assert.match(sevenAgentSource, /Deep Logical & Maqasid Unpacking/);
    assert.match(sevenAgentSource, /confidenceScore: null/);
    assert.match(sevenAgentSource, /sources_only/);
    assert.match(sevenAgentSource, /hydrateRetrievedPassagesFromResearchJobs/);
    assert.match(sevenAgentSource, /SEVEN_AGENT_SYNTHESIS_TIMEOUT_MS = SEVEN_AGENT_SYNTHESIS_BUDGET_MS/);
    assert.match(sevenAgentSource, /\[7-agent-synthesis-failed\]/);
    assert.match(sevenAgentSource, /classifySynthesisError/);
    assert.match(sevenAgentSource, /preferSynthesisFail/);
    assert.match(sevenAgentSource, /SYNTHESIS_PREFERRED_PER_MODEL_MS/);
    assert.match(sevenAgentSource, /overallBudgetMs:/);
    assert.match(sevenAgentSource, /perModelTimeoutMs:/);
    assert.match(sevenAgentSource, /let lastFail: Extract<SynthesisAttempt/);
    const anthropicSource = readFileSync(path.join(root, 'src/server/anthropic.ts'), 'utf8');
    assert.match(anthropicSource, /Anthropic quota exceeded/);
    assert.match(anthropicSource, /Anthropic JSON parse error/);
    assert.match(anthropicSource, /isModelNotFound/);
    assert.match(anthropicSource, /resolveAnthropicSynthesisModels/);
    const geminiSource = readFileSync(path.join(root, 'src/server/gemini.ts'), 'utf8');
    assert.match(geminiSource, /perModelTimeoutMs/);
    assert.match(geminiSource, /preferGeminiError/);
    assert.match(geminiSource, /Gemini JSON parse error/);
    assert.match(geminiSource, /break modelLoop/);
    assert.match(geminiSource, /extractSuggestedGeminiModel/);
    assert.match(sevenAgentSource, /hostOpenSources: \(q: string\) =>/);
    assert.match(boardSource, /if \(sourcesOnly\) return;/);
    assert.match(sevenAgentSource, /அஸ்ஸலாமு அலைக்கும்/);
    assert.match(sevenAgentSource, /අස්සලාමු අලයිකුම්/);
    assert.equal(sevenAgentSource.includes('confidenceScore: 90,'), false);
    assert.equal(sevenAgentSource.includes('confidenceScore: 90\n'), false);
    assert.equal(sevenAgentSource.includes("'Awaiting live 7-agent synthesis'"), false);
    assert.equal(sevenAgentSource.includes('"Awaiting live 7-agent synthesis"'), false);
  });

  it('does not split a unified multi-sentence custom prompt at the first ?', () => {
    const prompt =
      'How can an unlettered man after 40 transform a civilization in 23 years? How does Islam begin with Adam (عليه السلام) as the father of all humanity?';
    assert.equal(separateQuestions(prompt).length, 1);
    assert.equal(questionsToResearch(prompt, null, false).length, 1);
  });

  it('keeps sticky-nav clearance without covering shell navigation', () => {
    assert.match(boardSource, /scroll-mt-20/);
    assert.match(boardSource, /relative z-10 scroll-mt-20/);
    assert.equal(boardSource.includes("isRoundtableVisible ? 'relative z-50'"), false);
    assert.match(boardSource, /roundtableTitleLabel|7-Agent Scholarly & Scientific Roundtable/);
  });

  it('syncs Listen / Roundtable chrome to active UI language (never hardcodes English)', () => {
    assert.match(boardSource, /const \{ isDossierSaved, toggleDossier, lang: uiLang, t \} = useApp\(\)/);
    assert.match(boardSource, /labelLang/);
    assert.match(boardSource, /listenLabel/);
    assert.match(boardSource, /roundtableLabel/);
    assert.equal(boardSource.includes('Open & Play 7-Agent Roundtable (English)'), false);
    assert.equal(boardSource.includes('Open & Play 7-Agent Roundtable (${langLabel})'), false);
  });
});

