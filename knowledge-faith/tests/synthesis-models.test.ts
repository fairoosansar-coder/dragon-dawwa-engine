import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractSuggestedGeminiModel,
  looksLikeGeminiModel,
  remainingModelTimeoutMs,
  resolveAnthropicSynthesisModel,
  resolveAnthropicSynthesisModels,
  resolveGeminiPrimaryAlias,
  resolveGeminiSynthesisModels,
  resolveGeminiTextModels,
  sanitizeAnthropicModel,
  sanitizeGeminiModel,
  SYNTHESIS_PREFERRED_PER_MODEL_MS,
  synthesisPerModelTimeoutMs,
} from '../src/server/synthesisModels.ts';

describe('synthesisModels registry', () => {
  it('remaps retired Gemini and Anthropic ids', () => {
    assert.equal(sanitizeGeminiModel('gemini-1.5-flash'), 'gemini-3.5-flash');
    assert.equal(sanitizeGeminiModel('gemini-pro'), 'gemini-3.5-flash');
    assert.equal(sanitizeGeminiModel('models/gemini-2.0-flash'), 'gemini-3.5-flash');
    assert.equal(sanitizeGeminiModel('gemini-3.5-flash'), 'gemini-3.5-flash');
    assert.equal(sanitizeAnthropicModel('claude-3-5-sonnet-latest'), 'claude-sonnet-5-5');
    assert.equal(sanitizeAnthropicModel('claude-sonnet-4-20250514'), 'claude-sonnet-5-5');
    assert.equal(sanitizeAnthropicModel('claude-sonnet-4-5'), 'claude-sonnet-5-5');
    assert.equal(sanitizeAnthropicModel('claude-sonnet-4-5-20250929'), 'claude-sonnet-5-5');
  });

  it('extracts suggested Gemini replacement ids from 404 copy', () => {
    assert.equal(
      extractSuggestedGeminiModel(
        'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features',
      ),
      'gemini-3.5-flash-lite',
    );
    assert.equal(extractSuggestedGeminiModel('quota exceeded'), null);
  });

  it('resolves Gemini env aliases and prefers current 3.x defaults', () => {
    assert.deepEqual(resolveGeminiTextModels({}), [
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-flash-latest',
    ]);
    assert.equal(resolveGeminiSynthesisModels({})[0], 'gemini-3.5-flash');
    assert.deepEqual(resolveGeminiSynthesisModels({}), [
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.8-flash',
    ]);
    assert.equal(resolveGeminiSynthesisModels({}).includes('gemini-flash-latest'), false);
    assert.equal(resolveGeminiSynthesisModels({}).includes('gemini-2.5-flash'), false);
    assert.ok(SYNTHESIS_PREFERRED_PER_MODEL_MS * resolveGeminiSynthesisModels({}).length <= 90_000);
    assert.deepEqual(
      resolveGeminiTextModels({ GEMINI_MODEL: 'gemini-1.5-pro' }),
      [
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.8-flash',
        'gemini-flash-latest',
      ],
    );
    assert.deepEqual(
      resolveGeminiSynthesisModels({ GEMINI_SYNTHESIS_MODELS: 'gemini-pro,gemini-3.6-flash' }),
      ['gemini-3.5-flash', 'gemini-3.6-flash'],
    );
  });

  it('ignores Claude RESEARCH_MODEL for Gemini resolvers but honors GEMINI_MODEL', () => {
    assert.equal(looksLikeGeminiModel('claude-sonnet-4-5'), false);
    assert.equal(looksLikeGeminiModel('gemini-3.5-flash'), true);
    assert.equal(looksLikeGeminiModel('gemini-pro'), true);
    assert.equal(resolveGeminiPrimaryAlias({ RESEARCH_MODEL: 'claude-sonnet-4-5' }), undefined);
    assert.deepEqual(
      resolveGeminiTextModels({ RESEARCH_MODEL: 'claude-sonnet-4-5' }),
      resolveGeminiTextModels({}),
    );
    assert.deepEqual(
      resolveGeminiSynthesisModels({ RESEARCH_MODEL: 'claude-sonnet-4-5' }),
      resolveGeminiSynthesisModels({}),
    );
    assert.equal(
      resolveGeminiPrimaryAlias({
        GEMINI_MODEL: 'gemini-3.6-flash',
        RESEARCH_MODEL: 'claude-sonnet-4-5',
      }),
      'gemini-3.6-flash',
    );
    assert.equal(
      resolveGeminiPrimaryAlias({ RESEARCH_MODEL: 'gemini-3.6-flash' }),
      'gemini-3.6-flash',
    );
  });

  it('keeps a full preferred per-model window and clamps to remaining budget', () => {
    assert.equal(synthesisPerModelTimeoutMs(7, 90_000), SYNTHESIS_PREFERRED_PER_MODEL_MS);
    assert.equal(SYNTHESIS_PREFERRED_PER_MODEL_MS, 22_000);
    assert.equal(remainingModelTimeoutMs(22_000, 90_000), 22_000);
    assert.equal(remainingModelTimeoutMs(22_000, 18_000), 16_000);
    assert.equal(remainingModelTimeoutMs(22_000, 4_000), null);
  });

  it('resolves Anthropic env aliases including CLAUDE_MODEL / ANTHROPIC_MODEL', () => {
    assert.equal(resolveAnthropicSynthesisModel({}), 'claude-sonnet-5-5');
    assert.deepEqual(resolveAnthropicSynthesisModels({}), [
      'claude-sonnet-5-5',
      'claude-sonnet-4-6',
    ]);
    assert.equal(
      resolveAnthropicSynthesisModel({ CLAUDE_MODEL: 'claude-3-opus-20240229' }),
      'claude-sonnet-5-5',
    );
    assert.equal(
      resolveAnthropicSynthesisModel({ ANTHROPIC_MODEL: 'claude-sonnet-4-5' }),
      'claude-sonnet-5-5',
    );
    assert.equal(
      resolveAnthropicSynthesisModel({ RESEARCH_MODEL: 'claude-sonnet-4-20250514' }),
      'claude-sonnet-5-5',
    );
  });
});
