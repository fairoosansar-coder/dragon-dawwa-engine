/**
 * Compose roundtable dialogue natively in Tamil / Sinhala.
 * Do not post-hoc string-translate English turns into target script.
 */

import { Type, type Schema } from '@google/genai';
import { ADVERSARIAL_DEBATE_DEFENSE, LOGICAL_DISCOVERY_ARC } from './research/agentConfig.ts';
import { studioDirection, speakableTurn } from '../shared/research/studioDialogue.ts';
import type { RoundtableTurn } from '../shared/sevenAgentTypes.ts';
import type { Lang } from '../shared/sources.ts';
import { anthropicConfigured, completeAnthropicJson } from './anthropic.ts';
import { generateJsonWithModels, geminiConfigured } from './gemini.ts';
import { looksLikeMetaCacheIsolationDialogue } from './modernWorldNativeRoundtables.ts';
import {
  CREATIVE_WRITER_TEMPERATURE,
  resolveCreativeWriterAnthropicFallback,
  resolveCreativeWriterModels,
} from './synthesisModels.ts';

const turnSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    turns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          speaker: { type: Type.STRING },
          text: { type: Type.STRING },
        },
        required: ['speaker', 'text'],
      },
    },
  },
  required: ['turns'],
};

function nativeLanguageRules(lang: Lang): string {
  if (lang === 'ta') {
    return [
      'Compose every spoken turn in natural Pechu Tamizh / பேச்சுத் தமிழ் (தமிழ் script) — warm conversational Bayan cadence, NOT stiff textbook/newspaper Tamil.',
      'Prefer direct heart-level address when a scholar speaks to the listener (e.g. "என் அன்பான சகோதர சகோதரிகளே...", "கொஞ்சம் யோசிச்சுப் பாருங்க...", "இங்கேதான் நாம் ஒரு விஷயத்தைப் புரியணும்...").',
      'Keep Qur’anic Arabic terms reverent and clear (அல்லாஹ், தவக்குல், ஈமான், சுஜூத், அல்ஹம்துலில்லாஹ்).',
      'NEVER transliterate English into Tamil letters (forbidden examples: "டீசிங் புக் அண்ட் விஸ்டம்", "முகவர்", "Wahy" written as Latin inside Tamil prose).',
      'Use proper Tamil equivalents: வஹீ (for Wahy), வேதத்தையும் ஞானத்தையும் கற்பித்தல், ஆய்வுக் குழு, நாகரிக எழுச்சி, வெளிப்படுத்தல்.',
      'Keep speaker display names in English for UI (Brother Feroz, Dr. Layla al-Kasimi, Dr. Tariq al-Mansoor, Shaykh Imran al-Hasani, Shaykh Farhan al-Rashed, Dr. Amina al-Kindi, Dr. Zainab al-Mubarak, Shaykh Yusuf al-Azhari).',
      'Open with the question itself, not a ceremonial introduction.',
      'Anchor moral takeaways to verified verses and Hadiths already in the source dialogue — never invent citations.',
    ].join('\n');
  }
  if (lang === 'si') {
    return [
      'Compose every spoken turn in Kathā Sinhala / ස්වාභාවික කථන සිංහල — warm conversational Bayan cadence, NOT stiff academic Likhita grammar.',
      'Keep Brother Feroz interruptions natural (“පොඩ්ඩක් ඉන්න…”). Any of the 7 specialists may speak: Layla (Qur’an), Tariq (Hadith), Imran (Isnad), Farhan (Fiqh), Amina (Maqasid), Zainab (Science), Yusuf (Bayan).',
      'Do not transliterate English phrases into Sinhala letters. ZERO English stub leakage.',
      'Keep speaker display names in English for UI (Brother Feroz, Dr. Layla al-Kasimi, Dr. Tariq al-Mansoor, Shaykh Imran al-Hasani, Shaykh Farhan al-Rashed, Dr. Amina al-Kindi, Dr. Zainab al-Mubarak, Shaykh Yusuf al-Azhari).',
      'Open with the question itself.',
      'Anchor moral takeaways to verified verses and Hadiths already in the source dialogue — never invent citations.',
    ].join('\n');
  }
  return 'Compose in natural English.';
}

function systemPrompt(lang: Lang): string {
  return [
    'You are the Dragon Dawwa Roundtable Studio Director for a gripping documentary broadcast.',
    'Rewrite the English scholarly roundtable as a native dialogue in the target language.',
    'Preserve meaning, speakers, evidence references, and every verified citation. Do not invent new citations.',
    'Do NOT produce a literal machine translation; write as native panelists speaking.',
    'Keep the same speakers/order; deepen craft inside each beat into a REAL conversation — agents must cross-link replies/questions to the prior turn; never separate TTS readings of headings + monologues; never re-say role titles/headers.',
    ADVERSARIAL_DEBATE_DEFENSE,
    LOGICAL_DISCOVERY_ARC,
    'NAMED NATURAL HANDOFFS: every turn after the first must name the prior speaker and react to one concrete word/doubt/citation they said; prefer guest↔guest handoffs + Host interruptions; after Arabic, the next vernacular turn reacts to the revelation before expanding.',
    'UI chapter labels may still read Cold Open / Welcome / Scriptural / Climax / Closing — spoken craft MUST follow the Logical Discovery Arc + Adversarial Debate Defense above.',
    'Keep documentary craft: natural banter, Brother Feroz voicing the hardest critic objection, sharp pushback between any of the 7 named specialists, real-life examples — warm spoken cadence with [short pause]/[long pause] liberally, never stiff lecture paragraphs or flat encyclopedia tone.',
    'NEVER put [SFX], [MUSIC], [PAUSE], [CUE], stage directions, or atmosphere instructions in spoken text — those stay separate metadata. NEVER use [whispering]/whisper* tags. NEVER write em dashes (—), en dashes (–), or spaced hyphen asides in speakable lines.',
    'DO keep/add allowlisted ElevenLabs delivery tags in Latin brackets ([thoughtful], [clears throat], [warmly], [reverent], [earnestly], [softly], [firmly], [gently], [calmly], [sighs], [short pause], [long pause]) — especially [reverent] before Arabic and pause tags between clauses. Tags stay even when vernacular is Tamil/Sinhala.',
    'FORBIDDEN in spoken dialogue: QA/debug narration, cache isolation talk, “we refuse to paste gold-ring / Muslim 2089 / prior dossier” meta, software placeholders, or comments about unrelated previous research jobs.',
    'Answer only the seeker’s scholarly question with Qur’an, Seerah, Hadith, fiqh, hikmah, and opened PubMed anchors.',
    nativeLanguageRules(lang),
    studioDirection(lang),
  ].join('\n');
}

function userPrompt(turns: readonly RoundtableTurn[], lang: Lang): string {
  const english = turns
    .map((t, i) => `${i + 1}. ${t.speaker} (${t.role}): ${t.text}`)
    .join('\n');
  return [
    `Target language code: ${lang}`,
    'Return JSON { "turns": [ { "speaker": "...", "text": "..." }, ... ] } with the SAME speakers in the SAME order.',
    'Prefer [short pause]/[long pause] liberally plus allowlisted ElevenLabs delivery tags — no em/en dashes, no [whispering], no [SFX]/[MUSIC] stage junk.',
    'English source dialogue (meaning only — do not copy Latin wording into Tamil/Sinhala):',
    english,
  ].join('\n\n');
}

/**
 * Prefer Claude, then Gemini. On failure returns null so callers can keep English
 * rather than emit broken transliteration via string MT.
 */
export async function composeNativeRoundtableTurns(
  turns: readonly RoundtableTurn[],
  lang: Lang,
  signal?: AbortSignal,
): Promise<RoundtableTurn[] | null> {
  if (lang === 'en' || turns.length === 0) return turns.slice() as RoundtableTurn[];
  if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });

  const system = systemPrompt(lang);
  const user = userPrompt(turns, lang);

  // Stage-2 creative writer: Gemini first (temp 0.72), Claude Sonnet fallback.
  if (geminiConfigured()) {
    try {
      const { value } = await generateJsonWithModels<{
        turns: Array<{ speaker: string; text: string }>;
      }>(`${system}\n\n${user}`, turnSchema, resolveCreativeWriterModels(), signal, {
        temperature: CREATIVE_WRITER_TEMPERATURE,
      });
      const next = mergeNativeTurns(turns, value?.turns, lang);
      if (next) return next;
    } catch (err) {
      console.error('Native roundtable (creative Gemini) failed:', (err as Error)?.message ?? err);
    }
  }

  if (anthropicConfigured()) {
    try {
      const { value } = await completeAnthropicJson<{
        turns?: Array<{ speaker?: string; text?: string }>;
      }>({
        system,
        user,
        models: resolveCreativeWriterAnthropicFallback(),
        signal,
      });
      const next = mergeNativeTurns(turns, value?.turns, lang);
      if (next) return next;
    } catch (err) {
      console.error('Native roundtable (creative Claude) failed:', (err as Error)?.message ?? err);
    }
  }

  return null;
}

/** Merge native rewrite turns when speakers match and each line is speakable (allowlisted EL tags OK). */
export function mergeNativeTurns(
  source: readonly RoundtableTurn[],
  generated: Array<{ speaker?: string; text?: string }> | undefined,
  lang:Lang,
): RoundtableTurn[] | null {
  if (!Array.isArray(generated) || generated.length !== source.length) return null;
  const out: RoundtableTurn[] = [];
  for (let i = 0; i < source.length; i++) {
    const text = String(generated[i]?.text ?? '').trim();
    if(generated[i]?.speaker?.trim()!==source[i].speaker || !speakableTurn(text,lang))return null;
    out.push({
      ...source[i],
      speaker: source[i].speaker,
      text,
    });
  }
  // Never ship QA/cache-isolation meta as user-facing dialogue.
  if (looksLikeMetaCacheIsolationDialogue(out)) return null;
  return out;
}
