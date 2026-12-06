/**
 * Role 6 — Comparative Editor & Podcast Writer ("The Second Descent" blueprint).
 * Builds a full scholarly dossier + 5-act documentary broadcast from opened
 * Role 2–5 records only. Live Anthropic→Gemini when keys are configured;
 * deterministic template only for NODE_TEST_CONTEXT / offline fallback.
 * Studio SFX/music cues are structured objects — never spoken by TTS.
 * Never truncates primary quotes mid-word or mid-sentence.
 */

import { Type, type Schema } from '@google/genai';
import {
  TRADITION_LABELS,
  quoteWithoutMidSentenceTruncate,
  type ComparativeBroadcastActId,
  type ComparativeEvidenceRecord,
  type ComparativeScholarlyDossier,
  type ComparativeSpokenLine,
  type ComparativeStudioCue,
  type FaithTradition,
  type MaterialClaimLink,
} from '../../../shared/research/comparative.ts';
import { anthropicConfigured, completeAnthropicJson } from '../../anthropic.ts';
import { geminiConfigured, generateJsonWithModels } from '../../gemini.ts';
import { resolveGeminiSynthesisModels } from '../../synthesisModels.ts';
import { excerptSupports, type SpokenLineForCheck } from './scriptVerifier.ts';

export interface ComparativeEpisodeDraft {
  scriptText: string;
  showNotes: string;
  spokenLines: SpokenLineForCheck[];
  /** Non-speech studio cues (sfx/music/pause) — Role 7 ignores; mix engine consumes. */
  studioCues: ComparativeStudioCue[];
  claims: MaterialClaimLink[];
  dossier: ComparativeScholarlyDossier;
  synthesisOrigin: 'live' | 'deterministic_fallback';
}

function makeCue(
  id: string,
  type: ComparativeStudioCue['type'],
  prompt: string,
  durationSeconds: number,
  actId?: ComparativeBroadcastActId,
  beforeLineId?: string | null,
  label?: string,
): ComparativeStudioCue {
  return {
    id,
    type,
    prompt,
    durationSeconds,
    actId,
    beforeLineId: beforeLineId ?? null,
    label:
      label
      || (type === 'sfx'
        ? 'Ambience'
        : type === 'music'
          ? 'Bed: Subtle vocal hum & duff'
          : 'Pause'),
  };
}

/**
 * Live Role 6 is the production default whenever Anthropic/Gemini keys exist.
 * Deterministic template only for explicit fixture/demo, unit tests, or zero keys.
 */
function liveSynthesisEnabled(): boolean {
  if (process.env.COMPARATIVE_LIVE_SYNTHESIS === '0') return false;
  if (process.env.DD_COMPARATIVE_FIXTURE_DEMO === '1') return false;
  if (process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT != null) {
    // Tests stay deterministic unless explicitly opted into live synthesis.
    return process.env.COMPARATIVE_LIVE_SYNTHESIS === '1';
  }
  return true;
}

function llmKeysPresent(): boolean {
  return anthropicConfigured() || geminiConfigured();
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

function recordKey(record: ComparativeEvidenceRecord): string {
  return `${record.work} ${record.locator} ${record.permittedExcerpt ?? ''}`.toLowerCase();
}

/** Only Snp 1.8 / Karaṇīya Mettā gets the mettā-specific teaching — never other suttas. */
function isMettaSuttaRecord(record: ComparativeEvidenceRecord): boolean {
  const loc = `${record.work} ${record.locator}`.toLowerCase();
  // Anchor Snp 1.8 precisely (reject snp1.80 / snp18 / snp118).
  if (/(?:^|[^a-z0-9])snp\s*1\.8(?:[^0-9]|$)/i.test(loc)) return true;
  if (/kara[nṇ][iī]ya\s*mett/i.test(loc)) return true;
  // Title must be the Karaṇīya / loving-kindness Metta Sutta, not any "metta" mention.
  return /(?:kara[nṇ][iī]ya|loving[- ]kindness)\s+mett[aā]\s*sutta/i.test(loc);
}

/** Only Qur'an 21:107 (mercy to the worlds) gets the raḥmah-specific teaching. */
function isRahmahRecord(record: ComparativeEvidenceRecord): boolean {
  const loc = `${record.work} ${record.locator}`.toLowerCase();
  // Require the 21:107 locator — not any "rahmah" / "Ar-Rahman" word hit in the excerpt.
  return /(?:^|[^0-9])21\s*[:：]\s*107(?:\s*[-–]\s*108)?(?:[^0-9]|$)/.test(loc)
    || /mercy to the worlds/i.test(loc);
}

/**
 * Deterministic ta/si spoken cite: never dump a long English primary block into the
 * broadcast. Keep citation + record-specific localized teaching + a short grounded
 * English phrase; full English remains in the written dossier quotes.
 */
function localizedSpokenTeaching(
  record: ComparativeEvidenceRecord,
  language: 'en' | 'ta' | 'si',
): string {
  const cite = `${record.work} ${record.locator.split(/\s*·\s*/)[0]!.trim()}`;
  const attribution = record.translatorOrAuthor ? ` (${record.translatorOrAuthor})` : '';
  const grounded = shortGroundingPhrase(record);
  const englishBit = grounded ? ` Opened English: “${grounded}”` : '';

  if (record.tradition === 'buddhism' && isMettaSuttaRecord(record)) {
    if (language === 'si') {
      return `${cite}${attribution}: කරණීය මෙත්තා සූත්‍රයේදී මෙත්තා යනු සියලු සත්ත්වයන් කෙරෙහි බැඳුම් රහිත යහපත් කැමැත්ත වඩන භාවනාවකි — මවක් තම එකම දරුවා රැක ගන්නා සේ. එය නිර්මාතෘ දෙවි කෙනෙකු කේන්ද්‍ර කර නොගෙන නිබ්බාන අරමුණින් ඉදිරිපත් වේ.${englishBit}`;
    }
    if (language === 'ta') {
      return `${cite}${attribution}: கரணீய மெத்தா சூத்திரத்தில் மெத்தா என்பது எல்லா உயிர்களிடமும் தடையற்ற நல்மனம் வளர்ப்பது — ஒரு தாய் தன் ஒரே குழந்தையைக் காப்பது போல். படைத்த இறைவன் இல்லாத தம்ம வழியில் நிப்பான நோக்கத்துடன் இது நிற்கிறது.${englishBit}`;
    }
  }

  if (record.tradition === 'islam' && isRahmahRecord(record)) {
    if (language === 'si') {
      return `${cite}${attribution}: රහ්මා යනු අල්ලාහ්ගේ අර්-රහ්මාන් ගුණයට බැඳුණු දයාවයි — මැවීමට කරුණාව ප්‍රකාශ කිරීම නමස්කාරයකි.${englishBit}`;
    }
    if (language === 'ta') {
      return `${cite}${attribution}: ரஹ்மா என்பது அல்லாஹ்வின் அர்-ரஹ்மான் பண்போடு பிணைந்த கருணை — படைப்புக்குக் காட்டும் கருணை வழிபாட்டின் அம்சமாகும்.${englishBit}`;
    }
  }

  // Record-specific fallback: cite + grounded phrase only — never invent Metta/Rahmah doctrine.
  if (language === 'si') {
    return grounded
      ? `${cite}${attribution}: විවෘත මූලාශ්‍රය මෙසේ ඉගැන්වයි — “${grounded}”. සම්පූර්ණ ඉංග්‍රීසි පාඨය ලිඛිත ඩොසියේ ඇත.`
      : `${cite}${attribution}: විවෘත මූලාශ්‍රයේ ඉගැන්වීම ඉලක්ක භාෂාවෙන් සාරාංශ කෙරේ; සම්පූර්ණ ඉංග්‍රීසි පාඨය ලිඛිත ඩොසියේ ඇත.`;
  }
  if (language === 'ta') {
    return grounded
      ? `${cite}${attribution}: திறந்த மூலம் இவ்வாறு போதிக்கிறது — “${grounded}”. முழு ஆங்கில உரை எழுத்து ஆவணத்தில் உள்ளது.`
      : `${cite}${attribution}: திறந்த மூலத்தின் போதனை இலக்கு மொழியில் சுருக்கப்படுகிறது; முழு ஆங்கில உரை எழுத்து ஆவணத்தில் உள்ளது.`;
  }
  return `${cite}${attribution}${englishBit}`;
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

function orderRecords(records: ComparativeEvidenceRecord[]): ComparativeEvidenceRecord[] {
  return [...records].sort((a, b) => {
    const rank = (r: ComparativeEvidenceRecord) =>
      /qur/i.test(r.work) ? 0 : /hadith|bukhari|muslim|tirmidhi/i.test(r.work) ? 1 : 2;
    return rank(a) - rank(b);
  });
}

/** True when the opened record itself narrates a thirsty-traveler / well / dog-watering scene. */
function recordSupportsWellScene(record: ComparativeEvidenceRecord | undefined): boolean {
  if (!record) return false;
  const blob = `${record.work} ${record.locator} ${record.permittedExcerpt ?? ''} ${record.translationText ?? ''}`.toLowerCase();
  // Avoid false hits: "as well", "dwell", "created from water", lone "dog".
  const thirstyWell =
    /\bthirst(?:y|ing)?\b/.test(blob)
    && (/\b(?:stone\s+)?well\b/.test(blob) || /\bbucket\b/.test(blob) || /\bcistern\b/.test(blob));
  const wateredDog =
    /\bdog\b/.test(blob) && /\b(?:water(?:ed|ing)|drink|thirst)\b/.test(blob);
  const localized =
    /கிணறு/.test(blob) && /தாகம்/.test(blob)
    || /ළිඳ/.test(blob) && /පිපාස/.test(blob);
  return thirstyWell || wateredDog || localized;
}

function openingSceneText(
  language: 'en' | 'ta' | 'si',
  sceneRecord: ComparativeEvidenceRecord | undefined,
): string {
  const cite = sceneRecord
    ? `${sceneRecord.work} ${sceneRecord.locator.split(/\s*·\s*/)[0]!.trim()}`
    : null;
  const phrase = sceneRecord ? shortGroundingPhrase(sceneRecord) : '';
  const wellScene = recordSupportsWellScene(sceneRecord);

  if (language === 'ta') {
    if (cite && wellScene) {
      return `அஸ்ஸலாமு அலைக்கும். ஒரு கல் கிணற்றருகே நின்ற ஒரு மனிதனின் காட்சியிலிருந்து தொடங்குவோம் — ${cite} திறக்கப்பட்ட பதிவில்: “${phrase || cite}”. இன்று திறந்த முதன்மை மூலங்களில் மட்டும் பேசுகிறோம்.`;
    }
    return cite
      ? `அஸ்ஸலாமு அலைக்கும். கோட்பாட்டைப் பெயரிடுவதற்கு முன், திறக்கப்பட்ட ${cite} பதிவிலிருந்து தொடங்குவோம்: “${phrase || cite}”. இன்று திறந்த முதன்மை மூலங்களில் மட்டும் பேசுகிறோம்.`
      : 'அஸ்ஸலாமு அலைக்கும். கோட்பாட்டைப் பெயரிடுவதற்கு முன் திறந்த முதன்மை மூலங்களில் மட்டும் நிற்கிறோம் — மாதிரி நினைவிலிருந்து அல்ல.';
  }
  if (language === 'si') {
    if (cite && wellScene) {
      return `අස්සලාමු අලයිකුම්. ගල් ළිඳක් අසල සිටින මිනිසෙකුගේ දසුනකින් අරඹමු — ${cite} විවෘත වාර්තාවේ: “${phrase || cite}”. අද විවෘත ප්‍රාථමික මූලාශ්‍ර පමණක් කතා කරමු.`;
    }
    return cite
      ? `අස්සලාමු අලයිකුම්. ධර්මය නම් කිරීමට පෙර විවෘත ${cite} වාර්තාවෙන් අරඹමු: “${phrase || cite}”. අද විවෘත ප්‍රාථමික මූලාශ්‍ර පමණක් කතා කරමු.`
      : 'අස්සලාමු අලයිකුම්. ධර්මය නම් කිරීමට පෙර විවෘත ප්‍රාථමික මූලාශ්‍ර තුළම රැඳෙමු — ආකෘති මතකයෙන් නොවේ.';
  }
  if (cite && wellScene) {
    return `Assalamu alaikum. Picture a thirsty man at a stone well — before we name any doctrine. From the opened record ${cite}: “${phrase || cite}”. Tonight we speak only from opened primary sources — never from model memory.`;
  }
  return cite
    ? `Assalamu alaikum. Before we name any doctrine, we open with the primary record itself — ${cite}: “${phrase || cite}”. Tonight we speak only from opened primary sources — never from model memory.`
    : 'Assalamu alaikum. Before we name any doctrine, we stay with opened primary sources only — never from model memory.';
}

function closingTakeaway(
  language: 'en' | 'ta' | 'si',
  question: string,
  traditions: FaithTradition[],
): string {
  const scope = traditions.map(t => TRADITION_LABELS[t]).join(', ');
  if (language === 'ta') {
    return `முடிவுக் குறிப்பு: ஒவ்வொரு பேச்சாளரும் ஒரு மறக்க முடியாத பாடம். இன்றைய ஒப்பீடு ${scope} மரபுகளின் திறந்த மூலங்களுக்குள் நின்றது. இது Dragon Dawwa ஒப்பீட்டு ஆய்வு ஒலிபரப்பு.`;
  }
  if (language === 'si') {
    return `අවසාන ගැනීම: එක් එක් කථිකයාට එක අමතක නොවන පාඩමක්. අද සංසන්දනය ${scope} සම්ප්‍රදායන්හි විවෘත මූලාශ්‍ර තුළම රැඳුණි. මෙය Dragon Dawwa සංසන්දනාත්මක පර්යේෂණ විකාශනයයි.`;
  }
  return `Closing takeaway — one unforgettable line from each seat, then we return to the opening motif. The question “${question.trim()}” stays within ${scope}. This is the Dragon Dawwa Comparative Research broadcast.`;
}

function commonSeatCliche(language: 'en' | 'ta' | 'si'): string {
  if (language === 'ta') {
    return 'பொது ஆய்வாளர்: இரு மரபுகளும் “படைப்பாளர் இதயத்தில் கருணையை வைத்தார்” என்று ஒரே முழக்கத்தில் சொல்கின்றன எனச் சொல்லலாமா?';
  }
  if (language === 'si') {
    return 'පොදු පර්යේෂක: දෙසම්ප්‍රදායම “මැවුම්කරුවා හදවතට දයාව තැබුවේය” යන එකම ආදර්ශ පාඨය කියනවා දැයි කිව හැකිද?';
  }
  return 'Common / Comparative Researcher: both traditions teach that the Creator simply placed mercy in the heart — isn’t it all the same mind training?';
}

function rejectEquivalence(
  language: 'en' | 'ta' | 'si',
  tradition: FaithTradition,
  record: ComparativeEvidenceRecord | undefined,
): string {
  const cite = record
    ? `${record.work} ${record.locator.split(/\s*·\s*/)[0]!.trim()}`
    : TRADITION_LABELS[tradition];
  if (tradition === 'islam') {
    if (language === 'ta') {
      return `இஸ்லாமிய அறிஞர் மேசை: இல்லை — ${cite} திறந்த பதிவில் ரஹ்மா தவ்ஹீதுடன் பிணைந்த வெளிப்படுத்தப்பட்ட கருணை; பொதுவான “மனப் பயிற்சி” அல்ல.`;
    }
    if (language === 'si') {
      return `ඉස්ලාමීය විද්වත් මේසය: නැත — ${cite} විවෘත වාර්තාවේ රහ්මා තව්හීද් සමඟ බැඳුණු හෙළිදරව් වූ දයාවකි; පොදු “මනස් පුහුණුව” නොවේ.`;
    }
    return `Islamic Scholar Desk: respectfully, no — in opened ${cite}, raḥmah flows from Tawḥīd and obedience to Allah, not a generic “Creator put mercy in the heart” slogan.`;
  }
  if (language === 'ta') {
    return `${speakerForTradition(tradition)}: மரியாதையுடன் மறுக்கிறோம் — ${cite} அதன் சொந்தச் சொற்களில் நிற்கிறது; பொய்யான சமன்பாட்டை ஏற்கோம்.`;
  }
  if (language === 'si') {
    return `${speakerForTradition(tradition)}: ගෞරවයෙන් ප්‍රතික්ෂේප කරමු — ${cite} එහිම යෙදුම්වලින් රැඳේ; බොරු සමානාත්මතාව පිළිනොගනිමු.`;
  }
  return `${speakerForTradition(tradition)}: respectfully, no — opened ${cite} stays on its own terms; we reject the false equivalence.`;
}

export function buildDeterministicRoundtable(
  question: string,
  language: 'en' | 'ta' | 'si',
  traditions: FaithTradition[],
  evidence: readonly ComparativeEvidenceRecord[],
  claims: MaterialClaimLink[],
): { lines: SpokenLineForCheck[]; studioCues: ComparativeStudioCue[] } {
  const lines: SpokenLineForCheck[] = [];
  const studioCues: ComparativeStudioCue[] = [];
  const otherTraditions = traditions.filter(t => t !== 'islam');
  const islamRecords = orderRecords(recordsFor('islam', evidence));
  const sceneRecord =
    islamRecords.find(r => recordSupportsWellScene(r))
    ?? islamRecords.find(r => /bukhari|muslim|hadith/i.test(`${r.work} ${r.locator}`))
    ?? islamRecords[0]
    ?? evidence[0];
  const wellOpening = recordSupportsWellScene(sceneRecord);

  // Act 1 — Concrete scene (SFX + host framing from opened record; music bed soft under open).
  studioCues.push(
    makeCue(
      wellOpening ? 'cue:sfx:opening-well' : 'cue:sfx:opening-room',
      'sfx',
      wellOpening
        ? 'night desert air, quiet stone well ambience, gentle water bucket dip, subtle natural atmosphere'
        : 'quiet study room tone, soft night air through a window, gentle paper rustle, subtle natural atmosphere',
      4.5,
      'opening_scene',
      'line:host',
      wellOpening ? 'Ambience: Stone well & night air' : 'Ambience: Quiet study & night air',
    ),
    makeCue(
      'cue:music:opening-hum',
      'music',
      'soft a cappella vocal hum pad with distant soft duff pulse, sparse contemplative atmosphere',
      6,
      'opening_scene',
      'line:host',
      'Bed: Subtle vocal hum & duff',
    ),
  );
  lines.push({
    id: 'line:host',
    speaker: 'Brother Feroz (Comparative Host)',
    text: openingSceneText(language, sceneRecord),
    claimIds: [],
    evidenceIds: sceneRecord ? [sceneRecord.id] : [],
    actId: 'opening_scene',
  });

  // Act 2 — Other tradition on its own terms.
  for (const tradition of otherTraditions) {
    const records = orderRecords(recordsFor(tradition, evidence));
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
        actId: 'tradition_seat',
      });
      continue;
    }
    const primary = records[0]!;
    const extras = records.slice(1);
    const primaryBlocked = !primary.rights.narrationReuseAllowed;
    lines.push({
      id: primaryBlocked ? `line:rights:blocked:${tradition}` : `line:${tradition}`,
      speaker: speakerForTradition(tradition),
      text: spokenQuote(primary, language),
      claimIds: claim ? [claim.claimId] : [`claim:${tradition}:${primary.locator}`],
      evidenceIds: [primary.id],
      actId: 'tradition_seat',
    });
    if (extras.length) {
      const extrasBlocked = extras.some(r => !r.rights.narrationReuseAllowed);
      lines.push({
        id: extrasBlocked ? `line:rights:blocked:${tradition}:more` : `line:${tradition}:more`,
        speaker: speakerForTradition(tradition),
        text: extras.map(r => spokenQuote(r, language)).join('\n'),
        claimIds: claim ? [claim.claimId] : extras.map(r => `claim:${tradition}:${r.locator}`),
        evidenceIds: extras.map(r => r.id),
        actId: 'tradition_seat',
      });
    }
  }

  // Act 3 — Islamic seat.
  {
    const tradition: FaithTradition = 'islam';
    const records = islamRecords;
    const claim = claims.find(c => c.tradition === tradition);
    if (!records.length) {
      lines.push({
        id: 'line:islam',
        speaker: speakerForTradition(tradition),
        text:
          language === 'ta'
            ? 'இஸ்லாமியப் பதிப்பு திறக்கப்படவில்லை. மாதிரி நினைவிலிருந்து எதுவும் சேர்க்கப்படவில்லை.'
            : language === 'si'
              ? 'ඉස්ලාමීය සංස්කරණය විවෘත කළේ නැත. ආකෘති මතකයෙන් කිසිවක් එකතු කළේ නැත.'
              : 'Islamic edition was not opened. Nothing was substituted from model memory.',
        claimIds: claim ? [claim.claimId] : ['claim:islam:missing'],
        evidenceIds: [],
        actId: 'islamic_seat',
      });
    } else {
      const primary = records[0]!;
      const extras = records.slice(1);
      const primaryBlocked = !primary.rights.narrationReuseAllowed;
      lines.push({
        id: primaryBlocked ? 'line:rights:blocked:islam' : 'line:islam',
        speaker: speakerForTradition(tradition),
        text: spokenQuote(primary, language),
        claimIds: claim ? [claim.claimId] : [`claim:islam:${primary.locator}`],
        evidenceIds: [primary.id],
        actId: 'islamic_seat',
      });
      if (extras.length) {
        const extrasBlocked = extras.some(r => !r.rights.narrationReuseAllowed);
        lines.push({
          id: extrasBlocked ? 'line:rights:blocked:islam:more' : 'line:islam:more',
          speaker: speakerForTradition(tradition),
          text: extras.map(r => spokenQuote(r, language)).join('\n'),
          claimIds: claim ? [claim.claimId] : extras.map(r => `claim:islam:${r.locator}`),
          evidenceIds: extras.map(r => r.id),
          actId: 'islamic_seat',
        });
      }
    }
  }

  // Act 4 — Common seat stress-test (pause under debate; no music bed).
  studioCues.push(
    makeCue(
      'cue:pause:debate',
      'pause',
      'brief conversational breath before stress-test',
      0.35,
      'common_seat',
      'line:editor',
    ),
  );
  const central = claims.find(c => c.tradition === 'comparative');
  lines.push({
    id: 'line:editor',
    speaker: 'Comparative Editor',
    text: commonSeatCliche(language),
    claimIds: central ? [central.claimId] : [],
    evidenceIds: central?.evidenceIds ?? evidence.map(e => e.id),
    actId: 'common_seat',
  });

  for (const tradition of [...otherTraditions, 'islam' as FaithTradition]) {
    if (!traditions.includes(tradition) && tradition !== 'islam') continue;
    const rec = orderRecords(recordsFor(tradition, evidence))[0];
    const claim = claims.find(c => c.tradition === tradition);
    lines.push({
      id: `line:${tradition}:reject`,
      speaker: speakerForTradition(tradition),
      text: rejectEquivalence(language, tradition, rec),
      claimIds: claim ? [claim.claimId] : [],
      evidenceIds: rec ? [rec.id] : [],
      actId: 'common_seat',
    });
  }

  const convergence =
    language === 'ta'
      ? `ஒப்பீட்டு ஆசிரியர்: ஒரு கான்கிரீட் அவதானம் — திறந்த மூலங்கள் அன்றாட நடத்தையில் கருணையை வலியுறுத்துகின்றன; ஆனால் இறுதி விளக்கம் ஒவ்வொரு மரபின் மைக்ரோஃபோனில் திறந்தே இருக்கட்டும்.`
      : language === 'si'
        ? `සංසන්දනාත්මක සංස්කාරක: එක කොන්ක්‍රීට් නිරීක්ෂණයක් — විවෘත මූලාශ්‍ර දෛනික හැසිරීමේ දයාව අවධාරණය කරයි; නමුත් අවසාන පැහැදිලි කිරීම එක් එක් සම්ප්‍රදායේ මයික්‍රොෆෝනයේ විවෘතව තබමු.`
        : `Comparative Editor: one grounded observation — opened sources urge merciful conduct in daily life, while leaving the microphone open for each faith’s ultimate explanation. Question: ${question.trim()}.`;
  lines.push({
    id: 'line:editor:distinctions',
    speaker: 'Comparative Editor',
    text: convergence,
    claimIds: central ? [central.claimId] : [],
    evidenceIds: evidence.map(e => e.id),
    actId: 'common_seat',
  });

  // Act 5 — Closing anchor (SFX motif return + soft vocal/duff).
  studioCues.push(
    makeCue(
      wellOpening ? 'cue:sfx:closing-well' : 'cue:sfx:closing-room',
      'sfx',
      wellOpening
        ? 'quiet footsteps stopping on gravel near stone well, soft ambient room tone, gentle water echo fading'
        : 'soft chair settle, quiet room tone fading, gentle night air under speech',
      3.5,
      'closing',
      'line:host:close',
      wellOpening ? 'Ambience: Footsteps by the well' : 'Ambience: Quiet room fading',
    ),
    makeCue(
      'cue:music:closing-hum',
      'music',
      'soft returning a cappella vocal hum with faint duff pulse, fade under speech then out',
      5,
      'closing',
      'line:host:close',
      'Bed: Returning vocal hum & duff',
    ),
  );
  lines.push({
    id: 'line:host:close',
    speaker: 'Brother Feroz (Comparative Host)',
    text: closingTakeaway(language, question, traditions),
    claimIds: [],
    evidenceIds: sceneRecord ? [sceneRecord.id] : [],
    actId: 'closing',
  });

  // Cap length for Role 7 band (6–12); drop secondary extras first if needed.
  while (lines.length > 12) {
    const idx = lines.findIndex(l => /:more$|:reject$/.test(l.id));
    if (idx < 0) break;
    lines.splice(idx, 1);
  }

  return {
    lines: lines.map(line => ({ ...line, evidenceIds: line.evidenceIds ?? [] })),
    studioCues,
  };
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
    .map(e => {
      const url =
        // Lazy import avoided — normalize at display/export boundary in routes/UI;
        // keep raw canonicalUrl here when already public.
        e.canonicalUrl ?? 'no URL';
      return `- [${e.tradition}] ${e.work} ${e.locator} (${e.edition ?? 'edition n/a'}) — ${url}`;
    })
    .join('\n');
}

function toDraft(
  dossier: ComparativeScholarlyDossier,
  lines: SpokenLineForCheck[],
  claims: MaterialClaimLink[],
  evidence: readonly ComparativeEvidenceRecord[],
  origin: 'live' | 'deterministic_fallback',
  studioCues: ComparativeStudioCue[] = [],
): ComparativeEpisodeDraft {
  // Spoken script only — never concatenate [SFX]/cue prompts into TTS text.
  const scriptText = lines.map(l => `${l.speaker}: ${l.text}`).join('\n');
  return {
    scriptText,
    showNotes: showNotesFrom(evidence),
    spokenLines: lines,
    studioCues,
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
          actId: { type: Type.STRING },
        },
        required: ['speaker', 'text', 'evidenceIds'],
      },
    },
    cues: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING },
          prompt: { type: Type.STRING },
          durationSeconds: { type: Type.NUMBER },
          actId: { type: Type.STRING },
          beforeLineIndex: { type: Type.NUMBER },
        },
        required: ['type', 'prompt', 'durationSeconds'],
      },
    },
  },
  required: ['executiveVerdict', 'islamicSynthesis', 'turns'],
};

type LivePayload = {
  executiveVerdict?: string;
  islamicSynthesis?: string;
  turns?: Array<{
    speaker?: string;
    text?: string;
    evidenceIds?: string[];
    actId?: string;
  }>;
  cues?: Array<{
    type?: string;
    prompt?: string;
    durationSeconds?: number;
    actId?: string;
    beforeLineIndex?: number;
  }>;
};

const ACT_IDS = new Set<ComparativeBroadcastActId>([
  'opening_scene',
  'tradition_seat',
  'islamic_seat',
  'common_seat',
  'closing',
]);

function parseActId(value: string | undefined): ComparativeBroadcastActId | undefined {
  if (!value) return undefined;
  return ACT_IDS.has(value as ComparativeBroadcastActId)
    ? (value as ComparativeBroadcastActId)
    : undefined;
}

function parseLiveCues(
  cues: LivePayload['cues'],
  lines: SpokenLineForCheck[],
): ComparativeStudioCue[] {
  if (!cues?.length) {
    // Guarantee opening/closing foley + vocal/duff even if the model omits cues.
    return [
      makeCue(
        'cue:sfx:opening-well',
        'sfx',
        'night desert air, quiet stone well ambience, gentle water bucket dip, subtle natural atmosphere',
        4.5,
        'opening_scene',
        lines[0]?.id ?? null,
      ),
      makeCue(
        'cue:music:opening-hum',
        'music',
        'soft a cappella vocal hum pad with distant soft duff pulse, sparse contemplative atmosphere',
        6,
        'opening_scene',
        lines[0]?.id ?? null,
      ),
      makeCue(
        'cue:sfx:closing-well',
        'sfx',
        'quiet footsteps stopping on gravel near stone well, soft ambient room tone, gentle water echo fading',
        3.5,
        'closing',
        lines[lines.length - 1]?.id ?? null,
      ),
      makeCue(
        'cue:music:closing-hum',
        'music',
        'soft returning a cappella vocal hum with faint duff pulse, fade under speech then out',
        5,
        'closing',
        lines[lines.length - 1]?.id ?? null,
      ),
    ];
  }
  const out: ComparativeStudioCue[] = [];
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const type = cue.type === 'music' || cue.type === 'pause' || cue.type === 'sfx' ? cue.type : null;
    const prompt = cue.prompt?.replace(/\[SFX:[^\]]*\]/gi, '').trim();
    if (!type || !prompt) continue;
    const beforeIdx =
      typeof cue.beforeLineIndex === 'number' && cue.beforeLineIndex >= 0
        ? Math.min(lines.length - 1, Math.floor(cue.beforeLineIndex))
        : null;
    out.push(
      makeCue(
        `cue:live:${i}`,
        type,
        prompt.slice(0, 900),
        Math.min(22, Math.max(0.2, Number(cue.durationSeconds) || 3)),
        parseActId(cue.actId),
        beforeIdx != null ? lines[beforeIdx]?.id ?? null : null,
        type === 'sfx'
          ? 'Ambience: Scene atmosphere'
          : type === 'music'
            ? 'Bed: Subtle vocal hum & duff'
            : 'Pause',
      ),
    );
  }
  return out.length ? out : parseLiveCues(undefined, lines);
}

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
): { lines: ComparativeSpokenLine[] | null; reason: string | null } {
  if (!turns || turns.length < 6 || turns.length > 12) {
    return { lines: null, reason: `turn_count_${turns?.length ?? 0}` };
  }
  const byId = new Map(evidence.map(e => [e.id, e]));
  const out: ComparativeSpokenLine[] = [];
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i]!;
    const speaker = turn.speaker?.trim();
    // Strip any accidental [SFX: ...] / stage directions — cues belong in cue objects only.
    const text = turn.text
      ?.replace(/\[(?:SFX|AUDIO CUE|MUSIC|PAUSE)[^\]]*\]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!speaker || !text) {
      return { lines: null, reason: `empty_turn_${i}` };
    }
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
      if (!evidenceIds.length) {
        return { lines: null, reason: `missing_evidenceIds_turn_${i}` };
      }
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
      // ta/si paraphrase often cites numeric locators (4:36, 6014) without English work names.
      const citesLocatorDigits = passages.some(p => {
        const nums = `${p.locator}`.match(/\d{2,}/g) ?? [];
        return nums.some(n => ln.includes(n));
      });
      const excerptGrounded =
        excerptSupports(text, combined)
        || passages.some(p => {
          const frag = (p.permittedExcerpt || p.translationText || '').slice(0, 48).toLowerCase();
          const loc = p.locator.toLowerCase();
          return Boolean(loc && ln.includes(loc.split(/\s+/)[0]!.toLowerCase()))
            && (frag.length < 12 || ln.includes(frag.slice(0, 24)));
        });
      // Verbatim recitations must overlap opened text; paraphrase desk turns may cite work/locator/digits.
      const grounded = recitedExcerpt
        ? excerptGrounded
        : (excerptGrounded || citesOpened || citesLocatorDigits);
      if (!grounded && recitedExcerpt) {
        return { lines: null, reason: `ungrounded_recitation_turn_${i}` };
      }
      if (!grounded && !isHostOrEditor) {
        return { lines: null, reason: `ungrounded_desk_turn_${i}` };
      }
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
      actId: parseActId(turn.actId),
    });
  }
  return { lines: out, reason: null };
}

async function tryLiveSynthesis(input: {
  question: string;
  language: 'en' | 'ta' | 'si';
  traditions: FaithTradition[];
  evidence: readonly ComparativeEvidenceRecord[];
  claims: MaterialClaimLink[];
  signal?: AbortSignal;
}): Promise<{ draft: ComparativeEpisodeDraft | null; failReason: string | null }> {
  if (!liveSynthesisEnabled()) {
    return { draft: null, failReason: 'live_synthesis_gated_off' };
  }
  if (!llmKeysPresent()) {
    return { draft: null, failReason: 'no_llm_keys(ANTHROPIC_API_KEY|GEMINI_API_KEY)' };
  }
  if (!input.evidence.length) {
    return { draft: null, failReason: 'empty_evidence' };
  }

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
    'Follow the Second Descent 5-Act Documentary Blueprint strictly from opened Role 2–5 records only.',
    'Never invent verses, hadith numbers, grades, or translations. Never truncate a quotation mid-word or mid-sentence.',
    'When narrationReuseAllowed=false, cite work+locator only — do not speak the excerpt.',
    'When narrationReuseAllowed=true (including SuttaCentral Bilara ms/sujato CC0), explain with short grounded phrases + teaching — no long English dumps in ta/si.',
    'FIVE ACTS (tag each turn with actId):',
    'Act1 opening_scene — Brother Feroz opens with a vivid human parable / primary-text moment from opened records (e.g. thirsty man at a stone well from an opened Hadith) BEFORE abstract theology.',
    'Act2 tradition_seat — Buddhist/Christian/Hindu desk presents opened scripture honestly (Snp 1.8 / Micah 6:8 / BG 2.47 as opened), explaining key original terms (mettā vs karuṇā, mishpat/chesed, niṣkāma karma) in natural localized prose.',
    'Act3 islamic_seat — Islamic Scholar Desk anchors in opened Qur’an/Tafsīr/Hadith (e.g. 21:107–108, Muslim 2599, Bukhārī 6013, Tirmidhi 1924 when opened), showing mercy from Tawḥīd and obedience to Allah.',
    'Act4 common_seat — Comparative Editor proposes a well-meaning false equivalence cliché; each specialist respectfully rejects it; converge on one concrete observation while leaving ultimate explanations open.',
    'Act5 closing — return to the opening sensory motif in spoken words only; one unforgettable takeaway; close with the Dragon Dawwa broadcast signature.',
    'CRITICAL: Never put [SFX: ...] or stage directions inside spoken text. Put all foley/music/pause as separate cues[{type,prompt,durationSeconds,actId,beforeLineIndex}].',
    'Cue types: sfx (cinema foley), music (HALAL ONLY — human vocal humming / soft duff frame-drum pulse; NO string/wind/melodic instruments), pause.',
    'Music cues only at Act1 opening and Act5 closing — fade out during Act4 debate.',
    'Speaker labels EXACT when present: Brother Feroz (Comparative Host); Islamic Scholar Desk; Buddhism Desk; Christianity Desk; Hinduism Desk; Comparative Editor.',
    '6–12 spoken turns. Every material claim/quote turn lists evidenceIds from opened records.',
    'Produce executiveVerdict + islamicSynthesis + turns + cues.',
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
    'Return JSON only: executiveVerdict, islamicSynthesis, turns[{speaker,text,evidenceIds,actId}], cues[{type,prompt,durationSeconds,actId,beforeLineIndex}].',
    'Prefer documentary realism — not raw database dumps. Spoken text must never contain [SFX:].',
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
          resolveGeminiSynthesisModels(),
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
    return { draft: null, failReason: liveFailReason ?? 'llm_empty_payload' };
  }

  const validated = validateLiveTurns(payload.turns, input.evidence);
  if (!validated.lines) {
    return {
      draft: null,
      failReason: `validation:${validated.reason ?? 'rejected'}`,
    };
  }

  // Bind claim ids onto live lines by tradition desk speakers where possible.
  const lines: SpokenLineForCheck[] = validated.lines.map(line => {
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

  const studioCues = ensureGuaranteedStudioCues(parseLiveCues(payload.cues, lines), lines);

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

  return {
    draft: toDraft(dossier, lines, input.claims, input.evidence, 'live', studioCues),
    failReason: null,
  };
}

/**
 * Guarantee audible atmosphere: intro chime+bed, scene foley, act-transition chimes, outro bed.
 * Never leave studioCues empty for a comparative episode with spoken lines.
 */
export function ensureGuaranteedStudioCues(
  cues: readonly ComparativeStudioCue[],
  lines: SpokenLineForCheck[],
): ComparativeStudioCue[] {
  const out = [...cues];
  const has = (idPrefix: string) => out.some(c => c.id.includes(idPrefix));
  const firstId = lines[0]?.id ?? null;
  const lastId = lines[lines.length - 1]?.id ?? null;
  const traditionIdx = Math.max(0, lines.findIndex(l => /buddh|christian|hindu|tradition/i.test(l.speaker)));
  const islamicIdx = Math.max(0, lines.findIndex(l => /islamic scholar|islam desk/i.test(l.speaker)));
  const commonIdx = Math.max(0, lines.findIndex(l => /comparative editor/i.test(l.speaker)));

  if (!has('opening-chime') && !has('opening-well') && !has('sfx:opening')) {
    out.unshift(
      makeCue(
        'cue:sfx:opening-chime',
        'sfx',
        'soft reverent acoustic studio chime, warm wooden room tone, subtle natural resonance, no melody instruments',
        2.2,
        'opening_scene',
        firstId,
        'Ambience: Studio intro chime',
      ),
    );
  }
  if (!has('opening-hum') && !has('music:opening')) {
    out.push(
      makeCue(
        'cue:music:opening-hum',
        'music',
        'soft a cappella vocal hum pad with distant soft duff frame-drum pulse, sparse contemplative atmosphere under speech',
        6,
        'opening_scene',
        firstId,
        'Bed: Subtle vocal hum & duff',
      ),
    );
  }
  if (!has('scene-foley') && !has('opening-well')) {
    out.push(
      makeCue(
        'cue:sfx:scene-foley',
        'sfx',
        'quiet night air and stone well water dip, gentle page turn, calm acoustic room tone for scriptural scene',
        4.5,
        'opening_scene',
        firstId,
        'Ambience: Scene foley',
      ),
    );
  }
  if (!has('transition-tradition') && lines[traditionIdx]) {
    out.push(
      makeCue(
        'cue:sfx:transition-tradition',
        'sfx',
        'subtle 1.2-second warm acoustic transition chime and soft breath pause, -18 dB studio chapter separator',
        1.2,
        'tradition_seat',
        lines[traditionIdx]?.id ?? null,
        'Ambience: Act transition',
      ),
    );
  }
  if (!has('transition-islamic') && lines[islamicIdx]) {
    out.push(
      makeCue(
        'cue:sfx:transition-islamic',
        'sfx',
        'subtle warm acoustic transition chime separating tradition seat from islamic seat, soft room tone',
        1.2,
        'islamic_seat',
        lines[islamicIdx]?.id ?? null,
        'Ambience: Act transition',
      ),
    );
  }
  if (!has('transition-common') && lines[commonIdx]) {
    out.push(
      makeCue(
        'cue:sfx:transition-common',
        'sfx',
        'subtle warm acoustic transition chime into common seat debate, soft breath pause',
        1.2,
        'common_seat',
        lines[commonIdx]?.id ?? null,
        'Ambience: Act transition',
      ),
    );
  }
  if (!has('closing-hum') && !has('music:closing')) {
    out.push(
      makeCue(
        'cue:music:closing-hum',
        'music',
        'warm human vocal hum and gentle duff cadence swell after closing sign-off, fade out',
        4,
        'closing',
        lastId,
        'Bed: Closing vocal hum & duff',
      ),
    );
  }
  if (!has('closing-well') && !has('sfx:closing')) {
    out.push(
      makeCue(
        'cue:sfx:closing-well',
        'sfx',
        'quiet footsteps stopping on gravel near stone well, soft ambient room tone, gentle water echo fading',
        3.5,
        'closing',
        lastId,
        'Ambience: Closing scene',
      ),
    );
  }
  return out;
}

/**
 * Role 6 entry: live synthesis from opened records when configured; else deterministic
 * Second Descent 5-act dossier + roundtable (fixture / offline / NODE_TEST_CONTEXT).
 */
export async function writeComparativeEpisode(input: {
  question: string;
  language: 'en' | 'ta' | 'si';
  traditions: FaithTradition[];
  evidence: readonly ComparativeEvidenceRecord[];
  claims: MaterialClaimLink[];
  signal?: AbortSignal;
}): Promise<ComparativeEpisodeDraft> {
  const { draft: live, failReason } = await tryLiveSynthesis(input);
  if (live) return live;

  const reason =
    failReason
    ?? (!llmKeysPresent() ? 'no_llm_keys' : 'unknown');
  console.warn(
    `[comparative/role6] using deterministic fallback — reason=${reason} `
    + `anthropic=${anthropicConfigured()} gemini=${geminiConfigured()} `
    + `NODE_ENV=${process.env.NODE_ENV ?? ''} FIXTURE_DEMO=${process.env.DD_COMPARATIVE_FIXTURE_DEMO ?? ''} `
    + `LIVE_FLAG=${process.env.COMPARATIVE_LIVE_SYNTHESIS ?? ''}`,
  );

  const dossier = buildDeterministicDossier(
    input.question,
    input.language,
    input.traditions,
    input.evidence,
  );
  const { lines, studioCues } = buildDeterministicRoundtable(
    input.question,
    input.language,
    input.traditions,
    input.evidence,
    input.claims,
  );
  return toDraft(
    dossier,
    lines,
    input.claims,
    input.evidence,
    'deterministic_fallback',
    ensureGuaranteedStudioCues(studioCues, lines),
  );
}
