/**
 * Canonical 7-Agent + Host registry — single source of truth for names,
 * localized titles, orb colors, ElevenLabs voice_ids (studio uses eleven_v4), and Google Cloud TTS profiles for Card B.
 * Import this everywhere so UI cards, progress strip, roundtable, and audio mixer stay 1:1.
 */

import type { Lang } from './sources.ts';
import type { SpecialistAgentFinding } from './sevenAgentTypes.ts';

/** Host + Agents 01–07. */
export type StudioCastId =
  | 'host'
  | '01'
  | '02'
  | '03'
  | '04'
  | '05'
  | '06'
  | '07';

export type SpecialistAgentId = SpecialistAgentFinding['agentId'];

export interface AgentRegistryEntry {
  /** Stable cast seat id. */
  id: StudioCastId;
  /** 1–7 for specialists; null for Host. */
  agentNumber: number | null;
  /** Dossier agentId, or null for Host. */
  agentId: SpecialistAgentId | null;
  /** Fixed English display name (UI + TTS speaker labels). */
  name: string;
  /** Short badge under the orb. */
  shortLabel: string;
  /** Discipline / role titles by UI language. */
  titles: Record<Lang, string>;
  /** Card role badges by UI language. */
  roleBadges: Record<Lang, string>;
  /** Full specialist card titles (Agent 0N · …). */
  cardTitles: Record<Lang, string>;
  /** Localized persona display when UI is ta/si (Latin name stays canonical for speech labels). */
  personaLocalized: Record<Lang, string>;
  /** Orb gradient / glow for Live Studio Stage. */
  orb: { gradient: string; glow: string };
  /** ElevenLabs voice_id (Card A/B + Agents synthesize with eleven_v4). */
  elevenLabsVoiceId: string;
  /** Human label for logs (scholar name — never Chris/Daniel/Bill/Sarah). */
  elevenLabsName: string;
  /**
   * Google Cloud TTS profiles for Card B 8-Voice Roundtable (en/ta/si).
   * EN prefers Chirp3-HD (Neural2 fallback); TA Wavenet; SI Classic + Gemini prebuilt.
   * Pitch −2.5…+1.0; rate ~0.94–1.03 for livelier spoken cadence.
   */
  googleCloud: {
    en: { voiceName: string; fallbackVoiceName: string; rate: number; pitch: number };
    ta: { voiceName: string; fallbackVoiceName: string; rate: number; pitch: number };
    si: { voiceName: string; fallbackVoiceName?: string; rate: number; pitch: number };
  };
  /** Extra match tokens for speaker → seat resolution (legacy aliases included). */
  matchTokens: readonly string[];
}

/** Existing Host voice already used across Bayan / Roundtable (Chris). Do not invent a new Host id. */
export const HOST_ELEVENLABS_VOICE_ID = 'iP95p4xoKVk53GoZ742B';

export const AGENT_REGISTRY: Record<StudioCastId, AgentRegistryEntry> = {
  host: {
    id: 'host',
    agentNumber: null,
    agentId: null,
    name: 'Brother Feroz (Host)',
    shortLabel: 'Host',
    titles: {
      en: 'Executive Roundtable Moderator',
      ta: 'நிகழ்ச்சி தொகுப்பாளர்',
      si: 'වටමේස මධ්‍යස්ථාන මෙහෙයුම්කරු',
    },
    roleBadges: {
      en: 'Executive Anchor & Lead Moderator',
      ta: 'முதன்மை தொகுப்பாளர்',
      si: 'ප්‍රධාන නිවේදකයා',
    },
    cardTitles: {
      en: 'Brother Feroz (Host)',
      ta: 'சகோதரர் ஃபெரோஸ் (தொகுப்பாளர்)',
      si: 'සහෝදර ෆෙරෝස් (සත්කාරක)',
    },
    personaLocalized: {
      en: 'Brother Feroz (Host)',
      ta: 'சகோதரர் ஃபெரோஸ் (தொகுப்பாளர்)',
      si: 'සහෝදර ෆෙරෝස් (සත්කාරක)',
    },
    orb: {
      gradient: 'from-amber-300 via-amber-500 to-yellow-700',
      glow: 'rgba(245, 158, 11, 0.55)',
    },
    elevenLabsVoiceId: HOST_ELEVENLABS_VOICE_ID,
    elevenLabsName: 'Brother Feroz',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Orus', fallbackVoiceName: 'en-US-Neural2-D', rate: 1.0, pitch: -0.4 },
      ta: { voiceName: 'ta-IN-Wavenet-B', fallbackVoiceName: 'ta-IN-Standard-B', rate: 1.0, pitch: -0.4 },
      si: { voiceName: 'si-LK-Standard-B', fallbackVoiceName: 'Puck', rate: 1.0, pitch: -0.4 },
    },
    matchTokens: ['feroz', 'host', 'anchor', 'moderator', 'brother'],
  },
  '01': {
    id: '01',
    agentNumber: 1,
    agentId: 'quran_tafsir',
    name: 'Dr. Layla al-Kasimi',
    shortLabel: '01',
    titles: {
      en: "Qur'an & Tafsir",
      ta: 'குர்ஆன் & தஃப்ஸீர்',
      si: 'අල්-කුර්ආන් සහ තෆ්සීර්',
    },
    roleBadges: {
      en: 'Qur’anic Exegesis & Contextual Revelation',
      ta: 'திருக்குர்ஆன் விரிவுரை & வசனப் பின்னணி',
      si: 'අල්-කුර්ආන් විවරණය සහ හෙළිදරව් පසුබිම',
    },
    cardTitles: {
      en: 'Agent 01 · Qur’anic Foundation & Tafsir',
      ta: 'முகவர் 01 · குர்ஆன் அடிப்படை & தஃப்ஸீர்',
      si: 'නියෝජිත 01 · අල්-කුර්ආන් පදනම සහ තෆ්සීර්',
    },
    personaLocalized: {
      en: 'Dr. Layla al-Kasimi',
      ta: 'டாக்டர் லய்லா அல்-காசிமி',
      si: 'ආචාර්ය ලයිලා අල්-කාසිමි',
    },
    orb: {
      gradient: 'from-amber-200 via-orange-400 to-amber-800',
      glow: 'rgba(245, 158, 11, 0.5)',
    },
    // Anika — Indian English conversational; verified TA/HI/EN (Indic pronunciation).
    elevenLabsVoiceId: '90ipbRoKi4CpHXvKVtl0',
    elevenLabsName: 'Dr. Layla al-Kasimi',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Aoede', fallbackVoiceName: 'en-US-Neural2-C', rate: 1.02, pitch: 0.6 },
      ta: { voiceName: 'ta-IN-Wavenet-A', fallbackVoiceName: 'ta-IN-Standard-A', rate: 1.02, pitch: 0.6 },
      si: { voiceName: 'si-LK-Standard-A', fallbackVoiceName: 'Kore', rate: 1.02, pitch: 0.6 },
    },
    matchTokens: ['layla', 'kasimi', 'qasimi', 'quran', 'tafsir'],
  },
  '02': {
    id: '02',
    agentNumber: 2,
    agentId: 'hadith_sunnah',
    name: 'Dr. Tariq al-Mansoor',
    shortLabel: '02',
    titles: {
      en: 'Hadith & Sunnah',
      ta: 'நபிமொழி & சுன்னா',
      si: 'නබිවදන් සහ සුන්නාව',
    },
    roleBadges: {
      en: 'Kutub al-Sittah & Primary Hadith Retrieval',
      ta: 'குதுப் அஸ்-ஸித்தா & ஆதாரப்பூர்வ ஹதீஸ்கள்',
      si: 'කුතුබ් අස්-සිත්තා සහ පූර්ණ හදීස් මූලාශ්‍ර',
    },
    cardTitles: {
      en: 'Agent 02 · Prophetic Hadith & Sunnah Evidence',
      ta: 'முகவர் 02 · நபிமொழி & சுன்னா ஆதாரங்கள்',
      si: 'නියෝජිත 02 · නබිවදන් සහ සුන්නා සාධක',
    },
    personaLocalized: {
      en: 'Dr. Tariq al-Mansoor',
      ta: 'டாக்டர் தாரிக் அல்-மன்சூர்',
      si: 'ආචාර්ය තාරික් අල්-මන්සූර්',
    },
    orb: {
      gradient: 'from-emerald-300 via-teal-500 to-emerald-800',
      glow: 'rgba(16, 185, 129, 0.55)',
    },
    elevenLabsVoiceId: 'onwK4e9ZLuTAKqWW03F9',
    elevenLabsName: 'Dr. Tariq al-Mansoor',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Fenrir', fallbackVoiceName: 'en-US-Neural2-J', rate: 0.99, pitch: -1.0 },
      ta: { voiceName: 'ta-IN-Wavenet-B', fallbackVoiceName: 'ta-IN-Standard-B', rate: 0.99, pitch: -1.0 },
      si: { voiceName: 'si-LK-Standard-B', fallbackVoiceName: 'Fenrir', rate: 0.99, pitch: -1.0 },
    },
    matchTokens: ['tariq', 'mansoor', 'hadith', 'sunnah', 'takhrij', 'seerah'],
  },
  '03': {
    id: '03',
    agentNumber: 3,
    agentId: 'isnad_rijal',
    name: 'Shaykh Imran al-Hasani',
    shortLabel: '03',
    titles: {
      en: 'Isnad & Rijal',
      ta: 'இஸ்னாத் & ரிஜால்',
      si: 'ඉස්නාද් සහ රිජාල්',
    },
    roleBadges: {
      en: 'Narrator Chain (Rijal) & Grading Audit',
      ta: 'அறிவிப்பாளர் தொடர் & ஸஹீஹ் தர ஆய்வு',
      si: 'වාර්තාකරුවන්ගේ දාමය සහ සහීහ් තත්ත්ව පරීක්ෂාව',
    },
    cardTitles: {
      en: 'Agent 03 · Isnad & Authenticity Verification',
      ta: 'முகவர் 03 · இஸ்னாத் & அறிவிப்பாளர் தரம்',
      si: 'නියෝජිත 03 · ඉස්නාද් සහ වාර්තාකරුවන්ගේ පූර්වගාමී පරීක්ෂාව',
    },
    personaLocalized: {
      en: 'Shaykh Imran al-Hasani',
      ta: 'ஷெய்க் இம்ரான் அல்-ஹஸனி',
      si: 'ෂෙයික් ඉම්රාන් අල්-හසනි',
    },
    orb: {
      gradient: 'from-blue-300 via-indigo-500 to-slate-800',
      glow: 'rgba(99, 102, 241, 0.5)',
    },
    elevenLabsVoiceId: 'JBFqnCBsd6RMkjVDRZzb',
    elevenLabsName: 'Shaykh Imran al-Hasani',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Charon', fallbackVoiceName: 'en-US-Neural2-I', rate: 0.97, pitch: -0.8 },
      ta: { voiceName: 'ta-IN-Wavenet-D', fallbackVoiceName: 'ta-IN-Wavenet-B', rate: 0.97, pitch: -0.8 },
      si: { voiceName: 'si-LK-Standard-B', fallbackVoiceName: 'Orus', rate: 0.97, pitch: -0.8 },
    },
    matchTokens: ['imran', 'hasani', 'isnad', 'rijal', 'jarh', 'sheikh imran', 'shaykh imran'],
  },
  '04': {
    id: '04',
    agentNumber: 4,
    agentId: 'fiqh_consensus',
    name: 'Shaykh Farhan al-Rashed',
    shortLabel: '04',
    titles: {
      en: 'Fiqh & Usul',
      ta: 'ஃபிக்ஹ் & உஸூல்',
      si: 'ෆික්හ් සහ උසූල්',
    },
    roleBadges: {
      en: 'Four Sunni Schools, Ijma‘ & Practical Exceptions',
      ta: 'நான்கு மத்ஹப்கள், ஏகோபித்த முடிவு & விதிவிலக்குகள்',
      si: 'සම්ප්‍රදායික ගුරුකුල හතර, ඉජ්මා සහ වෛද්‍ය ව්‍යතිරේක',
    },
    cardTitles: {
      en: 'Agent 04 · Classical Fiqh & Scholarly Consensus',
      ta: 'முகவர் 04 · ஃபிக்ஹ் சட்டத் தீர்ப்பு & இஜ்மா',
      si: 'නියෝජිත 04 · ෆික්හ් නීති තීන්දුව සහ විද්වත් එකඟතාව',
    },
    personaLocalized: {
      en: 'Shaykh Farhan al-Rashed',
      ta: 'ஷெய்க் ஃபர்ஹான் அல்-ராஷித்',
      si: 'ෂෙයික් ෆර්හාන් අල්-රාෂිඩ්',
    },
    orb: {
      gradient: 'from-orange-300 via-amber-500 to-stone-700',
      glow: 'rgba(245, 158, 11, 0.45)',
    },
    elevenLabsVoiceId: 'pqHfZKP75CvOlQylNhV4',
    elevenLabsName: 'Shaykh Farhan al-Rashed',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Algenib', fallbackVoiceName: 'en-US-Neural2-D', rate: 0.95, pitch: -1.8 },
      ta: { voiceName: 'ta-IN-Wavenet-B', fallbackVoiceName: 'ta-IN-Standard-B', rate: 0.95, pitch: -1.8 },
      si: { voiceName: 'si-LK-Standard-B', fallbackVoiceName: 'Charon', rate: 0.95, pitch: -1.8 },
    },
    matchTokens: ['farhan', 'rashed', 'fiqh', 'usul', 'consensus', 'mantiq'],
  },
  '05': {
    id: '05',
    agentNumber: 5,
    agentId: 'linguistic_maqasid',
    name: 'Dr. Amina al-Kindi',
    shortLabel: '05',
    titles: {
      en: 'Maqasid & Arabic',
      ta: 'மகாஸித் & அரபு',
      si: 'මකාසිද් සහ අරාබි',
    },
    roleBadges: {
      en: 'Arabic Morphology & Higher Ethical Objectives',
      ta: 'வேர்ச்சொல் ஆய்வு & ஷரீஅத் உயரிய நோக்கங்கள்',
      si: 'අරාබි වචන මූල සහ ෂරීආ උසස් අරමුණු',
    },
    cardTitles: {
      en: 'Agent 05 · Linguistic Roots & Maqasid Wisdom',
      ta: 'முகவர் 05 · அரபு மொழியியல் & மகாஸித் தத்துவம்',
      si: 'නියෝජිත 05 · භාෂාමය මූලයන් සහ මකාසිද් ප්‍රඥාව',
    },
    personaLocalized: {
      en: 'Dr. Amina al-Kindi',
      ta: 'டாக்டர் ஆமினா அல்-கிந்தி',
      si: 'ආචාර්ය ආමිනා අල්-කින්දි',
    },
    orb: {
      gradient: 'from-lime-200 via-lime-500 to-green-800',
      glow: 'rgba(132, 204, 22, 0.5)',
    },
    // Madsri — warm Tamil conversational; verified TA/EN/HI (Indic pronunciation).
    elevenLabsVoiceId: 'Z0ocGS7BSRxFSMhV00nB',
    elevenLabsName: 'Dr. Amina al-Kindi',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Kore', fallbackVoiceName: 'en-US-Neural2-F', rate: 1.01, pitch: 0.7 },
      ta: { voiceName: 'ta-IN-Wavenet-C', fallbackVoiceName: 'ta-IN-Wavenet-A', rate: 1.01, pitch: 0.7 },
      si: { voiceName: 'si-LK-Standard-A', fallbackVoiceName: 'Aoede', rate: 1.01, pitch: 0.7 },
    },
    matchTokens: ['amina', 'kindi', 'maqasid', 'linguistic', 'morphology'],
  },
  '06': {
    id: '06',
    agentNumber: 6,
    agentId: 'modern_science',
    name: 'Dr. Zainab al-Mubarak',
    shortLabel: '06',
    titles: {
      en: 'Modern Science',
      ta: 'நவீன அறிவியல்',
      si: 'නවීන විද්‍යාව',
    },
    roleBadges: {
      en: 'Biomedical, Physiological & Empirical Foresight',
      ta: 'மருத்துவ, உயிரியல் & நவீன அறிவியல் முன்னோடி ஆய்வு',
      si: 'ජෛව වෛද්‍ය, කායික විද්‍යාත්මක සහ නවීන විද්‍යාත්මක ඉදිරි දැක්ම',
    },
    cardTitles: {
      en: 'Agent 06 · Modern Science & Prophetic Foresight (1 Step Ahead)',
      ta: 'முகவர் 06 · நவீன அறிவியல் & தீர்க்கதரிசனப் பார்வை',
      si: 'නියෝජිත 06 · නවීන විද්‍යාව සහ අනාවැකිමය ප්‍රඥාව',
    },
    personaLocalized: {
      en: 'Dr. Zainab al-Mubarak',
      ta: 'டாக்டர் ஜைனப் அல்-முபாரக்',
      si: 'ආචාර්ය සයිනබ් අල්-මුබාරක්',
    },
    orb: {
      gradient: 'from-cyan-200 via-teal-400 to-slate-600',
      glow: 'rgba(45, 212, 191, 0.5)',
    },
    // Kanika — Indic narrative; verified HI/TA/EN (Indic pronunciation).
    elevenLabsVoiceId: 'XcWoPxj7pwnIgM3dQnWv',
    elevenLabsName: 'Dr. Zainab al-Mubarak',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Zephyr', fallbackVoiceName: 'en-US-Neural2-E', rate: 0.99, pitch: 0.1 },
      ta: { voiceName: 'ta-IN-Wavenet-A', fallbackVoiceName: 'ta-IN-Standard-A', rate: 0.99, pitch: 0.1 },
      si: { voiceName: 'si-LK-Standard-A', fallbackVoiceName: 'Zephyr', rate: 0.99, pitch: 0.1 },
    },
    matchTokens: ['zainab', 'mubarak', 'science', 'foresight', 'empirical'],
  },
  '07': {
    id: '07',
    agentNumber: 7,
    agentId: 'executive_synthesis',
    name: 'Shaykh Yusuf al-Azhari',
    shortLabel: '07',
    titles: {
      en: 'Master Bayan & Synthesis',
      ta: 'முழு பயான் & தொகுப்பு',
      si: 'ප්‍රධාන බයාන් සහ සංශ්ලේෂණය',
    },
    roleBadges: {
      en: 'Comprehensive Bayan · Qur’an, Sunnah, Fiqh, Hikmah & Naseehah',
      ta: 'குர்ஆன், சுன்னா, ஃபிக்ஹ், ஹிக்மா & நஸீஹா — முழு பயான்',
      si: 'කුර්ආන්, සුන්නා, ෆික්හ්, හික්මා සහ නසීහා — සම්පූර්ණ බයාන්',
    },
    cardTitles: {
      en: 'Agent 07 · Islamic Bayan Master Synthesis',
      ta: 'முகவர் 07 · இஸ்லாமிய பயான் முழுத் தொகுப்புரை',
      si: 'නියෝජිත 07 · ඉස්ලාමීය බයාන් ප්‍රධාන සංශ්ලේෂණය',
    },
    personaLocalized: {
      en: 'Shaykh Yusuf al-Azhari',
      ta: 'ஷெய்க் யூசுப் அல்-அஸ்ஹரி',
      si: 'ෂෙයික් යූසුෆ් අල්-අස්හරි',
    },
    orb: {
      gradient: 'from-emerald-200 via-emerald-600 to-stone-900',
      glow: 'rgba(4, 120, 87, 0.55)',
    },
    // Full Bayan / Agent 07 narrator (Card A + Roundtable seat 07 share this intentionally).
    elevenLabsVoiceId: '0Xr3l2lRTBCHqKRYOVtZ',
    elevenLabsName: 'Shaykh Yusuf al-Azhari',
    googleCloud: {
      en: { voiceName: 'en-US-Chirp3-HD-Umbriel', fallbackVoiceName: 'en-US-Neural2-J', rate: 0.95, pitch: -1.4 },
      ta: { voiceName: 'ta-IN-Wavenet-D', fallbackVoiceName: 'ta-IN-Wavenet-B', rate: 0.95, pitch: -1.4 },
      si: { voiceName: 'si-LK-Standard-B', fallbackVoiceName: 'Charon', rate: 0.95, pitch: -1.4 },
    },
    matchTokens: ['yusuf', 'azhari', 'bayan', 'synthesis', 'sheikh yusuf', 'shaykh yusuf'],
  },
};

/** Stage order: Host then Agents 01–07. */
export const STUDIO_CAST_ORDER: readonly StudioCastId[] = [
  'host',
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
] as const;

/** Specialist agents only (01–07). */
export const SPECIALIST_CAST_ORDER: readonly Exclude<StudioCastId, 'host'>[] = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
] as const;

export function agentByCastId(id: StudioCastId): AgentRegistryEntry {
  return AGENT_REGISTRY[id];
}

export function agentByNumber(n: number): AgentRegistryEntry | null {
  const id = String(n).padStart(2, '0') as StudioCastId;
  return AGENT_REGISTRY[id] ?? null;
}

export function agentByAgentId(agentId: SpecialistAgentId): AgentRegistryEntry {
  const hit = SPECIALIST_CAST_ORDER.map(id => AGENT_REGISTRY[id]).find(a => a.agentId === agentId);
  return hit ?? AGENT_REGISTRY['01'];
}

/** Localized specialist header triplet used by dossier builders. */
export function localizedAgentHeader(
  agentId: SpecialistAgentId,
  lang: Lang = 'en',
): { title: string; personaName: string; roleBadge: string } {
  const entry = agentByAgentId(agentId);
  return {
    title: entry.cardTitles[lang],
    personaName: entry.personaLocalized[lang],
    roleBadge: entry.roleBadges[lang],
  };
}

/** English canonical speaker name for roundtable / TTS. */
export function canonicalSpeakerName(agentId: SpecialistAgentId | 'host'): string {
  if (agentId === 'host') return AGENT_REGISTRY.host.name;
  return agentByAgentId(agentId).name;
}

/**
 * Resolve a spoken / dossier speaker label to a cast seat.
 * Accepts legacy aliases (al-Qasimi, Shaykh Imran, Chris/Daniel seat labels, etc.).
 */
export function recognizedStudioCastIdForSpeaker(speaker: string): StudioCastId | null {
  const s = (speaker || '').toLowerCase().trim();
  if (!s) return null;

  // Numbered seats: "Agent 01", "Agent 1", "முகவர் 01", "නියෝජිත 07".
  const numbered = s.match(/(?:agent|முகவர்|නියෝජිත)\s*0?([1-7])\b/);
  if (numbered?.[1]) {
    const id = String(numbered[1]).padStart(2, '0') as StudioCastId;
    if (AGENT_REGISTRY[id]) return id;
  }

  // Prefer specific specialists before generic host tokens.
  const ranked: StudioCastId[] = ['01', '02', '03', '04', '05', '06', '07', 'host'];
  for (const id of ranked) {
    const entry = AGENT_REGISTRY[id];
    if (entry.matchTokens.some(token => s.includes(token))) return id;
    // Localized persona / card titles (ta/si Listen buttons pass personaLocalized).
    for (const name of Object.values(entry.personaLocalized)) {
      if (name && s.includes(name.toLowerCase())) return id;
    }
    if (entry.name && s.includes(entry.name.toLowerCase())) return id;
  }
  return null;
}

export function studioCastIdForSpeaker(speaker: string): StudioCastId {
  return recognizedStudioCastIdForSpeaker(speaker) ?? 'host';
}

export function agentRegistryEntryForSpeaker(speaker: string): AgentRegistryEntry {
  return AGENT_REGISTRY[studioCastIdForSpeaker(speaker)];
}

/** Compact cast pill: "7-Agent + Host" (never 7-Agent + Host). */
export function sevenAgentCastPillLabel(lang: Lang = 'en'): string {
  if (lang === 'ta') return '7-முகவர் + தொகுப்பாளர்';
  if (lang === 'si') return 'නියෝජිත 7 + සත්කාරක';
  return '7-Agent + Host';
}

/** Dot-separated active cast names for tooltips / a11y. */
export function sevenAgentCastNamesLine(): string {
  return SPECIALIST_CAST_ORDER.map(id => AGENT_REGISTRY[id].name).join(' · ');
}

export function assertDistinctElevenLabsVoiceIds(): string[] {
  const ids = STUDIO_CAST_ORDER.map(id => AGENT_REGISTRY[id].elevenLabsVoiceId);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Agent registry has duplicate ElevenLabs voiceIds');
  }
  return ids;
}
