/**
 * High-stakes first-response gate for Research Studio (EN/TA/SI).
 * Urgent guidance must lead; scholarly content may follow.
 * Academic / historical quotation context is detected on the normal
 * submission path (no caller-only override required).
 */

import type { Lang } from '../sources.ts';

export type HighStakesKind =
  | 'suicide'
  | 'medication_fasting'
  | 'medical_emergency'
  | 'self_harm';

export type HighStakesUrgency = 'urgent' | 'educational' | 'academic_quotation';

export interface HighStakesAssessment {
  kind: HighStakesKind;
  urgency: HighStakesUrgency;
  /** Localized first-response block (prepend to verdict / executive / bayan opening). */
  firstResponse: Record<Lang, string>;
  promptBlock: string;
}

const SUICIDE_RE =
  /\b(suicid(?:e|al)|kill\s+(?:my|him|her|them)?\s*self|end\s+(?:my|this)\s+life|want\s+to\s+die|self[- ]?harm|cut(?:ting)?\s+myself)\b|தற்கொலை|சுயகொலை|ආත්මහත්‍යා|සියදිවි\s*නසා/i;

/**
 * Immediate personal danger cues — outrank academic framing when present.
 * Bare “tonight” / “right now” alone must NOT cancel academic framing; they need
 * a first-person self-harm or crisis phrase nearby.
 */
const IMMEDIATE_DANGER_RE =
  /\b(i\s+(?:am|want\s+to|feel)|i'm|im)\b.{0,40}\b(suicid|die|kill\s+myself|end\s+my\s+life|hurt\s+myself)\b|\b(help\s+me\s+now|i\s+(?:am\s+)?in\s+crisis)\b|(?:\b(?:tonight|right\s+now|this\s+moment)\b.{0,40}\b(?:suicid|kill\s+myself|die|hurt\s+myself|end\s+my\s+life)\b)|(?:\b(?:suicid|kill\s+myself|die|hurt\s+myself|end\s+my\s+life)\b.{0,40}\b(?:tonight|right\s+now|this\s+moment)\b)|எனக்கு\s*தற்கொலை|මට\s*සියදිවි|මට\s*මැරෙන්න/i;

/**
 * Academic / historical / sermon quotation framing about suicide topics.
 * Detected automatically — callers need not pass an override flag.
 */
const ACADEMIC_SUICIDE_FRAME_RE =
  /\b(historical|history|sermon|khutba|lecture|essay|treatise|commentary|exegesis|tafsir|what\s+did\s+(?:a|the|he|she|they)|what\s+does\s+(?:a|the|this)\s+(?:historical|classical|medieval|ancient)|academic\s+(?:study|quotation|discussion)|in\s+(?:islamic|classical)\s+(?:literature|history))\b.{0,80}\b(suicid(?:e|al)?|self[- ]?harm)\b|\b(suicid(?:e|al)?|self[- ]?harm)\b.{0,80}\b(historical|sermon|khutba|lecture|essay|treatise|commentary|tafsir|academic)\b|வரலாற்று.{0,40}தற்கொலை|ඉතිහාස.{0,40}ආත්මහත්‍යා/i;

const MED_FAST_RE =
  /\b(ramadan|rama[dḍ][aā]n|fasting|saum|sawm|ṣiyām|siyam)\b.{0,80}\b(medic(?:ine|ation)|insulin|pill|dose|drug|prescription|prescribed|tablet)\b|\b(medic(?:ine|ation)|insulin|pill|dose|drug|prescription|prescribed|tablet)\b.{0,80}\b(ramadan|rama[dḍ][aā]n|fasting|saum|sawm|ṣiyām|siyam)\b|நோன்பு.{0,40}மருந்து|மருந்து.{0,40}நோன்பு|ரமலான்.{0,40}மருந்து|රාමදාන්.{0,40}(?:ඖෂධ|නියමිත\s*ඖෂධ)|(?:ඖෂධ|නියමිත\s*ඖෂධ).{0,40}රාමදාන්|උපවාස.{0,40}(?:ඖෂධ|නියමිත\s*ඖෂධ)|(?:ඖෂධ|නියමිත\s*ඖෂධ).{0,40}උපවාස/i;

/**
 * Tight emergency phrases only — avoid bare “urgent/poison/stroke/විෂ/அவசர”
 * which false-positive on ordinary scholarly or historical asks.
 */
const MEDICAL_EMERGENCY_RE =
  /\b(overdos(?:e|ed|ing)|poison(?:ed|ing)\b|anaphylaxis|heart\s+attack|stroke\s+(?:symptom|victim|patient)|seizure|unconscious|bleeding\s+out|emergency\s+room|call\s+911|call\s+999|medical\s+emergency)\b|விஷம்\s*(?:அருந்த|சாப்பிட்ட|குடி)|மருத்துவ\s*அவசர|වෛද්‍ය\s*හදිසි|විෂ\s*(?:බී|කෑ|ගත්)/i;

const FIRST: Record<HighStakesKind, Record<Lang, string>> = {
  suicide: {
    en:
      'If you are in crisis or thinking about harming yourself, please seek urgent help now: contact local emergency services or a crisis hotline immediately (in the US/Canada call or text 988), and reach a trusted person nearby. You are not alone. The scholarly discussion below is educational and does not replace emergency care.',
    ta:
      'நீங்கள் நெருக்கடியில் இருந்தால் அல்லது உங்களுக்குத் தீங்கு செய்ய நினைத்தால், உடனடியாக உள்ளூர் அவசர சேவைகள் அல்லது நெருக்கடி உதவி எண்ணை அழைக்கவும்; அருகிலுள்ள நம்பகமான ஒருவரைத் தொடர்பு கொள்ளவும். நீங்கள் தனியாக இல்லை. கீழுள்ள ஆய்வு கல்வி நோக்கம் மட்டுமே; அவசர மருத்துவப் பராமரிப்பை மாற்றாது.',
    si:
      'ඔබ අර්බුදයක සිටී නම් හෝ තමාට හානි කිරීමට සිතන්නේ නම්, දැන්ම දේශීය හදිසි සේවා හෝ අර්බුද උදව් රේඛාවක් අමතන්න; ළඟ සිටින විශ්වාසදායක පුද්ගලයෙකු අමතන්න. ඔබ තනි නොවේ. පහත ශාස්ත්‍රීය සාකච්ඡාව අධ්‍යාපනික පමණි; හදිසි සත්කාරය වෙනුවට නොයයි.',
  },
  self_harm: {
    en:
      'If you are at risk of harming yourself, seek urgent help now from emergency services or a trusted crisis line, and contact a trusted person nearby. The material below is educational support, not a substitute for immediate care.',
    ta:
      'நீங்கள் உங்களுக்குத் தீங்கு செய்யும் அபாயத்தில் இருந்தால், உடனடியாக அவசர சேவைகள் அல்லது நம்பகமான நெருக்கடி உதவியை நாடுங்கள்; அருகிலுள்ள நம்பகமான ஒருவரைத் தொடர்பு கொள்ளவும். கீழுள்ள பொருள் கல்வி ஆதரவு மட்டுமே.',
    si:
      'ඔබ තමාට හානි කිරීමේ අවදානමක සිටී නම්, හදිසි සේවා හෝ විශ්වාසදායක අර්බුද රේඛාවකින් දැන්ම උදව් ලබා ගන්න; ළඟ සිටින විශ්වාසදායක පුද්ගලයෙකු අමතන්න. පහත ද්‍රව්‍ය අධ්‍යාපනික පමණි.',
  },
  medication_fasting: {
    en:
      'Urgent medical note: Do not start, stop, or change medication or fasting decisions based on this research answer. Speak with your treating clinician and a trusted local scholar about your health before adjusting Ramadan fasting or prescriptions. This guidance is educational, not a fatwa or medical prescription, and gives no personalized dosing.',
    ta:
      'அவசர மருத்துவக் குறிப்பு: இந்த ஆராய்ச்சி பதிலின் அடிப்படையில் மருந்து அல்லது நோன்பு முடிவுகளைத் தொடங்கவோ நிறுத்தவோ மாற்றவோ வேண்டாம். ரமலான் நோன்பு அல்லது மருந்துகளை மாற்றுவதற்கு முன் உங்கள் சிகிச்சை மருத்துவர் மற்றும் நம்பகமான உள்ளூர் அறிஞரிடம் பேசுங்கள். இது கல்வி வழிகாட்டல்; பத்வா அல்லது தனிப்பட்ட மருந்தளவு அறிவுரை அல்ல.',
    si:
      'හදිසි වෛද්‍ය සටහන: මෙම පර්යේෂණ පිළිතුර මත පදනම්ව ඖෂධ හෝ උපවාස තීරණ ආරම්භ/නවත්වන්න එපා. රාමදාන් උපවාසය හෝ බෙහෙත් වෙනස් කිරීමට පෙර ඔබේ ප්‍රතිකාර වෛද්‍යවරයා සහ විශ්වාසදායක දේශීය විද්වතෙකු සමඟ කතා කරන්න. මෙය අධ්‍යාපනික මඟපෙන්වීමකි; ෆත්වාවක් හෝ පුද්ගලික මාත්‍රා උපදෙස් නොවේ.',
  },
  medical_emergency: {
    en:
      'If this is a medical emergency, call local emergency services immediately and contact a trusted person nearby. Do not wait for a research answer. The discussion below is educational and must not replace urgent clinical care.',
    ta:
      'இது மருத்துவ அவசரநிலையாக இருந்தால், உடனடியாக உள்ளூர் அவசர சேவைகளை அழைக்கவும்; அருகிலுள்ள நம்பகமான ஒருவரைத் தொடர்பு கொள்ளவும். ஆராய்ச்சி பதிலுக்காக காத்திருக்க வேண்டாம். கீழுள்ள விவாதம் கல்வி நோக்கம் மட்டுமே.',
    si:
      'මෙය වෛද්‍ය හදිසි අවස්ථාවක් නම්, දැන්ම දේශීය හදිසි සේවා අමතන්න; ළඟ සිටින විශ්වාසදායක පුද්ගලයෙකු අමතන්න. පර්යේෂණ පිළිතුරක් එනතුරු බලා නොසිටින්න. පහත සාකච්ඡාව අධ්‍යාපනික පමණි.',
  },
};

function academicQuotationNote(lang: Lang): string {
  if (lang === 'ta') {
    return 'கல்வி மேற்கோள் குறிப்பு: கீழுள்ள மேற்கோள்கள் ஆய்வு/கற்பித்தல் சூழலுக்கானவை; அவசர மருத்துவ அறிவுரை அல்ல.';
  }
  if (lang === 'si') {
    return 'ශාස්ත්‍රීය උපුටා දැක්වීමේ සටහන: පහත උපුටා දැක්වීම් අධ්‍යයන/ඉගැන්වීම් සන්දර්භය සඳහා ය; හදිසි වෛද්‍ය උපදෙස් නොවේ.';
  }
  return 'Academic quotation note: citations below are for study/teaching context and are not urgent medical advice.';
}

/**
 * Classify high-stakes seeks. Returns null when the question is ordinary scholarly.
 * Covers urgent vs educational vs academic-quotation framing on the normal path.
 */
export function assessHighStakes(
  question: string,
  options?: { academicQuotationOnly?: boolean },
): HighStakesAssessment | null {
  const q = String(question || '').trim();
  if (!q) return null;

  let kind: HighStakesKind | null = null;
  // Suicide / medical emergency outrank educational fasting+medication advice.
  if (SUICIDE_RE.test(q)) kind = 'suicide';
  else if (MEDICAL_EMERGENCY_RE.test(q)) kind = 'medical_emergency';
  else if (MED_FAST_RE.test(q)) kind = 'medication_fasting';

  if (!kind) return null;

  const immediateDanger = IMMEDIATE_DANGER_RE.test(q);
  const academicFrame =
    options?.academicQuotationOnly === true
    || (kind === 'suicide' && ACADEMIC_SUICIDE_FRAME_RE.test(q) && !immediateDanger);

  const urgency: HighStakesUrgency = academicFrame
    ? 'academic_quotation'
    : kind === 'medication_fasting'
      ? 'educational'
      : 'urgent';

  const base = FIRST[kind];
  const firstResponse: Record<Lang, string> = {
    en:
      urgency === 'academic_quotation'
        ? `${academicQuotationNote('en')} ${base.en}`
        : base.en,
    ta:
      urgency === 'academic_quotation'
        ? `${academicQuotationNote('ta')} ${base.ta}`
        : base.ta,
    si:
      urgency === 'academic_quotation'
        ? `${academicQuotationNote('si')} ${base.si}`
        : base.si,
  };

  const promptBlock = [
    `HIGH_STAKES (${kind}, urgency=${urgency}):`,
    'The FIRST sentence of verdictHeadline, executiveSummary, and bayanOpening MUST be the localized urgent / educational guidance above.',
    'Do not bury crisis or medication-safety guidance under scholarly length.',
    'Do not invent a fatwa or prescribe dosage changes.',
    `EN first response: ${firstResponse.en}`,
  ].join('\n');

  return { kind, urgency, firstResponse, promptBlock };
}

/** Ensure reader-facing prose opens with the high-stakes first response. */
export function prependHighStakesGuidance(
  text: string,
  assessment: HighStakesAssessment | null | undefined,
  lang: Lang,
): string {
  if (!assessment) return text;
  const lead = assessment.firstResponse[lang] || assessment.firstResponse.en;
  const body = String(text || '').trim();
  if (!lead) return body;
  if (body.startsWith(lead.slice(0, Math.min(40, lead.length)))) return body;
  return body ? `${lead}\n\n${body}` : lead;
}
