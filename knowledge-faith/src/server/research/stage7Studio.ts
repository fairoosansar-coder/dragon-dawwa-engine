/**
 * Stage-7 Bayan (Card A) + Roundtable (Card B) generator.
 * gemini-2.5-flash JSON @ 8192 tokens, hard 22s AbortSignal.timeout so
 * Sinhala/Tamil truncation never leaves the job running at 96%.
 */
import type { Schema } from '@google/genai';
import {
  STAGE7_GEMINI_MODEL,
  STAGE7_LLM_TIMEOUT_MS,
  STAGE7_MAX_OUTPUT_TOKENS,
} from '../../shared/research/sevenAgentAsync.ts';
import { generateJsonWithModels } from '../gemini.ts';
import { CREATIVE_WRITER_TEMPERATURE } from '../synthesisModels.ts';

export type Stage7LlmFailure = 'timeout' | 'json_parse' | 'incomplete' | 'provider_error';

export function classifyStage7Failure(err: unknown): Stage7LlmFailure {
  const msg = String((err as Error)?.message ?? err ?? '');
  const status = Number((err as { status?: number })?.status ?? 0);
  if (status === 504 || /timeout|aborted|AbortError|ETIMEDOUT|deadline/i.test(msg)) {
    return 'timeout';
  }
  if (status === 502 || /JSON|Unexpected token|SyntaxError|parse/i.test(msg)) {
    return 'json_parse';
  }
  return 'provider_error';
}

/**
 * One Stage-7 LLM JSON call: responseMimeType application/json, maxOutputTokens 8192,
 * Promise.race + AbortSignal.timeout(22_000). Never hangs past the hard cap.
 */
export async function stage7GenerateJson<T>(
  prompt: string,
  schema: Schema,
): Promise<{ ok: true; value: T; model: string } | { ok: false; reason: Stage7LlmFailure }> {
  const timeout = AbortSignal.timeout(STAGE7_LLM_TIMEOUT_MS);
  const work = generateJsonWithModels<T>(
    prompt,
    schema,
    [STAGE7_GEMINI_MODEL],
    timeout,
    {
      temperature: CREATIVE_WRITER_TEMPERATURE,
      perModelTimeoutMs: STAGE7_LLM_TIMEOUT_MS,
      overallBudgetMs: STAGE7_LLM_TIMEOUT_MS,
      maxOutputTokens: STAGE7_MAX_OUTPUT_TOKENS,
    },
  );
  try {
    const result = await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        const fail = () =>
          reject(
            Object.assign(new Error('Stage 7 LLM timeout'), {
              name: 'AbortError',
              status: 504,
            }),
          );
        if (timeout.aborted) fail();
        else timeout.addEventListener('abort', fail, { once: true });
      }),
    ]);
    return { ok: true, value: result.value, model: result.model };
  } catch (err) {
    return { ok: false, reason: classifyStage7Failure(err) };
  }
}

export function stage7FallbackLabel(card: 'bayan' | 'roundtable', reason: Stage7LlmFailure): string {
  const cardName = card === 'bayan' ? 'Card A Bayan' : 'Card B Roundtable';
  if (reason === 'timeout') return `${cardName} timeout`;
  if (reason === 'json_parse') return `${cardName} malformed JSON`;
  if (reason === 'incomplete') return `${cardName} incomplete payload`;
  return `${cardName} provider error`;
}
