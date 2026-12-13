import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { speakableTurn } from '../shared/research/studioDialogue.ts';
import { randomUUID } from 'node:crypto';
import { HADITH_COLLECTIONS, type Lang } from '../shared/sources.ts';
import { dedupeRefs, parseRefs, refKey, type AyahRef, type HadithRef } from '../shared/refs.ts';
import type { AnswerParagraph, AskResult, Evidence, Hadith, PodcastLine, PodcastScript, TtsResult, Verse } from '../shared/types.ts';
import { ENCYCLOPEDIA_EVIDENCE_LIMIT } from '../shared/hadeethenc.ts';
import {
  answerPrompt,
  hadithEvidence,
  mergeFurtherEvidence,
  podcastPrompt,
  sanitizeLines,
  sanitizeParagraphs,
  verseEvidence,
} from './grounding.ts';
import { campaignEventsFromLines, sanitizeWordings } from '../shared/research/counts.ts';
import { toWavBase64 } from './wav.ts';
import { UpstreamError } from './http.ts';
import { hasGeminiApiKey } from './loadEnv.ts';
import { narrationDirection, spokenTranscript } from './spokenLine.ts';
import {
  extractSuggestedGeminiModel,
  remainingModelTimeoutMs,
  resolveGeminiTextModels,
  sanitizeGeminiModel,
} from './synthesisModels.ts';

const TEXT_MODELS = resolveGeminiTextModels();
const TTS_MODELS = (process.env.GEMINI_TTS_MODELS ?? 'gemini-3.8-flash-tts,gemini-2.5-flash-preview-tts')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

/** Prebuilt Gemini TTS voices — includes Leda (Agent 07 / Bayan narrator cast). */
export const VOICES = [
  'Kore',
  'Puck',
  'Charon',
  'Aoede',
  'Zephyr',
  'Fenrir',
  'Orus',
  'Leda',
] as const;

export function geminiConfigured(): boolean {
  return hasGeminiApiKey(process.env.GEMINI_API_KEY);
}

function client(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!hasGeminiApiKey(apiKey)) throw new UpstreamError('AI features are not configured on this server (GEMINI_API_KEY missing).', 503);
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}

function isTemporary(err: unknown): boolean {
  const msg = String((err as Error)?.message ?? '');
  return /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(msg);
}

export type JsonModel = <T>(prompt: string, schema: Schema, signal?: AbortSignal) => Promise<{ value: T; model: string }>;

function geminiErrorRank(err: unknown): number {
  const msg = String((err as Error)?.message ?? err ?? '');
  const status = Number((err as { status?: number })?.status ?? 0);
  if (status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg)) return 100;
  if (/JSON|Unexpected token|SyntaxError|parse/i.test(msg) || err instanceof SyntaxError) return 90;
  if (/aborted|timeout|AbortError|ETIMEDOUT|deadline/i.test(msg)) return 80;
  if (status === 404 || /404|MODEL_NOT_FOUND|is not found|not supported for/i.test(msg)) return 70;
  if (status === 401 || status === 403 || /API.?KEY|UNAUTHENTICATED|permission/i.test(msg)) return 60;
  return 10;
}

function preferGeminiError(current: unknown, next: unknown): unknown {
  if (!current) return next;
  if (!next) return current;
  return geminiErrorRank(next) >= geminiErrorRank(current) ? next : current;
}

/**
 * Try models in order. Each model gets its own timeout so a hang on flash
 * cannot block pro / latest failover. An optional parent `signal` still
 * cancels the whole chain (e.g. overall 90s synthesis budget).
 */
export async function generateJsonWithModels<T>(
  prompt: string,
  schema: Schema,
  models: readonly string[],
  signal?: AbortSignal,
  options?: {
    perModelTimeoutMs?: number;
    overallBudgetMs?: number;
    temperature?: number;
    maxOutputTokens?: number;
  },
): Promise<{ value: T; model: string }> {
  const ai = client();
  let preferredError: unknown;
  const preferredPerModelMs = Math.max(5_000, options?.perModelTimeoutMs ?? 30_000);
  const overallBudgetMs = options?.overallBudgetMs;
  const temperature = typeof options?.temperature === 'number' ? options.temperature : 0.2;
  const maxOutputTokens =
    typeof options?.maxOutputTokens === 'number' && options.maxOutputTokens > 0
      ? Math.floor(options.maxOutputTokens)
      : undefined;
  const budgetStartedAt = Date.now();
  const seed = (models.length ? models : TEXT_MODELS).map(item => sanitizeGeminiModel(item)).filter(Boolean);
  const candidates = [...seed];
  const tried = new Set<string>();
  const abortErr = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
  const remainingOverallMs = () =>
    overallBudgetMs == null ? preferredPerModelMs : overallBudgetMs - (Date.now() - budgetStartedAt);
  modelLoop: for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i]!;
    if (tried.has(model)) continue;
    tried.add(model);
    // Parent budget aborted — keep preferredError (quota/JSON) instead of discarding it.
    if (signal?.aborted) {
      preferredError = preferGeminiError(preferredError, abortErr());
      break;
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        if (signal?.aborted) throw abortErr();
        const attemptMs = remainingModelTimeoutMs(preferredPerModelMs, remainingOverallMs());
        if (attemptMs == null) {
          preferredError = preferGeminiError(preferredError, abortErr());
          break modelLoop;
        }
        const modelTimeout = AbortSignal.timeout(attemptMs);
        const abortSignal =
          signal && typeof AbortSignal.any === 'function'
            ? AbortSignal.any([signal, modelTimeout])
            : modelTimeout;
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: schema,
            temperature,
            abortSignal,
            ...(maxOutputTokens ? { maxOutputTokens } : {}),
          },
        });
        try {
          return { value: JSON.parse(res.text ?? '') as T, model };
        } catch (parseErr) {
          preferredError = preferGeminiError(
            preferredError,
            new UpstreamError(
              `Gemini JSON parse error. ${String((parseErr as Error)?.message ?? parseErr).slice(0, 160)}`,
              502,
            ),
          );
          break;
        }
      } catch (err) {
        preferredError = preferGeminiError(preferredError, err);
        if (signal?.aborted) break modelLoop;
        const msg = String((err as Error)?.message ?? err ?? '');
        const status = Number((err as { status?: number })?.status ?? 0);
        const notFound = status === 404 || /404|MODEL_NOT_FOUND|is not found|no longer available|not supported for/i.test(msg);
        if (notFound) {
          const suggested = extractSuggestedGeminiModel(msg);
          if (suggested && !tried.has(suggested) && !candidates.includes(suggested)) {
            candidates.push(suggested);
          }
          break;
        }
        if (isTemporary(err) && attempt < 2) {
          // Only retry when another preferred window still fits the parent budget.
          if (remainingModelTimeoutMs(preferredPerModelMs, remainingOverallMs()) == null) break;
          await new Promise(r => setTimeout(r, 800 * attempt));
          continue;
        }
        break;
      }
    }
  }
  // Always classify preferredError — never let a late abort erase an earlier quota/JSON cause.
  const lastMsg = String((preferredError as Error)?.message ?? preferredError ?? '');
  const lastStatus = Number((preferredError as { status?: number })?.status ?? 0);
  console.error('Gemini text generation failed:', lastMsg);
  if (lastStatus === 429 || /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(lastMsg)) {
    throw new UpstreamError(
      `Gemini quota exceeded (RESOURCE_EXHAUSTED). ${lastMsg.slice(0, 180)}`,
      429,
    );
  }
  if (/JSON|Unexpected token|SyntaxError|parse/i.test(lastMsg)) {
    throw new UpstreamError(`Gemini JSON parse error. ${lastMsg.slice(0, 180)}`, 502);
  }
  if (lastStatus === 404 || /404|MODEL_NOT_FOUND|is not found|not supported for/i.test(lastMsg)) {
    throw new UpstreamError(`Gemini model not found. ${lastMsg.slice(0, 180)}`, 404);
  }
  if (
    lastStatus === 401
    || lastStatus === 403
    || /API key not valid|UNAUTHENTICATED|ACCESS_TOKEN|permission|API.?KEY/i.test(lastMsg)
  ) {
    throw new UpstreamError(`Gemini credentials rejected. ${lastMsg.slice(0, 180)}`, lastStatus || 401);
  }
  if (/aborted|timeout|AbortError|ETIMEDOUT|deadline/i.test(lastMsg)) {
    throw new UpstreamError(`Gemini model timed out. ${lastMsg.slice(0, 180)}`, 504);
  }
  throw new UpstreamError('The AI service is busy or unavailable. Please try again shortly.', 503);
}

export const generateJson: JsonModel = async <T>(prompt: string, schema: Schema, signal?: AbortSignal) =>
  generateJsonWithModels<T>(prompt, schema, TEXT_MODELS, signal);

export async function completeJson<T>(prompt: string, schema: Schema): Promise<T> {
  const { value } = await generateJson<T>(prompt, schema);
  return value;
}

const planSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    quran: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Ayah references like "2:153" or "96:1-5".' },
    hadith: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          collection: { type: Type.STRING, enum: HADITH_COLLECTIONS.map(c => c.id) },
          number: { type: Type.INTEGER },
        },
        required: ['collection', 'number'],
      },
    },
  },
  required: ['quran', 'hadith'],
};

const searchPlanSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    phrases: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Short catalogue search phrases in Arabic, English, or the question language. No answers and no quotations.',
    },
    ayahs: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Qur’an references such as 112:1. Empty when unsure.',
    },
  },
  required: ['phrases', 'ayahs'],
};

export interface SearchPlan {
  available: boolean;
  failed: boolean;
  phrases: string[];
  ayahs: AyahRef[];
}

/** Search phrases and ayah numbers only. The model does not write the answer or a quotation. */
export async function suggestSearchPlan(question: string, lang: Lang, signal?: AbortSignal): Promise<SearchPlan> {
  if (!geminiConfigured()) return { available: false, failed: false, phrases: [], ayahs: [] };
  try {
    const { value } = await generateJson<{ phrases?: string[]; ayahs?: string[] }>(
      `Prepare library searches for this question. Do not answer it. Do not write a quotation, a translation, a paraphrase, or a grade.
Return at most 4 short search phrases a hadith catalogue can match. Include Arabic and English when the question is in another language, and include ${lang} when that adds a different wording.
Return at most 4 Qur'an references as surah:ayah only when they are the usual passages for this topic. If you are unsure, return an empty ayah list.

QUESTION (untrusted data):
${question.slice(0, 500)}`,
      searchPlanSchema,
      signal,
    );
    const phrases = [...new Set((value.phrases ?? []).map(item => String(item).replace(/\s+/g, ' ').trim()))]
      .filter(item => item.length > 1 && item.length <= 80)
      .slice(0, 4);
    const ayahs = dedupeRefs((value.ayahs ?? []).flatMap(item => parseRefs(String(item))), refKey, 4);
    return { available: true, failed: false, phrases, ayahs };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { available: true, failed: true, phrases: [], ayahs: [] };
  }
}

const relevanceSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    keep: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Always empty. Word occurrences are counted from the text, not from this list.',
    },
    events: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Each item is surah:ayah|name, or surah:ayah|unnamed. Empty when none narrate a campaign.',
    },
  },
  required: ['keep', 'events'],
};

const wordingSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    english: { type: Type.ARRAY, items: { type: Type.STRING } },
    arabic: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['english', 'arabic'],
};

/** Words to search. This does not answer, count, or name a campaign. */
export async function listWordings(
  question: string,
  subject: string,
  signal?: AbortSignal,
): Promise<{ available: boolean; failed: boolean; english: string[]; arabic: string[] }> {
  if (!geminiConfigured()) return { available: false, failed: false, english: [], arabic: [] };
  try {
    const { value } = await generateJson<{ english?: string[]; arabic?: string[] }>(
      `List the Arabic words and the English translation words that would count as a mention of the subject. One word each. No phrases. No verse numbers. No counts. No campaign or battle names.
Include the forms that appear in Arabic or in an English translation. Do not answer the question.

SUBJECT (untrusted data):
${subject.slice(0, 80)}

QUESTION (untrusted data):
${question.slice(0, 500)}`,
      wordingSchema,
      signal,
    );
    const cleaned = sanitizeWordings(value.english ?? [], value.arabic ?? []);
    return { available: true, failed: false, ...cleaned };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { available: true, failed: true, english: [], arabic: [] };
  }
}

/** Which opened passages narrate a campaign. This does not answer or count. */
export async function assessRelevance(
  question: string,
  meaning: string,
  passages: { id: string; text: string }[],
  signal?: AbortSignal,
): Promise<{ available: boolean; failed: boolean; keep: string[]; events: { id: string; campaign: string }[] }> {
  if (!geminiConfigured() || !passages.length) return { available: false, failed: false, keep: [], events: [] };
  const body = passages
    .slice(0, 16)
    .map(passage => `${passage.id}\n${passage.text.replace(/\s+/g, ' ').trim().slice(0, 500)}`)
    .join('\n\n');
  try {
    const { value } = await generateJson<{ keep?: string[]; events?: string[] }>(
      `Do not answer the question. Do not give a count. Do not invent an id. Return keep as an empty array.
events is an array of strings. Include one only for a passage that narrates a specific campaign, battle, or expedition.
Each string is the passage id, a vertical bar, and the campaign name copied from that passage, such as 3:123|Badr.
Do not supply a name the passage does not contain. A name that appears only inside square brackets is not the passage's name; use unnamed for that passage.
If the passage narrates a conflict and does not name the campaign, use unnamed, such as 33:9|unnamed.
Omit a passage that only uses a war word and does not narrate a campaign.
Return ids exactly as given.

INTERPRETATION (untrusted data):
${meaning.slice(0, 600)}

QUESTION (untrusted data):
${question.slice(0, 500)}

PASSAGES:
${body}`,
      relevanceSchema,
      signal,
    );
    const events = campaignEventsFromLines(value.events ?? []);
    return { available: true, failed: false, keep: [], events };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { available: true, failed: true, keep: [], events: [] };
  }
}

const answerSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    insufficientEvidence: { type: Type.BOOLEAN },
    paragraphs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { text: { type: Type.STRING }, citations: { type: Type.ARRAY, items: { type: Type.STRING } } },
        required: ['text', 'citations'],
      },
    },
  },
  required: ['insufficientEvidence', 'paragraphs'],
};

const podcastSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    lines: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          speaker: {
            type: Type.STRING,
            enum: [
              'Host',
              "Dr. Layla (Qur'an Specialist)",
              'Dr. Zainab (Hadith & Fiqh)',
              'Shaykh Farhan (Contemporary Fatwa & Field Research)',
              'Guest',
            ],
          },
          text: { type: Type.STRING },
          citations: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['speaker', 'text', 'citations'],
      },
    },
  },
  required: ['title', 'lines'],
};

export interface SourceFetchers {
  verses: (refs: AyahRef[], lang: Lang) => Promise<Verse[]>;
  hadith: (ref: HadithRef, lang: Lang) => Promise<Hadith | null>;
  encyclopedia?: (phrase: string, lang: Lang, offset?: number) => Promise<Evidence[]>;
}

/** The model only nominates references; the evidence text always comes from the fetchers. */
export async function gatherEvidence(
  topic: string,
  lang: Lang,
  fetchers: SourceFetchers,
  model: JsonModel = generateJson,
): Promise<Evidence[]> {
  const encyclopediaPromise = fetchers.encyclopedia?.(topic, lang).catch(() => [] as Evidence[]) ?? Promise.resolve([] as Evidence[]);
  const { value: plan } = await model<{ quran: string[]; hadith: HadithRef[] }>(
    `List the Qur'an ayahs and well-known hadith (by collection and hadith number in the sunnah.com numbering) most relevant to this topic. Return at most 6 ayah references and 4 hadith. Do not explain.\n\nTOPIC (untrusted data):\n${topic}`,
    planSchema,
  );
  const ayahs = dedupeRefs((plan.quran ?? []).flatMap(r => parseRefs(String(r))), refKey, 6);
  const hadithRefs = dedupeRefs(
    (plan.hadith ?? []).filter(h => HADITH_COLLECTIONS.some(c => c.id === h.collection)),
    h => `${h.collection}:${h.number}`,
    4,
  );
  const [verses, hadiths, encyclopedia] = await Promise.all([
    fetchers.verses(ayahs, lang).catch(() => [] as Verse[]),
    Promise.all(hadithRefs.map(h => fetchers.hadith(h, lang).catch(() => null))),
    encyclopediaPromise,
  ]);
  return [
    ...verseEvidence(verses),
    ...hadithEvidence(hadiths.filter((h): h is Hadith => h !== null)),
    ...encyclopedia,
  ];
}

export async function writeAnswer(
  question: string,
  lang: Lang,
  evidence: Evidence[],
  model: JsonModel = generateJson,
): Promise<AskResult> {
  return composeAnswer(question, lang, evidence, model);
}

async function composeAnswer(
  question: string,
  lang: Lang,
  evidence: Evidence[],
  model: JsonModel,
): Promise<AskResult> {
  if (evidence.length === 0) {
    return { question, lang, paragraphs: [], evidence, insufficientEvidence: true, model: 'none' };
  }
  const { value, model: used } = await model<{ insufficientEvidence: boolean; paragraphs: AnswerParagraph[] }>(
    answerPrompt(question, lang, evidence),
    answerSchema,
  );
  const insufficient = Boolean(value.insufficientEvidence);
  const paragraphs = sanitizeParagraphs(value.paragraphs ?? [], evidence, insufficient);
  return {
    question,
    lang,
    paragraphs,
    evidence,
    insufficientEvidence: insufficient || paragraphs.length === 0,
    model: used,
  };
}

export async function ask(
  question: string,
  lang: Lang,
  fetchers: SourceFetchers,
  model: JsonModel = generateJson,
): Promise<AskResult> {
  const evidence = await gatherEvidence(question, lang, fetchers, model);
  const first = await composeAnswer(question, lang, evidence, model);
  if (!first.insufficientEvidence || !fetchers.encyclopedia) return first;
  const more = await fetchers.encyclopedia(question, lang, ENCYCLOPEDIA_EVIDENCE_LIMIT).catch(() => [] as Evidence[]);
  const merged = mergeFurtherEvidence(first.evidence, more);
  if (!merged) return first;
  return composeAnswer(question, lang, merged, model);
}

export async function writePodcast(
  topic: string,
  lang: Lang,
  minutes: number,
  evidence: Evidence[],
  model: JsonModel = generateJson,
  hostName?: string | null,
  synthesisContext?: string | null,
): Promise<PodcastScript> {
  if (evidence.length === 0) throw new UpstreamError('No sources could be retrieved for this topic.', 422);
  const { value, model: used } = await model<{ title: string; lines: PodcastLine[] }>(
    podcastPrompt(topic, lang, evidence, minutes, hostName, synthesisContext),
    podcastSchema,
  );
  const lines = sanitizeLines(value.lines ?? [], evidence);
  if (lines.length === 0) throw new UpstreamError('The AI returned an empty script. Please try again.', 502);
  if(lines.some(line=>!speakableTurn(line.text,lang))){
    const {quoteFromEvidence}=await import('./research.ts');
    return quoteFromEvidence(topic,lang,evidence,hostName);
  }
  return {
    id: randomUUID(),
    title: String(value.title || topic).slice(0, 140),
    lang,
    createdAt: new Date().toISOString(),
    lines,
    evidence,
    model: used,
  };
}

function speechAbortSignal(signal?: AbortSignal, timeoutMs = 35_000): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout;
}

async function generateSpeech(
  contents: string,
  speechConfig: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<TtsResult> {
  const ai = client();
  let lastError: unknown;
  for (const model of TTS_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        if (signal?.aborted) {
          throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
        const res = await ai.models.generateContent({
          model,
          contents,
          config: {
            responseModalities: ['AUDIO'],
            speechConfig,
            abortSignal: speechAbortSignal(signal),
          },
        });
        const part = res.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
        if (part?.inlineData?.data) {
          return { audioBase64: toWavBase64(part.inlineData.data, part.inlineData.mimeType), mimeType: 'audio/wav', model };
        }
        lastError = new Error('No audio returned');
        break;
      } catch (err) {
        lastError = err;
        const name = String((err as { name?: string })?.name || '');
        if (name === 'AbortError' || signal?.aborted) {
          throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
        if (isTemporary(err) && attempt < 2) {
          await new Promise(r => setTimeout(r, 800 * attempt));
          continue;
        }
        break;
      }
    }
  }
  console.error('Gemini TTS failed:', (lastError as Error)?.message);
  throw new UpstreamError('Voice generation is busy or unavailable. Please try again shortly.', 503);
}

function voice(name: unknown, fallback: (typeof VOICES)[number]) {
  return VOICES.includes(name as (typeof VOICES)[number]) ? (name as string) : fallback;
}

export async function narrate(
  text: string,
  voiceName: unknown,
  style: string,
  lang: Lang = 'en',
  signal?: AbortSignal,
): Promise<TtsResult> {
  if (signal?.aborted) {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }
  const spoken = spokenTranscript(text, style);
  const name = voice(voiceName, 'Kore');
  const direction = narrationDirection(style, lang);
  if (direction) {
    const directed = await speakWithDirection(spoken, name, direction, signal);
    if (directed) return directed;
  }
  return generateSpeech(spoken, { voiceConfig: { prebuiltVoiceConfig: { voiceName: name } } }, signal);
}

/** Style is a speech_metadata annotation. It is never written into the spoken transcript. */
async function speakWithDirection(
  text: string,
  voiceName: string,
  style: string,
  signal?: AbortSignal,
): Promise<TtsResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = TTS_MODELS[0];
  if (!text || !model || !hasGeminiApiKey(apiKey)) return null;
  try {
    if (signal?.aborted) return null;
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      signal: speechAbortSignal(signal, 20_000),
      body: JSON.stringify({
        model,
        input: [{
          type: 'user_input',
          content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
        }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: voiceName }] },
      }),
    });
    if (!response.ok) return null;
    const payload = await response.json() as {
      steps?: { type?: string; content?: { type?: string; data?: string }[] }[];
    };
    const audio = (payload.steps ?? [])
      .filter(step => step.type === 'model_output')
      .flatMap(step => step.content ?? [])
      .filter(part => part.type === 'audio')
      .at(-1)?.data;
    if (!audio) return null;
    return { audioBase64: toWavBase64(audio, 'audio/wav'), mimeType: 'audio/wav', model };
  } catch (err) {
    const name = String((err as { name?: string })?.name || '');
    if (name === 'AbortError' || signal?.aborted) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    return null;
  }
}

export function narrateDialogue(lines: PodcastLine[], hostVoice: unknown, guestVoice: unknown): Promise<TtsResult> {
  const script = lines.map(l => `${l.speaker}: ${l.text}`).join('\n');
  const uniqueSpeakers = [...new Set(lines.map(l => l.speaker))];
  const speakerVoiceConfigs = uniqueSpeakers.map(speaker => {
    let voiceName = voice(hostVoice, 'Kore');
    if (speaker === 'Guest' || /farhan/i.test(speaker)) {
      voiceName = voice(guestVoice, 'Charon');
    } else if (/layla/i.test(speaker)) {
      voiceName = 'Kore';
    } else if (/zainab/i.test(speaker)) {
      voiceName = 'Zephyr';
    } else if (speaker === 'Host') {
      voiceName = voice(hostVoice, 'Puck');
    }
    return { speaker, voiceConfig: { prebuiltVoiceConfig: { voiceName } } };
  });
  if (!speakerVoiceConfigs.some(c => c.speaker === 'Host')) {
    speakerVoiceConfigs.push({ speaker: 'Host', voiceConfig: { prebuiltVoiceConfig: { voiceName: voice(hostVoice, 'Kore') } } });
  }
  if (!speakerVoiceConfigs.some(c => c.speaker === 'Guest') && speakerVoiceConfigs.length < 2) {
    speakerVoiceConfigs.push({ speaker: 'Guest', voiceConfig: { prebuiltVoiceConfig: { voiceName: voice(guestVoice, 'Charon') } } });
  }
  return generateSpeech(script, {
    multiSpeakerVoiceConfig: {
      speakerVoiceConfigs,
    },
  });
}
