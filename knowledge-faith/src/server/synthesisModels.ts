/**
 * Canonical synthesis / text model IDs and env alias resolution.
 *
 * Live Gemini (2026-04): gemini-2.5-flash / gemini-2.5-pro return 404
 * MODEL_NOT_FOUND for new API keys ("no longer available to new users") and
 * suggest gemini-3.5-flash-lite / gemini-3.8-flash. Prefer current 3.x IDs
 * first; keep 2.5 last for older keys that still serve them.
 */

/**
 * Primary Gemini synthesis order for new production keys.
 * Four models × ~22s ≈ 88s under the 120s seven-agent budget (single attempts).
 * Remaining-budget clamping skips starts that no longer fit; temp retries only
 * when another preferred window remains. Omit retired 2.5 (404 for new keys).
 */
export const DEFAULT_GEMINI_SYNTHESIS_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
] as const;

/** Preferred per-model attempt window for seven-agent Gemini dossier synthesis. */
export const SYNTHESIS_PREFERRED_PER_MODEL_MS = 22_000;

/** Default Gemini text generation order (Ask / grounding / general JSON). */
export const DEFAULT_GEMINI_TEXT_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-latest',
] as const;

/**
 * Claude Sonnet for final multi-persona synthesis.
 * Sonnet 4.5 (`claude-sonnet-4-5` / `…-20250929`) retired on the Claude API 2026-11-30 —
 * Anthropic recommends `claude-sonnet-5-5`. Keep Sonnet 4.6 as an active fallback.
 */
export const DEFAULT_ANTHROPIC_SYNTHESIS_MODELS = [
  'claude-sonnet-5-5',
  'claude-sonnet-4-6',
] as const;

const GEMINI_RETIRED: Record<string, string> = {
  'gemini-pro': 'gemini-3.5-flash',
  'gemini-1.0-pro': 'gemini-3.5-flash',
  'gemini-1.5-flash': 'gemini-3.5-flash',
  'gemini-1.5-flash-latest': 'gemini-3.5-flash',
  'gemini-1.5-pro': 'gemini-3.5-flash',
  'gemini-1.5-pro-latest': 'gemini-3.5-flash',
  'gemini-2.0-flash': 'gemini-3.5-flash',
  'gemini-2.0-flash-001': 'gemini-3.5-flash',
  'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite',
  'gemini-2.0-pro': 'gemini-3.5-flash',
};

const ANTHROPIC_RETIRED: Record<string, string> = {
  'claude-3-opus-20240229': 'claude-sonnet-5-5',
  'claude-3-opus-latest': 'claude-sonnet-5-5',
  'claude-3-sonnet-20240229': 'claude-sonnet-5-5',
  'claude-3-5-sonnet-20240620': 'claude-sonnet-5-5',
  'claude-3-5-sonnet-20241022': 'claude-sonnet-5-5',
  'claude-3-5-sonnet-latest': 'claude-sonnet-5-5',
  'claude-3-7-sonnet-20250219': 'claude-sonnet-5-5',
  'claude-3-7-sonnet-latest': 'claude-sonnet-5-5',
  'claude-sonnet-4-20250514': 'claude-sonnet-5-5',
  'claude-sonnet-4-5': 'claude-sonnet-5-5',
  'claude-sonnet-4-5-20250929': 'claude-sonnet-5-5',
  'claude-opus-4-20250514': 'claude-sonnet-5-5',
  'claude-opus-4-5': 'claude-opus-5-5',
  'claude-opus-4-5-20251101': 'claude-opus-5-5',
};

function splitCsv(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
}

function uniqPreserve(models: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const model of models) {
    const id = model.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Map retired Gemini IDs onto current production models. */
export function sanitizeGeminiModel(model: string): string {
  const id = model.trim().replace(/^models\//, '');
  if (!id) return id;
  return GEMINI_RETIRED[id] ?? id;
}

/** Map retired Anthropic / Claude IDs onto current Sonnet 4.5. */
export function sanitizeAnthropicModel(model: string): string {
  const id = model.trim();
  if (!id) return id;
  return ANTHROPIC_RETIRED[id] ?? id;
}

/**
 * Pull a replacement model id from Gemini 404 copy such as
 * "Please update your code to use models/gemini-3.5-flash-lite".
 */
export function extractSuggestedGeminiModel(message: string): string | null {
  const match = message.match(
    /(?:use|update your code to use)\s+models\/([a-z0-9][a-z0-9._-]*)/i,
  );
  if (!match?.[1]) return null;
  return sanitizeGeminiModel(match[1]);
}

/** True when an id is (or remaps to) a Gemini model — reject Claude/OpenAI RESEARCH_MODEL bleed. */
export function looksLikeGeminiModel(model: string): boolean {
  const id = model.trim().replace(/^models\//, '');
  if (!id) return false;
  if (/^gemini/i.test(id)) return true;
  return Object.prototype.hasOwnProperty.call(GEMINI_RETIRED, id);
}

/**
 * GEMINI_MODEL always wins. RESEARCH_MODEL is shared with Claude — only accept Gemini-shaped ids.
 */
export function resolveGeminiPrimaryAlias(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const geminiModel = env.GEMINI_MODEL?.trim();
  if (geminiModel) return geminiModel;
  const research = env.RESEARCH_MODEL?.trim();
  if (research && looksLikeGeminiModel(research)) return research;
  return undefined;
}

/**
 * Preferred per-model timeout for synthesis (not an equal split of the parent budget).
 * Early 404s return in milliseconds; remaining-budget clamping in generateJsonWithModels
 * preserves a full ~22s window for the first healthy model.
 */
export function synthesisPerModelTimeoutMs(
  _modelCount?: number,
  _overallBudgetMs = 90_000,
): number {
  return SYNTHESIS_PREFERRED_PER_MODEL_MS;
}

/**
 * Clamp a preferred per-model timeout to whatever remains of the parent budget.
 * Returns null when too little time is left to start another attempt.
 */
export function remainingModelTimeoutMs(
  preferredMs: number,
  remainingOverallMs: number,
  cushionMs = 2_000,
): number | null {
  const usable = remainingOverallMs - cushionMs;
  if (usable < 5_000) return null;
  return Math.max(5_000, Math.min(preferredMs, usable));
}

/**
 * Resolve Gemini text models from env aliases.
 * Honors GEMINI_TEXT_MODELS, else GEMINI_MODEL / Gemini-shaped RESEARCH_MODEL as a single primary
 * prepended onto the default synthesis-capable chain.
 */
export function resolveGeminiTextModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const explicit = splitCsv(env.GEMINI_TEXT_MODELS);
  if (explicit.length) {
    return uniqPreserve(explicit.map(sanitizeGeminiModel));
  }
  const primary = resolveGeminiPrimaryAlias(env);
  const base: string[] = [...DEFAULT_GEMINI_TEXT_MODELS];
  if (primary) base.unshift(sanitizeGeminiModel(primary));
  return uniqPreserve(base);
}

/**
 * Resolve Gemini multi-model synthesis failover list.
 * Honors GEMINI_SYNTHESIS_MODELS, else GEMINI_TEXT_MODELS / GEMINI_MODEL /
 * Gemini-shaped RESEARCH_MODEL / GEMINI_SYNTHESIS_FALLBACK_MODEL overlays on the default chain.
 */
export function resolveGeminiSynthesisModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const explicit = splitCsv(env.GEMINI_SYNTHESIS_MODELS);
  if (explicit.length) {
    return uniqPreserve(explicit.map(sanitizeGeminiModel));
  }
  const overlays = [
    ...splitCsv(env.GEMINI_TEXT_MODELS),
    resolveGeminiPrimaryAlias(env) ?? '',
    env.GEMINI_SYNTHESIS_FALLBACK_MODEL?.trim() ?? '',
  ]
    .map(sanitizeGeminiModel)
    .filter(Boolean);
  return uniqPreserve([...overlays, ...DEFAULT_GEMINI_SYNTHESIS_MODELS]);
}

/**
 * Resolve Anthropic synthesis model chain.
 * Aliases: ANTHROPIC_SYNTHESIS_MODEL, ANTHROPIC_MODEL, CLAUDE_MODEL, RESEARCH_MODEL
 * (RESEARCH_MODEL only when it looks like a Claude id).
 */
export function resolveAnthropicSynthesisModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const aliases = [
    env.ANTHROPIC_SYNTHESIS_MODEL?.trim() ?? '',
    env.ANTHROPIC_MODEL?.trim() ?? '',
    env.CLAUDE_MODEL?.trim() ?? '',
  ].filter(Boolean);

  const research = env.RESEARCH_MODEL?.trim() ?? '';
  if (research && /^claude/i.test(research)) aliases.push(research);

  const sanitized = aliases.map(sanitizeAnthropicModel);
  return uniqPreserve([...sanitized, ...DEFAULT_ANTHROPIC_SYNTHESIS_MODELS]);
}

/** Single primary Anthropic model (first of the resolved chain). */
export function resolveAnthropicSynthesisModel(env: NodeJS.ProcessEnv = process.env): string {
  return resolveAnthropicSynthesisModels(env)[0] ?? DEFAULT_ANTHROPIC_SYNTHESIS_MODELS[0];
}

/** Stage-2 native creative broadcast writer temperature (Pechu Tamizh / Kathā Sinhala / EN). */
export const CREATIVE_WRITER_TEMPERATURE = 0.72;

/**
 * Stage-2 creative writer model chain.
 * Primary: CREATIVE_WRITER_MODEL || gemini-2.5-pro (sanitized for current keys).
 * Fallback: Claude Sonnet 4.6 when already patterned / Gemini unavailable.
 */
export function resolveCreativeWriterModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const primary = (env.CREATIVE_WRITER_MODEL || 'gemini-2.5-pro').trim();
  const geminiChain = uniqPreserve([
    sanitizeGeminiModel(primary),
    ...resolveGeminiSynthesisModels(env),
  ]);
  const claudeFallback = uniqPreserve([
    sanitizeAnthropicModel(env.CREATIVE_WRITER_FALLBACK_MODEL || 'claude-sonnet-4-6'),
    ...resolveAnthropicSynthesisModels(env),
  ]);
  // Callers that prefer Gemini first still get Claude ids separately via
  // resolveCreativeWriterAnthropicFallback — return Gemini-shaped chain here.
  return geminiChain.length ? geminiChain : claudeFallback;
}

export function resolveCreativeWriterAnthropicFallback(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return uniqPreserve([
    sanitizeAnthropicModel(env.CREATIVE_WRITER_FALLBACK_MODEL || 'claude-sonnet-4-6'),
    ...resolveAnthropicSynthesisModels(env),
  ]);
}
