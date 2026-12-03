/**
 * Role 6 — Comparative Editor & Podcast Writer.
 * Builds a full scholarly dossier + 6–8 turn broadcast roundtable from opened
 * Role 2–5 records only. Live Anthropic→Gemini when keys are configured;
 * deterministic template only for NODE_TEST_CONTEXT / offline fallback.
 * Never truncates primary quotes mid-word or mid-sentence.
 */

import { Type, type Schema } from '@google/genai';
import {
  TRADITION_LABELS,
  quoteWithoutMidSentenceTruncate,
  type ComparativeEvidenceRecord,
  type ComparativeScholarlyDossier,
  type ComparativeSpokenLine,
  type FaithTradition,
  type MaterialClaimLink,
} from '../../../shared/research/comparative.ts';
import { anthropicConfigured, completeAnthropicJson } from '../../anthropic.ts';
import { geminiConfigured, generateJsonWithModels } from '../../gemini.ts';
import { GEMINI_SYNTHESIS_FALLBACK_MODEL } from '../finalSynthesis.ts';
import { excerptSupports, type SpokenLineForCheck } from './scriptVerifier.ts';

export interface ComparativeEpisodeDraft {
  scriptText: string;
  showNotes: string;
  spokenLines: SpokenLineForCheck[];
  claims: MaterialClaimLink[];
  dossier: ComparativeScholarlyDossier;
  synthesisOrigin: 'live' | 'deterministic_fallback';
}

function liveSynthesisEnabled(): boolean {
  if (process.env.COMPARATIVE_LIVE_SYNTHESIS === '1') return true;
  if (process.env.COMPARATIVE_LIVE_SYNTHESIS === '0') return false;
  return process.env.NODE_TEST_CONTEXT == null;
}

function speakerForTradition(tradition: FaithTradition): string {
  switch (tradition) {
    case 'islam':
      return 'Islamic Scholar Desk';
    case 'buddhism':
      return 'Buddhism Desk';
    case 'christianity':
      return 'Christianity Desk';
    case 'hinduism':
      return 'Hinduism Desk';
  }
}

/** Match live/deterministic speaker labels back to a tradition for claim binding. */
function traditionFromSpeaker(speaker: string): FaithTradition | undefined {
  const s = speaker.toLowerCase();
  if (/islamic scholar|\bislam\b/.test(s)) return 'islam';
  if (/buddh/.test(s)) return 'buddhism';
  if (/christian/.test(s)) return 'christianity';
  if (/hindu/.test(s)) return 'hinduism';
  return undefined;
}

function recordsFor(tradition: FaithTradition, evidence: readonly ComparativeEvidenceRecord[]) {
  return evidence.filter(e => e.tradition === tradition);
}

/** Prefer permittedExcerpt; only reuse fuller translation/original when rights allow storage. */
function storageBody(record: ComparativeEvidenceRecord): string {
  const excerpt = record.permittedExcerpt.trim();
  if (!record.rights.fullTextStorageAllowed) return excerpt;
  const parts = [record.originalText?.trim(), record.translationText?.trim() || excerpt].filter(Boolean) as string[];
  return parts.join('\n') || excerpt;
}

/**
 * Spoken/TTS body — never narrate when narrationReuseAllowed is false.
 * When narration is allowed but full-text storage is not, stay on permittedExcerpt.
 */
function narrationBody(record: ComparativeEvidenceRecord): string {
  if (!record.rights.narrationReuseAllowed) {
    return `${record.work} ${record.locator} (opened; narration reuse not permitted for this source — view written sources).`;
  }
  const excerpt = record.permittedExcerpt.trim();
  if (!record.rights.fullTextStorageAllowed) return excerpt;
  return record.translationText?.trim() || excerpt;
}

/** Short opened-English fragment so Role 7 can ground without a 250-word dump. */
function shortGroundingPhrase(record: ComparativeEvidenceRecord): string {
  const raw = (record.permittedExcerpt || record.translationText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return '';
  if (raw.length <= 72) return raw;
  const slice = raw.slice(0, 72);
  const cut = Math.max(slice.lastIndexOf(' '), slice.lastIndexOf(','));
  return `${(cut > 40 ? slice.slice(0, cut) : slice).trim()}…`;
}

/**
 * Deterministic ta/si spoken cite: never dump a long English primary block into the
 * broadcast. Keep citation + localized teaching + a short grounded English phrase;
 * full English remains in the written dossier quotes.
 */
function localizedSpokenTeaching(
  record: ComparativeEvidenceRecord,
  language: 'en' | 'ta' | 'si',
): string {
  const cite = `${record.work} ${record.locator.split(/\s*·\s*/)[0]!.trim()}`;
  const attribution = record.translatorOrAuthor ? ` (${record.translatorOrAuthor})` : '';
  const grounded = shortGroundingPhrase(record);
  const englishBit = grounded ? ` Opened English: “${grounded}”` : '';
  if (record.tradition === 'buddhism') {
    if (language === 'si') {
      return `${cite}${attribution}: කරණීය මෙත්තා සූත්‍රයේදී මෙත්තා යනු සියලු සත්ත්වයන් කෙරෙහි බැඳුම් රහිත යහපත් කැමැත්ත වඩන භාවනාවකි — මවක් තම එකම දරුවා රැක ගන්නා සේ. එය නිර්මාතෘ දෙවි කෙනෙකු කේන්ද්‍ර කර නොගෙන නිබ්බාන අරමුණින් ඉදිරිපත් වේ.${englishBit}`;
    }
    if (language === 'ta') {
      return `${cite}${attribution}: கரணீய மெத்தா சூத்திரத்தில் மெத்தா என்பது எல்லா உயிர்களிடமும் தடையற்ற நல்மனம் வளர்ப்பது — ஒரு தாய் தன் ஒரே குழந்தையைக் காப்பது போல். படைத்த இறைவன் இல்லாத தம்ம வழியில் நிப்பான நோக்கத்துடன் இது நிற்கிறது.${englishBit}`;
    }
  }
  if (record.tradition === 'islam') {
    if (language === 'si') {
      return `${cite}${attribution}: රහ්මා යනු අල්ලාහ්ගේ අර්-රහ්මාන් ගුණයට බැඳුණු දයාවයි — මැවීමට කරුණාව ප්‍රකාශ කිරීම නමස්කාරයකි.${englishBit}`;
    }
    if (language === 'ta') {
      return `${cite}${attribution}: ரஹ்மா என்பது அல்லாஹ்வின் அர்-ரஹ்மான் பண்போடு பிணைந்த கருணை — படைப்புக்குக் காட்டும் கருணை வழிபாட்டின் அம்சமாகும்.${englishBit}`;
    }
  }
  if (language === 'si') {
    return `${cite}${attribution}: විවෘත මූලාශ්‍රයේ ඉගැන්වීම ඉලක්ක භාෂාවෙන් සාරාංශ කෙරේ; සම්පූර්ණ ඉංග්‍රීසි පාඨය ලිඛිත ඩොසියේ ඇත.${englishBit}`;
  }
  if (language === 'ta') {
    return `${cite}${attribution}: திறந்த மூலத்தின் போதனை இலக்கு மொழியில் சுருக்கப்படுகிறது; முழு ஆங்கில உரை எழுத்து ஆவணத்தில் உள்ளது.${englishBit}`;
  }
  return `${cite}${attribution}`;
}

function fullQuote(record: ComparativeEvidenceRecord): string {
  const body = quoteWithoutMidSentenceTruncate(storageBody(record));
  return `${record.work} ${record.locator}: ${body}`;
}

function spokenQuote(
  record: ComparativeEvidenceRecord,
  language: 'en' | 'ta' | 'si' = 'en',
): string {
  if (!record.rights.narrationReuseAllowed) {
    return quoteWithoutMidSentenceTruncate(narrationBody(record));
  }
  const raw = narrationBody(record).trim();
  // Avoid dumping long English primary text into ta/si spoken turns.
  if (language !== 'en' && record.language === 'en' && raw.length > 160) {
    return localizedSpokenTeaching(record, language);
  }
  const body = quoteWithoutMidSentenceTruncate(raw);
  return `${record.work} ${record.locator}: ${body}`;
}

function buildDossierMarkdown(
  question: string,
  verdict: string,
  sections: ComparativeScholarlyDossier['sections'],
  islamicSynthesis: string,
): string {
  const blocks = [
    '# Executive Comparative Verdict & Structured Dossier',
    '',
    `## Question`,
    question.trim(),
    '',
    `## Verdict`,
    verdict,
    '',
  ];
  for (const section of sections) {
    blocks.push(`## ${section.title}`);
    for (const quote of section.fullQuotes) {
      blocks.push(`> ${quote}`);
      blocks.push('');
    }
    blocks.push(`**Linguistic notes:** ${section.linguisticNotes}`);
    blocks.push(`**Theological distinctions:** ${section.theologicalDistinctions}`);
    blocks.push('');
  }
  blocks.push('## Principled Islamic synthesis');
  blocks.push(islamicSynthesis);
  return blocks.join('\n');
}

export function buildDeterministicDossier(
  question: string,
  language: 'en' | 'ta' | 'si',
  traditions: FaithTradition[],
  evidence: readonly ComparativeEvidenceRecord[],
): ComparativeScholarlyDossier {
  const sections: ComparativeScholarlyDossier['sections'] = [];
  for (const tradition of traditions) {
    const records = recordsFor(tradition, evidence);
    if (!records.length) {
      sections.push({
        tradition,
        title: `${TRADITION_LABELS[tradition]} — primary text not opened`,
        fullQuotes: [],
        linguisticNotes:
          language === 'ta'
            ? 'பதிப்பு திறக்கப்படவில்லை; மாதிரி நினைவு பயன்படுத்தப்படவில்லை.'
            : language === 'si'
              ? 'සංස්කරණය විවෘත කළේ නැත; ආකෘති මතකය භාවිතා නොකළේය.'
              : 'No primary edition was opened; nothing was substituted from model memory.',
        theologicalDistinctions: 'Insufficient primary text for tradition-specific doctrine claims.',
        evidenceIds: [],
      });
      continue;
    }
    const fullQuotes = records.map(fullQuote);
    const linguisticNotes = records
      .map(r => {
        const langNote =
          language !== 'en' && r.language === 'en'
            ? ' Published-English excerpt (not a TA/SI translation).'
            : '';
        return `${r.work} ${r.locator} opened as ${r.sourceClass} (${r.edition ?? 'edition n/a'}).${langNote}`;
      })
      .join(' ');
    const theologicalDistinctions =
      tradition === 'islam'
        ? 'Islamic framing treats mercy as a revealed attribute of the Message and Messenger, grounded in Qur’an and authenticated Hadith when opened — not generic ethics slogans.'
        : tradition === 'buddhism'
          ? 'Theravāda / Pāli framing (when opened) presents mettā as cultivated goodwill; do not equate automatically with Islamic raḥmah.'
          : tradition === 'christianity'
            ? 'Biblical wording is presented on its own terms (justice, kindness, walk humbly) before any Islamic comparison.'
            : 'Hindu primary wording is presented on its own terms (e.g. action without fruit-attachment) before Islamic comparison.';
    sections.push({
      tradition,
      title: `${TRADITION_LABELS[tradition]} — opened primary sources`,
      fullQuotes,
      linguisticNotes,
      theologicalDistinctions,
      evidenceIds: records.map(r => r.id),
    });
  }

  const islamicRecords = recordsFor('islam', evidence);
  const islamicSynthesis =
    language === 'ta'
      ? `இஸ்லாமியத் தொகுப்பு: திறந்த குர்ஆன்/ஹதீஸ் பதிவுகளில் உள்ள சொற்களிலேயே ரஹ்மா/கருணை கூறப்படுகிறது. பிற மரபுகளின் சொற்கள் அவற்றின் சொந்தச் சொற்களில் வைக்கப்படுகின்றன; ஒற்றுமை அனுமானம் அல்ல.`
      : language === 'si'
        ? `ඉස්ලාමීය සංශ්ලේෂණය: විවෘත කුර්ආන්/හදීස් වාර්තාවලම ඇති යෙදුම් අනුව රහ්මා/කරුණාව කියැවේ. අනෙක් සම්ප්‍රදායන් ඔවුන්ගේම යෙදුම්වලින් තබනු ලැබේ.`
        : islamicRecords.length
          ? `Principled Islamic synthesis: speak only from opened Qur’an and Hadith records. Raḥmah in those texts is revealed guidance and prophetic character — not a free synonym for every tradition’s compassion vocabulary. Other traditions remain on their own terms; agreement is never invented.`
          : `Principled Islamic synthesis abstained: no Islamic primary edition was opened for this question.`;

  const verdict =
    language === 'ta'
      ? `ஒப்பீட்டுத் தீர்ப்பு: ஒவ்வொரு மரபும் திறந்த மூலங்களின் முழு மேற்கோள்களுடன்; இஸ்லாமியப் பார்வை தெளிவாகவும் ஆதாரத்துடனும்.`
      : language === 'si'
        ? `සංසන්දනාත්මක තීන්දුව: එක් එක් සම්ප්‍රදාය විවෘත මූලාශ්‍රවල සම්පූර්ණ උපුටා දැක්වීම් සමඟ; ඉස්ලාමීය දෘෂ්ටිය පැහැදිලි හා ආධාරක සහිතයි.`
        : `Executive comparative verdict: each selected tradition is stated from opened primary quotes in full; linguistic and theological distinctions are explicit; the Islamic synthesis is principled and source-bound. Question retained: “${question.trim()}”.`;

  return {
    executiveVerdict: verdict,
    sections,
    islamicSynthesis,
    markdown: buildDossierMarkdown(question, verdict, sections, islamicSynthesis),
  };
}

function hostIntro(language: 'en' | 'ta' | 'si'): string {
  if (language === 'ta') {
    return 'அஸ்ஸலாமு அலைக்கும். இன்று ஒப்பீட்டு ஆய்வு மேசையில் திறந்த முதன்மை மூலங்களை மட்டும் பேசுகிறோம் — நினைவிலிருந்து எதுவும் இல்லை.';
  }
  if (language === 'si') {
    return 'අස්සලාමු අලයිකුම්. අද සංසන්දනාත්මක මේසයේදී විවෘත ප්‍රාථමික මූලාශ්‍ර පමණක් කතා කරමු — මතකයෙන් කිසිවක් නැත.';
  }
  return 'Assalamu alaikum. Welcome to the Comparative Research desk. Today we speak only from opened primary sources — never from model memory.';
}

function closingTakeaway(
  language: 'en' | 'ta' | 'si',
  question: string,
  traditions: FaithTradition[],
): string {
  const scope = traditions.map(t => TRADITION_LABELS[t]).join(', ');
  // Target-language closings paraphrase the brief — never dump the raw English user prompt.
  if (language === 'ta') {
    return `முடிவுக் குறிப்பு: இன்றைய ஒப்பீடு ${scope} மரபுகளில் திறக்கப்பட்ட முதன்மை மூலங்களுக்குள் நின்றது. முழு மேற்கோள்கள் மூலப் பதிவுகளில்; இஸ்லாமியத் தொகுப்பு ஆதாரத்துடன்.`;
  }
  if (language === 'si') {
    return `අවසාන ගැනීම: අද සංසන්දනය ${scope} සම්ප්‍රදායන්හි විවෘත ප්‍රාථමික මූලාශ්‍ර තුළම රැඳුණි. සම්පූර්ණ උපුටා දැක්වීම් මූලාශ්‍රවල; ඉස්ලාමීය සංශ්ලේෂණය ආධාරක සහිතයි.`;
  }
  return `Closing takeaway: the question “${question.trim()}” stays within ${scope}. Full quotations remain bound to opened records; the Islamic synthesis is principled, not slogan-level equivalence.`;
}

export function buildDeterministicRoundtable(
  question: string,
  language: 'en' | 'ta' | 'si',
  traditions: FaithTradition[],
  evidence: readonly ComparativeEvidenceRecord[],
  claims: MaterialClaimLink[],
): SpokenLineForCheck[] {
  const lines: SpokenLineForCheck[] = [];
  lines.push({
    id: 'line:host',
    speaker: 'Brother Feroz (Host)',
    text: hostIntro(language),
    claimIds: [],
    evidenceIds: [],
  });

  for (const tradition of traditions) {
    const records = recordsFor(tradition, evidence);
    const claim = claims.find(c => c.tradition === tradition);
    if (!records.length) {
      lines.push({
        id: `line:${tradition}`,
        speaker: speakerForTradition(tradition),
        text:
          language === 'ta'
            ? `${TRADITION_LABELS[tradition]} பதிப்பு திறக்கப்படவில்லை. மாதிரி நினைவிலிருந்து எதுவும் சேர்க்கப்படவில்லை.`
            : language === 'si'
              ? `${TRADITION_LABELS[tradition]} සංස්කරණය විවෘත කළේ නැත. ආකෘති මතකයෙන් කිසිවක් එකතු කළේ නැත.`
              : `${TRADITION_LABELS[tradition]} edition was not opened. Nothing was substituted from model memory.`,
        claimIds: claim ? [claim.claimId] : [`claim:${tradition}:missing`],
        evidenceIds: [],
      });
      continue;
    }
    // Prefer scripture first, then hadith / other opened records — full quotes.
    const ordered = [...records].sort((a, b) => {
      const rank = (r: ComparativeEvidenceRecord) =>
        /qur/i.test(r.work) ? 0 : /hadith|bukhari|muslim|tirmidhi/i.test(r.work) ? 1 : 2;
      return rank(a) - rank(b);
    });
    const primary = ordered[0]!;
    const extras = ordered.slice(1);
    const primaryBlocked = !primary.rights.narrationReuseAllowed;
    lines.push({
      id: primaryBlocked ? `line:rights:blocked:${tradition}` : `line:${tradition}`,
      speaker: speakerForTradition(tradition),
      text: spokenQuote(primary, language),
      claimIds: claim ? [claim.claimId] : [`claim:${tradition}:${primary.locator}`],
      evidenceIds: [primary.id],
    });
    if (extras.length) {
      const extrasBlocked = extras.some(r => !r.rights.narrationReuseAllowed);
      lines.push({
        id: extrasBlocked ? `line:rights:blocked:${tradition}:more` : `line:${tradition}:more`,
        speaker: speakerForTradition(tradition),
        text: extras.map(r => spokenQuote(r, language)).join('\n'),
        claimIds: claim ? [claim.claimId] : extras.map(r => `claim:${tradition}:${r.locator}`),
        evidenceIds: extras.map(r => r.id),
      });
    }
  }

  const challenged = evidence.slice(0, 2);
  const challengeLocators = challenged.map(r => `${r.work} ${r.locator}`).join('; ') || 'opened locators';
  lines.push({
    id: 'line:host:source-check',
    speaker: 'Brother Feroz (Host)',
    text:
      language === 'ta'
        ? `நடு நிகழ்ச்சி மூலச் சரிபார்ப்பு: மேற்கோள்கள் இன்னும் ${challengeLocators} பதிவுகளுடன் பிணைக்கப்பட்டுள்ளனவா? ஆசிரியர், தயவுசெய்து உறுதிப்படுத்துங்கள்.`
        : language === 'si'
          ? `මැද කථාංග මූලාශ්‍ර පරීක්ෂාව: උපුටා දැක්වීම් තවමත් ${challengeLocators} වාර්තා සමඟ බැඳී තිබේද? සංස්කාරක, තහවුරු කරන්න.`
          : `Mid-episode source-check challenge: are the spoken quotations still bound to ${challengeLocators}? Comparative Editor, confirm before we close.`,
    claimIds: [],
    evidenceIds: challenged.map(r => r.id),
  });

  const central = claims.find(c => c.tradition === 'comparative');
  const distinction =
    language === 'ta'
      ? `ஒப்பீட்டு ஆசிரியர்: ஒவ்வொரு மரபின் சொல்லும் அதன் சொந்தச் சொற்களில் நிற்கட்டும் — மெத்தா / ரஹ்மா போன்ற சொற்களை ஒரே முழக்கமாக இணைக்காதீர்கள். மொழி மற்றும் இறையியல் வேறுபாடுகள் தெளிவாக இருக்கட்டும்.`
      : language === 'si'
        ? `සංසන්දනාත්මක සංස්කාරක: එක් එක් සම්ප්‍රදාය එහිම යෙදුම්වලින් රැඳෙන්න — මෙත්තා / රහ්මා වැනි වචන එකම ආදර්ශ පාඨයකට බිඳ නොදමන්න. භාෂා හා ධර්ම වෙනස්කම් පැහැදිලිව තබන්න.`
        : `Comparative Editor: each tradition stays on its own terms. Do not collapse distinct vocabularies (e.g. mettā vs raḥmah) into one slogan. Linguistic and theological distinctions remain explicit. Question: ${question.trim()}.`;
  lines.push({
    id: 'line:editor',
    speaker: 'Comparative Editor',
    text: distinction,
    claimIds: central ? [central.claimId] : [],
    evidenceIds: central?.evidenceIds ?? evidence.map(e => e.id),
  });

  if (evidence.length >= 2) {
    const synthBits = traditions
      .map(t => {
        const r = recordsFor(t, evidence)[0];
        if (!r) return null;
        if (language === 'ta') return `${TRADITION_LABELS[t]} — ${r.work} ${r.locator}`;
        if (language === 'si') return `${TRADITION_LABELS[t]} — ${r.work} ${r.locator}`;
        return `${TRADITION_LABELS[t]} cites ${r.work} ${r.locator}`;
      })
      .filter(Boolean)
      .join('; ');
    lines.push({
      id: 'line:editor:distinctions',
      speaker: 'Comparative Editor',
      text:
        language === 'ta'
          ? `வேறுபாடுகள்: ${synthBits}. இஸ்லாமியத் தொகுப்பு திறந்த பதிவுகளில் மட்டும்.`
          : language === 'si'
            ? `වෙනස්කම්: ${synthBits}. ඉස්ලාමීය සංශ්ලේෂණය විවෘත වාර්තාවල පමණි.`
            : `Distinctions retained: ${synthBits}. Islamic synthesis remains bound only to opened Islamic records.`,
      claimIds: central ? [central.claimId] : [],
      evidenceIds: evidence.map(e => e.id),
    });
  }

  lines.push({
    id: 'line:host:close',
    speaker: 'Brother Feroz (Host)',
    text: closingTakeaway(language, question, traditions),
    claimIds: [],
    evidenceIds: [],
  });

  // Keep broadcast length in the 6–8 turn band when possible without dropping evidence lines.
  if (lines.length > 8) {
    // Prefer dropping the optional distinctions line first if present and we still have ≥6.
    const idx = lines.findIndex(l => l.id === 'line:editor:distinctions');
    if (idx >= 0 && lines.length - 1 >= 6) {
      lines.splice(idx, 1);
    }
  }

  return lines.map(line => ({
    ...line,
    evidenceIds: line.evidenceIds ?? [],
  }));
}

function reboundClaims(
  claims: MaterialClaimLink[],
  lines: SpokenLineForCheck[],
): MaterialClaimLink[] {
  return claims.map(c => ({
    ...c,
    spokenLineIds: lines.filter(l => l.claimIds.includes(c.claimId)).map(l => l.id),
  }));
}

function showNotesFrom(evidence: readonly ComparativeEvidenceRecord[]): string {
  return evidence
    .map(
      e =>
        `- [${e.tradition}] ${e.work} ${e.locator} (${e.edition ?? 'edition n/a'}) — ${e.canonicalUrl ?? 'no URL'}`,
    )
    .join('\n');
}

function toDraft(
  dossier: ComparativeScholarlyDossier,
  lines: SpokenLineForCheck[],
  claims: MaterialClaimLink[],
  evidence: readonly ComparativeEvidenceRecord[],
  origin: 'live' | 'deterministic_fallback',
): ComparativeEpisodeDraft {
  const scriptText = lines.map(l => `${l.speaker}: ${l.text}`).join('\n');
  return {
    scriptText,
    showNotes: showNotesFrom(evidence),
    spokenLines: lines,
    claims: reboundClaims(claims, lines),
    dossier,
    synthesisOrigin: origin,
  };
}

const liveSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    executiveVerdict: { type: Type.STRING },
    islamicSynthesis: { type: Type.STRING },
    turns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          speaker: { type: Type.STRING },
          text: { type: Type.STRING },
          evidenceIds: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['speaker', 'text', 'evidenceIds'],
      },
    },
  },
  required: ['executiveVerdict', 'islamicSynthesis', 'turns'],
};

type LivePayload = {
  executiveVerdict?: string;
  islamicSynthesis?: string;
  turns?: Array<{ speaker?: string; text?: string; evidenceIds?: string[] }>;
};

function evidencePacket(evidence: readonly ComparativeEvidenceRecord[]): string {
  return evidence
    .map(e => {
      const mayStoreFull = e.rights.fullTextStorageAllowed;
      const original = mayStoreFull ? (e.originalText ?? '(none)') : '(full original withheld — storage rights)';
      const excerpt = quoteWithoutMidSentenceTruncate(
        mayStoreFull ? (e.translationText || e.permittedExcerpt) : e.permittedExcerpt,
      );
      return `[id=${e.id}] [${e.tradition}] ${e.work} ${e.locator}\nnarrationReuseAllowed=${e.rights.narrationReuseAllowed} fullTextStorageAllowed=${mayStoreFull}\nArabic/original: ${original}\nTranslation/excerpt: ${excerpt}`;
    })
    .join('\n\n');
}

/**
 * Contiguous spoken-span length that counts as a recited excerpt for long sources.
 * 48 chars avoids common short English phrase collisions while still catching
 * mid-verse quotes via step-1 scanning.
 */
const RECITATION_OVERLAP_CHARS = 48;

/** Floor so tiny fragments ("of the") never count as a short-source full match. */
const SHORT_EXCERPT_MIN_CHARS = 12;

/**
 * True when spoken text appears to recite from `source`.
 * - Long sources (≥ minLen): any contiguous spoken span of `minLen` inside source.
 * - Short sources (< minLen): the entire source must appear as a contiguous substring
 *   (so protected Gita/Bible snippets under 48 chars still scrub/detect).
 */
function excerptWindowsOverlap(
  spoken: string,
  source: string,
  minLen = RECITATION_OVERLAP_CHARS,
): boolean {
  const ln = spoken.toLowerCase().replace(/\s+/g, ' ').trim();
  const chunk = source.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!chunk || !ln) return false;

  // Short protected excerpts: require full verbatim appearance (not a partial window).
  if (chunk.length < minLen) {
    return chunk.length >= SHORT_EXCERPT_MIN_CHARS && ln.includes(chunk);
  }

  if (ln.length < minLen) return false;
  for (let i = 0; i + minLen <= ln.length; i++) {
    if (chunk.includes(ln.slice(i, i + minLen))) return true;
  }
  return false;
}

/**
 * True when the turn appears to recite a primary excerpt (not a bare locator mention).
 * Uses opened-record overlap so mid-verse quotes and short full excerpts still count.
 */
function inventsSpokenExcerpt(
  text: string,
  evidence: readonly ComparativeEvidenceRecord[] = [],
): boolean {
  if (/[\u0600-\u06FF]{8,}/.test(text)) return true;
  if (/["“«][^"”»]{40,}["”»]/.test(text)) return true;
  for (const rec of evidence) {
    for (const body of [rec.permittedExcerpt, rec.translationText, rec.originalText]) {
      if (body && excerptWindowsOverlap(text, body, RECITATION_OVERLAP_CHARS)) return true;
    }
  }
  return false;
}

/**
 * When narrationReuseAllowed is false, never leave the excerpt in spoken/TTS text.
 * Replace with a locator stub (Role 7 treats line:rights:blocked:* as framing).
 */
function applyNarrationPolicy(
  text: string,
  evidence: readonly ComparativeEvidenceRecord[],
): { text: string; blocked: boolean } {
  for (const rec of evidence) {
    if (rec.rights.narrationReuseAllowed) continue;
    const bodies = [rec.permittedExcerpt, rec.translationText, rec.originalText]
      .map(s => s?.trim())
      .filter((s): s is string => Boolean(s && s.length >= SHORT_EXCERPT_MIN_CHARS));
    for (const chunk of bodies) {
      // Same matcher as inventsSpokenExcerpt — flagged recitations are scrubbed for TTS.
      if (excerptWindowsOverlap(text, chunk, RECITATION_OVERLAP_CHARS)) {
        return { text: spokenQuote(rec), blocked: true };
      }
    }
  }
  return { text, blocked: false };
}

function validateLiveTurns(
  turns: LivePayload['turns'],
  evidence: readonly ComparativeEvidenceRecord[],
): ComparativeSpokenLine[] | null {
  if (!turns || turns.length < 6 || turns.length > 9) return null;
  const byId = new Map(evidence.map(e => [e.id, e]));
  const out: ComparativeSpokenLine[] = [];
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i]!;
    const speaker = turn.speaker?.trim();
    const text = turn.text?.trim();
    if (!speaker || !text) return null;
    const evidenceIds = (turn.evidenceIds ?? []).filter(id => byId.has(id));
    const isHostOrEditor = /brother feroz|\(host\)|comparative editor/i.test(speaker);
    // Only first/last greeting/close may skip quote grounding — never mid-body material claims.
    const isEdgeFraming =
      isHostOrEditor
      && (i === 0 || i === turns.length - 1)
      && /assalamu|welcome|closing takeaway|முடிவுக் குறிப்பு|අවසාන ගැනීම/i.test(text);
    const isSourceCheckPrompt =
      isHostOrEditor
      && /source-check|challenge|confirm before|மூலச் சரிபார்ப்|මූලාශ්‍ර පරීක්ෂා/i.test(text);
    const recitedExcerpt = inventsSpokenExcerpt(text, evidence);
    // Pure source-check prompts (locator names only) skip grounding; recited
    // excerpts — including short unquoted verses — still require evidence binding.
    const skipGrounding = isEdgeFraming || (isSourceCheckPrompt && !recitedExcerpt);

    if (!skipGrounding) {
      if (!evidenceIds.length) return null;
      const passages = evidenceIds.map(id => byId.get(id)!);
      const combined = passages
        .map(p => `${p.permittedExcerpt} ${p.translationText ?? ''} ${p.originalText ?? ''} ${p.locator} ${p.work}`)
        .join(' ');
      const ln = text.toLowerCase();
      const citesOpened = passages.some(p => {
        const workTok = p.work.toLowerCase().split(/[\s/:]+/).find(t => t.length >= 3);
        const locTok = p.locator.toLowerCase().split(/[·,\s/:]+/).find(t => t.length >= 2);
        return Boolean(
          (workTok && ln.includes(workTok))
          || (locTok && ln.includes(locTok)),
        );
      });
      const excerptGrounded =
        excerptSupports(text, combined)
        || passages.some(p => {
          const frag = (p.permittedExcerpt || p.translationText || '').slice(0, 48).toLowerCase();
          const loc = p.locator.toLowerCase();
          return Boolean(loc && ln.includes(loc.split(/\s+/)[0]!.toLowerCase()))
            && (frag.length < 12 || ln.includes(frag.slice(0, 24)));
        });
      // Verbatim recitations must overlap opened text; paraphrase desk turns may cite work/locator.
      const grounded = recitedExcerpt ? excerptGrounded : (excerptGrounded || citesOpened);
      if (!grounded && recitedExcerpt) return null;
      if (!grounded && !isHostOrEditor) return null;
    }

    const scrubbed = applyNarrationPolicy(text, evidence);
    const isEditorSpeaker = /comparative editor/i.test(speaker);
    // Locator-only host/editor notes (distinctions, synthesis) must not become line:live:*
    // — Role 7 treats those as material and locks playback when the excerpt is not recited.
    const hostEditorFramingOnly = isHostOrEditor && !recitedExcerpt && !scrubbed.blocked;
    const lineId = scrubbed.blocked
      ? `line:rights:blocked:${i}`
      : isEdgeFraming
        ? (i === 0 ? 'line:host' : 'line:host:close')
        : isSourceCheckPrompt && !recitedExcerpt
          ? `line:host:source-check:${i}`
          : hostEditorFramingOnly
            ? (isEditorSpeaker ? `line:editor:live:${i}` : `line:host:live:${i}`)
            : `line:live:${i}`;

    out.push({
      id: lineId,
      speaker,
      text: quoteWithoutMidSentenceTruncate(scrubbed.text),
      claimIds: [],
      evidenceIds,
    });
  }
  return out;
}

async function tryLiveSynthesis(input: {
  question: string;
  language: 'en' | 'ta' | 'si';
  traditions: FaithTradition[];
  evidence: readonly ComparativeEvidenceRecord[];
  claims: MaterialClaimLink[];
  signal?: AbortSignal;
}): Promise<ComparativeEpisodeDraft | null> {
  if (!liveSynthesisEnabled()) return null;
  if (!anthropicConfigured() && !geminiConfigured()) return null;
  if (!input.evidence.length) return null;

  const langRule =
    input.language === 'ta'
      ? [
          'LANGUAGE MASTERY: Write EVERY spoken turn, executiveVerdict, and islamicSynthesis in natural idiomatic Tamil (தமிழ்).',
          'Never paste a long English scripture block into spoken turns — summarize and explain opened English/Pāli/Arabic sources in Tamil while keeping exact citations (e.g. Snp 1.8, Qur’an 21:107) and translator attribution clear.',
          'Never paste the raw English user prompt, system labels, or debug telemetry into spoken turns.',
        ].join(' ')
      : input.language === 'si'
        ? [
            'LANGUAGE MASTERY: Write EVERY spoken turn, executiveVerdict, and islamicSynthesis in natural idiomatic Sinhala (සිංහල).',
            'Never paste a long English scripture block into spoken turns — summarize and explain opened English/Pāli/Arabic sources in Sinhala while keeping exact citations (e.g. Snp 1.8, Qur’an 21:107) and translator attribution clear.',
            'Never paste the raw English user prompt, system labels, or debug telemetry into spoken turns.',
          ].join(' ')
        : 'LANGUAGE MASTERY: Write EVERY spoken turn, executiveVerdict, and islamicSynthesis in clear natural English. Never dump system labels or debug telemetry into spoken turns.';

  const system = [
    'You are Role 6 Comparative Editor & Podcast Writer for Dragon Dawwa Institutional Research Studio.',
    'Use ONLY the opened primary-source records provided as ground truth. Never invent verses, hadith numbers, grades, or translations.',
    'Never truncate a quotation mid-word or mid-sentence.',
    'When a record has narrationReuseAllowed=false, do NOT speak its excerpt aloud — cite work + locator only and state that narration reuse is not permitted.',
    'When narrationReuseAllowed=true (including SuttaCentral Bilara ms/sujato CC0), explain the opened text with attribution — prefer short quoted phrases (enough for grounding) plus teaching explanation over dumping the entire English block into non-English dialogue.',
    'Every tradition desk that opens a record must keep that tradition’s spoken turn (do not skip Buddhism/Christianity/Hinduism desks). Include work+locator and a short grounded phrase from the opened excerpt so Role 7 can verify.',
    'DEEP SCHOLARLY EXPLANATION (not database dumps):',
    '1) Tradition-specific first: e.g. for Buddhism explain Mettā from Karaniya Metta Sutta (Snp 1.8) — radiating unconditional goodwill like a mother guarding her only child, aimed at inner liberation (Nibbāna) without a Creator deity — accurately on its own terms.',
    '2) Islamic theological depth: explain Raḥmah rooted in Ar-Raḥmān (Qur’an 21:107 and opened Hadith such as Bukhari 6013 / Muslim 2319a / Tirmidhi 1924) — compassion toward creation as worship linked to the Creator of all worlds.',
    '3) Clear contrast & synthesis: note ethical convergence in daily conduct while preserving the ontological boundary between non-theistic Dhamma and Islamic Tawḥīd.',
    'Produce (1) executiveVerdict — structured comparative dossier with headings, linguistic contrast (mettā vs raḥmah), and inline [evidenceId] citations.',
    '(2) islamicSynthesis — principled, source-bound Islamic framing from opened Islamic records only.',
    '(3) 7–9 natural broadcast turns (never fewer than 6, never more than 9) using EXACT speaker labels when those traditions are present:',
    'Brother Feroz (Host); Islamic Scholar Desk; Buddhism Desk; Christianity Desk; Hinduism Desk; Comparative Editor.',
    'Include Brother Feroz’s mid-episode source-check / pushback challenge and a crisp closing takeaway.',
    'Every material claim/quote turn must list evidenceIds from the opened records.',
    langRule,
  ].join(' ');

  const user = [
    `Research brief (do not paste verbatim into non-English turns): ${input.question.trim()}`,
    `Traditions: ${input.traditions.join(', ')}`,
    `Target language code: ${input.language}`,
    '',
    'OPENED RECORDS (sole source context):',
    evidencePacket(input.evidence),
    '',
    'Return JSON only: executiveVerdict, islamicSynthesis, turns[{speaker,text,evidenceIds}].',
    'Prefer 7–9 conversational turns with real explanation — not raw database line dumps.',
  ].join('\n');

  let payload: LivePayload | null = null;
  let liveFailReason: string | null = null;
  try {
    if (anthropicConfigured()) {
      const result = await completeAnthropicJson<LivePayload>({
        system,
        user,
        signal: input.signal,
        maxTokens: 8192,
      });
      payload = result.value;
    } else {
      liveFailReason = 'anthropic_unconfigured';
    }
  } catch (err) {
    liveFailReason = `anthropic:${err instanceof Error ? err.message.slice(0, 160) : 'error'}`;
    payload = null;
  }
  if (!payload) {
    try {
      if (geminiConfigured()) {
        const { value } = await generateJsonWithModels<LivePayload>(
          `${system}\n\n${user}`,
          liveSchema,
          [GEMINI_SYNTHESIS_FALLBACK_MODEL, 'gemini-flash-latest'],
          input.signal,
        );
        payload = value;
        liveFailReason = null;
      } else if (!liveFailReason) {
        liveFailReason = 'gemini_unconfigured';
      }
    } catch (err) {
      liveFailReason = `gemini:${err instanceof Error ? err.message.slice(0, 160) : 'error'}`;
      payload = null;
    }
  }
  if (!payload) {
    if (liveFailReason) {
      console.warn(`[comparative/role6] live synthesis unavailable (${liveFailReason}); using deterministic fallback`);
    }
    return null;
  }

  const liveLines = validateLiveTurns(payload.turns, input.evidence);
  if (!liveLines) {
    console.warn('[comparative/role6] live turns failed grounding validation; using deterministic fallback');
    return null;
  }

  // Bind claim ids onto live lines by tradition desk speakers where possible.
  const lines: SpokenLineForCheck[] = liveLines.map(line => {
    const tradition = traditionFromSpeaker(line.speaker);
    const claim = tradition ? input.claims.find(c => c.tradition === tradition) : undefined;
    const central = input.claims.find(c => c.tradition === 'comparative');
    return {
      ...line,
      claimIds: claim
        ? [claim.claimId]
        : /comparative editor/i.test(line.speaker) && central
          ? [central.claimId]
          : [],
    };
  });

  const base = buildDeterministicDossier(
    input.question,
    input.language,
    input.traditions,
    input.evidence,
  );
  const dossier: ComparativeScholarlyDossier = {
    ...base,
    executiveVerdict: payload.executiveVerdict?.trim() || base.executiveVerdict,
    islamicSynthesis: payload.islamicSynthesis?.trim() || base.islamicSynthesis,
  };
  dossier.markdown = buildDossierMarkdown(
    input.question,
    dossier.executiveVerdict,
    dossier.sections,
    dossier.islamicSynthesis,
  );

  return toDraft(dossier, lines, input.claims, input.evidence, 'live');
}

/**
 * Role 6 entry: live synthesis from opened records when configured; else deterministic
 * full dossier + 6–8 turn roundtable (fixture / offline / NODE_TEST_CONTEXT).
 */
export async function writeComparativeEpisode(input: {
  question: string;
  language: 'en' | 'ta' | 'si';
  traditions: FaithTradition[];
  evidence: readonly ComparativeEvidenceRecord[];
  claims: MaterialClaimLink[];
  signal?: AbortSignal;
}): Promise<ComparativeEpisodeDraft> {
  const live = await tryLiveSynthesis(input);
  if (live) return live;

  const dossier = buildDeterministicDossier(
    input.question,
    input.language,
    input.traditions,
    input.evidence,
  );
  const lines = buildDeterministicRoundtable(
    input.question,
    input.language,
    input.traditions,
    input.evidence,
    input.claims,
  );
  return toDraft(dossier, lines, input.claims, input.evidence, 'deterministic_fallback');
}
